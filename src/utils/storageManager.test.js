import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createResume,
  loadResume,
  loadResumesList,
  saveResume,
  deleteResume,
  validateResumeJSON,
  importResumeJSON,
  exportFullBackup,
  importFullBackup,
} from './storageManager.js';
import { saveVersion, loadVersions } from './versionManager.js';
import { defaultResumeData, defaultSettings } from '../data/defaultData.js';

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

describe('storageManager', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  it('creates, saves, updates template metadata, and deletes resume with its versions', () => {
    const created = createResume('Software Eng', 'jakes', defaultResumeData, defaultSettings);
    assert.equal(loadResumesList().length, 1);

    saveVersion(created.id, created.data, created.settings, 'Checkpoint 1', true);
    assert.equal(loadVersions(created.id).length, 1);

    saveResume(created.id, { ...created.data, header: { name: 'Ada' } }, { ...created.settings, template: 'harvard' });
    assert.equal(loadResume(created.id).data.header.name, 'Ada');
    assert.equal(loadResumesList()[0].template, 'harvard');

    deleteResume(created.id);
    assert.equal(loadResumesList().length, 0);
    assert.equal(loadResume(created.id), null);
    assert.deepEqual(loadVersions(created.id), []);
  });

  it('validates single and backup JSON payloads', () => {
    assert.equal(validateResumeJSON(null, 'single').isValid, false);
    assert.equal(
      validateResumeJSON(
        {
          metadata: { name: 'CV', template: 'invalid-tpl' },
          data: { header: {}, sections: [] },
          settings: { template: 'invalid-tpl' },
        },
        'single'
      ).isValid,
      false
    );

    assert.equal(
      validateResumeJSON(
        {
          metadata: { name: 'CV', template: 'jakes' },
          data: { header: {}, sections: [] },
          settings: { template: 'jakes' },
        },
        'single'
      ).isValid,
      true
    );

    assert.equal(
      validateResumeJSON({ version: '1.0', exportedAt: '2026-01-01', resumes: [] }, 'backup').isValid,
      true
    );
  });

  it('round-trips a full backup including version history', () => {
    const r1 = createResume('CV One', 'jakes', defaultResumeData, defaultSettings);
    saveVersion(r1.id, r1.data, r1.settings, 'Before interview', true);

    const backupJson = exportFullBackup();
    assert.ok(backupJson);

    // Wipe storage and restore from backup
    globalThis.localStorage.clear();
    assert.equal(loadResumesList().length, 0);

    const result = importFullBackup(JSON.parse(backupJson));
    assert.equal(result.success, true);
    assert.equal(result.importedCount, 1);

    const list = loadResumesList();
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'CV One');
    const restoredVersions = loadVersions(list[0].id);
    assert.equal(restoredVersions.length, 1);
    assert.equal(restoredVersions[0].label, 'Before interview');
  });

  it('rejects invalid single resume import without corrupting storage', () => {
    const id = importResumeJSON({ metadata: { name: 'Bad' } });
    assert.equal(id, null);
    assert.equal(loadResumesList().length, 0);
  });

  it('rejects backup payloads containing malformed nested resumes', () => {
    const badMissingFields = validateResumeJSON(
      {
        version: '1.0',
        exportedAt: '2026-01-01',
        resumes: [{ metadata: { id: 'r1', name: 'Broken', template: 'jakes' } }],
      },
      'backup'
    );
    assert.equal(badMissingFields.isValid, false);
    assert.ok(badMissingFields.errors.length > 0);

    const badTemplate = validateResumeJSON(
      {
        version: '1.0',
        exportedAt: '2026-01-01',
        resumes: [
          {
            metadata: { id: 'r1', name: 'Bad Tpl', template: 'unknown-tpl' },
            data: { header: {}, sections: [] },
            settings: { template: 'unknown-tpl' },
          },
        ],
      },
      'backup'
    );
    assert.equal(badTemplate.isValid, false);
  });
});
