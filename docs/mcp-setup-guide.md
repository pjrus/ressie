# Ressie MCP Connection Guide

Connect **Claude**, **Codex**, **Antigravity**, or any **Model Context Protocol (MCP)** client to Ressie's local MCP server so AI assistants can inspect, author, tailor, and compile your résumés cleanly.

---

## Overview & Prerequisites

- **Node.js 20+** and dependencies installed in your local clone:
  ```bash
  git clone <your-ressie-repo-url> /absolute/path/to/ressie
  cd /absolute/path/to/ressie
  npm install --legacy-peer-deps
  ```
- Always replace `/absolute/path/to/ressie` in the snippets below with the actual absolute path to your local clone (for example `/Users/you/ressie`).

### Choose a Transport

Both local transports operate against the same multi-résumé JSON store at **`~/.ressie/resumes.json`** (override with `--store <path>` or the `RESSIE_MCP_STORE` environment variable):

| Transport | Entry Point / URL | Best For |
|---|---|---|
| **Local `stdio`** *(simplest default)* | `node /absolute/path/to/ressie/mcp/stdio.js` | Host app launches and manages the MCP server automatically on demand. |
| **Local Streamable HTTP** (`2026-07-28`) | `npm run mcp:http` → `http://127.0.0.1:3333/mcp` | Long-running local server + **Live Browser Sync** with the Ressie web UI (`127.0.0.1` loopback only). |

> **Optional Live Browser Sync:** Want external AI edits (from Claude, Codex, Antigravity, etc.) to appear live in Ressie's in-browser WASM PDF preview?
> 1. Run `npm run mcp:http` in a terminal.
> 2. Open Ressie in your browser (`npm run dev` or the hosted app), click **MCP Control**, open the **Local Bridge** tab, and click **Connect**.
> 3. Bridge sync is strictly opt-in and disabled by default (`ressie:mcpBridgeConfig`).

---

## 1. Claude (Claude Code CLI & Claude Desktop)

### Claude Code CLI

#### Stdio (Recommended Default)

```bash
claude mcp add ressie -- node /absolute/path/to/ressie/mcp/stdio.js
```

Useful optional flags:
- `-s user` — save globally in `~/.claude.json` so Ressie is available in every workspace.
- `-s project` — save to `.mcp.json` in your current project root.
- `-e RESSIE_MCP_STORE=/path/to/resumes.json` — point to a custom store file (put flags before `--`).

Verify the connection:

```bash
claude mcp list
# or inside an active Claude Code session:
/mcp
```

#### Streamable HTTP (With Live Bridge)

Start `npm run mcp:http` first, then register the loopback endpoint:

```bash
claude mcp add --transport http ressie http://127.0.0.1:3333/mcp
```

### Claude Desktop (`claude_desktop_config.json`)

Claude Desktop reads local MCP servers from its JSON configuration file:

- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- *(Or open **Claude Desktop → Settings → Developer → Edit Config**.)*

Add `"ressie"` under `"mcpServers"`:

```json
{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/absolute/path/to/ressie/mcp/stdio.js"]
    }
  }
}
```

To use a custom store file, add an `"env"` block:

```json
{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/absolute/path/to/ressie/mcp/stdio.js"],
      "env": {
        "RESSIE_MCP_STORE": "/absolute/path/to/custom-resumes.json"
      }
    }
  }
}
```

> **Important:** After saving `claude_desktop_config.json`, completely quit (**⌘Q** on macOS / Exit tray on Windows) and relaunch Claude Desktop for it to detect the server.

---

## 2. Codex (OpenAI Codex CLI, IDE Extension & Desktop App)

OpenAI Codex CLI, the Codex IDE extension, and the Codex desktop app share configuration in **`~/.codex/config.toml`** (and support project-scoped **`.codex/config.toml`** inside trusted repositories).

### Codex CLI (`codex mcp add`)

#### Stdio (Recommended Default)

```bash
codex mcp add ressie -- node /absolute/path/to/ressie/mcp/stdio.js
```

Optional custom store override:

```bash
codex mcp add ressie --env RESSIE_MCP_STORE=/path/to/resumes.json -- node /absolute/path/to/ressie/mcp/stdio.js
```

#### Streamable HTTP (With Live Bridge)

Start `npm run mcp:http` first, then register the local HTTP endpoint:

```bash
codex mcp add ressie --url http://127.0.0.1:3333/mcp
```

### Manual Configuration in `config.toml`

Add one of the following blocks to **`~/.codex/config.toml`** (global) or **`<workspace>/.codex/config.toml`** (project-scoped):

#### Stdio (`config.toml`)

```toml
[mcp_servers.ressie]
command = "node"
args = ["/absolute/path/to/ressie/mcp/stdio.js"]

# Optional: override the default ~/.ressie/resumes.json store path
# [mcp_servers.ressie.env]
# RESSIE_MCP_STORE = "/absolute/path/to/custom-resumes.json"
```

#### Streamable HTTP (`config.toml`)

```toml
[mcp_servers.ressie]
url = "http://127.0.0.1:3333/mcp"
```

Verify in your terminal or inside a Codex session:

```bash
codex mcp list
codex mcp show ressie
# or inside a Codex TUI session:
/mcp
```

---

## 3. Antigravity (Antigravity CLI `agy`, Antigravity App & Antigravity IDE)

All Antigravity surfaces support both local **stdio** and **Streamable HTTP** (`2026-07-28` / `2025-03-26`). Legacy HTTP+SSE (`2024-11-05`) is not supported by Antigravity.

### Antigravity CLI (`agy mcp add`)

#### Stdio (Recommended Default)

```bash
agy mcp add ressie -- node /absolute/path/to/ressie/mcp/stdio.js
```

