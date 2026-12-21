import { useState } from 'react';
import { TEMPLATES } from '../latex/templates.js';

const TEMPLATE_DESCRIPTIONS = {
  jakes: 'Clean single-column layout widely used for engineering roles.',
  awesomecv: 'Modern single-column layout with bold headings and subtle accents.',
  deedy: 'Compact two-column single-page layout for dense experience.',
  harvard: 'Traditional academic layout with clear chronological rules.',
};

const TEMPLATE_OPTIONS = Object.values(TEMPLATES).map(({ id, label }) => ({
  value: id,
  label,
  description: TEMPLATE_DESCRIPTIONS[id] || '',
}));

export default function CreateResumeModal({ onClose, onCreate, existingCount }) {
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('jakes');
  const suggestedName = `Resume ${existingCount + 1}`;

  const handleCreate = () => {
    const finalName = name.trim() || suggestedName;
    onCreate(finalName, template);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      handleCreate();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-resume-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="create-resume-title">New resume</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="modal-content">
          <div className="form-group">
            <label htmlFor="resume-name">Name</label>
            <input
              id="resume-name"
              type="text"
              className="form-input"
              placeholder={suggestedName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
            />
            <small>Leave blank to name it &ldquo;{suggestedName}&rdquo;.</small>
          </div>

          <div className="form-group">
            <label>Template</label>
            <div className="template-options">
              {TEMPLATE_OPTIONS.map((t) => (
                <label key={t.value} className="template-option">
                  <input
                    type="radio"
                    name="template"
                    value={t.value}
                    checked={template === t.value}
                    onChange={(e) => setTemplate(e.target.value)}
                  />
                  <div className="template-option-copy">
                    <span className="template-option-title">{t.label}</span>
                    {t.description && (
                      <span className="template-option-desc">{t.description}</span>
                    )}
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={handleCreate}>Create resume</button>
        </div>
      </div>
    </div>
  );
}
