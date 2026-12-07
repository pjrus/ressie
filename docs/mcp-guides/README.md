# Official MCP `2026-07-28` & TypeScript SDK v2 Guides

Local reference mirror of the official Model Context Protocol (**`2026-07-28`**) specification, TypeScript SDK v2 documentation, and W3C WebMCP browser reference used by Ressie's MCP control interface.

- **MCP Specification Revision**: `2026-07-28` (`modern` protocol era)
- **TypeScript SDK Packages** (installed in `package.json`):
  - `@modelcontextprotocol/server` `^2.4.0` (installed `2.4.0`)
  - `@modelcontextprotocol/node` `^2.1.2` (installed `2.1.2`)
  - `@modelcontextprotocol/client` `^2.4.0` (installed `2.4.0`)
  - `zod` `^4.6.7` (`zod/v4` schemas)

---

## Downloaded Guides Index

| Local File | Source URL | Purpose |
|---|---|---|
| [`spec-2026-07-28-changelog.md`](spec-2026-07-28-changelog.md) | `https://modelcontextprotocol.io/specification/2026-07-28/changelog.md` | Full `2025-11-25` → `2026-07-28` changelog, breaking changes, error-code allocations, and deprecations |
| [`spec-2026-07-28-architecture.md`](spec-2026-07-28-architecture.md) | `https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture.md` | MCP host/client/server architecture, stateless data layer, and transport layer overview |
| [`spec-2026-07-28-discover.md`](spec-2026-07-28-discover.md) | `https://modelcontextprotocol.io/specification/2026-07-28/server/discover.md` | Mandatory `server/discover` RPC, `DiscoverResult`, capabilities advertisement, and STDIO fallback probe |
| [`spec-2026-07-28-tools.md`](spec-2026-07-28-tools.md) | `https://modelcontextprotocol.io/specification/2026-07-28/server/tools.md` | Tools specification (`tools/list`, `tools/call`, `inputSchema`, `outputSchema`, annotations, `resultType`) |
| [`spec-2026-07-28-resources.md`](spec-2026-07-28-resources.md) | `https://modelcontextprotocol.io/specification/2026-07-28/server/resources.md` | Static resources, URI templates (`resources/templates/list`), `resources/read`, and `subscriptions/listen` |
| [`spec-2026-07-28-caching.md`](spec-2026-07-28-caching.md) | `https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching.md` | `CacheableResult` model (`ttlMs` and `cacheScope`: `"public"` \| `"private"`) and notification invalidation |
| [`spec-2026-07-28-streamable-http.md`](spec-2026-07-28-streamable-http.md) | `https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md` | Stateless Streamable HTTP transport (`POST /mcp`, `Origin` checks, `subscriptions/listen` SSE, no GET stream or `Last-Event-ID`) |
| [`spec-2026-07-28-skills-extension.md`](spec-2026-07-28-skills-extension.md) | `https://modelcontextprotocol.io/extensions/skills/overview.md` | Official Skills over MCP extension (`io.modelcontextprotocol/skills`, SEP-2640, `skills/list`, `skills/get`) |
| [`spec-2026-07-28-local-server-security.md`](spec-2026-07-28-local-server-security.md) | `https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/local-server-security.md` | Threat model, provenance, stdio trust domain, and containment defaults for local MCP servers |
| [`ts-sdk-v2-protocol-versions.md`](ts-sdk-v2-protocol-versions.md) | `https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions.md` | `legacy` vs `modern` eras, client `versionNegotiation` (`mode: 'auto'`), and dual-era `createMcpHandler` / `serveStdio` |
| [`ts-sdk-v2-serving-http.md`](ts-sdk-v2-serving-http.md) | `https://ts.sdk.modelcontextprotocol.io/v2/serving/http.md` | `createMcpHandler`, per-request factory, `toNodeHandler`, `localhostHostValidation`, `localhostOriginValidation` |
| [`ts-sdk-v2-serving-stdio.md`](ts-sdk-v2-serving-stdio.md) | `https://ts.sdk.modelcontextprotocol.io/v2/serving/stdio.md` | `serveStdio(factory)`, logging to `stderr` only, clean shutdown, and Inspector usage |
| [`ts-sdk-v2-servers-tools.md`](ts-sdk-v2-servers-tools.md) | `https://ts.sdk.modelcontextprotocol.io/v2/servers/tools.md` | `server.registerTool(...)` with `zod/v4` `inputSchema` / `outputSchema`, `structuredContent`, and annotations |
| [`ts-sdk-v2-servers-resources.md`](ts-sdk-v2-servers-resources.md) | `https://ts.sdk.modelcontextprotocol.io/v2/servers/resources.md` | `server.registerResource(...)`, `ResourceTemplate`, path sanitization, and resource update notifications |
| [`ts-sdk-v2-servers-skills.md`](ts-sdk-v2-servers-skills.md) | `https://ts.sdk.modelcontextprotocol.io/v2/servers/skills.md` | `loadSkills` (`@modelcontextprotocol/server/ext/skills/node`), `skills.attach(server)`, `reload()`, and inline/custom adapters |
| [`ts-sdk-v2-testing.md`](ts-sdk-v2-testing.md) | `https://ts.sdk.modelcontextprotocol.io/v2/testing.md` | In-process testing via `Client` + `StreamableHTTPClientTransport` (`handler.fetch`), `InMemoryTransport`, and `StdioClientTransport` |
| [`webmcp-reference.md`](webmcp-reference.md) | W3C Web Machine Learning CG (local guide) | Browser-native WebMCP via `document.modelContext.registerTool`, `AbortSignal` cleanup, and declarative HTML attributes |

