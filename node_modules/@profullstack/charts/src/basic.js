// SVG charts: line, area, bar, scatter, pie, donut, sparkline.
import { scaleLinear, scaleUtc, scaleBand, scalePoint, scaleSqrt } from 'd3-scale';
import { line as d3line, area as d3area, pie as d3pie, arc as d3arc, stack as d3stack, stackOffsetDiverging, curveMonotoneX, curveLinear, curveStepAfter } from 'd3-shape';
import { extent } from 'd3-array';
import {
  normalize, makeFormat, defaultNumber, defaultX, describe, dataTable, frame, showTip, esc, onResize, width, h, color, nextId,
} from './core.js';

const CURVES = { linear: curveLinear, smooth: curveMonotoneX, step: curveStepAfter };
export const KEYS_HELP = 'Use the left and right arrow keys to move between values. Home and End jump to the first and last.';

export function baseApi(el, state, render, cleanup) {
  return {
    el,
    kind: state.kind,
    /** Replace the data (and optionally merge options). */
    update(data, opts) {
      if (data !== undefined) state.data = data;
      if (opts) Object.assign(state.opts, opts);
      render();
      return this;
    },
    /** Merge options and re-render. */
    set(opts) { return this.update(undefined, opts); },
    get data() { return state.data; },
    destroy() {
      cleanup();
      el.replaceChildren();
      el.classList.remove('pfc');
    },
  };
}

export function keyNav(plot, count, getActive, setActive) {
  plot.addEventListener('keydown', (e) => {
    const n = count();
    if (!n) return;
    let i = getActive();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') i = i < 0 ? 0 : Math.min(n - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') i = i < 0 ? n - 1 : Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = n - 1;
    else if (e.key === 'Escape') i = -1;
    else return;
    e.preventDefault();
    setActive(i, true);
  });
  plot.addEventListener('blur', () => setActive(-1));
}

export function legend(series, hidden, onToggle) {
  return h(
    'div',
    { class: 'pfc-legend', role: 'group', 'aria-label': 'Series (press to show or hide)' },
    series.map((s) => {
      const sw = h('svg', { width: 22, height: 10, 'aria-hidden': 'true', class: 'pfc-swatch' },
        h('line', { x1: 1, x2: 21, y1: 5, y2: 5, style: `stroke:${s.color}`, 'stroke-width': 3, 'stroke-dasharray': s.dash || null }));
      return h('button', { type: 'button', 'aria-pressed': String(!hidden.has(s.key)), onclick: () => onToggle(s.key) }, sw, s.name);
    }),
  );
}

