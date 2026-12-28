import { createHash } from "node:crypto";
import { createServer } from "node:net";

export type Kind = "dev" | "preview";

/** Below where Linux, macOS and Windows hand out temporary ports. */
const FIRST = 10_000;
const LAST = 32_767;

/** The one port in the range that browsers refuse to open. */
const BLOCKED = 10_080;

/** How many ports a project has of its own. */
const CHOICES = 10;

/** Every interface, then loopback, which another server can hold on its own. */
const HOSTS = ["0.0.0.0", "::", "127.0.0.1", "::1"];

/** A project's ports in the order they are tried. */
export function choices(identity: string, kind: Kind): number[] {
	const ports = new Set<number>();
	for (let attempt = 0; ports.size < CHOICES; attempt++) {
		const hash = createHash("sha256")
			.update(`${identity}\0${kind}\0${attempt}`)
			.digest();
		const port = FIRST + (hash.readUInt32BE(0) % (LAST - FIRST + 1));
		if (port !== BLOCKED) ports.add(port);
	}
	return [...ports];
}

function canListen(port: number, host: string): Promise<boolean> {
	return new Promise((resolve) => {
		const server = createServer();
		server.once("error", ({ code }: NodeJS.ErrnoException) =>
			// Anything else is a host this machine lacks, such as IPv6.
			resolve(code !== "EADDRINUSE" && code !== "EACCES"),
		);
		server.listen({ port, host, exclusive: true }, () =>
			server.close(() => resolve(true)),
		);
	});
}

export async function isFree(port: number): Promise<boolean> {
	// One at a time, since these would get in each other's way.
	for (const host of HOSTS) {
		if (!(await canListen(port, host))) return false;
	}
	return true;
}

export async function firstFree(
	ports: Iterable<number>,
): Promise<number | undefined> {
	for (const port of ports) {
		if (await isFree(port)) return port;
	}
	return undefined;
}

/** Every port from `port` up. */
export function* countUp(port: number): Generator<number> {
	for (let next = port; next <= 65_535; next++) yield next;
}
