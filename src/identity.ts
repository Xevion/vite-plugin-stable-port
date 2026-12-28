import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import {
	basename,
	dirname,
	join,
	parse,
	relative,
	resolve,
	sep,
} from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Git sets these inside hooks, where they point at the wrong repository. */
const REDIRECTS = [
	"GIT_DIR",
	"GIT_WORK_TREE",
	"GIT_COMMON_DIR",
	"GIT_INDEX_FILE",
	"GIT_PREFIX",
];

/** Reads from Git, or gives nothing when it is missing or refuses. */
async function git(cwd: string, ...args: string[]): Promise<string[]> {
	const env = { ...process.env };
	for (const name of REDIRECTS) delete env[name];
	// A repository mounted into a container has another owner, and is only read here.
	const command = ["-c", "safe.directory=*", ...args];
	try {
		const { stdout } = await run("git", command, {
			cwd,
			env,
			windowsHide: true,
		});
		return stdout.trimEnd().split(/\r?\n/).filter(Boolean);
	} catch {
		return [];
	}
}

/**
 * `owner/repo` from a remote URL, the same over SSH and HTTPS. Azure DevOps and
 * Bitbucket Server each add a segment of their own to one of the two.
 */
export function repositoryName(url: string): string | undefined {
	const path = url.includes("://")
		? url.replace(/^[^:]+:\/\/[^/]*\//, "")
		: url.replace(/^[^/:]+:/, "");
	const name = path
		.replace(/^\/+|\/+$/g, "")
		.replace(/\.git$/i, "")
		.replace(/^v3\/([^/]+\/[^/]+\/[^/]+)$/i, "$1")
		.replace(/^([^/]+\/[^/]+)\/_git\/([^/]+)$/i, "$1/$2")
		.replace(/^scm\/([^/]+\/[^/]+)$/i, "$1");
	return name.toLowerCase() || undefined;
}

/** The nearest folder with a package.json, looking no higher than `top`. */
function packageFolder(directory: string, top: string): string {
	for (let folder = directory; ; folder = dirname(folder)) {
		if (existsSync(join(folder, "package.json"))) return folder;
		if (folder === top || folder === dirname(folder)) return directory;
	}
}

async function remoteName(cwd: string): Promise<string | undefined> {
	const remotes = await git(cwd, "remote");
	const remote = remotes.includes("origin") ? "origin" : remotes[0];
	if (!remote) return undefined;
	const [url] = await git(cwd, "remote", "get-url", remote);
	return url && repositoryName(url);
}

/** `thing` for `thing/.git`, `thing/.bare` and `thing.git` alike. */
function folderName(commonDir: string): string {
	const name = basename(commonDir);
	const folder = name.startsWith(".") ? basename(dirname(commonDir)) : name;
	return folder.replace(/\.git$/i, "").toLowerCase();
}

async function existingFolder(directory: string): Promise<string> {
	const path = resolve(directory);
	const found = await stat(path).catch(() => undefined);
	if (!found?.isDirectory()) throw new Error(`No such folder: ${path}`);
	return realpath(path);
}

/**
 * Names a project by its repository and its folder there, as `owner/repo:packages/web`,
 * so the name is the same on every machine. A linked worktree adds its own name, as
 * `owner/repo@feature:packages/web`. Without a remote the repository's folder name
 * stands in, and without Git the project's own. `name` replaces all but the worktree.
 */
export async function identify(
	directory: string,
	name?: string,
): Promise<string> {
	const start = await existingFolder(directory);
	const [top, gitDir, commonDir] = await git(
		start,
		"rev-parse",
		"--show-toplevel",
		"--git-dir",
		"--git-common-dir",
	);
	if (!top || !gitDir || !commonDir) {
		const folder = packageFolder(start, parse(start).root);
		return (name || basename(folder).toLowerCase()).normalize("NFC");
	}

	const own = resolve(start, gitDir);
	const shared = resolve(start, commonDir);
	const worktree = own === shared ? "" : `@${basename(own)}`;
	if (name) return `${name}${worktree}`.normalize("NFC");

	const repository = (await remoteName(start)) ?? folderName(shared);
	const root = resolve(top);
	const folder = relative(root, packageFolder(start, root))
		.split(sep)
		.join("/");
	return `${repository}${worktree}${folder && `:${folder}`}`.normalize("NFC");
}
