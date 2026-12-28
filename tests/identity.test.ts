import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { identify, repositoryName } from "../src/identity.ts";

let root: string;

const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
		cwd,
		stdio: "ignore",
	});

function project(folder: string): string {
	mkdirSync(join(root, folder), { recursive: true });
	writeFileSync(join(root, folder, "package.json"), "{}");
	return join(root, folder);
}

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "stable-port-")));
});
afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(root, { recursive: true });
});

test.each([
	["git@github.com:Xevion/Banner.git", "xevion/banner"],
	["https://github.com/Xevion/Banner", "xevion/banner"],
	["https://token@github.com/Xevion/Banner.git/", "xevion/banner"],
	["ssh://git@github.com:22/Xevion/Banner.git", "xevion/banner"],
	["work-alias:Xevion/Banner.git", "xevion/banner"],
	["git@gitlab.com:group/sub/thing.git", "group/sub/thing"],
	["git@ssh.dev.azure.com:v3/org/proj/repo", "org/proj/repo"],
	["https://org@dev.azure.com/org/proj/_git/repo", "org/proj/repo"],
	["ssh://git@bitbucket.corp:7999/proj/repo.git", "proj/repo"],
	["https://bitbucket.corp/scm/proj/repo.git", "proj/repo"],
])("repositoryName(%s) is %s", (url, name) => {
	expect(repositoryName(url)).toBe(name);
});

describe("in a repository", () => {
	beforeEach(() => {
		git(root, "init");
		git(root, "remote", "add", "origin", "git@github.com:Me/App.git");
	});

	test("the root is named by the remote", async () => {
		expect(await identify(project("."))).toBe("me/app");
	});

	test("a folder is added to the name", async () => {
		expect(await identify(project("packages/web"))).toBe("me/app:packages/web");
	});

	test("a folder below package.json counts as its project", async () => {
		project("web");
		mkdirSync(join(root, "web/src"));
		expect(await identify(join(root, "web/src"))).toBe("me/app:web");
	});

	test("origin wins over a remote added before it", async () => {
		git(root, "remote", "remove", "origin");
		git(root, "remote", "add", "alpha", "git@github.com:Them/App.git");
		expect(await identify(project("."))).toBe("them/app");
		git(root, "remote", "add", "origin", "git@github.com:Me/App.git");
		expect(await identify(root)).toBe("me/app");
	});

	test("a worktree has a name of its own", async () => {
		project("web");
		git(root, "add", ".");
		git(root, "commit", "-m", "x");
		git(root, "worktree", "add", ".trees/feature");
		expect(await identify(join(root, ".trees/feature/web"))).toBe(
			"me/app@feature:web",
		);
		expect(await identify(join(root, "web"))).toBe("me/app:web");
	});

	test("a given name keeps worktrees apart", async () => {
		git(root, "commit", "--allow-empty", "-m", "x");
		git(root, "worktree", "add", ".trees/feature");
		expect(await identify(root, "shop")).toBe("shop");
		expect(await identify(join(root, ".trees/feature"), "shop")).toBe(
			"shop@feature",
		);
	});

	test("a second URL to push to changes nothing", async () => {
		git(root, "remote", "set-url", "--add", "origin", "git@x.com:o/mirror.git");
		expect(await identify(project("."))).toBe("me/app");
	});

	test("a repository owned by someone else is still read", async () => {
		vi.stubEnv("GIT_TEST_ASSUME_DIFFERENT_OWNER", "1");
		expect(await identify(project("web"))).toBe("me/app:web");
	});

	test("the environment of a Git hook is ignored", async () => {
		vi.stubEnv("GIT_DIR", "/nowhere");
		expect(await identify(project("web"))).toBe("me/app:web");
	});
});

describe("without a remote", () => {
	test("the repository's folder names it", async () => {
		git(root, "init");
		expect(await identify(project("web"))).toBe(
			`${basename(root).toLowerCase()}:web`,
		);
	});

	test("a Git folder kept elsewhere names it", async () => {
		const app = project("app");
		mkdirSync(join(root, "store"));
		git(app, "init", `--separate-git-dir=${join(root, "store/thing.git")}`);
		expect(await identify(app)).toBe("thing");
	});

	test("a worktree of a bare repository is named after both", async () => {
		const seed = project("seed");
		git(seed, "init");
		git(seed, "add", ".");
		git(seed, "commit", "-m", "x");
		git(root, "clone", "--bare", "seed", "thing.git");
		git(join(root, "thing.git"), "remote", "remove", "origin");
		git(join(root, "thing.git"), "worktree", "add", "../wt");
		expect(await identify(join(root, "wt"))).toBe("thing@wt");
	});
});

describe("without Git", () => {
	test("the project's folder names it", async () => {
		expect(await identify(project("Thing"))).toBe("thing");
	});

	test("a folder below package.json counts as its project", async () => {
		mkdirSync(join(project("thing"), "src"));
		expect(await identify(join(root, "thing/src"))).toBe("thing");
	});
});

test("both ways of writing an accent are one name", async () => {
	const names = ["caf\u00e9", "cafe\u0301"];
	const [composed, combined] = await Promise.all(
		names.map((name) => identify(root, name)),
	);
	expect(composed).toBe(combined);
});

test("a folder that does not exist is an error", async () => {
	await expect(identify(join(root, "nope"))).rejects.toThrow("No such folder");
});
