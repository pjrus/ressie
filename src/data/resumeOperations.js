import { uid, defaultResumeData, defaultSettings } from './defaultData.js';
import { VALID_TEMPLATE_IDS, getTemplateDefaults } from '../latex/templates.js';
import { sanitizeLatexNumber } from '../latex/utils.js';

export const VALID_SECTION_TYPES = [
  'education',
  'experience',
  'projects',
  'skills',
  'certifications',
];

export const VALID_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const DEFAULT_SECTION_TITLES = {
  education: 'Education',
  experience: 'Experience',
  projects: 'Projects',
  skills: 'Technical Skills',
  certifications: 'Awards / Certifications',
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function asString(value) {
  return value == null ? '' : String(value);
}

export function emptyDateRange() {
  return {
    startMonth: '',
    startYear: '',
    endMonth: '',
    endYear: '',
    present: false,
  };
}

export function normalizeDateRange(dateRange) {
  const dr = dateRange && typeof dateRange === 'object' ? dateRange : {};
  const startMonth = VALID_MONTHS.includes(dr.startMonth) ? dr.startMonth : '';
  const endMonth = VALID_MONTHS.includes(dr.endMonth) ? dr.endMonth : '';
  return {
    startMonth,
    startYear: asString(dr.startYear),
    endMonth,
    endYear: asString(dr.endYear),
    present: Boolean(dr.present),
  };
}

export function createEmptyEntry(type) {
  switch (type) {
    case 'education':
      return { id: uid(), institution: '', location: '', degree: '', dateRange: emptyDateRange() };
    case 'experience':
      return { id: uid(), role: '', company: '', location: '', dateRange: emptyDateRange(), bullets: [''] };
    case 'projects':
      return { id: uid(), name: '', tech: '', link: '', dateRange: emptyDateRange(), bullets: [''] };
    case 'skills':
      return { id: uid(), label: '', value: '' };
    case 'certifications':
      return { id: uid(), text: '', url: '' };
    default:
      throw new Error(`Unsupported section type: "${type}". Must be one of: ${VALID_SECTION_TYPES.join(', ')}`);
  }
}

export function normalizeEntry(type, entry = {}) {
  const src = entry && typeof entry === 'object' ? entry : {};
  const id = asString(src.id).trim() || uid();

  switch (type) {
    case 'education':
      return {
        id,
        institution: asString(src.institution),
        location: asString(src.location),
        degree: asString(src.degree),
        dateRange: normalizeDateRange(src.dateRange),
      };
    case 'experience': {
      const bullets = Array.isArray(src.bullets)
        ? src.bullets.map((b) => asString(b))
        : [''];
      return {
        id,
        role: asString(src.role),
        company: asString(src.company),
        location: asString(src.location),
        dateRange: normalizeDateRange(src.dateRange),
        bullets,
      };
    }
    case 'projects': {
      const bullets = Array.isArray(src.bullets)
        ? src.bullets.map((b) => asString(b))
        : [''];
      return {
        id,
        name: asString(src.name),
        tech: asString(src.tech),
        link: asString(src.link),
        dateRange: normalizeDateRange(src.dateRange),
        bullets,
      };
    }
    case 'skills':
      return {
        id,
        label: asString(src.label),
        value: asString(src.value),
      };
    case 'certifications':
      return {
        id,
        text: asString(src.text),
        url: asString(src.url),
      };
    default:
      throw new Error(`Unsupported section type: "${type}". Must be one of: ${VALID_SECTION_TYPES.join(', ')}`);
  }
}

export function normalizeHeader(header = {}) {
  const src = header && typeof header === 'object' ? header : {};
  const base = defaultResumeData.header;
  return {
    name: asString(src.name ?? base.name),
    phone: asString(src.phone ?? base.phone),
    email: asString(src.email ?? base.email),
    linkedin: asString(src.linkedin ?? base.linkedin),
    website: asString(src.website ?? base.website),
  };
}

export function normalizeSection(section = {}) {
  if (!section || typeof section !== 'object') {
    throw new Error('Section must be an object');
  }
  const type = section.type;
  if (!VALID_SECTION_TYPES.includes(type)) {
    throw new Error(`Unsupported section type: "${type}". Must be one of: ${VALID_SECTION_TYPES.join(', ')}`);
  }
  const id = asString(section.id).trim() || `sec-${uid()}`;
  const title = asString(section.title).trim() || DEFAULT_SECTION_TITLES[type];
  const rawEntries = Array.isArray(section.entries) ? section.entries : [];
  return {
    id,
    type,
    title,
    entries: rawEntries.map((entry) => normalizeEntry(type, entry)),
  };
}

export function normalizeResumeData(data = {}) {
  const src = data && typeof data === 'object' ? data : {};
  const rawSections = Array.isArray(src.sections) ? src.sections : [];
  return {
    header: normalizeHeader(src.header),
    sections: rawSections.map((sec) => normalizeSection(sec)),
  };
}

export function normalizeSettings(settings = {}, fallbackTemplate = 'jakes') {
  const src = settings && typeof settings === 'object' ? settings : {};
  const templateCandidate = src.template || fallbackTemplate || defaultSettings.template;
  if (!VALID_TEMPLATE_IDS.includes(templateCandidate)) {
    throw new Error(`Invalid template "${templateCandidate}". Must be one of: ${VALID_TEMPLATE_IDS.join(', ')}`);
  }
  return {
    ...clone(defaultSettings),
    fontSize: sanitizeLatexNumber(src.fontSize, ''),
    marginTop: sanitizeLatexNumber(src.marginTop, ''),
    marginBottom: sanitizeLatexNumber(src.marginBottom, ''),
    marginLeft: sanitizeLatexNumber(src.marginLeft, ''),
    marginRight: sanitizeLatexNumber(src.marginRight, ''),
    deedySectionSpacing: sanitizeLatexNumber(src.deedySectionSpacing, ''),
    template: templateCandidate,
  };
}

export function patchHeader(data, patch = {}) {
  const normalized = normalizeResumeData(data);
  const nextHeader = { ...normalized.header };
  for (const key of ['name', 'phone', 'email', 'linkedin', 'website']) {
    if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
      nextHeader[key] = asString(patch[key]);
    }
  }
  return {
    ...normalized,
    header: nextHeader,
  };
}

