# WebMCP Reference (`document.modelContext`)

WebMCP (Web Model Context Protocol) is the **W3C Web Machine Learning Community Group** browser standard that lets a web application expose structured client-side tools directly to in-browser AI agents and browser extensions — without DOM scraping, screenshot clicking, or external OS processes.

In Ressie, WebMCP powers direct in-browser AI control (`src/mcp/webMcp.js`) while keeping the production build a 100% static SPA.

---

## Core Imperative API: `document.modelContext.registerTool`

In secure contexts (`https://` or `http://localhost` / `http://127.0.0.1`), supporting browsers expose `document.modelContext`. Tools are registered individually via `registerTool(toolDef, options)`:

```js
const controller = new AbortController();

if (typeof document !== 'undefined' && document.modelContext?.registerTool) {
  await document.modelContext.registerTool(
    {
      name: 'ressie_get_active_resume',
      description: 'Read the currently open resume data, settings, and active view.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      annotations: {
        readOnlyHint: true,
      },
      async execute(_input) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(getActiveResumeSnapshot()),
            },
          ],
        };
      },
    },
    { signal: controller.signal }
  );
}

// On React unmount or view teardown:
controller.abort();
```

### Tool Definition Fields

| Field | Required | Description |
|---|---|---|
| `name` | Yes | Unique tool identifier (`ressie_*` in Ressie). |
| `description` | Yes | Natural-language instructions explaining what the tool does and when to use it. |
| `inputSchema` | Recommended | JSON Schema object describing accepted arguments. |
| `annotations` | Optional | Behavior hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`) for host confirmation UI. |
| `execute(input, client)` | Yes | Async handler executing inside the page context and returning MCP-style `{ content: [...] }` (or JSON-serializable result). |

---

## Lifecycle & Cleanup with `AbortSignal`

WebMCP intentionally has **no** global `unregisterAll()` or `clearContext()` method. Instead, ownership is scoped per registration using standard DOM `AbortController` / `AbortSignal`:

1. Create an `AbortController` when a React component or view mounts (e.g., `useEffect` in `App.jsx`).
2. Pass `{ signal: controller.signal }` as the second argument to every `document.modelContext.registerTool(...)` call.
3. Call `controller.abort()` in the cleanup function so stale tools are atomically unregistered when the view unmounts, active resume changes, or WebMCP is disabled.

This pattern guarantees deterministic cleanup without touching tools registered by other components or modules on the same page.

---

## Declarative HTML Attributes (`toolname` / `tooldescription`)

Alongside the imperative JS API, the WebMCP specification defines declarative HTML form attributes so standard `<form>` elements can be advertised to browser agents without custom glue code:

- `toolname` — tool name exposed to the model (analogous to `toolDef.name`).
- `tooldescription` — natural-language tool description (analogous to `toolDef.description`).
- `toolparamdescription` — optional description on individual form inputs (`<input>`, `<select>`, `<textarea>`).

```html
<form toolname="create_resume" tooldescription="Create a new resume draft in Ressie">
  <input
    type="text"
    name="name"
    required
    toolparamdescription="Display title for the resume draft"
  />
  <select name="template" toolparamdescription="LaTeX template ID (jakes, awesomecv, deedy, harvard)">
    <option value="jakes">Jake's Resume</option>
    <option value="awesomecv">Awesome-CV</option>
    <option value="deedy">Deedy Resume</option>
    <option value="harvard">Harvard CV</option>
  </select>
  <button type="submit">Create</button>
</form>
```

Ressie uses the **imperative** `document.modelContext.registerTool(...)` API rather than declarative forms because its tools coordinate multi-resume `localStorage` state, version checkpoints, live React editor state, and LaTeX source generation.

---

## Spec Evolution: Why `navigator.modelContext`, `provideContext()`, and `clearContext()` Were Removed

Early WebMCP drafts and initial browser origin trials exposed `navigator.modelContext` with batch methods `provideContext(tools)` and `clearContext()`. The W3C Web Machine Learning CG revised the specification in early 2026 with two breaking architectural changes:

1. **`navigator.modelContext` → `document.modelContext`**
   - Tools belong to the **live DOM document** and its current UI state, not to the global browser `Navigator` object.
   - Moving the surface to `document.modelContext` aligns tool lifetime with document navigation, CSP/permissions policies, and `Document` lifecycle events in secure contexts.
2. **Removal of `provideContext()` and `clearContext()`**
   - `provideContext()` replaced the entire tool registry in one call, and `clearContext()` wiped every registered tool across the page.
   - Any third-party widget, analytics embed, or browser script sharing the page origin could accidentally or maliciously wipe or overwrite tools registered by the host application (or vice versa).
   - Replacing batch replacement with additive `document.modelContext.registerTool(toolDef, { signal })` enforces **capability-scoped unregistration**: only the holder of a tool's `AbortController` can unregister that specific tool.

---

## Feature Detection & Graceful Degradation in Ressie

Most browsers without built-in WebMCP support (or non-secure contexts) leave `document.modelContext` undefined. Ressie always checks:

```js
export function isWebMcpSupported() {
  return (
    typeof document !== 'undefined' &&
    typeof document.modelContext?.registerTool === 'function'
  );
}
```

- **When `document.modelContext.registerTool` exists**: Ressie registers its in-browser tools automatically and tears them down via `AbortController` on cleanup.
- **When absent**: Ressie logs nothing noisy, keeps working as a standard local-first SPA, and users can optionally connect external desktop MCP clients (Claude Desktop, Cursor, Claude Code, MCP Inspector) through the local MCP server + opt-in Live Bridge.
