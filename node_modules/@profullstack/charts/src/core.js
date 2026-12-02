// Shared plumbing: data normalizing, colors, DOM helpers and the accessibility layer
// (description, live region, data table) every chart uses.
import { format as d3format } from 'd3-format';
import { utcFormat } from 'd3-time-format';

/**
 * Okabe-Ito based palette: distinguishable with the common forms of color blindness and
 * at least 3:1 against white. Override with CSS custom properties --pfc-c0 ... --pfc-c7.
 */
export const PALETTE = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#7A5195', '#6B6B6B'];

/** Each series also gets a dash pattern, so lines never rely on color alone. */
export const DASHES = ['', '6 3', '2 3', '10 3 2 3', '1 2', '8 2 2 2 2 2', '4 4', '12 4'];

export const color = (i) => `var(--pfc-c${i % PALETTE.length}, ${PALETTE[i % PALETTE.length]})`;

let uid = 0;
export const nextId = (p = 'pfc') => `${p}-${++uid}`;

export function resolveEl(target) {
  if (typeof target === 'string') {
    const el = document.querySelector(target);
    if (!el) throw new Error(`@profullstack/charts: no element matches "${target}"`);
    return el;
  }
  return target;
}

export function h(tag, attrs = {}, ...children) {
  const svg = SVG_TAGS.has(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) el.append(c);
  return el;
}

const SVG_TAGS = new Set(['svg', 'g', 'path', 'line', 'rect', 'circle', 'ellipse', 'text', 'tspan', 'title', 'desc', 'polyline', 'polygon', 'defs', 'linearGradient', 'stop', 'clipPath', 'pattern']);

const isDateLike = (v) => v instanceof Date || (typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+Z?)?/.test(v) && !Number.isNaN(Date.parse(v)));

/**
 * Accepts everything a person is likely to have and returns series:
 *   [3, 1, 4]                         -> one series, x = index
 *   { apples: 3, pears: 5 }           -> labels and values
 *   [{ month: 'Jan', sales: 3, costs: 2 }] -> x = first key, y = every other numeric key
 *   [{ name: 'A', values: [...] }]    -> explicit series
 */
export function normalize(data, opts = {}) {
  let rows = data;
  let { x, y } = opts;
  if (rows == null) rows = [];
  if (!Array.isArray(rows)) {
    rows = Object.entries(rows).map(([label, value]) => ({ label, value }));
    x ??= 'label';
    y ??= 'value';
  } else if (typeof rows[0] === 'number' || rows[0] == null) {
    rows = rows.map((value, index) => ({ index, value }));
    x ??= 'index';
    y ??= 'value';
  }
  const first = rows[0] ?? {};
  x ??= Object.keys(first)[0];
  const ys = y ? [].concat(y) : Object.keys(first).filter((k) => k !== x && typeof first[k] === 'number');
  const xType = rows.every((r) => typeof r[x] === 'number') ? 'number' : rows.length && rows.every((r) => isDateLike(r[x])) ? 'time' : 'category';
  const parseX = xType === 'time' ? (v) => (v instanceof Date ? v : new Date(v)) : (v) => v;
  const labels = opts.labels ?? {};
  const series = ys.map((key, i) => ({
    key,
    name: labels[key] ?? key,
    index: i,
    color: opts.colors?.[i] ?? color(i),
    dash: DASHES[i % DASHES.length],
    values: rows.map((r) => ({ x: parseX(r[x]), y: r[key] == null || r[key] === '' ? null : +r[key], row: r })),
  }));
  return { rows, x, ys, xType, series };
}

export function makeFormat(f, fallback) {
  if (typeof f === 'function') return f;
  if (typeof f === 'string') {
    if (f.includes('%')) {
      try { if (/%[a-zA-Z]/.test(f)) return utcFormat(f); } catch { /* fall through */ }
    }
    return d3format(f);
  }
  return fallback;
}

