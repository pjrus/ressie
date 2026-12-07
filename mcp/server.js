import {
  McpServer,
  ResourceTemplate,
  ResourceNotFoundError,
  ProtocolError,
  ProtocolErrorCode,
} from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import {
  StoreNotFoundError,
  StoreValidationError,
  isValidResumeId,
  VALID_SECTION_TYPES,
  VALID_TEMPLATE_IDS,
  TEMPLATES,
  normalizeResumeData,
  normalizeSettings,
  patchHeader,
  buildResumeLaTeX,
  summarizeResume,
  getRessieJsonSchema,
  validateResumeJSON,
} from './store.js';

export const SERVER_INFO = {
  name: 'ressie-mcp',
  version: '1.0.0',
};

export const SERVER_INSTRUCTIONS = [
  'Ressie MCP manages structured LaTeX resumes backed by Ressie JSON format.',
  `Templates: ${VALID_TEMPLATE_IDS.join(', ')}.`,
  `Section types: ${VALID_SECTION_TYPES.join(', ')}.`,
  'Date ranges use 3-letter month abbreviations (Jan..Dec), 4-digit years, and boolean present.',
  'Always store plain text in resume fields (never raw LaTeX escapes—the builders escape automatically).',
  'Before bulk edits or tailoring, create a version checkpoint (ressie_manage_versions) or duplicate the resume (ressie_duplicate_resume).',
  'Consult attached skills (ressie-resume-authoring, ressie-job-tailoring) and ressie://schema before large edits.',
].join(' ');

export function getAffectedResourceUris(resumeId) {
  const uris = ['ressie://resumes'];
  if (resumeId && isValidResumeId(resumeId)) {
    uris.push(
      `ressie://resumes/${resumeId}`,
      `ressie://resumes/${resumeId}/latex`,
      `ressie://resumes/${resumeId}/versions`
    );
  }
  return uris;
}

// ── Shared Zod v4 Schemas ────────────────────────────────────────────────────

const TemplateIdSchema = z.enum(['jakes', 'awesomecv', 'deedy', 'harvard']);
const SectionTypeSchema = z.enum(['education', 'experience', 'projects', 'skills', 'certifications']);

const HeaderSchema = z.object({
  name: z.string(),
  phone: z.string(),
  email: z.string(),
  linkedin: z.string(),
  website: z.string(),
});

const HeaderPatchSchema = z.object({
  name: z.string().optional().describe('Candidate full name.'),
  phone: z.string().optional().describe('Phone number.'),
  email: z.string().optional().describe('Email address.'),
  linkedin: z.string().optional().describe('LinkedIn URL or handle.'),
  website: z.string().optional().describe('Personal website, GitHub, or portfolio URL.'),
});

const MetadataSchema = z.object({
  id: z.string(),
  name: z.string(),
  template: TemplateIdSchema,
  tags: z.array(z.string()),
  pinned: z.boolean(),
  archived: z.boolean(),
  createdAt: z.number(),
  lastEditedAt: z.number(),
  thumbnail: z.string().optional(),
});

const SettingsSchema = z.object({
  template: TemplateIdSchema,
  fontSize: z.string(),
  marginTop: z.string(),
  marginBottom: z.string(),
  marginLeft: z.string(),
  marginRight: z.string(),
  deedyColumnRatio: z.string(),
  deedySectionSpacing: z.string(),
});

const SettingsPatchSchema = z.object({
  template: TemplateIdSchema.optional().describe("LaTeX template: 'jakes' | 'awesomecv' | 'deedy' | 'harvard'."),
  fontSize: z.string().optional().describe('Font size in pt (e.g. "10", "11").'),
  marginTop: z.string().optional().describe('Top margin in inches (e.g. "0.5").'),
  marginBottom: z.string().optional().describe('Bottom margin in inches.'),
  marginLeft: z.string().optional().describe('Left margin in inches.'),
  marginRight: z.string().optional().describe('Right margin in inches.'),
  deedyColumnRatio: z.string().optional().describe('Deedy column ratio (e.g. "0.34,0.66").'),
  deedySectionSpacing: z.string().optional().describe('Deedy section spacing in pt (e.g. "8").'),
});

const SectionSchema = z.object({
  id: z.string(),
  type: SectionTypeSchema,
  title: z.string(),
  entries: z.array(z.record(z.string(), z.unknown())),
});

const SectionInputSchema = z.object({
  id: z.string().optional().describe('Optional section ID (auto-generated if omitted).'),
  type: SectionTypeSchema.describe("Section type: 'education' | 'experience' | 'projects' | 'skills' | 'certifications'."),
  title: z.string().optional().describe('Section heading title (defaults to canonical title for type).'),
  entries: z.array(z.record(z.string(), z.unknown())).optional().describe('Array of entries matching the section type.'),
});