Optional custom store override:

```bash
agy mcp add -e RESSIE_MCP_STORE=/path/to/resumes.json ressie -- node /absolute/path/to/ressie/mcp/stdio.js
```

#### Streamable HTTP (With Live Bridge)

Start `npm run mcp:http` first, then run:

```bash
agy mcp add --type http ressie http://127.0.0.1:3333/mcp
```

Verify and manage from the terminal or interactively inside the prompt panel:

```bash
agy mcp list
# or inside an Antigravity CLI prompt session:
/mcp
```

### Antigravity App & Antigravity IDE (`mcp_config.json`)

Antigravity App, Antigravity IDE, and Antigravity CLI read custom server definitions from:
- **Global configuration:** `~/.gemini/config/mcp_config.json`
- **Workspace configuration:** `<workspace>/.agents/mcp_config.json`

Where to open the config from the UI:
- **Antigravity App:** **Customizations → Installed → MCP Servers → Copy Config File Path**
- **Antigravity IDE:** **… (top of agent side panel) → MCP Servers → Manage MCP Servers → View raw config**

#### Stdio (`mcp_config.json`)

```json
{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/absolute/path/to/ressie/mcp/stdio.js"]
    }
  }
}
```

#### Streamable HTTP (`mcp_config.json`)

With `npm run mcp:http` running (`url` and `serverUrl` are both accepted by Antigravity):

```json
{
  "mcpServers": {
    "ressie": {
      "url": "http://127.0.0.1:3333/mcp"
    }
  }
}
```

---

## 4. General Guide (Any MCP Client, Cursor, VS Code, Windsurf, Inspector & WebMCP)

If you use another MCP host (Cursor, VS Code, Windsurf, Zed, Goose, custom agent harnesses, etc.), use the standard `stdio`, `Streamable HTTP`, or browser-native `WebMCP` options below.

### Which Integration Should I Use?

| Mode | Requires Node Running? | Persistent Store | Live Browser Preview Sync |
|---|---|---|---|
| **Local `stdio`** | Spawned automatically by host | `~/.ressie/resumes.json` | Start `npm run mcp:http` and click **Connect** in **MCP Control → Local Bridge** |
| **Streamable HTTP (`2026-07-28`)** | Yes (`npm run mcp:http`) | `~/.ressie/resumes.json` | Yes (connect **Local Bridge** to push/pull via SSE) |
| **WebMCP (`document.modelContext`)** | No (runs inside browser tab) | Browser `localStorage` | Direct (edits the active tab UI live) |

### Generic `stdio` Configuration (JSON)

Most desktop editors (Cursor `.cursor/mcp.json`, Windsurf `mcp_config.json`, etc.) use the standard `"mcpServers"` object:

```json
{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/absolute/path/to/ressie/mcp/stdio.js"]
    }
  }
}
```

Optional overrides:
- **CLI arg:** `["/absolute/path/to/ressie/mcp/stdio.js", "--store", "/path/to/resumes.json"]`
- **Env var:** `"env": { "RESSIE_MCP_STORE": "/path/to/resumes.json" }`
- **Legacy client compatibility:** If an older MCP host rejects `2026-07-28` negotiation, `mcp/stdio.js` defaults to `--legacy-compat auto` (pass `--legacy-reject` only if you want to enforce strict modern-only negotiation).

### Generic Streamable HTTP (`2026-07-28`)

1. Start the local HTTP + bridge server:
   ```bash
   npm run mcp:http
   ```
2. Verify it is healthy on loopback:
   ```bash
   curl http://127.0.0.1:3333/health
   ```
3. Point your client at **`http://127.0.0.1:3333/mcp`**:

```json
{
  "mcpServers": {
    "ressie-http": {
      "type": "streamable-http",
      "url": "http://127.0.0.1:3333/mcp"
    }
  }
}
```

> **Security Notes:**
> - `mcp/http.js` binds strictly to loopback **`127.0.0.1:3333`** (`PORT` env var or `--port <n>` overrides the port).
> - Every request is protected by `localhostHostValidation()` and `localhostOriginValidation()` to block DNS rebinding attacks.

### Testing with MCP Inspector

Run the official inspector directly against Ressie's stdio server to test tools (`ressie_*`), resources (`ressie://*`), prompts, and SEP-2640 skills interactively:

```bash
npm run mcp:inspect
```

### In-Browser WebMCP (`document.modelContext`)

When opened in a browser or extension exposing `document.modelContext.registerTool` (W3C Web Machine Learning CG WebMCP standard), Ressie automatically registers **10 `ressie_*` tools** using `AbortController` `{ signal }` cleanup — no Node server or local bridge needed. Open **MCP Control → Overview** inside Ressie to inspect live registration status.

### Troubleshooting

- **Server fails to start from GUI app:** Desktop apps on macOS/Windows sometimes don't inherit NVM or Homebrew `PATH`. Replace `"node"` with the full path from `which node` (for example `/opt/homebrew/bin/node` or `~/.nvm/versions/node/v20.x.x/bin/node`).
- **Relative path errors:** Always pass an absolute path to `/absolute/path/to/ressie/mcp/stdio.js`.
- **Changes not visible in the browser PDF preview:** Both `mcp:stdio` and `mcp:http` reload external disk edits automatically, **and** your browser tab must have **MCP Control → Local Bridge** connected (while `npm run mcp:http` is running) for edits to stream into the open tab.
- **Debugging stdout/stderr:** `mcp/stdio.js` reserves `stdout` strictly for JSON-RPC frames and logs all diagnostics to `stderr`. Run `npm run mcp:stdio` manually in a terminal or check your host's MCP log panel if a launch fails.
