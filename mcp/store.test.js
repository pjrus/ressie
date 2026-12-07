import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  RessieStore,
  MAX_VERSIONS,
  StoreNotFoundError,
  StoreValidationError,
} from './store.js';

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ressie-store-test-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

describe('RessieStore', () => {
  it('persists atomically to disk and reloads identically across instances', async () => {
    await withTempDir(async (dir) => {
      const filePath = path.join(dir, 'nested', 'resumes.json');
      const store1 = new RessieStore({ filePath });
      await store1.load();
      assert.equal(store1.revision, 0);
      assert.equal(store1.listResumes({ filter: 'all' }).length, 0);

      const created = await store1.createResume({
        name: 'Staff SWE',
        template: 'deedy',
        tags: ['backend', 'distributed', 'backend'],
        data: {
          header: { name: 'Ada Lovelace', email: 'ada@example.com' },
          sections: [
            {
              type: 'experience',
              title: 'Experience',
              entries: [
                {
                  role: 'Principal Engineer',
                  company: 'Analytical Engine Co',
                  location: 'London',
                  dateRange: { startMonth: 'Jan', startYear: '2022', present: true },
                  bullets: ['Built difference engine runtime'],
                },
              ],
            },
          ],
        },
      });

      assert.equal(store1.revision, 1);
      assert.deepEqual(created.metadata.tags, ['backend', 'distributed']);
      assert.equal(created.settings.template, 'deedy');

      // Verify no leftover temp files exist
      const files = await fs.readdir(path.dirname(filePath));
      assert.deepEqual(files, ['resumes.json']);

      const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
      assert.equal(raw.version, '1.0');
      assert.ok(raw.exportedAt);
      assert.equal(raw.resumes.length, 1);

      const store2 = new RessieStore({ filePath });
      await store2.load();
      const reloaded = store2.getResume(created.metadata.id);
      assert.equal(reloaded.metadata.name, 'Staff SWE');
      assert.equal(reloaded.data.header.name, 'Ada Lovelace');
      assert.equal(reloaded.data.sections[0].entries[0].company, 'Analytical Engine Co');
    });
  });

  it('serializes concurrent writes with monotonic revisions', async () => {
    await withTempDir(async (dir) => {
      const filePath = path.join(dir, 'resumes.json');
      const store = new RessieStore({ filePath });
      await store.load();

      const seenRevisions = [];
      const unsubscribe = store.subscribe((ev) => seenRevisions.push(ev.revision));

      const results = await Promise.all(
        Array.from({ length: 8 }, (_, idx) =>
          store.createResume({ name: `Concurrent ${idx}`, template: 'jakes' })
        )
      );

      unsubscribe();
      assert.equal(results.length, 8);
      assert.equal(store.revision, 8);
      assert.deepEqual(seenRevisions, [1, 2, 3, 4, 5, 6, 7, 8]);
      assert.equal(store.listResumes({ filter: 'all' }).length, 8);

      const reloaded = new RessieStore({ filePath });
      await reloaded.load();
      assert.equal(reloaded.listResumes({ filter: 'all' }).length, 8);
    });
  });

  it('supports full CRUD for metadata, header, settings, sections, entries, duplicate, and archive/delete', async () => {
    const store = new RessieStore({ filePath: null });
    const events = [];
    const unsub = store.subscribe((ev) => events.push(ev));

    const r1 = await store.createResume({ name: 'Alpha', template: 'jakes', tags: ['ml'] });
    const id = r1.metadata.id;

    await store.updateResumeMeta(id, { pinned: true, tags: ['ml', 'infra'] });
    await store.updateHeader(id, { name: 'Grace Hopper', email: 'grace@navy.mil' });
    const afterSettings = await store.updateSettings(
      id,
      { template: 'harvard', marginTop: '0.7' },
      { applyDefaults: true }
    );
    assert.equal(afterSettings.settings.template, 'harvard');
    assert.equal(afterSettings.settings.marginTop, '0.7');
    assert.equal(afterSettings.settings.marginBottom, '0.6');
    assert.equal(afterSettings.metadata.template, 'harvard');

    const addedSec = await store.manageSection(id, {
      action: 'add',
      type: 'skills',
      title: 'Core Skills',
      entries: [{ label: 'Languages', value: 'COBOL, C' }],
    });
    const sec1Id = addedSec.section.id;

    const addedSec2 = await store.manageSection(id, {
      action: 'add',
      type: 'experience',
      title: 'Work',
    });
    const sec2Id = addedSec2.section.id;

    await store.manageSection(id, {
      action: 'update',
      sectionId: sec1Id,
      title: 'Technical Skills',
    });

    const addedEntry = await store.manageEntry(id, {
      action: 'add',
      sectionId: sec2Id,
      entry: {
        role: 'Compiler Architect',
        company: 'Eckert-Mauchly',
        bullets: ['Built A-0 linker'],
      },
    });
    const entryId = addedEntry.entry.id;

    await store.manageEntry(id, {
      action: 'update',
      sectionId: sec2Id,
      entryId,
      entry: { location: 'Philadelphia, PA' },
    });

    let current = store.getResume(id);
    assert.equal(current.data.sections[1].entries[1].location, 'Philadelphia, PA');

    await store.manageEntry(id, {
      action: 'remove',
      sectionId: sec2Id,
      entryId: current.data.sections[1].entries[0].id,
    });

    await store.manageSection(id, {
      action: 'reorder',
      sectionIds: [sec2Id, sec1Id],
    });
    current = store.getResume(id);
    assert.deepEqual(
      current.data.sections.map((s) => s.id),
      [sec2Id, sec1Id]
    );

    await store.manageSection(id, { action: 'remove', sectionId: sec1Id });
    assert.equal(store.getResume(id).data.sections.length, 1);

    const copy = await store.duplicateResume(id, { name: 'Alpha Copy' });
    assert.notEqual(copy.metadata.id, id);
    assert.equal(copy.metadata.pinned, false);
    assert.equal(copy.data.header.name, 'Grace Hopper');

    // Filtering & sorting
    assert.equal(store.listResumes({ tag: 'infra' }).length, 2);
    assert.equal(store.listResumes({ query: 'alpha copy' }).length, 1);
    assert.equal(store.listResumes({ sortBy: 'name' })[0].id, id); // pinned first

    // Soft delete (archive)
    const archived = await store.deleteResume(copy.metadata.id);
    assert.equal(archived.action, 'archived');
    assert.equal(store.listResumes({ filter: 'active' }).length, 1);
    assert.equal(store.listResumes({ filter: 'archived' }).length, 1);

    // Hard delete
    const deleted = await store.deleteResume(copy.metadata.id, { permanent: true });
    assert.equal(deleted.action, 'deleted');
    assert.equal(store.listResumes({ filter: 'all' }).length, 1);
    assert.throws(() => store.getResume(copy.metadata.id), StoreNotFoundError);

    unsub();
    assert.ok(events.some((e) => e.kind === 'archived'));
    assert.ok(events.some((e) => e.kind === 'deleted'));
  });

  it('auto-saves safety checkpoint on replaceResumeContent and prunes versions to MAX_VERSIONS (20)', async () => {
    const store = new RessieStore({ filePath: null });
    const created = await store.createResume({
      name: 'Versioned',
      data: { header: { name: 'Original Name' }, sections: [] },
    });
    const id = created.metadata.id;

    const replaced = await store.replaceResumeContent(id, {
      data: { header: { name: 'Updated Name' }, sections: [] },
    });
    assert.ok(replaced.safetyCheckpoint);
    assert.equal(replaced.safetyCheckpoint.label, 'Before MCP bulk update');
    assert.equal(replaced.safetyCheckpoint.isManual, false);
    assert.equal(replaced.resume.data.header.name, 'Updated Name');

    // Skip safety checkpoint option
    const skipped = await store.replaceResumeContent(id, {
      data: { header: { name: 'Second Update' }, sections: [] },
      skipSafetyCheckpoint: true,
    });
    assert.equal(skipped.safetyCheckpoint, null);
    assert.equal(store.listVersions(id).length, 1);

    // Restore safety checkpoint
    await store.restoreCheckpoint(id, replaced.safetyCheckpoint.versionId);
    assert.equal(store.getResume(id).data.header.name, 'Original Name');

    // Rename & delete checkpoint
    const renamed = await store.renameCheckpoint(id, replaced.safetyCheckpoint.versionId, 'Baseline v1');
    assert.equal(renamed.label, 'Baseline v1');

    // Save 24 more checkpoints -> total pruned to MAX_VERSIONS (20)
    for (let i = 1; i <= 24; i++) {
      await store.saveCheckpoint(id, `cp-${i}`, true);
    }
    const versions = store.listVersions(id);
    assert.equal(versions.length, MAX_VERSIONS);
    assert.equal(versions[0].label, 'cp-5');
    assert.equal(versions[versions.length - 1].label, 'cp-24');

    await store.deleteCheckpoint(id, versions[0].versionId);
    assert.equal(store.listVersions(id).length, MAX_VERSIONS - 1);
  });

  it('exports/imports single resumes and backups, and validates IDs and payloads', async () => {
    const store = new RessieStore({ filePath: null });
    const r = await store.createResume({ name: 'Export Me', template: 'awesomecv' });
    await store.saveCheckpoint(r.metadata.id, 'v1', true);

    const singleExport = store.exportResume(r.metadata.id);
    const imported = await store.importResume(singleExport);
    assert.notEqual(imported.metadata.id, r.metadata.id);
    assert.equal(imported.versions.length, 1);

    const backup = store.exportBackup();
    assert.equal(backup.version, '1.0');
    assert.equal(backup.resumes.length, 2);

    const store2 = new RessieStore({ filePath: null });
    const mergeRes = await store2.importBackup(backup, { skipVersions: true });
    assert.equal(mergeRes.success, true);
    assert.equal(mergeRes.importedCount, 2);
    assert.equal(store2.getResume(mergeRes.importedIds[0]).versions.length, 0);

    await store2.replaceFromBackup(backup);
    assert.equal(store2.listResumes({ filter: 'all' }).length, 2);
    assert.ok(store2.getResume(r.metadata.id));

    // Reject path traversal & invalid IDs
    for (const badId of ['', '../etc/passwd', 'has spaces', 'a/b', 'x'.repeat(65)]) {
      assert.throws(() => store.getResume(badId), StoreValidationError);
    }

    // Reject invalid template and malformed backup
    await assert.rejects(
      () => store.createResume({ name: 'Bad', template: 'nonexistent' }),
      StoreValidationError
    );
    await assert.rejects(
      () => store.replaceFromBackup({ version: '1.0', exportedAt: 'now', resumes: [{ metadata: { id: '../bad', name: 'X', template: 'jakes' }, data: { header: {}, sections: [] }, settings: { template: 'jakes' } }] }),
      StoreValidationError
    );
  });

  it('creates a "Before restore" safety checkpoint when restoring a differing checkpoint', async () => {
    const store = new RessieStore({ filePath: null });
    const created = await store.createResume({
      name: 'Safety Restore Test',
      template: 'jakes',
      data: { header: { name: 'V1 Author' }, sections: [] },
    });
    const id = created.metadata.id;
    const cp = await store.saveCheckpoint(id, 'V1 Checkpoint', true);
    await store.updateHeader(id, { name: 'V2 Unsaved Edits' });

    await store.restoreCheckpoint(id, cp.versionId);
    assert.equal(store.getResume(id).data.header.name, 'V1 Author');
    const versions = store.listVersions(id);
    const safety = versions.find((v) => v.label === 'Before restore' && v.isManual === false);
    assert.ok(safety);
    assert.equal(safety.data.header.name, 'V2 Unsaved Edits');
  });

  it('reloads external disk writes across two stores sharing a file and reports store.size', async () => {
    await withTempDir(async (dir) => {
      const filePath = path.join(dir, 'shared-resumes.json');
      const storeA = new RessieStore({ filePath });
      const storeB = new RessieStore({ filePath });
      await storeA.load();
      await storeB.load();
      assert.equal(storeA.size, 0);
      assert.equal(storeB.size, 0);

      // storeA creates resume 1
      const r1 = await storeA.createResume({ name: 'From Store A', template: 'jakes' });
      assert.equal(storeA.size, 1);

      // storeB refreshes from disk and mutates -> does not clobber r1
      const refreshedEvents = [];
      const unsub = storeB.subscribe((ev) => refreshedEvents.push(ev.kind));
      const changed = await storeB.refreshFromDisk({ emitIfChanged: true });
      unsub();
      assert.equal(changed.changed, true);
      assert.ok(refreshedEvents.includes('external_change'));
      assert.equal(storeB.size, 1);
      assert.equal(storeB.getResume(r1.metadata.id).metadata.name, 'From Store A');

      // Concurrent/sequential write on storeB while storeA writes next -> neither lost
      const r2 = await storeB.createResume({ name: 'From Store B', template: 'harvard' });
      const r3 = await storeA.createResume({ name: 'Second From A', template: 'deedy' });
      assert.equal(storeA.size, 3);
      assert.ok(storeA.getResume(r2.metadata.id));

      await storeB.refreshFromDisk();
      assert.equal(storeB.size, 3);
      assert.ok(storeB.getResume(r1.metadata.id));
      assert.ok(storeB.getResume(r3.metadata.id));
    });
  });
});
