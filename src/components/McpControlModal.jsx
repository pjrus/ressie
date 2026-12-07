import { useState, useEffect, useRef } from 'react';
import { WEBMCP_TOOL_SPECS } from '../mcp/webMcp.js';
import { DEFAULT_BRIDGE_URL, isLoopbackUrl } from '../mcp/bridgeClient.js';

const LOCAL_MCP_TOOL_SPECS = [
  {
    name: 'ressie_list_resumes',
    surface: 'local',
    readOnly: true,
    description: 'List résumé summaries (filterable by archived, pinned, tags, or search).',
  },
  {
    name: 'ressie_get_resume',
    surface: 'local',
    readOnly: true,
    description: 'Read full metadata, structured data, settings, and version count for a résumé.',
  },
  {
    name: 'ressie_create_resume',
    surface: 'local',
    readOnly: false,
    description: 'Create a new résumé draft with optional template, header, sections, tags, and settings.',
  },
  {
    name: 'ressie_update_resume_meta',
    surface: 'local',
    readOnly: false,
    description: 'Update name, tags, pinned, or archived metadata flags.',
  },
  {
    name: 'ressie_update_header',
    surface: 'local',
    readOnly: false,
    description: 'Patch contact header fields (name, phone, email, LinkedIn, website).',
  },
  {
    name: 'ressie_update_settings',
    surface: 'local',
    readOnly: false,
    description: 'Patch template choice and typography, margin, or Deedy layout settings.',
  },
  {
    name: 'ressie_manage_section',
    surface: 'local',
    readOnly: false,
    description: 'Add, update, remove, or reorder résumé sections.',
  },
  {
    name: 'ressie_manage_entry',
    surface: 'local',
    readOnly: false,
    description: 'Add, update, or remove individual entries inside a section.',
  },
  {
    name: 'ressie_replace_resume_content',
    surface: 'local',
    readOnly: false,
    description: 'Atomically replace normalized data (and optionally settings) with auto-checkpoint safety.',
  },
  {
    name: 'ressie_duplicate_resume',
    surface: 'local',
    readOnly: false,
    description: 'Clone an existing résumé under a new name.',
  },
  {
    name: 'ressie_delete_resume',
    surface: 'local',
    readOnly: false,
    description: 'Archive a résumé by default, or permanently delete it with confirm: true.',
  },
  {
    name: 'ressie_manage_versions',
    surface: 'local',
    readOnly: false,
    description: 'List, create labeled checkpoints, rename, restore, or delete versions.',
  },
  {
    name: 'ressie_generate_latex',
    surface: 'local',
    readOnly: true,
    description: 'Render complete .tex source via buildResumeLaTeX (with optional .cls notice for Awesome-CV).',
  },
  {
    name: 'ressie_import_export',
    surface: 'local',
    readOnly: false,
    description: 'Import or export single-résumé JSON or full backup bundles.',
  },
];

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

const SETUP_SNIPPETS = [
  {
    id: 'stdio-config',
    title: 'Claude Desktop / Cursor — stdio config',
    description:
      'Add to claude_desktop_config.json or .cursor/mcp.json (replace /path/to/ressie with your local clone path).',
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
    id: 'stdio-cli',
    title: 'Claude Code CLI / npm — stdio',
    description: 'Register the stdio server from your local checkout or run it directly via npm.',
    code: `claude mcp add ressie -- node /path/to/ressie/mcp/stdio.js
# or start locally via npm:
npm run mcp:stdio`,
  },
  {
    id: 'streamable-http',
    title: 'Streamable HTTP Server (2026-07-28 stateless)',
    description:
      'Run the localhost HTTP bridge + stateless MCP endpoint at http://127.0.0.1:3333/mcp, then connect in the Local Bridge tab.',
    code: `# 1. Start the local MCP + Bridge HTTP server
npm run mcp:http

# 2. Client config for MCP 2026-07-28 Streamable HTTP:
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
    id: 'inspector',
    title: 'MCP Inspector',
    description: 'Interactively test tools, schemas, and payloads in the official MCP Inspector.',
    code: `npm run mcp:inspect`,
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
            ✕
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
                Connect Claude Desktop, Claude Code, Cursor, or MCP Inspector to Ressie&apos;s local{' '}
                <code>stdio</code> or stateless <code>2026-07-28</code> Streamable HTTP server.
              </p>

              <div className="mcp-snippet-list">
                {SETUP_SNIPPETS.map((item) => (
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
