import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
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

async function git(cwd: string, args: string[]): Promise<string[]> {
	const env = { ...process.env };
	for (const name of REDIRECTS) delete env[name];
	try {
		const { stdout } = await run("git", args, { cwd, env, windowsHide: true });
		return stdout.trimEnd().split("\n");
	} catch {
		return [];
	}
}

/** `owner/repo` from any form of remote URL, the same over SSH and HTTPS. */
export function repositoryName(url: string): string | undefined {
	const path = url.includes("://")
		? url.replace(/^[^:]+:\/\/[^/]*\//, "")
		: url.replace(/^[^/:]+:/, "");
	const name = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
	return name.toLowerCase() || undefined;
}

/** The folder a project's package.json is in, looking no higher than `top`. */
function packageFolder(directory: string, top: string): string {
	for (let folder = directory; ; folder = dirname(folder)) {
		if (existsSync(join(folder, "package.json"))) return folder;
		if (folder === top || folder === dirname(folder)) return directory;
	}
}

async function remoteUrl(cwd: string): Promise<string | undefined> {
	const [origin] = await git(cwd, ["config", "--get", "remote.origin.url"]);
	if (origin) return origin;
	const [first] = await git(cwd, [
		"config",
		"--get-regexp",
		"^remote\\..*\\.url$",
	]);
	return first?.slice(first.indexOf(" ") + 1);
}

/**
 * Names a project by its repository and its folder there, so the name is the same on
 * every machine. A linked worktree adds its own name. Without a remote the
 * repository's folder name stands in, and without Git the project's own.
 */
export async function identify(directory: string): Promise<string> {
	const start = await realpath(resolve(directory));
	const [top, gitDir, commonDir] = await git(start, [
		"rev-parse",
		"--path-format=absolute",
		"--show-toplevel",
		"--git-dir",
		"--git-common-dir",
	]);
	if (!top || !gitDir || !commonDir) {
		return basename(packageFolder(start, start)).toLowerCase();
	}

	const url = await remoteUrl(start);
	const repository =
		(url && repositoryName(url)) || basename(dirname(commonDir)).toLowerCase();
	const root = resolve(top);
	const folder = relative(root, packageFolder(start, root))
		.split(sep)
		.join("/");
	const worktree = gitDir === commonDir ? "" : `@${basename(gitDir)}`;
	return `${repository}${worktree}${folder && `:${folder}`}`;
}