const ResumeDataSchema = z.object({
  header: HeaderSchema,
  sections: z.array(SectionSchema),
});

const ResumeDataInputSchema = z.object({
  header: HeaderPatchSchema.optional().describe('Contact header fields.'),
  sections: z.array(SectionInputSchema).optional().describe('Ordered list of resume sections.'),
});

const FullResumeSchema = z.object({
  metadata: MetadataSchema,
  data: ResumeDataSchema,
  settings: SettingsSchema,
});

const SectionSummarySchema = z.object({
  id: z.string(),
  type: SectionTypeSchema,
  title: z.string(),
  entryCount: z.number(),
});

const ResumeSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  template: TemplateIdSchema,
  tags: z.array(z.string()),
  pinned: z.boolean(),
  archived: z.boolean(),
  createdAt: z.number(),
  lastEditedAt: z.number(),
  headerName: z.string(),
  sectionCount: z.number(),
  entryCount: z.number(),
  bulletCount: z.number(),
  approxWordCount: z.number(),
  versionCount: z.number(),
  sections: z.array(SectionSummarySchema),
});

const VersionMetaSchema = z.object({
  versionId: z.string(),
  timestamp: z.number(),
  label: z.string(),
  isManual: z.boolean(),
});

const VersionFullSchema = VersionMetaSchema.extend({
  data: ResumeDataSchema,
  settings: SettingsSchema,
});

function pickResumeCore(resume) {
  return {
    metadata: resume.metadata,
    data: resume.data,
    settings: resume.settings,
  };
}

function toVersionMeta(v) {
  return {
    versionId: v.versionId,
    timestamp: v.timestamp,
    label: v.label,
    isManual: v.isManual,
  };
}

function toolSuccess(structuredContent, text) {
  return {
    content: [{ type: 'text', text: text ?? JSON.stringify(structuredContent, null, 2) }],
    structuredContent,
  };
}