---

## Summary of July 2026 (`2026-07-28`) Architectural Shifts

Protocol revision `2026-07-28` introduces the **`modern` era** of MCP (revisions `2024-10-07` through `2025-11-25` form the `legacy` era):

1. **Stateless Protocol Core (No Handshake, No Session IDs)**
   - Removes the `initialize` / `notifications/initialized` handshake (SEP-2575).
   - Removes protocol-level sessions and the `Mcp-Session-Id` HTTP header (SEP-2567). List endpoints (`tools/list`, `resources/list`, `prompts/list`) no longer vary per connection; per-request handlers build fresh `McpServer` instances (`createMcpHandler` on HTTP, `serveStdio` on stdio).
2. **Mandatory `server/discover`**
   - Every server **MUST** implement `server/discover` to advertise `supportedVersions`, `capabilities`, `instructions`, and `_meta['io.modelcontextprotocol/serverInfo']`.
   - SDK v2 clients using `versionNegotiation: { mode: 'auto' }` probe with `server/discover` and fall back to `initialize` only for legacy servers.
3. **Per-Request `_meta` Envelope**
   - Every JSON-RPC request carries protocol version and client capabilities in `params._meta`:
     - `io.modelcontextprotocol/protocolVersion`
     - `io.modelcontextprotocol/clientCapabilities`
     - `io.modelcontextprotocol/clientInfo` (recommended)
     - `io.modelcontextprotocol/logLevel` (replaces session-wide `logging/setLevel`)
   - Server responses include `io.modelcontextprotocol/serverInfo` in `result._meta`.
   - Streamable HTTP POST requests also carry standard `Mcp-Method` and `Mcp-Name` headers (SEP-2243).
4. **Required `resultType` & Multi Round-Trip Requests (MRTR)**
   - Every result carries `resultType`: `"complete"` for finished results or `"input_required"` for interim `InputRequiredResult` responses (SEP-2322).
   - MRTR replaces server-initiated requests (`roots/list`, `sampling/createMessage`, `elicitation/create`) with `inputRequests` returned inside an `input_required` result; the client retries with `inputResponses`.
5. **First-Class Caching Hints (`ttlMs` & `cacheScope`)**
   - `server/discover`, `tools/list`, `prompts/list`, `resources/list`, `resources/templates/list`, and `resources/read` return `CacheableResult` metadata (`ttlMs >= 0` and `cacheScope: "public" | "private"`).
   - Change notifications immediately invalidate fresh cached entries.
6. **`subscriptions/listen` Replaces GET SSE & `resources/subscribe`**
   - Removes the Streamable HTTP `GET` SSE endpoint, SSE `Last-Event-ID` resumability/redelivery, and `resources/subscribe` / `resources/unsubscribe`.
   - Long-lived change notifications (`toolsListChanged`, `promptsListChanged`, `resourcesListChanged`, `resourceSubscriptions`) flow over a single opted-in `subscriptions/listen` POST-response SSE stream tagged with `io.modelcontextprotocol/subscriptionId`.
   - Request cancellation over Streamable HTTP happens by closing the request's SSE response stream rather than sending `notifications/cancelled`.
7. **Removed Methods & Notifications**
   - Removed from the `2026-07-28` core protocol: `ping`, `logging/setLevel`, `notifications/roots/list_changed`, `notifications/elicitation/complete`, and `tasks/list` (tasks moved to extension `io.modelcontextprotocol/tasks`, SEP-2663).
8. **Deprecations & Sunsets (Minimum 12-Month Window)**
   - **Deprecated in `2026-07-28`** (SEP-2577 / SEP-2596): `roots`, `sampling`, `logging` capability, `includeContext` values `"thisServer"` / `"allServers"`, the legacy **HTTP+SSE transport** (`2024-11-05`), and OAuth 2.0 Dynamic Client Registration (RFC 7591, superseded by Client ID Metadata Documents).
   - New servers should avoid `roots`/`sampling`/`logging` and serve **Streamable HTTP** + **stdio** with `stderr` logging.
9. **Official Skills Extension (`io.modelcontextprotocol/skills`, SEP-2640)**
   - Servers advertise `capabilities.resources` + `capabilities.extensions['io.modelcontextprotocol/skills']`, implement `skills/list` and `skills/get`, and serve verified `SKILL.md` and reference files over `resources/read` using SHA-256 digests.
   - In TypeScript SDK v2, `loadSkills('./skills')` from `@modelcontextprotocol/server/ext/skills/node` and `skills.attach(server)` handle scanning, digest verification, and serving automatically.
10. **Browser-Native WebMCP (`document.modelContext`)**
    - Complements out-of-process MCP servers by allowing browser tabs to register live page tools directly with browser-hosted AI agents via the W3C Web Machine Learning CG `document.modelContext.registerTool(...)` API. See [`webmcp-reference.md`](webmcp-reference.md).
