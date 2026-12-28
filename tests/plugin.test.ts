import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as vite8 from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import plugin, { projectPort, type StablePortOptions } from "../src/index.ts";
import { choices } from "../src/ports.ts";

type Vite = typeof vite8;

const versions: [string, Vite][] = [
	["5", (await import("vite5")) as unknown as Vite],
	["6", (await import("vite6")) as unknown as Vite],
	["7", (await import("vite7")) as unknown as Vite],
	["8", vite8],
];

let root: string;
let count = 0;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "stable-port-"));
	writeFileSync(join(root, "index.html"), "<!doctype html>");
});
afterEach(async () => {
	for (const close of closers.splice(0)) await close();
});
afterAll(() => rmSync(root, { recursive: true }));

/** A project no other test shares ports with. */
const project = () => `test-${process.pid}-${count++}`;

async function occupy(port: number, host: string): Promise<void> {
	const server = createServer();
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, resolve);
	});
	closers.push(() => new Promise((resolve) => server.close(resolve)));
}

async function dev(
	options: StablePortOptions,
	server: vite8.ServerOptions = {},
	vite: Vite = vite8,
) {
	const lines: string[] = [];
	const logger = vite.createLogger("silent");
	logger.info = (line) => void lines.push(line);
	const started = await vite.createServer({
		root,
		configFile: false,
		customLogger: logger,
		plugins: [plugin(options)],
		server: { watch: null, ...server },
	});
	closers.push(() => started.close());
	await started.listen();
	const port = () =>
		(started.httpServer?.address() as AddressInfo | null)?.port;
	return { server: started, port, lines };
}

test.each(["dev", "preview"] as const)("%s ports never change", (kind) => {
	expect(choices("me/app:web", kind)).toMatchSnapshot();
});

describe.each(versions)("vite %s", (_version, vite) => {
	test("serves on the project's port", async () => {
		const name = project();
		const { port } = await dev({ name }, {}, vite);
		expect(port()).toBe(await projectPort({ name }));
	});

	test("keeps its port through a restart", async () => {
		const name = project();
		const { server, port } = await dev({ name }, {}, vite);
		await server.restart();
		expect(port()).toBe(await projectPort({ name }));
	});

	test("keeps a second choice through a restart", async () => {
		const name = project();
		const [first, second] = choices(name, "dev");
		await occupy(first as number, "127.0.0.1");
		const { server, port, lines } = await dev({ name }, {}, vite);
		expect(port()).toBe(second);
		expect(lines.join("\n")).toContain(`Port ${first} is taken`);
		await server.restart();
		expect(port()).toBe(second);
		expect(lines.join("\n").match(/is taken/g)).toHaveLength(1);
	});

	test("previews on a port of its own", async () => {
		const name = project();
		const preview = await vite.preview({
			root,
			configFile: false,
			logLevel: "silent",
			build: { outDir: "." },
			plugins: [plugin({ name })],
		});
		closers.push(() => preview.close());
		expect((preview.httpServer.address() as AddressInfo).port).toBe(
			await projectPort({ name, kind: "preview" }),
		);
	});

	test("whenTaken: fail refuses a port held on one interface", async () => {
		const name = project();
		const [first] = choices(name, "dev");
		await occupy(first as number, "127.0.0.1");
		await expect(dev({ name, whenTaken: "fail" }, {}, vite)).rejects.toThrow(
			`Port ${first} is taken`,
		);
	});

	test("whenTaken: fail keeps its port through a restart", async () => {
		const name = project();
		const { server, port } = await dev({ name, whenTaken: "fail" }, {}, vite);
		await server.restart();
		expect(port()).toBe(await projectPort({ name }));
	});

	test("counts up when all ten are taken", async () => {
		const name = project();
		const ports = choices(name, "dev");
		for (const port of ports) await occupy(port, "0.0.0.0");
		expect((await dev({ name }, {}, vite)).port()).toBe((ports[0] ?? 0) + 1);
	});

	test("leaves a port set by the user", async () => {
		const [own] = choices(project(), "dev");
		const { port } = await dev({ name: project() }, { port: own }, vite);
		expect(port()).toBe(own);
	});
});

test("a second copy takes the second choice", async () => {
	const name = project();
	const [first, second] = choices(name, "dev");
	await occupy(first as number, "0.0.0.0");
	expect((await dev({ name })).port()).toBe(second);
});

test.each(["::1", "127.0.0.1"])(
	"a port held on %s counts as taken",
	async (host) => {
		const name = project();
		const [first, second] = choices(name, "dev");
		await occupy(first as number, host);
		expect((await dev({ name })).port()).toBe(second);
	},
);

test("whenTaken: next counts up", async () => {
	const name = project();
	const [first = 0] = choices(name, "dev");
	await occupy(first, "0.0.0.0");
	expect((await dev({ name, whenTaken: "next" })).port()).toBe(first + 1);
});

test("Vite's strictPort refuses to move", async () => {
	const name = project();
	const [first = 0] = choices(name, "dev");
	await occupy(first, "::1");
	await occupy(first, "127.0.0.1");
	await expect(dev({ name }, { strictPort: true })).rejects.toThrow(
		"already in use",
	);
});

test("without a name, the root decides the port", async () => {
	const { port } = await dev({});
	expect(port()).toBe(await projectPort({ cwd: root }));
});

test("middleware mode is left alone", async () => {
	const server = await vite8.createServer({
		root,
		configFile: false,
		plugins: [plugin()],
		server: { middlewareMode: true, ws: false, watch: null },
	});
	closers.push(() => server.close());
	expect(server.config.server.port).toBeLessThan(10_000);
});

test("enabled: false leaves Vite's port", async () => {
	const { server } = await dev({ name: project(), enabled: false });
	expect(server.config.server.port).toBeLessThan(10_000);
});
