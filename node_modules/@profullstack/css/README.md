# @profullstack/css

**A calmer CSS contract for people and agents.**

Project and source: https://github.com/profullstack/css

Build accessible, responsive interfaces from semantic HTML. Get useful defaults for type, forms, tables, buttons, cards, and color themes without shipping a JavaScript runtime or learning a sprawling class vocabulary.

> Small vocabulary. Native HTML. Interfaces that stay readable after the first draft.

## Install

```sh
npm install @profullstack/css
```

```css
@import "@profullstack/css";
```

Or use the stylesheet directly from a CDN:

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@profullstack/css/css/profullstack.css">
```

## What you get

- Semantic elements with considered defaults, plus seven predictable layout primitives.
- Light and dark palettes that follow `prefers-color-scheme`, with explicit theme overrides.
- Useful styles for forms, buttons, tables, disclosures, dialogs, status messages, and cards.
- Visible keyboard focus and reduced-motion support.
- CSS custom properties for product-level branding.
- A machine-readable manifest and an `AGENTS.md` generation contract.
- A platform layer with the newest CSS on the same markup: themed `<select>`, auto-growing textareas, animated `<details>` and dialogs, anchored popovers, a no-script carousel, gap rules, scroll reveal, view transitions, and squircle corners. Each one is progressive enhancement.
- A widgets layer: scrollers with previous/next arrows, a TV (10-foot) mode, cart and menu dropdowns, icon buttons with counts, calendars and date pickers, a color picker, switches, segmented controls, tabs, toasts, breadcrumbs, pagination, steps, stats, progress rings, ratings, drop zones, timelines and a three-pane inbox.
- No JavaScript, build step, or runtime dependencies.

## Quick start

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@profullstack/css/css/profullstack.css">

<main class="container stack section">
  <header class="stack" data-space="sm">
    <p class="eyebrow">Project overview</p>
    <h1>Make the next step obvious.</h1>
    <p class="muted">A short, useful description belongs here.</p>
  </header>

  <section class="grid" data-columns="2" aria-label="Project status">
    <article class="card stack" data-space="sm">
      <h2>Build quality</h2>
      <p>All checks are passing.</p>
      <span class="badge" data-tone="success">Healthy</span>
    </article>
    <article class="card stack" data-space="sm">
      <h2>Next review</h2>
      <p>Thursday at 10:30 AM.</p>
      <a class="button" href="/reviews">Open review</a>
    </article>
  </section>
</main>
```

## Agent-ready by design

The framework publishes a finite vocabulary instead of asking code generators to guess. Read `AGENTS.md` for the short contract and `css/manifest.json` for exact class names, data attributes, snippets, theme rules, and accessibility guidance. When a pattern is missing, compose native elements and existing tokens; keep behavior in your app.

## Customize

Override tokens after importing the framework:

```css
:root {
  --pf-color-primary: #4a42c4;
  --pf-color-primary-hover: #3932a5;
  --pf-radius-md: 1rem;
  --pf-content-width: 78rem;
}
```

To select a theme explicitly, set an attribute on the root element:

```html
<html lang="en" data-theme="dark">
```

Available theme values: `light`, `dark`. Without an attribute, the user's system preference wins.

## Platform layer

`css/platform.css` is imported by default and upgrades native markup where the browser supports it. Older browsers keep the baseline, and nothing depends on JavaScript.

| Feature | Markup | CSS behind it |
| --- | --- | --- |
| Themed select picker | `<select>` | `appearance: base-select`, `::picker(select)` |
| Auto-growing textarea | `<textarea>` without `rows` | `field-sizing: content` |
| Errors after interaction | `required`, `type="email"`, … | `:user-invalid` |
| Animated disclosure | `<details>` | `::details-content`, `interpolate-size` |
| Animated dialog + scroll lock | `<dialog>` with `commandfor`, `closedby="any"` | `@starting-style`, `allow-discrete`, `:has(dialog:modal)` |
| Anchored popover | `<div popover data-anchor>` | anchor positioning, `position-try-fallbacks` |
| Carousel | `<ul class="carousel">` | scroll snap, `::scroll-button`, `::scroll-marker` |
| Gap rules | `.grid[data-rules]`, `.cluster[data-rules]` | CSS gap decorations |
| Scroll reveal | `[data-reveal]` | `animation-timeline: view()`, `sibling-index()` |
| Page cross-fade | same-origin links | `@view-transition` |
| Optical centring | buttons, badges | `text-box: trim-both cap alphabetic` |
| Corner shapes | `--pf-corner-shape: squircle` | `corner-shape` |

See `examples/platform.html` for all of them on one page.

## Widgets layer

`css/widgets.css` (imported by default, also `@profullstack/css/widgets`) styles composed pieces from the same tokens. It is still plain CSS: paging a scroller, switching tabs or picking a date is app code, and `examples/examples.js` shows each one in a few lines.

