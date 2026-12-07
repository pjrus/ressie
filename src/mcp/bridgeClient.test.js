import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BRIDGE_URL,
  BRIDGE_CONFIG_KEY,
  isLoopbackUrl,
  loadBridgeConfig,
  saveBridgeConfig,
  checkBridgeHealth,
  pullBridgeState,
  pushBridgeState,
  applyBridgeBackupToLocalStorage,
  subscribeBridgeEvents,
  mergeBridgeBackups,
  createBridgeSyncController,
} from './bridgeClient.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

class MockEventSource {
  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.closed = false;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type, data) {
    const event = typeof data === 'string' ? { data } : data;
    for (const fn of this.listeners.get(type) || []) {
      fn(event);
    }
  }
  close() {
    this.closed = true;
  }
}

describe('bridgeClient', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  it('validates loopback http URLs and rejects remote or non-http URLs', () => {
    assert.equal(isLoopbackUrl('http://127.0.0.1:3333'), true);
    assert.equal(isLoopbackUrl('http://localhost:3333'), true);
    assert.equal(isLoopbackUrl('http://[::1]:3333'), true);
    assert.equal(isLoopbackUrl('http://127.0.0.1:8080/'), true);

    assert.equal(isLoopbackUrl('https://127.0.0.1:3333'), false);
    assert.equal(isLoopbackUrl('https://example.com'), false);
    assert.equal(isLoopbackUrl('http://192.168.1.5:3333'), false);
    assert.equal(isLoopbackUrl('http://evil.localhost.attacker.com:3333'), false);
    assert.equal(isLoopbackUrl('file:///etc/passwd'), false);
    assert.equal(isLoopbackUrl('javascript:alert(1)'), false);
    assert.equal(isLoopbackUrl(''), false);
    assert.equal(isLoopbackUrl(null), false);
  });

  it('persists bridge config with opt-in disabled default and enforces loopback URLs', () => {
    const initial = loadBridgeConfig();
    assert.deepEqual(initial, {
      enabled: false,
      autoSync: true,
      url: DEFAULT_BRIDGE_URL,
    });

    const saved = saveBridgeConfig({
      enabled: true,
      autoSync: false,
      url: 'http://localhost:4444/',
    });
    assert.deepEqual(saved, {
      enabled: true,
      autoSync: false,
      url: 'http://localhost:4444',
    });
    assert.deepEqual(loadBridgeConfig(), saved);

    // Corrupted config falls back cleanly
    globalThis.localStorage.setItem(BRIDGE_CONFIG_KEY, '{bad-json');
    assert.equal(loadBridgeConfig().enabled, false);
    assert.equal(loadBridgeConfig().url, DEFAULT_BRIDGE_URL);

    // Non-loopback URL cannot be saved
    assert.throws(() => saveBridgeConfig({ enabled: true, url: 'https://example.com' }));
  });

  it('reconciles bridge backups into localStorage preserving IDs, timestamps, versions, and thumbnails', () => {
    // Seed existing local resumes (one will be updated, one will be deleted, thumbnail preserved)
    globalThis.localStorage.setItem(
      'ressie:resumes',
      JSON.stringify([
        {
          id: 'keep-1',
          name: 'Old Name',
          template: 'jakes',
          tags: ['old'],
          pinned: false,
          archived: false,
          createdAt: 1000,
          lastEditedAt: 1500,
          thumbnail: 'data:image/jpeg;base64,LOCAL_THUMB',
        },
        {
          id: 'delete-me',
          name: 'Deleted Resume',
          template: 'deedy',
          tags: [],
          pinned: false,
          archived: false,
          createdAt: 900,
          lastEditedAt: 950,
        },
      ])
    );
    globalThis.localStorage.setItem('ressie:resume:delete-me', JSON.stringify({ data: {}, settings: {} }));
    globalThis.localStorage.setItem('ressie:resume:delete-me:versions', JSON.stringify([{ versionId: 'v0' }]));

    const backup = {
      version: '1.0',
      exportedAt: '2026-12-07T03:00:00.000Z',
      resumes: [
        {
          metadata: {
            id: 'keep-1',
            name: 'Updated Name',
            template: 'harvard',
            tags: ['staff', 'backend'],
            pinned: true,
            archived: false,
            createdAt: 1000,
            lastEditedAt: 5000,
            // No thumbnail from MCP server
          },
          data: { header: { name: 'Ada' }, sections: [] },
          settings: { template: 'harvard', fontSize: '11' },
          versions: [
            { versionId: 'cp-1', timestamp: 4000, label: 'Manual CP', isManual: true, data: {}, settings: {} },
          ],
        },
        {
          metadata: {
            id: 'new-2',
            name: 'New From MCP',
            template: 'deedy',
            tags: [],
            pinned: false,
            archived: false,
            createdAt: 6000,
            lastEditedAt: 6000,
          },
          data: { header: { name: 'Grace' }, sections: [] },
          settings: { template: 'deedy' },
        },
      ],
    };

    const result = applyBridgeBackupToLocalStorage(backup);
    assert.equal(result.appliedCount, 2);
    assert.deepEqual(result.removedIds, ['delete-me']);

    const list = JSON.parse(globalThis.localStorage.getItem('ressie:resumes'));
    assert.equal(list.length, 2);
    assert.equal(list[0].id, 'keep-1');
    assert.equal(list[0].createdAt, 1000);
    assert.equal(list[0].lastEditedAt, 5000);
    assert.equal(list[0].thumbnail, 'data:image/jpeg;base64,LOCAL_THUMB');
    assert.equal(list[1].id, 'new-2');

    const loadedKeep = JSON.parse(globalThis.localStorage.getItem('ressie:resume:keep-1'));
    assert.equal(loadedKeep.data.header.name, 'Ada');
    assert.equal(loadedKeep.settings.template, 'harvard');

    const loadedVersions = JSON.parse(globalThis.localStorage.getItem('ressie:resume:keep-1:versions'));
    assert.equal(loadedVersions.length, 1);
    assert.equal(loadedVersions[0].versionId, 'cp-1');

    // Deleted resume keys were removed
    assert.equal(globalThis.localStorage.getItem('ressie:resume:delete-me'), null);
    assert.equal(globalThis.localStorage.getItem('ressie:resume:delete-me:versions'), null);

    // Invalid backup rejects without throwing corrupt writes
    assert.throws(() => applyBridgeBackupToLocalStorage({ bad: true }), /Invalid bridge backup/);
  });

  it('checks health, pulls state, and pushes state using mocked fetch', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/health')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, service: 'ressie-mcp', revision: 3 }),
        };
      }
      if (url.endsWith('/bridge/state') && init.method === 'GET') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            revision: 3,
            updatedAt: '2026-12-07T03:05:00.000Z',
            backup: {
              version: '1.0',
              exportedAt: '2026-12-07T03:05:00.000Z',
              resumes: [],
            },
          }),
        };
      }
      if (url.endsWith('/bridge/state') && init.method === 'PUT') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, revision: 4 }),
        };
      }
      return {
        ok: false,
        status: 500,
        statusText: 'Server Error',
        text: async () => 'Boom',
      };
    };

    const health = await checkBridgeHealth('http://127.0.0.1:3333', { fetchImpl });
    assert.equal(health.ok, true);

    const pulled = await pullBridgeState('http://127.0.0.1:3333/', { fetchImpl });
    assert.equal(pulled.revision, 3);
    assert.deepEqual(pulled.backup.resumes, []);

    const pushed = await pushBridgeState(
      'http://localhost:3333',
      { version: '1.0', exportedAt: '2026-12-07T03:05:00.000Z', resumes: [] },
      { fetchImpl }
    );
    assert.equal(pushed.revision, 4);
    assert.equal(calls.length, 3);

    await assert.rejects(() => checkBridgeHealth('https://evil.com', { fetchImpl }), /loopback/);
  });

  it('subscribes to SSE bridge events and closes cleanly on unsubscribe', () => {
    let instance = null;
    class CapturingES extends MockEventSource {
      constructor(url) {
        super(url);
        instance = this;
      }
    }

    const events = [];
    const unsubscribe = subscribeBridgeEvents('http://127.0.0.1:3333', {
      EventSourceImpl: CapturingES,
      onConnected: (data) => events.push({ kind: 'connected', data }),
      onUpdate: (data) => events.push({ kind: 'update', data }),
      onError: (err) => events.push({ kind: 'error', err }),
    });

    assert.equal(instance.url, 'http://127.0.0.1:3333/bridge/events');
    instance.emit('connected', JSON.stringify({ revision: 2 }));
    instance.emit('store_updated', JSON.stringify({ revision: 3 }));
    instance.emit('error', { message: 'transient' });

    assert.equal(events.length, 3);
    assert.deepEqual(events[0], { kind: 'connected', data: { revision: 2 } });
    assert.deepEqual(events[1], { kind: 'update', data: { revision: 3 } });

    unsubscribe();
    assert.equal(instance.closed, true);

    // Events emitted after unsubscribe are ignored
    instance.emit('store_updated', JSON.stringify({ revision: 4 }));
    assert.equal(events.length, 3);
  });

  it('merges local and remote backups non-destructively with thumbnail preservation and 20-version cap', () => {
    const mkResume = (id, name, lastEditedAt, { thumbnail, versions } = {}) => ({
      metadata: {
        id,
        name,
        template: 'jakes',
        tags: [],
        pinned: false,
        archived: false,
        createdAt: 100,
        lastEditedAt,
        ...(thumbnail ? { thumbnail } : {}),
      },
      data: { header: { name }, sections: [] },
      settings: { template: 'jakes' },
      ...(versions ? { versions } : {}),
    });

    const localVersions = Array.from({ length: 12 }, (_, i) => ({
      versionId: `v-${i + 1}`,
      timestamp: (i + 1) * 100,
      label: `Local ${i + 1}`,
      isManual: true,
    }));
    const remoteVersions = [
      { versionId: 'v-12', timestamp: 1200, label: 'Remote Shared 12', isManual: true },
      ...Array.from({ length: 11 }, (_, i) => ({
        versionId: `vr-${i + 1}`,
        timestamp: 2000 + i * 100,
        label: `Remote ${i + 1}`,
        isManual: false,
      })),
    ];

    const localBackup = {
      version: '1.0',
      exportedAt: '2026-01-01T00:00:00Z',
      resumes: [
        mkResume('local-only', 'Local Only', 500),
        mkResume('shared', 'Old Local Title', 1000, {
          thumbnail: 'data:image/jpeg;base64,LOCAL_THUMB',
          versions: localVersions,
        }),
      ],
    };

    const remoteBackup = {
      version: '1.0',
      exportedAt: '2026-01-02T00:00:00Z',
      resumes: [
        mkResume('shared', 'Newer Remote Title', 5000, {
          versions: remoteVersions,
        }),
        mkResume('remote-only', 'Remote Only', 3000),
      ],
    };

    const merged = mergeBridgeBackups(localBackup, remoteBackup);
    assert.deepEqual(
      merged.resumes.map((r) => r.metadata.id),
      ['local-only', 'shared', 'remote-only']
    );
    const shared = merged.resumes.find((r) => r.metadata.id === 'shared');
    assert.equal(shared.metadata.name, 'Newer Remote Title');
    assert.equal(shared.metadata.thumbnail, 'data:image/jpeg;base64,LOCAL_THUMB');
    // 12 + 12 - 1 shared v-12 = 23 unique -> capped at newest 20 sorted ascending
    assert.equal(shared.versions.length, 20);
    assert.equal(shared.versions[0].versionId, 'v-4');
    assert.equal(shared.versions[19].versionId, 'vr-11');
  });

  it('pre-validates backup entries atomically before mutating storage on partial failure', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      'ressie:resumes',
      JSON.stringify([{ id: 'keep-me', name: 'Safe Existing', template: 'jakes' }])
    );
    storage.setItem(
      'ressie:resume:keep-me',
      JSON.stringify({ data: { header: { name: 'Safe Existing' }, sections: [] }, settings: { template: 'jakes' } })
    );

    const badBackupWithDuplicate = {
      version: '1.0',
      exportedAt: '2026-01-01',
      resumes: [
        {
          metadata: { id: 'new-1', name: 'Valid First', template: 'jakes' },
          data: { header: { name: 'Valid First' }, sections: [] },
          settings: { template: 'jakes' },
        },
        {
          metadata: { id: 'new-1', name: 'Duplicate Second', template: 'jakes' },
          data: { header: { name: 'Duplicate Second' }, sections: [] },
          settings: { template: 'jakes' },
        },
      ],
    };

    assert.throws(
      () => applyBridgeBackupToLocalStorage(badBackupWithDuplicate, { storage }),
      /Duplicate resume ID/
    );
    assert.equal(storage.getItem('ressie:resume:new-1'), null);
    assert.deepEqual(JSON.parse(storage.getItem('ressie:resumes')).map((r) => r.id), ['keep-me']);
    assert.ok(storage.getItem('ressie:resume:keep-me'));
  });

  it('coordinates connect merge, SSE auto-sync gating, and push-in-flight revision deferral', async () => {
    const storage = createMemoryStorage();
    const states = [];
    const appliedBackups = [];
    let pushedPayloads = [];
    let pullCount = 0;

    let remoteState = {
      revision: 1,
      updatedAt: '2026-01-01T00:00:00Z',
      backup: {
        version: '1.0',
        exportedAt: '2026-01-01T00:00:00Z',
        resumes: [
          {
            metadata: { id: 'remote-r1', name: 'Remote CV', template: 'jakes', lastEditedAt: 200 },
            data: { header: { name: 'Remote' }, sections: [] },
            settings: { template: 'jakes' },
          },
        ],
      },
    };

    let deferredPutResolve = null;
    const localResume = {
      metadata: { id: 'local-r1', name: 'Local CV', template: 'harvard', lastEditedAt: 100 },
      data: { header: { name: 'Local' }, sections: [] },
      settings: { template: 'harvard' },
    };

    class FakeES {
      static instances = [];
      constructor(url) {
        this.url = url;
        this.listeners = new Map();
        FakeES.instances.push(this);
      }
      addEventListener(type, fn) {
        this.listeners.set(type, fn);
      }
      removeEventListener(type) {
        this.listeners.delete(type);
      }
      emit(type, payload) {
        this.listeners.get(type)?.({ data: payload ? JSON.stringify(payload) : undefined });
      }
      close() {}
    }

    const fetchImpl = async (url, init = {}) => {
      if (url.endsWith('/health')) {
        return { ok: true, json: async () => ({ status: 'ok' }) };
      }
      if (url.endsWith('/bridge/state') && init.method === 'GET') {
        pullCount += 1;
        return { ok: true, json: async () => remoteState };
      }
      if (url.endsWith('/bridge/state') && init.method === 'PUT') {
        const body = JSON.parse(init.body);
        pushedPayloads.push(body);
        if (deferredPutResolve === 'WAIT') {
          return new Promise((resolve) => {
            deferredPutResolve = (resPayload) =>
              resolve({ ok: true, json: async () => resPayload });
          });
        }
        remoteState = {
          revision: remoteState.revision + 1,
          updatedAt: '2026-01-02T00:00:00Z',
          backup: body,
        };
        return { ok: true, json: async () => ({ revision: remoteState.revision }) };
      }
      throw new Error(`Unexpected fetch: ${init.method} ${url}`);
    };

    const controller = createBridgeSyncController({
      storage,
      loadLocalBackup: () => ({
        version: '1.0',
        exportedAt: '2026-01-01T00:00:00Z',
        resumes: [localResume],
      }),
      applyLocalBackup: (backup) => appliedBackups.push(backup),
      onStateChange: (s) => states.push(s),
      fetchImpl,
      EventSourceImpl: FakeES,
    });

    // 1. Connect merges local + remote without losing either
    const connectRes = await controller.connect('http://127.0.0.1:3333');
    assert.equal(connectRes.ok, true);
    assert.equal(connectRes.revision, 2);
    assert.equal(pushedPayloads.length, 1);
    assert.deepEqual(
      pushedPayloads[0].resumes.map((r) => r.metadata.id),
      ['local-r1', 'remote-r1']
    );
    assert.deepEqual(
      appliedBackups[0].resumes.map((r) => r.metadata.id),
      ['local-r1', 'remote-r1']
    );

    const es = FakeES.instances[0];
    es.emit('connected', { revision: 2 });

    // 2. While push() is in-flight (returning rev 3), an SSE store_updated at rev 5
    //    must wait until push completes, then trigger a deferred pull.
    const pullsBeforeInFlight = pullCount;
    deferredPutResolve = 'WAIT';
    const pushPromise = controller.push({
      source: 'manual',
      backupOverride: {
        version: '1.0',
        exportedAt: '2026-01-02T00:00:00Z',
        resumes: [localResume],
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    es.emit('store_updated', { revision: 5 });
    assert.equal(pullCount, pullsBeforeInFlight, 'Must not pull while PUT is in flight');

    remoteState = {
      ...remoteState,
      revision: 5,
    };
    deferredPutResolve({ revision: 3 });
    await pushPromise;
    assert.equal(pullCount, pullsBeforeInFlight + 1);
    assert.equal(controller.getState().revision, 5);

    // 3. When autoSync is disabled, SSE updates revision without pulling
    controller.toggleAutoSync(false);
    es.emit('store_updated', { revision: 7 });
    assert.equal(pullCount, pullsBeforeInFlight + 1);
    assert.equal(controller.getState().revision, 7);

    controller.destroy();
  });
});
