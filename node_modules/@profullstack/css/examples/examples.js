// Behaviour for the example pages only.
//
// @profullstack/css ships no JavaScript: this file is the kind of app code a
// real page would carry, kept short so each piece can be copied on its own.
// Every block is independent and does nothing when its markup is absent.

const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 1. Scroller arrows: page the row by most of its width, and disable an
//    arrow at the matching end.
for (const frame of $$('.scroller-frame')) {
  const scroller = frame.querySelector('.scroller');
  if (!scroller) continue;
  const prev = frame.querySelector('[data-scroll="prev"]');
  const next = frame.querySelector('[data-scroll="next"]');
  const vertical = scroller.dataset.axis === 'block';
  const rtl = getComputedStyle(scroller).direction === 'rtl';
  const behavior = reduceMotion ? 'auto' : 'smooth';

  const page = (dir) => {
    const amount = (vertical ? scroller.clientHeight : scroller.clientWidth) * 0.85 * dir;
    scroller.scrollBy(vertical ? { top: amount, behavior } : { left: rtl ? -amount : amount, behavior });
  };

  const sync = () => {
    const max = vertical ? scroller.scrollHeight - scroller.clientHeight : scroller.scrollWidth - scroller.clientWidth;
    const pos = Math.abs(vertical ? scroller.scrollTop : scroller.scrollLeft);
    if (prev) prev.disabled = pos <= 2;
    if (next) next.disabled = pos >= max - 2;
  };

  prev?.addEventListener('click', () => page(-1));
  next?.addEventListener('click', () => page(1));
  scroller.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(scroller);
  sync();
}

// 2. Tabs: arrow keys move between tabs, the chosen tab shows its panel.
for (const list of $$('[role="tablist"]')) {
  const tabs = $$('[role="tab"]', list);
  const select = (tab, focus = false) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    }
    if (focus) tab.focus();
  };
  list.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) select(tab);
  });
  list.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    select(tabs[(to + tabs.length) % tabs.length], true);
  });
  select(tabs.find((t) => t.getAttribute('aria-selected') === 'true') ?? tabs[0]);
}

// 3. Spatial navigation for <html data-input="tv">. TV browsers move focus
//    with the D-pad themselves; this lets a keyboard's arrow keys do the
//    same on a desktop so the page can be tried without a television.
if (document.documentElement.dataset.input === 'tv') {
  const focusable = 'a[href], button:not(:disabled), input, select, textarea, [tabindex]:not([tabindex="-1"])';
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  document.addEventListener('keydown', (e) => {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
    const from = document.activeElement;
    if (from?.matches('input:not([type="radio"]):not([type="checkbox"]), textarea, select')) return;
    if (from?.closest('[role="tablist"]')) return;
    const a = (from && from !== document.body ? from : document.body).getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best = null;
    let bestScore = Infinity;
    for (const el of $$(focusable)) {
      if (el === from || el.tabIndex < 0 || !visible(el) || el.closest('[hidden], [inert]')) continue;
      const b = el.getBoundingClientRect();
      const dx = b.left + b.width / 2 - ax;
      const dy = b.top + b.height / 2 - ay;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 4) continue;
      const across = Math.abs(dir[0] ? dy : dx);
      const score = along + across * 3;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (!best) return;
    e.preventDefault();
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  });
}

// 4. Toasts: <button data-toast="Message" data-tone="success">.
const toasts = document.querySelector('.toasts');
for (const button of $$('[data-toast]')) {
  button.addEventListener('click', () => {
    if (!toasts) return;
    const toast = document.createElement('li');
    toast.className = 'alert';
    if (button.dataset.tone) toast.dataset.tone = button.dataset.tone;
    toast.textContent = button.dataset.toast;
    toasts.append(toast);
    setTimeout(() => toast.remove(), 4000);
  });
}

