import { validateResumeJSON } from '../utils/storageManager.js';

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:3333';
export const BRIDGE_CONFIG_KEY = 'ressie:mcpBridgeConfig';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const STORAGE_KEYS = {
  RESUMES_LIST: 'ressie:resumes',
  RESUME_DATA: (id) => `ressie:resume:${id}`,
  RESUME_VERSIONS: (id) => `ressie:resume:${id}:versions`,
  LEGACY_RESUME_DATA: (id) => `texResumeApp:resume:${id}`,
  LEGACY_RESUME_VERSIONS: (id) => `texResumeApp:resume:${id}:versions`,
};

/**
 * Validate that a URL string is strictly an http:// loopback URL
 * targeting 127.0.0.1, localhost, or ::1 / [::1].
 */
export function isLoopbackUrl(urlString) {
  if (typeof urlString !== 'string') return false;
  const trimmed = urlString.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:') return false;
    const hostname = parsed.hostname.toLowerCase();
    return LOOPBACK_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

/**
 * Normalize and validate a bridge base URL (strips trailing slashes).
 */
export function normalizeBridgeUrl(urlString = DEFAULT_BRIDGE_URL) {
  const trimmed = typeof urlString === 'string' ? urlString.trim() : '';
  if (!isLoopbackUrl(trimmed)) {
    throw new Error(
      'Bridge URL must use http:// with a loopback host (127.0.0.1, localhost, or [::1])'
    );
  }
  const parsed = new URL(trimmed);
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname}`;
}

export function loadBridgeConfig(storage = globalThis.localStorage) {
  const defaults = {
    enabled: false,
    autoSync: true,
    url: DEFAULT_BRIDGE_URL,
  };
  if (!storage || typeof storage.getItem !== 'function') {
    return defaults;
  }
  try {
    const raw = storage.getItem(BRIDGE_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const validUrl = isLoopbackUrl(parsed.url)
      ? normalizeBridgeUrl(parsed.url)
      : DEFAULT_BRIDGE_URL;
    return {
      enabled: Boolean(parsed.enabled),
      autoSync: parsed.autoSync !== undefined ? Boolean(parsed.autoSync) : true,
      url: validUrl,
    };
  } catch {
    return defaults;
  }
}

export function saveBridgeConfig(cfg = {}, storage = globalThis.localStorage) {
  const urlCandidate = cfg?.url !== undefined ? cfg.url : DEFAULT_BRIDGE_URL;
  const normalizedUrl = normalizeBridgeUrl(urlCandidate);
  const next = {
    enabled: Boolean(cfg?.enabled),
    autoSync: cfg?.autoSync !== undefined ? Boolean(cfg.autoSync) : true,
    url: normalizedUrl,
  };
  if (storage && typeof storage.setItem === 'function') {
    storage.setItem(BRIDGE_CONFIG_KEY, JSON.stringify(next));
  }
  return next;
}

async function readErrorDetail(response) {
  try {
    const text = await response.text();
    if (!text) return `${response.status} ${response.statusText}`.trim();
    try {
      const parsed = JSON.parse(text);
      return parsed.error || parsed.message || text;
    } catch {
      return text;
    }
  } catch {
    return `${response.status} ${response.statusText}`.trim();
  }
}

function getFetchImpl(fetchImpl) {
  const fn = fetchImpl || globalThis.fetch;
  if (typeof fn !== 'function') {
    throw new Error('fetch is not available in this environment');
  }
  return fn;
}

export async function checkBridgeHealth(url = DEFAULT_BRIDGE_URL, { fetchImpl } = {}) {
  const baseUrl = normalizeBridgeUrl(url);
  const doFetch = getFetchImpl(fetchImpl);
  const response = await doFetch(`${baseUrl}/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Bridge health check failed: ${await readErrorDetail(response)}`);
  }
  return response.json();
}

function extractBackupFromBridgeResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Bridge returned an invalid state payload');
  }
  const candidate =
    (payload.backup && Array.isArray(payload.backup.resumes) && payload.backup) ||
    (payload.store && Array.isArray(payload.store.resumes) && payload.store) ||
    (payload.state && Array.isArray(payload.state.resumes) && payload.state) ||
    (payload.data && Array.isArray(payload.data.resumes) && payload.data) ||
    (Array.isArray(payload.resumes) ? payload : null);

  if (!candidate) {
    throw new Error('Bridge state payload missing resumes backup');
  }

  const backup = {
    version: candidate.version || '1.0',
    exportedAt:
      candidate.exportedAt ||
      payload.exportedAt ||
      payload.updatedAt ||
      new Date().toISOString(),
    resumes: candidate.resumes,
  };

  const revision =
    typeof payload.revision === 'number'
      ? payload.revision
      : typeof candidate.revision === 'number'
        ? candidate.revision
        : 0;

  const updatedAt = payload.updatedAt || candidate.updatedAt || backup.exportedAt;
  return { revision, updatedAt, backup };
}

export async function pullBridgeState(url = DEFAULT_BRIDGE_URL, { fetchImpl } = {}) {
  const baseUrl = normalizeBridgeUrl(url);
  const doFetch = getFetchImpl(fetchImpl);
  const response = await doFetch(`${baseUrl}/bridge/state`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Failed to pull bridge state: ${await readErrorDetail(response)}`);
  }
  const payload = await response.json();
  return extractBackupFromBridgeResponse(payload);
}

