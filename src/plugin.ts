import type { Server } from "node:http";
import type { Logger, Plugin, UserConfig } from "vite";
import { identify } from "./identity.ts";
import { choices, countUp, firstFree, isFree, type Kind } from "./ports.ts";

const NAME = "vite-plugin-stable-port";

export interface StablePortOptions {
	/**
	 * Off leaves Vite's own port.
	 * @default true
	 */
	enabled?: boolean;
	/** Names the project, in place of its repository and folder. Worktrees stay apart. */
	name?: string;
	/**
	 * When the port is taken: move to the project's next stable port, count up to the
	 * next free one, or fail to start.
	 * @default "stable"
	 */
	whenTaken?: "stable" | "next" | "fail";
}

type Section = "server" | "preview";

/**
 * Ports this process is serving on. A restart picks its port before the old server lets
 * go, and would otherwise see its own port as taken. A second server for the same project
 * in one process is mistaken for a restart, and left to Vite to move.
 */
const held = new Map<string, number>();

/** A port the user set stands, and in middleware mode Vite does not listen. */
function needsPort(config: UserConfig, section: Section): boolean {
	if (config[section]?.port !== undefined) return false;
	return section === "preview" || !config.server?.middlewareMode;
}

/** Preview takes the dev server's strictPort unless it has its own. */
function isStrict(config: UserConfig, section: Section): boolean {
	return config[section]?.strictPort ?? config.server?.strictPort ?? false;
}

async function pick(
	ports: number[],
	whenTaken: NonNullable<StablePortOptions["whenTaken"]>,
): Promise<number> {
	const first = ports[0] as number;
	if (whenTaken === "fail") {
		if (await isFree(first)) return first;
		throw new Error(`[${NAME}] Port ${first} is taken`);
	}
	const own = whenTaken === "stable" ? await firstFree(ports) : undefined;
	return own ?? (await firstFree(countUp(first))) ?? first;
}

/** The port a project gets when it is free, for use outside Vite. */
export async function projectPort(
	options: { cwd?: string; name?: string; kind?: Kind } = {},
): Promise<number> {
	const { cwd = process.cwd(), name, kind = "dev" } = options;
	return choices(await identify(cwd, name), kind)[0] as number;
}

export function stablePort(options: StablePortOptions = {}): Plugin {
	const { enabled = true, name, whenTaken = "stable" } = options;
	let logger: Logger | undefined;
	let onListening: ((port: number) => void) | undefined;
	let onClose: (() => void) | undefined;

	function follow(server: Pick<Server, "address" | "once">): void {
		server.once("listening", () => {
			const address = server.address();
			if (!address || typeof address === "string") return;
			onListening?.(address.port);
			server.once("close", () => onClose?.());
		});
	}

	return {
		name: NAME,
		apply: (_config, env) => enabled && env.command === "serve",

		async config(config, { isPreview }) {
			const section = isPreview ? "preview" : "server";
			if (!needsPort(config, section)) return undefined;

			const kind = isPreview ? "preview" : "dev";
			const identity = await identify(config.root ?? process.cwd(), name);
			const key = `${kind}\0${identity}`;
			const ports = choices(identity, kind);
			const first = ports[0] as number;
			// Vite's own strictPort is left to Vite.
			const strict = whenTaken !== "fail" && isStrict(config, section);
			const restarted = held.get(key);
			const port = restarted ?? (strict ? first : await pick(ports, whenTaken));

			let actual: number | undefined;
			onClose = () => {
				if (held.get(key) === actual) held.delete(key);
			};
			onListening = (listening) => {
				actual = listening;
				held.set(key, listening);
				if (listening === port && port !== first && !restarted) {
					logger?.info(`[${NAME}] Port ${first} is taken, using ${port}`);
				}
			};
			return {
				[section]: { port, ...(whenTaken === "fail" && { strictPort: true }) },
			};
		},

		configResolved(resolved) {
			logger = resolved.logger;
		},

		configureServer({ httpServer }) {
			if (httpServer) follow(httpServer as Server);
		},

		configurePreviewServer({ httpServer }) {
			follow(httpServer as Server);
		},
	};
}