/** line, area, bar and scatter share axes, hover and keyboard handling. */
export function cartesian(el, data, opts = {}, kind = 'line') {
  const state = { kind, data, opts: { ...opts } };
  const hidden = new Set();
  let stopResize = () => {};

  function render() {
    const o = state.opts;
    let n = normalize(state.data, o);
    // stacked: 'percent' turns every row into shares of 100.
    const percent = o.stacked === 'percent' && (kind === 'bar' || kind === 'area');
    if (percent) {
      const rows2 = n.rows.map((r) => {
        const total = n.ys.reduce((a, k) => a + Math.abs(+r[k] || 0), 0);
        const out = { [n.x]: r[n.x] };
        for (const k of n.ys) out[k] = total ? ((+r[k] || 0) / total) * 100 : 0;
        return out;
      });
      n = normalize(rows2, { ...o, x: n.x, y: n.ys });
    }
    const fmtY = makeFormat(o.format, percent ? (v) => (v == null ? '–' : `${Math.round(v * 10) / 10}%`) : defaultNumber);
    const fmtX = makeFormat(o.xFormat, defaultX(n.xType));
    const f = frame(el, o, kind);
    const W = width(el, o);
    const H = o.height ?? 320;
    const vis = n.series.filter((s) => !hidden.has(s.key));
    const rows = n.rows.length;
    const xs = n.series[0]?.values.map((v) => v.x) ?? [];
    const stacked = !!o.stacked && (kind === 'bar' || kind === 'area');
    const zero = o.zero ?? (kind === 'bar' || kind === 'area');
    // Combo: on a bar chart, `line: 'key'` (or keys) draws those series as lines.
    const lineKeys = new Set(kind === 'bar' ? [].concat(o.line ?? []) : []);
    const stackSeries = vis.filter((s) => !lineKeys.has(s.key));
    // Bubble: on a scatter, `size: 'key'` scales each point's area.
    const sizeOf = kind === 'scatter' && o.size ? (v) => +v.row[o.size] || 0 : null;

    // y extent
    let stackData = null;
    let lo = Infinity;
    let hi = -Infinity;
    if (stacked && stackSeries.length) {
      stackData = d3stack().keys(stackSeries.map((s) => s.key)).value((r, k) => +r[k] || 0).offset(stackOffsetDiverging)(n.rows);
      for (const layer of stackData) for (const [a, b] of layer) { lo = Math.min(lo, a, b); hi = Math.max(hi, a, b); }
      for (const s of vis) if (lineKeys.has(s.key)) for (const v of s.values) if (v.y != null) { lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
    } else {
      for (const s of vis) for (const v of s.values) if (v.y != null) { lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
    }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    if (lo === hi) { lo -= 1; hi += 1; }
    if (o.min != null) lo = o.min;
    if (o.max != null) hi = o.max;
    const y = scaleLinear().domain([lo, hi]).nice();
    const yTicks = y.ticks(Math.max(2, Math.round(H / 70)));
    const left = Math.max(...yTicks.map((t) => fmtY(t).length)) * 7 + 14;
    const m = { top: 12, right: 18, bottom: 30, left };
    const iw = Math.max(10, W - m.left - m.right);
    const ih = Math.max(10, H - m.top - m.bottom);
    y.range([ih, 0]);

    // x scale
    let x;
    const band = kind === 'bar' || (n.xType === 'category' && kind !== 'scatter');
    if (kind === 'bar') x = scaleBand().domain(xs.map(String)).range([0, iw]).padding(0.2);
    else if (n.xType === 'category') x = scalePoint().domain(xs.map(String)).range([0, iw]).padding(0.5);
    else if (n.xType === 'time') x = scaleUtc().domain(extent(xs)).range([0, iw]);
    else x = scaleLinear().domain(extent(xs)).range([0, iw]).nice();
    const bw = kind === 'bar' ? x.bandwidth() : 0;
    const px = (v) => (band ? x(String(v)) + bw / 2 : x(v));

    const svg = h('svg', {
      class: 'pfc-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
      'aria-label': o.description ?? describe(kind, { ...n, series: vis }, fmtY, fmtX),
    });
    const g = h('g', { transform: `translate(${m.left},${m.top})` });
    svg.append(g);

    // grid + y axis
    const ga = h('g', { class: 'pfc-axis pfc-axis-y', 'aria-hidden': 'true' });
    for (const t of yTicks) {
      ga.append(h('line', { class: t === 0 && lo < 0 ? 'pfc-zero' : 'pfc-grid', x1: 0, x2: iw, y1: y(t), y2: y(t) }));
      ga.append(h('text', { x: -8, y: y(t), dy: '0.32em', 'text-anchor': 'end', text: fmtY(t) }));
    }
    g.append(ga);

    // x axis
    const gx = h('g', { class: 'pfc-axis pfc-axis-x', transform: `translate(0,${ih})`, 'aria-hidden': 'true' });
    gx.append(h('line', { class: 'pfc-domain', x1: 0, x2: iw }));
    if (band) {
      const every = Math.max(1, Math.ceil((xs.length * 60) / iw));
      xs.forEach((v, i) => { if (i % every === 0) gx.append(h('text', { x: px(v), y: 20, 'text-anchor': 'middle', text: fmtX(v) })); });
    } else {
      const ticks = x.ticks(Math.max(2, Math.floor(iw / 100)));
      const tf = o.xFormat ? fmtX : n.xType === 'time' ? x.tickFormat() : fmtX;
      for (const t of ticks) gx.append(h('text', { x: x(t), y: 20, 'text-anchor': 'middle', text: tf(t) }));
    }
    g.append(gx);

    // marks
    const marks = h('g', { class: 'pfc-marks', 'aria-hidden': 'true' });
    g.append(marks);
    const curve = CURVES[o.curve] ?? (o.smooth ? curveMonotoneX : curveLinear);
    if (kind === 'line' || kind === 'area') {
      vis.forEach((s, si) => {
        const layer = stackData?.[si];
        const pts = s.values.map((v, i) => ({ x: v.x, y0: layer ? layer[i][0] : Math.max(lo, 0), y1: layer ? layer[i][1] : v.y, defined: v.y != null }));
        if (kind === 'area') {
          const a = d3area().defined((d) => d.defined).x((d) => px(d.x)).y0((d) => y(d.y0)).y1((d) => y(d.y1)).curve(curve);
          marks.append(h('path', { class: 'pfc-area', d: a(pts), style: `fill:${s.color}` }));
        }
        const l = d3line().defined((d) => d.defined).x((d) => px(d.x)).y((d) => y(d.y1)).curve(curve);
        marks.append(h('path', { class: 'pfc-line', d: l(pts), style: `stroke:${s.color}`, 'stroke-dasharray': s.dash || null }));
        if (o.points ?? rows <= 40) for (const p of pts) if (p.defined) marks.append(h('circle', { class: 'pfc-dot', cx: px(p.x), cy: y(p.y1), r: 2.5, style: `fill:${s.color}` }));
      });
    } else if (kind === 'bar') {
      const inner = scaleBand().domain(stackSeries.map((s) => s.key)).range([0, bw]).padding(0.08);
      for (const s of vis) {
        if (!lineKeys.has(s.key)) continue;
        const l = d3line().defined((v) => v.y != null).x((v) => px(v.x)).y((v) => y(v.y)).curve(CURVES[o.curve] ?? curveLinear);
        // appended after the bars below, so the lines sit on top
        s._line = h('path', { class: 'pfc-line', d: l(s.values), style: `stroke:${s.color}`, 'stroke-dasharray': s.dash || null });
      }
      stackSeries.forEach((s, si) => {
        s.values.forEach((v, i) => {
          if (v.y == null) return;
          let y0;
          let y1;
          let bx = x(String(v.x));
          let w = bw;
          if (stacked) { [y0, y1] = stackData[si][i]; } else { y0 = 0; y1 = v.y; bx += inner(s.key); w = inner.bandwidth(); }
          const top = y(Math.max(y0, y1));
          marks.append(h('rect', { class: 'pfc-bar', x: bx, y: top, width: Math.max(1, w), height: Math.max(0, Math.abs(y(y0) - y(y1))), style: `fill:${s.color}`, rx: 2 }));
        });
      });
      for (const s of vis) {
        if (!s._line) continue;
        marks.append(s._line);
        for (const v of s.values) if (v.y != null) marks.append(h('circle', { class: 'pfc-dot', cx: px(v.x), cy: y(v.y), r: 3, style: `fill:${s.color}` }));
      }
    } else if (kind === 'scatter' && sizeOf) {
      const maxSize = Math.max(1, ...vis.flatMap((s) => s.values.map(sizeOf)));
      const r = scaleSqrt().domain([0, maxSize]).range([0, o.maxRadius ?? 26]);
      const pts = vis.flatMap((s) => s.values.filter((v) => v.y != null).map((v) => ({ s, v, r: r(sizeOf(v)) })));
      pts.sort((a, b) => b.r - a.r); // big ones underneath
      for (const p of pts) marks.append(h('circle', { class: 'pfc-point pfc-bubble', cx: px(p.v.x), cy: y(p.v.y), r: Math.max(2, p.r), style: `fill:${p.s.color}` }));
    } else if (kind === 'scatter') {
      vis.forEach((s, si) => {
        const shape = si % 3;
        for (const v of s.values) {
          if (v.y == null) continue;
          const cx = px(v.x);
          const cy = y(v.y);
          // Different shapes per series so they are not told apart by color alone.
          if (shape === 0) marks.append(h('circle', { class: 'pfc-point', cx, cy, r: o.radius ?? 4, style: `fill:${s.color}` }));
          else if (shape === 1) marks.append(h('rect', { class: 'pfc-point', x: cx - 4, y: cy - 4, width: 8, height: 8, style: `fill:${s.color}` }));
          else marks.append(h('path', { class: 'pfc-point', d: `M${cx},${cy - 5}L${cx + 5},${cy + 4}L${cx - 5},${cy + 4}Z`, style: `fill:${s.color}` }));
        }
      });
    }

    // hover / keyboard focus layer
    const guide = h('line', { class: 'pfc-guide', y1: 0, y2: ih, visibility: 'hidden' });
    const hl = h('g', { class: 'pfc-highlight' });
    g.append(guide, hl);
    let active = -1;
    const setActive = (i, announce) => {
      active = i;
      hl.replaceChildren();
      if (i < 0 || i >= rows) { guide.setAttribute('visibility', 'hidden'); f.tip.hidden = true; return; }
      const xv = xs[i];
      const gxp = px(xv);
      guide.setAttribute('x1', gxp);
      guide.setAttribute('x2', gxp);
      guide.setAttribute('visibility', kind === 'bar' ? 'hidden' : 'visible');
      const lines = vis.map((s, si) => {
        const v = s.values[i];
        if (v.y != null && (kind !== 'bar' || lineKeys.has(s.key))) {
          const yy = stackData && kind === 'area' ? stackData[si][i][1] : v.y;
          hl.append(h('circle', { cx: gxp, cy: y(yy), r: 5, class: 'pfc-active', style: `stroke:${s.color}` }));
        }
        return { s, v };
      });
      if (kind === 'bar') hl.append(h('rect', { class: 'pfc-band', x: x(String(xv)) - x.step() * x.paddingInner() / 2, y: 0, width: x.step(), height: ih }));
      const extra = (v) => (sizeOf ? ` (${o.size} ${defaultNumber(sizeOf(v))})` : '');
      const html = `<strong>${esc(fmtX(xv))}</strong>` + lines.map(({ s, v }) => `<div><i style="background:${s.color}"></i>${esc(s.name)} <b>${esc(fmtY(v.y))}</b>${esc(extra(v))}</div>`).join('');
      const topY = Math.min(...lines.map(({ v }) => (v.y == null ? ih : y(v.y))));
      showTip(f.tip, f.plot, html, gxp + m.left, topY + m.top);
      if (announce) f.live.textContent = `${fmtX(xv)}: ${lines.map(({ s, v }) => `${s.name} ${fmtY(v.y)}${extra(v)}`).join(', ')}`;
    };
    const indexAt = (mx) => {
      if (band) {
        const step = kind === 'bar' ? x.step() : x.step();
        const start = kind === 'bar' ? x(String(xs[0])) - (x.step() - bw) / 2 : px(xs[0]) - step / 2;
        return Math.max(0, Math.min(rows - 1, Math.floor((mx - start) / step)));
      }
      let best = -1;
      let bd = Infinity;
      for (let i = 0; i < rows; i++) { const d = Math.abs(px(xs[i]) - mx); if (d < bd) { bd = d; best = i; } }
      return best;
    };
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left - m.left;
      if (mx < 0 || mx > iw) return setActive(-1);
      setActive(indexAt(mx));
    });
    svg.addEventListener('pointerleave', () => setActive(-1));

    f.plot.prepend(svg);
    f.plot.tabIndex = 0;
    f.plot.setAttribute('role', 'group');
    f.plot.setAttribute('aria-label', `${o.title ?? kind + ' chart'}. ${KEYS_HELP}`);
    keyNav(f.plot, () => rows, () => active, setActive);
    if (n.series.length > 1 || o.legend) f.fig.insertBefore(legend(n.series, hidden, (k) => { hidden.has(k) ? hidden.delete(k) : hidden.add(k); render(); }), f.plot);
    if (o.table !== false) f.fig.append(dataTable({ ...n, series: vis }, fmtX, fmtY));
  }

  render();
  if (state.opts.width == null) stopResize = onResize(el, render);
  return baseApi(el, state, render, () => stopResize());
}