export async function pushBridgeState(url = DEFAULT_BRIDGE_URL, backupObj, { fetchImpl } = {}) {
  const baseUrl = normalizeBridgeUrl(url);
  const validation = validateResumeJSON(backupObj, 'backup');
  if (!validation.isValid) {
    throw new Error(`Invalid backup payload: ${validation.errors[0]}`);
  }
  const doFetch = getFetchImpl(fetchImpl);
  const response = await doFetch(`${baseUrl}/bridge/state`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(backupObj),
  });
  if (!response.ok) {
    throw new Error(`Failed to push bridge state: ${await readErrorDetail(response)}`);
  }
  const payload = await response.json();
  return {
    ...payload,
    revision: typeof payload?.revision === 'number' ? payload.revision : 0,
  };
}

/**
 * Reconcile a full Ressie backup snapshot into localStorage while preserving
 * exact resume IDs, timestamps, version histories, and existing local thumbnails
 * when incoming metadata omits them.
 */
export function applyBridgeBackupToLocalStorage(
  backupObj,
  { storage = globalThis.localStorage } = {}
) {
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    throw new Error('localStorage is not available');
  }

  const validation = validateResumeJSON(backupObj, 'backup');
  if (!validation.isValid) {
    throw new Error(`Invalid bridge backup: ${validation.errors[0]}`);
  }

  let existingList = [];
  try {
    const rawList = storage.getItem(STORAGE_KEYS.RESUMES_LIST);
    const parsed = rawList ? JSON.parse(rawList) : [];
    if (Array.isArray(parsed)) existingList = parsed;
  } catch {
    existingList = [];
  }

  const existingMetaById = new Map();
  for (const item of existingList) {
    if (item && typeof item.id === 'string') {
      existingMetaById.set(item.id, item);
    }
  }

  const nextResumesList = [];
  const incomingIds = new Set();

  backupObj.resumes.forEach((resumeItem, idx) => {
    const rawMeta = resumeItem.metadata;
    const id = rawMeta?.id;
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error(`Resume ${idx}: metadata.id must be a non-empty string`);
    }
    if (incomingIds.has(id)) {
      throw new Error(`Duplicate resume ID in bridge backup: "${id}"`);
    }
    incomingIds.add(id);

    const existingMeta = existingMetaById.get(id);
    const thumbnail = rawMeta.thumbnail || existingMeta?.thumbnail || undefined;
    const now = Date.now();

    const nextMeta = {
      ...rawMeta,
      id,
      name: String(rawMeta.name || 'Untitled Resume'),
      template: resumeItem.settings?.template || rawMeta.template || 'jakes',
      tags: Array.isArray(rawMeta.tags) ? [...rawMeta.tags] : [],
      pinned: Boolean(rawMeta.pinned),
      archived: Boolean(rawMeta.archived),
      createdAt: typeof rawMeta.createdAt === 'number' ? rawMeta.createdAt : now,
      lastEditedAt: typeof rawMeta.lastEditedAt === 'number' ? rawMeta.lastEditedAt : now,
    };
    if (thumbnail) {
      nextMeta.thumbnail = thumbnail;
    } else {
      delete nextMeta.thumbnail;
    }

    nextResumesList.push(nextMeta);

    const payload = {
      data: JSON.parse(JSON.stringify(resumeItem.data)),
      settings: JSON.parse(JSON.stringify(resumeItem.settings)),
    };
    storage.setItem(STORAGE_KEYS.RESUME_DATA(id), JSON.stringify(payload));

    if (Array.isArray(resumeItem.versions) && resumeItem.versions.length > 0) {
      storage.setItem(STORAGE_KEYS.RESUME_VERSIONS(id), JSON.stringify(resumeItem.versions));
    } else {
      storage.removeItem(STORAGE_KEYS.RESUME_VERSIONS(id));
    }
  });

  const removedIds = [];
  for (const oldMeta of existingList) {
    if (oldMeta?.id && !incomingIds.has(oldMeta.id)) {
      removedIds.push(oldMeta.id);
      storage.removeItem(STORAGE_KEYS.RESUME_DATA(oldMeta.id));
      storage.removeItem(STORAGE_KEYS.RESUME_VERSIONS(oldMeta.id));
      storage.removeItem(STORAGE_KEYS.LEGACY_RESUME_DATA(oldMeta.id));
      storage.removeItem(STORAGE_KEYS.LEGACY_RESUME_VERSIONS(oldMeta.id));
    }
  }

  storage.setItem(STORAGE_KEYS.RESUMES_LIST, JSON.stringify(nextResumesList));

  return {
    resumesList: nextResumesList,
    appliedCount: nextResumesList.length,
    removedIds,
  };
}

