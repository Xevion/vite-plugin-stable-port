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

Needs Vite 5 or later and Node 22.12 or later.

## How the port is chosen

The port comes from the project's Git remote and its folder in the repository, such as `you/shop` and `packages/web`. So it is the same on every machine that clones the repository, and projects stay apart even when their `package.json` files are all named `web`.

- A Git worktree gets a port of its own, so it can run beside the main copy.
- `vite preview` gets a different port from `vite dev`.
- Without a remote, the repository's folder name is used. Without Git, the project's folder name.
- Adding a remote, renaming the repository or moving the project inside it changes the port. Set `name` to avoid that.

Ports are between 10000 and 32767, below the ones systems hand out for temporary use. Two projects can still land on the same port, but it only matters while both are running.

A port you set yourself always wins, in the config or with `--port`. Frameworks that pick the port themselves, such as Astro, ignore this one: pass them the port from `projectPort` below.

## When the port is taken

Each project has ten ports in a fixed order. If the first is taken, by another clone or an unrelated program, Vite starts on the next one and says so.

## Options

| Option | Default | |
| --- | --- | --- |
| `whenTaken` | `"stable"` | `"next"` counts up as Vite does. `"fail"` refuses to start. |
| `name` | | Names the project yourself. Worktrees still get their own ports. |
| `enabled` | `true` | `false` leaves Vite's own port. |

## Using the port elsewhere

```bash
npx stable-port            # the project in this folder
npx stable-port web        # the one in ./web
npx stable-port --preview
npx stable-port --json     # its name and all ten ports
```

This prints the first choice, whether or not a server is running on it. In code:

```ts
import { projectPort } from "vite-plugin-stable-port";

const port = await projectPort({ cwd: "apps/web" });
```

## Before you switch a project over

These break when the port changes:

- OAuth redirect URLs, which the provider has to know about
- CORS allowlists and backends that forward to Vite
- `server.hmr.clientPort`, which has to match the port
- Tauri's `devUrl`
- `baseURL` in Playwright

If something outside the project needs a fixed port, keep setting it by hand. `localStorage` is also kept per port, so it starts out empty.

## License

MIT
