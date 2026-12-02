// More chart types: histogram, heatmap, calendar, gauge, radar, treemap, funnel,
// waterfall, barh (ranking), boxplot, stat (KPI tile) and depth (order book).
// Same contract as the basic charts: a written description, keyboard navigation with
// announcements, a data table, and update/set/destroy.
import { scaleLinear, scaleBand, scaleQuantize } from 'd3-scale';
import { bin as d3bin, quantile, ascending, median } from 'd3-array';
import { arc as d3arc, area as d3area, line as d3line, curveStepAfter, curveStepBefore } from 'd3-shape';
import { hierarchy, treemap as d3treemap, treemapSquarify } from 'd3-hierarchy';
import { utcFormat } from 'd3-time-format';
import { h, frame, showTip, esc, onResize, width, color, makeFormat, defaultNumber, defaultX, normalize, dataTable } from './core.js';
import { baseApi, keyNav, legend, KEYS_HELP, sparkline } from './basic.js';

// ---------- shared helpers ----------

function chartType(kind, draw) {
  return (el, data, opts = {}) => {
    const state = { kind, data, opts: { ...opts }, hidden: new Set() };
    let stop = () => {};
    const render = () => draw(el, state.data, state.opts, state, render);
    render();
    if (state.opts.width == null && kind !== 'stat') stop = onResize(el, render);
    return baseApi(el, state, render, () => stop());
  };
}

