# Ressie Architecture

Ressie is a **local-first, privacy-first LaTeX résumé workbench** ("The Ledger & the Sheet"). Its browser application runs entirely client-side as a static React SPA powered by an in-browser TeX Live WebAssembly compiler (`@siglum/engine`), while an optional **MCP `2026-07-28`** Node.js server and browser-native **WebMCP** adapter allow AI agents to inspect, author, and tailor résumés through a shared pure domain core.

---

## 1. System Topology

```mermaid
flowchart TB
    subgraph Browser["Browser Workbench (Static React 18 SPA)"]
        App["App.jsx (Router, Theme, Active Resume)"]
        Dash["Dashboard.jsx (Search, Tags, Backup, Create/Import)"]
        Ed["Editor.jsx (Split Workbench, Toolbar, 1.5s Debounce)"]
        Form["FormPane.jsx (@dnd-kit Section/Entry Editor)"]
        PDF["PdfViewer.jsx (react-pdf Sheet Preview & Zoom)"]
        Ver["VersionHistoryDrawer.jsx (Checkpoints & Restore)"]
        McpUI["McpControlModal.jsx (WebMCP & Opt-In Bridge UI)"]
        Wasm["wasmCompiler.js (@siglum/engine Web Worker)"]
        LS[("localStorage (ressie:*)")]
        WebMCP["src/mcp/webMcp.js (10 Browser Tools)"]
        BridgeClient["src/mcp/bridgeClient.js (Opt-In Sync)"]

        App --> Dash
        App --> Ed
        App --> McpUI
        Ed --> Form
        Ed --> PDF
        Ed --> Ver
        Ed --> Wasm
        App --> LS
        Dash --> LS
        Ver --> LS
        App --> WebMCP
        App --> BridgeClient
    end

    subgraph SharedCore["Shared Pure Domain Core (ESM, Zero DOM / Node / Vite ?raw/?url)"]
        Ops["src/data/resumeOperations.js (Validation, Normalization, Immutable CRUD)"]
        Defaults["src/data/defaultData.js (uid, defaultSettings, defaultResumeData)"]
        Tpls["src/latex/templates.js (TEMPLATES, buildResumeLaTeX)"]
        Builders["src/latex/*-builder.js + utils.js (Jake's, Awesome-CV, Deedy, Harvard)"]

        Ops --> Defaults
        Ops --> Tpls
        Tpls --> Builders
    end

    subgraph BrowserAI["In-Browser AI Host"]
        DocMC["document.modelContext.registerTool (AbortSignal)"]
    end

    subgraph LocalMCP["Local Node.js MCP 2026-07-28 Control Server (mcp/)"]
        Stdio["mcp/stdio.js (serveStdio)"]
        Http["mcp/http.js (127.0.0.1:3333 + Host/Origin Guards)"]
        Server["mcp/server.js (14 Tools, 6 Resources, 3 Prompts)"]
        Skills["mcp/skills/ (io.modelcontextprotocol/skills via loadSkills)"]
        Store["mcp/store.js"]
        Disk[("~/.ressie/resumes.json")]

        Stdio --> Server
        Http --> Server
        Server --> Skills
        Server --> Store
        Http --> Store
        Store --> Disk
    end

    subgraph ExternalAI["External MCP Hosts"]
        Hosts["Claude Desktop / Claude Code / Cursor / MCP Inspector"]
    end

    Form --> SharedCore
    Ed --> SharedCore
    WebMCP --> SharedCore
    WebMCP --> DocMC
    Server --> SharedCore
    BridgeClient -. "Opt-In HTTP/SSE (127.0.0.1:3333/bridge/*)" .- Http
    Hosts --> Stdio
    Hosts --> Http
```

---

## 2. Subsystems & Responsibilities

### 2.1 Browser Workbench (`src/`)

