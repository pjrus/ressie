import { useState, useEffect, useRef, useCallback } from 'react';
import FormPane from './FormPane.jsx';
import PdfViewer from './PdfViewer.jsx';
import VersionHistoryDrawer from './VersionHistoryDrawer.jsx';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { TEMPLATES, TEMPLATE_LABELS, buildResumeLaTeX } from '../latex/templates.js';
import { compileLatexInBrowser, prewarmLatexCompiler } from '../latex/wasmCompiler.js';
import { captureAndSaveThumbnail } from '../utils/thumbnailManager.js';
import {
  saveVersion,
  loadVersions,
  restoreVersion,
  deleteVersion,
  renameVersion,
  hasContentChanged,
} from '../utils/versionManager.js';

const DEBOUNCE_MS = 1500;
const AUTO_SAVE_VERSION_MS = 30000;

export default function Editor({
  resumeData,
  setResumeData,
  settings,
  setSettings,
  onBack,
  theme,
  toggleTheme,
  onSave,
  onAutoSave,
  onRestoreVersion,
  onVersionChange,
  externalSyncTick = 0,
  isSaving,
  activeResumeId,
  onOpenMcp,
  mcpStatus,
}) {
  const [pdfUrl, setPdfUrl] = useState(null);
  const [status, setStatus] = useState('idle');
  const [errorLog, setErrorLog] = useState('');
  const [autoCompile, setAutoCompile] = useState(true);
  const [leftWidth, setLeftWidth] = useState(52); // percent
  const [saveState, setSaveState] = useState('idle'); // 'idle', 'saving', 'saved', 'error'
  const [saveError, setSaveError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showPdfOnMobile, setShowPdfOnMobile] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState([]);
  const [historyFeedback, setHistoryFeedback] = useState('');
  const isMobile = useMediaQuery('(max-width: 639px)');

  const debounceTimer = useRef(null);
  const autoVersionTimer = useRef(null);
  const hasInitializedAutoVersion = useRef(false);
  const historyFeedbackTimer = useRef(null);
  const prevPdfUrl = useRef(null);
  const compileSeqRef = useRef(0);
  const isDragging = useRef(false);
  const saveStateTimer = useRef(null);
  const thumbnailTimerRef = useRef(null);
  const autoPersistTimer = useRef(null);
  const hasInitializedAutoPersist = useRef(false);
  const prevPersistContextRef = useRef({ resumeId: activeResumeId, externalSyncTick });
  const pdfViewerRef = useRef(null);

  const refreshVersions = useCallback(() => {
    if (!activeResumeId) return;
    setVersions(loadVersions(activeResumeId));
  }, [activeResumeId]);

  const showHistoryFeedback = useCallback((message) => {
    if (historyFeedbackTimer.current) {
      clearTimeout(historyFeedbackTimer.current);
    }
    setHistoryFeedback(message);
    historyFeedbackTimer.current = setTimeout(() => {
      setHistoryFeedback('');
    }, 3500);
  }, []);

  // Load version history when active resume changes
  useEffect(() => {
    hasInitializedAutoVersion.current = false;
    clearTimeout(thumbnailTimerRef.current);
    thumbnailTimerRef.current = null;
    refreshVersions();
  }, [activeResumeId, refreshVersions]);

  // Refresh versions when WebMCP or Bridge updates storage externally
  useEffect(() => {
    if (externalSyncTick > 0) {
      refreshVersions();
    }
  }, [externalSyncTick, refreshVersions]);

  // Pre-warm the in-browser WASM TeX compiler on editor mount
  useEffect(() => {
    prewarmLatexCompiler();
    return () => {
      compileSeqRef.current += 1;
      clearTimeout(thumbnailTimerRef.current);
      thumbnailTimerRef.current = null;
      clearTimeout(autoPersistTimer.current);
      if (prevPdfUrl.current) {
        URL.revokeObjectURL(prevPdfUrl.current);
        prevPdfUrl.current = null;
      }
    };
  }, []);

  // ── Compile ────────────────────────────────────────────────────────────────
  const compile = useCallback(async (data, cfg = {}) => {
    const seq = ++compileSeqRef.current;
    setStatus('compiling');
    setErrorLog('');
    try {
      const source = buildResumeLaTeX(data, cfg);
      const { blob } = await compileLatexInBrowser(source);
      if (seq !== compileSeqRef.current) return;
      const url = URL.createObjectURL(blob);
      if (prevPdfUrl.current) URL.revokeObjectURL(prevPdfUrl.current);
      prevPdfUrl.current = url;
      setPdfUrl(url);
      setStatus('ok');

      // Capture thumbnail after successful compilation
      if (activeResumeId) {
        // Use a small delay to ensure the PDF is rendered in the viewer
        clearTimeout(thumbnailTimerRef.current);
        thumbnailTimerRef.current = setTimeout(() => {
          thumbnailTimerRef.current = null;
          captureAndSaveThumbnail(pdfViewerRef, activeResumeId, 0.4).catch(err => {
            console.error('Failed to capture thumbnail:', err);
          });
        }, 100);
      }
    } catch (e) {
      if (seq !== compileSeqRef.current) return;
      setStatus('error');
      setErrorLog(e.detail || e.message);
    }
  }, [activeResumeId]);

  // ── Auto-compile ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!autoCompile) return;
    clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => compile(resumeData, settings), DEBOUNCE_MS);
    return () => clearTimeout(debounceTimer.current);
  }, [resumeData, settings, autoCompile, compile]);

  // ── Auto-save edited content & settings to localStorage ─────────────────
  useEffect(() => {
    if (!activeResumeId || typeof onAutoSave !== 'function') return undefined;
    const prev = prevPersistContextRef.current;
    if (
      !hasInitializedAutoPersist.current ||
      prev.resumeId !== activeResumeId ||
      prev.externalSyncTick !== externalSyncTick
    ) {
      hasInitializedAutoPersist.current = true;
      prevPersistContextRef.current = { resumeId: activeResumeId, externalSyncTick };
      clearTimeout(autoPersistTimer.current);
      return undefined;
    }

    clearTimeout(autoPersistTimer.current);
    autoPersistTimer.current = setTimeout(() => {
      autoPersistTimer.current = null;
      onAutoSave(activeResumeId, resumeData, settings);
    }, 800);
    return () => clearTimeout(autoPersistTimer.current);
  }, [activeResumeId, resumeData, settings, externalSyncTick, onAutoSave]);

  // ── Auto-save version snapshots ────────────────────────────────────────────
  useEffect(() => {
    if (!activeResumeId) return;
    if (!hasInitializedAutoVersion.current) {
      hasInitializedAutoVersion.current = true;
      return;
    }
    clearTimeout(autoVersionTimer.current);
    autoVersionTimer.current = setTimeout(() => {
      if (hasContentChanged(activeResumeId, resumeData, settings)) {
        saveVersion(activeResumeId, resumeData, settings, '', false);
        refreshVersions();
        onVersionChange?.();
      }
    }, AUTO_SAVE_VERSION_MS);
    return () => clearTimeout(autoVersionTimer.current);
  }, [activeResumeId, resumeData, settings, refreshVersions, onVersionChange]);

  // ── Download .tex ──────────────────────────────────────────────────────────
  const downloadTex = () => {
    const blob = new Blob([buildResumeLaTeX(resumeData, settings)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: 'resume.tex' });
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Download PDF ───────────────────────────────────────────────────────────
  const downloadPdf = async () => {
    let url = prevPdfUrl.current;
    if (!url) { await compile(resumeData, settings); url = prevPdfUrl.current; }
    if (!url) return;
    Object.assign(document.createElement('a'), { href: url, download: 'resume.pdf' }).click();
  };

  // ── Resizable divider ──────────────────────────────────────────────────────
  const onDividerMouseDown = (e) => {
    e.preventDefault();
    isDragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const move = (me) => {
      if (!isDragging.current) return;
      setLeftWidth(Math.min(Math.max((me.clientX / window.innerWidth) * 100, 20), 80));
    };
    const up = () => {
      isDragging.current = false;
      document.body.style.cursor = document.body.style.userSelect = '';
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const applyTemplateDefaults = (prev, templateKey) => {
    const selected = TEMPLATES[templateKey] || TEMPLATES.jakes;
    return { ...prev, ...(selected.defaults || {}), template: templateKey };
  };

  const handleBack = async () => {
    // Trigger a final save before navigating back
    if (onSave) {
      await onSave();
    }

    // Capture final thumbnail before leaving
    if (activeResumeId && pdfUrl) {
      try {
        await captureAndSaveThumbnail(pdfViewerRef, activeResumeId, 0.3);
      } catch (err) {
        console.error('Failed to capture final thumbnail:', err);
      }
    }

    onBack();
  };

  const handleSave = async () => {
    // Clear any existing timer
    if (saveStateTimer.current) {
      clearTimeout(saveStateTimer.current);
    }

    try {
      // Show "Saving…" immediately
      setSaveState('saving');
      setSaveError('');

      // Call the parent save function
      await onSave();

      // Record a manual checkpoint if content has changed since the latest snapshot
      if (activeResumeId && hasContentChanged(activeResumeId, resumeData, settings)) {
        saveVersion(activeResumeId, resumeData, settings, '', true);
        refreshVersions();
      }

      // Show "Saved" briefly
      setSaveState('saved');

      // After 2 seconds, return to idle
      saveStateTimer.current = setTimeout(() => {
        setSaveState('idle');
      }, 2000);
    } catch (err) {
      // Show error state
      setSaveState('error');
      setSaveError(err.message || 'Failed to save');

      // Auto-reset after 4 seconds
      saveStateTimer.current = setTimeout(() => {
        setSaveState('idle');
        setSaveError('');
      }, 4000);
    }
  };

  // ── Version history handlers ───────────────────────────────────────────────
  const handleCreateCheckpoint = async (label = '') => {
    if (!activeResumeId) return;
    try {
      if (onSave) {
        await onSave();
      }
      const saved = saveVersion(activeResumeId, resumeData, settings, label, true);
      refreshVersions();
      if (saved) {
        onVersionChange?.();
        showHistoryFeedback(`Saved checkpoint "${saved.label}"`);
      } else {
        showHistoryFeedback('Could not save checkpoint (storage may be full)');
      }
    } catch (err) {
      showHistoryFeedback(err.message || 'Failed to save checkpoint');
    }
  };

  const handleRestoreFromHistory = (versionId) => {
    if (!activeResumeId) return;
    const restored = restoreVersion(activeResumeId, versionId);
    if (!restored) return;

    const savedSafety = hasContentChanged(activeResumeId, resumeData, settings)
      ? saveVersion(activeResumeId, resumeData, settings, 'Before restore', false)
      : null;

    if (onRestoreVersion) {
      onRestoreVersion(restored.data, restored.settings);
    } else {
      setResumeData(restored.data);
      setSettings(restored.settings);
    }

    if (!autoCompile) {
      compile(restored.data, restored.settings);
    }

    refreshVersions();
    showHistoryFeedback(
      savedSafety ? 'Restored version — previous state saved' : 'Version restored'
    );
  };

  const handleRenameVersion = (versionId, newLabel) => {
    if (!activeResumeId) return;
    renameVersion(activeResumeId, versionId, newLabel);
    refreshVersions();
    onVersionChange?.();
  };

  const handleDeleteVersion = (versionId) => {
    if (!activeResumeId) return;
    deleteVersion(activeResumeId, versionId);
    refreshVersions();
    onVersionChange?.();
  };

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (saveStateTimer.current) {
        clearTimeout(saveStateTimer.current);
      }
      if (autoVersionTimer.current) {
        clearTimeout(autoVersionTimer.current);
      }
      if (historyFeedbackTimer.current) {
        clearTimeout(historyFeedbackTimer.current);
      }
    };
  }, []);

  // ESC to exit fullscreen or close version history drawer
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setIsFullscreen(false);
        setHistoryOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {/* ── Toolbar ── */}
      <div className="toolbar">
        <div className="toolbar-group toolbar-group--left">
          <button className="btn btn-secondary back-button" onClick={handleBack}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
            Back
          </button>

          {!isMobile && (
            <>
              <label className="toggle-label compact auto-toggle">
                <input
                  type="checkbox"
                  checked={autoCompile}
                  onChange={(e) => setAutoCompile(e.target.checked)}
                />
                Auto
              </label>

              <button
                className="btn btn-primary compile-button"
                onClick={() => compile(resumeData, settings)}
                disabled={status === 'compiling'}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                Compile
              </button>

              <button
                className={`btn save-button ${
                  saveState === 'saving' ? 'btn-saving' :
                  saveState === 'saved' ? 'btn-saved' :
                  saveState === 'error' ? 'btn-error' :
                  'btn-success'
                }`}
                onClick={handleSave}
                disabled={saveState === 'saving'}
                title={saveError || 'Save resume to browser storage'}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                <span className="save-button-text">
                  {saveState === 'saving' && 'Saving…'}
                  {saveState === 'saved' && '✓ Saved'}
                  {saveState === 'error' && '✗ Failed'}
                  {saveState === 'idle' && 'Save'}
                </span>
              </button>

              <button
                className={`btn btn-secondary history-button ${historyOpen ? 'is-active' : ''}`}
                onClick={() => setHistoryOpen((o) => !o)}
                aria-expanded={historyOpen}
                title="View version history and checkpoints"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                History
              </button>
            </>
          )}
        </div>

        <div className="toolbar-divider" />

        <div className="toolbar-group toolbar-group--right">
          {!isMobile && (
            <>
              <button className="btn btn-secondary" onClick={downloadTex}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Save .tex
              </button>

              <button
                className="btn btn-export"
                onClick={downloadPdf}
                disabled={status === 'compiling'}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                Export PDF
              </button>

              <button
                className="btn btn-secondary"
                onClick={() => setIsFullscreen(true)}
                disabled={!pdfUrl}
                title="View PDF fullscreen"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                </svg>
                Full Screen
              </button>

              {onOpenMcp && (
                <button
                  type="button"
                  className={`btn btn-secondary mcp-trigger-btn ${mcpStatus?.connected ? 'is-connected' : ''}`}
                  onClick={onOpenMcp}
                  title={mcpStatus?.label || 'MCP & WebMCP Control'}
                >
                  {mcpStatus?.badgeState && mcpStatus.badgeState !== 'idle' && (
                    <span
                      className={`mcp-trigger-dot mcp-trigger-dot--${mcpStatus.badgeState}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>MCP</span>
                </button>
              )}
            </>
          )}

          {isMobile && (
            <button
              className="btn btn-secondary"
              onClick={() => setShowPdfOnMobile(!showPdfOnMobile)}
              title={showPdfOnMobile ? "Show form editor" : "Show PDF preview"}
            >
              {showPdfOnMobile ? (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/>
                  </svg>
                  Form
                </>
              ) : (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                    <polyline points="14 2 14 8 20 8"/>
                  </svg>
                  PDF
                </>
              )}
            </button>
          )}

          <button className="theme-toggle theme-toggle--inline" onClick={toggleTheme} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            {theme === 'dark' ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          {isMobile && (
            <button
              className="btn btn-secondary mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              title="More actions"
              aria-label="Open menu"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="3" y1="6" x2="21" y2="6"/>
                <line x1="3" y1="12" x2="21" y2="12"/>
                <line x1="3" y1="18" x2="21" y2="18"/>
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* ── Mobile side drawer ── */}
      {isMobile && drawerOpen && (
        <>
          <div className="mobile-drawer-backdrop" onClick={() => setDrawerOpen(false)} />
          <div className="mobile-drawer">
            <div className="mobile-drawer-header">
              <span>Actions</span>
              <button className="mobile-drawer-close" onClick={() => setDrawerOpen(false)} aria-label="Close menu">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>

            <div className="mobile-drawer-section-label">Compile</div>

            <label className="mobile-drawer-item mobile-drawer-toggle">
              <span className="mobile-drawer-item-label">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
                </svg>
                Auto-compile
              </span>
              <input
                type="checkbox"
                checked={autoCompile}
                onChange={(e) => setAutoCompile(e.target.checked)}
              />
            </label>

            <button
              className="mobile-drawer-item"
              onClick={() => { compile(resumeData, settings); setDrawerOpen(false); }}
              disabled={status === 'compiling'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
              <span className="mobile-drawer-item-label">Compile</span>
            </button>

            <div className="mobile-drawer-section-label">File</div>

            <button
              className={`mobile-drawer-item ${saveState === 'saved' ? 'mobile-drawer-item--success' : saveState === 'error' ? 'mobile-drawer-item--error' : ''}`}
              onClick={() => { handleSave(); setDrawerOpen(false); }}
              disabled={saveState === 'saving'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
                <polyline points="17 21 17 13 7 13 7 21"/>
                <polyline points="7 3 7 8 15 8"/>
              </svg>
              <span className="mobile-drawer-item-label">
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? '✓ Saved' : saveState === 'error' ? '✗ Failed' : 'Save'}
              </span>
            </button>

            <button
              className="mobile-drawer-item"
              onClick={() => { setDrawerOpen(false); setHistoryOpen(true); }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span className="mobile-drawer-item-label">Version History</span>
            </button>

            <button
              className="mobile-drawer-item"
              onClick={() => { downloadTex(); setDrawerOpen(false); }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span className="mobile-drawer-item-label">Download .tex</span>
            </button>

            <button
              className="mobile-drawer-item"
              onClick={() => { downloadPdf(); setDrawerOpen(false); }}
              disabled={status === 'compiling'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <polyline points="14 2 14 8 20 8"/>
              </svg>
              <span className="mobile-drawer-item-label">Export PDF</span>
            </button>

            {onOpenMcp && (
              <>
                <div className="mobile-drawer-section-label">Integrations</div>
                <button
                  type="button"
                  className="mobile-drawer-item"
                  onClick={() => { setDrawerOpen(false); onOpenMcp(); }}
                >
                  {mcpStatus?.badgeState && mcpStatus.badgeState !== 'idle' ? (
                    <span
                      className={`mcp-trigger-dot mcp-trigger-dot--${mcpStatus.badgeState}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="3" width="18" height="18" />
                      <path d="M9 9h6v6H9z" />
                    </svg>
                  )}
                  <span className="mobile-drawer-item-label">
                    {mcpStatus?.connected ? 'MCP Control (Connected)' : 'MCP Control'}
                  </span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* ── Version History drawer ── */}
      <VersionHistoryDrawer
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        versions={versions}
        templateLabels={TEMPLATE_LABELS}
        onCreateCheckpoint={handleCreateCheckpoint}
        onRestore={handleRestoreFromHistory}
        onRename={handleRenameVersion}
        onDelete={handleDeleteVersion}
        feedbackMessage={historyFeedback}
      />

      {/* ── Fullscreen PDF overlay ── */}
      {isFullscreen && (
        <div className="pdf-fullscreen-overlay">
          <div className="pdf-fullscreen-header">
            <span className="pdf-fullscreen-title">PDF Preview</span>
            <button
              className="btn btn-secondary pdf-fullscreen-close"
              onClick={() => setIsFullscreen(false)}
              title="Exit fullscreen (Esc)"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/>
              </svg>
              Exit Full Screen
            </button>
          </div>
          <div className="pdf-fullscreen-body">
            <PdfViewer file={pdfUrl} />
          </div>
        </div>
      )}

      {/* ── Split layout ── */}
      <div className="layout">
        {/* Form pane - show on desktop/tablet or when not showing PDF on mobile */}
        {!isMobile || !showPdfOnMobile ? (
          <div className="pane" style={{ width: isMobile ? '100%' : `${leftWidth}%` }}>
            <div className="editor-pane-header">
              <div className="pane-label">Resume Editor</div>
              <select
                className="template-select template-select--editor"
                value={settings.template || 'jakes'}
                onChange={(e) => setSettings((s) => applyTemplateDefaults(s, e.target.value))}
              >
                {Object.entries(TEMPLATES).map(([key, { label }]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            <FormPane
              data={resumeData}
              onChange={setResumeData}
              settings={settings}
              onSettingsChange={setSettings}
            />
            {status === 'error' && errorLog && (
              <div className="error-panel">{errorLog}</div>
            )}
          </div>
        ) : null}

        {/* Divider - only on desktop/tablet */}
        {!isMobile && <div className="divider" onMouseDown={onDividerMouseDown} />}

        {/* PDF preview pane - show on desktop/tablet or when showing PDF on mobile */}
        {!isMobile || showPdfOnMobile ? (
          <div className="pane preview-wrap" style={{ width: isMobile ? '100%' : `${100 - leftWidth}%` }}>
            <div className="editor-pane-header">
              <div className="pane-label">PDF Preview</div>
            </div>
            {pdfUrl ? (
              <PdfViewer ref={pdfViewerRef} file={pdfUrl} />
            ) : (
              <div className="preview-placeholder">
                <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                <p>Hit Compile to see preview</p>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}
