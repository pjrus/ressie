import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEBMCP_TOOL_SPECS,
  detectWebMcpTarget,
  registerRessieWebMcpTools,
  createRessieBrowserController,
} from './webMcp.js';
import {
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
} from '../data/resumeOperations.js';
import { buildResumeLaTeX } from '../latex/templates.js';

function createMockController() {
  const resumes = new Map([
    [
      'r1',
      {
        metadata: {
          id: 'r1',
          name: 'Staff SWE Resume',
          template: 'jakes',
          tags: ['backend', 'systems'],
          pinned: true,
          archived: false,
          createdAt: 1000,
          lastEditedAt: 2000,
          thumbnail: 'data:image/jpeg;base64,HUGE_THUMBNAIL_DATA',
        },
        data: normalizeResumeData({
          header: { name: 'Ada Lovelace', email: 'ada@example.com' },
          sections: [
            {
              id: 'sec-exp',
              type: 'experience',
              title: 'Experience',
              entries: [
                {
                  id: 'ent-1',
                  role: 'Mathematician',
                  company: 'Analytical Engine',
                  location: 'London',
                  dateRange: { startMonth: 'Jan', startYear: '1842', present: true },
                  bullets: ['Authored first algorithm'],
                },
              ],
            },
          ],
        }),
        settings: normalizeSettings({ template: 'jakes', fontSize: '11' }, 'jakes'),
        versions: [],
      },
    ],
    [
      'r2',
      {
        metadata: {
          id: 'r2',
          name: 'Archived Draft',
          template: 'harvard',
          tags: ['legacy'],
          pinned: false,
          archived: true,
          createdAt: 500,
          lastEditedAt: 600,
        },
        data: normalizeResumeData({ header: { name: 'Grace Hopper' }, sections: [] }),
        settings: normalizeSettings({ template: 'harvard' }, 'harvard'),
        versions: [],
      },
    ],
  ]);

  const state = {
    view: 'editor',
    activeResumeId: 'r1',
  };

  let seq = 2;
  let refreshCount = 0;

  const listMetadata = () => Array.from(resumes.values()).map((r) => ({ ...r.metadata }));

  return {
    getRefreshCount: () => refreshCount,
    async refreshFromStorage() {
      refreshCount += 1;
      return listMetadata();
    },
    getState() {
      const active = state.activeResumeId ? resumes.get(state.activeResumeId) : null;
      return {
        view: state.view,
        activeResumeId: state.view === 'editor' ? state.activeResumeId : null,
        resumeData: active ? active.data : null,
        settings: active ? active.settings : null,
        resumesList: listMetadata(),
        versions: active ? active.versions : [],
      };
    },
    getResume(id) {
      return resumes.get(id) || null;
    },
    openResume(id) {
      const target = resumes.get(id);
      if (!target) return null;
      state.view = 'editor';
      state.activeResumeId = id;
      return {
        view: 'editor',
        activeResumeId: id,
        metadata: target.metadata,
        data: target.data,
        settings: target.settings,
      };
    },
    createResume({ name, template = 'jakes', openInEditor = true, data, settings } = {}) {
      const id = `r${++seq}`;
      const record = {
        metadata: {
          id,
          name: name || `Resume ${seq}`,
          template,
          tags: [],
          pinned: false,
          archived: false,
          createdAt: 3000,
          lastEditedAt: 3000,
        },
        data: normalizeResumeData(data || {}),
        settings: normalizeSettings({ ...(settings || {}), template }, template),
        versions: [],
      };
      resumes.set(id, record);
      if (openInEditor) {
        state.view = 'editor';
        state.activeResumeId = id;
      }
      return {
        id,
        view: state.view,
        metadata: record.metadata,
        data: record.data,
        settings: record.settings,
      };
    },
    updateHeader(patch) {
      const active = resumes.get(state.activeResumeId);
      active.data = patchHeader(active.data, patch);
      return { activeResumeId: state.activeResumeId, header: active.data.header };
    },
    manageSection({ action, sectionId, type, title, entries, index, sectionIds }) {
      const active = resumes.get(state.activeResumeId);
      let section = null;
      let removed = null;
      if (action === 'add') {
        const res = addSectionToData(active.data, { type, title, entries, index });
        active.data = res.data;
        section = res.section;
      } else if (action === 'update') {
        const res = updateSectionInData(active.data, sectionId, { title, entries });
        active.data = res.data;
        section = res.section;
      } else if (action === 'remove') {
        const res = removeSectionFromData(active.data, sectionId);
        active.data = res.data;
        removed = res.removed;
      } else if (action === 'reorder') {
        active.data = reorderSectionsInData(active.data, sectionIds);
      }
      return {
        activeResumeId: state.activeResumeId,
        section,
        removed,
        sections: active.data.sections,
      };
    },
    manageEntry({ action, sectionId, entryId, entry, index }) {
      const active = resumes.get(state.activeResumeId);
      let res;
      if (action === 'add') {
        res = addEntryToSection(active.data, sectionId, entry, index);
      } else if (action === 'update') {
        res = updateEntryInSection(active.data, sectionId, entryId, entry);
      } else if (action === 'remove') {
        res = removeEntryFromSection(active.data, sectionId, entryId);
      }
      active.data = res.data;
      return {
        activeResumeId: state.activeResumeId,
        entry: res.entry ?? null,
        removed: res.removed ?? null,
        section: res.section,
      };
    },
    updateSettings(patch, { applyDefaults } = {}) {
      const active = resumes.get(state.activeResumeId);
      active.settings = applySettingsPatch(active.settings, patch, { applyDefaults });
      active.metadata.template = active.settings.template;
      return { activeResumeId: state.activeResumeId, settings: active.settings };
    },
    saveCheckpoint(label) {
      const active = resumes.get(state.activeResumeId);
      const version = {
        versionId: `v-${active.versions.length + 1}`,
        timestamp: Date.now(),
        label: label || 'Checkpoint',
        isManual: true,
      };
      active.versions.push(version);
      return { activeResumeId: state.activeResumeId, version };
    },
    generateLatex({ resumeId, template } = {}) {
      const id = resumeId || state.activeResumeId;
      const target = resumes.get(id);
      const cfg = template ? { ...target.settings, template } : target.settings;
      return {
        resumeId: id,
        template: cfg.template,
        latex: buildResumeLaTeX(target.data, cfg),
      };
    },
    setDashboardView() {
      state.view = 'dashboard';
    },
  };
}

