# ressie

A local-first web app for building and editing LaTeX resumes through a structured form interface — no LaTeX knowledge required. Includes an in-browser WebAssembly LaTeX compiler with a live PDF preview that recompiles as you type, supporting four templates (**Jake's Resume**, **Awesome-CV**, **Deedy Resume**, and **Harvard CV**), plus a local **MCP `2026-07-28`** server and browser-native **WebMCP** interface for AI-assisted authoring and job tailoring.

## Privacy-First by Design

This is a privacy-oriented, local-first app.

- Resume content is edited and stored locally in your browser (`localStorage`).
- LaTeX compilation runs client-side in your browser via WebAssembly (`@siglum/engine`).
- The static production web build requires no backend server or account.
- The local MCP live bridge is **disabled by default** and connects to `127.0.0.1:3333` only when you explicitly opt in via the MCP Control modal.
- No sign-in or third-party tracking is built into the app.

---

## Features

- **Dashboard-based workflow** — create, search, open, duplicate, pin, archive, and delete resumes from a central dashboard
- **Custom tags** — add free-form tags to any resume (e.g. "internship", "ats-friendly", "google") directly from the dashboard card; filter the resume list by one or more tags
- **JSON import / export & AI helper** — import/export individual resumes or full backups as JSON, with built-in AI conversion prompts in the Help modal
- **Form-based editor** — edit every section through clean input fields instead of raw LaTeX
- **Template switcher** — choose between Jake's Resume, Awesome-CV, Deedy Resume, and Harvard CV
- **Live PDF preview** — auto-compiles in-browser 1.5 s after you stop typing; side-by-side with the editor
- **Full screen PDF viewer** — expand the PDF preview to fill the entire screen for distraction-free review; exit with Esc or the close button
- **Version history & checkpoints** — periodic auto-saves, labeled manual checkpoints, filtering, inline rename, and safe restore via a slide-over drawer
- **Drag-and-drop sections** — reorder Education, Experience, Projects, Skills, and Certifications with a grab handle
- **Add / remove sections & entries** — add any section type, remove individual entries, or delete entire sections
- **Editable section titles** — rename any section inline
- **Bullet point editor** — add, edit, and remove bullet points per experience or project entry
- **Save / Export** — download the generated `.tex` source or compiled `.pdf` at any time
- **MCP `2026-07-28` & WebMCP control interface** — manage resumes, edit sections/bullets, create checkpoints, and generate LaTeX from Claude Desktop, Claude Code, Cursor, MCP Inspector, or WebMCP-capable browsers
- **Light & dark mode** — pure white (light) and true black (dark) with a dark purple accent, respects system preference, persists across sessions

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, `@dnd-kit`, `react-pdf` |
| LaTeX engine | `@siglum/engine` (TeX Live WebAssembly in a Web Worker) |
| Templates | [Jake's Resume](https://github.com/jakegut/resume), [Awesome-CV](https://github.com/posquit0/Awesome-CV), Deedy Resume, Harvard CV |
| MCP Control Interface | `@modelcontextprotocol/server` v2.4.0, `@modelcontextprotocol/node` v2.1.2, `@modelcontextprotocol/client` v2.4.0, `zod/v4`, W3C WebMCP (`document.modelContext`) |
| Testing | Node.js built-in test runner (`node --test`) |
| Deployment | Static build via GitHub Actions → GitHub Pages |

---

## Prerequisites

- **Node.js** ≥ 18 (Node 20+ recommended)

---

## Getting Started

### 1. Clone and install dependencies

```bash
git clone https://github.com/pjrus/ressie.git
cd ressie
npm install --legacy-peer-deps
```

### 2. Start the app

```bash
npm run dev
```

### 3. Open in browser

```
http://localhost:5173
```

### Available Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite dev server on `http://localhost:5173` |
| `npm run build` | Build static SPA bundle into `dist/` |
| `npm run preview` | Preview the production `dist/` bundle locally |
| `npm test` | Run all `node --test` unit and integration tests |
| `npm run mcp:stdio` | Start the local MCP `2026-07-28` server over stdio |
| `npm run mcp:http` | Start the local MCP Streamable HTTP + bridge server on `http://127.0.0.1:3333` |
| `npm run mcp:inspect` | Launch `@modelcontextprotocol/inspector` against `mcp/stdio.js` |

---

## MCP Control Interface (2026-07-28 & WebMCP)

Ressie implements the **Model Context Protocol (`2026-07-28`)** via TypeScript SDK v2 and browser-native **WebMCP** (`document.modelContext`) so AI assistants can inspect and edit résumés safely.

### Exposed MCP Capabilities

- **14 Tools (`ressie_*`)**: `ressie_list_resumes`, `ressie_get_resume`, `ressie_create_resume`, `ressie_update_resume_meta`, `ressie_update_header`, `ressie_update_settings`, `ressie_manage_section`, `ressie_manage_entry`, `ressie_replace_resume_content`, `ressie_duplicate_resume`, `ressie_delete_resume`, `ressie_manage_versions`, `ressie_generate_latex`, `ressie_import_export`
- **6 Resources**: `ressie://schema`, `ressie://templates`, `ressie://resumes`, `ressie://resumes/{id}`, `ressie://resumes/{id}/latex`, `ressie://resumes/{id}/versions`
- **3 Prompts**: `convert-cv-to-ressie`, `tailor-resume-to-job`, `review-resume-ats`
- **2 Skills over MCP (`io.modelcontextprotocol/skills`, SEP-2640)**: `ressie-resume-authoring` and `ressie-job-tailoring` in `mcp/skills/`

### Client Connection Quick Starts (Claude, Codex, Antigravity & General)

See [`docs/mcp-setup-guide.md`](docs/mcp-setup-guide.md) for the complete step-by-step setup guide, config file paths, custom `--store` / `RESSIE_MCP_STORE` options, and troubleshooting. All local transports persist to **`~/.ressie/resumes.json`** by default (`mcp/stdio.js` writes diagnostics strictly to `stderr` so `stdout` stays clean JSON-RPC).

#### 1. Claude (Claude Code CLI & Claude Desktop)

- **Claude Code CLI (stdio):**
  ```bash
  claude mcp add ressie -- node /absolute/path/to/ressie/mcp/stdio.js
  ```
- **Claude Code CLI (Streamable HTTP, with `npm run mcp:http` running):**
  ```bash
  claude mcp add --transport http ressie http://127.0.0.1:3333/mcp
  ```
- **Claude Desktop:** Add `"ressie"` under `"mcpServers"` in `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows: `%APPDATA%\Claude\claude_desktop_config.json`), then fully quit and restart Claude Desktop.

#### 2. Codex (OpenAI Codex CLI, IDE Extension & Desktop App)

- **Codex CLI (stdio):**
  ```bash
  codex mcp add ressie -- node /absolute/path/to/ressie/mcp/stdio.js
  ```
- **Codex CLI (Streamable HTTP, with `npm run mcp:http` running):**
  ```bash
  codex mcp add ressie --url http://127.0.0.1:3333/mcp
  ```
- **Manual `config.toml`** (`~/.codex/config.toml` or `.codex/config.toml`):
  ```toml
  [mcp_servers.ressie]
  command = "node"
  args = ["/absolute/path/to/ressie/mcp/stdio.js"]
  ```

#### 3. Antigravity (Antigravity CLI `agy`, App & IDE)

- **Antigravity CLI:**
  ```bash
  agy mcp add ressie -- node /absolute/path/to/ressie/mcp/stdio.js
  # or Streamable HTTP (requires "npm run mcp:http" running):
  agy mcp add --type http ressie http://127.0.0.1:3333/mcp
  ```
- **Antigravity App & IDE:** Add `"ressie"` to `~/.gemini/config/mcp_config.json` (global) or `<workspace>/.agents/mcp_config.json` using either `"command"`/`"args"` (`stdio`) or `"url": "http://127.0.0.1:3333/mcp"` (Streamable HTTP; legacy HTTP+SSE is unsupported).

#### 4. General (Any MCP Client — Cursor, VS Code, Windsurf & Beyond)

Any standard `stdio` MCP host works with:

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

### Local Streamable HTTP (`127.0.0.1:3333/mcp`)

```bash
npm run mcp:http
```

- Binds strictly to loopback `127.0.0.1` (default port `3333`) with `localhostHostValidation()` and `localhostOriginValidation()` DNS-rebinding guards and loopback-only CORS.
- Exposes stateless `2026-07-28` Streamable HTTP at `POST /mcp` (including `subscriptions/listen`), health status at `GET /health`, and opt-in browser bridge endpoints at `GET|PUT /bridge/state` and `GET /bridge/events`.

### Skills over MCP

The server loads `mcp/skills/ressie-resume-authoring` and `mcp/skills/ressie-job-tailoring` via `loadSkills` (`@modelcontextprotocol/server/ext/skills/node`), advertising `io.modelcontextprotocol/skills` in `server/discover` and serving verified `SKILL.md` guides over `skills/list`, `skills/get`, and `resources/read`.

### WebMCP In-Browser Control

In browsers supporting the W3C Web Machine Learning CG `document.modelContext` API, `src/mcp/webMcp.js` automatically registers **10 `ressie_*` tools** via `document.modelContext.registerTool(toolDef, { signal })` with `AbortController` cleanup — allowing in-browser AI assistants to read and update the active UI and `localStorage` directly without running Node.js.

### Opt-In Live Bridge

To keep browser state synchronized with external MCP clients (e.g., Claude Desktop or Cursor editing while you watch the live WASM PDF preview update):

1. Start `npm run mcp:http`.
2. Open **MCP Control** (`McpControlModal.jsx`) in Ressie's Dashboard or Editor toolbar.
3. Open the **Local Bridge** tab and click **Connect** (disabled by default; stored in `ressie:mcpBridgeConfig`).

Browser edits push to `PUT /bridge/state` and external MCP edits stream back over `GET /bridge/events` SSE.

### MCP Inspector

```bash
npm run mcp:inspect
```

Opens `@modelcontextprotocol/inspector` wired to `node mcp/stdio.js` so you can test `server/discover`, tools, resources, prompts, and skills interactively.

---

## App Flow

1. Open the app on the **Dashboard** to view all resumes.
2. Create a resume (name + template), or import an existing JSON resume.
3. Tag resumes with labels (e.g. "internship", "google") using the tag icon on each card; filter by tags using the tag filter bar.
4. Work in the **Editor** with side-by-side form and live PDF preview.
5. Change template from the **Resume Editor** section header when needed.
6. Auto-compile updates the preview after a short debounce, or use **Compile** manually.
7. Open **History** to review auto-saves, save named checkpoints, or restore an earlier snapshot.
8. Use **Full Screen** in the editor toolbar to review the PDF without distractions; press Esc or click "Exit Full Screen" to return.
9. Use **Save** to persist changes, then go **Back** to return to the Dashboard.

---

## Project Structure

```text
ressie/
├── .claude/
│   └── launch.json                   # Local launch configs (Vite :5173, MCP HTTP :3333)
├── .github/
│   └── workflows/
│       └── deploy.yml                # GitHub Actions: test, build & GitHub Pages deploy
├── index.html                        # App entry HTML & fonts/theme-color metadata
├── package.json                      # Dependencies & scripts (dev, build, test, mcp:*)
├── vite.config.js                    # Vite config (GitHub Pages base path & blake3 shim)
├── AGENTS.md                         # Coding agent instructions, MCP conventions & anti-patterns
├── ARCHITECTURE.md                   # System topology, data schemas, compile pipeline & security
├── DESIGN.md                         # Design system tokens & rules
├── ROADMAP.md                        # Product & engineering roadmap
├── docs/
│   ├── mcp-setup-guide.md          # Client connection guide (Claude, Codex, Antigravity & general)
│   ├── mcp-integration-plan.md       # MCP 2026-07-28 & WebMCP implementation plan
│   ├── version-history-ui-plan.md    # Version history UI implementation plan
│   └── mcp-guides/                   # Official MCP 2026-07-28, TS SDK v2 & WebMCP reference guides
├── mcp/                              # Local Node.js MCP 2026-07-28 server (not bundled in dist/)
│   ├── store.js                      # File-backed multi-resume store (~/.ressie/resumes.json)
│   ├── server.js                     # McpServer factory (14 tools, 6 resources, 3 prompts, skills)
│   ├── stdio.js                      # Stdio transport entry (serveStdio)
│   ├── http.js                       # Loopback Streamable HTTP + bridge server (127.0.0.1:3333)
│   └── skills/
│       ├── ressie-resume-authoring/  # Authoring workflow skill (SKILL.md)
│       └── ressie-job-tailoring/     # Tailoring & ATS review skill (SKILL.md)
└── src/
    ├── main.jsx                      # React entry point
    ├── App.jsx                       # Root app flow: dashboard, editor navigation, MCP/WebMCP wiring
    ├── App.css                       # Stylesheet entry importing src/styles/*
    ├── data/
    │   ├── defaultData.js            # Initial resume data model, settings & uid helper
    │   ├── resumeOperations.js       # Shared pure validation, normalization & immutable CRUD
    │   └── resumeOperations.test.js  # Unit tests for templates & resumeOperations
    ├── hooks/
    │   └── useMediaQuery.js          # Responsive breakpoint hook
    ├── latex/
    │   ├── wasmCompiler.js           # In-browser @siglum/engine WASM compiler queue
    │   ├── blake3-shim.js            # Pure-JS hash shim for Vite bundling
    │   ├── awesome-cv.cls            # Bundled Awesome-CV class file for WASM MEMFS
    │   ├── templates.js              # Canonical template registry & buildResumeLaTeX dispatcher
    │   ├── builder.js                # Data model → Jake's Resume LaTeX source
    │   ├── awesomecv-builder.js      # Data model → Awesome-CV LaTeX source
    │   ├── deedy-builder.js          # Data model → Deedy Resume LaTeX source
    │   ├── harvard-builder.js        # Data model → Harvard CV LaTeX source
    │   ├── builders.test.js          # Unit tests for escaping & all 4 LaTeX builders
    │   └── utils.js                  # Shared LaTeX escaping, URL & date range helpers
    ├── mcp/
    │   ├── toolCatalog.js            # Shared 14-tool MCP catalog metadata (server + modal UI)
    │   ├── webMcp.js                 # Browser WebMCP tool registration (document.modelContext)
    │   ├── webMcp.test.js            # Unit tests for WebMCP tools & AbortSignal cleanup
    │   ├── bridgeClient.js           # Opt-in localhost live bridge client
    │   └── bridgeClient.test.js      # Unit tests for bridge URL validation, sync & SSE
    ├── styles/
    │   ├── variables.css             # Theme tokens (light/dark, accent, typography)
    │   ├── base.css                  # Reset, typography rules, toolbar, buttons
    │   ├── dashboard.css             # Dashboard cards, tags, filters, modals
    │   ├── editor.css                # Split layout, form fields, PDF viewer, history drawer
    │   ├── mcp.css                   # MCP Control modal styling
    │   └── responsive.css            # Mobile sheet & drawer adjustments
    ├── utils/
    │   ├── storageManager.js         # localStorage persistence, JSON import/export & backups
    │   ├── storageManager.test.js    # Unit tests for storageManager
    │   ├── thumbnailManager.js       # Resume card thumbnail capture via native <canvas>
    │   ├── versionManager.js         # Version snapshot helpers
    │   └── versionManager.test.js    # Unit tests for versionManager
    └── components/
        ├── Dashboard.jsx             # Resume list, search, tag filter, backup & quick actions
        ├── Editor.jsx                # Form + live PDF preview workspace & fullscreen overlay
        ├── FormPane.jsx              # Section editors & drag-and-drop reordering
        ├── PdfViewer.jsx             # PDF preview with zoom controls
        ├── VersionHistoryDrawer.jsx  # Version checkpoints & restore drawer
        ├── McpControlModal.jsx       # WebMCP status, opt-in live bridge & MCP client snippets
        ├── CreateResumeModal.jsx     # New resume dialog
        ├── ImportResumeModal.jsx     # JSON resume import dialog
        ├── HelpModal.jsx             # JSON schema & AI conversion prompts
        └── QuickActionsMenu.jsx      # Card actions (rename, duplicate, archive, etc.)
```

---

## Documentation & Reference Guides

- [`AGENTS.md`](AGENTS.md) — Repo conventions, LaTeX/domain purity rules, MCP `2026-07-28` & SDK v2 patterns, and explicit anti-patterns.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — End-to-end system diagrams, schemas, `localStorage` keys, compile pipeline, and security boundaries.
- [`docs/mcp-setup-guide.md`](docs/mcp-setup-guide.md) — Step-by-step connection guides for Claude, Codex, Antigravity, and general MCP clients (`stdio`, Streamable HTTP, and WebMCP).
- [`docs/mcp-integration-plan.md`](docs/mcp-integration-plan.md) — Detailed design specification for the MCP `2026-07-28` and WebMCP control interface.
- [`docs/mcp-guides/`](docs/mcp-guides/README.md) — Local mirror of official MCP `2026-07-28` specification docs, TypeScript SDK v2 guides, and W3C WebMCP reference.

---

## Supported Section Types

| Section | Fields |
|---|---|
| **Header** | Name, Phone, Email, LinkedIn, Website |
| **Education** | Institution, Location, Degree / Description, Dates |
| **Experience** | Role, Company, Location, Dates, Bullet points |
| **Projects** | Name, Dates, Technologies, Link (optional), Bullet points |
| **Technical Skills** | Category label + skills (repeating rows) |
| **Awards / Certifications** | One text item + optional URL per entry |

---

## Theming

Colors are defined as CSS custom properties in `src/styles/variables.css`:

| Variable | Light | Dark |
|---|---|---|
| `--bg-base` | `#ffffff` | `#000000` |
| `--bg-surface` | `#ffffff` | `#0a0a0b` |
| `--accent` | `#581c87` | `#9333ea` |
| `--tx-primary` | `#111113` | `#f5f5f5` |

Toggle with the ☀️ / 🌙 button in the top toolbar. Preference is saved to `localStorage`.

---

## Notes

- **Special characters** — the LaTeX builders automatically escape `&`, `%`, `$`, `#`, `_`, `{`, `}`, `^`, `~`, and `\` in all form fields, so you can type plain text freely.
- **First compile** — `@siglum/engine` fetches its WASM runtime and required TeX Live bundles on the first compile and caches them in browser storage for subsequent compiles.
