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
  const preparedEntries = [];
  const incomingIds = new Set();

  // Pre-validate and clone every entry before mutating localStorage so a bad
  // item midway through a backup never leaves storage partially overwritten.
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
    preparedEntries.push({
      id,
      payload: {
        data: JSON.parse(JSON.stringify(resumeItem.data)),
        settings: JSON.parse(JSON.stringify(resumeItem.settings)),
      },
      versions:
        Array.isArray(resumeItem.versions) && resumeItem.versions.length > 0
          ? JSON.parse(JSON.stringify(resumeItem.versions))
          : null,
    });
  });

  for (const entry of preparedEntries) {
    storage.setItem(STORAGE_KEYS.RESUME_DATA(entry.id), JSON.stringify(entry.payload));
    if (entry.versions) {
      storage.setItem(STORAGE_KEYS.RESUME_VERSIONS(entry.id), JSON.stringify(entry.versions));
    } else {
      storage.removeItem(STORAGE_KEYS.RESUME_VERSIONS(entry.id));
    }
  }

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

const MAX_MERGED_VERSIONS = 20;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeVersionLists(winnerVersions = [], loserVersions = []) {
  const byKey = new Map();
  const addAll = (list) => {
    if (!Array.isArray(list)) return;
    for (const v of list) {
      if (!v || typeof v !== 'object') continue;
      const key =
        typeof v.versionId === 'string' && v.versionId
          ? v.versionId
          : `${v.timestamp ?? ''}:${v.label ?? ''}`;
      byKey.set(key, cloneJson(v));
    }
  };
  // Insert loser first so winner overwrites any shared versionId collision.
  addAll(loserVersions);
  addAll(winnerVersions);
  return Array.from(byKey.values())
    .sort((a, b) => (Number(a?.timestamp) || 0) - (Number(b?.timestamp) || 0))
    .slice(-MAX_MERGED_VERSIONS);
}

function mergeTwoResumeItems(localItem, remoteItem) {
  const localTs = Number(localItem?.metadata?.lastEditedAt) || 0;
  const remoteTs = Number(remoteItem?.metadata?.lastEditedAt) || 0;
  const winner = remoteTs > localTs ? remoteItem : localItem;
  const loser = winner === remoteItem ? localItem : remoteItem;

  const merged = cloneJson(winner);
  merged.metadata = {
    ...(merged.metadata || {}),
  };
  const preservedThumb =
    merged.metadata.thumbnail ||
    localItem?.metadata?.thumbnail ||
    remoteItem?.metadata?.thumbnail;
  if (preservedThumb) {
    merged.metadata.thumbnail = preservedThumb;
  } else {
    delete merged.metadata.thumbnail;
  }

  const mergedVersions = mergeVersionLists(winner?.versions, loser?.versions);
  if (mergedVersions.length > 0) {
    merged.versions = mergedVersions;
  } else {
    delete merged.versions;
  }
  return merged;
}

/**
 * Merge browser-local and MCP-remote backups without losing resumes on either side.
 * On matching IDs, keeps the newer `lastEditedAt`, preserves local thumbnails if
 * the winner lacks one, and unions version snapshots (capped at 20).
 */
export function mergeBridgeBackups(localBackup, remoteBackup) {
  const localResumes = Array.isArray(localBackup?.resumes) ? localBackup.resumes : [];
  const remoteResumes = Array.isArray(remoteBackup?.resumes) ? remoteBackup.resumes : [];

  const remoteById = new Map();
  for (const item of remoteResumes) {
    const id = item?.metadata?.id;
    if (typeof id === 'string' && id) {
      remoteById.set(id, item);
    }
  }

  const seenIds = new Set();
  const mergedResumes = [];

  for (const localItem of localResumes) {
    const id = localItem?.metadata?.id;
    if (typeof id !== 'string' || !id) continue;
    seenIds.add(id);
    const remoteItem = remoteById.get(id);
    mergedResumes.push(
      remoteItem ? mergeTwoResumeItems(localItem, remoteItem) : cloneJson(localItem)
    );
  }

  for (const remoteItem of remoteResumes) {
    const id = remoteItem?.metadata?.id;
    if (typeof id !== 'string' || !id || seenIds.has(id)) continue;
    seenIds.add(id);
    mergedResumes.push(cloneJson(remoteItem));
  }

  return {
    version: remoteBackup?.version || localBackup?.version || '1.0',
    exportedAt: new Date().toISOString(),
    resumes: mergedResumes,
  };
}

