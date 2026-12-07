# Ressie Schema & LaTeX Templates Reference

## Top-Level Resume Record

- `metadata`: `{ id, name, template, tags, pinned, archived, createdAt, lastEditedAt }`
- `data`: `{ header, sections }`
- `settings`: `{ template, fontSize, marginTop, marginBottom, marginLeft, marginRight, deedyColumnRatio, deedySectionSpacing }`
- `versions`: up to `20` saved checkpoints (`{ versionId, timestamp, label, isManual, data, settings }`)

## Header Shape (`data.header`)

| Field | Type | Notes |
| --- | --- | --- |
| `name` | `string` | Candidate full name |
| `phone` | `string` | Plain text phone number |
| `email` | `string` | Email address (`mailto:` generated automatically) |
| `linkedin` | `string` | URL or handle (`https://` prepended automatically if omitted; `awesomecv` extracts handle) |
| `website` | `string` | Portfolio, GitHub, or personal URL (`https://` prepended if omitted) |

## Section Types (`data.sections`)

Each section has `{ id, type, title, entries }`. Section `id`s are generated automatically on add (e.g. `sec-...`). Supported `type` values:

1. **`education`** (default title: `"Education"`):
   - Entry: `{ id, institution, location, degree, dateRange }`
2. **`experience`** (default title: `"Experience"`):
   - Entry: `{ id, role, company, location, dateRange, bullets: string[] }`
3. **`projects`** (default title: `"Projects"`):
   - Entry: `{ id, name, tech, link, dateRange, bullets: string[] }`
4. **`skills`** (default title: `"Technical Skills"`):
   - Entry: `{ id, label, value }` (e.g., `label: "Languages"`, `value: "TypeScript, Python, Go"`)
5. **`certifications`** (default title: `"Awards / Certifications"`):
   - Entry: `{ id, text, url }` (`url` optional; when set, renders underlined hyperlink)

## LaTeX Templates (`settings.template`)

| ID | Label | Paper / Style | Template Defaults |
| --- | --- | --- | --- |
| `jakes` | Jake's Resume | `letterpaper`, classic single-column technical resume | `fontSize: "11"`, margins `"0.5"` in |
| `awesomecv` | Awesome-CV | `a4paper`, modern typographic CV (`awesome-cv.cls`) | `fontSize: "11"` |
| `deedy` | Deedy Resume | `letterpaper`, compact blue-accented resume | `fontSize: "10"`, top/bottom `"0.6"`, left/right `"0.65"`, `deedyColumnRatio: "0.34,0.66"`, `deedySectionSpacing: "8"` |
| `harvard` | Harvard CV | `letterpaper`, traditional academic / business CV with centered headers | `fontSize: "11"`, top/bottom `"0.6"`, left/right `"0.65"` |

## LaTeX Escaping Notes

- Ressie automatically escapes `\ { } $ % # & _ ^ ~` across all plain-text fields.
- Never write `\%`, `\&`, `\textbf{...}`, or `\href{...}{...}` in JSON values; pass plain text like `"Reduced p99 latency by 42% across Redis & Postgres"` and `"https://github.com/user/repo"`.