| Widget | Markup |
| --- | --- |
| Scroller with arrows | `.scroller-frame` > `button[data-scroll="prev"]`, `ul.scroller`, `button[data-scroll="next"]`; `data-axis="block"` for a column |
| Media tile | `a.tile[data-shape="poster\|square"]`, art first |
| TV mode | `<html data-input="tv">` |
| Icon button + count | `button.icon-button[data-count="3"][aria-label="Cart, 3 items"]` |
| Menu | `ul.menu` in a `[popover]` or `<dialog>` |
| List row | `.media` (art, body, aside), `.thumb`, `.avatar`, `.avatar-group` |
| Calendar | `table.calendar` (picker) or `table.calendar[data-view="month"]` with `.event` chips |
| Joined controls | `.field-group` (date ranges, steppers, URL add-ons) |
| Color | `input[type="color"]`, `.swatches` radios with `--swatch` |
| Switch | `input[type="checkbox"][role="switch"]` |
| Segmented | `.segmented[role="radiogroup"]` of labels wrapping radios |
| Tabs | `[role="tablist"]`, `[role="tab"][aria-selected]`, `[role="tabpanel"]` |
| Status | `.toasts`, `.steps`, `.skeleton`, `.stat` + `[data-trend]`, `.ring` with `--value` |
| Navigation | `nav.breadcrumbs`, `nav.pagination` |
| Input | `.rating` (radios, 5 to 1), `label.dropzone` around a file input |
| Feed | `ol.timeline` with `data-tone` |
| Inbox | `.inbox` > `nav`, `section`, `article` |

### TV and remote controls

Set `data-input="tv"` on `<html>` for a 10-foot interface: larger type and targets, an overscan-safe inset, a loud `:focus` ring that also shows on TV browsers without `:focus-visible`, zooming tiles and always-visible scroller arrows. TV browsers move focus with the D-pad, so make every item a real link or button and keep the arrows at `tabindex="-1"`. `examples/tv.html` adds a short spatial-navigation script so the arrow keys behave like a remote on a desktop. The framework uses cascade layers, so TV browsers need Chromium 99 or newer.

See `examples/widgets.html`, `examples/tv.html`, `examples/calendar.html` and `examples/inbox.html`.

## Charts

For charts, use [@profullstack/charts](https://profullstack.com/charts/) 0.3 or newer. It reads the `--pf-*` tokens (ink, muted ink, surface, border, focus, success and danger, radius and the sans font), so its charts match the page in light, dark and either `data-theme` with no extra CSS, and its canvas trading chart repaints when the theme changes. Put each chart in a `.card` and give its element a height.

```html
<article class="card stack">
  <h2>Revenue</h2>
  <div id="revenue" style="min-height: 220px"></div>
</article>
<script type="module">
  import $ from 'https://unpkg.com/@profullstack/charts@0.3.0/dist/charts.js';
  $('#revenue').chart('area', [{ month: 'Jan', revenue: 31000 }, { month: 'Feb', revenue: 34500 }]);
</script>
```

See `examples/charts.html`.

## Documentation

- `docs/agent-guide.md` — complete generation and usage guide.
- `css/manifest.json` — machine-readable framework contract.
- `docs/tokens.json` — token values and theme pairs for tooling.
- `examples/` — complete sample pages.
- `docs/index.html` — rendered documentation.

## Scope

This is a CSS foundation, not a component runtime. It styles native `<dialog>` and form controls, menus, tabs, calendars and scrollers, but does not open dialogs, validate inputs, submit forms, switch tabs or page a scroller. Use semantic HTML and add application behavior where it belongs.

## License

MIT. Independent implementation; not affiliated with Pico CSS.

## Looks (opt-in)

Whole-page art directions for launch pages, landing pages and anything that should not look like a dashboard:

```html
<link rel="stylesheet" href="https://unpkg.com/@profullstack/css/css/profullstack.css">
<link rel="stylesheet" href="https://unpkg.com/@profullstack/css/css/looks.css">
<html data-look="geocities">
```

| `data-look` | |
| --- | --- |
| `neon` | pink and cyan tubes on black, flickering headline |
| `matrix` | green monospace on black; add `<canvas data-look-fx>` and `startMatrixRain()` from `examples/examples.js` for the rain |
| `terminal` | a CLI session: `$` prompt, blinking block cursor, window dots on cards |
| `amber` | 1983 phosphor CRT with scanlines |
| `synthwave` | 80s sunset, chrome headline, moving grid floor |
| `geocities` | 90s homepage: stars, Comic Sans, bevels, `[data-look-marquee]` banner |
| `vaporwave` | pastel 95 desktop, window chrome on cards |

A look re-points the `--pf-*` tokens, so every component follows; it sets its own `color-scheme`, and all motion stops under `prefers-reduced-motion`. See `examples/looks.html`.
