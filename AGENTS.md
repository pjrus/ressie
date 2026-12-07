# AGENTS.md

Instructions for AI coding agents and contributors working in the **Ressie** repository.

---

## 1. Repository Overview & Directory Layout

**Ressie** is a privacy-first, local-first LaTeX résumé workbench ("The Ledger & the Sheet"). Its primary web app is a 100% client-side React 18 SPA that compiles résumés to PDF in-browser via WebAssembly (`@siglum/engine`). It also ships a local **MCP `2026-07-28`** server (`mcp/`) and browser **WebMCP** / opt-in live bridge (`src/mcp/`) sharing the exact same domain and LaTeX modules.

```text
ressie/
├── .github/workflows/deploy.yml   # CI: npm ci --legacy-peer-deps, npm test, npm run build -> Pages
├── .claude/launch.json            # Local launch presets (Vite dev :5173, MCP HTTP :3333)
├── index.html                     # Loads Bricolage Grotesque, IBM Plex Sans, IBM Plex Mono
├── package.json                   # ESM ("type": "module"), scripts, React/Vite/Siglum/MCP SDK v2 deps
├── vite.config.js                 # GitHub Pages base path + blake3-wasm/browser.js shim alias
├── DESIGN.md                      # Design system philosophy ("The Ledger & the Sheet")
├── ARCHITECTURE.md                # End-to-end architecture, data flows, storage keys, boundaries
├── ROADMAP.md                     # Shipped capabilities & upcoming milestones
├── docs/
│   ├── mcp-setup-guide.md         # MCP connection guide (Claude, Codex, Antigravity, general)
│   ├── version-history-ui-plan.md # Version History UI design spec
│   ├── mcp-integration-plan.md    # Full MCP 2026-07-28 & WebMCP integration spec
│   └── mcp-guides/                # Local mirror of MCP 2026-07-28 spec, TS SDK v2, WebMCP reference
├── mcp/                           # Node.js MCP 2026-07-28 control server (never bundled into dist/)
│   ├── store.js                   # Local file-backed store (~/.ressie/resumes.json)
│   ├── server.js                  # createRessieMcpServer factory: 14 tools, 6 resources, 3 prompts, skills
│   ├── stdio.js                   # Stdio transport entry (serveStdio)
│   ├── http.js                    # Loopback Streamable HTTP + bridge endpoints (127.0.0.1:3333)
│   └── skills/                    # SEP-2640 Skills over MCP (SKILL.md folders)
└── src/                           # Browser SPA + shared pure domain core
    ├── App.jsx                    # Dashboard <-> Editor routing, theme, active résumé state
    ├── data/
    │   ├── defaultData.js         # uid(), defaultSettings, defaultResumeData
    │   └── resumeOperations.js    # Pure validation, normalization, immutable CRUD, schema/summary
    ├── latex/
    │   ├── utils.js               # esc(), escHref(), hrefUrl(), MONTH_LABELS, formatDateRange()
    │   ├── templates.js           # TEMPLATES, VALID_TEMPLATE_IDS, TEMPLATE_LABELS, buildResumeLaTeX()
    │   ├── builder.js             # Jake's Resume generator (buildLaTeX)
    │   ├── awesomecv-builder.js   # Awesome-CV generator (buildAwesomeCV)
    │   ├── deedy-builder.js       # Deedy Resume generator (buildDeedyResume)
    │   ├── harvard-builder.js     # Harvard CV generator (buildHarvardCV)
    │   ├── awesome-cv.cls         # Bundled class file for browser WASM MEMFS
    │   ├── blake3-shim.js         # Pure-JS hash() shim for @siglum/engine
    │   └── wasmCompiler.js        # Browser-only WASM compiler queue (uses Vite ?url / ?raw)
    ├── mcp/
    │   ├── toolCatalog.js         # Shared 14-tool MCP catalog metadata (server + modal UI)
    │   ├── webMcp.js              # Browser-native WebMCP (document.modelContext.registerTool)
    │   ├── webMcp.test.js         # Unit tests for WebMCP registration & tool execution
    │   ├── bridgeClient.js        # Opt-in localhost bridge client (disabled by default)
    │   └── bridgeClient.test.js   # Unit tests for bridge URL validation, sync & SSE
    ├── utils/
    │   ├── storageManager.js      # localStorage CRUD, legacy migration, JSON import/export
    │   ├── versionManager.js      # Up to 20 auto/manual snapshots per résumé
    │   └── thumbnailManager.js    # Low-res JPEG preview capture via native <canvas>
    ├── styles/
    │   ├── variables.css          # Source-of-truth CSS custom properties (light & dark)
    │   ├── base.css               # Reset, typography rules, toolbar, buttons
    │   ├── dashboard.css          # Dashboard layout, cards, tags, modals
    │   ├── editor.css             # Split panes, form fields, PDF viewer, drawers
    │   ├── mcp.css                # MCP Control modal, status chips & snippets layout
    │   └── responsive.css         # Mobile (<640px) sheet & drawer adaptations
    └── components/                # React UI components (Dashboard, Editor, McpControlModal, ...)
```

