# Changelog

## 0.4.0 — 2026-12-02

Looks: whole-page art directions, opt-in.

- Add `css/looks.css` in a new `pf.looks` cascade layer (after platform, before utilities), exported as `@profullstack/css/looks` and NOT imported by default.
- `data-look` on `<html>`: `neon`, `matrix`, `terminal`, `amber`, `synthwave`, `geocities`, `vaporwave`. Each re-points the `--pf-*` tokens so every component and widget follows, then adds its decoration (glow, scanlines, grid floor, star tiles, window chrome). Motion stops under `prefers-reduced-motion`.
- Two hooks: `[data-look-marquee]` (the geocities banner) and `canvas[data-look-fx]` (background canvas; `startMatrixRain()` in `examples/examples.js` draws the matrix rain).
- New example: `examples/looks.html`, one page with a look switcher.
- Manifest contract 1.3.0 (`looks` section and entrypoint).

## 0.3.1 — 2026-12-02

- New example: `examples/charts.html`, an analytics dashboard drawn with [@profullstack/charts](https://profullstack.com/charts/) 0.3 and laid out with the framework's cards, grid, badges, `.segmented` theme switch and tables. Charts 0.3 reads the `--pf-*` tokens, so light, dark and `data-theme` carry over with no extra CSS.
- README: a "Charts" section.

## 0.3.0 — 2026-12-02

Widgets layer and TV mode.

- Add `css/widgets.css` in a new `pf.widgets` cascade layer (after components, before platform), imported by default and exported as `@profullstack/css/widgets`.
- Scrollers: `.scroller` (horizontal or `data-axis="block"`) with scroll-driven edge fades, and `.scroller-frame` previous/next arrows that hide at each end.
- TV mode: `data-input="tv"` on `<html>` for 10-foot sizes, overscan-safe inset, loud `:focus` rings, zooming `.tile` focus and always-visible arrows.
- `.tile`, `.icon-button` with `data-count`, `.menu`, `.media`, `.thumb`, `.avatar`, `.avatar-group`.
- Dates: `table.calendar` pickers (today, chosen, range, outside days), `data-view="month"` display with `.event` chips, styled native date and time inputs, `.field-group` for ranges and add-ons.
- Color: styled `input[type="color"]` and `.swatches` radio groups.
- Switch (`role="switch"`), `.segmented`, ARIA tabs, `.toasts`, `.breadcrumbs`, `.pagination`, `.steps`, `.skeleton`, `.stat` with `data-trend`, `.ring`, `.rating`, `.dropzone`, `.timeline`, and a three-pane `.inbox`.
- `.cluster[data-justify]`.
- New examples: `widgets.html`, `tv.html`, `calendar.html`, `inbox.html`, with `examples/examples.js` for app behaviour (scroller paging, tabs, D-pad navigation, toasts, date picking, color picking). The package itself still ships no JavaScript.
- Manifest contract 1.2.0 (new components and an `inputModes.tv` entry).

## 0.2.1 — 2026-12-02

- Docs: install from npm (`npm install @profullstack/css`) and link the hosted stylesheet; drop the pre-release local-checkout instructions.

## 0.2.0 — 2026-12-02

Platform layer: the newest CSS on the same semantic markup, all progressive enhancement.

- Add `css/platform.css` in a new `pf.platform` cascade layer, imported by default and exported as `@profullstack/css/platform`.
- Theme single `<select>` controls with `appearance: base-select`; grow `<textarea>` elements without `rows` via `field-sizing: content`; show errors with `:user-invalid`.
- Animate `<details>` height, dialog and popover entry and exit (`@starting-style`), and lock page scroll while a modal dialog is open.
- Style `[popover]`, and anchor `[popover][data-anchor]` to its invoking button with flip fallbacks.
- Add `.carousel`: scroll snap everywhere, native `::scroll-button` and `::scroll-marker` controls where supported.
- Add `data-rules` (CSS gap decorations) on `.grid` and `.cluster`, and `data-reveal` scroll-in staggered by `sibling-index()`.
- Cross-fade same-origin navigations with `@view-transition`; trim button and badge text to cap height; add `hanging-punctuation` in prose.
- Add `--pf-corner-shape` and `--pf-carousel-item` tokens.
- Fix `.badge` stretching to full width inside `.stack`.
- Add `examples/platform.html`; manifest contract 1.1.0.

## 0.1.0 — 2026-10-30

Initial source release.

- Add semantic CSS defaults, layout primitives, native controls, and reusable patterns.
- Add light and dark color tokens, reduced-motion support, and visible keyboard focus.
- Add a machine-readable framework manifest, token catalog, and agent usage contract.
- Add launch page, rendered documentation, and example interfaces.
- Publish under the MIT license.

