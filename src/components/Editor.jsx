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
  resumeName = 'Untitled resume',
  onRenameResume,
  onOpenMcp,
  mcpStatus,
}) {
  const [pdfUrl, setPdfUrl] = useState(null);
  const [status, setStatus] = useState('idle');
  const [errorLog, setErrorLog] = useState('');
  const [errorCopied, setErrorCopied] = useState(false);
  const [autoCompile, setAutoCompile] = useState(true);
  const [leftWidth, setLeftWidth] = useState(50); // percent
  const [saveState, setSaveState] = useState('idle'); // 'idle', 'saving', 'saved', 'error'
  const [saveError, setSaveError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showPdfOnMobile, setShowPdfOnMobile] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState([]);
  const [historyFeedback, setHistoryFeedback] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(resumeName);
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
  const titleInputRef = useRef(null);

  useEffect(() => {
    setTitleDraft(resumeName);
  }, [resumeName]);

  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  const commitTitleRename = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== resumeName && onRenameResume) {
      onRenameResume(trimmed);
    } else {
      setTitleDraft(resumeName);
    }
    setEditingTitle(false);
  };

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

      if (activeResumeId) {
        clearTimeout(thumbnailTimerRef.current);
        thumbnailTimerRef.current = setTimeout(() => {
          thumbnailTimerRef.current = null;
          captureAndSaveThumbnail(pdfViewerRef, activeResumeId, 0.4).catch((err) => {
            console.error('Failed to capture thumbnail:', err);
          });
        }, 120);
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
    const safeName = (resumeName || 'resume').replace(/[\\/:*?"<>|]/g, '').trim() || 'resume';
    const blob = new Blob([buildResumeLaTeX(resumeData, settings)], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `${safeName}.tex` });
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Download PDF ───────────────────────────────────────────────────────────
  const downloadPdf = async () => {
    const safeName = (resumeName || 'resume').replace(/[\\/:*?"<>|]/g, '').trim() || 'resume';
    let url = prevPdfUrl.current;
    if (!url) {
      await compile(resumeData, settings);
      url = prevPdfUrl.current;
    }
    if (!url) return;
    Object.assign(document.createElement('a'), { href: url, download: `${safeName}.pdf` }).click();
  };

  // ── Resizable divider ──────────────────────────────────────────────────────
  const onDividerMouseDown = (e) => {
    e.preventDefault();
    isDragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const move = (me) => {
      if (!isDragging.current) return;
      setLeftWidth(Math.min(Math.max((me.clientX / window.innerWidth) * 100, 28), 72));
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
    if (onSave) {
      await onSave();
    }
    if (activeResumeId && pdfUrl) {
      try {
        await captureAndSaveThumbnail(pdfViewerRef, activeResumeId, 0.3);
      } catch (err) {
        console.error('Failed to capture final thumbnail:', err);
      }
    }
    onBack();
  };

  const handleSave = useCallback(async () => {
    if (saveStateTimer.current) {
      clearTimeout(saveStateTimer.current);
    }

    try {
      setSaveState('saving');
      setSaveError('');
      await onSave();

      if (activeResumeId && hasContentChanged(activeResumeId, resumeData, settings)) {
        saveVersion(activeResumeId, resumeData, settings, '', true);
        refreshVersions();
      }

      setSaveState('saved');
      saveStateTimer.current = setTimeout(() => {
        setSaveState('idle');
      }, 2200);
    } catch (err) {
      setSaveState('error');
      setSaveError(err.message || 'Failed to save');
      saveStateTimer.current = setTimeout(() => {
        setSaveState('idle');
        setSaveError('');
      }, 4000);
    }
  }, [activeResumeId, onSave, refreshVersions, resumeData, settings]);

  // ── Version history handlers ───────────────────────────────────────────────
  const handleCreateCheckpoint = async (label = '') => {
    if (!activeResumeId) return;
    try {
      if (onSave) await onSave();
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
      if (saveStateTimer.current) clearTimeout(saveStateTimer.current);
      if (autoVersionTimer.current) clearTimeout(autoVersionTimer.current);
      if (historyFeedbackTimer.current) clearTimeout(historyFeedbackTimer.current);
    };
  }, []);

  // Keyboard shortcuts: Esc closes overlays, Cmd/Ctrl+S saves, Cmd/Ctrl+Enter compiles
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setIsFullscreen(false);
        setHistoryOpen(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        compile(resumeData, settings);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compile, handleSave, resumeData, settings]);

  const handleCopyError = () => {
    if (!errorLog || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(errorLog).then(() => {
      setErrorCopied(true);
      setTimeout(() => setErrorCopied(false), 1800);
    }).catch(() => {});
  };

  // Compute calm single status indicator
  let statusTone = '';
  let statusLabel = '';
  if (saveState === 'error') {
    statusTone = 'compile-status--error';
    statusLabel = 'Save failed';
  } else if (status === 'error') {
    statusTone = 'compile-status--error';
    statusLabel = 'Compile error';
  } else if (status === 'compiling') {
    statusTone = 'compile-status--working';
    statusLabel = 'Compiling…';
  } else if (saveState === 'saving' || isSaving) {
    statusTone = 'compile-status--working';
    statusLabel = 'Saving…';
  } else if (saveState === 'saved') {
    statusTone = 'compile-status--ok';
    statusLabel = 'Saved';
  } else if (status === 'ok') {
    statusTone = 'compile-status--ok';
    statusLabel = 'Synced';
  }

  return (
    <>
      {/* ── Toolbar ── */}
      <header className="toolbar">
        <div className="toolbar-group toolbar-group--left">
          <button type="button" className="btn btn-ghost back-button" onClick={handleBack} title="Back to drafts">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            {!isMobile && <span>Drafts</span>}
          </button>

          <div className="toolbar-divider" />

          <div className="toolbar-doc-meta">
            {editingTitle ? (
              <input
                ref={titleInputRef}
                type="text"
                className="toolbar-doc-name-input"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitleRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitTitleRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setTitleDraft(resumeName);
                    setEditingTitle(false);
                  }
                }}
                aria-label="Resume name"
              />
            ) : (
              <button
                type="button"
                className="toolbar-doc-name"
                onClick={() => setEditingTitle(true)}
                title="Click to rename"
              >
                {resumeName}
              </button>
            )}

            {!isMobile && statusLabel && (
              <span className={`compile-status ${statusTone}`} role="status" aria-live="polite">
                <span className="compile-status-dot" aria-hidden="true" />
                {statusLabel}
              </span>
            )}
          </div>
        </div>

        <div className="toolbar-group toolbar-group--right">
          {!isMobile && (
            <>
              <button
                type="button"
                className={`btn btn-secondary save-button ${
                  saveState === 'saving' ? 'btn-saving' :
                  saveState === 'saved' ? 'btn-saved' :
                  saveState === 'error' ? 'btn-error' : ''
                }`}
                onClick={handleSave}
                disabled={saveState === 'saving'}
                title={saveError || 'Save draft and checkpoint (Ctrl/Cmd+S)'}
              >
                <span className="save-button-text">
                  {saveState === 'saving' && 'Saving…'}
                  {saveState === 'saved' && 'Saved'}
                  {saveState === 'error' && 'Retry save'}
                  {saveState === 'idle' && 'Save'}
                </span>
              </button>

              <button
                type="button"
                className={`btn btn-ghost history-button ${historyOpen ? 'is-active' : ''}`}
                onClick={() => setHistoryOpen((o) => !o)}
                aria-expanded={historyOpen}
                title="Version history and checkpoints"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                <span>History</span>
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                onClick={downloadTex}
                title="Download LaTeX source (.tex)"
              >
                <span>.tex</span>
              </button>

              {onOpenMcp && (
                <button
                  type="button"
                  className={`btn btn-ghost mcp-trigger-btn ${mcpStatus?.connected ? 'is-connected' : ''}`}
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

              <button
                type="button"
                className="btn btn-primary"
                onClick={downloadPdf}
                disabled={status === 'compiling'}
                title="Export compiled PDF"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>Export PDF</span>
              </button>
            </>
          )}

          {isMobile && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowPdfOnMobile(!showPdfOnMobile)}
              title={showPdfOnMobile ? 'Show editor' : 'Show PDF preview'}
            >
              {showPdfOnMobile ? 'Edit' : 'Preview'}
            </button>
          )}

          <button
            type="button"
            className="theme-toggle theme-toggle--inline"
            onClick={toggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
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
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          {isMobile && (
            <button
              type="button"
              className="btn btn-secondary mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              title="More actions"
              aria-label="Open menu"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
          )}
        </div>
      </header>

      {/* ── Mobile side drawer ── */}
      {isMobile && drawerOpen && (
        <>
          <div className="mobile-drawer-backdrop" onClick={() => setDrawerOpen(false)} />
          <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Editor actions">
            <div className="mobile-drawer-header">
              <span>Actions</span>
              <button
                type="button"
                className="mobile-drawer-close"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="mobile-drawer-section-label">Preview</div>

            <label className="mobile-drawer-item mobile-drawer-toggle">
              <span className="mobile-drawer-item-label">Auto-compile</span>
              <input
                type="checkbox"
                checked={autoCompile}
                onChange={(e) => setAutoCompile(e.target.checked)}
              />
            </label>

            <button
              type="button"
              className="mobile-drawer-item"
              onClick={() => { compile(resumeData, settings); setDrawerOpen(false); }}
              disabled={status === 'compiling'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
              <span className="mobile-drawer-item-label">Compile now</span>
            </button>

            <div className="mobile-drawer-section-label">File</div>

            <button
              type="button"
              className={`mobile-drawer-item ${saveState === 'saved' ? 'mobile-drawer-item--success' : saveState === 'error' ? 'mobile-drawer-item--error' : ''}`}
              onClick={() => { handleSave(); setDrawerOpen(false); }}
              disabled={saveState === 'saving'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                <polyline points="17 21 17 13 7 13 7 21" />
                <polyline points="7 3 7 8 15 8" />
              </svg>
              <span className="mobile-drawer-item-label">
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'error' ? 'Retry save' : 'Save'}
              </span>
            </button>

            <button
              type="button"
              className="mobile-drawer-item"
              onClick={() => { setDrawerOpen(false); setHistoryOpen(true); }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span className="mobile-drawer-item-label">Version history</span>
            </button>

            <button
              type="button"
              className="mobile-drawer-item"
              onClick={() => { downloadTex(); setDrawerOpen(false); }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span className="mobile-drawer-item-label">Download .tex</span>
            </button>

            <button
              type="button"
              className="mobile-drawer-item"
              onClick={() => { downloadPdf(); setDrawerOpen(false); }}
              disabled={status === 'compiling'}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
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
        <div className="pdf-fullscreen-overlay" role="dialog" aria-modal="true" aria-label="Fullscreen PDF Preview">
          <div className="pdf-fullscreen-header">
            <span className="pdf-fullscreen-title">{resumeName} — PDF Preview</span>
            <button
              type="button"
              className="btn btn-secondary pdf-fullscreen-close"
              onClick={() => setIsFullscreen(false)}
              title="Exit fullscreen (Esc)"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
              </svg>
              <span>Exit full screen</span>
            </button>
          </div>
          <div className="pdf-fullscreen-body">
            <PdfViewer file={pdfUrl} />
          </div>
        </div>
      )}

      {/* ── Split workspace (proof layout: content beside live sheet) ── */}
      <div className="layout">
        {!isMobile || !showPdfOnMobile ? (
          <div className="pane form-pane-shell" style={{ width: isMobile ? '100%' : `${leftWidth}%` }}>
            <div className="editor-pane-header">
              <div className="pane-label">Content</div>
              <div className="pane-header-controls">
                <label htmlFor="editor-template-select" className="pane-header-hint">Template</label>
                <select
                  id="editor-template-select"
                  className="template-select template-select--editor"
                  value={settings.template || 'jakes'}
                  onChange={(e) => setSettings((s) => applyTemplateDefaults(s, e.target.value))}
                >
                  {Object.entries(TEMPLATES).map(([key, { label }]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
              </div>
            </div>

            <FormPane
              data={resumeData}
              onChange={setResumeData}
              settings={settings}
              onSettingsChange={setSettings}
            />

            {status === 'error' && errorLog && (
              <div className="error-panel" role="alert">
                <div className="error-panel-head">
                  <span className="error-panel-title">LaTeX compile error</span>
                  <div className="error-panel-actions">
                    <button
                      type="button"
                      className="error-panel-btn"
                      onClick={handleCopyError}
                    >
                      {errorCopied ? 'Copied' : 'Copy log'}
                    </button>
                    <button
                      type="button"
                      className="error-panel-btn"
                      onClick={() => setErrorLog('')}
                      aria-label="Dismiss error log"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
                <pre className="error-panel-log">{errorLog}</pre>
              </div>
            )}
          </div>
        ) : null}

        {!isMobile && (
          <div
            className="divider"
            onMouseDown={onDividerMouseDown}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize editor and preview panes"
          />
        )}

        {!isMobile || showPdfOnMobile ? (
          <div className="pane preview-wrap" style={{ width: isMobile ? '100%' : `${100 - leftWidth}%` }}>
            <div className="editor-pane-header">
              <div className="pane-label">Preview</div>
              <div className="pane-header-controls">
                <label className="pane-auto-toggle" title="Automatically recompile after edits">
                  <input
                    type="checkbox"
                    checked={autoCompile}
                    onChange={(e) => setAutoCompile(e.target.checked)}
                  />
                  <span>Auto</span>
                </label>

                <button
                  type="button"
                  className="pane-action-btn"
                  onClick={() => compile(resumeData, settings)}
                  disabled={status === 'compiling'}
                  title="Compile preview now (Ctrl/Cmd+Enter)"
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span>{status === 'compiling' ? 'Compiling…' : 'Compile'}</span>
                </button>

                {!isMobile && (
                  <button
                    type="button"
                    className="pane-icon-btn"
                    onClick={() => setIsFullscreen(true)}
                    disabled={!pdfUrl}
                    title="Full screen preview"
                    aria-label="Full screen preview"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                    </svg>
                  </button>
                )}
              </div>
            </div>

            {pdfUrl ? (
              <PdfViewer ref={pdfViewerRef} file={pdfUrl} />
            ) : (
              <div className="preview-placeholder">
                <div className="preview-placeholder-sheet" aria-hidden="true">
                  <span className="skeleton-line skeleton-line--head" />
                  <span className="skeleton-line skeleton-line--sub" />
                  <span className="skeleton-line" />
                  <span className="skeleton-line skeleton-line--short" />
                  <span className="skeleton-line skeleton-line--gap" />
                  <span className="skeleton-line" />
                  <span className="skeleton-line" />
                </div>
                <p>{status === 'compiling' ? 'Compiling your PDF…' : 'Click Compile to render your PDF'}</p>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}