export function addSectionToData(data, { type, title, entries, index } = {}) {
  if (!VALID_SECTION_TYPES.includes(type)) {
    throw new Error(`Unsupported section type: "${type}". Must be one of: ${VALID_SECTION_TYPES.join(', ')}`);
  }
  const normalized = normalizeResumeData(data);
  const newSection = normalizeSection({
    id: `sec-${uid()}`,
    type,
    title: title || DEFAULT_SECTION_TITLES[type],
    entries: Array.isArray(entries) && entries.length > 0 ? entries : [createEmptyEntry(type)],
  });

  const sections = [...normalized.sections];
  if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= sections.length) {
    sections.splice(index, 0, newSection);
  } else {
    sections.push(newSection);
  }

  return {
    data: { ...normalized, sections },
    section: newSection,
  };
}

export function updateSectionInData(data, sectionId, { title, entries } = {}) {
  const normalized = normalizeResumeData(data);
  const idx = normalized.sections.findIndex((s) => s.id === sectionId);
  if (idx === -1) {
    throw new Error(`Section not found: "${sectionId}"`);
  }

  const current = normalized.sections[idx];
  const updated = normalizeSection({
    ...current,
    title: title !== undefined ? title : current.title,
    entries: entries !== undefined ? entries : current.entries,
  });

  const sections = [...normalized.sections];
  sections[idx] = updated;
  return {
    data: { ...normalized, sections },
    section: updated,
  };
}

export function removeSectionFromData(data, sectionId) {
  const normalized = normalizeResumeData(data);
  const idx = normalized.sections.findIndex((s) => s.id === sectionId);
  if (idx === -1) {
    throw new Error(`Section not found: "${sectionId}"`);
  }
  const removed = normalized.sections[idx];
  const sections = normalized.sections.filter((s) => s.id !== sectionId);
  return {
    data: { ...normalized, sections },
    removed,
  };
}