const svgRoot = (W, H, label) => h('svg', { class: 'pfc-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });

/**
 * Hover + keyboard for a list of marks: [{ node?, text, html?, at: [x, y] }].
 * `nearest` hovers the closest mark by x anywhere over the svg.
 */
function interact(f, svg, marks, o, kind, { nearest = false } = {}) {
  let active = -1;
  const set = (i, announce) => {
    marks.forEach((m, j) => m.node?.classList.toggle('pfc-on', j === i));
    active = i;
    if (i < 0 || !marks[i]) { f.tip.hidden = true; return; }
    const m = marks[i];
    showTip(f.tip, f.plot, m.html ?? esc(m.text), m.at[0], m.at[1]);
    if (announce) f.live.textContent = m.text;
  };
  if (nearest) {
    svg.addEventListener('pointermove', (e) => {
      const mx = e.clientX - svg.getBoundingClientRect().left;
      let best = -1;
      let bd = Infinity;
      marks.forEach((m, i) => { const d = Math.abs(m.at[0] - mx); if (d < bd) { bd = d; best = i; } });
      set(best);
    });
    svg.addEventListener('pointerleave', () => set(-1));
  } else {
    marks.forEach((m, i) => {
      m.node?.addEventListener('pointerenter', () => set(i));
      m.node?.addEventListener('pointerleave', () => set(-1));
    });
  }
  f.plot.tabIndex = 0;
  f.plot.setAttribute('role', 'group');
  f.plot.setAttribute('aria-label', `${o.title ?? kind + ' chart'}. ${KEYS_HELP}`);
  keyNav(f.plot, () => marks.length, () => active, set);
}

function table(headers, rows) {
  return h('details', { class: 'pfc-table' }, h('summary', { text: 'Data table' }),
    h('div', { class: 'pfc-table-scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, headers.map((t) => h('th', { scope: 'col', text: t })))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => (i === 0 ? h('th', { scope: 'row', text: c }) : h('td', { text: c })))))))));
}

/** Label/value pairs from {a: 1} | [1, 2] | rows. */
function pairs(data, o) {
  const n = normalize(data, o);
  const fx = makeFormat(o.xFormat, defaultX(n.xType));
  return (n.series[0]?.values ?? []).map((v) => ({ label: fx(v.x), value: v.y ?? 0, row: v.row }));
}

function axisY(g, y, iw, fmt, count = 5) {
  const ga = h('g', { class: 'pfc-axis pfc-axis-y', 'aria-hidden': 'true' });
  for (const t of y.ticks(count)) {
    ga.append(h('line', { class: t === 0 ? 'pfc-zero' : 'pfc-grid', x1: 0, x2: iw, y1: y(t), y2: y(t) }));
    ga.append(h('text', { x: -8, y: y(t), dy: '0.32em', 'text-anchor': 'end', text: fmt(t) }));
  }
  g.append(ga);
}

function axisBand(g, x, ih, labels) {
  const gx = h('g', { class: 'pfc-axis pfc-axis-x', transform: `translate(0,${ih})`, 'aria-hidden': 'true' });
  gx.append(h('line', { class: 'pfc-domain', x1: 0, x2: x.range()[1] }));
  const every = Math.max(1, Math.ceil((labels.length * 60) / (x.range()[1] || 1)));
  labels.forEach((l, i) => { if (i % every === 0) gx.append(h('text', { x: x(l) + x.bandwidth() / 2, y: 20, 'text-anchor': 'middle', text: l })); });
  g.append(gx);
}

function axisLinearX(g, x, ih, fmt, iw) {
  const gx = h('g', { class: 'pfc-axis pfc-axis-x', transform: `translate(0,${ih})`, 'aria-hidden': 'true' });
  gx.append(h('line', { class: 'pfc-domain', x1: 0, x2: iw }));
  for (const t of x.ticks(Math.max(2, Math.floor(iw / 90)))) gx.append(h('text', { x: x(t), y: 20, 'text-anchor': 'middle', text: fmt(t) }));
  g.append(gx);
}

const leftFor = (y, fmt) => Math.max(...y.ticks(5).map((t) => fmt(t).length)) * 7 + 14;
const pct = (v, total) => (total ? `${((v / total) * 100).toFixed(1)}%` : '0%');

// ---------- histogram ----------

export const histogram = chartType('histogram', (el, data, o) => {
  const f = frame(el, o, 'histogram');
  const W = width(el, o);
  const H = o.height ?? 300;
  const key = o.value ?? (Array.isArray(o.y) ? o.y[0] : o.y);
  let vals;
  if (Array.isArray(data) && data.length && typeof data[0] === 'object') {
    const k = key ?? Object.keys(data[0]).find((c) => typeof data[0][c] === 'number');
    vals = data.map((r) => +r[k]);
  } else vals = (Array.isArray(data) ? data : Object.values(data ?? {})).map(Number);
  vals = vals.filter(Number.isFinite).sort(ascending);
  const fx = makeFormat(o.format, defaultNumber);
  const b = d3bin();
  if (o.bins) b.thresholds(o.bins);
  const bins = vals.length ? b(vals) : [];
  const y = scaleLinear().domain([0, Math.max(1, ...bins.map((d) => d.length))]).nice();
  const m = { top: 12, right: 18, bottom: 30, left: leftFor(y, String) };
  const iw = Math.max(10, W - m.left - m.right);
  const ih = Math.max(10, H - m.top - m.bottom);
  y.range([ih, 0]);
  const x = scaleLinear().domain(bins.length ? [bins[0].x0, bins[bins.length - 1].x1] : [0, 1]).range([0, iw]);
  const top = bins.reduce((a, d) => (d.length > (a?.length ?? -1) ? d : a), null);
  const label = o.description ?? (vals.length
    ? `Histogram of ${vals.length} values from ${fx(vals[0])} to ${fx(vals[vals.length - 1])}, median ${fx(median(vals))}. Most common range ${fx(top.x0)} to ${fx(top.x1)} with ${top.length} values.`
    : 'Histogram, no data.');
  const svg = svgRoot(W, H, label);
  const g = h('g', { transform: `translate(${m.left},${m.top})` });
  svg.append(g);
  axisY(g, y, iw, String);
  axisLinearX(g, x, ih, fx, iw);
  const marks = bins.map((d) => {
    const node = h('rect', { class: 'pfc-bar', x: x(d.x0) + 0.5, y: y(d.length), width: Math.max(1, x(d.x1) - x(d.x0) - 1), height: ih - y(d.length), style: `fill:${o.color ?? color(0)}` });
    g.append(node);
    const text = `${fx(d.x0)} to ${fx(d.x1)}: ${d.length} value${d.length === 1 ? '' : 's'}`;
    return { node, text, at: [m.left + (x(d.x0) + x(d.x1)) / 2, m.top + y(d.length)] };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'histogram');
  if (o.table !== false) f.fig.append(table(['Range', 'Count'], bins.map((d) => [`${fx(d.x0)} to ${fx(d.x1)}`, String(d.length)])));
});

// ---------- heatmap ----------

const SEQ = ['#eef4fb', '#6baed6', '#08306b'];
const DIV = ['#b35806', '#f7f7f7', '#2166ac'];

function heatScale(lo, hi, colors) {
  if (colors) return scaleLinear().domain(colors.length === 3 ? [lo, (lo + hi) / 2, hi] : [lo, hi]).range(colors).clamp(true);
  if (lo < 0 && hi > 0) return scaleLinear().domain([lo, 0, hi]).range(DIV).clamp(true);
  return scaleLinear().domain([lo, (lo + hi) / 2, hi]).range(SEQ).clamp(true);
}

function luminance(c) {
  const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(c);
  if (!m) return 1;
  return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255;
}

function scaleLegend(sc, fmt) {
  const [lo, hi] = [sc.domain()[0], sc.domain()[sc.domain().length - 1]];
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => sc(lo + (hi - lo) * t)).join(', ');
  return h('div', { class: 'pfc-scale', 'aria-hidden': 'true' }, h('span', { text: fmt(lo) }), h('i', { style: `background:linear-gradient(90deg, ${stops})` }), h('span', { text: fmt(hi) }));
}

export const heatmap = chartType('heatmap', (el, data, o) => {
  const f = frame(el, o, 'heatmap');
  const fmt = makeFormat(o.format, defaultNumber);
  let cells;
  let xs;
  let ys;
  if (data && !Array.isArray(data) && Array.isArray(data.values)) {
    xs = data.x.map(String);
    ys = data.y.map(String);
    cells = ys.flatMap((yy, r) => xs.map((xx, c) => ({ x: xx, y: yy, v: data.values[r]?.[c] ?? null })));
  } else {
    const rows = data ?? [];
    const keys = Object.keys(rows[0] ?? {});
    const kx = o.x ?? keys[0];
    const ky = o.y ?? keys[1];
    const kv = o.value ?? keys.find((k) => k !== kx && k !== ky && typeof rows[0][k] === 'number') ?? keys[2];
    cells = rows.map((r) => ({ x: String(r[kx]), y: String(r[ky]), v: r[kv] == null ? null : +r[kv] }));
    xs = [...new Set(cells.map((c) => c.x))];
    ys = [...new Set(cells.map((c) => c.y))];
  }
  const vals = cells.map((c) => c.v).filter((v) => v != null);
  const lo = o.min ?? Math.min(...vals, 0);
  const hi = o.max ?? Math.max(...vals, 1);
  const sc = heatScale(lo, hi, o.colors);
  const W = width(el, o);
  const left = Math.min(W * 0.3, Math.max(...ys.map((s) => s.length)) * 7 + 12);
  const m = { top: 6, right: 6, bottom: 26, left };
  const iw = Math.max(10, W - m.left - m.right);
  const cellH = Math.max(14, Math.min(36, iw / Math.max(1, xs.length)));
  const H = o.height ?? Math.round(ys.length * cellH + m.top + m.bottom);
  const ih = H - m.top - m.bottom;
  const x = scaleBand().domain(xs).range([0, iw]).padding(0.04);
  const y = scaleBand().domain(ys).range([0, ih]).padding(0.04);
  const best = cells.reduce((a, c) => (c.v != null && (a == null || c.v > a.v) ? c : a), null);
  const worst = cells.reduce((a, c) => (c.v != null && (a == null || c.v < a.v) ? c : a), null);
  const label = o.description ?? (best ? `Heatmap, ${ys.length} rows by ${xs.length} columns. Highest ${fmt(best.v)} at ${best.y}, ${best.x}. Lowest ${fmt(worst.v)} at ${worst.y}, ${worst.x}.` : 'Heatmap, no data.');
  const svg = svgRoot(W, H, label);
  const g = h('g', { transform: `translate(${m.left},${m.top})` });
  svg.append(g);
  const ga = h('g', { class: 'pfc-axis', 'aria-hidden': 'true' });
  for (const yy of ys) ga.append(h('text', { x: -6, y: y(yy) + y.bandwidth() / 2, dy: '0.32em', 'text-anchor': 'end', text: yy }));
  const every = Math.max(1, Math.ceil((xs.length * 40) / iw));
  xs.forEach((xx, i) => { if (i % every === 0) ga.append(h('text', { x: x(xx) + x.bandwidth() / 2, y: ih + 18, 'text-anchor': 'middle', text: xx })); });
  g.append(ga);
  const showText = o.labels ?? (x.bandwidth() >= 30 && y.bandwidth() >= 16);
  const marks = cells.map((c) => {
    const fill = c.v == null ? 'transparent' : sc(c.v);
    const node = h('rect', { class: 'pfc-cell', x: x(c.x), y: y(c.y), width: x.bandwidth(), height: y.bandwidth(), rx: 2, style: `fill:${fill}` });
    g.append(node);
    if (showText && c.v != null) {
      g.append(h('text', { class: 'pfc-cell-label', x: x(c.x) + x.bandwidth() / 2, y: y(c.y) + y.bandwidth() / 2, dy: '0.35em', 'text-anchor': 'middle', 'aria-hidden': 'true', style: `fill:${luminance(fill) < 0.55 ? '#fff' : '#1f2328'}`, text: fmt(c.v) }));
    }
    return { node, text: `${c.y}, ${c.x}: ${c.v == null ? 'no value' : fmt(c.v)}`, at: [m.left + x(c.x) + x.bandwidth() / 2, m.top + y(c.y)] };
  });
  f.plot.prepend(svg);
  f.fig.insertBefore(scaleLegend(sc, fmt), f.plot.nextSibling);
  interact(f, svg, marks, o, 'heatmap');
  if (o.table !== false) f.fig.append(table(['', ...xs], ys.map((yy) => [yy, ...xs.map((xx) => { const c = cells.find((k) => k.x === xx && k.y === yy); return c?.v == null ? '–' : fmt(c.v); })])));
});

// ---------- calendar heatmap ----------

const DAY = 864e5;
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

export const calendar = chartType('calendar', (el, data, o) => {
  const f = frame(el, o, 'calendar');
  const counts = new Map();
  const add = (d, v = 1) => { const t = d instanceof Date ? d : new Date(d); if (!Number.isNaN(+t)) counts.set(dayKey(t), (counts.get(dayKey(t)) ?? 0) + v); };
  if (Array.isArray(data)) {
    for (const r of data) {
      if (r instanceof Date || typeof r === 'string' || typeof r === 'number') add(r); // a list of events
      else add(r[o.x ?? 'date'], +(r[o.value ?? 'value'] ?? 1));
    }
  } else for (const [k, v] of Object.entries(data ?? {})) add(k, +v);
  const keys = [...counts.keys()].sort();
  const end = new Date(o.to ?? (keys.length ? keys[keys.length - 1] : dayKey(Date.now())));
  const endT = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  let startT = o.from ? +new Date(o.from) : endT - 364 * DAY;
  startT -= new Date(startT).getUTCDay() * DAY; // weeks start Sunday
  const days = [];
  for (let t = startT; t <= endT; t += DAY) days.push({ t, k: dayKey(t), v: counts.get(dayKey(t)) ?? 0 });
  const weeks = Math.ceil(days.length / 7);
  const W = width(el, o);
  const left = 30;
  const top = 16;
  const cell = o.cell ?? Math.max(6, Math.min(15, Math.floor((W - left - 4) / weeks) - 2));
  const gap = 2;
  const H = top + 7 * (cell + gap) + 4;
  const svgW = Math.min(W, left + weeks * (cell + gap) + 4);
  const max = Math.max(1, ...days.map((d) => d.v));
  const shades = o.colors ?? ['#c6e48b', '#7bc96f', '#239a3b', '#196127'];
  const q = scaleQuantize().domain([1, max]).range(shades);
  const fill = (v) => (v <= 0 ? 'var(--pfc-empty, rgba(127,127,127,0.15))' : q(v));
  const fmt = makeFormat(o.format, defaultNumber);
  const unit = o.unit ?? '';
  const fday = utcFormat('%a, %b %-d, %Y');
  const total = days.reduce((a, d) => a + d.v, 0);
  const active = days.filter((d) => d.v > 0);
  const busiest = days.reduce((a, d) => (d.v > a.v ? d : a), days[0]);
  const label = o.description ?? `Calendar from ${fday(new Date(days[0].t))} to ${fday(new Date(endT))}: ${fmt(total)}${unit ? ' ' + unit : ''} over ${active.length} active days.${busiest?.v ? ` Busiest ${fday(new Date(busiest.t))} with ${fmt(busiest.v)}.` : ''}`;
  const svg = svgRoot(svgW, H, label);
  const g = h('g', { 'aria-hidden': 'true', class: 'pfc-axis' });
  svg.append(g);
  ['Mon', 'Wed', 'Fri'].forEach((d, i) => g.append(h('text', { x: 0, y: top + (i * 2 + 1) * (cell + gap) + cell / 2, dy: '0.32em', text: d })));
  let lastMonth = -1;
  const monthLabels = [];
  const marks = days.map((d, i) => {
    const wk = Math.floor(i / 7);
    const dow = i % 7;
    const cx = left + wk * (cell + gap);
    const cy = top + dow * (cell + gap);
    const mo = new Date(d.t).getUTCMonth();
    if (dow === 0 && mo !== lastMonth) {
      if (wk < weeks - 1) monthLabels.push({ wk, x: cx, text: utcFormat('%b')(new Date(d.t)) });
      lastMonth = mo;
    }
    const node = h('rect', { class: 'pfc-cell', x: cx, y: cy, width: cell, height: cell, rx: 2, style: `fill:${fill(d.v)}` });
    svg.append(node);
    return { node, text: `${fday(new Date(d.t))}: ${fmt(d.v)}${unit ? ' ' + unit : ''}`, at: [cx + cell / 2, cy] };
  });
  // A partial first month would collide with the next label: drop labels < 3 weeks apart.
  monthLabels.forEach((ml, i) => {
    if (monthLabels[i + 1] && monthLabels[i + 1].wk - ml.wk < 3) return;
    g.append(h('text', { x: ml.x, y: 10, text: ml.text }));
  });
  f.plot.prepend(svg);
  f.fig.insertBefore(h('div', { class: 'pfc-scale pfc-steps', 'aria-hidden': 'true' }, h('span', { text: 'Less' }),
    [fill(0), ...shades].map((c) => h('b', { style: `background:${c}` })), h('span', { text: 'More' })), f.plot.nextSibling);
  interact(f, svg, marks, o, 'calendar');
  if (o.table !== false) f.fig.append(table(['Day', unit || 'Value'], active.map((d) => [fday(new Date(d.t)), fmt(d.v)])));
});

// ---------- gauge ----------

export const gauge = chartType('gauge', (el, data, o) => {
  const f = frame(el, o, 'gauge');
  const d = typeof data === 'object' && data !== null ? data : { value: data };
  const min = d.min ?? o.min ?? 0;
  const max = d.max ?? o.max ?? 100;
  const value = Math.max(min, Math.min(max, +d.value || 0));
  const fmt = makeFormat(o.format, defaultNumber);
  const W = width(el, o);
  const H = o.height ?? 200;
  const r = Math.max(30, Math.min(W / 2 - 10, H * 0.62));
  const a0 = -Math.PI * 0.75;
  const a1 = Math.PI * 0.75;
  const t = (value - min) / (max - min || 1);
  const bands = o.bands ?? null; // [{ to: 50, color: '...' }, ...]
  let fill = o.color ?? color(0);
  if (bands) fill = (bands.find((b) => value <= b.to) ?? bands[bands.length - 1]).color;
  const arc = d3arc().innerRadius(r * 0.78).outerRadius(r).cornerRadius(r * 0.05);
  const text = `${o.label ?? o.title ?? 'Value'}: ${fmt(value)} on a scale of ${fmt(min)} to ${fmt(max)} (${Math.round(t * 100)}%)`;
  const svg = h('svg', { class: 'pfc-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  const g = h('g', { transform: `translate(${W / 2},${r + 8})` });
  svg.append(g);
  if (bands) {
    let from = min;
    for (const b of bands) {
      const s = a0 + ((from - min) / (max - min)) * (a1 - a0);
      const e = a0 + ((Math.min(b.to, max) - min) / (max - min)) * (a1 - a0);
      g.append(h('path', { d: d3arc().innerRadius(r * 1.03).outerRadius(r * 1.08)({ startAngle: s, endAngle: e }), style: `fill:${b.color}`, opacity: 0.7 }));
      from = b.to;
    }
  }
  g.append(h('path', { class: 'pfc-track', d: arc({ startAngle: a0, endAngle: a1 }) }));
  g.append(h('path', { d: arc({ startAngle: a0, endAngle: a0 + t * (a1 - a0) }), style: `fill:${fill}` }));
  g.append(h('text', { class: 'pfc-center-value', y: 4, 'text-anchor': 'middle', text: fmt(value) }));
  if (o.label) g.append(h('text', { class: 'pfc-center-label', y: 24, 'text-anchor': 'middle', text: o.label }));
  const ex = Math.sin(a1) * r * 0.89;
  const ey = -Math.cos(a1) * r * 0.89 + 18;
  g.append(h('text', { class: 'pfc-center-label', x: -ex, y: ey, 'text-anchor': 'middle', text: fmt(min) }));
  g.append(h('text', { class: 'pfc-center-label', x: ex, y: ey, 'text-anchor': 'middle', text: fmt(max) }));
  f.plot.prepend(svg);
  // A real meter role, so assistive tech reads it as a value in a range.
  Object.entries({ role: 'meter', 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': value, 'aria-valuetext': text, 'aria-label': o.title ?? o.label ?? 'Gauge' })
    .forEach(([k, v]) => f.plot.setAttribute(k, v));
});

// ---------- radar ----------

export const radar = chartType('radar', (el, data, o, state, render) => {
  const f = frame(el, o, 'radar');
  const n = normalize(data, o);
  const fmt = makeFormat(o.format, defaultNumber);
  const fx = makeFormat(o.xFormat, String);
  const axes = n.series[0]?.values.map((v) => fx(v.x)) ?? [];
  const vis = n.series.filter((s) => !state.hidden.has(s.key));
  const W = width(el, o);
  const H = o.height ?? Math.min(360, W);
  const r = Math.max(30, Math.min(W, H) / 2 - 42);
  const cx = W / 2;
  const cy = H / 2;
  const max = o.max ?? Math.max(1, ...n.series.flatMap((s) => s.values.map((v) => v.y ?? 0)));
  const k = axes.length;
  const pt = (i, val) => { const a = (i / k) * 2 * Math.PI; const rr = (val / max) * r; return [cx + Math.sin(a) * rr, cy - Math.cos(a) * rr]; };
  const desc = o.description ?? `Radar chart, ${k} axes: ${axes.join(', ')}. ` + vis.map((s) => {
    const best = s.values.reduce((a, v, i) => ((v.y ?? -Infinity) > (s.values[a].y ?? -Infinity) ? i : a), 0);
    return `${s.name} strongest on ${axes[best]} (${fmt(s.values[best].y)})`;
  }).join('. ') + '.';
  const svg = svgRoot(W, H, desc);
  const grid = h('g', { 'aria-hidden': 'true' });
  for (const lv of [0.25, 0.5, 0.75, 1]) grid.append(h('polygon', { class: 'pfc-grid', fill: 'none', points: axes.map((_, i) => pt(i, max * lv).join(',')).join(' ') }));
  axes.forEach((a, i) => {
    const [x2, y2] = pt(i, max);
    grid.append(h('line', { class: 'pfc-grid', x1: cx, y1: cy, x2, y2 }));
    const [lx, ly] = pt(i, max * 1.13);
    grid.append(h('text', { class: 'pfc-radar-label', x: lx, y: ly, dy: '0.35em', 'text-anchor': Math.abs(lx - cx) < 4 ? 'middle' : lx > cx ? 'start' : 'end', text: a }));
  });
  svg.append(grid);
  for (const s of vis) {
    const pts = s.values.map((v, i) => pt(i, v.y ?? 0).join(',')).join(' ');
    svg.append(h('polygon', { class: 'pfc-radar-area', points: pts, style: `fill:${s.color};stroke:${s.color}`, 'stroke-dasharray': s.dash || null, 'aria-hidden': 'true' }));
  }
  const marks = axes.map((a, i) => {
    const node = h('circle', { cx: pt(i, max)[0], cy: pt(i, max)[1], r: 10, fill: 'transparent', 'aria-hidden': 'true' });
    svg.append(node);
    const [ax, ay] = pt(i, max);
    return {
      node,
      text: `${a}: ${vis.map((s) => `${s.name} ${fmt(s.values[i].y)}`).join(', ')}`,
      html: `<strong>${esc(a)}</strong>` + vis.map((s) => `<div><i style="background:${s.color}"></i>${esc(s.name)} <b>${esc(fmt(s.values[i].y))}</b></div>`).join(''),
      at: [ax, ay],
    };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'radar');
  if (n.series.length > 1 || o.legend) f.fig.insertBefore(legend(n.series, state.hidden, (key) => { state.hidden.has(key) ? state.hidden.delete(key) : state.hidden.add(key); render(); }), f.plot);
  if (o.table !== false) f.fig.append(dataTable({ ...n, series: vis }, fx, fmt));
});

// ---------- treemap ----------

export const treemap = chartType('treemap', (el, data, o) => {
  const f = frame(el, o, 'treemap');
  const fmt = makeFormat(o.format, defaultNumber);
  let root;
  if (data && !Array.isArray(data) && Array.isArray(data.children)) root = data;
  else if (Array.isArray(data) && data.length && typeof data[0] === 'object') {
    const keys = Object.keys(data[0]);
    const kn = o.x ?? keys.find((k) => typeof data[0][k] === 'string') ?? keys[0];
    const kv = o.value ?? keys.find((k) => typeof data[0][k] === 'number');
    const kg = o.group;
    if (kg) {
      const groups = new Map();
      for (const r of data) { const gname = String(r[kg]); if (!groups.has(gname)) groups.set(gname, []); groups.get(gname).push({ name: String(r[kn]), value: +r[kv] || 0 }); }
      root = { name: 'root', children: [...groups].map(([name, children]) => ({ name, children })) };
    } else root = { name: 'root', children: data.map((r) => ({ name: String(r[kn]), value: +r[kv] || 0 })) };
  } else root = { name: 'root', children: pairs(data, o).map((p) => ({ name: p.label, value: p.value })) };
  const W = width(el, o);
  const H = o.height ?? 320;
  const grouped = root.children?.some((c) => c.children);
  const hroot = hierarchy(root).sum((d) => (d.children ? 0 : Math.max(0, d.value ?? 0))).sort((a, b) => b.value - a.value);
  d3treemap().tile(treemapSquarify).size([W, H]).paddingInner(2).paddingOuter(grouped ? 2 : 0).paddingTop((d) => (grouped && d.depth === 1 ? 18 : grouped && d.depth === 0 ? 0 : 0)).round(true)(hroot);
  const total = hroot.value;
  const tops = hroot.children ?? [];
  const leaves = hroot.leaves();
  const colorOf = (leaf) => {
    const top = leaf.ancestors().find((a) => a.depth === 1) ?? leaf;
    return o.colors?.[tops.indexOf(top) % o.colors.length] ?? color(grouped ? tops.indexOf(top) : leaves.indexOf(leaf));
  };
  const path = (leaf) => leaf.ancestors().reverse().slice(1).map((a) => a.data.name).join(' / ');
  const desc = o.description ?? `Treemap of ${leaves.length} items, total ${fmt(total)}. Largest: ` + leaves.slice(0, 5).map((l) => `${path(l)} ${fmt(l.value)} (${pct(l.value, total)})`).join(', ') + '.';
  const svg = svgRoot(W, H, desc);
  if (grouped) for (const t of tops) {
    svg.append(h('rect', { class: 'pfc-tm-group', x: t.x0, y: t.y0, width: t.x1 - t.x0, height: t.y1 - t.y0, 'aria-hidden': 'true' }));
    if (t.x1 - t.x0 > 40) svg.append(h('text', { class: 'pfc-tm-group-label', x: t.x0 + 4, y: t.y0 + 13, 'aria-hidden': 'true', text: `${t.data.name} ${fmt(t.value)}` }));
  }
  const marks = leaves.map((l) => {
    const w = l.x1 - l.x0;
    const hh = l.y1 - l.y0;
    const node = h('rect', { class: 'pfc-tm-leaf', x: l.x0, y: l.y0, width: Math.max(0, w), height: Math.max(0, hh), style: `fill:${colorOf(l)}` });
    svg.append(node);
    if (w > 44 && hh > 30) {
      svg.append(h('text', { class: 'pfc-slice-label', x: l.x0 + 5, y: l.y0 + 15, 'aria-hidden': 'true', text: l.data.name.slice(0, Math.floor(w / 7)) }));
      svg.append(h('text', { class: 'pfc-slice-label pfc-tm-value', x: l.x0 + 5, y: l.y0 + 29, 'aria-hidden': 'true', text: fmt(l.value) }));
    }
    return { node, text: `${path(l)}: ${fmt(l.value)} (${pct(l.value, total)})`, at: [(l.x0 + l.x1) / 2, l.y0 + 4] };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'treemap');
  if (o.table !== false) f.fig.append(table(['Item', 'Value', 'Share'], leaves.map((l) => [path(l), fmt(l.value), pct(l.value, total)])));
});

// ---------- funnel ----------

export const funnel = chartType('funnel', (el, data, o) => {
  const f = frame(el, o, 'funnel');
  const steps = pairs(data, o);
  const fmt = makeFormat(o.format, defaultNumber);
  const W = width(el, o);
  const rowH = o.rowHeight ?? 40;
  const H = o.height ?? steps.length * (rowH + 6);
  const labelW = Math.min(W * 0.3, Math.max(...steps.map((s) => s.label.length), 4) * 7.5 + 12);
  const areaW = W - labelW - 110;
  const first = steps[0]?.value || 1;
  const x = scaleLinear().domain([0, Math.max(...steps.map((s) => s.value), 1)]).range([0, Math.max(20, areaW)]);
  const desc = o.description ?? `Funnel with ${steps.length} steps. ` + steps.map((s, i) => `${s.label} ${fmt(s.value)}${i ? ` (${pct(s.value, steps[i - 1].value)} of previous)` : ''}`).join(', ') + `. Overall conversion ${pct(steps[steps.length - 1]?.value ?? 0, first)}.`;
  const svg = svgRoot(W, H, desc);
  const marks = steps.map((s, i) => {
    const yy = i * (rowH + 6);
    const w = Math.max(2, x(s.value));
    const cxm = labelW + areaW / 2;
    svg.append(h('text', { class: 'pfc-funnel-label', x: labelW - 10, y: yy + rowH / 2, dy: '0.35em', 'text-anchor': 'end', 'aria-hidden': 'true', text: s.label }));
    const node = h('rect', { class: 'pfc-bar', x: cxm - w / 2, y: yy, width: w, height: rowH, rx: 4, style: `fill:${o.colors?.[i] ?? color(0)}`, opacity: 1 - i * (0.5 / Math.max(1, steps.length)) });
    svg.append(node);
    const share = i ? pct(s.value, steps[i - 1].value) : '100%';
    svg.append(h('text', { class: 'pfc-funnel-value', x: labelW + areaW + 10, y: yy + rowH / 2, dy: '0.35em', 'aria-hidden': 'true', text: `${fmt(s.value)} · ${share}` }));
    return { node, text: `${s.label}: ${fmt(s.value)}, ${pct(s.value, first)} of the first step${i ? `, ${share} of ${steps[i - 1].label}` : ''}`, at: [cxm, yy] };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'funnel');
  if (o.table !== false) f.fig.append(table(['Step', 'Value', 'Of previous', 'Of first'], steps.map((s, i) => [s.label, fmt(s.value), i ? pct(s.value, steps[i - 1].value) : '–', pct(s.value, first)])));
});

// ---------- waterfall ----------

export const waterfall = chartType('waterfall', (el, data, o) => {
  const f = frame(el, o, 'waterfall');
  const fmt = makeFormat(o.format, defaultNumber);
  const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`;
  const steps = pairs(data, o);
  let run = o.start ?? 0;
  const bars = [];
  if (o.start != null) bars.push({ label: o.startLabel ?? 'Start', from: 0, to: run, total: true, value: run });
  for (const s of steps) { bars.push({ label: s.label, from: run, to: run + s.value, value: s.value }); run += s.value; }
  if (o.total !== false) bars.push({ label: o.totalLabel ?? 'Total', from: 0, to: run, total: true, value: run });
  const W = width(el, o);
  const H = o.height ?? 300;
  const lo = Math.min(0, ...bars.map((b) => Math.min(b.from, b.to)));
  const hi = Math.max(0, ...bars.map((b) => Math.max(b.from, b.to)));
  const y = scaleLinear().domain([lo, hi || 1]).nice();
  const m = { top: 20, right: 12, bottom: 30, left: leftFor(y, fmt) };
  const iw = Math.max(10, W - m.left - m.right);
  const ih = Math.max(10, H - m.top - m.bottom);
  y.range([ih, 0]);
  const x = scaleBand().domain(bars.map((b) => b.label)).range([0, iw]).padding(0.25);
  const desc = o.description ?? `Waterfall: ${bars.filter((b) => !b.total).map((b) => `${b.label} ${signed(b.value)}`).join(', ')}. Ends at ${fmt(run)}.`;
  const svg = svgRoot(W, H, desc);
  const g = h('g', { transform: `translate(${m.left},${m.top})` });
  svg.append(g);
  axisY(g, y, iw, fmt);
  axisBand(g, x, ih, bars.map((b) => b.label));
  const marks = bars.map((b, i) => {
    const fill = b.total ? color(0) : b.value >= 0 ? 'var(--pfc-up, #0b7a5c)' : 'var(--pfc-down, #d1242f)';
    const top = y(Math.max(b.from, b.to));
    const node = h('rect', { class: 'pfc-bar', x: x(b.label), y: top, width: x.bandwidth(), height: Math.max(1, Math.abs(y(b.from) - y(b.to))), rx: 2, style: `fill:${fill}` });
    g.append(node);
    // The sign is printed, so up and down never depend on color alone.
    // Skip a label that would run into its neighbours on a narrow chart; the tooltip and
    // the data table still carry every value.
    const label = b.total ? fmt(b.value) : signed(b.value);
    if (label.length * 6.6 <= x.step()) g.append(h('text', { class: 'pfc-bar-value', x: x(b.label) + x.bandwidth() / 2, y: top - 5, 'text-anchor': 'middle', 'aria-hidden': 'true', text: label }));
    if (i < bars.length - 1) g.append(h('line', { class: 'pfc-guide', x1: x(b.label) + x.bandwidth(), x2: x(bars[i + 1].label), y1: y(b.to), y2: y(b.to), 'aria-hidden': 'true' }));
    return { node, text: b.total ? `${b.label}: ${fmt(b.value)}` : `${b.label}: ${signed(b.value)}, running total ${fmt(b.to)}`, at: [m.left + x(b.label) + x.bandwidth() / 2, m.top + top] };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'waterfall');
  if (o.table !== false) f.fig.append(table(['Step', 'Change', 'Running total'], bars.map((b) => [b.label, b.total ? '–' : signed(b.value), fmt(b.to)])));
});

// ---------- horizontal bar / ranking ----------

export const barh = chartType('barh', (el, data, o) => {
  const f = frame(el, o, 'barh');
  const fmt = makeFormat(o.format, defaultNumber);
  let items = pairs(data, o);
  if (o.sort) items = [...items].sort((a, b) => b.value - a.value);
  if (o.limit) items = items.slice(0, o.limit);
  const W = width(el, o);
  const rowH = o.rowHeight ?? 26;
  const H = o.height ?? items.length * rowH + 24;
  const left = Math.min(W * 0.35, Math.max(...items.map((i) => i.label.length), 3) * 7.2 + 14);
  const valW = Math.max(...items.map((i) => fmt(i.value).length), 3) * 7 + 10;
  const iw = Math.max(10, W - left - valW);
  const x = scaleLinear().domain([Math.min(0, ...items.map((i) => i.value)), Math.max(0, ...items.map((i) => i.value))]).range([0, iw]);
  const y = scaleBand().domain(items.map((_, i) => String(i))).range([0, H - 4]).padding(0.2);
  const desc = o.description ?? `Bar chart, ${items.length} items${o.sort ? ', largest first' : ''}: ` + items.slice(0, 10).map((i) => `${i.label} ${fmt(i.value)}`).join(', ') + (items.length > 10 ? ', and more.' : '.');
  const svg = svgRoot(W, H, desc);
  const marks = items.map((it, i) => {
    const yy = y(String(i));
    svg.append(h('text', { class: 'pfc-funnel-label', x: left - 8, y: yy + y.bandwidth() / 2, dy: '0.35em', 'text-anchor': 'end', 'aria-hidden': 'true', text: it.label }));
    const x0 = x(Math.min(0, it.value));
    const node = h('rect', { class: 'pfc-bar', x: left + x0, y: yy, width: Math.max(1, Math.abs(x(it.value) - x(0))), height: y.bandwidth(), rx: 2, style: `fill:${o.colors?.[i] ?? o.color ?? color(0)}` });
    svg.append(node);
    svg.append(h('text', { class: 'pfc-bar-value', x: left + Math.max(x(it.value), x(0)) + 6, y: yy + y.bandwidth() / 2, dy: '0.35em', 'aria-hidden': 'true', text: fmt(it.value) }));
    return { node, text: `${o.sort ? `#${i + 1} ` : ''}${it.label}: ${fmt(it.value)}`, at: [left + x(it.value), yy] };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'bar chart');
  if (o.table !== false) f.fig.append(table(['Item', 'Value'], items.map((i) => [i.label, fmt(i.value)])));
});

// ---------- box plot ----------

function boxStats(vals) {
  const v = vals.filter(Number.isFinite).sort(ascending);
  const q1 = quantile(v, 0.25);
  const q2 = quantile(v, 0.5);
  const q3 = quantile(v, 0.75);
  const iqr = q3 - q1;
  const lowF = q1 - 1.5 * iqr;
  const highF = q3 + 1.5 * iqr;
  const inside = v.filter((x) => x >= lowF && x <= highF);
  return { n: v.length, q1, q2, q3, lo: inside[0] ?? q1, hi: inside[inside.length - 1] ?? q3, outliers: v.filter((x) => x < lowF || x > highF) };
}

export const boxplot = chartType('boxplot', (el, data, o) => {
  const f = frame(el, o, 'boxplot');
  const fmt = makeFormat(o.format, defaultNumber);
  let groups;
  if (Array.isArray(data) && (typeof data[0] === 'number' || data.length === 0)) groups = [[o.title ?? 'Values', data]];
  else if (Array.isArray(data)) {
    const keys = Object.keys(data[0]);
    const kg = o.x ?? o.group ?? keys.find((k) => typeof data[0][k] === 'string');
    const kv = o.value ?? keys.find((k) => typeof data[0][k] === 'number');
    const m = new Map();
    for (const r of data) { const k = String(r[kg]); if (!m.has(k)) m.set(k, []); m.get(k).push(+r[kv]); }
    groups = [...m];
  } else groups = Object.entries(data ?? {});
  const stats = groups.map(([label, vals]) => ({ label, ...boxStats(vals.map(Number)) }));
  const W = width(el, o);
  const H = o.height ?? 300;
  const all = stats.flatMap((s) => [s.lo, s.hi, ...s.outliers]);
  const y = scaleLinear().domain([Math.min(...all), Math.max(...all)]).nice();
  const m = { top: 12, right: 12, bottom: 30, left: leftFor(y, fmt) };
  const iw = Math.max(10, W - m.left - m.right);
  const ih = Math.max(10, H - m.top - m.bottom);
  y.range([ih, 0]);
  const x = scaleBand().domain(stats.map((s) => s.label)).range([0, iw]).padding(0.35);
  const say = (s) => `${s.label}: median ${fmt(s.q2)}, middle half ${fmt(s.q1)} to ${fmt(s.q3)}, range ${fmt(s.lo)} to ${fmt(s.hi)}, ${s.n} values${s.outliers.length ? `, ${s.outliers.length} outlier${s.outliers.length > 1 ? 's' : ''}` : ''}`;
  const svg = svgRoot(W, H, o.description ?? `Box plot of ${stats.length} groups. ${stats.map(say).join('. ')}.`);
  const g = h('g', { transform: `translate(${m.left},${m.top})` });
  svg.append(g);
  axisY(g, y, iw, fmt);
  axisBand(g, x, ih, stats.map((s) => s.label));
  const marks = stats.map((s, i) => {
    const c = o.colors?.[i] ?? color(i);
    const bx = x(s.label);
    const bw = x.bandwidth();
    const mid = bx + bw / 2;
    const grp = h('g', { class: 'pfc-box', style: `color:${c}` });
    grp.append(h('line', { x1: mid, x2: mid, y1: y(s.lo), y2: y(s.q1) }), h('line', { x1: mid, x2: mid, y1: y(s.q3), y2: y(s.hi) }));
    grp.append(h('line', { x1: mid - bw / 4, x2: mid + bw / 4, y1: y(s.lo), y2: y(s.lo) }), h('line', { x1: mid - bw / 4, x2: mid + bw / 4, y1: y(s.hi), y2: y(s.hi) }));
    grp.append(h('rect', { class: 'pfc-box-body', x: bx, y: y(s.q3), width: bw, height: Math.max(1, y(s.q1) - y(s.q3)), rx: 2 }));
    grp.append(h('line', { class: 'pfc-box-median', x1: bx, x2: bx + bw, y1: y(s.q2), y2: y(s.q2) }));
    for (const v of s.outliers) grp.append(h('circle', { class: 'pfc-box-outlier', cx: mid, cy: y(v), r: 3 }));
    g.append(grp);
    return { node: grp, text: say(s), at: [m.left + mid, m.top + y(s.q3)] };
  });
  f.plot.prepend(svg);
  interact(f, svg, marks, o, 'boxplot');
  if (o.table !== false) f.fig.append(table(['Group', 'n', 'Min', 'Q1', 'Median', 'Q3', 'Max', 'Outliers'], stats.map((s) => [s.label, String(s.n), fmt(s.lo), fmt(s.q1), fmt(s.q2), fmt(s.q3), fmt(s.hi), String(s.outliers.length)])));
});

// ---------- KPI stat tile ----------

export const stat = chartType('stat', (el, data, o) => {
  const d = typeof data === 'object' && data !== null && !Array.isArray(data) ? data : Array.isArray(data) ? { value: data[data.length - 1], previous: data[0], trend: data } : { value: data };
  const fmt = makeFormat(o.format, defaultNumber);
  el.replaceChildren();
  el.classList.add('pfc');
  const label = o.title ?? o.label ?? '';
  const box = h('div', { class: 'pfc-stat', role: 'group', 'aria-label': label || null });
  if (label) box.append(h('div', { class: 'pfc-stat-label', text: label }));
  box.append(h('div', { class: 'pfc-stat-value', text: `${o.prefix ?? ''}${fmt(d.value)}${o.suffix ?? ''}` }));
  if (d.previous != null && d.previous !== 0) {
    const change = ((d.value - d.previous) / Math.abs(d.previous)) * 100;
    const up = change >= 0;
    const good = (o.goodWhen ?? 'up') === 'up' ? up : !up;
    box.append(h('div', { class: `pfc-stat-delta pfc-${good ? 'up' : 'down'}` },
      h('span', { 'aria-hidden': 'true', text: up ? '▲ ' : '▼ ' }),
      h('span', { text: `${up ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}%` }),
      h('span', { class: 'pfc-muted', text: ` ${o.compareLabel ?? 'vs previous'}` })));
  }
  el.append(box);
  if (d.trend?.length > 1) {
    const sp = h('span', {});
    box.append(sp);
    sparkline(sp, d.trend, { width: o.sparkWidth ?? 140, height: 36, title: label, trend: true, format: o.format });
  }
});

// ---------- order book depth ----------

function levels(side) {
  return (side ?? []).map((l) => (Array.isArray(l) ? { price: +l[0], size: +l[1] } : { price: +(l.price ?? l.p), size: +(l.size ?? l.amount ?? l.q ?? l.s) })).filter((l) => Number.isFinite(l.price) && l.size > 0);
}

export const depth = chartType('depth', (el, data, o) => {
  const f = frame(el, o, 'depth');
  const bids = levels(data?.bids).sort((a, b) => b.price - a.price);
  const asks = levels(data?.asks).sort((a, b) => a.price - b.price);
  let c = 0;
  const bc = bids.map((l) => ({ ...l, cum: (c += l.size) }));
  c = 0;
  const ac = asks.map((l) => ({ ...l, cum: (c += l.size) }));
  const bestBid = bc[0]?.price;
  const bestAsk = ac[0]?.price;
  const mid = bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : bestBid ?? bestAsk ?? 0;
  const spread = bestBid != null && bestAsk != null ? bestAsk - bestBid : 0;
  const pf = o.priceFormat ?? makeFormat(o.format, defaultNumber);
  const sf = makeFormat(o.sizeFormat, defaultNumber);
  // Window: ±range% around mid (default fits both books).
  let lo = bc.length ? bc[bc.length - 1].price : mid;
  let hi = ac.length ? ac[ac.length - 1].price : mid;
  if (o.range) { lo = mid * (1 - o.range / 100); hi = mid * (1 + o.range / 100); }
  const bv = bc.filter((l) => l.price >= lo);
  const av = ac.filter((l) => l.price <= hi);
  const W = width(el, o);
  const H = o.height ?? 300;
  const ymax = Math.max(1e-9, bv[bv.length - 1]?.cum ?? 0, av[av.length - 1]?.cum ?? 0);
  const y = scaleLinear().domain([0, ymax]).nice();
  const m = { top: 26, right: 14, bottom: 30, left: leftFor(y, sf) };
  const iw = Math.max(10, W - m.left - m.right);
  const ih = Math.max(10, H - m.top - m.bottom);
  y.range([ih, 0]);
  const x = scaleLinear().domain([lo, hi === lo ? lo + 1 : hi]).range([0, iw]);
  const desc = o.description ?? (bc.length || ac.length
    ? `Order book depth${o.title ? ' for ' + o.title : ''}. Best bid ${pf(bestBid)}, best ask ${pf(bestAsk)}, spread ${pf(spread)} (${mid ? ((spread / mid) * 100).toFixed(3) : 0}%). Bids total ${sf(bc[bc.length - 1]?.cum ?? 0)} down to ${pf(bc[bc.length - 1]?.price)}; asks total ${sf(ac[ac.length - 1]?.cum ?? 0)} up to ${pf(ac[ac.length - 1]?.price)}.`
    : 'Order book depth, empty.');
  const svg = svgRoot(W, H, desc);
  const g = h('g', { transform: `translate(${m.left},${m.top})` });
  svg.append(g);
  axisY(g, y, iw, sf, 4);
  axisLinearX(g, x, ih, pf, iw);
  // Bids: cumulative size grows as price falls (left of mid). Asks mirror it on the right.
  const bidPts = [...bv].reverse().map((l) => [x(l.price), y(l.cum)]);
  if (bidPts.length) bidPts.push([x(bv[0].price), y(bv[0].cum)]);
  const askPts = av.map((l) => [x(l.price), y(l.cum)]);
  const ar = (curve) => d3area().x((p) => p[0]).y0(ih).y1((p) => p[1]).curve(curve);
  const ln = (curve) => d3line().x((p) => p[0]).y((p) => p[1]).curve(curve);
  if (bidPts.length) {
    g.append(h('path', { class: 'pfc-depth-area', d: ar(curveStepBefore)(bidPts), style: 'fill:var(--pfc-up, #0b7a5c)', 'aria-hidden': 'true' }));
    g.append(h('path', { class: 'pfc-depth-line', d: ln(curveStepBefore)(bidPts), style: 'stroke:var(--pfc-up, #0b7a5c)', 'aria-hidden': 'true' }));
  }
  if (askPts.length) {
    g.append(h('path', { class: 'pfc-depth-area', d: ar(curveStepAfter)(askPts), style: 'fill:var(--pfc-down, #d1242f)', 'aria-hidden': 'true' }));
    g.append(h('path', { class: 'pfc-depth-line', d: ln(curveStepAfter)(askPts), style: 'stroke:var(--pfc-down, #d1242f)', 'stroke-dasharray': '6 3', 'aria-hidden': 'true' }));
  }
  g.append(h('line', { class: 'pfc-guide', x1: x(mid), x2: x(mid), y1: 0, y2: ih, 'aria-hidden': 'true' }));
  const head = h('div', { class: 'pfc-depth-head', 'aria-hidden': 'true' },
    h('span', { class: 'pfc-up', text: `Bids ▲ ${pf(bestBid)}` }), h('span', { class: 'pfc-muted', text: ` Mid ${pf(mid)} · Spread ${pf(spread)} ` }), h('span', { class: 'pfc-down', text: `Asks ▼ ${pf(bestAsk)}` }));
  const marks = [
    ...[...bv].reverse().map((l) => ({ text: `Bid ${pf(l.price)}: size ${sf(l.size)}, cumulative ${sf(l.cum)}`, at: [m.left + x(l.price), m.top + y(l.cum)] })),
    ...av.map((l) => ({ text: `Ask ${pf(l.price)}: size ${sf(l.size)}, cumulative ${sf(l.cum)}`, at: [m.left + x(l.price), m.top + y(l.cum)] })),
  ];
  const dot = h('circle', { class: 'pfc-active', r: 5, visibility: 'hidden', 'aria-hidden': 'true' });
  svg.append(dot);
  for (const mk of marks) mk.node = { classList: { toggle: (_c, on) => { if (on) { dot.setAttribute('cx', mk.at[0]); dot.setAttribute('cy', mk.at[1]); dot.setAttribute('visibility', 'visible'); } } } };
  f.plot.prepend(svg);
  f.fig.insertBefore(head, f.plot);
  interact(f, svg, marks, o, 'depth', { nearest: true });
  svg.addEventListener('pointerleave', () => dot.setAttribute('visibility', 'hidden'));
  f.plot.addEventListener('blur', () => dot.setAttribute('visibility', 'hidden'));
  if (o.table !== false) f.fig.append(table(['Side', 'Price', 'Size', 'Cumulative'], [...bc.map((l) => ['Bid', pf(l.price), sf(l.size), sf(l.cum)]), ...ac.map((l) => ['Ask', pf(l.price), sf(l.size), sf(l.cum)])]));
});
