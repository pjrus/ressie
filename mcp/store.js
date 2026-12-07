import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { uid, defaultResumeData, defaultSettings } from '../src/data/defaultData.js';
import { validateResumeJSON } from '../src/utils/storageManager.js';
import {
  VALID_SECTION_TYPES,
  DEFAULT_SECTION_TITLES,
  normalizeResumeData,
  normalizeSettings,
  patchHeader,
  addSectionToData,
  updateSectionInData,
  removeSectionFromData,
  reorderSectionsInData,
  addEntryToSection,
  updateEntryInSection,
  removeEntryFromSection,
  applySettingsPatch,
  summarizeResume,
  getRessieJsonSchema,
} from '../src/data/resumeOperations.js';
import {
  VALID_TEMPLATE_IDS,
  TEMPLATES,
  TEMPLATE_LABELS,
  getTemplateDefaults,
  buildResumeLaTeX,
} from '../src/latex/templates.js';

export const MAX_VERSIONS = 20;
export const RESUME_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const DEFAULT_STORE_PATH = path.join(os.homedir(), '.ressie', 'resumes.json');

export class StoreValidationError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'StoreValidationError';
    this.code = 'VALIDATION_ERROR';
    if (details !== undefined) this.details = details;
  }
}

export class StoreNotFoundError extends Error {
  constructor(message, resourceType = 'resume') {
    super(message);
    this.name = 'StoreNotFoundError';
    this.code = 'NOT_FOUND';
    this.resourceType = resourceType;
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function isValidResumeId(id) {
  return typeof id === 'string' && RESUME_ID_RE.test(id);
}

export function assertValidResumeId(id) {
  if (!isValidResumeId(id)) {
    throw new StoreValidationError(
      `Invalid resume ID ${JSON.stringify(id)}: must match ${RESUME_ID_RE}`
    );
  }
  return id;
}

export function resolveStorePath({ filePath, argv = process.argv, env = process.env } = {}) {
  if (filePath === null) return null;
  if (typeof filePath === 'string' && filePath.trim()) {
    return path.resolve(filePath);
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--store' && argv[i + 1]) {
      return path.resolve(argv[i + 1]);
    }
    if (arg.startsWith('--store=')) {
      const value = arg.slice('--store='.length);
      if (value) return path.resolve(value);
    }
  }
  if (env?.RESSIE_MCP_STORE && env.RESSIE_MCP_STORE.trim()) {
    return path.resolve(env.RESSIE_MCP_STORE.trim());
  }
  return DEFAULT_STORE_PATH;
}

function normalizeTags(tags) {
  if (tags === undefined) return [];
  if (!Array.isArray(tags)) {
    throw new StoreValidationError('tags must be an array of strings');
  }
  const seen = new Set();
  const result = [];
  for (const raw of tags) {
    const cleaned = String(raw ?? '').trim();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

function assertValidTemplate(template) {
  if (!VALID_TEMPLATE_IDS.includes(template)) {
    throw new StoreValidationError(
      `Invalid template "${template}". Must be one of: ${VALID_TEMPLATE_IDS.join(', ')}`
    );
  }
  return template;
}

function generateUniqueId(existingSet) {
  let candidate = uid();
  while (!isValidResumeId(candidate) || existingSet.has(candidate)) {
    candidate = `${uid()}${uid().slice(0, 3)}`;
  }
  return candidate;
}

function normalizeVersionEntry(version, existingIds) {
  if (!version || typeof version !== 'object') {
    throw new StoreValidationError('Version entry must be an object');
  }
  const versionId = typeof version.versionId === 'string' && RESUME_ID_RE.test(version.versionId)
    ? version.versionId
    : generateUniqueId(existingIds);
  existingIds.add(versionId);
  const data = normalizeResumeData(version.data ?? defaultResumeData);
  const settings = normalizeSettings(version.settings ?? defaultSettings);
  const timestamp = typeof version.timestamp === 'number' && Number.isFinite(version.timestamp)
    ? version.timestamp
    : Date.now();
  const isManual = Boolean(version.isManual);
  const label = typeof version.label === 'string' && version.label.trim()
    ? version.label.trim()
    : (isManual ? 'Manual save' : 'Auto-save');
  return {
    versionId,
    timestamp,
    label,
    isManual,
    data,
    settings,
  };
}

function normalizeStoredResume(item, existingResumeIds, { preserveId = true } = {}) {
  if (!item || typeof item !== 'object') {
    throw new StoreValidationError('Resume record must be an object');
  }
  const meta = item.metadata;
  if (!meta || typeof meta !== 'object') {
    throw new StoreValidationError('Resume record is missing metadata');
  }
  const rawName = typeof meta.name === 'string' ? meta.name.trim() : '';
  if (!rawName) {
    throw new StoreValidationError('metadata.name must be a non-empty string');
  }

  let id;
  if (preserveId && meta.id !== undefined) {
    id = assertValidResumeId(meta.id);
    if (existingResumeIds.has(id)) {
      throw new StoreValidationError(`Duplicate resume ID "${id}"`);
    }
  } else {
    id = generateUniqueId(existingResumeIds);
  }
  existingResumeIds.add(id);

  const tpl = assertValidTemplate(meta.template || item.settings?.template || defaultSettings.template);
  if (item.settings?.template !== undefined) {
    assertValidTemplate(item.settings.template);
  }
  const settings = normalizeSettings({ ...item.settings, template: tpl }, tpl);
  const data = normalizeResumeData(item.data ?? defaultResumeData);

  const now = Date.now();
  const createdAt = typeof meta.createdAt === 'number' && Number.isFinite(meta.createdAt) ? meta.createdAt : now;
  const lastEditedAt = typeof meta.lastEditedAt === 'number' && Number.isFinite(meta.lastEditedAt) ? meta.lastEditedAt : createdAt;

  const versionIds = new Set();
  const rawVersions = Array.isArray(item.versions) ? item.versions : [];
  const versions = rawVersions.map((v) => normalizeVersionEntry(v, versionIds)).slice(-MAX_VERSIONS);

  const metadata = {
    id,
    name: rawName,
    template: settings.template,
    tags: normalizeTags(meta.tags),
    pinned: Boolean(meta.pinned),
    archived: Boolean(meta.archived),
    createdAt,
    lastEditedAt,
  };
  if (typeof meta.thumbnail === 'string' && meta.thumbnail) {
    metadata.thumbnail = meta.thumbnail;
  }

  return {
    metadata,
    data,
    settings,
    versions,
  };
}

function wrapResumeError(err) {
  if (err instanceof StoreValidationError || err instanceof StoreNotFoundError) return err;
  const message = err instanceof Error ? err.message : String(err);
  if (/not found/i.test(message)) {
    return new StoreNotFoundError(message, message.includes('Section') ? 'section' : message.includes('Entry') ? 'entry' : 'unknown');
  }
  return new StoreValidationError(message);
}

/**
 * File-backed (or in-memory) store for Ressie resumes, settings, and version history.
 * Uses the exact Ressie 1.0 backup JSON schema and atomic temp-file + rename persistence.
 */
export class RessieStore {
  #filePath;
  #resumes = new Map();
  #revision = 0;
  #lastFileSig = null;
  #listeners = new Set();
  #queue = Promise.resolve();

  constructor({ filePath, argv, env } = {}) {
    this.#filePath = resolveStorePath({ filePath, argv, env });
  }

  get filePath() {
    return this.#filePath;
  }

  get revision() {
    return this.#revision;
  }

  get size() {
    return this.#resumes.size;
  }

  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Store listener must be a function');
    }
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #emit(kind, resumeId) {
    const event = { kind, resumeId: resumeId ?? null, revision: this.#revision };
    for (const listener of [...this.#listeners]) {
      try {
        listener(event);
      } catch (err) {
        console.error('[ressie-store] listener error:', err);
      }
    }
    return event;
  }

  #enqueue(task) {
    const next = this.#queue.then(task, task);
    this.#queue = next.then(() => {}, () => {});
    return next;
  }

  #requireResume(id) {
    assertValidResumeId(id);
    const resume = this.#resumes.get(id);
    if (!resume) {
      throw new StoreNotFoundError(`Resume not found: "${id}"`, 'resume');
    }
    return resume;
  }

  #buildBackupPayload() {
    return {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      resumes: Array.from(this.#resumes.values(), (entry) => clone(entry)),
    };
  }

  async #statFileSig() {
    if (!this.#filePath) return null;
    try {
      const stat = await fs.stat(this.#filePath);
      return `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async #readFromDisk() {
    if (!this.#filePath) return false;
    let sig;
    try {
      const stat = await fs.stat(this.#filePath);
      sig = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const hadData = this.#resumes.size > 0 || this.#lastFileSig !== null;
        this.#resumes = new Map();
        this.#lastFileSig = null;
        return hadData;
      }
      throw err;
    }

    let raw;
    try {
      raw = await fs.readFile(this.#filePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const hadData = this.#resumes.size > 0 || this.#lastFileSig !== null;
        this.#resumes = new Map();
        this.#lastFileSig = null;
        return hadData;
      }
      throw err;
    }

    if (!raw.trim()) {
      this.#resumes = new Map();
      this.#lastFileSig = sig;
      return true;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new StoreValidationError(`Corrupted JSON in store file ${this.#filePath}: ${err.message}`);
    }
    this.#applyParsedBackup(parsed);
    this.#lastFileSig = sig;
    return true;
  }

  async #reloadIfDiskChanged() {
    if (!this.#filePath) return false;
    const diskSig = await this.#statFileSig();
    if (diskSig === null) {
      if (this.#lastFileSig === null) return false;
      this.#resumes = new Map();
      this.#lastFileSig = null;
      this.#revision += 1;
      return true;
    }
    if (diskSig === this.#lastFileSig) return false;
    const prevMap = this.#resumes;
    try {
      await this.#readFromDisk();
      this.#revision += 1;
      return true;
    } catch (err) {
      this.#resumes = prevMap;
      throw err;
    }
  }

  async #persist() {
    if (!this.#filePath) return;
    const dir = path.dirname(this.#filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = path.join(
      dir,
      `.${path.basename(this.#filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`
    );
    const payload = JSON.stringify(this.#buildBackupPayload(), null, 2);
    try {
      await fs.writeFile(tmpPath, payload, 'utf8');
      await fs.rename(tmpPath, this.#filePath);
      this.#lastFileSig = await this.#statFileSig();
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  #applyParsedBackup(backupObj) {
    const validation = validateResumeJSON(backupObj, 'backup');
    if (!validation.isValid) {
      throw new StoreValidationError(
        `Invalid Ressie backup payload: ${validation.errors.join('; ')}`,
        validation.errors
      );
    }
    const nextMap = new Map();
    const seenIds = new Set();
    for (const rawItem of backupObj.resumes) {
      const normalized = normalizeStoredResume(rawItem, seenIds, { preserveId: true });
      nextMap.set(normalized.metadata.id, normalized);
    }
    this.#resumes = nextMap;
  }

  async load() {
    return this.#enqueue(async () => {
      if (!this.#filePath) {
        return this.getSnapshot();
      }
      await this.#readFromDisk();
      return this.getSnapshot();
    });
  }

  async refreshFromDisk({ emitIfChanged = false } = {}) {
    return this.#enqueue(async () => {
      const changed = await this.#reloadIfDiskChanged();
      if (changed && emitIfChanged) {
        this.#emit('external_change', null);
      }
      return { changed, revision: this.#revision };
    });
  }

  getSnapshot() {
    return {
      revision: this.#revision,
      resumes: Array.from(this.#resumes.values(), (entry) => clone(entry)),
    };
  }

  async replaceFromBackup(backupObj) {
    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const previous = this.#resumes;
      try {
        this.#applyParsedBackup(backupObj);
        await this.#persist();
      } catch (err) {
        this.#resumes = previous;
        throw err;
      }
      this.#revision += 1;
      this.#emit('backup_replaced', null);
      return {
        revision: this.#revision,
        resumeCount: this.#resumes.size,
      };
    });
  }

  listResumes({ filter = 'active', tag, query, sortBy = 'lastEditedAt' } = {}) {
    const normalizedFilter = filter ?? 'active';
    if (!['active', 'archived', 'all'].includes(normalizedFilter)) {
      throw new StoreValidationError(`Invalid filter "${normalizedFilter}". Must be 'active', 'archived', or 'all'`);
    }
    const normalizedSort = sortBy ?? 'lastEditedAt';
    if (!['lastEditedAt', 'createdAt', 'name'].includes(normalizedSort)) {
      throw new StoreValidationError(`Invalid sortBy "${normalizedSort}". Must be 'lastEditedAt', 'createdAt', or 'name'`);
    }

    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    const tagFilter = typeof tag === 'string' ? tag.trim() : '';

    const items = [];
    for (const resume of this.#resumes.values()) {
      const archived = Boolean(resume.metadata.archived);
      if (normalizedFilter === 'active' && archived) continue;
      if (normalizedFilter === 'archived' && !archived) continue;
      if (tagFilter && !resume.metadata.tags.includes(tagFilter)) continue;
      if (q) {
        const haystack = [
          resume.metadata.name,
          resume.data?.header?.name || '',
          resume.metadata.tags.join(' '),
        ].join(' ').toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      items.push(summarizeResume(resume));
    }

    items.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (normalizedSort === 'name') {
        return a.name.localeCompare(b.name);
      }
      if (normalizedSort === 'createdAt') {
        return (b.createdAt || 0) - (a.createdAt || 0);
      }
      return (b.lastEditedAt || 0) - (a.lastEditedAt || 0);
    });

    return items;
  }

  getResume(id) {
    const resume = this.#requireResume(id);
    return clone(resume);
  }

  async createResume({ name, template, tags, data, settings } = {}) {
    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const tpl = template ?? settings?.template ?? defaultSettings.template;
      assertValidTemplate(tpl);
      if (template !== undefined && settings?.template !== undefined && template !== settings.template) {
        throw new StoreValidationError(
          `Conflicting template values: template="${template}" vs settings.template="${settings.template}"`
        );
      }

      const existingIds = new Set(this.#resumes.keys());
      const id = generateUniqueId(existingIds);
      const resumeName = typeof name === 'string' && name.trim()
        ? name.trim()
        : `Resume ${this.#resumes.size + 1}`;
      const normalizedData = normalizeResumeData(data ?? defaultResumeData);
      const normalizedSettings = normalizeSettings({ ...(settings || {}), template: tpl }, tpl);
      const normalizedTags = normalizeTags(tags);
      const now = Date.now();

      const record = {
        metadata: {
          id,
          name: resumeName,
          template: normalizedSettings.template,
          tags: normalizedTags,
          pinned: false,
          archived: false,
          createdAt: now,
          lastEditedAt: now,
        },
        data: normalizedData,
        settings: normalizedSettings,
        versions: [],
      };

      this.#resumes.set(id, record);
      try {
        await this.#persist();
      } catch (err) {
        this.#resumes.delete(id);
        throw err;
      }
      this.#revision += 1;
      this.#emit('created', id);
      return clone(record);
    });
  }

  async #mutateResume(id, kind, mutator) {
    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const current = this.#requireResume(id);
      const draft = clone(current);
      let extra;
      try {
        extra = mutator(draft);
      } catch (err) {
        throw wrapResumeError(err);
      }
      this.#resumes.set(id, draft);
      try {
        await this.#persist();
      } catch (err) {
        this.#resumes.set(id, current);
        throw err;
      }
      this.#revision += 1;
      this.#emit(kind, id);
      return { resume: clone(draft), extra };
    });
  }

  async updateResumeMeta(id, patch = {}) {
    const { resume } = await this.#mutateResume(id, 'updated', (draft) => {
      if (patch.name !== undefined) {
        const trimmed = String(patch.name).trim();
        if (!trimmed) {
          throw new StoreValidationError('metadata.name must be a non-empty string');
        }
        draft.metadata.name = trimmed;
      }
      if (patch.tags !== undefined) {
        draft.metadata.tags = normalizeTags(patch.tags);
      }
      if (patch.pinned !== undefined) {
        draft.metadata.pinned = Boolean(patch.pinned);
      }
      if (patch.archived !== undefined) {
        draft.metadata.archived = Boolean(patch.archived);
      }
      draft.metadata.lastEditedAt = Date.now();
    });
    return resume;
  }

  async updateHeader(id, patch = {}) {
    const { resume } = await this.#mutateResume(id, 'updated', (draft) => {
      draft.data = patchHeader(draft.data, patch);
      draft.metadata.lastEditedAt = Date.now();
    });
    return resume;
  }

  async updateSettings(id, patch = {}, { applyDefaults = false } = {}) {
    const { resume } = await this.#mutateResume(id, 'updated', (draft) => {
      draft.settings = applySettingsPatch(draft.settings, patch, { applyDefaults });
      draft.metadata.template = draft.settings.template;
      draft.metadata.lastEditedAt = Date.now();
    });
    return resume;
  }

  async manageSection(id, args = {}) {
    const { action } = args;
    const { resume, extra } = await this.#mutateResume(id, 'updated', (draft) => {
      let result = {};
      switch (action) {
        case 'add': {
          const added = addSectionToData(draft.data, {
            type: args.type,
            title: args.title,
            entries: args.entries,
            index: args.index,
          });
          draft.data = added.data;
          result = { section: added.section };
          break;
        }
        case 'update': {
          if (!args.sectionId) throw new StoreValidationError('sectionId is required for update');
          const updated = updateSectionInData(draft.data, args.sectionId, {
            title: args.title,
            entries: args.entries,
          });
          draft.data = updated.data;
          result = { section: updated.section };
          break;
        }
        case 'remove': {
          if (!args.sectionId) throw new StoreValidationError('sectionId is required for remove');
          const removed = removeSectionFromData(draft.data, args.sectionId);
          draft.data = removed.data;
          result = { removed: removed.removed };
          break;
        }
        case 'reorder': {
          draft.data = reorderSectionsInData(draft.data, args.sectionIds);
          break;
        }
        default:
          throw new StoreValidationError(
            `Unsupported section action "${action}". Must be one of: add, update, remove, reorder`
          );
      }
      draft.metadata.lastEditedAt = Date.now();
      return result;
    });
    return { resume, ...extra };
  }

  async manageEntry(id, args = {}) {
    const { action, sectionId } = args;
    if (!sectionId) {
      throw new StoreValidationError('sectionId is required');
    }
    const { resume, extra } = await this.#mutateResume(id, 'updated', (draft) => {
      let result = {};
      switch (action) {
        case 'add': {
          const added = addEntryToSection(draft.data, sectionId, args.entry ?? {}, args.index);
          draft.data = added.data;
          result = { entry: added.entry, section: added.section };
          break;
        }
        case 'update': {
          if (!args.entryId) throw new StoreValidationError('entryId is required for update');
          const updated = updateEntryInSection(draft.data, sectionId, args.entryId, args.entry ?? {});
          draft.data = updated.data;
          result = { entry: updated.entry, section: updated.section };
          break;
        }
        case 'remove': {
          if (!args.entryId) throw new StoreValidationError('entryId is required for remove');
          const removed = removeEntryFromSection(draft.data, sectionId, args.entryId);
          draft.data = removed.data;
          result = { removed: removed.removed, section: removed.section };
          break;
        }
        default:
          throw new StoreValidationError(
            `Unsupported entry action "${action}". Must be one of: add, update, remove`
          );
      }
      draft.metadata.lastEditedAt = Date.now();
      return result;
    });
    return { resume, ...extra };
  }

  async replaceResumeContent(id, { data, settings, safetyLabel, skipSafetyCheckpoint = false } = {}) {
    if (!data || typeof data !== 'object') {
      throw new StoreValidationError('data must be a resume data object');
    }
    const { resume, extra } = await this.#mutateResume(id, 'updated', (draft) => {
      const nextData = normalizeResumeData(data);
      const nextSettings = settings !== undefined
        ? normalizeSettings(settings, draft.settings.template)
        : clone(draft.settings);

      let safetyCheckpoint = null;
      if (!skipSafetyCheckpoint) {
        const versionIds = new Set(draft.versions.map((v) => v.versionId));
        const label = typeof safetyLabel === 'string' && safetyLabel.trim()
          ? safetyLabel.trim()
          : 'Before MCP bulk update';
        safetyCheckpoint = {
          versionId: generateUniqueId(versionIds),
          timestamp: Date.now(),
          label,
          isManual: false,
          data: clone(draft.data),
          settings: clone(draft.settings),
        };
        draft.versions.push(safetyCheckpoint);
        if (draft.versions.length > MAX_VERSIONS) {
          draft.versions = draft.versions.slice(-MAX_VERSIONS);
        }
      }

      draft.data = nextData;
      draft.settings = nextSettings;
      draft.metadata.template = nextSettings.template;
      draft.metadata.lastEditedAt = Date.now();
      return { safetyCheckpoint: safetyCheckpoint ? clone(safetyCheckpoint) : null };
    });
    return { resume, safetyCheckpoint: extra.safetyCheckpoint };
  }

  async duplicateResume(id, { name, tags } = {}) {
    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const source = this.#requireResume(id);
      const existingIds = new Set(this.#resumes.keys());
      const newId = generateUniqueId(existingIds);
      const now = Date.now();
      const copyName = typeof name === 'string' && name.trim()
        ? name.trim()
        : `${source.metadata.name} (Copy)`;
      const copyTags = tags !== undefined ? normalizeTags(tags) : [...source.metadata.tags];

      const record = {
        metadata: {
          id: newId,
          name: copyName,
          template: source.settings.template,
          tags: copyTags,
          pinned: false,
          archived: false,
          createdAt: now,
          lastEditedAt: now,
        },
        data: clone(source.data),
        settings: clone(source.settings),
        versions: [],
      };

      this.#resumes.set(newId, record);
      try {
        await this.#persist();
      } catch (err) {
        this.#resumes.delete(newId);
        throw err;
      }
      this.#revision += 1;
      this.#emit('created', newId);
      return clone(record);
    });
  }

  async deleteResume(id, { permanent = false } = {}) {
    if (!permanent) {
      await this.#mutateResume(id, 'archived', (draft) => {
        draft.metadata.archived = true;
        draft.metadata.lastEditedAt = Date.now();
      });
      return { id, action: 'archived', archived: true };
    }

    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const existing = this.#requireResume(id);
      this.#resumes.delete(id);
      try {
        await this.#persist();
      } catch (err) {
        this.#resumes.set(id, existing);
        throw err;
      }
      this.#revision += 1;
      this.#emit('deleted', id);
      return { id, action: 'deleted', deleted: true };
    });
  }

  listVersions(id) {
    const resume = this.#requireResume(id);
    return clone(resume.versions);
  }

  async saveCheckpoint(id, label = '', isManual = true) {
    const { extra } = await this.#mutateResume(id, 'version_saved', (draft) => {
      const versionIds = new Set(draft.versions.map((v) => v.versionId));
      const trimmed = typeof label === 'string' ? label.trim() : '';
      const manual = Boolean(isManual);
      const version = {
        versionId: generateUniqueId(versionIds),
        timestamp: Date.now(),
        label: trimmed || (manual
          ? `Manual save ${new Date().toLocaleTimeString()}`
          : `Auto-save ${new Date().toLocaleTimeString()}`),
        isManual: manual,
        data: clone(draft.data),
        settings: clone(draft.settings),
      };
      draft.versions.push(version);
      if (draft.versions.length > MAX_VERSIONS) {
        draft.versions = draft.versions.slice(-MAX_VERSIONS);
      }
      return { version: clone(version) };
    });
    return extra.version;
  }

  async renameCheckpoint(id, versionId, label) {
    const trimmed = typeof label === 'string' ? label.trim() : '';
    if (!trimmed) {
      throw new StoreValidationError('Checkpoint label must be a non-empty string');
    }
    if (!versionId) {
      throw new StoreValidationError('versionId is required');
    }
    const { extra } = await this.#mutateResume(id, 'version_renamed', (draft) => {
      const target = draft.versions.find((v) => v.versionId === versionId);
      if (!target) {
        throw new StoreNotFoundError(`Version "${versionId}" not found for resume "${id}"`, 'version');
      }
      target.label = trimmed;
      return { version: clone(target) };
    });
    return extra.version;
  }

  async restoreCheckpoint(id, versionId) {
    if (!versionId) {
      throw new StoreValidationError('versionId is required');
    }
    const { resume } = await this.#mutateResume(id, 'version_restored', (draft) => {
      const target = draft.versions.find((v) => v.versionId === versionId);
      if (!target) {
        throw new StoreNotFoundError(`Version "${versionId}" not found for resume "${id}"`, 'version');
      }
      const nextData = normalizeResumeData(target.data);
      const nextSettings = normalizeSettings(target.settings, draft.settings.template);
      const currentSnapshot = JSON.stringify({ data: draft.data, settings: draft.settings });
      const targetSnapshot = JSON.stringify({ data: nextData, settings: nextSettings });
      if (currentSnapshot !== targetSnapshot) {
        const versionIds = new Set(draft.versions.map((v) => v.versionId));
        draft.versions.push({
          versionId: generateUniqueId(versionIds),
          timestamp: Date.now(),
          label: 'Before restore',
          isManual: false,
          data: clone(draft.data),
          settings: clone(draft.settings),
        });
        if (draft.versions.length > MAX_VERSIONS) {
          draft.versions = draft.versions.slice(-MAX_VERSIONS);
        }
      }
      draft.data = nextData;
      draft.settings = nextSettings;
      draft.metadata.template = draft.settings.template;
      draft.metadata.lastEditedAt = Date.now();
    });
    return { resume, restoredVersionId: versionId };
  }

  async deleteCheckpoint(id, versionId) {
    if (!versionId) {
      throw new StoreValidationError('versionId is required');
    }
    await this.#mutateResume(id, 'version_deleted', (draft) => {
      const idx = draft.versions.findIndex((v) => v.versionId === versionId);
      if (idx === -1) {
        throw new StoreNotFoundError(`Version "${versionId}" not found for resume "${id}"`, 'version');
      }
      draft.versions.splice(idx, 1);
    });
    return { id, versionId, deleted: true };
  }

  exportResume(id) {
    const resume = this.#requireResume(id);
    return {
      metadata: clone(resume.metadata),
      data: clone(resume.data),
      settings: clone(resume.settings),
      versions: clone(resume.versions),
      exportedAt: new Date().toISOString(),
    };
  }

  async importResume(jsonObj) {
    const validation = validateResumeJSON(jsonObj, 'single');
    if (!validation.isValid) {
      throw new StoreValidationError(
        `Invalid single resume JSON: ${validation.errors.join('; ')}`,
        validation.errors
      );
    }

    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const existingIds = new Set(this.#resumes.keys());
      const normalized = normalizeStoredResume(jsonObj, existingIds, { preserveId: false });
      const now = Date.now();
      normalized.metadata.createdAt = now;
      normalized.metadata.lastEditedAt = now;
      normalized.metadata.pinned = false;
      normalized.metadata.archived = false;

      const id = normalized.metadata.id;
      this.#resumes.set(id, normalized);
      try {
        await this.#persist();
      } catch (err) {
        this.#resumes.delete(id);
        throw err;
      }
      this.#revision += 1;
      this.#emit('created', id);
      return clone(normalized);
    });
  }

  exportBackup() {
    return this.#buildBackupPayload();
  }

  async importBackup(backupObj, options = {}) {
    const { skipVersions = false, replace = false } = options;
    const validation = validateResumeJSON(backupObj, 'backup');
    if (!validation.isValid) {
      throw new StoreValidationError(
        `Invalid Ressie backup payload: ${validation.errors.join('; ')}`,
        validation.errors
      );
    }

    if (replace) {
      const sanitized = skipVersions
        ? {
            ...backupObj,
            resumes: backupObj.resumes.map((r) => ({ ...r, versions: [] })),
          }
        : backupObj;
      const result = await this.replaceFromBackup(sanitized);
      return {
        success: true,
        message: `Replaced store with ${result.resumeCount} resumes`,
        importedCount: result.resumeCount,
        importedIds: Array.from(this.#resumes.keys()),
        errors: [],
      };
    }

    return this.#enqueue(async () => {
      await this.#reloadIfDiskChanged();
      const snapshotBefore = this.#resumes;
      const working = new Map(this.#resumes);
      const existingIds = new Set(working.keys());
      const importedIds = [];
      const errors = [];

      backupObj.resumes.forEach((item, idx) => {
        try {
          const singleValidation = validateResumeJSON(item, 'single');
          if (!singleValidation.isValid) {
            errors.push(`Resume ${idx}: ${singleValidation.errors.join(', ')}`);
            return;
          }
          const normalized = normalizeStoredResume(
            {
              ...item,
              versions: skipVersions ? [] : item.versions,
            },
            existingIds,
            { preserveId: false }
          );
          const now = Date.now();
          normalized.metadata.createdAt = now;
          normalized.metadata.lastEditedAt = now;
          normalized.metadata.pinned = false;
          normalized.metadata.archived = false;
          working.set(normalized.metadata.id, normalized);
          importedIds.push(normalized.metadata.id);
        } catch (err) {
          errors.push(`Resume ${idx}: ${err.message}`);
        }
      });

      if (importedIds.length === 0) {
        return {
          success: false,
          message: errors[0] || 'No resumes imported',
          importedCount: 0,
          importedIds: [],
          errors,
        };
      }

      this.#resumes = working;
      try {
        await this.#persist();
      } catch (err) {
        this.#resumes = snapshotBefore;
        throw err;
      }
      this.#revision += 1;
      this.#emit('backup_imported', null);
      return {
        success: true,
        message: importedIds.length === backupObj.resumes.length
          ? 'All resumes imported successfully'
          : `Imported ${importedIds.length} of ${backupObj.resumes.length} resumes`,
        importedCount: importedIds.length,
        importedIds,
        errors,
      };
    });
  }
}

export {
  VALID_SECTION_TYPES,
  DEFAULT_SECTION_TITLES,
  VALID_TEMPLATE_IDS,
  TEMPLATES,
  TEMPLATE_LABELS,
  getTemplateDefaults,
  normalizeResumeData,
  normalizeSettings,
  patchHeader,
  buildResumeLaTeX,
  summarizeResume,
  getRessieJsonSchema,
  validateResumeJSON,
};
