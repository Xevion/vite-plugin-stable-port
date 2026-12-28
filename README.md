# vite-plugin-stable-port

Gives every project its own Vite port, the same one every time. No more 5173, 5174, 5175 depending on what you started first.

```bash
bun add -d vite-plugin-stable-port # or npm install -D, pnpm add -D
```

```ts
import { defineConfig } from "vite";
import stablePort from "vite-plugin-stable-port";

export default defineConfig({
	plugins: [stablePort()],
});
```

```
➜  Local:   http://localhost:14662/
```

Needs Vite 5.4.12 or later and Node 22.12 or later. So far it has only been tested on Linux.

## How the port is chosen

The port comes from the project's Git remote and its folder in the repository, such as `you/shop` and `packages/web`. That makes it the same on every machine and after moving the project, and it keeps projects apart when their `package.json` files are all named `web`.

- A Git worktree gets a port of its own, so it can run beside the main copy.
- `vite preview` gets a different port from `vite dev`.
- Without a remote, the repository's folder name is used. Without Git, the project's folder name.
- Renaming the repository or moving the project inside it changes the port. Set `name` to avoid that.

Ports are between 10000 and 32767, below the ones systems hand out for temporary use. Two projects can still land on the same port, but it only matters while both are running.

A port you set yourself always wins, in the config or with `--port`.

## When the port is taken

Each project has ten ports in a fixed order. A second copy of a project takes the next one, so it is predictable too, and says so at startup.

## Options

| Option | Default | |
| --- | --- | --- |
| `whenTaken` | `"stable"` | `"next"` counts up as Vite does. `"fail"` refuses to start. |
| `name` | | Names the project yourself. |
| `enabled` | `true` | `false` leaves Vite's own port. Off by default under Vitest. |

Vite's `strictPort: true` works like `"fail"`.

## Using the port elsewhere

```bash
stable-port            # the project in this folder
stable-port web        # the one in ./web
stable-port --preview
stable-port --json     # its name and all ten ports
```

This prints the first choice, whether or not a server is running on it. In a config file:

```ts
import stablePort, { stablePort as portOf } from "vite-plugin-stable-port";

const port = await portOf();
```

## Before you switch a project over

Look for the old port elsewhere first. These break when it changes:

- OAuth redirect URLs, which the provider has to know about
- CORS allowlists and backends that forward to Vite
- `server.hmr.clientPort`, which has to match the port
- Tauri's `devUrl`
- `baseURL` in Playwright and similar tools

If something outside the project needs a fixed port, keep setting it by hand. `localStorage` is also kept per port, so it starts out empty.

## License

MIT
