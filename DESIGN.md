---
name: Ressie
description: A calm, local-first LaTeX résumé workbench — the ledger of drafts and the sheet on the desk.
colors:
  ultramarine: "#2e35d4"
  ultramarine-deep: "#2329b0"
  ultramarine-wash: "#eceefc"
  ultramarine-ink: "#252ba8"
  warm-paper: "#f8f7f4"
  lifted-white: "#ffffff"
  entry-subtle: "#f3f2ee"
  desk-shade: "#eceae4"
  chrome-shade: "#f4f3ef"
  ink: "#16181d"
  muted-slate: "#4d5360"
  hairline: "rgba(22, 24, 29, 0.10)"
  input-line: "rgba(22, 24, 29, 0.16)"
  brass: "#9a6108"
  rust: "#a83418"
  pine: "#236449"
typography:
  display:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui"
    fontSize: "1.625rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  body:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui"
    fontSize: "0.84375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "normal"
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "0.71875rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  sm: "0px"
  md: "0px"
  lg: "0px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "0.75rem"
  lg: "1rem"
  xl: "1.75rem"
components:
  button-primary:
    backgroundColor: "{colors.ultramarine}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "0 0.8125rem"
    height: "2.125rem"
  button-secondary:
    backgroundColor: "{colors.lifted-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 0.8125rem"
    height: "2.125rem"
  card:
    backgroundColor: "{colors.lifted-white}"
    rounded: "{rounded.lg}"
    padding: "0.875rem"
  input:
    backgroundColor: "{colors.lifted-white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0.4375rem 0.625rem"
    height: "2.25rem"
---

# Design System: Ressie

## Overview

**Creative North Star: "The Ledger & the Sheet"**

Ressie is a calm, local-first LaTeX résumé workbench built for daily revision without visual fatigue. The interface pairs warm drafting paper and square architectural geometry with generous breathing room, ink-alpha hairlines, and readable sentence-case labels. Against that quiet field sits exactly one brand colour — **ultramarine** — so every appearance of it signals a real decision (primary action, selection, active tab, focus ring), never decoration.

The second half of the system is **the sheet**. In the split editor, the compiled PDF sits on a recessed desk surface (`--bg-overlay`). That page is the one genuinely physical object in the product, so it carries a real ambient drop shadow describing paper lying on a desk. Everything around it stays flat and quiet so the sheet stands out naturally.

Confirmed anti-references: no gradients, no glass or backdrop blur, no decorative glows, no nested box-in-box border soup, no screaming all-caps micro-eyebrows on form labels, and no rounded corners anywhere in the system.

**Key characteristics:**
- Warm drafting paper (`#f8f7f4`) in light mode and calm charcoal slate (`#121418`) in dark mode — never glaring pure black `#000000` or stark white chrome.
- One brand colour (**ultramarine**) across light and dark modes; pine, brass, and rust strictly report save and compile state.
- Ink-alpha hairlines (`rgba(22, 24, 29, 0.10)` light / `rgba(240, 241, 244, 0.10)` dark) and tonal surface shifts (`--bg-subtle`) replace harsh opaque borders and nested boxes.
- Readable sentence-case `IBM Plex Sans` for interface labels, buttons, tabs, and inputs; `Bricolage Grotesque` for headings; `IBM Plex Mono` with tabular numerals reserved strictly for changing figures, timestamps, counts, code, and compile logs.
- Every corner is square (`--radius-sm/md/lg: 0`), kept as a single reversible token source of truth in `src/styles/variables.css`.

## Colours

Warm, restrained, and low-glare at rest. Ultramarine is the only brand hue; every other hue reports state.

### Primary
- **Ultramarine** (`#2e35d4`, `--accent`): the sole brand accent — primary buttons, focus rings, active filter underlines, hovered card titles, the resize rule, and the active entry's leading focus line. Deepens to **`#2329b0`** on hover.
- **Ultramarine Wash** (`#eceefc`, `--accent-wash`) / **Ultramarine Ink** (`#252ba8`, `--accent-ink`): subtle tint-and-ink pairing for selected tags, chosen template cards, undo banners, and hovered menu items.