function safeParseSseData(event) {
  if (!event || event.data == null) return null;
  if (typeof event.data !== 'string') return event.data;
  const trimmed = event.data.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return { raw: event.data };
  }
}

/**
 * Subscribe to the bridge SSE endpoint (<url>/bridge/events) and return an unsubscribe function.
 */
export function subscribeBridgeEvents(
  url = DEFAULT_BRIDGE_URL,
  { onConnected, onUpdate, onError, EventSourceImpl } = {}
) {
  const baseUrl = normalizeBridgeUrl(url);
  const ES = EventSourceImpl || globalThis.EventSource;
  if (typeof ES !== 'function') {
    throw new Error('EventSource is not available in this environment');
  }

  const source = new ES(`${baseUrl}/bridge/events`);
  let closed = false;

  const handleOpen = () => {
    if (closed) return;
    onConnected?.({ type: 'open' });
  };

  const handleConnected = (event) => {
    if (closed) return;
    onConnected?.(safeParseSseData(event) || { type: 'connected' });
  };

  const handleStoreUpdated = (event) => {
    if (closed) return;
    const data = safeParseSseData(event);
    onUpdate?.(data || {});
  };

  const handleMessage = (event) => {
    if (closed) return;
    const data = safeParseSseData(event);
    if (!data || typeof data !== 'object') return;
    if (data.type === 'connected') {
      onConnected?.(data);
    } else if (data.type === 'store_updated' || data.revision !== undefined) {
      onUpdate?.(data);
    }
  };

  const handleError = (event) => {
    if (closed) return;
    onError?.(event);
  };

  if (typeof source.addEventListener === 'function') {
    source.addEventListener('open', handleOpen);
    source.addEventListener('connected', handleConnected);
    source.addEventListener('store_updated', handleStoreUpdated);
    source.addEventListener('message', handleMessage);
    source.addEventListener('error', handleError);
  } else {
    source.onopen = handleOpen;
    source.onmessage = handleMessage;
    source.onerror = handleError;
  }

  return () => {
    if (closed) return;
    closed = true;
    if (typeof source.removeEventListener === 'function') {
      source.removeEventListener('open', handleOpen);
      source.removeEventListener('connected', handleConnected);
      source.removeEventListener('store_updated', handleStoreUpdated);
      source.removeEventListener('message', handleMessage);
      source.removeEventListener('error', handleError);
    }
    if (typeof source.close === 'function') {
      source.close();
    }
  };
}
