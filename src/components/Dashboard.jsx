import { useState, useEffect, useRef } from 'react';
import CreateResumeModal from './CreateResumeModal.jsx';
import ImportResumeModal from './ImportResumeModal.jsx';
import HelpModal from './HelpModal.jsx';
import QuickActionsMenu from './QuickActionsMenu.jsx';
import {
  updateResumeMeta,
  deleteResume,
  archiveResume,
  duplicateResume,
  exportResumeJSON,
  loadResume,
  loadResumesList,
  exportFullBackup,
} from '../utils/storageManager.js';
import { TEMPLATES, TEMPLATE_LABELS, buildResumeLaTeX } from '../latex/templates.js';
import { compileLatexInBrowser } from '../latex/wasmCompiler.js';

export default function Dashboard({
  resumesList,
  onSelectResume,
  onUpdate,
  theme,
  toggleTheme,
  onOpenMcp,
  mcpStatus,
}) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('lastEdited');
  const [filterBy, setFilterBy] = useState('all');
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [renameId, setRenameId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [tagFilter, setTagFilter] = useState([]);
  const [editTagsId, setEditTagsId] = useState(null);
  const [tagInput, setTagInput] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: 'ok'|'error', text: string }
  const noticeTimerRef = useRef(null);

  const showNotice = (text, kind = 'ok') => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setNotice({ kind, text });
    noticeTimerRef.current = setTimeout(() => setNotice(null), 3500);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (renameId) setRenameId(null);
        else if (deleteConfirmId) setDeleteConfirmId(null);
        else if (menuOpenId) setMenuOpenId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [renameId, deleteConfirmId, menuOpenId]);

  const activeCount = resumesList.filter((r) => !r.archived).length;
  const pinnedCount = resumesList.filter((r) => r.pinned && !r.archived).length;
  const archivedCount = resumesList.filter((r) => r.archived).length;

  // Filter resumes
  let filtered = resumesList.filter((r) => {
    if (filterBy === 'pinned') return r.pinned && !r.archived;
    if (filterBy === 'archived') return r.archived;
    return !r.archived;
  });

  // Tag filter
  if (tagFilter.length > 0) {
    filtered = filtered.filter((r) =>
      tagFilter.some((t) => (r.tags || []).includes(t))
    );
  }

  // Search
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter((r) =>
      r.name.toLowerCase().includes(q) ||
      (r.tags || []).some((tag) => tag.toLowerCase().includes(q)) ||
      (TEMPLATE_LABELS[r.template] || r.template || '').toLowerCase().includes(q)
    );
  }

  // Sort (pinned float to top on All view)
  filtered.sort((a, b) => {
    if (filterBy === 'all' && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    if (sortBy === 'lastEdited') return b.lastEditedAt - a.lastEditedAt;
    if (sortBy === 'created') return b.createdAt - a.createdAt;
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    return 0;
  });

  const refreshList = () => {
    const newList = loadResumesList();
    onUpdate(newList);
  };

  // Collect all unique tags across non-archived resumes
  const allTags = [
    ...new Set(resumesList.filter((r) => !r.archived).flatMap((r) => r.tags || [])),
  ].sort();

  const toggleTagFilter = (tag) => {
    setTagFilter((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const addTagToResume = (resumeId) => {
    const val = tagInput.trim();
    if (!val) return;
    const resume = resumesList.find((r) => r.id === resumeId);
    if (!resume) return;
    const existing = resume.tags || [];
    if (existing.includes(val)) {
      setTagInput('');
      return;
    }
    updateResumeMeta(resumeId, { tags: [...existing, val] });
    setTagInput('');
    refreshList();
  };

  const removeTagFromResume = (resumeId, tag) => {
    const resume = resumesList.find((r) => r.id === resumeId);
    if (!resume) return;
    updateResumeMeta(resumeId, { tags: (resume.tags || []).filter((t) => t !== tag) });
    refreshList();
  };

  const sanitizeFilename = (name) =>
    (name || 'resume').replace(/[\\/:*?"<>|]/g, '').trim() || 'resume';

  const exportResumePdf = async (resumeId, resumeName) => {
    const resume = loadResume(resumeId);
    if (!resume) {
      showNotice('Resume data could not be loaded.', 'error');
      return;
    }

    const { data, settings } = resume;
    showNotice(`Compiling "${resumeName}"…`);

    try {
      const source = buildResumeLaTeX(data, settings || {});
      const { blob } = await compileLatexInBrowser(source);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFilename(resumeName)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      showNotice(`Exported "${resumeName}.pdf"`);
    } catch (err) {
      console.error('Export PDF failed:', err);
      showNotice(`PDF export failed: ${err.detail || err.message || 'Unknown error'}`, 'error');
    }
  };

  const handleQuickAction = async (resumeId, action) => {
    const resume = resumesList.find((r) => r.id === resumeId);
    if (!resume) return;

    switch (action) {
      case 'open':
        onSelectResume(resumeId);
        break;

      case 'rename':
        setRenameId(resumeId);
        setRenameValue(resume.name);
        break;

      case 'duplicate': {
        const dupName = `${resume.name} (Copy)`;
        duplicateResume(resumeId, dupName);
        refreshList();
        showNotice(`Duplicated as "${dupName}"`);
        break;
      }

      case 'export': {
        const json = exportResumeJSON(resumeId);
        if (json) {
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${sanitizeFilename(resume.name)}.json`;
          a.click();
          URL.revokeObjectURL(url);
          showNotice(`Exported "${resume.name}.json"`);
        }
        break;
      }

      case 'export-pdf':
        await exportResumePdf(resumeId, resume.name);
        break;

      case 'pin':
      case 'unpin':
        updateResumeMeta(resumeId, { pinned: !resume.pinned });
        refreshList();
        break;

      case 'archive':
      case 'unarchive':
        if (resume.archived) {
          updateResumeMeta(resumeId, { archived: false });
          showNotice(`Restored "${resume.name}"`);
        } else {
          archiveResume(resumeId);
          showNotice(`Archived "${resume.name}"`);
        }
        refreshList();
        break;

      case 'delete':
        setDeleteConfirmId(resumeId);
        break;

      default:
        break;
    }
  };

  const handleRenameConfirm = () => {
    if (renameValue.trim()) {
      updateResumeMeta(renameId, { name: renameValue.trim() });
      refreshList();
    }
    setRenameId(null);
  };

  const handleDeleteConfirm = () => {
    const target = resumesList.find((r) => r.id === deleteConfirmId);
    deleteResume(deleteConfirmId);
    refreshList();
    setDeleteConfirmId(null);
    if (target) showNotice(`Deleted "${target.name}"`);
  };

  const handleImportResume = (newResumeId, resumeName) => {
    refreshList();
    setShowImportModal(false);
    showNotice(`Imported ${resumeName || 'resume'}`);
  };

  const handleDownloadBackup = () => {
    const backup = exportFullBackup();
    if (!backup) {
      showNotice('Failed to export backup. Please try again.', 'error');
      return;
    }

    const date = new Date().toISOString().split('T')[0];
    const blob = new Blob([backup], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ressie-backup-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice(`Downloaded backup (${date})`);
  };

  const deleteTarget = resumesList.find((r) => r.id === deleteConfirmId);
  const hasActiveFilters = Boolean(searchQuery.trim() || tagFilter.length > 0);

  return (
    <div className="dashboard">
      {/* Toolbar */}
      <header className="toolbar">
        <div className="toolbar-group toolbar-group--left">
          <div className="toolbar-brand">
            <span className="toolbar-title">Ressie</span>
            <span className="toolbar-subtitle">Local-first LaTeX résumés</span>
          </div>
        </div>

        <div className="toolbar-group toolbar-group--right">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setShowHelpModal(true)}
            title="Convert an existing CV to JSON"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <span>Help</span>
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
        </div>
      </header>

      <main className="dashboard-container">
        <div className="dashboard-inner">
          {notice && (
            <div
              className={notice.kind === 'error' ? 'import-error' : 'import-success'}
              role="status"
              style={{ marginBottom: '16px' }}
            >
              {notice.text}
            </div>
          )}

          {resumesList.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-sheet" aria-hidden="true">
                <span className="empty-state-line empty-state-line--title" />
                <span className="empty-state-line" />
                <span className="empty-state-line empty-state-line--short" />
                <span className="empty-state-line" />
                <span className="empty-state-line empty-state-line--short" />
              </div>
              <h2>No résumés yet</h2>
              <p>
                Everything stays in your browser and compiles directly to PDF on your device.
              </p>
              <div className="empty-state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  New resume
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowImportModal(true)}
                >
                  Import JSON
                </button>
              </div>
              <button
                type="button"
                className="empty-state-link"
                onClick={() => setShowHelpModal(true)}
              >
                Need help converting an existing CV?
              </button>
            </div>
          ) : (
            <>
              {/* Heading + primary actions */}
              <div className="dashboard-heading">
                <div className="dashboard-heading-text">
                  <h1 className="dashboard-title">Drafts</h1>
                  <span className="dashboard-meta">
                    <span className="mono">{activeCount}</span> active
                    {archivedCount > 0 ? (
                      <>
                        {' · '}
                        <span className="mono">{archivedCount}</span> archived
                      </>
                    ) : null}
                    {' · Saved locally in this browser'}
                  </span>
                </div>

                <div className="dashboard-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowImportModal(true)}
                    title="Import a resume or backup JSON file"
                  >
                    Import JSON
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDownloadBackup}
                    title="Download all resumes as a JSON backup"
                  >
                    Backup
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setShowCreateModal(true)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    New resume
                  </button>
                </div>
              </div>

              {/* Filter tabs + search / sort */}
              <div className="dashboard-toolbar-row">
                <div className="filter-buttons" role="tablist" aria-label="Filter drafts">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filterBy === 'all'}
                    className={`filter-btn ${filterBy === 'all' ? 'active' : ''}`}
                    onClick={() => setFilterBy('all')}
                  >
                    All <span className="filter-btn-count">{activeCount}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filterBy === 'pinned'}
                    className={`filter-btn ${filterBy === 'pinned' ? 'active' : ''}`}
                    onClick={() => setFilterBy('pinned')}
                  >
                    Pinned <span className="filter-btn-count">{pinnedCount}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filterBy === 'archived'}
                    className={`filter-btn ${filterBy === 'archived' ? 'active' : ''}`}
                    onClick={() => setFilterBy('archived')}
                  >
                    Archived <span className="filter-btn-count">{archivedCount}</span>
                  </button>
                </div>

                <div className="dashboard-controls">
                  <div className="search-wrap">
                    <span className="search-icon" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      className="search-input"
                      placeholder="Search drafts…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      aria-label="Search drafts"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="search-clear"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    )}
                  </div>

                  <select
                    className="sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    aria-label="Sort drafts"
                  >
                    <option value="lastEdited">Last edited</option>
                    <option value="created">Date created</option>
                    <option value="name">Name (A–Z)</option>
                  </select>
                </div>
              </div>

              {/* Tag filter bar */}
              {allTags.length > 0 && (
                <div className="tag-filter-bar">
                  <span className="tag-filter-label">Tags</span>
                  {allTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className={`tag-filter-pill ${tagFilter.includes(tag) ? 'active' : ''}`}
                      onClick={() => toggleTagFilter(tag)}
                    >
                      {tag}
                    </button>
                  ))}
                  {tagFilter.length > 0 && (
                    <button
                      type="button"
                      className="tag-filter-clear"
                      onClick={() => setTagFilter([])}
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}

              {/* Resume grid */}
              {filtered.length === 0 ? (
                <div className="no-results">
                  <p>
                    {hasActiveFilters
                      ? 'No drafts match your current search or tags.'
                      : filterBy === 'pinned'
                        ? 'No pinned drafts yet. Use a card menu to pin one to the top.'
                        : filterBy === 'archived'
                          ? 'No archived drafts.'
                          : 'No drafts here yet.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setSearchQuery('');
                        setTagFilter([]);
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="resume-grid">
                  {filtered.map((resume) => {
                    const tplLabel =
                      TEMPLATE_LABELS[resume.template] ||
                      TEMPLATES[resume.template]?.label ||
                      resume.template;

                    return (
                      <article
                        key={resume.id}
                        className={`resume-card ${menuOpenId === resume.id ? 'is-menu-open' : ''}`}
                        onClick={() => onSelectResume(resume.id)}
                      >
                        <div className="card-preview">
                          {resume.thumbnail ? (
                            <img
                              src={resume.thumbnail}
                              alt={`Preview of ${resume.name}`}
                            />
                          ) : (
                            <div className="card-preview-empty" aria-hidden="true">
                              <span className="skeleton-line skeleton-line--head" />
                              <span className="skeleton-line skeleton-line--sub" />
                              <span className="skeleton-line" />
                              <span className="skeleton-line skeleton-line--short" />
                              <span className="skeleton-line skeleton-line--gap" />
                              <span className="skeleton-line" />
                              <span className="skeleton-line" />
                              <span className="skeleton-line skeleton-line--short" />
                            </div>
                          )}
                        </div>

                        <div className="card-body">
                          <div className="card-header">
                            <button
                              type="button"
                              className="card-title"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectResume(resume.id);
                              }}
                            >
                              <h3>{resume.name}</h3>
                            </button>

                            <div
                              className="card-actions"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {resume.pinned && (
                                <span className="pin-badge" title="Pinned" aria-label="Pinned">
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M16 3l5 5-2 2-3-1-4 4 1 5-2 2-4-4-4 4-1-1 4-4-4-4 2-2 5 1 4-4-1-3 2-2z" />
                                  </svg>
                                </span>
                              )}
                              <button
                                type="button"
                                className="card-menu-btn"
                                aria-label={`Actions for ${resume.name}`}
                                aria-expanded={menuOpenId === resume.id}
                                onClick={() =>
                                  setMenuOpenId(menuOpenId === resume.id ? null : resume.id)
                                }
                              >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                                  <circle cx="12" cy="5" r="1.8" />
                                  <circle cx="12" cy="12" r="1.8" />
                                  <circle cx="12" cy="19" r="1.8" />
                                </svg>
                              </button>
                              <QuickActionsMenu
                                resume={resume}
                                isOpen={menuOpenId === resume.id}
                                onClose={() => setMenuOpenId(null)}
                                onAction={(action) => handleQuickAction(resume.id, action)}
                              />
                            </div>
                          </div>

                          <div className="card-meta">
                            <span className="card-template">{tplLabel}</span>
                            <span className="date">
                              {new Date(resume.lastEditedAt).toLocaleDateString()}
                            </span>
                          </div>

                          <div
                            className="card-tags-row"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(resume.tags || []).map((tag, i) => (
                              <span key={i} className="tag">{tag}</span>
                            ))}
                            <button
                              type="button"
                              className="tag-edit-btn"
                              title="Edit tags"
                              onClick={() => {
                                setEditTagsId(editTagsId === resume.id ? null : resume.id);
                                setTagInput('');
                              }}
                            >
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                                <line x1="7" y1="7" x2="7.01" y2="7" />
                              </svg>
                              {(resume.tags || []).length === 0 ? 'Add tag' : ''}
                            </button>
                          </div>

                          {editTagsId === resume.id && (
                            <div
                              className="card-tag-editor"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="tag-editor-pills">
                                {(resume.tags || []).length === 0 && (
                                  <span className="tag-editor-empty">No tags yet</span>
                                )}
                                {(resume.tags || []).map((tag, i) => (
                                  <span key={i} className="tag tag--removable">
                                    {tag}
                                    <button
                                      type="button"
                                      className="tag-remove"
                                      onClick={() => removeTagFromResume(resume.id, tag)}
                                      aria-label={`Remove tag ${tag}`}
                                    >
                                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                        <line x1="18" y1="6" x2="6" y2="18" />
                                        <line x1="6" y1="6" x2="18" y2="18" />
                                      </svg>
                                    </button>
                                  </span>
                                ))}
                              </div>
                              <div className="tag-input-row">
                                <input
                                  className="tag-input"
                                  type="text"
                                  placeholder="Add tag…"
                                  value={tagInput}
                                  onChange={(e) => setTagInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') addTagToResume(resume.id);
                                    if (e.key === 'Escape') setEditTagsId(null);
                                  }}
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  className="btn btn-primary tag-add-btn"
                                  onClick={() => addTagToResume(resume.id)}
                                >
                                  Add
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Rename Modal */}
      {renameId && (
        <div className="modal-overlay" onClick={() => setRenameId(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="rename-modal-title">Rename resume</h2>
              <button
                type="button"
                className="modal-close"
                onClick={() => setRenameId(null)}
                aria-label="Close"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="modal-content">
              <div className="form-group">
                <label htmlFor="rename-input">Name</label>
                <input
                  id="rename-input"
                  type="text"
                  className="form-input"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRenameConfirm();
                    if (e.key === 'Escape') setRenameId(null);
                  }}
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setRenameId(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={handleRenameConfirm}>
                Save name
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="modal-overlay" onClick={() => setDeleteConfirmId(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="delete-modal-title">Delete resume</h2>
              <button
                type="button"
                className="modal-close"
                onClick={() => setDeleteConfirmId(null)}
                aria-label="Close"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="modal-content">
              <p className="modal-lead">
                Permanently delete <strong>{deleteTarget?.name || 'this resume'}</strong> and all of its version history? This cannot be undone.
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeleteConfirmId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDeleteConfirm}
              >
                Delete permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <CreateResumeModal
          onClose={() => setShowCreateModal(false)}
          onCreate={(name, template) => {
            setShowCreateModal(false);
            onSelectResume(null, { name, template });
          }}
          existingCount={resumesList.length}
        />
      )}

      {showImportModal && (
        <ImportResumeModal
          onClose={() => setShowImportModal(false)}
          onImportSuccess={handleImportResume}
        />
      )}
      {showHelpModal && (
        <HelpModal onClose={() => setShowHelpModal(false)} />
      )}
    </div>
  );
}
