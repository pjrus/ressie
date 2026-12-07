import { VALID_SECTION_TYPES, summarizeResume } from '../data/resumeOperations.js';
import { VALID_TEMPLATE_IDS } from '../latex/templates.js';

const HEADER_FIELDS = ['name', 'phone', 'email', 'linkedin', 'website'];
const SETTINGS_FIELDS = [
  'template',
  'fontSize',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'deedyColumnRatio',
  'deedySectionSpacing',
];

/**
 * Metadata catalog for the 10 browser-native W3C WebMCP tools exposed by Ressie.
 */
export const WEBMCP_TOOL_SPECS = [
  {
    name: 'ressie_list_resumes',
    title: 'List Resumes',
    description:
      'List resumes stored in Ressie with template, tags, pinned/archived status, and active editor state.',
    readOnly: true,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        includeArchived: {
          type: 'boolean',
          description: 'Include archived resumes in results (default: false).',
        },
        pinnedOnly: {
          type: 'boolean',
          description: 'Return only pinned resumes (default: false).',
        },
        tag: {
          type: 'string',
          description: 'Optional exact tag filter.',
        },
        search: {
          type: 'string',
          description: 'Optional case-insensitive query matched against name and tags.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_get_active_resume',
    title: 'Get Active Resume',
    description:
      'Read the full structured data, settings, metadata, and word/section summary of the active resume (or a specified resumeId).',
    readOnly: true,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        resumeId: {
          type: 'string',
          description: 'Optional resume ID to inspect; defaults to the currently open resume.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_open_resume',
    title: 'Open Resume',
    description: 'Open an existing resume by ID in the Ressie editor workspace.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        resumeId: {
          type: 'string',
          description: 'ID of the resume to open in the editor.',
        },
      },
      required: ['resumeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_create_resume',
    title: 'Create Resume',
    description:
      'Create a new resume with optional name, template, initial data/settings, and open it in the editor.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Display name for the new resume.',
        },
        template: {
          type: 'string',
          enum: VALID_TEMPLATE_IDS,
          description: 'LaTeX template ID (default: jakes).',
        },
        openInEditor: {
          type: 'boolean',
          description: 'Whether to switch the UI into the editor for the new resume (default: true).',
        },
        data: {
          type: 'object',
          description: 'Optional initial structured resume data (header and sections).',
        },
        settings: {
          type: 'object',
          description: 'Optional initial typography/margin settings.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_update_header',
    title: 'Update Header',
    description:
      'Update one or more contact header fields (name, phone, email, linkedin, website) on the active resume.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        phone: { type: 'string' },
        email: { type: 'string' },
        linkedin: { type: 'string' },
        website: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_manage_section',
    title: 'Manage Section',
    description:
      'Add, update, remove, or reorder sections (education, experience, projects, skills, certifications) in the active resume.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'update', 'remove', 'reorder'],
          description: 'Section operation to perform.',
        },
        sectionId: {
          type: 'string',
          description: 'Target section ID (required for update and remove).',
        },
        type: {
          type: 'string',
          enum: VALID_SECTION_TYPES,
          description: 'Section type (required for add).',
        },
        title: {
          type: 'string',
          description: 'Section heading title (for add or update).',
        },
        entries: {
          type: 'array',
          items: { type: 'object' },
          description: 'Optional entries array (for add or update).',
        },
        index: {
          type: 'integer',
          minimum: 0,
          description: 'Optional zero-based insertion index (for add).',
        },
        sectionIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Complete ordered list of section IDs (required for reorder).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_manage_entry',
    title: 'Manage Entry',
    description:
      'Add, update, or remove an entry within a section of the active resume.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'update', 'remove'],
          description: 'Entry operation to perform.',
        },
        sectionId: {
          type: 'string',
          description: 'Parent section ID.',
        },
        entryId: {
          type: 'string',
          description: 'Target entry ID (required for update and remove).',
        },
        entry: {
          type: 'object',
          description: 'Entry fields (for add) or partial field patch (for update).',
        },
        index: {
          type: 'integer',
          minimum: 0,
          description: 'Optional zero-based insertion index (for add).',
        },
      },
      required: ['action', 'sectionId'],
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_update_settings',
    title: 'Update Settings',
    description:
      'Update LaTeX template, font size, margins, or Deedy layout settings on the active resume.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        template: {
          type: 'string',
          enum: VALID_TEMPLATE_IDS,
        },
        fontSize: { type: 'string' },
        marginTop: { type: 'string' },
        marginBottom: { type: 'string' },
        marginLeft: { type: 'string' },
        marginRight: { type: 'string' },
        deedyColumnRatio: { type: 'string' },
        deedySectionSpacing: { type: 'string' },
        applyTemplateDefaults: {
          type: 'boolean',
          description: 'Apply template default spacing/font size when changing templates (default: true).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_save_checkpoint',
    title: 'Save Checkpoint',
    description: 'Create a labeled manual version snapshot checkpoint for the active resume.',
    readOnly: false,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        label: {
          type: 'string',
          description: 'Optional human-readable checkpoint label.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'ressie_generate_latex',
    title: 'Generate LaTeX',
    description:
      'Render full LaTeX source code for the active resume (or a specified resumeId / template override).',
    readOnly: true,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      type: 'object',
      properties: {
        resumeId: {
          type: 'string',
          description: 'Optional resume ID; defaults to the active resume.',
        },
        template: {
          type: 'string',
          enum: VALID_TEMPLATE_IDS,
          description: 'Optional template override for previewing LaTeX output.',
        },
      },
      additionalProperties: false,
    },
  },
];