### Neutral
- **Warm Paper** (`#f8f7f4`, `--bg-base`): primary page and form canvas.
- **Lifted White** (`#ffffff`, `--bg-surface`): cards, section shells, dialogs, inputs, and pane header bands.
- **Entry Subtle** (`#f3f2ee`, `--bg-subtle`): quiet recessed fill used for entries inside a section card (eliminating nested border clutter), table headers, and modal footers.
- **Desk Shade** (`#eceae4`, `--bg-overlay`): recessed desk surface behind the compiled PDF sheet and card thumbnails.
- **Chrome Shade** (`#f4f3ef`, `--navbar-bg`): the top toolbar, recessed one step below pure-white surfaces.
- **Ink** (`#16181d`, `--tx-primary`), **Secondary** (`#4d5360`, `--tx-secondary`), **Muted** (`#646b78`, `--tx-muted`).
- **Hairline** (`rgba(22, 24, 29, 0.10)`, `--border`) / **Control Line** (`rgba(22, 24, 29, 0.16)`, `--border-muted`).

### Status
Colour outside ultramarine strictly reports state:
- **Pine** (`#236449` light / `#5fc292` dark): saved / synced / exported.
- **Brass** (`#9a6108` light / `#e0b052` dark): saving / compiling in-flight.
- **Rust** (`#a83418` light / `#eb7e57` dark): compile errors, failed saves, and destructive actions (paired with the 3px leading rail on error logs and alerts).

### Dark mode
Dark mode uses calm charcoal slate surfaces (`#121418` base, `#191c22` surface, `#1f232b` subtle entries, `#0d0f13` PDF desk) to avoid harsh pure-black halation. Ultramarine shifts lighter (`#8b93ff` accent with `#444ce0` primary button fill and white button ink) to preserve AA+ contrast cleanly without looking neon.

### Named rules
**The Colour Reports, It Doesn't Decorate Rule.** Ultramarine marks brand identity, active selection, and primary action (`New resume`, `Export PDF`). Pine, brass, and rust appear only when reporting state — for example, the `Save` button stays a quiet neutral surface at rest and only tints pine/brass/rust during active save feedback.

## Typography

