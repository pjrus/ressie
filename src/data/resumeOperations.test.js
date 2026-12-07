import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VALID_SECTION_TYPES,
  createEmptyEntry,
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
} from './resumeOperations.js';
import {
  VALID_TEMPLATE_IDS,
  TEMPLATE_LABELS,
  getTemplateDefaults,
  buildResumeLaTeX,
} from '../latex/templates.js';

describe('templates registry', () => {
  it('exposes all four templates with labels, defaults, and LaTeX compilation', () => {
    assert.deepEqual(VALID_TEMPLATE_IDS, ['jakes', 'awesomecv', 'deedy', 'harvard']);
    assert.equal(TEMPLATE_LABELS.jakes, "Jake's Resume");
    assert.equal(getTemplateDefaults('deedy').deedyColumnRatio, '0.34,0.66');

    const sample = normalizeResumeData({
      header: { name: 'Grace Hopper', email: 'grace@example.com' },
      sections: [
        {
          id: 'sec-exp',
          type: 'experience',
          title: 'Experience',
          entries: [
            {
              id: 'e1',
              role: 'Rear Admiral',
              company: 'US Navy',
              location: 'Washington, DC',
              dateRange: { startMonth: 'Jan', startYear: '1944', present: true },
              bullets: ['Built the first compiler & reduced bugs by 90%'],
            },
          ],
        },
      ],
    });

    for (const tpl of VALID_TEMPLATE_IDS) {
      const tex = buildResumeLaTeX(sample, { template: tpl });
      assert.match(tex, /\\begin\{document\}/);
      assert.match(tex, /Grace.*Hopper/);
    }
  });
});

describe('resumeOperations', () => {
  it('creates valid empty entries for every section type', () => {
    for (const type of VALID_SECTION_TYPES) {
      const entry = createEmptyEntry(type);
      assert.ok(entry.id);
    }
    assert.throws(() => createEmptyEntry('unknown'), /Unsupported section type/);
  });

  it('normalizes header, sections, entries, and settings', () => {
    const data = normalizeResumeData({
      header: { name: 'Ada Lovelace', email: null },
      sections: [
        {
          type: 'skills',
          entries: [{ label: 'Languages', value: 'Python, JS' }],
        },
      ],
    });
    assert.equal(data.header.name, 'Ada Lovelace');
    assert.equal(data.header.email, '');
    assert.equal(data.sections[0].title, 'Technical Skills');
    assert.ok(data.sections[0].id.startsWith('sec-'));
    assert.ok(data.sections[0].entries[0].id);

    const settings = normalizeSettings({ fontSize: 10 }, 'harvard');
    assert.equal(settings.template, 'harvard');
    assert.equal(settings.fontSize, '10');
    assert.throws(() => normalizeSettings({ template: 'nope' }), /Invalid template/);
  });

  it('performs immutable header, section, entry, and reorder mutations', () => {
    let data = normalizeResumeData({});
    data = patchHeader(data, { name: 'Alan Turing', website: 'turing.org' });
    assert.equal(data.header.name, 'Alan Turing');
    assert.equal(data.header.website, 'turing.org');

    const addedExp = addSectionToData(data, { type: 'experience', title: 'Work' });
    data = addedExp.data;
    const expId = addedExp.section.id;

    const addedEdu = addSectionToData(data, { type: 'education', index: 0 });
    data = addedEdu.data;
    const eduId = addedEdu.section.id;
    assert.deepEqual(data.sections.map((s) => s.id), [eduId, expId]);

    data = reorderSectionsInData(data, [expId, eduId]);
    assert.deepEqual(data.sections.map((s) => s.id), [expId, eduId]);
    assert.throws(() => reorderSectionsInData(data, [expId]), /Expected 2 section IDs/);

    const addedEntry = addEntryToSection(data, expId, {
      role: 'Cryptanalyst',
      company: 'Bletchley Park',
      bullets: ['Designed Bombe'],
    });
    data = addedEntry.data;
    const entryId = addedEntry.entry.id;

    const updatedEntry = updateEntryInSection(data, expId, entryId, {
      location: 'UK',
      dateRange: { startMonth: 'Sep', startYear: '1939' },
      bullets: ['Designed Bombe', 'Deciphered Enigma'],
    });
    data = updatedEntry.data;
    assert.equal(updatedEntry.entry.location, 'UK');
    assert.equal(updatedEntry.entry.bullets.length, 2);

    const updatedSec = updateSectionInData(data, expId, { title: 'Experience' });
    data = updatedSec.data;
    assert.equal(data.sections[0].title, 'Experience');

    const removedEntry = removeEntryFromSection(data, expId, entryId);
    data = removedEntry.data;
    assert.equal(removedEntry.section.entries.length, 1);

    const removedSec = removeSectionFromData(data, eduId);
    data = removedSec.data;
    assert.equal(data.sections.length, 1);
  });

  it('applies template defaults, computes summaries, and provides JSON schema', () => {
    const nextSettings = applySettingsPatch({ template: 'jakes', fontSize: '11' }, { template: 'deedy' }, { applyDefaults: true });
    assert.equal(nextSettings.template, 'deedy');
    assert.equal(nextSettings.fontSize, '10');
    assert.equal(nextSettings.deedyColumnRatio, '0.34,0.66');

    const data = normalizeResumeData({
      header: { name: 'Linus Torvalds' },
      sections: [
        {
          id: 's1',
          type: 'projects',
          title: 'Projects',
          entries: [{ id: 'p1', name: 'Linux', bullets: ['Built kernel', 'Maintained Git'] }],
        },
      ],
    });
    const summary = summarizeResume({
      metadata: {
        id: 'r1',
        name: 'Systems CV',
        template: 'jakes',
        tags: ['systems'],
        pinned: true,
        archived: false,
        createdAt: 100,
        lastEditedAt: 200,
      },
      data,
      settings: nextSettings,
      versions: [{ versionId: 'v1' }],
    });
    assert.equal(summary.id, 'r1');
    assert.equal(summary.sectionCount, 1);
    assert.equal(summary.entryCount, 1);
    assert.equal(summary.bulletCount, 2);
    assert.equal(summary.versionCount, 1);
    assert.ok(summary.approxWordCount >= 6);

    const schema = getRessieJsonSchema();
    assert.equal(schema.title, 'Ressie Single Resume Export Schema');
    assert.deepEqual(schema.properties.metadata.properties.template.enum, VALID_TEMPLATE_IDS);
  });
});
