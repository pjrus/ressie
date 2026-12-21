import { useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { uid } from '../data/defaultData.js';
import {
  emptyDateRange,
  createEmptyEntry,
  VALID_SECTION_TYPES,
  DEFAULT_SECTION_TITLES,
  VALID_MONTHS,
} from '../data/resumeOperations.js';
import { MONTH_LABELS } from '../latex/utils.js';

const SECTION_TYPES = VALID_SECTION_TYPES.map((type) => ({
  type,
  label: DEFAULT_SECTION_TITLES[type],
}));

const MONTHS = VALID_MONTHS.map((val) => ({
  val,
  label: MONTH_LABELS[val] || val,
}));

const RemoveIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

// ── Primitives ────────────────────────────────────────────────────────────────

function Field({ label, value, onChange, placeholder, multiline, half }) {
  return (
    <div className={`field${half ? ' field--half' : ''}`}>
      {label && <label className="field-label">{label}</label>}
      {multiline ? (
        <textarea
          className="field-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={2}
        />
      ) : (
        <input
          className="field-input"
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
      )}
    </div>
  );
}

function DateRangePicker({ value, onChange }) {
  const dr = value || emptyDateRange();
  const u = (k, v) => onChange({ ...dr, [k]: v });

  return (
    <div className="field">
      <label className="field-label">Dates</label>
      <div className="date-range-picker">
        <div className="date-part">
          <select
            className="date-select"
            value={dr.startMonth}
            onChange={(e) => u('startMonth', e.target.value)}
            aria-label="Start month"
          >
            <option value="">Month</option>
            {MONTHS.map((m) => (
              <option key={m.val} value={m.val}>{m.label}</option>
            ))}
          </select>
          <input
            className="field-input date-year-input"
            type="text"
            value={dr.startYear}
            onChange={(e) => u('startYear', e.target.value)}
            placeholder="Year"
            maxLength="4"
            aria-label="Start year"
          />
        </div>

        <span className="date-separator" aria-hidden="true">–</span>

        {dr.present ? (
          <span className="present-badge">Present</span>
        ) : (
          <div className="date-part">
            <select
              className="date-select"
              value={dr.endMonth}
              onChange={(e) => u('endMonth', e.target.value)}
              aria-label="End month"
            >
              <option value="">Month</option>
              {MONTHS.map((m) => (
                <option key={m.val} value={m.val}>{m.label}</option>
              ))}
            </select>
            <input
              className="field-input date-year-input"
              type="text"
              value={dr.endYear}
              onChange={(e) => u('endYear', e.target.value)}
              placeholder="Year"
              maxLength="4"
              aria-label="End year"
            />
          </div>
        )}

        <label className="present-check-label">
          <input
            type="checkbox"
            checked={dr.present || false}
            onChange={(e) => u('present', e.target.checked)}
          />
          Current
        </label>
      </div>
    </div>
  );
}

function BulletList({ bullets, onChange }) {
  const update = (i, val) => { const n = [...bullets]; n[i] = val; onChange(n); };
  const remove = (i) => onChange(bullets.filter((_, j) => j !== i));
  const add    = () => onChange([...bullets, '']);

  return (
    <div className="bullet-list">
      <span className="field-label">Highlights</span>
      {bullets.map((b, i) => (
        <div key={i} className="bullet-row">
          <span className="bullet-dot" aria-hidden="true" />
          <textarea
            className="field-input bullet-input"
            value={b}
            onChange={(e) => update(i, e.target.value)}
            placeholder="Describe an impact or outcome…"
            rows={2}
          />
          <button
            type="button"
            className="icon-btn danger"
            onClick={() => remove(i)}
            title="Remove bullet"
            aria-label="Remove bullet"
          >
            <RemoveIcon />
          </button>
        </div>
      ))}
      <button type="button" className="add-inline-btn" onClick={add}>+ Add bullet</button>
    </div>
  );
}

// ── Entry editors ─────────────────────────────────────────────────────────────

function EducationEntry({ entry, onChange, onRemove }) {
  const u = (k, v) => onChange({ ...entry, [k]: v });
  return (
    <div className="entry-card">
      <div className="entry-header">
        <span className="entry-label">{entry.institution || 'Untitled institution'}</span>
        <button type="button" className="icon-btn danger sm" onClick={onRemove} title="Remove entry" aria-label="Remove entry">
          <RemoveIcon />
        </button>
      </div>
      <div className="field-grid">
        <Field label="Institution" value={entry.institution} onChange={(v) => u('institution', v)} placeholder="University Name" half />
        <Field label="Location"    value={entry.location}    onChange={(v) => u('location', v)}    placeholder="City, State"     half />
        <Field label="Degree & details" value={entry.degree} onChange={(v) => u('degree', v)} placeholder="Bachelor of Science…" />
        <DateRangePicker value={entry.dateRange} onChange={(v) => u('dateRange', v)} />
      </div>
    </div>
  );
}

function ExperienceEntry({ entry, onChange, onRemove }) {
  const u = (k, v) => onChange({ ...entry, [k]: v });
  return (
    <div className="entry-card">
      <div className="entry-header">
        <span className="entry-label">{entry.role || 'Untitled role'}{entry.company ? ` · ${entry.company}` : ''}</span>
        <button type="button" className="icon-btn danger sm" onClick={onRemove} title="Remove entry" aria-label="Remove entry">
          <RemoveIcon />
        </button>
      </div>
      <div className="field-grid">
        <Field label="Role"     value={entry.role}     onChange={(v) => u('role', v)}     placeholder="Software Engineer"    half />
        <Field label="Company"  value={entry.company}  onChange={(v) => u('company', v)}  placeholder="Company Name"         half />
        <Field label="Location" value={entry.location} onChange={(v) => u('location', v)} placeholder="City, State / Remote" />
        <DateRangePicker value={entry.dateRange} onChange={(v) => u('dateRange', v)} />
      </div>
      <BulletList bullets={entry.bullets || []} onChange={(v) => u('bullets', v)} />
    </div>
  );
}

function ProjectEntry({ entry, onChange, onRemove }) {
  const u = (k, v) => onChange({ ...entry, [k]: v });
  return (
    <div className="entry-card">
      <div className="entry-header">
        <span className="entry-label">{entry.name || 'Untitled project'}</span>
        <button type="button" className="icon-btn danger sm" onClick={onRemove} title="Remove entry" aria-label="Remove entry">
          <RemoveIcon />
        </button>
      </div>
      <div className="field-grid">
        <Field label="Project name"    value={entry.name} onChange={(v) => u('name', v)} placeholder="My Project" />
        <DateRangePicker value={entry.dateRange} onChange={(v) => u('dateRange', v)} />
        <Field label="Technologies"    value={entry.tech} onChange={(v) => u('tech', v)} placeholder="React, Node.js, PostgreSQL" half />
        <Field label="Link (optional)" value={entry.link} onChange={(v) => u('link', v)} placeholder="github.com/you/project" half />
      </div>
      <BulletList bullets={entry.bullets || []} onChange={(v) => u('bullets', v)} />
    </div>
  );
}

function SkillsEntry({ entry, onChange, onRemove }) {
  const u = (k, v) => onChange({ ...entry, [k]: v });
  return (
    <div className="entry-card entry-card--skills">
      <div className="skills-grid">
        <Field label="Category" value={entry.label} onChange={(v) => u('label', v)} placeholder="Languages" />
        <Field label="Skills"   value={entry.value} onChange={(v) => u('value', v)} placeholder="Python, TypeScript, Go…" />
      </div>
      <button type="button" className="icon-btn danger sm entry-remove" onClick={onRemove} title="Remove skill row" aria-label="Remove skill row">
        <RemoveIcon />
      </button>
    </div>
  );
}

function CertEntry({ entry, onChange, onRemove }) {
  const u = (k, v) => onChange({ ...entry, [k]: v });
  return (
    <div className="entry-card">
      <div className="entry-header">
        <span className="entry-label">{entry.text || 'Untitled award or certification'}</span>
        <button type="button" className="icon-btn danger sm" onClick={onRemove} title="Remove entry" aria-label="Remove entry">
          <RemoveIcon />
        </button>
      </div>
      <div className="field-grid">
        <Field
          label="Title"
          value={entry.text}
          onChange={(v) => u('text', v)}
          placeholder="AWS Solutions Architect (2025)"
        />
        <Field
          label="Verification link (optional)"
          value={entry.url}
          onChange={(v) => u('url', v)}
          placeholder="coursera.org/verify/abc123"
        />
      </div>
    </div>
  );
}

// ── Section content (entry list + add button) ─────────────────────────────────

const ADD_LABELS = {
  education:      '+ Add education',
  experience:     '+ Add experience',
  projects:       '+ Add project',
  skills:         '+ Add skill category',
  certifications: '+ Add award or certification',
};

function SectionContent({ section, onUpdateEntries }) {
  const entries = section.entries || [];
  const upd = (i, v) => { const n = [...entries]; n[i] = v; onUpdateEntries(n); };
  const rem = (i) => onUpdateEntries(entries.filter((_, j) => j !== i));
  const add = () => onUpdateEntries([...entries, createEmptyEntry(section.type)]);

  const renderEntry = (e, i) => {
    const props = { entry: e, onChange: (v) => upd(i, v), onRemove: () => rem(i) };
    switch (section.type) {
      case 'education':      return <EducationEntry  key={e.id} {...props} />;
      case 'experience':     return <ExperienceEntry key={e.id} {...props} />;
      case 'projects':       return <ProjectEntry    key={e.id} {...props} />;
      case 'skills':         return <SkillsEntry     key={e.id} {...props} />;
      case 'certifications': return <CertEntry       key={e.id} {...props} />;
      default: return null;
    }
  };

  return (
    <div className="section-body">
      {entries.map((e, i) => renderEntry(e, i))}
      <button type="button" className="add-entry-btn" onClick={add}>
        {ADD_LABELS[section.type]}
      </button>
    </div>
  );
}

// ── Sortable section card ─────────────────────────────────────────────────────

function SortableSectionCard({
  section,
  index,
  total,
  onUpdate,
  onRemove,
  onMoveUp,
  onMoveDown,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: section.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    position: 'relative',
    zIndex: isDragging ? 999 : undefined,
  };

  const count = (section.entries || []).length;

  return (
    <section ref={setNodeRef} style={style} className="section-card">
      <div className="section-card-header">
        <button type="button" className="drag-handle" {...attributes} {...listeners} title="Drag to reorder" aria-label={`Drag ${section.title}`}>
          <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="5"  cy="3"  r="1.25" />
            <circle cx="11" cy="3"  r="1.25" />
            <circle cx="5"  cy="8"  r="1.25" />
            <circle cx="11" cy="8"  r="1.25" />
            <circle cx="5"  cy="13" r="1.25" />
            <circle cx="11" cy="13" r="1.25" />
          </svg>
        </button>

        <input
          className="section-title-input"
          value={section.title}
          onChange={(e) => onUpdate({ ...section, title: e.target.value })}
          placeholder="Section title"
          aria-label="Section title"
        />

        {collapsed && (
          <span className="section-count mono">
            {count} {count === 1 ? 'item' : 'items'}
          </span>
        )}

        <div className="section-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onMoveUp}
            disabled={index === 0}
            title="Move section up"
            aria-label={`Move ${section.title} up`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="19" x2="12" y2="5" />
              <polyline points="6 11 12 5 18 11" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onMoveDown}
            disabled={index === total - 1}
            title="Move section down"
            aria-label={`Move ${section.title} down`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <polyline points="6 13 12 19 18 13" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Expand section' : 'Collapse section'}
            aria-expanded={!collapsed}
          >
            <svg
              width="14" height="14" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              style={{ transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)', transition: 'transform 0.16s ease' }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-btn danger"
            onClick={onRemove}
            title="Remove section"
            aria-label={`Remove ${section.title}`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
          </button>
        </div>
      </div>

      {!collapsed && (
        <SectionContent
          section={section}
          onUpdateEntries={(entries) => onUpdate({ ...section, entries })}
        />
      )}
    </section>
  );
}

// ── Header editor (not draggable) ─────────────────────────────────────────────

function HeaderEditor({ header, onChange }) {
  const u = (k, v) => onChange({ ...header, [k]: v });
  return (
    <section className="section-card section-card--header">
      <div className="section-card-header">
        <span className="section-title-static">Contact &amp; header</span>
      </div>
      <div className="section-body">
        <div className="field-grid">
          <Field label="Full name"         value={header.name}     onChange={(v) => u('name', v)}     placeholder="Your Name" />
          <Field label="Phone"             value={header.phone}    onChange={(v) => u('phone', v)}    placeholder="0400 000 000"             half />
          <Field label="Email"             value={header.email}    onChange={(v) => u('email', v)}    placeholder="you@email.com"            half />
          <Field label="LinkedIn URL"      value={header.linkedin} onChange={(v) => u('linkedin', v)} placeholder="linkedin.com/in/yourname" half />
          <Field label="Website / GitHub"  value={header.website}  onChange={(v) => u('website', v)}  placeholder="github.com/yourname"      half />
        </div>
      </div>
    </section>
  );
}

// ── Add Section dropdown ──────────────────────────────────────────────────────

function AddSectionMenu({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState({});
  const buttonRef = useRef(null);
  const isMobile = useMediaQuery('(max-width: 639px)');

  useEffect(() => {
    if (!open || isMobile) return;

    const updateMenuPosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      const viewportPad = 12;
      const gap = 6;
      const minMenuHeight = 140;
      const preferredMenuHeight = 280;

      const spaceBelow = window.innerHeight - rect.bottom - viewportPad;
      const spaceAbove = rect.top - viewportPad;
      const openUpward = spaceBelow < 120 && spaceAbove > 200;

      const available = Math.max(minMenuHeight, openUpward ? spaceAbove - gap : spaceBelow - gap);
      const maxHeight = Math.min(preferredMenuHeight, available);
      const top = openUpward
        ? Math.max(viewportPad, rect.top - maxHeight - gap)
        : rect.bottom + gap;

      const menuWidth = Math.max(rect.width, 200);
      const maxLeftPos = window.innerWidth - menuWidth - viewportPad;
      const left = Math.min(rect.left, maxLeftPos);

      setMenuStyle({
        top: `${Math.round(top)}px`,
        left: `${Math.round(Math.max(viewportPad, left))}px`,
        minWidth: `${Math.round(menuWidth)}px`,
        maxHeight: `${Math.round(maxHeight)}px`,
      });
    };

    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [open, isMobile]);

  return (
    <div className="add-section-wrap">
      <button type="button" ref={buttonRef} className="add-section-btn" onClick={() => setOpen((o) => !o)}>
        + Add section
      </button>
      {open && (
        <>
          <div className="dropdown-backdrop" onClick={() => setOpen(false)} />
          <div
            className={isMobile ? 'add-section-sheet' : 'dropdown dropdown--floating'}
            style={isMobile ? undefined : menuStyle}
          >
            {isMobile && (
              <button type="button" className="add-section-sheet-close" onClick={() => setOpen(false)} aria-label="Close">
                <RemoveIcon />
              </button>
            )}
            {SECTION_TYPES.map(({ type, label }) => (
              <button
                key={type}
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onAdd(type, label);
                  setOpen(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Advanced Settings ─────────────────────────────────────────────────────────

function AdvancedSettings({ settings, onChange }) {
  const [open, setOpen] = useState(false);
  const u = (k, v) => onChange({ ...settings, [k]: v });

  return (
    <section className="advanced-settings-card">
      <button type="button" className="advanced-settings-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <svg
          width="13" height="13" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          style={{ transform: open ? 'rotate(0deg)' : 'rotate(-90deg)', transition: 'transform 0.16s ease', flexShrink: 0 }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span>Page layout &amp; margins</span>
      </button>
      {open && (
        <div className="advanced-settings-body">
          <p className="advanced-hint">Leave blank to use each template&apos;s recommended defaults.</p>
          <div className="field-grid">
            <Field
              label="Font size (pt)"
              value={settings.fontSize || ''}
              onChange={(v) => u('fontSize', v)}
              placeholder="11"
              half
            />
            <div className="field field--half" />
            <Field
              label="Top margin (in)"
              value={settings.marginTop || ''}
              onChange={(v) => u('marginTop', v)}
              placeholder="0.5"
              half
            />
            <Field
              label="Bottom margin (in)"
              value={settings.marginBottom || ''}
              onChange={(v) => u('marginBottom', v)}
              placeholder="0.5"
              half
            />
            <Field
              label="Left margin (in)"
              value={settings.marginLeft || ''}
              onChange={(v) => u('marginLeft', v)}
              placeholder="0.5"
              half
            />
            <Field
              label="Right margin (in)"
              value={settings.marginRight || ''}
              onChange={(v) => u('marginRight', v)}
              placeholder="0.5"
              half
            />
          </div>
        </div>
      )}
    </section>
  );
}

// ── FormPane root ─────────────────────────────────────────────────────────────

export default function FormPane({ data, onChange, settings, onSettingsChange }) {
  const [removedSection, setRemovedSection] = useState(null); // { section, index }
  const undoTimerRef = useRef(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const setHeader   = (h) => onChange({ ...data, header: h });
  const setSections = (s) => onChange({ ...data, sections: s });

  const updateSection = (id, updated) =>
    setSections(data.sections.map((s) => (s.id === id ? updated : s)));

  const removeSection = (id) => {
    const idx = data.sections.findIndex((s) => s.id === id);
    if (idx === -1) return;
    const removed = data.sections[idx];
    setSections(data.sections.filter((s) => s.id !== id));
    setRemovedSection({ section: removed, index: idx });
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setRemovedSection(null), 6000);
  };

  const undoRemoveSection = () => {
    if (!removedSection) return;
    const next = [...data.sections];
    const insertAt = Math.min(Math.max(removedSection.index, 0), next.length);
    next.splice(insertAt, 0, removedSection.section);
    setSections(next);
    setRemovedSection(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  };

  const moveSection = (from, to) => {
    if (to < 0 || to >= data.sections.length || from === to) return;
    setSections(arrayMove(data.sections, from, to));
  };

  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = data.sections.findIndex((s) => s.id === active.id);
    const to   = data.sections.findIndex((s) => s.id === over.id);
    setSections(arrayMove(data.sections, from, to));
  };

  const addSection = (type, label) => {
    setSections([
      ...data.sections,
      { id: `sec-${uid()}`, type, title: label, entries: [createEmptyEntry(type)] },
    ]);
  };

  return (
    <div className="form-pane">
      {removedSection && (
        <div className="undo-banner" role="status">
          <span>Removed &ldquo;{removedSection.section.title}&rdquo;.</span>
          <button type="button" className="undo-banner-btn" onClick={undoRemoveSection}>
            Undo
          </button>
        </div>
      )}

      <HeaderEditor header={data.header} onChange={setHeader} />

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={data.sections.map((s) => s.id)}
          strategy={verticalListSortingStrategy}
        >
          {data.sections.map((section, idx) => (
            <SortableSectionCard
              key={section.id}
              section={section}
              index={idx}
              total={data.sections.length}
              onUpdate={(u) => updateSection(section.id, u)}
              onRemove={() => removeSection(section.id)}
              onMoveUp={() => moveSection(idx, idx - 1)}
              onMoveDown={() => moveSection(idx, idx + 1)}
            />
          ))}
        </SortableContext>
      </DndContext>

      <AddSectionMenu onAdd={addSection} />
      <AdvancedSettings settings={settings || {}} onChange={onSettingsChange} />
    </div>
  );
}