describe('webMcp', () => {
  it('detects document.modelContext first, falls back to navigator.modelContext, and handles unsupported browsers', () => {
    const docCtx = { registerTool() {} };
    const navCtx = { registerTool() {} };

    assert.deepEqual(
      detectWebMcpTarget({ modelContext: docCtx }, { modelContext: navCtx }),
      { supported: true, apiSource: 'document.modelContext', target: docCtx }
    );

    assert.deepEqual(
      detectWebMcpTarget({}, { modelContext: navCtx }),
      { supported: true, apiSource: 'navigator.modelContext', target: navCtx }
    );

    assert.deepEqual(detectWebMcpTarget(null, null), {
      supported: false,
      apiSource: null,
      target: null,
    });
  });

  it('returns a clean no-op when WebMCP is unsupported', () => {
    const controller = createMockController();
    const reg = registerRessieWebMcpTools(controller, { doc: {}, nav: {} });
    assert.equal(reg.supported, false);
    assert.equal(reg.apiSource, null);
    assert.deepEqual(reg.registeredTools, []);
    assert.doesNotThrow(() => reg.unregister());
  });

  it('registers all 10 tools with AbortSignal, avoids deprecated methods, and cleans up on unregister', () => {
    const registered = [];
    const signals = [];
    let handleCleanupCalls = 0;

    const modelContext = {
      provideContext() {
        throw new Error('provideContext must never be called');
      },
      clearContext() {
        throw new Error('clearContext must never be called');
      },
      registerTool(tool, options) {
        registered.push(tool);
        signals.push(options?.signal);
        return () => {
          handleCleanupCalls += 1;
        };
      },
    };

    const controller = createMockController();
    const reg = registerRessieWebMcpTools(controller, {
      doc: { modelContext },
      nav: {},
    });

    assert.equal(reg.supported, true);
    assert.equal(reg.apiSource, 'document.modelContext');
    assert.equal(reg.registeredTools.length, 10);
    assert.deepEqual(
      reg.registeredTools,
      WEBMCP_TOOL_SPECS.map((s) => s.name)
    );
    assert.ok(signals.every((s) => s && s.aborted === false));

    reg.unregister();
    assert.ok(signals.every((s) => s.aborted === true));
    assert.equal(handleCleanupCalls, 10);

    // Calling unregister twice is idempotent
    reg.unregister();
    assert.equal(handleCleanupCalls, 10);
  });

  it('supports navigator.modelContext fallback during registration', () => {
    const registeredNames = [];
    const nav = {
      modelContext: {
        registerTool(tool) {
          registeredNames.push(tool.name);
        },
      },
    };
    const reg = registerRessieWebMcpTools(createMockController(), { doc: {}, nav });
    assert.equal(reg.supported, true);
    assert.equal(reg.apiSource, 'navigator.modelContext');
    assert.equal(registeredNames.length, 10);
    reg.unregister();
  });

  it('executes all 10 tools against the controller and returns standard WebMCP payloads', async () => {
    const toolMap = new Map();
    const doc = {
      modelContext: {
        registerTool(tool) {
          toolMap.set(tool.name, tool);
        },
      },
    };
    const controller = createMockController();
    registerRessieWebMcpTools(controller, { doc, nav: {} });

    // 1. ressie_list_resumes
    const listRes = await toolMap.get('ressie_list_resumes').execute({ search: 'staff' });
    assert.equal(listRes.isError, undefined);
    assert.equal(listRes.structuredContent.count, 1);
    assert.equal(listRes.structuredContent.resumes[0].id, 'r1');
    assert.equal(listRes.structuredContent.resumes[0].hasThumbnail, true);
    assert.equal(listRes.structuredContent.resumes[0].thumbnail, undefined);
    assert.deepEqual(JSON.parse(listRes.content[0].text), listRes.structuredContent);

    const listAllRes = await toolMap.get('ressie_list_resumes').execute({ includeArchived: true });
    assert.equal(listAllRes.structuredContent.count, 2);

    // 2. ressie_get_active_resume
    const activeRes = await toolMap.get('ressie_get_active_resume').execute({});
    assert.equal(activeRes.structuredContent.resumeId, 'r1');
    assert.equal(activeRes.structuredContent.summary.headerName, 'Ada Lovelace');

    // 3. ressie_open_resume
    const openRes = await toolMap.get('ressie_open_resume').execute({ resumeId: 'r2' });
    assert.equal(openRes.structuredContent.activeResumeId, 'r2');
    assert.equal(openRes.structuredContent.data.header.name, 'Grace Hopper');

    const missingOpen = await toolMap.get('ressie_open_resume').execute({ resumeId: 'nope' });
    assert.equal(missingOpen.isError, true);

    // 4. ressie_create_resume
    const createRes = await toolMap.get('ressie_create_resume').execute({
      name: 'Principal Engineer',
      template: 'deedy',
    });
    assert.equal(createRes.structuredContent.metadata.template, 'deedy');
    const createdId = createRes.structuredContent.id;

    // 5. ressie_update_header
    const headerRes = await toolMap.get('ressie_update_header').execute({
      name: 'Linus Torvalds',
      website: 'kernel.org',
    });
    assert.equal(headerRes.structuredContent.header.name, 'Linus Torvalds');
    assert.equal(headerRes.structuredContent.header.website, 'kernel.org');

    // 6. ressie_manage_section (add, update, reorder, remove)
    const addSec = await toolMap.get('ressie_manage_section').execute({
      action: 'add',
      type: 'projects',
      title: 'Open Source',
    });
    const projSecId = addSec.structuredContent.section.id;

    const addSkills = await toolMap.get('ressie_manage_section').execute({
      action: 'add',
      type: 'skills',
      index: 0,
    });
    const skillSecId = addSkills.structuredContent.section.id;

    const updSec = await toolMap.get('ressie_manage_section').execute({
      action: 'update',
      sectionId: projSecId,
      title: 'Featured Projects',
    });
    assert.equal(updSec.structuredContent.section.title, 'Featured Projects');

    const reorderSec = await toolMap.get('ressie_manage_section').execute({
      action: 'reorder',
      sectionIds: [projSecId, skillSecId],
    });
    assert.deepEqual(
      reorderSec.structuredContent.sections.map((s) => s.id),
      [projSecId, skillSecId]
    );

    // 7. ressie_manage_entry (add, update, remove)
    const addEntry = await toolMap.get('ressie_manage_entry').execute({
      action: 'add',
      sectionId: projSecId,
      entry: { name: 'Linux', tech: 'C', bullets: ['Built kernel'] },
    });
    const entryId = addEntry.structuredContent.entry.id;

    const updEntry = await toolMap.get('ressie_manage_entry').execute({
      action: 'update',
      sectionId: projSecId,
      entryId,
      entry: { bullets: ['Built kernel', 'Created Git'] },
    });
    assert.equal(updEntry.structuredContent.entry.bullets.length, 2);

    const remEntry = await toolMap.get('ressie_manage_entry').execute({
      action: 'remove',
      sectionId: projSecId,
      entryId,
    });
    assert.equal(remEntry.structuredContent.removed.id, entryId);

    const remSec = await toolMap.get('ressie_manage_section').execute({
      action: 'remove',
      sectionId: skillSecId,
    });
    assert.equal(remSec.structuredContent.removed.id, skillSecId);

    // 8. ressie_update_settings
    const settingsRes = await toolMap.get('ressie_update_settings').execute({
      template: 'harvard',
      fontSize: '10',
    });
    assert.equal(settingsRes.structuredContent.settings.template, 'harvard');
    assert.equal(settingsRes.structuredContent.settings.fontSize, '10');

    // 9. ressie_save_checkpoint
    const cpRes = await toolMap.get('ressie_save_checkpoint').execute({
      label: 'Ready for review',
    });
    assert.equal(cpRes.structuredContent.version.label, 'Ready for review');

    // 10. ressie_generate_latex
    const texRes = await toolMap.get('ressie_generate_latex').execute({
      resumeId: createdId,
      template: 'jakes',
    });
    assert.equal(texRes.structuredContent.template, 'jakes');
    assert.match(texRes.structuredContent.latex, /\\begin\{document\}/);
    assert.match(texRes.structuredContent.latex, /Linus Torvalds/);

    // Verify error payload format when dashboard view has no active resume
    controller.setDashboardView();
    const noActiveErr = await toolMap.get('ressie_get_active_resume').execute({});
    assert.equal(noActiveErr.isError, true);
    assert.ok(noActiveErr.structuredContent.error);
    assert.equal(JSON.parse(noActiveErr.content[0].text).error, noActiveErr.structuredContent.error);
  });

  it('createRessieBrowserController flushes active unsaved edits before switching resumes and applies template defaults', () => {
    const records = new Map([
      [
        'r1',
        {
          metadata: { id: 'r1', name: 'First', template: 'jakes' },
          data: normalizeResumeData({ header: { name: 'Initial Name' }, sections: [] }),
          settings: normalizeSettings({ template: 'jakes' }, 'jakes'),
        },
      ],
      [
        'r2',
        {
          metadata: { id: 'r2', name: 'Second', template: 'harvard' },
          data: normalizeResumeData({ header: { name: 'Second Author' }, sections: [] }),
          settings: normalizeSettings({ template: 'harvard' }, 'harvard'),
        },
      ],
    ]);

    let state = {
      view: 'editor',
      activeResumeId: 'r1',
      // Simulate unsaved typing in React state not yet written back to storage
      resumeData: normalizeResumeData({ header: { name: 'Typed Unsaved' }, sections: [] }),
      settings: records.get('r1').settings,
      resumesList: Array.from(records.values()).map((r) => ({ ...r.metadata })),
    };

    let flushCalls = 0;
    let seq = 2;

    const controller = createRessieBrowserController({
      getState: () => state,
      setState: (patch) => {
        state = { ...state, ...patch };
      },
      loadResumesList: () => Array.from(records.values()).map((r) => ({ ...r.metadata })),
      loadResume: (id) => {
        const rec = records.get(id);
        return rec ? { data: rec.data, settings: rec.settings } : null;
      },
      saveResume: (id, data, settings) => {
        const rec = records.get(id);
        if (rec) {
          rec.data = data;
          rec.settings = settings;
          rec.metadata.template = settings.template;
        }
      },
      createResumeRecord: ({ name, template, data, settings }) => {
        const id = `r${++seq}`;
        const metadata = { id, name, template };
        const rec = {
          metadata,
          data: data || normalizeResumeData({}),
          settings: settings || normalizeSettings({ template }, template),
        };
        records.set(id, rec);
        return { id, metadata, data: rec.data, settings: rec.settings };
      },
      setLastActiveResumeId: () => {},
      loadVersions: () => [],
      saveVersion: () => null,
      flushActiveResume: () => {
        flushCalls += 1;
        if (state.view === 'editor' && state.activeResumeId) {
          const rec = records.get(state.activeResumeId);
          if (rec) {
            rec.data = state.resumeData;
            rec.settings = state.settings;
          }
        }
      },
    });

    // Opening r2 must flush r1's unsaved header to storage first
    const opened = controller.openResume('r2');
    assert.equal(flushCalls, 1);
    assert.equal(records.get('r1').data.header.name, 'Typed Unsaved');
    assert.equal(opened.activeResumeId, 'r2');
    assert.equal(state.resumeData.header.name, 'Second Author');

    // Creating a Deedy resume applies Deedy defaults cleanly without deedyColumnRatio
    const created = controller.createResume({ name: 'Deedy Draft', template: 'deedy' });
    assert.equal(created.settings.template, 'deedy');
    assert.equal(created.settings.fontSize, '10');
    assert.equal(created.settings.deedySectionSpacing, '8');
    assert.equal(created.settings.deedyColumnRatio, undefined);
  });
});