- **Display:** `Bricolage Grotesque` — headings, wordmark, draft titles, section titles, and modal titles (`-0.015em` to `-0.025em` tracking).
- **Body & Labels:** `IBM Plex Sans` — prose (`13.5px`), form labels (`12px`, medium, sentence case), inputs (`13px`), buttons, tabs, badges, and menus.
- **Mono:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums`) — reserved strictly for dates, page counts, zoom levels, item/version counts, protocol tags, code snippets, and LaTeX compile logs.

### Named rules
**The Calm Label Rule.** Form labels, pane headers, filter tabs, and status badges are set in readable sentence-case `IBM Plex Sans` rather than tracked 10px uppercase monospace. Monospace is kept for data that aligns or represents code.

**The Tabular Numerals Rule.** Changing numbers — dates, years, page counts, zoom levels, revisions, and filter counts — use tabular `IBM Plex Mono` so controls never shift width as digits change.

## Layout & Workspace Architecture

### Dashboard ("Drafts")
- Single centered scrolling column (`max-width: 1200px`, generous `28px 32px` page padding).
- Header band pairs the draft count & local-first status with **one** primary action (`New resume`) beside quiet secondary actions (`Import`, `Backup`).
- Unified underline filter row (`All`, `Pinned`, `Archived` with tabular counts) aligned with search (including inline clear control) and sort dropdown.
- Full-card clickable draft tiles displaying a desk-framed PDF thumbnail (or minimal typographic sheet placeholder before first compile), crisp single-color pin icon, template label, last-edited date, and inline tag editor. Redundant duplicate "Recent" lists are omitted so the visual grid stays above the fold.

### Split Editor ("Proof" Workspace)
Follows the **edits beside their effect** pattern:
- **Toolbar (56px):** `Drafts` back button, inline-editable active résumé name (repeating the draft identifier from the dashboard), quiet live status pill (`Compiling…`, `Synced`, `Saved`, `Compile error`), and right-aligned actions with `Export PDF` as the single primary button (`Save`, `History`, `.tex`, `MCP`, `Export PDF`, theme toggle). Keyboard shortcuts: `Ctrl/Cmd+S` to save, `Ctrl/Cmd+Enter` to compile.
- **Left pane (Content):** Header band with `Content` title and template switcher. Below sit clean white section cards on warm paper. Inside each section, entries use recessed tonal fills (`--bg-subtle`) with a subtle `2px` ultramarine leading line on `:focus-within` instead of heavy nested borders. Every section provides click/keyboard Move Up & Move Down controls alongside drag-and-drop, item counts when collapsed, and a temporary **Undo** banner when deleting a section.
- **Right pane (Preview):** Header band houses preview controls right next to the sheet (`Auto` toggle, `Compile` button, `Full Screen` button). Below sits the compact page/zoom bar and the physical PDF sheet resting on `--bg-overlay`.
- **Error panel:** Anchored below the form pane with a 3px rust leading rail, copy-log button, and dismiss action.
- **Mobile (`< 640px`):** Toolbar narrows cleanly with an `Edit` / `Preview` toggle and slide-over actions drawer; the Add Section menu becomes a squared bottom sheet; inputs bump to `15px` for comfortable touch entry.

## Elevation & Depth

Mostly flat. Hairlines and tonal steps handle structure; shadow is earned:
- **Ambient** (`--shadow-sm`): resting cards, buttons, and inputs.
- **Hover** (`--shadow-md`): draft cards on hover with a gentle `-2px` lift and ultramarine-tinted hairline.
- **The Sheet** (`--shadow-sheet`): the compiled PDF page and draft thumbnail previews resting on the desk surface.
- **Overlay** (`--shadow-lg`): modals, dropdowns, quick-actions menus, version history drawer, and mobile sheets/drawers.

## Shapes

Every corner stays square (`--radius-sm`, `--radius-md`, `--radius-lg` all resolve to `0` in `src/styles/variables.css`). Components reference the tokens by name so corner geometry remains a single reversible choice.

The signature shape flourish is the **leading rail**:
- `3px` solid rust, pine, or ultramarine rail on alerts, compile error logs, undo banners, and version feedback.
- `2px` ultramarine rail on the currently focused entry card inside the form editor.

## Accessibility & Interaction

- Single-color SVG icons throughout (no emoji badges or raw Unicode `×`/`✕` controls).
- Clear `:focus-visible` outlines (`2px solid var(--accent)`, `2px` offset) across every interactive element.
- Proper `role="dialog"`, `aria-modal="true"`, `role="tablist"`, `aria-selected`, and `role="status"` / `role="alert"` landmarks across modals, drawers, tabs, and live notices.
- `Escape` closes all modals, drawers, fullscreen overlays, and inline editors.
- Click/keyboard Move Up & Move Down alternatives accompany drag-and-drop section reordering.
- All transitions and animations collapse under `prefers-reduced-motion: reduce`.

## Where the System Lives

| File | Holds |
| --- | --- |
| `src/styles/variables.css` | Token layer: warm paper & charcoal slate palette, ultramarine accent, ink-alpha rules, shadows, radii, and fonts. |
| `src/styles/base.css` | Reset, typography rules, calm toolbar, doc-name control, status pill, and button hierarchy. |
| `src/styles/dashboard.css` | Drafts header, underline filter tabs, search bar, desk-framed draft cards, tags, modals, and Help prompt tabs. |
| `src/styles/editor.css` | Split proof workspace, pane control bands, flattened tonal entry cards, undo banner, PDF desk & viewer, error panel, and version history drawer. |
| `src/styles/mcp.css` | MCP Control modal, status grid, tool directory table, Local Bridge controls, and client setup snippets. |
| `src/styles/responsive.css` | Mobile (`< 640px`) drawer & bottom sheet, tablet adjustments, and touch sizing. |
| `index.html` | Loads `Bricolage Grotesque`, `IBM Plex Sans`, and `IBM Plex Mono`, plus matching light/dark `theme-color` meta tags. |