---

## 2. Commands

```bash
# Install dependencies (required due to React/Vite peer dependency ranges)
npm install --legacy-peer-deps

# Start Vite dev server (http://localhost:5173)
npm run dev

# Build static production bundle into dist/
npm run build

# Run Node.js native test suite (node --test)
npm test

# Run local MCP server over stdio (JSON-RPC on stdin/stdout; logs on stderr)
npm run mcp:stdio

# Run local MCP server over Streamable HTTP + bridge on http://127.0.0.1:3333
npm run mcp:http

# Launch MCP Inspector connected to the stdio server
npm run mcp:inspect
```

> **Note**: Always run `npm test` and `npm run build` before committing or opening a PR.

---

## 3. Design System Rules (`DESIGN.md` & `src/styles/variables.css`)

Ressie follows **"The Ledger & the Sheet"** aesthetic. Always style new UI using the tokens in `src/styles/variables.css` and `src/styles/base.css`:

- **Square corners without exception**: `--radius-sm: 0`, `--radius-md: 0`, `--radius-lg: 0`. Always reference the radius token rather than introducing rounded corners.
- **Hairline separation & flat surfaces**: Use `1px` borders (`--border`, `--border-sub`, `--border-muted`) instead of decorative shadows, gradients, glassmorphism, or `backdrop-filter: blur(...)`.
- **Earned shadows only**: `--shadow-sm` at rest, `--shadow-md` on card hover / the physical compiled PDF sheet, `--shadow-lg` on true overlays/modals/drawers.
- **Single brand accent**: Use `--accent` (`#581c87` in light mode, `#9333ea` in dark mode in `src/styles/variables.css`, with `--accent-wash`, `--accent-ink`, `--accent-glow`) exclusively for brand actions, focus rings (`2px solid var(--accent)`), and active selections. Do not add a second brand hue. (Note: `DESIGN.md` prose describes the same single-accent model using ultramarine examples; `src/styles/variables.css` is the live token source of truth.)
- **Status colors strictly report state**:
  - **Pine** (`--success`: `#276b4e` light / `#63b78c` dark) — saved / compiled
  - **Brass** (`--warning`: `#a96a0b` light / `#d9a441` dark) — saving / compiling in-flight
  - **Rust** (`--error`: `#b33a1b` light / `#e4744a` dark) — build/validation errors and destructive actions (including the 3px leading rail on error logs)
- **Typography**:
  - Display & headings: `Bricolage Grotesque` (`--font-display`, `letter-spacing: -0.018em`)
  - Interface prose & controls: `IBM Plex Sans` (`--font-sans`, `13px`)
  - Figures, timestamps, counts, and eyebrows: `IBM Plex Mono` (`--font-mono`) with `font-variant-numeric: tabular-nums` so numbers never jitter when changing; use `.eyebrow` uppercase mono (`10px`, `0.09em` tracking) for field labels and badges.
- **Accessibility & motion**: Preserve `:focus-visible` outlines and respect `prefers-reduced-motion`.

---

## 4. LaTeX Escaping & Shared Pure Module Safety Rules

