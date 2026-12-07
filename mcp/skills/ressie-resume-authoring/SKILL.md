---
name: ressie-resume-authoring
description: Author, structure, and compile resumes in Ressie using its structured JSON schema, 5 section types, 4 LaTeX templates, and safe checkpoint workflows.
---

# Ressie Resume Authoring

Use this workflow when creating, importing, converting, or editing resumes in Ressie via MCP.

## Core Principles

1. **Always write structured Ressie JSON, never raw LaTeX.** Ressie's four template builders automatically escape special LaTeX characters (`\`, `{`, `}`, `$`, `%`, `#`, `&`, `_`, `^`, `~`) and normalize URLs in `\href`. Putting raw LaTeX commands inside fields will double-escape them into literal text.
2. **Preserve history before bulk changes.** Before using `ressie_replace_resume_content`, either rely on its built-in safety checkpoint (`skipSafetyCheckpoint: false`, the default) or save an explicit checkpoint with `ressie_manage_versions` (`action: 'save'`).
3. **Verify compilation after structural edits.** Always finish major edits by calling `ressie_generate_latex` (or reading `ressie://resumes/{id}/latex`) to confirm the generated `.tex` source is clean, complete, and uses the intended template.

## Recommended Tool Workflow

1. **Discover state**: Call `ressie_list_resumes` or read `ressie://resumes` and `ressie://templates`.
2. **Create or inspect**:
   - New resume: `ressie_create_resume` with `name`, `template` (`jakes`, `awesomecv`, `deedy`, or `harvard`), optional `tags`, `data`, and `settings`.
   - Existing resume: `ressie_get_resume` with `id`.
3. **Targeted edits vs. bulk replacement**:
   - Contact info only -> `ressie_update_header`
   - Template / font size / margins -> `ressie_update_settings` (set `applyTemplateDefaults: true` when switching templates to load sensible spacing defaults)
   - Add/rename/remove/reorder sections -> `ressie_manage_section`
   - Add/edit/remove a single job, project, degree, skill row, or certification -> `ressie_manage_entry`
   - Full CV conversion or multi-section rewrite -> `ressie_replace_resume_content`
4. **Compile & verify**: Call `ressie_generate_latex` and check header links, section order, date formatting, and bullet density.

## Date Range Rules

Every `education`, `experience`, and `projects` entry uses a structured `dateRange` object:

- `startMonth` / `endMonth`: Optional 3-letter English abbreviations ONLY: `Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec` (or `""` to omit month). Full month names like `"January"` are stripped during normalization.
- `startYear` / `endYear`: 4-digit year strings such as `"2023"` (or `""`).
- `present`: Boolean (`true` renders `"Present"` as the end date and overrides `endMonth`/`endYear`).

## Detailed Reference

Read `references/schema-and-templates.md` in this skill for exact field shapes across all 5 section types (`education`, `experience`, `projects`, `skills`, `certifications`) and defaults for all 4 LaTeX templates.