/**
 * Detect browser-native WebMCP ModelContext availability.
 * Follows current W3C WebMCP (`document.modelContext.registerTool`) with
 * safe fallback to `navigator.modelContext.registerTool` when absent.
 */
export function detectWebMcpTarget(doc = globalThis.document, nav = globalThis.navigator) {
  if (doc?.modelContext && typeof doc.modelContext.registerTool === 'function') {
    return {
      supported: true,
      apiSource: 'document.modelContext',
      target: doc.modelContext,
    };
  }
  if (nav?.modelContext && typeof nav.modelContext.registerTool === 'function') {
    return {
      supported: true,
      apiSource: 'navigator.modelContext',
      target: nav.modelContext,
    };
  }
  return {
    supported: false,
    apiSource: null,
    target: null,
  };
}

function toWebMcpResult(result) {
  return {
    content: [{ type: 'text', text: JSON.stringify(result) }],
    structuredContent: result,
  };
}

function toWebMcpError(err) {
  const message = err instanceof Error ? err.message : String(err || 'Unknown WebMCP tool error');
  const payload = { error: message };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

function normalizeArgs(rawArgs) {
  if (rawArgs == null) return {};
  let parsed = rawArgs;
  if (typeof parsed === 'string') {
    parsed = parsed.trim() ? JSON.parse(parsed) : {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Tool arguments must be a JSON object');
  }
  return parsed;
}

function sanitizeMetadata(meta, activeResumeId = null) {
  if (!meta || typeof meta !== 'object') return null;
  const { thumbnail, ...rest } = meta;
  return {
    ...rest,
    tags: Array.isArray(rest.tags) ? [...rest.tags] : [],
    pinned: Boolean(rest.pinned),
    archived: Boolean(rest.archived),
    hasThumbnail: Boolean(thumbnail),
    ...(activeResumeId ? { isActive: rest.id === activeResumeId } : {}),
  };
}

function requireNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function createToolExecutors(controller) {
  return {
    async ressie_list_resumes(args) {
      if (typeof controller.refreshFromStorage === 'function') {
        await controller.refreshFromStorage();
      }
      const state = await controller.getState();
      const includeArchived = Boolean(args.includeArchived);
      const pinnedOnly = Boolean(args.pinnedOnly);
      const tag = typeof args.tag === 'string' && args.tag.trim() ? args.tag.trim() : '';
      const search = typeof args.search === 'string' && args.search.trim()
        ? args.search.trim().toLowerCase()
        : '';

      const effectiveActiveId =
        state.view === 'dashboard' ? null : (state.activeResumeId || null);

      let list = Array.isArray(state.resumesList) ? state.resumesList : [];
      list = list.filter((item) => {
        if (!includeArchived && item.archived) return false;
        if (pinnedOnly && !item.pinned) return false;
        if (tag && !(item.tags || []).includes(tag)) return false;
        if (search) {
          const matchesName = String(item.name || '').toLowerCase().includes(search);
          const matchesTag = (item.tags || []).some((t) => String(t).toLowerCase().includes(search));
          if (!matchesName && !matchesTag) return false;
        }
        return true;
      });

      const resumes = list.map((item) => sanitizeMetadata(item, effectiveActiveId));
      return {
        view: state.view || 'dashboard',
        activeResumeId: effectiveActiveId,
        count: resumes.length,
        resumes,
      };
    },

    async ressie_get_active_resume(args) {
      const state = await controller.getState();
      const requestedId =
        typeof args.resumeId === 'string' && args.resumeId.trim() ? args.resumeId.trim() : null;
      const isEditorOpen = Boolean(state.activeResumeId && state.view !== 'dashboard');

      let resumeId = requestedId;
      let metadata = null;
      let data = null;
      let settings = null;
      let versions = [];

      if (requestedId && (!isEditorOpen || requestedId !== state.activeResumeId)) {
        if (typeof controller.getResume !== 'function') {
          throw new Error(`Resume "${requestedId}" is not active; call ressie_open_resume first.`);
        }
        const loaded = await controller.getResume(requestedId);
        if (!loaded) {
          throw new Error(`Resume not found: "${requestedId}"`);
        }
        metadata = loaded.metadata || (state.resumesList || []).find((r) => r.id === requestedId) || null;
        data = loaded.data;
        settings = loaded.settings;
        versions = Array.isArray(loaded.versions) ? loaded.versions : [];
      } else {
        if (!isEditorOpen) {
          throw new Error(
            'No resume is currently open in the editor. Use ressie_list_resumes and ressie_open_resume first.'
          );
        }
        resumeId = state.activeResumeId;
        metadata = (state.resumesList || []).find((r) => r.id === resumeId) || {
          id: resumeId,
          name: 'Active Resume',
          template: state.settings?.template || 'jakes',
        };
        data = state.resumeData;
        settings = state.settings;
        versions = Array.isArray(state.versions) ? state.versions : [];
      }

      const summary = metadata
        ? summarizeResume({ metadata, data, settings, versions })
        : null;

      return {
        view: state.view || 'editor',
        resumeId,
        metadata: sanitizeMetadata(metadata, isEditorOpen ? state.activeResumeId : null),
        data,
        settings,
        summary,
      };
    },

    async ressie_open_resume(args) {
      const resumeId = requireNonEmptyString(args.resumeId, 'resumeId');
      const result = await controller.openResume(resumeId);
      if (!result) {
        throw new Error(`Resume not found: "${resumeId}"`);
      }
      const activeId = result.activeResumeId || resumeId;
      return {
        view: result.view || 'editor',
        activeResumeId: activeId,
        metadata: sanitizeMetadata(result.metadata, activeId),
        data: result.data,
        settings: result.settings,
      };
    },

    async ressie_create_resume(args) {
      if (args.template !== undefined && !VALID_TEMPLATE_IDS.includes(args.template)) {
        throw new Error(
          `Invalid template "${args.template}". Must be one of: ${VALID_TEMPLATE_IDS.join(', ')}`
        );
      }
      const created = await controller.createResume({
        name: typeof args.name === 'string' ? args.name : '',
        template: args.template || 'jakes',
        openInEditor: args.openInEditor !== false,
        data: args.data,
        settings: args.settings,
      });
      return {
        id: created.id,
        view: created.view || (args.openInEditor !== false ? 'editor' : 'dashboard'),
        metadata: sanitizeMetadata(created.metadata, created.id),
        data: created.data,
        settings: created.settings,
      };
    },

    async ressie_update_header(args) {
      const patch = {};
      for (const field of HEADER_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(args, field) && args[field] !== undefined) {
          patch[field] = args[field];
        }
      }
      if (Object.keys(patch).length === 0) {
        throw new Error(`Provide at least one header field to update: ${HEADER_FIELDS.join(', ')}`);
      }
      const updated = await controller.updateHeader(patch);
      return {
        activeResumeId: updated.activeResumeId,
        header: updated.header,
      };
    },

    async ressie_manage_section(args) {
      const action = requireNonEmptyString(args.action, 'action');
      if (!['add', 'update', 'remove', 'reorder'].includes(action)) {
        throw new Error(`Invalid section action "${action}". Must be add, update, remove, or reorder.`);
      }
      if (action === 'add') {
        const type = requireNonEmptyString(args.type, 'type');
        if (!VALID_SECTION_TYPES.includes(type)) {
          throw new Error(
            `Unsupported section type "${type}". Must be one of: ${VALID_SECTION_TYPES.join(', ')}`
          );
        }
      } else if (action === 'update' || action === 'remove') {
        requireNonEmptyString(args.sectionId, 'sectionId');
      } else if (action === 'reorder') {
        if (!Array.isArray(args.sectionIds)) {
          throw new Error('sectionIds must be an array of section IDs for reorder');
        }
      }
      const result = await controller.manageSection(args);
      return {
        activeResumeId: result.activeResumeId,
        action,
        section: result.section ?? null,
        removed: result.removed ?? null,
        sections: result.sections,
      };
    },

    async ressie_manage_entry(args) {
      const action = requireNonEmptyString(args.action, 'action');
      if (!['add', 'update', 'remove'].includes(action)) {
        throw new Error(`Invalid entry action "${action}". Must be add, update, or remove.`);
      }
      const sectionId = requireNonEmptyString(args.sectionId, 'sectionId');
      if (action === 'update' || action === 'remove') {
        requireNonEmptyString(args.entryId, 'entryId');
      }
      const result = await controller.manageEntry(args);
      return {
        activeResumeId: result.activeResumeId,
        action,
        sectionId,
        entry: result.entry ?? null,
        removed: result.removed ?? null,
        section: result.section,
      };
    },

    async ressie_update_settings(args) {
      if (args.template !== undefined && !VALID_TEMPLATE_IDS.includes(args.template)) {
        throw new Error(
          `Invalid template "${args.template}". Must be one of: ${VALID_TEMPLATE_IDS.join(', ')}`
        );
      }
      const patch = {};
      for (const field of SETTINGS_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(args, field) && args[field] !== undefined) {
          patch[field] = args[field];
        }
      }
      if (Object.keys(patch).length === 0) {
        throw new Error(`Provide at least one settings field to update: ${SETTINGS_FIELDS.join(', ')}`);
      }
      const applyDefaults = args.applyTemplateDefaults !== false;
      const result = await controller.updateSettings(patch, { applyDefaults });
      return {
        activeResumeId: result.activeResumeId,
        settings: result.settings,
      };
    },

    async ressie_save_checkpoint(args) {
      const label = typeof args.label === 'string' ? args.label : '';
      const result = await controller.saveCheckpoint(label);
      return {
        activeResumeId: result.activeResumeId,
        version: result.version,
      };
    },

    async ressie_generate_latex(args) {
      if (args.template !== undefined && !VALID_TEMPLATE_IDS.includes(args.template)) {
        throw new Error(
          `Invalid template "${args.template}". Must be one of: ${VALID_TEMPLATE_IDS.join(', ')}`
        );
      }
      const result = await controller.generateLatex({
        resumeId: typeof args.resumeId === 'string' && args.resumeId.trim() ? args.resumeId.trim() : undefined,
        template: args.template,
      });
      return {
        resumeId: result.resumeId,
        template: result.template,
        latex: result.latex,
      };
    },
  };
}