function canonicalBackupSignature(backupObj) {
  const resumes = Array.isArray(backupObj?.resumes) ? backupObj.resumes : [];
  return JSON.stringify(
    resumes.map((r) => ({
      metadata: {
        ...(r?.metadata || {}),
        thumbnail: r?.metadata?.thumbnail || null,
      },
      data: r?.data || {},
      settings: r?.settings || {},
      versions: Array.isArray(r?.versions) ? r.versions : [],
    }))
  );
}

/**
 * Stateful coordinator for bridge health checks, connect-time reconciliation,
 * debounced auto-push, SSE event handling, and push-in-flight revision deferral.
 */
export function createBridgeSyncController({
  storage = globalThis.localStorage,
  loadLocalBackup,
  applyLocalBackup,
  onStateChange,
  fetchImpl,
  EventSourceImpl,
  autoPushDebounceMs = 900,
} = {}) {
  let config = loadBridgeConfig(storage);
  let status = 'disconnected';
  let revision = 0;
  let lastSyncAt = null;
  let error = null;
  let feedback = null;
  let isSyncing = false;

  let connected = false;
  let unsubscribe = null;
  let connectAttemptId = 0;
  let pushDebounceTimer = null;
  let lastSyncedRevision = 0;
  let pushInFlight = false;
  let deferredSseRevision = null;
  let pullSeq = 0;

  const getState = () => ({
    config: { ...config },
    status,
    revision,
    lastSyncAt,
    error,
    feedback,
    isSyncing,
    connected,
  });

  const emitState = () => {
    onStateChange?.(getState());
  };

  const clearPushTimer = () => {
    if (pushDebounceTimer !== null) {
      clearTimeout(pushDebounceTimer);
      pushDebounceTimer = null;
    }
  };

  const cleanupTransport = () => {
    clearPushTimer();
    if (typeof unsubscribe === 'function') {
      unsubscribe();
      unsubscribe = null;
    }
    connected = false;
  };

  const pullInternal = async ({ source = 'manual', targetUrl } = {}) => {
    const baseUrl = normalizeBridgeUrl(targetUrl || config.url);
    const seq = ++pullSeq;
    isSyncing = true;
    error = null;
    emitState();

    try {
      const remote = await pullBridgeState(baseUrl, { fetchImpl });
      if (seq !== pullSeq) {
        return { ok: false, stale: true };
      }

      lastSyncedRevision = Math.max(lastSyncedRevision, remote.revision || 0);
      revision = remote.revision || 0;
      lastSyncAt = remote.updatedAt || new Date().toISOString();

      await applyLocalBackup?.(remote.backup, {
        revision: remote.revision,
        updatedAt: remote.updatedAt,
        source,
      });

      status = 'connected';
      isSyncing = false;
      feedback =
        source === 'manual'
          ? 'Pulled latest state from MCP bridge'
          : 'Synced update from MCP bridge';
      emitState();
      return { ok: true, revision: remote.revision, backup: remote.backup };
    } catch (err) {
      isSyncing = false;
      status = 'error';
      error = err?.message || 'Failed to pull from bridge';
      emitState();
      return { ok: false, error };
    }
  };

  const push = async ({ source = 'manual', backupOverride } = {}) => {
    if (!connected && source === 'auto') {
      return { ok: false, skipped: true };
    }

    clearPushTimer();
    const baseUrl = normalizeBridgeUrl(config.url);
    if (pushInFlight) {
      return { ok: false, busy: true };
    }

    pushInFlight = true;
    isSyncing = true;
    error = null;
    emitState();

    let pushError = null;
    let pushedRev = revision;

    try {
      const backup = backupOverride || loadLocalBackup?.();
      if (!backup) {
        throw new Error('Local backup provider is unavailable');
      }
      const res = await pushBridgeState(baseUrl, backup, { fetchImpl });
      pushedRev = typeof res.revision === 'number' ? res.revision : revision;
      lastSyncedRevision = Math.max(lastSyncedRevision, pushedRev);
      revision = lastSyncedRevision;
      lastSyncAt = res.updatedAt || new Date().toISOString();
      status = 'connected';
      feedback =
        source === 'auto' ? 'Auto-synced changes to MCP bridge' : 'Pushed resumes to MCP bridge';
    } catch (err) {
      pushError = err?.message || 'Failed to push to bridge';
      status = 'error';
      error = pushError;
    } finally {
      pushInFlight = false;
      isSyncing = false;
    }

    const pendingRev = deferredSseRevision;
    deferredSseRevision = null;

    if (config.autoSync && !pushError && pendingRev !== null && pendingRev > lastSyncedRevision) {
      emitState();
      return pullInternal({ source: 'sse', targetUrl: baseUrl });
    }

    emitState();
    return pushError
      ? { ok: false, error: pushError }
      : { ok: true, revision: pushedRev };
  };

  const handleSseUpdate = (event) => {
    const incomingRev = typeof event?.revision === 'number' ? event.revision : 0;
    if (!config.autoSync) {
      if (incomingRev > 0) {
        revision = Math.max(revision, incomingRev);
        emitState();
      }
      return;
    }
    if (incomingRev > 0 && incomingRev <= lastSyncedRevision) {
      return;
    }
    if (pushInFlight) {
      deferredSseRevision = Math.max(deferredSseRevision ?? 0, incomingRev);
      return;
    }
    void pullInternal({ source: 'sse' });
  };

  const connect = async (urlOrOptions, maybeOptions = {}) => {
    const opts =
      typeof urlOrOptions === 'string'
        ? { ...maybeOptions, url: urlOrOptions }
        : { ...(urlOrOptions || {}) };
    const persist = opts.persist !== false;
    const attemptId = ++connectAttemptId;

    cleanupTransport();
    clearPushTimer();
    pushInFlight = false;
    deferredSseRevision = null;

    let normalizedUrl;
    try {
      normalizedUrl = normalizeBridgeUrl(opts.url ?? config.url ?? DEFAULT_BRIDGE_URL);
    } catch (err) {
      status = 'error';
      error = err?.message || 'Invalid bridge URL';
      isSyncing = false;
      emitState();
      return { ok: false, error };
    }

    const nextConfig = {
      enabled: true,
      autoSync: opts.autoSync !== undefined ? Boolean(opts.autoSync) : config.autoSync,
      url: normalizedUrl,
    };
    config = persist ? saveBridgeConfig(nextConfig, storage) : nextConfig;

    status = 'connecting';
    error = null;
    feedback = null;
    isSyncing = true;
    emitState();

    try {
      await checkBridgeHealth(normalizedUrl, { fetchImpl });
      if (attemptId !== connectAttemptId) return { ok: false, cancelled: true };

      const remote = await pullBridgeState(normalizedUrl, { fetchImpl });
      if (attemptId !== connectAttemptId) return { ok: false, cancelled: true };

      const localBackup = loadLocalBackup?.() || {
        version: '1.0',
        exportedAt: new Date().toISOString(),
        resumes: [],
      };
      const localCount = Array.isArray(localBackup.resumes) ? localBackup.resumes.length : 0;
      const remoteCount = Array.isArray(remote.backup?.resumes) ? remote.backup.resumes.length : 0;

      let syncedRevision = remote.revision || 0;
      let syncTimestamp = remote.updatedAt || new Date().toISOString();
      let feedbackMsg = 'Connected to MCP bridge';

      if (nextConfig.autoSync) {
        if (remoteCount === 0 && localCount > 0) {
          const pushed = await pushBridgeState(normalizedUrl, localBackup, { fetchImpl });
          if (attemptId !== connectAttemptId) return { ok: false, cancelled: true };
          syncedRevision = pushed.revision ?? syncedRevision;
          syncTimestamp = pushed.updatedAt || syncTimestamp;
          feedbackMsg = 'Connected — pushed browser resumes to MCP bridge';
        } else if (localCount === 0 && remoteCount > 0) {
          await applyLocalBackup?.(remote.backup, {
            revision: syncedRevision,
            updatedAt: syncTimestamp,
            source: 'connect',
          });
          feedbackMsg = 'Connected — loaded resumes from MCP bridge';
        } else if (localCount > 0 && remoteCount > 0) {
          const merged = mergeBridgeBackups(localBackup, remote.backup);
          const remoteNeedsUpdate =
            canonicalBackupSignature(merged) !== canonicalBackupSignature(remote.backup);
          const localNeedsUpdate =
            canonicalBackupSignature(merged) !== canonicalBackupSignature(localBackup);

          if (remoteNeedsUpdate) {
            const pushed = await pushBridgeState(normalizedUrl, merged, { fetchImpl });
            if (attemptId !== connectAttemptId) return { ok: false, cancelled: true };
            syncedRevision = pushed.revision ?? syncedRevision;
            syncTimestamp = pushed.updatedAt || syncTimestamp;
          }
          if (localNeedsUpdate) {
            await applyLocalBackup?.(merged, {
              revision: syncedRevision,
              updatedAt: syncTimestamp,
              source: 'connect-merge',
            });
          }
          feedbackMsg = remoteNeedsUpdate
            ? 'Connected — merged browser & MCP resumes'
            : 'Connected — synced with MCP bridge';
        }
      } else {
        feedbackMsg = 'Connected to MCP bridge (auto-sync paused)';
      }

      if (attemptId !== connectAttemptId) return { ok: false, cancelled: true };

      lastSyncedRevision = Math.max(lastSyncedRevision, syncedRevision);
      revision = syncedRevision;
      lastSyncAt = syncTimestamp;
      connected = true;

      unsubscribe = subscribeBridgeEvents(normalizedUrl, {
        EventSourceImpl,
        onConnected: (evt) => {
          if (attemptId !== connectAttemptId) return;
          connected = true;
          status = 'connected';
          error = null;
          const evtRev = typeof evt?.revision === 'number' ? evt.revision : 0;
          if (config.autoSync && evtRev > lastSyncedRevision && !pushInFlight) {
            void pullInternal({ source: 'sse', targetUrl: normalizedUrl });
          } else {
            emitState();
          }
        },
        onUpdate: (evt) => {
          if (attemptId !== connectAttemptId) return;
          handleSseUpdate(evt);
        },
        onError: () => {
          if (attemptId !== connectAttemptId) return;
          connected = false;
          status = 'error';
          error = `Bridge SSE error at ${normalizedUrl}. Ensure "npm run mcp:http" is running.`;
          emitState();
        },
      });

      status = 'connected';
      error = null;
      isSyncing = false;
      feedback = feedbackMsg;
      emitState();
      return { ok: true, revision: syncedRevision, feedback: feedbackMsg };
    } catch (err) {
      if (attemptId !== connectAttemptId) return { ok: false, cancelled: true };
      cleanupTransport();
      isSyncing = false;
      status = 'error';
      error = err?.message || 'Unable to connect to MCP bridge';
      emitState();
      return { ok: false, error };
    }
  };

  const disconnect = ({ disableConfig = true } = {}) => {
    connectAttemptId += 1;
    cleanupTransport();
    pushInFlight = false;
    deferredSseRevision = null;
    if (disableConfig) {
      config = saveBridgeConfig({ ...config, enabled: false }, storage);
    }
    status = 'disconnected';
    isSyncing = false;
    error = null;
    feedback = disableConfig ? 'Disconnected from MCP bridge' : null;
    emitState();
  };

  const toggleAutoSync = (nextValue) => {
    const nextAutoSync =
      typeof nextValue === 'boolean' ? nextValue : !config.autoSync;
    config = saveBridgeConfig({ ...config, autoSync: nextAutoSync }, storage);
    emitState();
    return config;
  };

  const scheduleAutoPush = () => {
    if (!connected || !config.enabled || !config.autoSync) return;
    clearPushTimer();
    pushDebounceTimer = setTimeout(() => {
      pushDebounceTimer = null;
      void push({ source: 'auto' });
    }, autoPushDebounceMs);
  };

  const pull = () => pullInternal({ source: 'manual' });

  const destroy = () => {
    disconnect({ disableConfig: false });
  };

  return {
    getState,
    connect,
    disconnect,
    push,
    pull,
    toggleAutoSync,
    scheduleAutoPush,
    handleSseUpdate,
    destroy,
  };
}