/** pie and donut. Slices past `max` (default 8) are grouped into "Other". */
export function pie(el, data, opts = {}, kind = 'pie') {
  const state = { kind, data, opts: { ...opts } };
  const hidden = new Set();
  let stopResize = () => {};

  function render() {
    const o = state.opts;
    const n = normalize(state.data, o);
    const s0 = n.series[0];
    const fmtY = makeFormat(o.format, defaultNumber);
    const fmtX = makeFormat(o.xFormat, defaultX(n.xType));
    let items = (s0?.values ?? []).map((v, i) => ({ label: fmtX(v.x), value: Math.max(0, v.y ?? 0), i }));
    const max = o.max ?? 8;
    if (items.length > max) {
      const sorted = [...items].sort((a, b) => b.value - a.value);
      const rest = sorted.slice(max - 1);
      items = [...sorted.slice(0, max - 1), { label: 'Other', value: rest.reduce((a, b) => a + b.value, 0), i: max - 1 }];
    }
    items.forEach((it, i) => { it.color = o.colors?.[i] ?? color(i); it.key = it.label; });
    const shown = items.filter((it) => !hidden.has(it.key));
    const total = shown.reduce((a, b) => a + b.value, 0);
    const pct = (v) => (total ? `${((v / total) * 100).toFixed(1)}%` : '0%');

    const f = frame(el, o, kind);
    const W = width(el, o);
    const H = o.height ?? Math.min(320, W);
    const r = Math.max(20, Math.min(W, H) / 2 - 8);
    const inner = kind === 'donut' ? r * (o.innerRadius ?? 0.6) : 0;
    const arcs = d3pie().sort(null).value((d) => d.value)(shown);
    const arc = d3arc().innerRadius(inner).outerRadius(r).padAngle(shown.length > 1 ? 0.01 : 0);
    const hover = d3arc().innerRadius(inner).outerRadius(r + 6);
    const label = d3arc().innerRadius(inner ? (inner + r) / 2 : r * 0.62).outerRadius(inner ? (inner + r) / 2 : r * 0.62);

    const desc = o.description ?? `${kind === 'donut' ? 'Donut' : 'Pie'} chart, total ${fmtY(total)}. ` + shown.map((it) => `${it.label}: ${fmtY(it.value)} (${pct(it.value)})`).join(', ') + '.';
    const svg = h('svg', { class: 'pfc-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': desc });
    const g = h('g', { transform: `translate(${W / 2},${H / 2})` });
    svg.append(g);
    const paths = arcs.map((a) => {
      const p = h('path', { class: 'pfc-slice', d: arc(a), style: `fill:${a.data.color}` });
      g.append(p);
      if (a.endAngle - a.startAngle > 0.35) {
        const [lx, ly] = label.centroid(a);
        g.append(h('text', { class: 'pfc-slice-label', x: lx, y: ly, dy: '0.35em', 'text-anchor': 'middle', 'aria-hidden': 'true', text: pct(a.data.value) }));
      }
      return p;
    });
    if (kind === 'donut') {
      g.append(h('text', { class: 'pfc-center-value', y: -2, 'text-anchor': 'middle', 'aria-hidden': 'true', text: fmtY(total) }));
      g.append(h('text', { class: 'pfc-center-label', y: 16, 'text-anchor': 'middle', 'aria-hidden': 'true', text: o.centerLabel ?? 'Total' }));
    }
    let active = -1;
    const setActive = (i, announce) => {
      paths.forEach((p, j) => p.setAttribute('d', j === i ? hover(arcs[j]) : arc(arcs[j])));
      active = i;
      if (i < 0 || !arcs[i]) { f.tip.hidden = true; return; }
      const it = arcs[i].data;
      const [cx, cy] = hover.centroid(arcs[i]);
      const text = `${it.label}: ${fmtY(it.value)} (${pct(it.value)})`;
      showTip(f.tip, f.plot, `<div><i style="background:${it.color}"></i>${esc(it.label)} <b>${esc(fmtY(it.value))}</b> ${pct(it.value)}</div>`, W / 2 + cx, H / 2 + cy);
      if (announce) f.live.textContent = text;
    };
    paths.forEach((p, i) => {
      p.addEventListener('pointerenter', () => setActive(i));
      p.addEventListener('pointerleave', () => setActive(-1));
    });
    f.plot.prepend(svg);
    f.plot.tabIndex = 0;
    f.plot.setAttribute('role', 'group');
    f.plot.setAttribute('aria-label', `${o.title ?? kind + ' chart'}. ${KEYS_HELP}`);
    keyNav(f.plot, () => arcs.length, () => active, setActive);
    if (o.legend !== false) {
      const leg = legend(items.map((it) => ({ key: it.key, name: `${it.label} ${fmtY(it.value)}`, color: it.color, dash: '' })), hidden, (k) => { hidden.has(k) ? hidden.delete(k) : hidden.add(k); render(); });
      f.fig.insertBefore(leg, f.plot.nextSibling);
    }
    if (o.table !== false) {
      f.fig.append(dataTable({ x: n.x, rows: shown, series: [{ name: s0?.name ?? 'value', values: shown.map((it) => ({ x: it.label, y: it.value })) }] }, String, fmtY));
    }
  }

  render();
  if (state.opts.width == null) stopResize = onResize(el, render);
  return baseApi(el, state, render, () => stopResize());
}

