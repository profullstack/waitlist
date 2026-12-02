# Profullstack CSS: agent usage contract

This file is the short, stable interface guide for coding agents working in a project that uses `@profullstack/css`.

## First moves

1. Read the nearby page and preserve its existing framework and conventions.
2. Import `@profullstack/css` once from the app's global stylesheet.
3. Build the page with semantic HTML and native controls first.
4. Use only the layout classes, component classes, data attributes, and tokens listed in `css/manifest.json`.
5. Keep behavior in the app. This package styles markup; it does not ship JavaScript. `examples/examples.js` shows the few lines a scroller, tabs, toasts or a date picker need.

## Markup contract

- Use `main`, `nav`, `header`, `footer`, `section`, `article`, `form`, `label`, `button`, `a`, `table`, `details`, and other native elements according to their meaning.
- Use `<button>` for an action and `<a href>` for navigation. Never create clickable `div` elements.
- Give every form control a visible `<label>`. Connect hints and errors with `aria-describedby`; mark invalid fields with `aria-invalid="true"`.
- Keep a logical heading order. A page has one clear `h1`; section headings follow it.
- Put accessible status text in the document. Color and icons alone do not communicate state.
- Do not invent framework class names. If a pattern is missing, compose native elements and existing tokens, then document the addition in the project.

## Supported layout vocabulary

`container`, `prose`, `stack`, `cluster`, `grid`, `split`, and `section` are the complete layout primitives. Use `data-space="sm|lg"` on `.stack` and `data-columns="2|3|4"` on `.grid` when needed. Add `data-rules` to `.grid` or `.cluster` for divider lines in the gaps, and `data-reveal` to `.grid`, `.stack`, or `.cluster` for a staggered scroll-in. Layouts adapt to narrow screens without breakpoint classes.

## Supported component vocabulary

- `.card` for a bordered surface.
- `.button` for a link styled as a button; native `<button>` is already styled.
- `data-variant="secondary|ghost|danger"` for button variants.
- `.alert` with `role="status"` or `role="alert"` when appropriate; use `data-tone="success|warning|danger"` for status tone.
- `.badge` for a short label; use `data-tone="success|warning|danger"` when tone adds meaning.
- `.carousel` on a `<ul role="list">` of items for a horizontal scroll-snap row; the browser adds previous/next buttons and dot markers where supported.
- `[popover]` for a light surface opened by `<button popovertarget="id">`; add `data-anchor` (or `data-anchor="top|end"`) to place it next to that button.
- Native controls, tables, details/summary, progress, meter, and dialog elements receive baseline styling. Open dialogs with `<button commandfor="id" command="show-modal">`; add `closedby="any"` for light dismiss.

## Widgets layer

`css/widgets.css` (imported automatically) adds composed pieces. Use these names exactly:

- `.scroller` on a list of focusable items (`data-axis="block"` for vertical); wrap in `.scroller-frame` with `<button data-scroll="prev|next" tabindex="-1">` arrows that the app wires to `scrollBy()`.
- `.tile` on a link or button whose first child is the art; `data-shape="poster|square"`.
- `.icon-button` with an SVG and an `aria-label`; `data-count` draws a count bubble (repeat the count in the label).
- `.menu` (a `<ul>`) inside a `[popover]` or `<dialog>`; `<hr>` between groups, `<li><small>` group labels.
- `.media` rows (art, body, aside) with `.thumb` or `.avatar`; `.avatar-group`; `data-truncate` for one-line bodies.
- `table.calendar` for pickers (buttons with `aria-current="date"`, `aria-pressed="true"`, `td[data-in-range]`, `td[data-outside]`) and `table.calendar[data-view="month"]` with `.event` chips (`data-tone`).
- `.field-group` to join inputs, buttons and `<span>` add-ons.
- `input[type="color"]`, `.swatches` radios with `style="--swatch: #hex"` and an `aria-label`.
- `input[type="checkbox"][role="switch"]`, `.segmented` (labels wrapping radios), `[role="tablist"]` tabs.
- `.toasts` live region, `.steps`, `.skeleton`, `.stat` with `[data-trend="up|down"]`, `.ring` with `--value`.
- `nav.breadcrumbs`, `nav.pagination` (`aria-current="page"`), `.rating`, `label.dropzone`, `ol.timeline`, `.inbox`.
- `.cluster[data-justify="between|end|center"]`.

For TV apps set `data-input="tv"` on `<html>`. Make every item a real link or button so the D-pad can reach it.

## Platform layer

`css/platform.css` (imported automatically) adds the newest CSS to the same markup: themed `<select>` pickers, auto-growing textareas, `:user-invalid` errors, animated `<details>`, dialog and popover entry animations, scroll lock under a modal, anchored popovers, native carousel controls, gap decorations, scroll reveal, cross-document view transitions, and optical text trimming in buttons and badges. Every feature is guarded by `@supports` or a media query, so do not add fallbacks or JavaScript for them. Set `--pf-corner-shape: squircle|bevel|scoop|notch` to reshape every surface.

## Tokens and themes

Use `--pf-*` custom properties from `css/tokens.css` for colors, spacing, type, borders, and radii. Do not hard-code a second palette. The default follows the operating system theme. Set `data-theme="light"` or `data-theme="dark"` on `<html>` to choose explicitly.

## Accessibility and behavior

Keep keyboard focus visible. Preserve native keyboard behavior. Respect `prefers-reduced-motion`. Do not imply that CSS opens dialogs, validates forms, submits data, or makes a navigation menu interactive; implement those behaviors with native HTML or application code.

## Machine-readable reference

For exact spellings and snippets, read `css/manifest.json`. For the complete human guide, read `docs/agent-guide.md` and `README.md`.

## Looks layer (opt-in)

`css/looks.css` (`@profullstack/css/looks`, not imported by default) adds `data-look="neon|matrix|terminal|amber|synthwave|geocities|vaporwave"` on `<html>`. Use only those values. Hooks: `[data-look-marquee]` (one child with the text) and `canvas[data-look-fx]` (matrix rain via `startMatrixRain()` in `examples/examples.js`). Do not hand-write a parallel neon or retro palette; pick a look.
