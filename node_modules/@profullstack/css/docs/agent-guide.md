# Build with Profullstack CSS

This framework treats HTML as the shared interface between the browser, the person reading the code, and the agent generating it. The markup carries meaning and behavior. CSS gives that markup a coherent, responsive visual system.

## The generation loop

1. Describe the page structure with landmarks and native elements.
2. Choose a documented layout primitive (`.container`, `.stack`, `.cluster`, `.grid`, `.split`, or `.section`).
3. Add a documented component (`.card`, `.button`, `.alert`, `.badge`) only where it adds a clear visual role.
4. Reuse `--pf-*` tokens for any page-specific styling.
5. Keep interaction logic in HTML or application code, then verify it with keyboard and assistive technology.

## Why the contract is small

Agents often generate class names that look plausible but do not exist. A bounded vocabulary makes generated markup more predictable: `css/manifest.json` enumerates every supported class and variant. Unknown patterns should be composed from native HTML and existing tokens instead of guessed framework APIs.

## Install

```sh
npm install @profullstack/css
```

```css
@import "@profullstack/css";
```

The package is plain CSS. Import it in the app's global stylesheet, before app-specific rules. No JavaScript setup or runtime dependency is required.

## Page skeleton

```html
<header class="container cluster">
  <a href="/" aria-label="Acme home">Acme</a>
  <nav aria-label="Main navigation">
    <ul class="cluster" role="list">
      <li><a href="/docs">Docs</a></li>
      <li><a href="/pricing">Pricing</a></li>
    </ul>
  </nav>
</header>

<main class="container stack section">
  <header class="stack" data-space="sm">
    <p class="eyebrow">Workspace</p>
    <h1>Good morning, Alex.</h1>
    <p class="muted">A clear sentence explaining this page.</p>
  </header>

  <section class="grid" data-columns="3" aria-label="Workspace summary">
    <article class="card stack" data-space="sm">
      <h2>Projects</h2>
      <p>12 active projects</p>
    </article>
  </section>
</main>
```

## Forms

```html
<form class="stack">
  <div>
    <label for="email">Work email</label>
    <input id="email" name="email" type="email" autocomplete="email"
      aria-describedby="email-hint" required>
    <small id="email-hint">We'll send your invite here.</small>
  </div>
  <button type="submit">Send invite</button>
</form>
```

Provide error text and connect it to its field. Do not use placeholder text as the only label.

## Platform features

The platform layer upgrades native markup in browsers that support it and leaves the baseline everywhere else. Use the markup below and nothing more.

```html
<!-- Anchored popover: placed under the button, flips when space runs out -->
<button type="button" popovertarget="help">What's included?</button>
<div id="help" popover data-anchor>Ten seats, SSO and audit logs.</div>

<!-- Modal dialog with no script: invoker command, light dismiss, animated -->
<button type="button" commandfor="confirm" command="show-modal">Archive</button>
<dialog id="confirm" closedby="any" aria-labelledby="confirm-title">
  <form method="dialog" class="stack">
    <h2 id="confirm-title">Archive this project?</h2>
    <div class="cluster"><button value="yes" data-variant="danger">Archive</button><button value="no" data-variant="secondary">Cancel</button></div>
  </form>
</dialog>

<!-- Carousel: scroll-snap everywhere, native buttons and markers where supported -->
<ul class="carousel" role="list" aria-label="Highlights">
  <li class="card">One</li><li class="card">Two</li><li class="card">Three</li>
</ul>

<!-- Divider lines between grid cells, and a staggered scroll-in -->
<div class="grid" data-columns="3" data-rules>…</div>
<div class="grid" data-reveal>…</div>
```

Automatic upgrades need no markup: a single `<select>` gets a themed picker, a `<textarea>` without `rows` grows with its content, invalid fields turn red only after interaction, `<details>` animates its height, page scroll locks while a modal is open, and same-origin navigations cross-fade. Disable the cross-fade with `@view-transition { navigation: none; }` in the app stylesheet.

Corner shape is one token: `:root { --pf-corner-shape: squircle; }` reshapes cards, buttons, inputs, dialogs, and popovers.

## Widgets

The widgets layer covers the pieces apps keep rebuilding. Compose them from these names only.

```html
<!-- App bar: icon buttons with counts open anchored popovers -->
<button type="button" class="icon-button" aria-label="Cart, 3 items" data-count="3" popovertarget="cart"><svg aria-hidden="true">…</svg></button>
<div id="cart" popover data-anchor>
  <ul role="list" class="stack">
    <li class="media"><span class="thumb">…</span><div><strong>Headphones</strong><small>Qty 1</small></div><span>$189</span></li>
  </ul>
  <a class="button" href="/checkout">Checkout</a>
</div>

<!-- Scroller with arrows; the app pages it with scrollBy() -->
<div class="scroller-frame">
  <button type="button" data-scroll="prev" aria-label="Previous" tabindex="-1">‹</button>
  <ul class="scroller" role="list" aria-label="Trending">
    <li><a class="tile" href="/t/1" data-shape="poster"><img src="/p.jpg" alt=""><strong>Title</strong></a></li>
  </ul>
  <button type="button" data-scroll="next" aria-label="Next" tabindex="-1">›</button>
</div>

<!-- Date range: joined inputs plus a picker in a popover -->
<div class="field-group">
  <input type="date" aria-label="Check in"><span>→</span><input type="date" aria-label="Check out">
  <button type="button" popovertarget="stay" aria-label="Choose dates">📅</button>
</div>
<div id="stay" popover data-anchor><table class="calendar">…</table></div>

<!-- Color: native picker plus preset swatches -->
<div class="swatches" role="radiogroup" aria-label="Brand color">
  <input type="radio" name="c" value="#126b55" style="--swatch: #126b55" aria-label="Teal" checked>
</div>
<input type="color" value="#126b55" aria-label="Custom color">
```

TV apps: set `data-input="tv"` on `<html>`. Build shelves from `section > h2 + .scroller-frame` with `.tile` links; D-pad focus does the rest.

## Theme control

The browser preference is the default. An app with a theme setting can write `data-theme="light"` or `data-theme="dark"` onto the root `<html>` element. The application owns persistence and the control; the stylesheet only provides the colors.

## Reference files

- `css/manifest.json`: stable machine-readable classes, variants, tokens, and rules.
- `docs/tokens.json`: token groups for tooling and design handoff.
- `css/tokens.css`: actual CSS custom property values and theme overrides.
- `examples/`: complete HTML pages using the package.