/** A word-sized trend line. Inline; no axes, tooltip or table, just a description. */
export function sparkline(el, data, opts = {}) {
  const state = { kind: 'sparkline', data, opts: { ...opts } };
  function render() {
    const o = state.opts;
    const n = normalize(state.data, o);
    const s = n.series[0];
    const vals = (s?.values ?? []).filter((v) => v.y != null);
    const W = o.width ?? 120;
    const H = o.height ?? 32;
    const fmtY = makeFormat(o.format, defaultNumber);
    el.replaceChildren();
    el.classList.add('pfc', 'pfc-sparkline');
    if (!vals.length) return;
    const x = scaleLinear().domain([0, vals.length - 1]).range([2, W - 4]);
    const y = scaleLinear().domain(extent(vals, (v) => v.y)).range([H - 3, 3]);
    if (y.domain()[0] === y.domain()[1]) y.domain([y.domain()[0] - 1, y.domain()[1] + 1]);
    const first = vals[0].y;
    const last = vals[vals.length - 1].y;
    const up = last >= first;
    const lo = Math.min(...vals.map((v) => v.y));
    const hi = Math.max(...vals.map((v) => v.y));
    const label = o.description ?? `${o.title ? o.title + ': ' : ''}trend ${up ? 'up' : 'down'} from ${fmtY(first)} to ${fmtY(last)}, low ${fmtY(lo)}, high ${fmtY(hi)}`;
    const stroke = o.color ?? (o.trend === false ? color(0) : up ? 'var(--pfc-up, #0B7A3E)' : 'var(--pfc-down, #C0392B)');
    const l = d3line().x((_, i) => x(i)).y((v) => y(v.y)).curve(curveMonotoneX);
    const id = nextId('pfs');
    el.append(h('svg', { class: 'pfc-spark', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': id },
      h('title', { id, text: label }),
      o.area !== false ? h('path', { d: `${l(vals)}L${x(vals.length - 1)},${H}L${x(0)},${H}Z`, style: `fill:${stroke}`, opacity: 0.12 }) : null,
      h('path', { d: l(vals), style: `stroke:${stroke}`, fill: 'none', 'stroke-width': 1.5 }),
      h('circle', { cx: x(vals.length - 1), cy: y(last), r: 2.5, style: `fill:${stroke}` })));
  }
  render();
  return baseApi(el, state, render, () => {});
}
