import { buildLaTeX } from './builder.js';
import { buildAwesomeCV } from './awesomecv-builder.js';
import { buildDeedyResume } from './deedy-builder.js';
import { buildHarvardCV } from './harvard-builder.js';

export const TEMPLATES = {
  jakes: {
    id: 'jakes',
    label: "Jake's Resume",
    description: 'Clean single-column technical resume (letterpaper, classic engineering style).',
    build: buildLaTeX,
    defaults: {
      fontSize: '11',
      marginTop: '0.5',
      marginBottom: '0.5',
      marginLeft: '0.5',
      marginRight: '0.5',
    },
  },
  awesomecv: {
    id: 'awesomecv',
    label: 'Awesome-CV',
    description: 'Modern typographic CV using the bundled awesome-cv.cls class.',
    build: buildAwesomeCV,
    defaults: {
      fontSize: '11',
    },
  },
  deedy: {
    id: 'deedy',
    label: 'Deedy Resume',
    description: 'Two-column compact technical resume with configurable column ratio and section spacing.',
    build: buildDeedyResume,
    defaults: {
      fontSize: '10',
      marginTop: '0.6',
      marginBottom: '0.6',
      marginLeft: '0.65',
      marginRight: '0.65',
      deedyColumnRatio: '0.34,0.66',
      deedySectionSpacing: '8',
    },
  },
  harvard: {
    id: 'harvard',
    label: 'Harvard CV',
    description: 'Traditional academic / business CV layout with clean section headers.',
    build: buildHarvardCV,
    defaults: {
      fontSize: '11',
      marginTop: '0.6',
      marginBottom: '0.6',
      marginLeft: '0.65',
      marginRight: '0.65',
    },
  },
};

export const VALID_TEMPLATE_IDS = Object.keys(TEMPLATES);

export const TEMPLATE_LABELS = Object.fromEntries(
  Object.entries(TEMPLATES).map(([key, { label }]) => [key, label])
);

export function getTemplateDefaults(templateId) {
  const entry = TEMPLATES[templateId] || TEMPLATES.jakes;
  return { ...(entry.defaults || {}), template: entry.id };
}

export function buildResumeLaTeX(data, settings = {}) {
  const templateId = settings?.template || 'jakes';
  const entry = TEMPLATES[templateId] || TEMPLATES.jakes;
  return entry.build(data, settings);
}
