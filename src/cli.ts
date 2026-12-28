#!/usr/bin/env node
import { parseArgs } from "node:util";
import { identify } from "./identity.ts";
import { choices } from "./ports.ts";

const USAGE = `Usage: stable-port [folder] [options]

Prints the port vite-plugin-stable-port gives the project in a folder, this one
unless named.

  --preview      The port of vite preview
  --name <name>  The plugin's name option, if the project sets it
  --json         The project's name and all its ports, in the order they are tried
  --help         Show this
`;

try {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			preview: { type: "boolean", default: false },
			name: { type: "string" },
			json: { type: "boolean", default: false },
			help: { type: "boolean", short: "h", default: false },
		},
	});
	if (positionals.length > 1) throw new Error("expected one folder");
	if (values.help) {
		process.stdout.write(USAGE);
	} else {
		const name = await identify(positionals[0] ?? ".", values.name);
		const ports = choices(name, values.preview ? "preview" : "dev");
		const output = values.json ? JSON.stringify({ name, ports }) : ports[0];
		process.stdout.write(`${output}\n`);
	}
} catch (error) {
	process.stderr.write(`stable-port: ${(error as Error).message}\n`);
	process.exitCode = 1;
}