export function reorderSectionsInData(data, sectionIds) {
  const normalized = normalizeResumeData(data);
  if (!Array.isArray(sectionIds)) {
    throw new Error('sectionIds must be an array of section IDs');
  }
  const existingIds = normalized.sections.map((s) => s.id);
  if (sectionIds.length !== existingIds.length) {
    throw new Error(`Expected ${existingIds.length} section IDs, received ${sectionIds.length}`);
  }
  const byId = new Map(normalized.sections.map((s) => [s.id, s]));
  const seen = new Set();
  const reordered = [];
  for (const id of sectionIds) {
    if (seen.has(id)) {
      throw new Error(`Duplicate section ID in reorder list: "${id}"`);
    }
    const sec = byId.get(id);
    if (!sec) {
      throw new Error(`Unknown section ID in reorder list: "${id}"`);
    }
    seen.add(id);
    reordered.push(sec);
  }
  return {
    ...normalized,
    sections: reordered,
  };
}

export function addEntryToSection(data, sectionId, entry = {}, index) {
  const normalized = normalizeResumeData(data);
  const secIdx = normalized.sections.findIndex((s) => s.id === sectionId);
  if (secIdx === -1) {
    throw new Error(`Section not found: "${sectionId}"`);
  }
  const section = normalized.sections[secIdx];
  const nextEntry = normalizeEntry(section.type, entry);
  const entries = [...section.entries];
  if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= entries.length) {
    entries.splice(index, 0, nextEntry);
  } else {
    entries.push(nextEntry);
  }
  const updatedSection = { ...section, entries };
  const sections = [...normalized.sections];
  sections[secIdx] = updatedSection;
  return {
    data: { ...normalized, sections },
    entry: nextEntry,
    section: updatedSection,
  };
}

export function updateEntryInSection(data, sectionId, entryId, patch = {}) {
  const normalized = normalizeResumeData(data);
  const secIdx = normalized.sections.findIndex((s) => s.id === sectionId);
  if (secIdx === -1) {
    throw new Error(`Section not found: "${sectionId}"`);
  }
  const section = normalized.sections[secIdx];
  const entryIdx = section.entries.findIndex((e) => e.id === entryId);
  if (entryIdx === -1) {
    throw new Error(`Entry "${entryId}" not found in section "${sectionId}"`);
  }
  const existing = section.entries[entryIdx];
  const merged = {
    ...existing,
    ...(patch && typeof patch === 'object' ? patch : {}),
    id: existing.id,
  };
  if (patch?.dateRange && typeof patch.dateRange === 'object' && existing.dateRange) {
    merged.dateRange = { ...existing.dateRange, ...patch.dateRange };
  }
  const nextEntry = normalizeEntry(section.type, merged);
  const entries = [...section.entries];
  entries[entryIdx] = nextEntry;
  const updatedSection = { ...section, entries };
  const sections = [...normalized.sections];
  sections[secIdx] = updatedSection;
  return {
    data: { ...normalized, sections },
    entry: nextEntry,
    section: updatedSection,
  };
}

export function removeEntryFromSection(data, sectionId, entryId) {
  const normalized = normalizeResumeData(data);
  const secIdx = normalized.sections.findIndex((s) => s.id === sectionId);
  if (secIdx === -1) {
    throw new Error(`Section not found: "${sectionId}"`);
  }
  const section = normalized.sections[secIdx];
  const entryIdx = section.entries.findIndex((e) => e.id === entryId);
  if (entryIdx === -1) {
    throw new Error(`Entry "${entryId}" not found in section "${sectionId}"`);
  }
  const removed = section.entries[entryIdx];
  const entries = section.entries.filter((e) => e.id !== entryId);
  const updatedSection = { ...section, entries };
  const sections = [...normalized.sections];
  sections[secIdx] = updatedSection;
  return {
    data: { ...normalized, sections },
    removed,
    section: updatedSection,
  };
}

