import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { projectPort } from "../src/index.ts";
import { choices } from "../src/ports.ts";

const CLI = join(import.meta.dirname, "../dist/cli.mjs");
let root: string;

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "stable-port-cli-"));
	mkdirSync(join(root, "web"));
	writeFileSync(join(root, "web/package.json"), "{}");
});
afterAll(() => rmSync(root, { recursive: true }));

function run(...args: string[]) {
	const { status, stdout, stderr } = spawnSync("node", [CLI, ...args], {
		cwd: root,
		encoding: "utf8",
	});
	return { status, stdout: stdout.trim(), stderr: stderr.trim() };
}

test("prints a folder's port", async () => {
	const port = await projectPort({ cwd: join(root, "web") });
	expect(run("web")).toEqual({ status: 0, stdout: `${port}`, stderr: "" });
});

test("prints the preview port of a named project", () => {
	const [port] = choices("shop", "preview");
	expect(run("--name", "shop", "--preview").stdout).toBe(`${port}`);
});

test("prints everything as JSON", () => {
	expect(JSON.parse(run("web", "--json").stdout)).toEqual({
		name: "web",
		ports: choices("web", "dev"),
	});
});

test.each([
	["a missing folder", ["nope"], "No such folder"],
	["a file", ["web/package.json"], "No such folder"],
	["two folders", ["web", "."], "expected one folder"],
	["an unknown option", ["--nope"], "--nope"],
])("refuses %s", (_label, args, message) => {
	const { status, stdout, stderr } = run(...args);
	expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
	expect(stderr).toContain(message);
});
