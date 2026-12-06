import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  saveVersion,
  loadVersions,
  restoreVersion,
  deleteVersion,
  renameVersion,
  hasContentChanged,
  clearVersions,
} from './versionManager.js';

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

const sampleData = () => ({
  header: { name: 'Ada Lovelace', email: 'ada@example.com' },
  experience: [{ id: '1', company: 'Analytical Engine' }],
});

const sampleSettings = () => ({
  template: 'jakes',
  sectionOrder: ['experience'],
});

describe('versionManager', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  it('saves versions with deep cloning and default/custom labels', () => {
    const data = sampleData();
    const settings = sampleSettings();

    const v1 = saveVersion('r1', data, settings, '  Initial draft  ', true);
    assert.ok(v1.versionId);
    assert.equal(v1.label, 'Initial draft');
    assert.equal(v1.isManual, true);

    // Mutating original objects must not affect stored snapshot
    data.header.name = 'Mutated';
    settings.template = 'deedy';

    const v2 = saveVersion('r1', data, settings, '', false);
    assert.equal(v2.isManual, false);
    assert.match(v2.label, /^Auto-save /);

    const loaded = loadVersions('r1');
    assert.equal(loaded.length, 2);
    assert.equal(loaded[0].data.header.name, 'Ada Lovelace');
    assert.equal(loaded[0].settings.template, 'jakes');
    assert.equal(loaded[1].data.header.name, 'Mutated');
  });

  it('prunes history to the 20 most recent versions on save', () => {
    for (let i = 1; i <= 25; i++) {
      saveVersion('r1', { n: i }, sampleSettings(), `v${i}`, false);
    }

    const loaded = loadVersions('r1');
    assert.equal(loaded.length, 20);
    assert.equal(loaded[0].label, 'v6');
    assert.equal(loaded[19].label, 'v25');
  });

  it('detects content changes against the latest version', () => {
    const data = sampleData();
    const settings = sampleSettings();

    assert.equal(hasContentChanged('r1', data, settings), true);

    saveVersion('r1', data, settings, 'v1', false);
    assert.equal(hasContentChanged('r1', data, settings), false);

    assert.equal(
      hasContentChanged('r1', { ...data, header: { ...data.header, name: 'Grace' } }, settings),
      true
    );
    assert.equal(
      hasContentChanged('r1', data, { ...settings, template: 'harvard' }),
      true
    );
  });

  it('restores a deep-cloned version and returns null for missing IDs', () => {
    const v1 = saveVersion('r1', sampleData(), sampleSettings(), 'v1', true);
    const restored = restoreVersion('r1', v1.versionId);

    assert.deepEqual(restored.data, sampleData());
    assert.deepEqual(restored.settings, sampleSettings());

    // Mutating restored result must not affect stored version
    restored.data.header.name = 'Changed';
    assert.equal(loadVersions('r1')[0].data.header.name, 'Ada Lovelace');

    assert.equal(restoreVersion('r1', 'nonexistent'), null);
  });

  it('renames an existing version and rejects blank or unknown IDs', () => {
    const v1 = saveVersion('r1', sampleData(), sampleSettings(), 'Old', false);

    const updated = renameVersion('r1', v1.versionId, '  Final for Stripe  ');
    assert.equal(updated.label, 'Final for Stripe');
    assert.equal(loadVersions('r1')[0].label, 'Final for Stripe');

    assert.equal(renameVersion('r1', v1.versionId, '   '), null);
    assert.equal(renameVersion('r1', 'missing', 'New Name'), null);
  });

  it('deletes a specific version and clears all versions', () => {
    const v1 = saveVersion('r1', sampleData(), sampleSettings(), 'v1', false);
    const v2 = saveVersion('r1', sampleData(), sampleSettings(), 'v2', true);

    deleteVersion('r1', v1.versionId);
    const remaining = loadVersions('r1');
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].versionId, v2.versionId);

    clearVersions('r1');
    assert.deepEqual(loadVersions('r1'), []);
  });

  it('migrates legacy storage key on load and handles corrupted JSON', () => {
    const legacy = [{ versionId: 'old1', timestamp: 1, data: {}, settings: {}, label: 'Legacy', isManual: true }];
    globalThis.localStorage.setItem('texResumeApp:resume:r2:versions', JSON.stringify(legacy));

    const loaded = loadVersions('r2');
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].versionId, 'old1');
    assert.ok(globalThis.localStorage.getItem('ressie:resume:r2:versions'));

    globalThis.localStorage.setItem('ressie:resume:bad:versions', '{not-json');
    assert.deepEqual(loadVersions('bad'), []);
  });
});
