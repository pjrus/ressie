# MCP Control Interface (2026-07-28 & WebMCP) — Implementation Plan

## Goal

Expose Ressie's structured résumé state, LaTeX templates, and editing workflows to external AI agents (Claude Desktop, Claude Code, Cursor, MCP Inspector) and in-browser AI assistants while keeping Ressie's production web build **100% static, privacy-first, and local-first**.

Specifically, this plan covers:
1. A pure, framework-free shared domain layer (`src/latex/templates.js`, `src/data/resumeOperations.js`) usable identically in browser ES modules and Node.js.
2. A local **MCP `2026-07-28`** server (`mcp/`) built with TypeScript SDK v2 (`@modelcontextprotocol/server` v2.4.0, `@modelcontextprotocol/node` v2.1.2, `zod/v4`) serving **stdio** and **Streamable HTTP** (`127.0.0.1:3333`) with tools, resources, prompts, and **Skills over MCP** (`io.modelcontextprotocol/skills`).
3. Browser-native **WebMCP** (`src/mcp/webMcp.js` via `document.modelContext.registerTool`) plus an **opt-in localhost live bridge** (`src/mcp/bridgeClient.js`, `src/components/McpControlModal.jsx`) that syncs browser `localStorage` state with the local MCP server only when explicitly enabled by the user.

---

## Privacy-First & Security Constraints

- **Zero mandatory backend**: `npm run build` (`vite build`) produces a pure static bundle for GitHub Pages (`.github/workflows/deploy.yml`). No Node/MCP packages or server code are bundled into `dist/`.
- **Local-only storage**: Browser state continues to live in `localStorage` (`ressie:*` keys). The standalone Node MCP server persists local workspaces to `~/.ressie/resumes.json` (configurable via env/store options) when invoked by a local host.
- **Opt-in live bridge**: Browser ↔ local MCP bridge sync (`src/mcp/bridgeClient.js`) is **disabled by default** (`ressie:mcpBridgeConfig`) and only connects when the user explicitly turns it on in `McpControlModal.jsx`.
- **Loopback-only & DNS-rebinding defense**: The HTTP server (`mcp/http.js`) binds exclusively to `127.0.0.1`, wraps `createMcpHandler` with `toNodeHandler`, and validates every request with `localhostHostValidation()` and `localhostOriginValidation()` from `@modelcontextprotocol/node` plus strict loopback-only CORS headers.
- **Stateless MCP `2026-07-28` compliance**: No `initialize` session state or `Mcp-Session-Id`; per-request `McpServer` factories (`createMcpHandler` / `serveStdio`), `server/discover`, `resultType`, caching hints (`ttlMs`, `cacheScope`), and `stderr`-only logging on stdio.

---

## Architecture Overview

### 1. Shared Pure Domain Layer (`src/latex/templates.js`, `src/data/resumeOperations.js`)

Both the React SPA (`src/`) and the Node.js MCP server (`mcp/`) consume the same pure ES module domain logic with zero DOM, `localStorage`, Node builtin, or Vite (`?url` / `?raw`) dependencies:

- **`src/latex/templates.js`**:
  - `TEMPLATES` registry for `'jakes'`, `'awesomecv'`, `'deedy'`, and `'harvard'` (each with `id`, `label`, `description`, `build`, `defaults`).
  - `VALID_TEMPLATE_IDS`, `TEMPLATE_LABELS`, `getTemplateDefaults(templateId)`, and `buildResumeLaTeX(data, settings)`.
- **`src/data/resumeOperations.js`**:
  - Constants & schema helpers: `VALID_SECTION_TYPES`, `VALID_MONTHS`, `DEFAULT_SECTION_TITLES`, `emptyDateRange()`, `getRessieJsonSchema()`.
  - Validation & normalization: `normalizeDateRange`, `createEmptyEntry`, `normalizeEntry`, `normalizeHeader`, `normalizeSection`, `normalizeResumeData`, `normalizeSettings`, `applySettingsPatch`.
  - Pure immutable mutations: `patchHeader`, `addSectionToData`, `updateSectionInData`, `removeSectionFromData`, `reorderSectionsInData`, `addEntryToSection`, `updateEntryInSection`, `removeEntryFromSection`.
  - Inspection: `summarizeResume({ metadata, data, settings, versions })` returning section counts, entry counts, bullet counts, approximate word count, and version count.

### 2. Local MCP `2026-07-28` Server (`mcp/`)