function invokeCleanupHandle(handle) {
  if (!handle) return;
  try {
    if (typeof handle === 'function') {
      handle();
    } else if (typeof handle.unregister === 'function') {
      handle.unregister();
    } else if (typeof handle.dispose === 'function') {
      handle.dispose();
    } else if (typeof handle.remove === 'function') {
      handle.remove();
    }
  } catch {
    // Ignore cleanup errors during teardown
  }
}

/**
 * Register all 10 Ressie WebMCP tools on `document.modelContext` (or `navigator.modelContext`
 * fallback) using AbortSignal-based batch cleanup.
 */
export function registerRessieWebMcpTools(controller, { target, doc, nav } = {}) {
  let resolvedTarget = null;
  let apiSource = null;

  if (target && typeof target.registerTool === 'function') {
    resolvedTarget = target;
    if (target === doc?.modelContext) {
      apiSource = 'document.modelContext';
    } else if (target === nav?.modelContext) {
      apiSource = 'navigator.modelContext';
    } else {
      apiSource = 'custom';
    }
  } else {
    const detected = detectWebMcpTarget(doc, nav);
    if (!detected.supported || !detected.target) {
      return {
        supported: false,
        apiSource: null,
        registeredTools: [],
        unregister: () => {},
      };
    }
    resolvedTarget = detected.target;
    apiSource = detected.apiSource;
  }

  if (!controller || typeof controller.getState !== 'function') {
    throw new Error('WebMCP controller with getState() is required');
  }

  const abortController = typeof AbortController === 'function' ? new AbortController() : null;
  const registrationOptions = abortController ? { signal: abortController.signal } : undefined;
  const executors = createToolExecutors(controller);
  const cleanupHandles = [];
  const registeredTools = [];

  for (const spec of WEBMCP_TOOL_SPECS) {
    const executor = executors[spec.name];
    const toolDescriptor = {
      name: spec.name,
      title: spec.title,
      description: spec.description,
      inputSchema: spec.inputSchema,
      annotations: spec.annotations,
      execute: async (rawArgs) => {
        try {
          const args = normalizeArgs(rawArgs);
          const result = await executor(args);
          return toWebMcpResult(result);
        } catch (err) {
          return toWebMcpError(err);
        }
      },
    };

    const handle = registrationOptions
      ? resolvedTarget.registerTool(toolDescriptor, registrationOptions)
      : resolvedTarget.registerTool(toolDescriptor);

    if (handle) {
      cleanupHandles.push(handle);
    }
    registeredTools.push(spec.name);
  }

  let unregistered = false;
  const unregister = () => {
    if (unregistered) return;
    unregistered = true;
    if (abortController && !abortController.signal.aborted) {
      abortController.abort();
    }
    while (cleanupHandles.length > 0) {
      invokeCleanupHandle(cleanupHandles.pop());
    }
  };

  return {
    supported: true,
    apiSource,
    registeredTools,
    unregister,
  };
}
