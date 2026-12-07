/**
 * Canonical catalog of the 14 local MCP 2026-07-28 server tools.
 * Imported by both `mcp/server.js` and `src/components/McpControlModal.jsx`
 * so tool names, titles, descriptions, and annotations stay in sync.
 */
export const LOCAL_MCP_TOOL_SPECS = [
  {
    name: 'ressie_list_resumes',
    title: 'List Resumes',
    surface: 'local',
    readOnly: true,
    destructive: false,
    idempotent: true,
    description:
      'List saved Ressie resumes with summary metrics, filtering by archive status, tag, or search query.',
  },
  {
    name: 'ressie_get_resume',
    title: 'Get Resume',
    surface: 'local',
    readOnly: true,
    destructive: false,
    idempotent: true,
    description:
      'Read a complete Ressie resume by ID, with optional version checkpoints and compiled LaTeX source.',
  },
  {
    name: 'ressie_create_resume',
    title: 'Create Resume',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: false,
    description:
      'Create a new Ressie resume with optional template, tags, structured content, and layout settings.',
  },
  {
    name: 'ressie_update_resume_meta',
    title: 'Update Resume Metadata',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: true,
    description:
      "Update a resume's display name, tags, pinned flag, or archived status.",
  },
  {
    name: 'ressie_update_header',
    title: 'Update Resume Header',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: true,
    description:
      'Partially update contact header fields (name, phone, email, linkedin, website) for a resume.',
  },
  {
    name: 'ressie_update_settings',
    title: 'Update Resume Settings',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: true,
    description:
      'Update template selection, font size, margins, and Deedy section spacing for a resume.',
  },
  {
    name: 'ressie_manage_section',
    title: 'Manage Resume Section',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: false,
    description: 'Add, update, remove, or reorder sections in a Ressie resume.',
  },
  {
    name: 'ressie_manage_entry',
    title: 'Manage Section Entry',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: false,
    description: 'Add, update, or remove a single entry inside a resume section.',
  },
  {
    name: 'ressie_replace_resume_content',
    title: 'Replace Resume Content',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: true,
    description:
      'Replace full structured content (and optionally settings) for a resume with an automatic safety checkpoint.',
  },
  {
    name: 'ressie_duplicate_resume',
    title: 'Duplicate Resume',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: false,
    description:
      'Clone an existing resume into a new independent resume for job tailoring or experimentation.',
  },
  {
    name: 'ressie_delete_resume',
    title: 'Delete or Archive Resume',
    surface: 'local',
    readOnly: false,
    destructive: true,
    idempotent: false,
    description:
      'Archive a resume by default (recoverable), or permanently delete it when permanent: true AND confirm: true.',
  },
  {
    name: 'ressie_manage_versions',
    title: 'Manage Resume Versions',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: false,
    description:
      'List, save, rename, restore (with safety checkpoint), or delete version checkpoints for a resume.',
  },
  {
    name: 'ressie_generate_latex',
    title: 'Generate LaTeX Source',
    surface: 'local',
    readOnly: true,
    destructive: false,
    idempotent: true,
    description:
      "Compile a stored resume (by ID) or inline resume data into a complete LaTeX (.tex) document using Ressie's template builders.",
  },
  {
    name: 'ressie_import_export',
    title: 'Import, Export & Validate Resumes',
    surface: 'local',
    readOnly: false,
    destructive: false,
    idempotent: false,
    description:
      'Validate, import, or export single Ressie resume JSON or full Ressie 1.0 backup JSON.',
  },
];

export const LOCAL_MCP_TOOL_BY_NAME = Object.fromEntries(
  LOCAL_MCP_TOOL_SPECS.map((spec) => [spec.name, spec])
);