#### Storage & State (`mcp/store.js`)
- Persists local multi-résumé state, metadata, settings, and version snapshots (`MAX_VERSIONS = 20`) to `~/.ressie/resumes.json` (`DEFAULT_STORE_PATH`, overridable via `--store <path>` or `RESSIE_MCP_STORE`), with atomic writes and change notification hooks for live HTTP bridge clients.

#### Server Factory (`mcp/server.js`)
Uses `McpServer` + `ResourceTemplate` from `@modelcontextprotocol/server`, `zod/v4` input/output schemas, and `loadSkills` from `@modelcontextprotocol/server/ext/skills/node`:

**14 Tools (`ressie_*`)**:

| Tool | Purpose |
|---|---|
| `ressie_list_resumes` | List résumé summaries (filterable by archived/pinned/tags/search) |
| `ressie_get_resume` | Read full metadata, structured `data`, `settings`, and version count for a résumé |
| `ressie_create_resume` | Create a new résumé draft with optional template, header, sections, tags, and settings |
| `ressie_update_resume_meta` | Update `name`, `tags`, `pinned`, or `archived` metadata flags |
| `ressie_update_header` | Patch `header` contact fields (`name`, `phone`, `email`, `linkedin`, `website`) |
| `ressie_update_settings` | Patch template choice and typography/margin/Deedy layout settings |
| `ressie_manage_section` | Add, update, remove, or reorder résumé sections |
| `ressie_manage_entry` | Add, update, or remove individual entries inside a section |
| `ressie_replace_resume_content` | Atomically replace normalized `data` (and optionally `settings`) with auto-checkpoint safety |
| `ressie_duplicate_resume` | Clone an existing résumé under a new name |
| `ressie_delete_resume` | Archive a résumé by default, or permanently delete it when `confirm: true` is supplied |
| `ressie_manage_versions` | List, create labeled checkpoints, rename, restore, or delete versions |
| `ressie_generate_latex` | Render complete `.tex` source via `buildResumeLaTeX` (with optional `.cls` notice for Awesome-CV) |
| `ressie_import_export` | Import or export single-résumé JSON or full backup bundles |

**6 Resources**:

| URI | Type | Purpose |
|---|---|---|
| `ressie://schema` | Static (`application/json`) | Ressie single-résumé JSON Schema (`getRessieJsonSchema()`) |
| `ressie://templates` | Static (`application/json`) | Supported templates, labels, descriptions, and default settings |
| `ressie://resumes` | Static (`application/json`) | Summary list of all résumés in the store |
| `ressie://resumes/{id}` | `ResourceTemplate` (`application/json`) | Full structured record for one résumé |
| `ressie://resumes/{id}/latex` | `ResourceTemplate` (`application/x-tex`) | Rendered LaTeX source for one résumé |
| `ressie://resumes/{id}/versions` | `ResourceTemplate` (`application/json`) | Saved version snapshots/checkpoints for one résumé |

**3 Prompts**:

| Prompt | Purpose |
|---|---|
| `convert-cv-to-ressie` | Guide the assistant to parse raw CV/résumé text into valid Ressie sections and import/create a draft |
| `tailor-resume-to-job` | Guide targeted bullet & skills alignment against a pasted job description while preserving truthfulness |
| `review-resume-ats` | Perform an ATS, clarity, quantification, and 1-page density audit on a stored résumé |

**Skills over MCP (`mcp/skills/`)**:
- Loaded via `loadSkills` (`@modelcontextprotocol/server/ext/skills/node`) and attached via `skills.attach(server)` (`io.modelcontextprotocol/skills`, SEP-2640):
  - `mcp/skills/ressie-resume-authoring/SKILL.md` (+ `references/schema-and-templates.md`) — structured schema conventions, LaTeX-safe plain text rules, template selection, and editing workflow.
  - `mcp/skills/ressie-job-tailoring/SKILL.md` (+ `references/ats-checklist.md`) — non-destructive checkpointing, keyword alignment, bullet tightening, and ATS review workflow.