- **Always escape user text**: Every plain-text field passed into a LaTeX builder (`builder.js`, `awesomecv-builder.js`, `deedy-builder.js`, `harvard-builder.js`) **MUST** go through `esc()` from `src/latex/utils.js` (escapes `\`, `{`, `}`, `$`, `%`, `#`, `&`, `_`, `^`, `~`).
- **Always sanitize URLs**: Pass `mailto:` values through `escHref()` and web links (`linkedin`, `website`, `link`, `url`) through `hrefUrl()` in `src/latex/utils.js`.
- **Keep pure shared modules pure**:
  - `src/data/defaultData.js`, `src/data/resumeOperations.js`, `src/latex/utils.js`, `src/latex/templates.js`, and all four `*-builder.js` files are imported directly by **both** browser React code and Node.js (`npm test`, `mcp/*.js`).
  - **NEVER** import Vite-specific asset queries (`?url`, `?raw`), `window`, `document`, `localStorage`, or `@siglum/engine` inside those shared modules. Vite-specific `?url`/`?raw` imports belong strictly in browser-only files such as `src/latex/wasmCompiler.js`.
- **Validate & mutate via `src/data/resumeOperations.js`**: Use `normalizeResumeData`, `normalizeSettings`, `patchHeader`, `addSectionToData`, `updateSectionInData`, `removeSectionFromData`, `reorderSectionsInData`, `addEntryToSection`, `updateEntryInSection`, `removeEntryFromSection`, `applySettingsPatch`, `summarizeResume`, and `getRessieJsonSchema` instead of duplicating schema logic.
- **Template registry**: Register and resolve templates through `TEMPLATES`, `VALID_TEMPLATE_IDS`, `TEMPLATE_LABELS`, `getTemplateDefaults`, and `buildResumeLaTeX` in `src/latex/templates.js`.

---

## 5. MCP `2026-07-28` & TypeScript SDK v2 Conventions + Anti-Patterns

Always refer to `docs/mcp-guides/` (`README.md`, `spec-2026-07-28-*`, `ts-sdk-v2-*`, and `webmcp-reference.md`) when modifying MCP functionality.

### Required Conventions

- **Use TypeScript SDK v2 (`@modelcontextprotocol/server` v2, `@modelcontextprotocol/node` v2, `@modelcontextprotocol/client` v2) + `zod/v4`** (`import * as z from 'zod/v4'`).
- **Stateless per-request factories**:
  - HTTP (`mcp/http.js`): build a fresh `McpServer` per request inside `createMcpHandler(() => createRessieMcpServer(...))`. Wrap once with `toNodeHandler(handler)`.
  - Stdio (`mcp/stdio.js`): serve via `serveStdio(() => createRessieMcpServer(...))` from `@modelcontextprotocol/server/stdio`.
- **Loopback security on `127.0.0.1` HTTP (`mcp/http.js`)**:
  - Bind strictly to `'127.0.0.1'` (never `'0.0.0.0'`).
  - Guard all routes with `localhostHostValidation()` and `localhostOriginValidation()` from `@modelcontextprotocol/node` to block DNS rebinding.
  - Only emit CORS headers for validated loopback origins (`localhost` / `127.0.0.1` / `[::1]`).
- **Stdio stream discipline**: Log diagnostics exclusively to `stderr` via `console.error(...)`.
- **Skills over MCP (`io.modelcontextprotocol/skills`)**: Load `mcp/skills/` via `loadSkills` (`@modelcontextprotocol/server/ext/skills/node`) and attach with `skills.attach(server)`. Keep `SKILL.md` YAML `name` matching its directory name.
- **Browser WebMCP (`src/mcp/webMcp.js`)**:
  - Use `document.modelContext.registerTool(toolDef, { signal })` with an `AbortController` cleaned up on React unmount/state teardown.
  - Feature-detect gracefully (`typeof document !== 'undefined' && typeof document.modelContext?.registerTool === 'function'`).
- **Browser/Node separation**:
  - Keep `src/` completely free of Node builtins (`node:*`) and `@modelcontextprotocol/server` / `@modelcontextprotocol/node` imports so `vite build` remains a clean static SPA.
- **Privacy default**: Keep `src/mcp/bridgeClient.js` disabled by default; bridge sync must remain strictly opt-in via `McpControlModal.jsx`.

### Explicit Anti-Patterns (DO NOT DO)

- **NEVER** import or install legacy `@modelcontextprotocol/sdk` (`v1`) or v1 `server.tool()` / `server.resource()` / `StreamableHTTPServerTransport` / `StdioServerTransport` boilerplate.
- **NEVER** use `console.log(...)` or write anything non-JSON-RPC to `stdout` in `mcp/stdio.js` or any module loaded by it (`console.log` corrupts the stdio framing channel).
- **NEVER** rely on `Mcp-Session-Id`, `initialize`/`initialized` session state, `GET /mcp` SSE streams, `Last-Event-ID` SSE resumability, or HTTP+SSE (`2024-11-05`) in new `2026-07-28` code.
- **NEVER** introduce `ping`, `logging/setLevel`, `notifications/roots/list_changed`, `roots`, or `sampling` (removed or deprecated in `2026-07-28`).
- **NEVER** bind `mcp/http.js` to `0.0.0.0` or omit `localhostHostValidation()` / `localhostOriginValidation()`.
- **NEVER** rely on deprecated/removed WebMCP APIs (`provideContext()`, `clearContext()`, or `navigator.modelContext` as the primary surface — target `document.modelContext.registerTool` with `AbortController` `{ signal }`).
- **NEVER** leak Vite `?url`/`?raw` imports or browser globals (`window`, `localStorage`) into shared `src/data/` or `src/latex/` builder/template modules.

---

## 6. Git & CI Workflow Rules

- **Feature branches only**: Do all development on a feature branch (e.g., `feat/mcp-control-interface`) and merge into `main` via a Pull Request. **NEVER** push directly to `main`.
- **CI checks**: `.github/workflows/deploy.yml` runs on every PR targeting `main` and every push to `main`:
  1. `npm ci --legacy-peer-deps`
  2. `npm test`
  3. `npm run build`
  Make sure all three pass locally before requesting review or merging.