export const defaultNumber = (v) => {
  if (v == null || Number.isNaN(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e9) return d3format('.3~s')(v).replace('G', 'B');
  if (a >= 1e4) return d3format(',.0f')(v);
  if (a >= 100) return d3format(',.2~f')(v);
  return d3format(',.4~g')(v);
};

export function defaultX(xType) {
  if (xType === 'time') return (d) => (d.getUTCHours() || d.getUTCMinutes() ? utcFormat('%b %-d %H:%M')(d) : utcFormat('%b %-d, %Y')(d));
  if (xType === 'number') return defaultNumber;
  return String;
}

/** One line description of a chart for screen readers, built from the data. */
export function describe(kind, n, fmtY, fmtX) {
  const parts = [];
  for (const s of n.series) {
    const vals = s.values.filter((v) => v.y != null);
    if (!vals.length) continue;
    const min = vals.reduce((a, b) => (b.y < a.y ? b : a));
    const max = vals.reduce((a, b) => (b.y > a.y ? b : a));
    let part = `${s.name}: ${vals.length} values, lowest ${fmtY(min.y)} at ${fmtX(min.x)}, highest ${fmtY(max.y)} at ${fmtX(max.x)}`;
    if (kind === 'line' || kind === 'area') {
      const a = vals[0].y;
      const b = vals[vals.length - 1].y;
      part += `, from ${fmtY(a)} to ${fmtY(b)}`;
      if (a) part += ` (${b >= a ? 'up' : 'down'} ${Math.abs(((b - a) / a) * 100).toFixed(1)}%)`;
    }
    parts.push(part);
  }
  return `${kind[0].toUpperCase()}${kind.slice(1)} chart. ${parts.join('. ')}.`;
}

/** A <details> data table under the chart: visible on demand, read by every screen reader. */
export function dataTable(n, fmtX, fmtY, caption) {
  const head = h('tr', {}, h('th', { scope: 'col', text: n.x }), n.series.map((s) => h('th', { scope: 'col', text: s.name })));
  const body = n.rows.map((_, i) =>
    h('tr', {}, h('th', { scope: 'row', text: fmtX(n.series[0]?.values[i]?.x) }), n.series.map((s) => h('td', { text: fmtY(s.values[i].y) }))),
  );
  return h(
    'details',
    { class: 'pfc-table' },
    h('summary', { text: 'Data table' }),
    h('div', { class: 'pfc-table-scroll' }, h('table', {}, caption ? h('caption', { text: caption }) : null, h('thead', {}, head), h('tbody', {}, body))),
  );
}

/** Frame every chart shares: figure, title, live region, tooltip. */
export function frame(el, opts, kind) {
  el.replaceChildren();
  el.classList.add('pfc');
  const id = nextId();
  const fig = h('figure', { class: `pfc-figure pfc-type-${kind}`, 'aria-labelledby': opts.title ? `${id}-title` : null });
  if (opts.title) fig.append(h('figcaption', { class: 'pfc-title', id: `${id}-title`, text: opts.title }));
  const plot = h('div', { class: 'pfc-plot' });
  const tip = h('div', { class: 'pfc-tooltip', role: 'presentation', hidden: true });
  const live = h('div', { class: 'pfc-sr', 'aria-live': 'polite', 'aria-atomic': 'true' });
  plot.append(tip);
  fig.append(plot, live);
  el.append(fig);
  return { id, fig, plot, tip, live };
}

export function showTip(tip, plot, html, x, y) {
  tip.innerHTML = html;
  tip.hidden = false;
  const pw = plot.clientWidth;
  const tw = tip.offsetWidth;
  const left = x + 14 + tw > pw ? Math.max(0, x - 14 - tw) : x + 14;
  tip.style.transform = `translate(${left}px, ${Math.max(0, y - 10)}px)`;
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Re-render on container resize; returns a disconnect function. */
export function onResize(el, fn) {
  if (typeof ResizeObserver === 'undefined') return () => {};
  let w = el.clientWidth;
  let raf = 0;
  const ro = new ResizeObserver(() => {
    if (el.clientWidth === w) return;
    w = el.clientWidth;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fn);
  });
  ro.observe(el);
  return () => ro.disconnect();
}

export const width = (el, opts) => opts.width ?? (el.clientWidth || 640);