#### Transports & HTTP Endpoints (`mcp/stdio.js`, `mcp/http.js`)
- **`mcp/stdio.js`**: Launches `serveStdio(() => createRessieMcpServer(...))` from `@modelcontextprotocol/server/stdio`; logs diagnostics strictly to `stderr` (`console.error`), never `stdout`.
- **`mcp/http.js`**: Serves `createMcpHandler` via `toNodeHandler` on `127.0.0.1` (default port `3333`) protected by `localhostHostValidation()` and `localhostOriginValidation()`, exposing:
  - `POST /mcp` — Stateless Streamable HTTP (`2026-07-28` + stateless legacy fallback) and `subscriptions/listen` SSE stream.
  - `GET /health` — Loopback health/version status check (`200 OK` JSON).
  - `GET /bridge/state` & `PUT /bridge/state` — Snapshot pull/push synchronization endpoints for the opt-in browser bridge (`pullBridgeState` / `pushBridgeState`).
  - `GET /bridge/events` — Server-Sent Events stream (`connected`, `store_updated`) pushing store mutations from MCP tools back to an opted-in browser tab.

### 3. Browser-Native WebMCP & Opt-In Live Bridge (`src/mcp/`, `src/components/McpControlModal.jsx`, `src/styles/mcp.css`)

- **`src/mcp/webMcp.js`**:
  - Feature-detects `document.modelContext?.registerTool` via `detectWebMcpTarget()` (W3C Web Machine Learning CG WebMCP standard).
  - Registers **10 in-browser tools** (`WEBMCP_TOOL_SPECS`) via `registerRessieWebMcpTools()` using an `AbortController` `{ signal }` for automatic teardown on unmount or state reset, giving browser AI agents direct access to active editor/dashboard state (`localStorage` + React callbacks) without running Node.js.
  - Exposes: `ressie_list_resumes`, `ressie_get_active_resume`, `ressie_open_resume`, `ressie_create_resume`, `ressie_update_header`, `ressie_manage_section`, `ressie_manage_entry`, `ressie_update_settings`, `ressie_save_checkpoint`, `ressie_generate_latex`.
- **`src/mcp/bridgeClient.js`**:
  - Optional browser client persisting config in `localStorage` (`ressie:mcpBridgeConfig`: `{ enabled: false, autoSync: true, url: 'http://127.0.0.1:3333' }`), strictly validating loopback URLs (`isLoopbackUrl`, `normalizeBridgeUrl`).
  - When enabled, pushes browser backup snapshots via `PUT http://127.0.0.1:3333/bridge/state` (`pushBridgeState`), pulls via `GET /bridge/state` (`pullBridgeState`), reconciles into `localStorage` via `applyBridgeBackupToLocalStorage()` (preserving thumbnails), and subscribes to `GET http://127.0.0.1:3333/bridge/events` SSE (`subscribeBridgeEvents`) so edits from external MCP hosts appear live in the open Ressie UI and re-trigger WASM PDF compilation.
- **`src/components/McpControlModal.jsx`** & **`src/styles/mcp.css`**:
  - Accessible from Dashboard/Editor toolbars using Ressie's square-corner ledger UI tokens (`src/styles/variables.css`).
  - Displays WebMCP availability (`document.modelContext` status) and tool catalog, opt-in Local Bridge toggle + endpoint URL + connection status + manual push/pull sync controls, and copyable Claude Desktop / Claude Code / Cursor stdio & HTTP MCP client snippets.

---

## Verification Checklist

1. **Automated Unit & Integration Tests**:
   ```bash
   npm test
   ```
   Verify `src/data/resumeOperations.test.js`, `src/latex/builders.test.js`, `src/utils/storageManager.test.js`, `src/utils/versionManager.test.js`, `src/mcp/webMcp.test.js`, `src/mcp/bridgeClient.test.js`, and MCP server/store/protocol tests (in-process `Client` + `handler.fetch`) all pass.
2. **Static Production Build**:
   ```bash
   npm run build
   ```
   Verify `vite build` succeeds cleanly with zero Node builtin or `@modelcontextprotocol/server` imports leaking into `dist/`.
3. **MCP Protocol & Inspector Verification**:
   - Run `npm run mcp:inspect` (`npx @modelcontextprotocol/inspector node mcp/stdio.js`) to inspect `server/discover`, `tools/list` (14 tools), `resources/list` + `resources/templates/list` (6 resources), `prompts/list` (3 prompts), and `skills/list` (2 skills).
   - Start `npm run mcp:http`, check `curl http://127.0.0.1:3333/health`, and verify `Host`/`Origin` validation rejects spoofed headers with `403`.
   - Enable the bridge in `McpControlModal.jsx` against the running local HTTP server and verify bidirectional sync updates the editor and live PDF preview.