| Module | Responsibility |
|---|---|
| `src/App.jsx` | Top-level navigation (`dashboard` vs. `editor`), `theme` persistence (`light` / `dark`), active résumé state (`activeResumeId`, `resumeData`, `settings`), WebMCP registration lifecycle, and optional bridge subscription. |
| `src/components/Dashboard.jsx` | Multi-résumé ledger: search, tag filter chips, pin/archive filters, sorting (`lastEdited`, `created`, `name`), JSON import/export, full backup restore, and direct PDF export. |
| `src/components/Editor.jsx` | Resizable split-pane editor (`FormPane` + `PdfViewer`), toolbar & mobile drawer, `1500 ms` compile debounce, `30000 ms` auto-versioning, `.tex` / `.pdf` downloads, and fullscreen PDF review. |
| `src/components/FormPane.jsx` | Structured editing for Header and the five section types, with `@dnd-kit/core` + `@dnd-kit/sortable` drag-and-drop section reordering. |
| `src/components/PdfViewer.jsx` | `react-pdf` document viewer with fit-width `ResizeObserver` and discrete zoom steps (`50%`–`200%`). |
| `src/components/VersionHistoryDrawer.jsx` | Slide-over drawer listing up to 20 snapshots per résumé (`All`, `Checkpoints`, `Auto-saves`), inline relabeling, checkpoint creation, deletion, and safe restore (auto-capturing current edits before restoring). |
| `src/components/McpControlModal.jsx` | Controls for inspecting WebMCP (`document.modelContext`) status, toggling the opt-in localhost live bridge, triggering manual sync, and copying client configs for Claude Desktop / Claude Code / Cursor. |
| `src/utils/storageManager.js` | `localStorage` persistence, legacy `texResumeApp:*` key migration, single/backup JSON validation, and import/export. |
| `src/utils/versionManager.js` | Snapshot CRUD (`saveVersion`, `loadVersions`, `restoreVersion`, `renameVersion`, `deleteVersion`, `hasContentChanged`) capped at 20 versions per résumé. |
| `src/utils/thumbnailManager.js` | Low-resolution (`0.4` JPEG) card thumbnail capture from rendered `<canvas>` inside `PdfViewer`. |

### 2.2 Shared Pure Domain Core (`src/data/`, `src/latex/`)

Designed so the browser app, Node.js test runner (`node --test`), and MCP server share one canonical implementation without duplicating rules:

- **`src/data/defaultData.js`**: `uid()`, `defaultSettings`, `defaultResumeData`.
- **`src/data/resumeOperations.js`**:
  - Constants: `VALID_SECTION_TYPES` (`education`, `experience`, `projects`, `skills`, `certifications`), `VALID_MONTHS` (`Jan`..`Dec`), `DEFAULT_SECTION_TITLES`.
  - Normalizers: `emptyDateRange`, `normalizeDateRange`, `createEmptyEntry`, `normalizeEntry`, `normalizeHeader`, `normalizeSection`, `normalizeResumeData`, `normalizeSettings`, `applySettingsPatch`.
  - Immutable mutations: `patchHeader`, `addSectionToData`, `updateSectionInData`, `removeSectionFromData`, `reorderSectionsInData`, `addEntryToSection`, `updateEntryInSection`, `removeEntryFromSection`.
  - Introspection: `summarizeResume` (counts & approximate word count) and `getRessieJsonSchema` (JSON Schema Draft 2020-12).
- **`src/latex/templates.js`**:
  - `TEMPLATES` metadata + builder dispatch for `jakes`, `awesomecv`, `deedy`, and `harvard`.
  - `VALID_TEMPLATE_IDS`, `TEMPLATE_LABELS`, `getTemplateDefaults(templateId)`, `buildResumeLaTeX(data, settings)`.
- **`src/latex/utils.js` & `*-builder.js`**:
  - `esc()` escapes `\`, `{`, `}`, `$`, `%`, `#`, `&`, `_`, `^`, `~`.
  - `escHref()` escapes `mailto:` targets; `hrefUrl()` normalizes missing `https://` prefixes and escapes arguments inside `\href{...}`.
  - `formatDateRange()` formats `dateRange` objects using `MONTH_LABELS` and `--` separators.

> **Module Purity Boundary**: None of the modules in Section 2.2 import Vite `?url` / `?raw` assets, DOM globals, `localStorage`, or Node builtins (`node:*`).

### 2.3 Browser-Native WebMCP & Opt-In Live Bridge (`src/mcp/`)

```mermaid
flowchart LR
    Agent["Browser AI Agent"] -->|calls| Reg["document.modelContext.registerTool (10 ressie_* tools)"]
    Reg --> WebMcp["src/mcp/webMcp.js"]
    WebMcp -->|reads/mutates| ReactState["App State + localStorage (ressie:*)"]

    Bridge["src/mcp/bridgeClient.js (Disabled by Default)"]
    ReactState <-->|"Opt-In Push/Pull + SSE (/bridge/state, /bridge/events)"| Bridge
    Bridge <-->|"Loopback 127.0.0.1:3333"| HttpSrv["mcp/http.js"]
```

- **`src/mcp/toolCatalog.js`**:
  - Single source of truth for the **14** local MCP `2026-07-28` tool names, titles, descriptions, and read-only annotations shared between `mcp/server.js` and `src/components/McpControlModal.jsx`.
- **`src/mcp/webMcp.js`**:
  - Feature-detects `document.modelContext?.registerTool` via `detectWebMcpTarget()` (W3C Web Machine Learning CG WebMCP standard).
  - Registers **10 tools** (`WEBMCP_TOOL_SPECS`: `ressie_list_resumes`, `ressie_get_active_resume`, `ressie_open_resume`, `ressie_create_resume`, `ressie_update_header`, `ressie_manage_section`, `ressie_manage_entry`, `ressie_update_settings`, `ressie_save_checkpoint`, `ressie_generate_latex`) via `registerRessieWebMcpTools()` scoped by an `AbortController` `{ signal }` so React unmounts clean up registrations deterministically without touching other scripts' tools.