function toolError(message) {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

function readResumeOrThrowProtocol(store, rawId, uri) {
  let decodedId;
  try {
    decodedId = decodeURIComponent(String(rawId ?? ''));
  } catch {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Invalid resume ID in URI: ${uri.href}`, {
      uri: uri.href,
      reason: 'invalid_id',
    });
  }
  if (!isValidResumeId(decodedId)) {
    throw new ProtocolError(
      ProtocolErrorCode.InvalidParams,
      `Malformed resume ID "${decodedId}": must match /^[a-zA-Z0-9_-]{1,64}$/`,
      { uri: uri.href, id: decodedId }
    );
  }
  try {
    return store.getResume(decodedId);
  } catch (err) {
    if (err instanceof StoreNotFoundError) {
      throw new ResourceNotFoundError(uri.href);
    }
    if (err instanceof StoreValidationError) {
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, err.message);
    }
    throw err;
  }
}

/**
 * Creates a configured McpServer wired to a RessieStore and optional SEP-2640 SkillCatalog.
 */
export function createRessieMcpServer({ store, skills, era, onMutate } = {}) {
  if (!store) {
    throw new TypeError('createRessieMcpServer requires a store');
  }

  const server = new McpServer(SERVER_INFO, {
    capabilities: {
      resources: { subscribe: true },
    },
    instructions: SERVER_INSTRUCTIONS,
    maxToolInputElements: 10_000,
    cacheHints: {
      'server/discover': { ttlMs: 300_000, cacheScope: 'public' },
      'tools/list': { ttlMs: 300_000, cacheScope: 'public' },
      'prompts/list': { ttlMs: 300_000, cacheScope: 'public' },
      'resources/templates/list': { ttlMs: 300_000, cacheScope: 'public' },
      'resources/list': { ttlMs: 0, cacheScope: 'private' },
      'resources/read': { ttlMs: 0, cacheScope: 'private' },
    },
  });

  // Attach SEP-2640 skills extension BEFORE registering tools/resources/prompts
  if (skills) {
    skills.attach(server);
  }

  // Track per-connection legacy resource subscriptions
  const subscribedUris = new Set();
  server.subscribedUris = subscribedUris;
  if (era !== 'modern') {
    server.server.setRequestHandler('resources/subscribe', async (request) => {
      subscribedUris.add(request.params.uri);
      return {};
    });
    server.server.setRequestHandler('resources/unsubscribe', async (request) => {
      subscribedUris.delete(request.params.uri);
      return {};
    });
  }

  const emitMutated = (kind, resumeId) => {
    onMutate?.({
      kind,
      resumeId: resumeId ?? null,
      revision: store.revision,
      uris: getAffectedResourceUris(resumeId),
    });
  };

  async function runTool(fn) {
    try {
      return await fn();
    } catch (err) {
      return toolError(err instanceof Error ? err.message : String(err));
    }
  }

  // ── 14 Tools ───────────────────────────────────────────────────────────────

  server.registerTool(
    'ressie_list_resumes',
    {
      title: 'List Resumes',
      description: 'List saved Ressie resumes with summary metrics, filtering by archive status, tag, or search query.',
      inputSchema: z.object({
        filter: z.enum(['active', 'archived', 'all']).optional().describe("Filter by archive state (default: 'active')."),
        tag: z.string().optional().describe('Filter by exact tag name.'),
        query: z.string().optional().describe('Case-insensitive substring match against resume name, header name, or tags.'),
        sortBy: z.enum(['lastEditedAt', 'createdAt', 'name']).optional().describe("Sort order (default: 'lastEditedAt'; pinned always first)."),
      }),
      outputSchema: z.object({
        count: z.number(),
        revision: z.number(),
        resumes: z.array(ResumeSummarySchema),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => {
      const resumes = store.listResumes(args);
      return toolSuccess({
        count: resumes.length,
        revision: store.revision,
        resumes,
      });
    })
  );

  server.registerTool(
    'ressie_get_resume',
    {
      title: 'Get Resume',
      description: 'Read a complete Ressie resume by ID, with optional version checkpoints and compiled LaTeX source.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        includeVersions: z.boolean().optional().describe('Include saved version checkpoints (default: false).'),
        includeLatex: z.boolean().optional().describe('Include compiled LaTeX source (default: false).'),
      }),
      outputSchema: z.object({
        resume: FullResumeSchema,
        summary: ResumeSummarySchema,
        versions: z.array(VersionFullSchema).optional(),
        latex: z.string().optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, includeVersions = false, includeLatex = false }) => runTool(() => {
      const full = store.getResume(id);
      const out = {
        resume: pickResumeCore(full),
        summary: summarizeResume(full),
      };
      if (includeVersions) out.versions = full.versions;
      if (includeLatex) out.latex = buildResumeLaTeX(full.data, full.settings);
      return toolSuccess(out);
    })
  );

  server.registerTool(
    'ressie_create_resume',
    {
      title: 'Create Resume',
      description: 'Create a new Ressie resume with optional template, tags, structured content, and layout settings.',
      inputSchema: z.object({
        name: z.string().optional().describe('Display name for the resume (auto-generated if omitted).'),
        template: TemplateIdSchema.optional().describe("LaTeX template: 'jakes' | 'awesomecv' | 'deedy' | 'harvard' (default: 'jakes')."),
        tags: z.array(z.string()).optional().describe('Optional tags for organization.'),
        data: ResumeDataInputSchema.optional().describe('Optional initial header and sections payload.'),
        settings: SettingsPatchSchema.optional().describe('Optional initial layout/template settings.'),
      }),
      outputSchema: z.object({
        id: z.string(),
        revision: z.number(),
        resume: FullResumeSchema,
        summary: ResumeSummarySchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(async () => {
      const created = await store.createResume(args);
      emitMutated('created', created.metadata.id);
      return toolSuccess({
        id: created.metadata.id,
        revision: store.revision,
        resume: pickResumeCore(created),
        summary: summarizeResume(created),
      });
    })
  );

  server.registerTool(
    'ressie_update_resume_meta',
    {
      title: 'Update Resume Metadata',
      description: 'Update a resume’s display name, tags, pinned flag, or archived status.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        name: z.string().optional().describe('New display name.'),
        tags: z.array(z.string()).optional().describe('Replacement list of tags.'),
        pinned: z.boolean().optional().describe('Pin or unpin the resume.'),
        archived: z.boolean().optional().describe('Archive or unarchive the resume.'),
      }),
      outputSchema: z.object({
        id: z.string(),
        revision: z.number(),
        metadata: MetadataSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, ...patch }) => runTool(async () => {
      const updated = await store.updateResumeMeta(id, patch);
      emitMutated('updated', id);
      return toolSuccess({
        id,
        revision: store.revision,
        metadata: updated.metadata,
      });
    })
  );

  server.registerTool(
    'ressie_update_header',
    {
      title: 'Update Resume Header',
      description: 'Partially update contact header fields (name, phone, email, linkedin, website) for a resume.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        name: z.string().optional().describe('Candidate full name.'),
        phone: z.string().optional().describe('Phone number.'),
        email: z.string().optional().describe('Email address.'),
        linkedin: z.string().optional().describe('LinkedIn URL or handle.'),
        website: z.string().optional().describe('Personal website, portfolio, or GitHub URL.'),
      }),
      outputSchema: z.object({
        id: z.string(),
        revision: z.number(),
        header: HeaderSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, ...patch }) => runTool(async () => {
      const updated = await store.updateHeader(id, patch);
      emitMutated('updated', id);
      return toolSuccess({
        id,
        revision: store.revision,
        header: updated.data.header,
      });
    })
  );

  server.registerTool(
    'ressie_update_settings',
    {
      title: 'Update Resume Settings',
      description: 'Update template selection, font size, margins, and Deedy layout settings for a resume.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        template: TemplateIdSchema.optional().describe("Target template: 'jakes' | 'awesomecv' | 'deedy' | 'harvard'."),
        fontSize: z.string().optional().describe('Font size in pt (e.g. "10", "11").'),
        marginTop: z.string().optional().describe('Top margin in inches.'),
        marginBottom: z.string().optional().describe('Bottom margin in inches.'),
        marginLeft: z.string().optional().describe('Left margin in inches.'),
        marginRight: z.string().optional().describe('Right margin in inches.'),
        deedyColumnRatio: z.string().optional().describe('Deedy column ratio (e.g. "0.34,0.66").'),
        deedySectionSpacing: z.string().optional().describe('Deedy section spacing in pt.'),
        applyTemplateDefaults: z.boolean().optional().describe('Apply defaults for the newly selected template before applying overrides.'),
      }),
      outputSchema: z.object({
        id: z.string(),
        revision: z.number(),
        settings: SettingsSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, applyTemplateDefaults = false, ...patch }) => runTool(async () => {
      const updated = await store.updateSettings(id, patch, { applyDefaults: applyTemplateDefaults });
      emitMutated('updated', id);
      return toolSuccess({
        id,
        revision: store.revision,
        settings: updated.settings,
      });
    })
  );

  server.registerTool(
    'ressie_manage_section',
    {
      title: 'Manage Resume Section',
      description: 'Add, update, remove, or reorder sections in a Ressie resume.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        action: z.enum(['add', 'update', 'remove', 'reorder']).describe("Section operation: 'add', 'update', 'remove', or 'reorder'."),
        type: SectionTypeSchema.optional().describe("Section type (required for 'add'): 'education' | 'experience' | 'projects' | 'skills' | 'certifications'."),
        sectionId: z.string().optional().describe("Target section ID (required for 'update' and 'remove')."),
        title: z.string().optional().describe("Section heading title (used by 'add' and 'update')."),
        entries: z.array(z.record(z.string(), z.unknown())).optional().describe("Entries array for 'add' or replacement entries for 'update'."),
        index: z.number().int().min(0).optional().describe("Optional 0-based insertion index for 'add'."),
        sectionIds: z.array(z.string()).optional().describe("Complete ordered list of section IDs (required for 'reorder')."),
      }),
      outputSchema: z.object({
        id: z.string(),
        action: z.string(),
        revision: z.number(),
        section: SectionSchema.optional(),
        removedSectionId: z.string().optional(),
        sections: z.array(SectionSummarySchema),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, ...args }) => runTool(async () => {
      const res = await store.manageSection(id, args);
      emitMutated('updated', id);
      const summary = summarizeResume(res.resume);
      const out = {
        id,
        action: args.action,
        revision: store.revision,
        sections: summary.sections,
      };
      if (res.section) out.section = res.section;
      if (res.removed) out.removedSectionId = res.removed.id;
      return toolSuccess(out);
    })
  );

  server.registerTool(
    'ressie_manage_entry',
    {
      title: 'Manage Section Entry',
      description: 'Add, update, or remove a single entry inside a resume section.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        action: z.enum(['add', 'update', 'remove']).describe("Entry operation: 'add', 'update', or 'remove'."),
        sectionId: z.string().describe('Target section ID.'),
        entryId: z.string().optional().describe("Target entry ID (required for 'update' and 'remove')."),
        entry: z.record(z.string(), z.unknown()).optional().describe("Entry object for 'add' or partial fields to merge for 'update'."),
        index: z.number().int().min(0).optional().describe("Optional 0-based insertion index for 'add'."),
      }),
      outputSchema: z.object({
        id: z.string(),
        action: z.string(),
        revision: z.number(),
        sectionId: z.string(),
        entry: z.record(z.string(), z.unknown()).optional(),
        removedEntryId: z.string().optional(),
        section: SectionSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, ...args }) => runTool(async () => {
      const res = await store.manageEntry(id, args);
      emitMutated('updated', id);
      const out = {
        id,
        action: args.action,
        revision: store.revision,
        sectionId: args.sectionId,
        section: res.section,
      };
      if (res.entry) out.entry = res.entry;
      if (res.removed) out.removedEntryId = res.removed.id;
      return toolSuccess(out);
    })
  );

  server.registerTool(
    'ressie_replace_resume_content',
    {
      title: 'Replace Resume Content',
      description: 'Replace full structured content (and optionally settings) for a resume. Auto-saves a safety checkpoint before replacing unless skipSafetyCheckpoint is true.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        data: ResumeDataInputSchema.describe('Complete replacement header + sections structure.'),
        settings: SettingsPatchSchema.optional().describe('Optional replacement layout/template settings.'),
        safetyLabel: z.string().optional().describe("Label for the automatic pre-edit checkpoint (default: 'Before MCP bulk update')."),
        skipSafetyCheckpoint: z.boolean().optional().describe('Set true to skip saving an automatic pre-edit checkpoint (default: false).'),
      }),
      outputSchema: z.object({
        id: z.string(),
        revision: z.number(),
        safetyCheckpoint: VersionMetaSchema.nullable(),
        summary: ResumeSummarySchema,
        resume: FullResumeSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, data, settings, safetyLabel, skipSafetyCheckpoint = false }) => runTool(async () => {
      const res = await store.replaceResumeContent(id, {
        data,
        settings,
        safetyLabel: safetyLabel ?? 'Before MCP bulk update',
        skipSafetyCheckpoint,
      });
      emitMutated('updated', id);
      return toolSuccess({
        id,
        revision: store.revision,
        safetyCheckpoint: res.safetyCheckpoint ? toVersionMeta(res.safetyCheckpoint) : null,
        summary: summarizeResume(res.resume),
        resume: pickResumeCore(res.resume),
      });
    })
  );

  server.registerTool(
    'ressie_duplicate_resume',
    {
      title: 'Duplicate Resume',
      description: 'Clone an existing resume into a new independent resume for job tailoring or experimentation.',
      inputSchema: z.object({
        id: z.string().describe('Source resume ID.'),
        name: z.string().optional().describe('Name for the duplicate (defaults to "<Source Name> (Copy)").'),
        tags: z.array(z.string()).optional().describe('Optional replacement tags for the duplicate.'),
      }),
      outputSchema: z.object({
        sourceId: z.string(),
        id: z.string(),
        revision: z.number(),
        resume: FullResumeSchema,
        summary: ResumeSummarySchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, name, tags }) => runTool(async () => {
      const duplicated = await store.duplicateResume(id, { name, tags });
      emitMutated('created', duplicated.metadata.id);
      return toolSuccess({
        sourceId: id,
        id: duplicated.metadata.id,
        revision: store.revision,
        resume: pickResumeCore(duplicated),
        summary: summarizeResume(duplicated),
      });
    })
  );

  server.registerTool(
    'ressie_delete_resume',
    {
      title: 'Delete or Archive Resume',
      description: 'Archive a resume by default (recoverable), or permanently delete it when permanent: true AND confirm: true.',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        permanent: z.boolean().optional().describe('If false (default), archives the resume. If true, permanently deletes it (requires confirm: true).'),
        confirm: z.boolean().optional().describe('Must be true when permanent is true to confirm irreversible deletion.'),
      }),
      outputSchema: z.object({
        id: z.string(),
        action: z.enum(['archived', 'deleted']),
        revision: z.number(),
        archived: z.boolean().optional(),
        deleted: z.boolean().optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, permanent = false, confirm = false }) => runTool(async () => {
      if (permanent && confirm !== true) {
        return toolError(
          'Refusing permanent deletion without confirm: true. Pass confirm: true to permanently delete, or omit permanent to archive safely.'
        );
      }
      const res = await store.deleteResume(id, { permanent });
      emitMutated(res.action, id);
      return toolSuccess({
        ...res,
        revision: store.revision,
      });
    })
  );

  server.registerTool(
    'ressie_manage_versions',
    {
      title: 'Manage Resume Versions',
      description: 'List, save, rename, restore, or delete version checkpoints for a resume (max 20 checkpoints retained).',
      inputSchema: z.object({
        id: z.string().describe('Resume ID.'),
        action: z.enum(['list', 'save', 'rename', 'restore', 'delete']).describe("Version operation: 'list', 'save', 'rename', 'restore', or 'delete'."),
        versionId: z.string().optional().describe("Target version ID (required for 'rename', 'restore', and 'delete')."),
        label: z.string().optional().describe("Checkpoint label (optional for 'save', required for 'rename')."),
        isManual: z.boolean().optional().describe("Mark saved checkpoint as manual (default: true for 'save')."),
      }),
      outputSchema: z.object({
        id: z.string(),
        action: z.string(),
        revision: z.number(),
        versions: z.array(VersionMetaSchema).optional(),
        version: VersionMetaSchema.optional(),
        restoredVersionId: z.string().optional(),
        deletedVersionId: z.string().optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, action, versionId, label, isManual = true }) => runTool(async () => {
      switch (action) {
        case 'list': {
          const versions = store.listVersions(id).map(toVersionMeta);
          return toolSuccess({
            id,
            action,
            revision: store.revision,
            versions,
          });
        }
        case 'save': {
          const saved = await store.saveCheckpoint(id, label, isManual);
          emitMutated('version_saved', id);
          return toolSuccess({
            id,
            action,
            revision: store.revision,
            version: toVersionMeta(saved),
          });
        }
        case 'rename': {
          const renamed = await store.renameCheckpoint(id, versionId, label);
          emitMutated('version_renamed', id);
          return toolSuccess({
            id,
            action,
            revision: store.revision,
            version: toVersionMeta(renamed),
          });
        }
        case 'restore': {
          const restored = await store.restoreCheckpoint(id, versionId);
          emitMutated('version_restored', id);
          return toolSuccess({
            id,
            action,
            revision: store.revision,
            restoredVersionId: restored.restoredVersionId,
          });
        }
        case 'delete': {
          await store.deleteCheckpoint(id, versionId);
          emitMutated('version_deleted', id);
          return toolSuccess({
            id,
            action,
            revision: store.revision,
            deletedVersionId: versionId,
          });
        }
      }
    })
  );

  server.registerTool(
    'ressie_generate_latex',
    {
      title: 'Generate LaTeX Source',
      description: 'Compile a stored resume (by ID) or inline resume data into a complete LaTeX (.tex) document using Ressie’s template builders.',
      inputSchema: z.object({
        id: z.string().optional().describe('Resume ID to compile (optional if data is provided).'),
        template: TemplateIdSchema.optional().describe('Optional template override for compilation without modifying the stored resume.'),
        data: ResumeDataInputSchema.optional().describe('Optional inline resume data (used when id is omitted).'),
        settings: SettingsPatchSchema.optional().describe('Optional layout/template settings overrides for compilation.'),
      }),
      outputSchema: z.object({
        id: z.string().optional(),
        template: TemplateIdSchema,
        latex: z.string(),
        lineCount: z.number(),
        charCount: z.number(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, template, data, settings }) => runTool(() => {
      if (!id && !data) {
        return toolError('Either id or data must be provided to ressie_generate_latex.');
      }
      let targetData;
      let targetSettings;
      if (id) {
        const resume = store.getResume(id);
        targetData = data
          ? normalizeResumeData({
              header: data.header ? patchHeader(resume.data, data.header).header : resume.data.header,
              sections: data.sections !== undefined ? data.sections : resume.data.sections,
            })
          : resume.data;
        targetSettings = normalizeSettings(
          {
            ...resume.settings,
            ...(settings || {}),
            ...(template ? { template } : {}),
          },
          resume.settings.template
        );
      } else {
        targetData = normalizeResumeData(data);
        targetSettings = normalizeSettings({
          ...(settings || {}),
          ...(template ? { template } : {}),
        });
      }
      const latex = buildResumeLaTeX(targetData, targetSettings);
      const out = {
        template: targetSettings.template,
        latex,
        lineCount: latex.split('\n').length,
        charCount: latex.length,
      };
      if (id) out.id = id;
      return toolSuccess(out, latex);
    })
  );

  server.registerTool(
    'ressie_import_export',
    {
      title: 'Import, Export & Validate Resumes',
      description: 'Validate, import, or export single Ressie resume JSON or full Ressie 1.0 backup JSON.',
      inputSchema: z.object({
        action: z.enum(['validate', 'import_resume', 'export_resume', 'import_backup', 'export_backup']).describe('Import/export/validate action.'),
        id: z.string().optional().describe("Resume ID (required for 'export_resume')."),
        json: z.record(z.string(), z.unknown()).optional().describe("Parsed JSON object (required for 'validate', 'import_resume', 'import_backup')."),
        payloadType: z.enum(['single', 'backup']).optional().describe("Schema type for 'validate' (auto-detected if omitted)."),
        skipVersions: z.boolean().optional().describe("Skip restoring version checkpoints during 'import_backup' (default: false)."),
        replace: z.boolean().optional().describe("Replace all resumes during 'import_backup' instead of merging (default: false)."),
      }),
      outputSchema: z.object({
        action: z.string(),
        revision: z.number(),
        valid: z.boolean().optional(),
        errors: z.array(z.string()).optional(),
        id: z.string().optional(),
        importedCount: z.number().optional(),
        importedIds: z.array(z.string()).optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ action, id, json, payloadType, skipVersions = false, replace = false }) => runTool(async () => {
      switch (action) {
        case 'validate': {
          if (!json) return toolError('json payload is required for validate');
          const inferredType = payloadType || (Array.isArray(json.resumes) ? 'backup' : 'single');
          const result = validateResumeJSON(json, inferredType);
          return toolSuccess({
            action,
            revision: store.revision,
            valid: result.isValid,
            errors: result.errors,
          });
        }
        case 'import_resume': {
          if (!json) return toolError('json payload is required for import_resume');
          const created = await store.importResume(json);
          emitMutated('created', created.metadata.id);
          return toolSuccess({
            action,
            revision: store.revision,
            id: created.metadata.id,
            payload: pickResumeCore(created),
          });
        }
        case 'export_resume': {
          if (!id) return toolError('id is required for export_resume');
          const exported = store.exportResume(id);
          return toolSuccess({
            action,
            revision: store.revision,
            id,
            payload: exported,
          });
        }
        case 'import_backup': {
          if (!json) return toolError('json payload is required for import_backup');
          const result = await store.importBackup(json, { skipVersions, replace });
          if (!result.success) {
            return toolError(result.errors.join('; ') || result.message);
          }
          emitMutated(replace ? 'backup_replaced' : 'backup_imported', null);
          return toolSuccess({
            action,
            revision: store.revision,
            importedCount: result.importedCount,
            importedIds: result.importedIds,
            errors: result.errors,
          });
        }
        case 'export_backup': {
          const backup = store.exportBackup();
          return toolSuccess({
            action,
            revision: store.revision,
            payload: backup,
          });
        }
      }
    })
  );

  // ── 6 Resources ────────────────────────────────────────────────────────────

  server.registerResource(
    'ressie-schema',
    'ressie://schema',
    {
      title: 'Ressie Resume JSON Schema',
      description: 'Draft 2020-12 JSON Schema for single Ressie resume exports, section types, and settings.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' },
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getRessieJsonSchema(), null, 2),
        },
      ],
    })
  );

  server.registerResource(
    'ressie-templates',
    'ressie://templates',
    {
      title: 'Ressie LaTeX Templates',
      description: 'Metadata and default layout settings for all 4 built-in Ressie LaTeX templates.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' },
    },
    async (uri) => {
      const templates = Object.values(TEMPLATES).map(({ id, label, description, defaults }) => ({
        id,
        label,
        description,
        defaults: { ...(defaults || {}), template: id },
      }));
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                validTemplateIds: VALID_TEMPLATE_IDS,
                validSectionTypes: VALID_SECTION_TYPES,
                templates,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerResource(
    'ressie-resumes',
    'ressie://resumes',
    {
      title: 'Ressie Resumes Index',
      description: 'Live index of all resumes stored in Ressie with summary statistics.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri) => {
      const resumes = store.listResumes({ filter: 'all' });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                revision: store.revision,
                count: resumes.length,
                resumes,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  const listIds = () => store.listResumes({ filter: 'all' }).map((r) => r.id);

  server.registerResource(
    'ressie-resume-detail',
    new ResourceTemplate('ressie://resumes/{id}', {
      list: async () => ({
        resources: store.listResumes({ filter: 'all' }).map((r) => ({
          uri: `ressie://resumes/${r.id}`,
          name: r.name,
          title: r.name,
          description: `${r.template} resume (${r.sectionCount} sections, ${r.entryCount} entries)`,
          mimeType: 'application/json',
        })),
      }),
      complete: {
        id: async (value) => listIds().filter((id) => id.startsWith(value)),
      },
    }),
    {
      title: 'Ressie Resume Document',
      description: 'Full structured JSON for a specific resume by ID.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri, variables) => {
      const full = readResumeOrThrowProtocol(store, variables.id, uri);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                ...pickResumeCore(full),
                summary: summarizeResume(full),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerResource(
    'ressie-resume-latex',
    new ResourceTemplate('ressie://resumes/{id}/latex', {
      list: async () => ({
        resources: store.listResumes({ filter: 'all' }).map((r) => ({
          uri: `ressie://resumes/${r.id}/latex`,
          name: `${r.name} (LaTeX)`,
          title: `${r.name} LaTeX`,
          description: `Compiled ${r.template} LaTeX source for ${r.name}`,
          mimeType: 'text/x-tex',
        })),
      }),
      complete: {
        id: async (value) => listIds().filter((id) => id.startsWith(value)),
      },
    }),
    {
      title: 'Ressie Resume LaTeX',
      description: 'Compiled LaTeX (.tex) output for a specific resume.',
      mimeType: 'text/x-tex',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri, variables) => {
      const full = readResumeOrThrowProtocol(store, variables.id, uri);
      const tex = buildResumeLaTeX(full.data, full.settings);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/x-tex',
            text: tex,
          },
        ],
      };
    }
  );

  server.registerResource(
    'ressie-resume-versions',
    new ResourceTemplate('ressie://resumes/{id}/versions', {
      list: async () => ({
        resources: store.listResumes({ filter: 'all' }).map((r) => ({
          uri: `ressie://resumes/${r.id}/versions`,
          name: `${r.name} (Versions)`,
          title: `${r.name} Version History`,
          description: `Saved version checkpoints (${r.versionCount}) for ${r.name}`,
          mimeType: 'application/json',
        })),
      }),
      complete: {
        id: async (value) => listIds().filter((id) => id.startsWith(value)),
      },
    }),
    {
      title: 'Ressie Resume Versions',
      description: 'Saved version checkpoint history for a specific resume.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri, variables) => {
      const full = readResumeOrThrowProtocol(store, variables.id, uri);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                id: full.metadata.id,
                count: full.versions.length,
                versions: full.versions,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // ── 3 Prompts ──────────────────────────────────────────────────────────────

  server.registerPrompt(
    'convert-cv-to-ressie',
    {
      title: 'Convert CV to Ressie',
      description: 'Convert raw resume or CV text into structured Ressie JSON and save it via MCP tools.',
      argsSchema: z.object({
        rawText: z.string().describe('Raw resume or CV text to convert.'),
        targetTemplate: z.enum(['jakes', 'awesomecv', 'deedy', 'harvard']).optional().describe("Target LaTeX template (default: 'jakes')."),
        resumeName: z.string().optional().describe('Display name for the created resume.'),
      }),
    },
    ({ rawText, targetTemplate = 'jakes', resumeName }) => ({
      description: 'Convert raw CV text into structured Ressie JSON and verify LaTeX compilation.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Convert the following raw CV text into a structured Ressie resume.',
              '',
              'Workflow:',
              '1. Read `ressie://schema` (and the `ressie-resume-authoring` skill if available).',
              '2. Extract `header` (`name`, `phone`, `email`, `linkedin`, `website`) and ordered `sections` using only valid types: `education`, `experience`, `projects`, `skills`, `certifications`.',
              '3. Use 3-letter months (`Jan`..`Dec`) and 4-digit years in `dateRange`, and plain text only (no raw LaTeX escapes).',
              `4. Save using \`ressie_create_resume\` (template: "${targetTemplate}"${resumeName ? `, name: "${resumeName}"` : ''}).`,
              '5. Verify compilation with `ressie_generate_latex` and summarize any missing or ambiguous fields.',
              '',
              'Raw CV text:',
              rawText,
            ].join('\n'),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    'tailor-resume-to-job',
    {
      title: 'Tailor Resume to Job Description',
      description: 'Tailor an existing Ressie resume for a target job description without fabricating facts.',
      argsSchema: z.object({
        resumeId: z.string().describe('ID of the source Ressie resume.'),
        jobDescription: z.string().describe('Target job description or role requirements.'),
        createCopy: z.string().optional().describe("Whether to duplicate first ('true' or 'false', default: 'true')."),
      }),
    },
    ({ resumeId, jobDescription, createCopy = 'true' }) => ({
      description: 'Tailor a Ressie resume to a job description while preserving factual accuracy.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Tailor Ressie resume "${resumeId}" to the target job description below.`,
              '',
              'Rules & Steps:',
              '1. Read the current resume via `ressie_get_resume` (or `ressie://resumes/' + resumeId + '`) and consult the `ressie-job-tailoring` skill.',
              createCopy === 'false'
                ? '2. Save a manual checkpoint first with `ressie_manage_versions` (`action: "save"`).'
                : '2. Duplicate the resume first with `ressie_duplicate_resume` so the master copy stays intact.',
              '3. Never fabricate employers, titles, dates, metrics, or unverified skills.',
              '4. Reorder sections or refine bullets and technical skills via `ressie_manage_section` / `ressie_manage_entry` to emphasize relevant experience and keywords.',
              '5. Compile with `ressie_generate_latex` and summarize what changed.',
              '',
              'Target Job Description:',
              jobDescription,
            ].join('\n'),
          },
        },
      ],
    })
  );

  server.registerPrompt(
    'review-resume-ats',
    {
      title: 'Review Resume for ATS & Quality',
      description: 'Audit an existing Ressie resume for ATS compatibility, bullet strength, LaTeX hygiene, and layout density.',
      argsSchema: z.object({
        resumeId: z.string().describe('ID of the Ressie resume to audit.'),
        targetRole: z.string().optional().describe('Optional target role title to evaluate against.'),
      }),
    },
    ({ resumeId, targetRole }) => ({
      description: 'Audit a Ressie resume for ATS compatibility, impact framing, and LaTeX rendering.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Perform an ATS and editorial review of Ressie resume "${resumeId}"${targetRole ? ` for a "${targetRole}" target role` : ''}.`,
              '',
              'Steps:',
              `1. Read \`ressie://resumes/${resumeId}\` and \`ressie://resumes/${resumeId}/latex\`.`,
              '2. Consult the `ressie-job-tailoring` skill (`references/ats-checklist.md`).',
              '3. Audit contact hygiene, reverse chronology, action-verb + quantified impact bullets, keyword clarity, plain-text LaTeX safety, and word-count / page density.',
              '4. Report concrete findings referencing exact `sectionId` and `entryId` values and ask before applying edits.',
            ].join('\n'),
          },
        },
      ],
    })
  );

  return server;
}
