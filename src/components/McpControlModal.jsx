import { useState, useEffect, useRef } from 'react';
import { WEBMCP_TOOL_SPECS } from '../mcp/webMcp.js';
import { LOCAL_MCP_TOOL_SPECS } from '../mcp/toolCatalog.js';
import { DEFAULT_BRIDGE_URL, isLoopbackUrl } from '../mcp/bridgeClient.js';

const ALL_TOOL_ROWS = [
  ...WEBMCP_TOOL_SPECS.map((spec) => ({
    key: `webmcp-${spec.name}`,
    name: spec.name,
    surface: 'webmcp',
    surfaceLabel: 'WebMCP',
    readOnly: Boolean(spec.readOnly),
    description: spec.description,
  })),
  ...LOCAL_MCP_TOOL_SPECS.map((spec) => ({
    key: `local-${spec.name}`,
    name: spec.name,
    surface: 'local',
    surfaceLabel: 'Local MCP',
    readOnly: Boolean(spec.readOnly),
    description: spec.description,
  })),
];

const CLIENT_SETUP_GUIDES = [
  {
    id: 'claude',
    label: 'Claude',
    note: 'Claude Code stores global servers in ~/.claude.json (with -s user) or workspace servers in .mcp.json (-s project). Claude Desktop uses claude_desktop_config.json (macOS: ~/Library/Application Support/Claude/; Windows: %APPDATA%\\Claude\\) — fully quit and restart Claude Desktop after saving.',
    snippets: [
      {
        id: 'claude-code-stdio',
        title: 'Claude Code CLI — stdio (recommended)',
        description:
          'Register Ressie locally (replace /path/to/ressie with your local clone path; add -s user before ressie for global access).',
        code: `claude mcp add ressie -- node /path/to/ressie/mcp/stdio.js`,
      },
      {
        id: 'claude-code-http',
        title: 'Claude Code CLI — Streamable HTTP',
        description:
          'Start npm run mcp:http first if you also want live browser PDF sync over Local Bridge.',
        code: `npm run mcp:http

# In another terminal:
claude mcp add --transport http ressie http://127.0.0.1:3333/mcp`,
      },
      {
        id: 'claude-desktop',
        title: 'Claude Desktop — claude_desktop_config.json',
        description:
          'Open Settings → Developer → Edit Config in Claude Desktop, paste under "mcpServers", then restart the app.',
        code: `{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/path/to/ressie/mcp/stdio.js"]
    }
  }
}`,
      },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    note: 'Codex CLI, the IDE extension, and the Codex desktop app share ~/.codex/config.toml (plus project-level .codex/config.toml). Verify active connections with codex mcp list, codex mcp show ressie, or /mcp inside a session.',
    snippets: [
      {
        id: 'codex-cli-stdio',
        title: 'Codex CLI — stdio (recommended)',
        description:
          'Register Ressie via CLI (add --env RESSIE_MCP_STORE=/path/to/resumes.json before -- to customize storage).',
        code: `codex mcp add ressie -- node /path/to/ressie/mcp/stdio.js`,
      },
      {
        id: 'codex-cli-http',
        title: 'Codex CLI — Streamable HTTP',
        description:
          'Start npm run mcp:http first to point Codex at the loopback http://127.0.0.1:3333/mcp endpoint.',
        code: `npm run mcp:http

# In another terminal:
codex mcp add ressie --url http://127.0.0.1:3333/mcp`,
      },
      {
        id: 'codex-toml',
        title: 'Codex config.toml (~/.codex/config.toml)',
        description:
          'Manual TOML entry shared across Codex CLI, IDE extensions, and desktop app.',
        code: `[mcp_servers.ressie]
command = "node"
args = ["/path/to/ressie/mcp/stdio.js"]

# Or connect via Streamable HTTP while "npm run mcp:http" is running:
# [mcp_servers.ressie]
# url = "http://127.0.0.1:3333/mcp"`,
      },
    ],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    note: 'Antigravity CLI, App, and IDE read ~/.gemini/config/mcp_config.json globally and .agents/mcp_config.json per workspace. UI paths: App (Customizations → Installed → MCP Servers) or IDE (… → MCP Servers → Manage MCP Servers → View raw config). Legacy HTTP+SSE is unsupported.',
    snippets: [
      {
        id: 'agy-cli',
        title: 'Antigravity CLI (agy mcp add)',
        description:
          'Register stdio or Streamable HTTP via agy, then inspect status with agy mcp list or interactive /mcp.',
        code: `# Stdio (recommended default):
agy mcp add ressie -- node /path/to/ressie/mcp/stdio.js

# Or Streamable HTTP (requires "npm run mcp:http" running):
agy mcp add --type http ressie http://127.0.0.1:3333/mcp`,
      },
      {
        id: 'agy-config-stdio',
        title: 'Antigravity mcp_config.json — stdio',
        description:
          'Paste into ~/.gemini/config/mcp_config.json or <workspace>/.agents/mcp_config.json.',
        code: `{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/path/to/ressie/mcp/stdio.js"]
    }
  }
}`,
      },
      {
        id: 'agy-config-http',
        title: 'Antigravity mcp_config.json — Streamable HTTP',
        description:
          'Start npm run mcp:http first; both "url" and "serverUrl" are supported in mcp_config.json.',
        code: `{
  "mcpServers": {
    "ressie": {
      "url": "http://127.0.0.1:3333/mcp"
    }
  }
}`,
      },
    ],
  },
  {
    id: 'general',
    label: 'General',
    note: 'Works with Cursor, VS Code, Windsurf, Zed, MCP Inspector, and custom MCP 2026-07-28 clients. Both transports store résumés in ~/.ressie/resumes.json (override with --store or RESSIE_MCP_STORE). See docs/mcp-setup-guide.md for the full reference.',
    snippets: [
      {
        id: 'general-stdio',
        title: 'Generic stdio JSON (Cursor / Windsurf / mcpServers)',
        description:
          'Standard stdio server entry for .cursor/mcp.json or any client expecting an "mcpServers" map.',
        code: `{
  "mcpServers": {
    "ressie": {
      "command": "node",
      "args": ["/path/to/ressie/mcp/stdio.js"]
    }
  }
}`,
      },
      {
        id: 'general-http',
        title: 'Streamable HTTP Server (2026-07-28 stateless)',
        description:
          'Start the loopback HTTP + Local Bridge server on 127.0.0.1:3333/mcp, then connect in the Local Bridge tab.',
        code: `# 1. Start the local MCP + Bridge HTTP server
npm run mcp:http

# 2. Point your MCP 2026-07-28 Streamable HTTP client at:
{
  "mcpServers": {
    "ressie-http": {
      "type": "streamable-http",
      "url": "http://127.0.0.1:3333/mcp"
    }
  }
}`,
      },
      {
        id: 'general-inspector',
        title: 'MCP Inspector',
        description:
          'Interactively inspect schemas, test ressie_* tools, and browse prompts & SEP-2640 skills.',
        code: `npm run mcp:inspect`,
      },
    ],
  },
];

const BRIDGE_STATUS_LABELS = {
  disconnected: 'Disconnected',
  connecting: 'Connecting…',
  connected: 'Connected',
  error: 'Error',
};

function formatSyncTime(timestamp) {
  if (!timestamp) return 'Never';
  try {
    return new Date(timestamp).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return 'Unknown';
  }
}

export default function McpControlModal({
  onClose,
  webMcpStatus = { supported: false, apiSource: null, registeredCount: 0 },
  bridgeConfig = { enabled: false, autoSync: true, url: DEFAULT_BRIDGE_URL },
  bridgeStatus = 'disconnected',
  bridgeRevision = null,
  bridgeLastSyncAt = null,
  bridgeError = '',
  bridgeFeedback = '',
  isSyncing = false,
  onConnectBridge,
  onDisconnectBridge,
  onToggleAutoSync,
  onPushBridge,
  onPullBridge,
}) {
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'bridge' | 'setup'
  const [setupClient, setSetupClient] = useState('claude'); // 'claude' | 'codex' | 'antigravity' | 'general'
  const [toolFilter, setToolFilter] = useState('all'); // 'all' | 'webmcp' | 'local'
  const [toolSearch, setToolSearch] = useState('');
  const [urlInput, setUrlInput] = useState(bridgeConfig.url || DEFAULT_BRIDGE_URL);
  const [copiedId, setCopiedId] = useState(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    setUrlInput(bridgeConfig.url || DEFAULT_BRIDGE_URL);
  }, [bridgeConfig.url]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, [onClose]);

  const handleCopy = (id, text) => {
    if (!navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 2000);
    }).catch(() => {});
  };

  const urlValid = isLoopbackUrl(urlInput);
  const isConnected = bridgeStatus === 'connected';
  const isConnecting = bridgeStatus === 'connecting';
  const activeSetupGuide =
    CLIENT_SETUP_GUIDES.find((guide) => guide.id === setupClient) || CLIENT_SETUP_GUIDES[0];

  const normalizedQuery = toolSearch.trim().toLowerCase();
  const visibleTools = ALL_TOOL_ROWS.filter((tool) => {
    if (toolFilter !== 'all' && tool.surface !== toolFilter) return false;
    if (!normalizedQuery) return true;
    return (
      tool.name.toLowerCase().includes(normalizedQuery) ||
      tool.description.toLowerCase().includes(normalizedQuery) ||
      tool.surfaceLabel.toLowerCase().includes(normalizedQuery)
    );
  });

  const handleBridgeAction = (e) => {
    e.preventDefault();
    if (isConnected || isConnecting) {
      onDisconnectBridge?.();
    } else if (urlValid) {
      onConnectBridge?.(urlInput);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal mcp-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mcp-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="mcp-modal-title-group">
            <h2 id="mcp-modal-title">MCP Control</h2>
            <span className="mcp-protocol-tag">2026-07-28</span>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close MCP Control"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="mcp-tabs" role="tablist" aria-label="MCP sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={`mcp-tab ${activeTab === 'overview' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('overview')}
          >
            WebMCP &amp; Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bridge'}
            className={`mcp-tab ${activeTab === 'bridge' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('bridge')}
          >
            <span
              className={`mcp-status-chip-dot mcp-status-chip-dot--${bridgeStatus}`}
              aria-hidden="true"
            />
            Local Bridge
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'setup'}
            className={`mcp-tab ${activeTab === 'setup' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('setup')}
          >
            Client Setup
          </button>
        </div>

        <div className="mcp-modal-body">
          {activeTab === 'overview' && (
            <>
              <p className="mcp-lead">
                Ressie implements the <strong>MCP 2026-07-28</strong> interface across two
                local-first surfaces: in-browser W3C WebMCP tools operating directly on your live
                editor state, and an opt-in loopback bridge for external desktop or CLI clients.
              </p>

              <div className="mcp-status-grid">
                <div className="mcp-status-cell">
                  <div className="mcp-status-cell-head">
                    <span className="eyebrow">Browser WebMCP</span>
                    <span
                      className={`mcp-status-chip ${
                        webMcpStatus.supported ? 'mcp-status-chip--webmcp' : ''
                      }`}
                    >
                      <span
                        className={`mcp-status-chip-dot ${
                          webMcpStatus.supported
                            ? 'mcp-status-chip-dot--webmcp'
                            : 'mcp-status-chip-dot--unsupported'
                        }`}
                        aria-hidden="true"
                      />
                      {webMcpStatus.supported ? 'Detected' : 'Unsupported'}
                    </span>
                  </div>
                  <p className="mcp-status-meta">
                    {webMcpStatus.supported ? (
                      <>
                        Registered <span className="mono">{webMcpStatus.registeredCount}</span> tools
                        via <code>{webMcpStatus.apiSource}</code> with{' '}
                        <code>AbortSignal</code> cleanup.
                      </>
                    ) : (
                      <>
                        <code>document.modelContext</code> was not detected in this browser. WebMCP
                        activates automatically in WebMCP-capable browsers; local stdio &amp; HTTP
                        MCP work in any browser.
                      </>
                    )}
                  </p>
                </div>

                <div className="mcp-status-cell">
                  <div className="mcp-status-cell-head">
                    <span className="eyebrow">Local HTTP Bridge</span>
                    <span className={`mcp-status-chip mcp-status-chip--${bridgeStatus}`}>
                      <span
                        className={`mcp-status-chip-dot mcp-status-chip-dot--${bridgeStatus}`}
                        aria-hidden="true"
                      />
                      {BRIDGE_STATUS_LABELS[bridgeStatus] || 'Disconnected'}
                    </span>
                  </div>
                  <p className="mcp-status-meta">
                    Opt-in loopback sync at <code>{bridgeConfig.url || DEFAULT_BRIDGE_URL}</code>.{' '}
                    {isConnected ? (
                      <>
                        Revision <span className="mono">#{bridgeRevision ?? 0}</span> · Last sync{' '}
                        <span className="mono">{formatSyncTime(bridgeLastSyncAt)}</span>.
                      </>
                    ) : (
                      'Disabled by default to preserve zero-network privacy.'
                    )}
                  </p>
                </div>
              </div>

              <div className="mcp-directory-controls">
                <input
                  type="text"
                  className="form-input mcp-search-input"
                  placeholder="Search tools by name or description…"
                  value={toolSearch}
                  onChange={(e) => setToolSearch(e.target.value)}
                  aria-label="Search MCP tools"
                />
                <div className="mcp-filter-pills">
                  <button
                    type="button"
                    className={`mcp-filter-pill ${toolFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setToolFilter('all')}
                  >
                    All ({ALL_TOOL_ROWS.length})
                  </button>
                  <button
                    type="button"
                    className={`mcp-filter-pill ${toolFilter === 'webmcp' ? 'is-active' : ''}`}
                    onClick={() => setToolFilter('webmcp')}
                  >
                    WebMCP ({WEBMCP_TOOL_SPECS.length})
                  </button>
                  <button
                    type="button"
                    className={`mcp-filter-pill ${toolFilter === 'local' ? 'is-active' : ''}`}
                    onClick={() => setToolFilter('local')}
                  >
                    Local Server ({LOCAL_MCP_TOOL_SPECS.length})
                  </button>
                </div>
              </div>

              <div className="mcp-table-wrap">
                <table className="mcp-tools-table">
                  <thead>
                    <tr>
                      <th>Tool</th>
                      <th>Surface</th>
                      <th>Access</th>
                      <th>Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTools.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="mcp-empty-cell">
                          No tools match &ldquo;{toolSearch}&rdquo;.
                        </td>
                      </tr>
                    ) : (
                      visibleTools.map((tool) => (
                        <tr key={tool.key}>
                          <td className="mcp-tool-name">{tool.name}</td>
                          <td>
                            <span className="badge">{tool.surfaceLabel}</span>
                          </td>
                          <td>
                            <span className="mcp-mode-badge">
                              {tool.readOnly ? 'Read' : 'Write'}
                            </span>
                          </td>
                          <td>{tool.description}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === 'bridge' && (
            <>
              <div className="mcp-alert mcp-alert--info">
                <strong>Opt-in Localhost Sync:</strong> Ressie never contacts external servers.
                Only <code>http://</code> loopback addresses (<code>127.0.0.1</code>,{' '}
                <code>localhost</code>, <code>[::1]</code>) are allowed.
              </div>

              <div className="mcp-bridge-banner">
                <span className={`mcp-status-chip mcp-status-chip--${bridgeStatus}`}>
                  <span
                    className={`mcp-status-chip-dot mcp-status-chip-dot--${bridgeStatus}`}
                    aria-hidden="true"
                  />
                  {BRIDGE_STATUS_LABELS[bridgeStatus] || 'Disconnected'}
                </span>

                <div className="mcp-bridge-metrics">
                  <div className="mcp-metric">
                    <span className="eyebrow">Revision</span>
                    <span className="mcp-metric-val">
                      {bridgeRevision !== null && bridgeRevision !== undefined
                        ? `#${bridgeRevision}`
                        : '—'}
                    </span>
                  </div>
                  <div className="mcp-metric">
                    <span className="eyebrow">Last Sync</span>
                    <span className="mcp-metric-val">{formatSyncTime(bridgeLastSyncAt)}</span>
                  </div>
                </div>
              </div>

              <form className="form-group" onSubmit={handleBridgeAction}>
                <label htmlFor="mcp-bridge-url">Local Bridge URL</label>
                <div className="mcp-url-row">
                  <input
                    id="mcp-bridge-url"
                    type="text"
                    className="form-input mcp-url-input"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder={DEFAULT_BRIDGE_URL}
                    disabled={isConnected || isConnecting}
                  />
                  <button
                    type="submit"
                    className={`btn ${isConnected || isConnecting ? 'btn-secondary' : 'btn-primary'}`}
                    disabled={!isConnected && !isConnecting && !urlValid}
                  >
                    {isConnected || isConnecting ? 'Disconnect' : 'Connect'}
                  </button>
                </div>
                {!urlValid && (
                  <div className="mcp-alert mcp-alert--error">
                    Invalid bridge URL. Only loopback <code>http://</code> URLs (
                    <code>127.0.0.1</code>, <code>localhost</code>, <code>[::1]</code>) are
                    permitted.
                  </div>
                )}
              </form>

              <label className="mcp-toggle-card">
                <input
                  type="checkbox"
                  checked={Boolean(bridgeConfig.autoSync)}
                  onChange={(e) => onToggleAutoSync?.(e.target.checked)}
                />
                <div className="mcp-toggle-copy">
                  <span className="mcp-toggle-title">
                    Auto-sync changes between browser &amp; local MCP server
                  </span>
                  <span className="mcp-toggle-desc">
                    Automatically pulls incoming SSE <code>store_updated</code> revisions and
                    debounces local saves to <code>PUT /bridge/state</code>.
                  </span>
                </div>
              </label>

              <div className="mcp-bridge-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onPushBridge?.()}
                  disabled={!isConnected || isSyncing}
                >
                  {isSyncing ? 'Syncing…' : 'Push Browser → MCP'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onPullBridge?.()}
                  disabled={!isConnected || isSyncing}
                >
                  {isSyncing ? 'Syncing…' : 'Pull MCP → Browser'}
                </button>
              </div>

              {bridgeError && <div className="mcp-alert mcp-alert--error">{bridgeError}</div>}
              {!bridgeError && bridgeFeedback && (
                <div className="mcp-alert mcp-alert--success">{bridgeFeedback}</div>
              )}
            </>
          )}

          {activeTab === 'setup' && (
            <>
              <p className="mcp-lead">
                Connect Claude, Codex, Antigravity, or any MCP-compatible host to Ressie&apos;s
                local <code>stdio</code> or stateless <code>2026-07-28</code> Streamable HTTP
                server.
              </p>

              <div className="mcp-filter-pills" role="group" aria-label="Choose MCP client guide">
                {CLIENT_SETUP_GUIDES.map((guide) => (
                  <button
                    key={guide.id}
                    type="button"
                    className={`mcp-filter-pill ${setupClient === guide.id ? 'is-active' : ''}`}
                    aria-pressed={setupClient === guide.id}
                    onClick={() => setSetupClient(guide.id)}
                  >
                    {guide.label}
                  </button>
                ))}
              </div>

              <div className="mcp-alert mcp-alert--info">{activeSetupGuide.note}</div>

              <div className="mcp-snippet-list">
                {activeSetupGuide.snippets.map((item) => (
                  <div key={item.id} className="mcp-snippet-card">
                    <div className="mcp-snippet-head">
                      <div className="mcp-snippet-title-wrap">
                        <span className="eyebrow">{item.title}</span>
                        <span className="mcp-snippet-desc">{item.description}</span>
                      </div>
                      <button
                        type="button"
                        className={`mcp-copy-btn ${copiedId === item.id ? 'is-copied' : ''}`}
                        onClick={() => handleCopy(item.id, item.code)}
                      >
                        {copiedId === item.id ? '✓ Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="mcp-snippet-pre">{item.code}</pre>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