export function applySettingsPatch(currentSettings = {}, patch = {}, { applyDefaults = false } = {}) {
  const baseTemplate = patch?.template || currentSettings?.template || 'jakes';
  if (!VALID_TEMPLATE_IDS.includes(baseTemplate)) {
    throw new Error(`Invalid template "${baseTemplate}". Must be one of: ${VALID_TEMPLATE_IDS.join(', ')}`);
  }
  const starting = applyDefaults && patch?.template && patch.template !== currentSettings?.template
    ? { ...currentSettings, ...getTemplateDefaults(patch.template) }
    : { ...currentSettings };
  return normalizeSettings({ ...starting, ...patch }, baseTemplate);
}

function countWordsInValue(value) {
  if (!value) return 0;
  if (typeof value === 'string') {
    return value.trim().split(/\s+/).filter(Boolean).length;
  }
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + countWordsInValue(item), 0);
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([k]) => k !== 'id' && k !== 'present')
      .reduce((sum, [, v]) => sum + countWordsInValue(v), 0);
  }
  return 0;
}

export function summarizeResume({ metadata, data, settings, versions = [] }) {
  const sections = Array.isArray(data?.sections) ? data.sections : [];
  let entryCount = 0;
  let bulletCount = 0;
  const sectionSummaries = sections.map((sec) => {
    const entries = Array.isArray(sec.entries) ? sec.entries : [];
    entryCount += entries.length;
    for (const entry of entries) {
      if (Array.isArray(entry.bullets)) {
        bulletCount += entry.bullets.filter((b) => typeof b === 'string' && b.trim().length > 0).length;
      }
    }
    return {
      id: sec.id,
      type: sec.type,
      title: sec.title,
      entryCount: entries.length,
    };
  });

  return {
    id: metadata.id,
    name: metadata.name,
    template: settings?.template || metadata.template || 'jakes',
    tags: Array.isArray(metadata.tags) ? [...metadata.tags] : [],
    pinned: Boolean(metadata.pinned),
    archived: Boolean(metadata.archived),
    createdAt: metadata.createdAt,
    lastEditedAt: metadata.lastEditedAt,
    headerName: data?.header?.name || '',
    sectionCount: sections.length,
    entryCount,
    bulletCount,
    approxWordCount: countWordsInValue(data),
    versionCount: Array.isArray(versions) ? versions.length : 0,
    sections: sectionSummaries,
  };
}

export function getRessieJsonSchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Ressie Single Resume Export Schema',
    type: 'object',
    required: ['metadata', 'data', 'settings'],
    properties: {
      metadata: {
        type: 'object',
        required: ['name', 'template'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string', minLength: 1 },
          template: { type: 'string', enum: VALID_TEMPLATE_IDS },
          tags: { type: 'array', items: { type: 'string' } },
          pinned: { type: 'boolean' },
          archived: { type: 'boolean' },
          createdAt: { type: 'number' },
          lastEditedAt: { type: 'number' },
        },
      },
      data: {
        type: 'object',
        required: ['header', 'sections'],
        properties: {
          header: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              phone: { type: 'string' },
              email: { type: 'string' },
              linkedin: { type: 'string' },
              website: { type: 'string' },
            },
          },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'type', 'title', 'entries'],
              properties: {
                id: { type: 'string' },
                type: { type: 'string', enum: VALID_SECTION_TYPES },
                title: { type: 'string' },
                entries: { type: 'array', items: { type: 'object' } },
              },
            },
          },
        },
      },
      settings: {
        type: 'object',
        required: ['template'],
        properties: {
          template: { type: 'string', enum: VALID_TEMPLATE_IDS },
          fontSize: { type: 'string' },
          marginTop: { type: 'string' },
          marginBottom: { type: 'string' },
          marginLeft: { type: 'string' },
          marginRight: { type: 'string' },
          deedySectionSpacing: { type: 'string' },
        },
      },
      versions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            versionId: { type: 'string' },
            timestamp: { type: 'number' },
            label: { type: 'string' },
            isManual: { type: 'boolean' },
            data: { type: 'object' },
            settings: { type: 'object' },
          },
        },
      },
      exportedAt: { type: 'string' },
    },
  };
}