// 5. Calendar pickers: <table class="calendar" data-pick="single|range"
//    data-target="input-id">. Buttons carry data-date="YYYY-MM-DD".
for (const table of $$('table.calendar[data-pick]')) {
  const range = table.dataset.pick === 'range';
  const targets = (table.dataset.target ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id));
  let chosen = $$('button[aria-pressed="true"]', table).map((b) => b.dataset.date).sort();

  const paint = () => {
    const [start, end] = chosen;
    for (const b of $$('button[data-date]', table)) {
      const d = b.dataset.date;
      b.setAttribute('aria-pressed', String(chosen.includes(d)));
      const between = range && start && end && d > start && d < end;
      b.parentElement.toggleAttribute('data-in-range', Boolean(between));
    }
    targets.forEach((input, i) => {
      if (input) input.value = chosen[i] ?? '';
    });
  };

  table.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-date]');
    if (!b) return;
    const d = b.dataset.date;
    if (!range || chosen.length !== 1) chosen = [d];
    else chosen = [chosen[0], d].sort();
    paint();
    const popover = table.closest('[popover]');
    if (popover && (!range || chosen.length === 2)) popover.hidePopover();
  });
  paint();
}

// 6. Color picker: keep the swatches, the native input, the hex readout
//    and the preview in step.
for (const picker of $$('[data-color-picker]')) {
  const input = picker.querySelector('input[type="color"]');
  const output = picker.querySelector('output');
  const preview = picker.querySelector('[data-color-preview]');
  const show = (value) => {
    if (input) input.value = value;
    if (output) output.value = value.toUpperCase();
    if (preview) preview.style.setProperty('--pf-color-primary', value);
  };
  input?.addEventListener('input', () => {
    show(input.value);
    for (const radio of $$('.swatches input', picker)) radio.checked = radio.value === input.value;
  });
  for (const radio of $$('.swatches input', picker)) radio.addEventListener('change', () => show(radio.value));
  if (input) show(input.value);
}

// 7. Quantity steppers in .field-group: buttons with data-step="-1|1".
for (const button of $$('.field-group [data-step]')) {
  button.addEventListener('click', () => {
    const input = button.parentElement.querySelector('input[type="number"]');
    if (!input) return;
    if (Number(button.dataset.step) > 0) input.stepUp();
    else input.stepDown();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

// 8. Theme switch: radios named "theme" set data-theme on <html>.
for (const radio of $$('input[name="theme"]')) {
  radio.addEventListener('change', () => {
    if (radio.value === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = radio.value;
  });
}

// 9. Inbox: choosing a message marks it current and read.
for (const list of $$('.inbox > section')) {
  list.addEventListener('click', (e) => {
    const item = e.target.closest('.media');
    if (!item) return;
    e.preventDefault();
    for (const other of $$('.media[aria-current]', list)) other.removeAttribute('aria-current');
    item.setAttribute('aria-current', 'true');
    item.removeAttribute('data-unread');
    const subject = item.querySelector("[data-subject]")?.textContent;
    const heading = list.parentElement.querySelector('article h2');
    if (subject && heading) heading.textContent = subject;
  });
}

// 10. Looks: matrix rain into canvas[data-look-fx] while data-look="matrix".
//     One still frame under prefers-reduced-motion. Returns a stop function.
export function startMatrixRain(canvas = document.querySelector('canvas[data-look-fx]')) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789ABCDEF<>/$#';
  const size = 16;
  let drops = [];
  const resize = () => {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    drops = Array.from({ length: Math.ceil(canvas.width / size) }, () => Math.random() * -50);
  };
  const frame = () => {
    if (document.documentElement.dataset.look !== 'matrix') return ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${size}px monospace`;
    drops.forEach((y, i) => {
      ctx.fillStyle = Math.random() > 0.975 ? '#d7ffe0' : '#00ff41';
      ctx.fillText(glyphs[(Math.random() * glyphs.length) | 0], i * size, y * size);
      drops[i] = y * size > canvas.height && Math.random() > 0.975 ? 0 : y + 1;
    });
  };
  resize();
  addEventListener('resize', resize);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 80; i++) frame();
    return () => removeEventListener('resize', resize);
  }
  const t = setInterval(frame, 55);
  return () => { clearInterval(t); removeEventListener('resize', resize); };
}

// 11. Look switch: radios named "look" set data-look on <html>.
for (const radio of $$('input[name="look"]')) {
  radio.addEventListener('change', () => { document.documentElement.dataset.look = radio.value; });
}
if (document.querySelector('canvas[data-look-fx]')) startMatrixRain();
