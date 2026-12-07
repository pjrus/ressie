---
name: ressie-job-tailoring
description: Tailor an existing Ressie resume to a specific job description safely, preserving factual accuracy while optimizing ATS keywords, bullet impact, and layout fit.
---

# Ressie Job Tailoring

Use this workflow when adapting an existing Ressie resume for a target role or auditing it for ATS readiness.

## Non-Negotiable Accuracy Rules

1. **Never fabricate experience, titles, dates, metrics, or skills.** Only highlight, rephrase, reorder, or quantify facts already supported by the candidate's base resume or user-provided context.
2. **Fork or checkpoint before tailoring.**
   - Default to `ressie_duplicate_resume` (e.g. `"Backend Engineer - Acme"` with tag `"tailored"`) so the master resume remains untouched.
   - If tailoring in-place, save a manual checkpoint first with `ressie_manage_versions` (`action: 'save'`).

## Tailoring Workflow

1. **Inspect baseline**: Read the source resume via `ressie_get_resume` (or `ressie://resumes/{id}`).
2. **Extract job requirements**: Separate must-have technical skills, domain responsibilities, seniority signals, and exact phrasing from the job description.
3. **Create working copy**: Call `ressie_duplicate_resume` with a role-specific `name` and relevant `tags` (e.g. `["tailored", "company-name"]`).
4. **Tailor section by section**:
   - **Section order** (`ressie_manage_section` `action: 'reorder'`): Put the highest-signal sections first (e.g. `experience` -> `projects` -> `skills` -> `education` for experienced candidates; `education` -> `experience` -> `projects` -> `skills` for students/new grads).
   - **Experience & Project bullets** (`ressie_manage_entry` `action: 'update'`): Lead with strong past-tense action verbs, align terminology with the job description where truthful, and surface measurable outcomes (`Verb + Scope/Method + Impact`).
   - **Technical Skills** (`ressie_manage_entry`): Surface matching tools/languages early in each category row; remove irrelevant noise if tight on space.
5. **Tune page fit & compile**: Adjust `fontSize` / margins via `ressie_update_settings` if needed (e.g. `10`pt or `0.5`in margins in `jakes`/`harvard`/`deedy`), then call `ressie_generate_latex` to verify clean compilation.

## ATS Audit Checklist

Consult `references/ats-checklist.md` before finalizing any tailored resume.
