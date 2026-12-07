# Ressie ATS & Quality Checklist

## 1. Contact & Header Hygiene
- Full name present in `header.name` (avoid empty name; `awesomecv` splits first/last on the final space).
- Valid email address in `header.email`.
- Clean LinkedIn / GitHub / portfolio links without broken whitespace or tracking query parameters.
- Phone number consistently formatted.

## 2. Structural & Chronological Consistency
- Sections use canonical types (`education`, `experience`, `projects`, `skills`, `certifications`) with clear headings.
- Reverse-chronological order within `experience` and `education` (most recent first).
- All `dateRange` months use valid 3-letter codes (`Jan`..`Dec`), and current roles use `present: true`.
- Empty placeholder bullets (`""`) removed from `bullets` arrays.

## 3. Keyword & Impact Alignment
- Core must-have keywords from the job description appear naturally in `skills` and `experience`/`projects` bullets where genuinely applicable.
- Acronyms and full terms paired cleanly when helpful (e.g., `"Continuous Integration (CI/CD)"`).
- Each experience bullet follows **Action Verb + Technical Context + Quantified/Observable Outcome** and avoids first-person pronouns (`I`, `my`, `we`).
- Top 2 bullets per recent role carry the strongest scope and measurable impact.

## 4. Plain-Text Safety (LaTeX Escaping)
- No raw LaTeX escapes (`\%`, `\&`, `\_`) or macros (`\textbf{...}`) stored inside JSON strings (Ressie escapes all text automatically).
- No markdown syntax (`**bold**`, `*italic*`, backticks) inside bullet strings—plain text renders cleanly in LaTeX.

## 5. Density & Page Budget
- Target ~350–650 words (`approxWordCount` in summary) for a tight 1-page technical resume (`jakes` or `deedy`), or 1–2 pages for academic/senior CVs (`harvard` / `awesomecv`).
- Standard roles carry 3–5 concise bullets; older roles carry 1–3 bullets.
- Re-compile with `ressie_generate_latex` after final edits and confirm no missing fields or malformed entries.