- **`src/mcp/bridgeClient.js`**:
  - Reads opt-in settings from `localStorage` (`ressie:mcpBridgeConfig`: `{ enabled: false, autoSync: true, url: 'http://127.0.0.1:3333' }`), enforcing `isLoopbackUrl()` / `normalizeBridgeUrl()`.
  - When enabled, pushes snapshots via `PUT /bridge/state` (`pushBridgeState`), pulls via `GET /bridge/state` (`pullBridgeState`), reconciles into `localStorage` via `applyBridgeBackupToLocalStorage()`, and listens on `GET /bridge/events` SSE (`subscribeBridgeEvents`) for mutations originated by external MCP hosts, applying updates into React state and `localStorage` (which triggers automatic LaTeX recompilation in `Editor.jsx`).

### 2.4 Node.js MCP `2026-07-28` Control Server (`mcp/`)

Built on `@modelcontextprotocol/server` v2.4.0, `@modelcontextprotocol/node` v2.1.2, and `zod/v4`:

- **`mcp/store.js`**: File-backed multi-résumé persistence at `~/.ressie/resumes.json` (`DEFAULT_STORE_PATH`, configurable via `--store` or `RESSIE_MCP_STORE`) plus in-process change subscriber notifications for `mcp/http.js` bridge SSE and MCP resource notifications.
- **`mcp/server.js`**: Stateless `createRessieMcpServer(...)` factory registering:
  - **14 Tools**: `ressie_list_resumes`, `ressie_get_resume`, `ressie_create_resume`, `ressie_update_resume_meta`, `ressie_update_header`, `ressie_update_settings`, `ressie_manage_section`, `ressie_manage_entry`, `ressie_replace_resume_content`, `ressie_duplicate_resume`, `ressie_delete_resume`, `ressie_manage_versions`, `ressie_generate_latex`, `ressie_import_export`.
  - **6 Resources**: `ressie://schema`, `ressie://templates`, `ressie://resumes`, `ressie://resumes/{id}`, `ressie://resumes/{id}/latex`, `ressie://resumes/{id}/versions`.
  - **3 Prompts**: `convert-cv-to-ressie`, `tailor-resume-to-job`, `review-resume-ats`.
  - **Skills over MCP (`io.modelcontextprotocol/skills`, SEP-2640)**: `mcp/skills/ressie-resume-authoring` (with `references/schema-and-templates.md`) and `mcp/skills/ressie-job-tailoring` (with `references/ats-checklist.md`) loaded once with `loadSkills(...)` and attached per server via `skills.attach(server)`.
- **`mcp/stdio.js`**: Uses `serveStdio(factory)` from `@modelcontextprotocol/server/stdio`; emits diagnostic logs solely to `stderr`.
- **`mcp/http.js`**: Serves `createMcpHandler` via `toNodeHandler` on `127.0.0.1:3333` with `localhostHostValidation()` + `localhostOriginValidation()`, exposing `POST /mcp` (Streamable HTTP + `subscriptions/listen`), `GET /health`, `GET|PUT /bridge/state`, and `GET /bridge/events`.

---

## 3. Data Schemas & Storage Keys

### 3.1 `localStorage` Keys (Browser)

| Key | Value Shape | Notes |
|---|---|---|
| `ressie:resumes` | `ResumeMetadata[]` | Array of `{ id, name, template, tags, pinned, archived, createdAt, lastEditedAt, thumbnail? }`. |
| `ressie:resume:<id>` | `{ data, settings }` | Normalized résumé content and template/layout settings. |
| `ressie:resume:<id>:versions` | `VersionSnapshot[]` | Up to `20` entries (`{ versionId, timestamp, label, isManual, data, settings }`). |
| `ressie:lastActiveResumeId` | `string` | Last opened résumé ID. |
| `ressie:mcpBridgeConfig` | `{ enabled, autoSync, url }` | Opt-in localhost bridge configuration (`enabled: false` by default). |
| `theme` | `'light' \| 'dark'` | UI color theme override. |

> **Legacy migration**: `storageManager.js` and `versionManager.js` transparently migrate `texResumeApp:resumes`, `texResumeApp:resume:<id>`, `texResumeApp:resume:<id>:versions`, and `texResumeApp:lastActiveResumeId` into `ressie:*` keys on read.

### 3.2 Canonical Résumé Document Schema

