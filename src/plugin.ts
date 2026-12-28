import type { Server } from "node:http";
import type { Plugin, UserConfig } from "vite";
import { identify } from "./identity.ts";
import { choices, firstFree, type Kind } from "./ports.ts";

const NAME = "vite-plugin-stable-port";

export interface StablePortOptions {
	/**
	 * Off leaves Vite's own port.
	 * @default true, except under Vitest
	 */
	enabled?: boolean;
	/** Names the project, in place of its repository and folder. */
	name?: string;
	/**
	 * When the port is taken: move to the project's next stable port, count up to the
	 * next free one as Vite does, or fail to start.
	 * @default "stable"
	 */
	whenTaken?: "stable" | "next" | "fail";
}

/**
 * Ports this process is serving on. A restart picks its port before the old server lets
 * go, and would otherwise see its own port as taken.
 */
const held = new Map<string, number>();

type Section = "server" | "preview";

/** A port the user set stands, and in middleware mode Vite does not listen. */
function needsPort(config: UserConfig, section: Section): boolean {
	if (config[section]?.port !== undefined) return false;
	return section === "preview" || !config.server?.middlewareMode;
}

/** Preview takes the dev server's strictPort unless it has its own. */
function isStrict(config: UserConfig, section: Section): boolean {
	return config[section]?.strictPort ?? config.server?.strictPort ?? false;
}

async function available(key: string, ports: number[]): Promise<number> {
	return held.get(key) ?? (await firstFree(ports)) ?? (ports[0] as number);
}

/** The project's first choice of port, whether or not it is free. */
export async function stablePort(
	options: { cwd?: string; name?: string; kind?: Kind } = {},
): Promise<number> {
	const { cwd = process.cwd(), name, kind = "dev" } = options;
	const [port] = choices(name ?? (await identify(cwd)), kind);
	return port as number;
}

export function stablePortPlugin(options: StablePortOptions = {}): Plugin {
	const { name, whenTaken = "stable" } = options;
	// Vitest reads the same config and picks ports of its own.
	const enabled = options.enabled ?? !process.env.VITEST;
	let key: string | undefined;
	let moved: string | undefined;

	function hold(server: Pick<Server, "address" | "once">): void {
		const owner = key;
		if (!owner) return;
		server.once("listening", () => {
			const address = server.address();
			if (!address || typeof address === "string") return;
			held.set(owner, address.port);
			server.once("close", () => {
				if (held.get(owner) === address.port) held.delete(owner);
			});
		});
	}

	return {
		name: NAME,
		apply: (_config, env) => enabled && env.command === "serve",

		async config(config, { isPreview }) {
			const section = isPreview ? "preview" : "server";
			if (!needsPort(config, section)) return undefined;

			const kind = isPreview ? "preview" : "dev";
			const identity = name ?? (await identify(config.root ?? process.cwd()));
			key = `${kind}\0${identity}`;
			const ports = choices(identity, kind);
			const first = ports[0] as number;
			const moves = whenTaken === "stable" && !isStrict(config, section);
			const port = moves ? await available(key, ports) : first;
			if (port !== first) moved = `Port ${first} is taken, using ${port}`;
			const strictPort = whenTaken === "fail" ? { strictPort: true } : {};
			return { [section]: { port, ...strictPort } };
		},

		configResolved({ logger }) {
			if (moved) logger.info(`[${NAME}] ${moved}`);
		},

		configureServer({ httpServer }) {
			if (httpServer) hold(httpServer as Server);
		},

		configurePreviewServer({ httpServer }) {
			hold(httpServer as Server);
		},
	};
}