```json
{
  "metadata": {
    "id": "abc1234",
    "name": "Staff Systems Resume",
    "template": "jakes | awesomecv | deedy | harvard",
    "tags": ["systems", "2026"],
    "pinned": false,
    "archived": false,
    "createdAt": 1700000000000,
    "lastEditedAt": 1700000000000
  },
  "data": {
    "header": {
      "name": "",
      "phone": "",
      "email": "",
      "linkedin": "",
      "website": ""
    },
    "sections": [
      {
        "id": "sec-xyz",
        "type": "education | experience | projects | skills | certifications",
        "title": "Experience",
        "entries": []
      }
    ]
  },
  "settings": {
    "template": "jakes",
    "fontSize": "11",
    "marginTop": "0.5",
    "marginBottom": "0.5",
    "marginLeft": "0.5",
    "marginRight": "0.5",
    "deedySectionSpacing": ""
  }
}
```

### 3.3 Section Entry Shapes

- **`education`**: `{ id, institution, location, degree, dateRange }`
- **`experience`**: `{ id, role, company, location, dateRange, bullets: string[] }`
- **`projects`**: `{ id, name, tech, link, dateRange, bullets: string[] }`
- **`skills`**: `{ id, label, value }`
- **`certifications`**: `{ id, text, url }`
- **`dateRange`**: `{ startMonth, startYear, endMonth, endYear, present }` (`startMonth`/`endMonth` in `Jan`..`Dec` or `""`)

---

## 4. In-Browser LaTeX Compile Pipeline

```mermaid
sequenceDiagram
    participant User as FormPane / Bridge
    participant Ed as Editor.jsx
    participant Tpl as templates.js
    participant Queue as wasmCompiler.js
    participant Worker as "@siglum/engine Web Worker"
    participant View as PdfViewer.jsx

    User->>Ed: Edit resumeData or settings
    Ed->>Ed: Wait 1500ms debounce (compileSeqRef++)
    Ed->>Tpl: buildResumeLaTeX(data, settings)
    Tpl-->>Ed: Escaped .tex source
    Ed->>Queue: compileLatexInBrowser(source)
    Note over Queue: Serialized compileChain promise queue
    Queue->>Worker: Init once + resolveRuntime() + blake3-shim
    Note over Queue,Worker: Attach awesome-cv.cls in additionalFiles if needed
    Worker-->>Queue: PDF bytes (Uint8Array)
    Queue-->>Ed: { blob, log }
    Ed->>Ed: Discard stale result if seq != compileSeqRef
    Ed->>View: Blob URL -> react-pdf <Document>
    Ed->>Ed: Capture 0.4 JPEG thumbnail (<canvas>)
```

- **Cold-start caching**: `@siglum/engine` runs in a Web Worker (`@siglum/engine/worker?url`), fetches TeX Live packages lazily (`enableCtan`, `enableLazyFS`, `enableDocCache`), and uses `src/latex/blake3-shim.js` (aliased in `vite.config.js`) for document change hashing.
- **Race safety**: `compileChain` serializes worker executions while `compileSeqRef` in `Editor.jsx` ignores outdated results when rapid edits overlap.

---

## 5. Security & Privacy Boundaries

1. **Static Web App Isolation**:
   - `npm run build` outputs a pure static site (`dist/`) with zero backend calls by default and zero `@modelcontextprotocol/server` / `@modelcontextprotocol/node` code in the browser bundle.
2. **Loopback-Only HTTP Binding & DNS Rebinding Protection**:
   - `mcp/http.js` binds strictly to `127.0.0.1` (never `0.0.0.0`).
   - All HTTP requests pass through `localhostHostValidation()` and `localhostOriginValidation()` (`@modelcontextprotocol/node`) before reaching `toNodeHandler(handler)` or `/bridge/*` routes, blocking malicious browser pages from exploiting DNS rebinding or cross-origin requests.
   - CORS headers allow loopback origins only.
3. **Opt-In Bridge Consent**:
   - Browser `localStorage` data is never sent to `http://127.0.0.1:3333` unless the user explicitly enables the bridge inside `McpControlModal.jsx`.
4. **Stdio Trust Boundary**:
   - `mcp/stdio.js` writes protocol messages on `stdout` and logs strictly on `stderr` (`console.error`). Local stdio servers share the launching host's OS user permissions (`~/.ressie/resumes.json`).
5. **WebMCP Scoped Registration**:
   - `src/mcp/webMcp.js` uses `document.modelContext.registerTool(toolDef, { signal })` with an `AbortController` so Ressie's tool registrations are torn down cleanly on unmount and cannot be clobbered by removed batch APIs (`provideContext` / `clearContext`).
6. **LaTeX Injection Prevention**:
   - All template builders escape user text (`esc()`) and link arguments (`escHref()`, `hrefUrl()`), preventing broken `.tex` syntax or unintended LaTeX macro execution from plain-text inputs.
