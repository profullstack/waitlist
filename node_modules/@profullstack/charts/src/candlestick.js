// Live trading chart on <canvas>: candles / hollow / Heikin-Ashi / OHLC / line / area,
// timeframe resampling, overlay + pane indicators, zoom, pan, crosshair, live ticks.
import { scaleLinear } from 'd3-scale';
import { timeFormat, utcFormat } from 'd3-time-format';
import { INDICATORS, parseIndicator, heikinAshi } from './indicators.js';
import { h, esc, nextId, PALETTE } from './core.js';

const UNITS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, D: 864e5, w: 6048e5, W: 6048e5 };
const WEEK_OFFSET = 4 * 864e5; // 1970-01-01 was a Thursday; weeks start Monday
const RIGHT_PAD = 4; // empty bars kept right of the last candle
const AXIS_W = 72;
const TIME_H = 24;
const TYPES = { candles: 'Candles', hollow: 'Hollow candles', heikin: 'Heikin-Ashi', ohlc: 'OHLC bars', line: 'Line', area: 'Area' };
export const DEFAULT_TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'];

/** "15m" -> 900000. Units: s m h D W (d and w also work). */
export function parseTf(tf) {
  if (typeof tf === 'number') return tf;
  const m = /^(\d+)\s*([smhdDwW])$/.exec(String(tf).trim());
  if (!m) throw new Error(`Bad timeframe "${tf}". Use e.g. 1m, 5m, 1h, 4h, 1D, 1W`);
  return Number(m[1]) * UNITS[m[2]];
}

export function bucket(t, ms) {
  if (ms % UNITS.W === 0) return Math.floor((t - WEEK_OFFSET) / ms) * ms + WEEK_OFFSET;
  return Math.floor(t / ms) * ms;
}

const toMs = (t) => {
  if (t instanceof Date) return +t;
  if (typeof t === 'string') return /^\d+$/.test(t) ? toMs(Number(t)) : Date.parse(t);
  return t < 1e11 ? t * 1000 : t; // unix seconds -> ms
};

/** Accepts {time|t|date|timestamp, open|o, high|h, low|l, close|c, volume|v} or [t, o, h, l, c, v]. */
export function toBar(b) {
  if (Array.isArray(b)) return { time: toMs(b[0]), open: +b[1], high: +b[2], low: +b[3], close: +b[4], volume: +(b[5] ?? 0) };
  return {
    time: toMs(b.time ?? b.t ?? b.date ?? b.timestamp),
    open: +(b.open ?? b.o),
    high: +(b.high ?? b.h),
    low: +(b.low ?? b.l),
    close: +(b.close ?? b.c),
    volume: +(b.volume ?? b.v ?? 0),
  };
}

/** Aggregate bars into a coarser timeframe. Input must be sorted by time. */
export function resample(bars, ms) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const t = bucket(b.time, ms);
    if (!cur || cur.time !== t) {
      cur = { time: t, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 };
      out.push(cur);
    } else {
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
      cur.volume += b.volume || 0;
    }
  }
  return out;
}

function detectInterval(bars) {
  const diffs = [];
  for (let i = 1; i < Math.min(bars.length, 200); i++) {
    const d = bars[i].time - bars[i - 1].time;
    if (d > 0) diffs.push(d);
  }
  if (!diffs.length) return 6e4;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

function tfLabel(ms) {
  for (const [u, v] of [['W', UNITS.W], ['D', UNITS.D], ['h', UNITS.h], ['m', UNITS.m], ['s', UNITS.s]]) if (ms % v === 0) return `${ms / v}${u}`;
  return `${ms}ms`;
}

function autoPriceFormat(p) {
  const a = Math.abs(p);
  const d = a >= 1000 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 8;
  const nf = new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  return (v) => (v == null || Number.isNaN(v) ? '–' : nf.format(v));
}
const volFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

export function candlestick(el, data, opts = {}) {
  const o = { height: 480, type: 'candles', indicators: ['volume'], toolbar: true, maxBars: 10000, ...opts };
  if (!TYPES[o.type]) o.type = 'candles';
  const fmtTime = o.utc ? utcFormat : timeFormat;
  let base = [];
  let baseMs = o.interval ? parseTf(o.interval) : 0;
  let tfMs = 0;
  let bars = [];
  let shown = [];
  let computed = [];
  let specs = [];
  const view = { count: o.visible ?? 120, offset: 0 };
  let cursor = -1; // keyboard / pointer bar index
  let pointerY = null;
  let raf = 0;
  let priceFmt = o.priceFormat ?? autoPriceFormat(1);
  let lastLive = 0;
  let destroyed = false;
  const toMarker = (m) => ({ ...m, side: String(m.side ?? m.type ?? 'buy').toLowerCase().startsWith('s') ? 'sell' : 'buy', time: toMs(m.time ?? m.t ?? Date.now()), price: m.price != null ? +m.price : undefined });
  let markers = (o.markers ?? []).map(toMarker);

  // ---------- DOM ----------
  el.replaceChildren();
  el.classList.add('pfc', 'pfc-trading');
  const id = nextId('pft');
  const toolbar = h('div', { class: 'pfc-toolbar', role: 'toolbar', 'aria-label': 'Chart controls' });
  const legendEl = h('div', { class: 'pfc-ohlc', 'aria-hidden': 'true' });
  const canvas = h('canvas', { class: 'pfc-canvas', role: 'img', 'aria-label': 'Price chart' });
  const help = h('p', { class: 'pfc-sr', id: `${id}-help`, text: 'Left and right arrows move between candles. Shift with arrows pans. Plus and minus zoom. Home and End jump to the first and latest candle. Escape clears.' });
  const live = h('div', { class: 'pfc-sr', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const stage = h('div', { class: 'pfc-stage', tabindex: 0, role: 'group', 'aria-label': `${o.title ?? 'Price'} chart`, 'aria-describedby': `${id}-help` }, canvas, legendEl);
  const fig = h('figure', { class: 'pfc-figure' });
  if (o.title) fig.append(h('figcaption', { class: 'pfc-title', text: o.title }));
  fig.append(toolbar, stage, help, live);
  el.append(fig);
  const ctx = canvas.getContext?.('2d') ?? null;

  // ---------- data ----------
  function setData(input) {
    base = (input ?? []).map(toBar).filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close)).sort((a, b) => a.time - b.time);
    if (!o.interval) baseMs = base.length > 1 ? detectInterval(base) : baseMs || 6e4;
    if (!tfMs || tfMs < baseMs) tfMs = o.timeframe ? Math.max(parseTf(o.timeframe), baseMs) : baseMs;
    if (!o.priceFormat && base.length) priceFmt = autoPriceFormat(base[base.length - 1].close);
    recompute();
  }

  function recompute() {
    if (tfMs < baseMs) tfMs = baseMs;
    bars = tfMs === baseMs ? base.slice() : resample(base, tfMs);
    shown = o.type === 'heikin' ? heikinAshi(bars) : bars;
    computed = specs.map((s, i) => ({ ...s, values: s.def.calc(bars, s.params), color: PALETTE[(i + 1) % PALETTE.length] }));
    if (view.count > bars.length + RIGHT_PAD) view.count = Math.max(10, bars.length + RIGHT_PAD);
    if (cursor >= bars.length) cursor = bars.length - 1;
    schedule();
  }

  function setIndicators(list) {
    specs = [...new Map((list ?? []).map(parseIndicator).map((s) => [s.id, s])).values()];
  }

  // ---------- toolbar ----------
  function buildToolbar() {
    toolbar.replaceChildren();
    if (!o.toolbar) { toolbar.hidden = true; return; }
    const tfs = (o.timeframes ?? DEFAULT_TIMEFRAMES).map(parseTf).filter((ms) => ms >= baseMs && ms % baseMs === 0);
    if (!tfs.includes(baseMs)) tfs.unshift(baseMs);
    const tfGroup = h('div', { class: 'pfc-group', role: 'group', 'aria-label': 'Timeframe' },
      tfs.map((ms) => h('button', { type: 'button', 'aria-pressed': String(ms === tfMs), onclick: () => api.timeframe(ms), text: tfLabel(ms) })));
    const typeSel = h('select', { 'aria-label': 'Chart type', onchange: (e) => api.type(e.target.value) },
      Object.entries(TYPES).map(([v, label]) => h('option', { value: v, selected: v === o.type, text: label })));
    const active = new Set(specs.map((s) => s.name));
    const menu = h('details', { class: 'pfc-menu' }, h('summary', { text: `Indicators${specs.length ? ` (${specs.length})` : ''}` }),
      h('div', { class: 'pfc-menu-list' }, Object.entries(INDICATORS).map(([name, def]) =>
        h('label', {}, h('input', { type: 'checkbox', checked: active.has(name), onchange: (e) => (e.target.checked ? api.addIndicator(name) : api.removeIndicator(name)) }), ` ${def.label}`))));
    const fit = h('button', { type: 'button', class: 'pfc-fit', onclick: () => api.fit(), text: 'Reset view' });
    const dot = h('span', { class: 'pfc-live', hidden: Date.now() - lastLive > 15000, text: 'Live' });
    toolbar.append(tfGroup, typeSel, menu, fit, dot);
  }

  // ---------- geometry ----------
  function layout() {
    const W = Math.max(200, o.width ?? (stage.clientWidth || el.clientWidth || 800));
    const H = o.height;
    const subs = computed.filter((c) => c.def.pane === 'sub');
    const subH = Math.max(60, Math.min(130, Math.round(H * 0.18)));
    const plotW = W - AXIS_W;
    const mainH = Math.max(120, H - TIME_H - subs.length * subH);
    const panes = [{ kind: 'main', top: 0, h: mainH }];
    subs.forEach((c, i) => panes.push({ kind: 'sub', c, top: mainH + i * subH, h: subH }));
    return { W, H: mainH + subs.length * subH + TIME_H, plotW, panes, barW: plotW / view.count };
  }
  const rightPos = () => bars.length - 1 + RIGHT_PAD - view.offset;
  const xOf = (i, L) => L.plotW - (rightPos() - i + 0.5) * L.barW;
  const indexAt = (px, L) => Math.round(rightPos() + 0.5 - (L.plotW - px) / L.barW);
  function visibleRange() {
    const r = rightPos();
    return [Math.max(0, Math.floor(r - view.count)), Math.min(bars.length - 1, Math.ceil(r))];
  }
  function clampView() {
    view.count = Math.max(10, Math.min(Math.max(10, bars.length + RIGHT_PAD), view.count));
    view.offset = Math.max(0, Math.min(Math.max(0, bars.length - 5), view.offset));
  }

  function colors() {
    const cs = getComputedStyle(el);
    const v = (n, f) => cs.getPropertyValue(n).trim() || f;
    return {
      up: v('--pfc-up', '#089981'), down: v('--pfc-down', '#F23645'), text: v('--pfc-text', cs.color || '#333'),
      grid: v('--pfc-grid', 'rgba(128,128,128,0.15)'), cross: v('--pfc-crosshair', 'rgba(128,128,128,0.8)'),
      bg: v('--pfc-bg', '#fff'), font: `11px ${cs.fontFamily || 'system-ui, sans-serif'}`,
    };
  }

  // ---------- drawing ----------
  function schedule() {
    if (raf || destroyed) return;
    raf = (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16))(() => { raf = 0; draw(); });
  }

  function draw() {
    clampView();
    const L = layout();
    updateLegend();
    updateSummary();
    if (!ctx) return;
    const dpr = globalThis.devicePixelRatio || 1;
    if (canvas.width !== Math.round(L.W * dpr) || canvas.height !== Math.round(L.H * dpr)) {
      canvas.width = Math.round(L.W * dpr);
      canvas.height = Math.round(L.H * dpr);
      canvas.style.width = `${L.W}px`;
      canvas.style.height = `${L.H}px`;
    }
    const C = colors();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, L.W, L.H);
    ctx.font = C.font;
    ctx.textBaseline = 'middle';
    if (!bars.length) {
      ctx.fillStyle = C.text;
      ctx.textAlign = 'center';
      ctx.fillText('No data', L.W / 2, L.H / 2);
      return;
    }
    const [from, to] = visibleRange();
    const bw = Math.max(1, L.barW * 0.7);

    for (const p of L.panes) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, p.top, L.plotW, p.h);
      ctx.clip();
      if (p.kind === 'main') drawMain(p, L, C, from, to, bw);
      else drawSub(p, L, C, from, to, bw);
      ctx.restore();
      // pane separator + price axis
      ctx.strokeStyle = C.grid;
      ctx.beginPath();
      ctx.moveTo(0, p.top + p.h + 0.5);
      ctx.lineTo(L.W, p.top + p.h + 0.5);
      ctx.moveTo(L.plotW + 0.5, p.top);
      ctx.lineTo(L.plotW + 0.5, p.top + p.h);
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.textAlign = 'left';
      for (const t of p.ticks) ctx.fillText(p.fmt(t), L.plotW + 6, p.y(t));
      if (p.label) { ctx.textAlign = 'left'; ctx.fillText(p.label, 6, p.top + 10); }
    }
    drawTimeAxis(L, C, from, to);
    drawLastPrice(L, C);
    drawCrosshair(L, C);
  }

  function scaleFor(lo, hi, top, h, pad = 0.08) {
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (lo === hi) { lo -= Math.abs(lo) * 0.01 || 1; hi += Math.abs(hi) * 0.01 || 1; }
    const span = hi - lo;
    const s = scaleLinear().domain([lo - span * pad, hi + span * pad]).range([top + h - 4, top + 4]);
    return s;
  }

  function drawMain(p, L, C, from, to, bw) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = from; i <= to; i++) {
      const b = shown[i];
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
    }
    const overlays = computed.filter((c) => c.def.pane === 'main');
    for (const c of overlays) for (const arr of Object.values(c.values)) for (let i = from; i <= to; i++) {
      const v = arr[i];
      if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    const y = scaleFor(lo, hi, p.top, p.h);
    p.y = y;
    p.ticks = y.ticks(Math.max(2, Math.round(p.h / 55)));
    p.fmt = priceFmt;
    p.scale = y;
    gridY(p, L, C);
    gridX(p, L, C, from, to);

    // volume histogram in the bottom 18% of the price pane
    if (specs.some((s) => s.name === 'volume')) {
      let vmax = 0;
      for (let i = from; i <= to; i++) vmax = Math.max(vmax, bars[i].volume || 0);
      if (vmax > 0) {
        const vh = p.h * 0.18;
        ctx.globalAlpha = 0.35;
        for (let i = from; i <= to; i++) {
          const b = bars[i];
          const hgt = ((b.volume || 0) / vmax) * vh;
          ctx.fillStyle = b.close >= b.open ? C.up : C.down;
          ctx.fillRect(xOf(i, L) - bw / 2, p.top + p.h - hgt, bw, hgt);
        }
        ctx.globalAlpha = 1;
      }
    }

    // Bollinger fill
    const bb = overlays.find((c) => c.name === 'bb');
    if (bb) {
      const up = bb.values['BB upper'];
      const lw = bb.values['BB lower'];
      ctx.beginPath();
      let started = false;
      for (let i = from; i <= to; i++) if (up[i] != null) { const X = xOf(i, L); started ? ctx.lineTo(X, y(up[i])) : ctx.moveTo(X, y(up[i])); started = true; }
      for (let i = to; i >= from; i--) if (lw[i] != null) ctx.lineTo(xOf(i, L), y(lw[i]));
      ctx.fillStyle = bb.color;
      ctx.globalAlpha = 0.07;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // price
    const type = o.type;
    if (type === 'line' || type === 'area') {
      ctx.beginPath();
      for (let i = from; i <= to; i++) { const X = xOf(i, L); i === from ? ctx.moveTo(X, y(shown[i].close)) : ctx.lineTo(X, y(shown[i].close)); }
      const lineColor = PALETTE[0];
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (type === 'area') {
        ctx.lineTo(xOf(to, L), p.top + p.h);
        ctx.lineTo(xOf(from, L), p.top + p.h);
        ctx.closePath();
        ctx.fillStyle = lineColor;
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 1;
    } else {
      for (let i = from; i <= to; i++) {
        const b = shown[i];
        const X = Math.round(xOf(i, L)) + 0.5;
        const isUp = b.close >= b.open;
        const col = isUp ? C.up : C.down;
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = 1;
        if (type === 'ohlc') {
          ctx.beginPath();
          ctx.moveTo(X, y(b.high));
          ctx.lineTo(X, y(b.low));
          ctx.moveTo(X - bw / 2, y(b.open));
          ctx.lineTo(X, y(b.open));
          ctx.moveTo(X, y(b.close));
          ctx.lineTo(X + bw / 2, y(b.close));
          ctx.stroke();
          continue;
        }
        const top = y(Math.max(b.open, b.close));
        const bot = y(Math.min(b.open, b.close));
        ctx.beginPath();
        ctx.moveTo(X, y(b.high));
        ctx.lineTo(X, top);
        ctx.moveTo(X, bot);
        ctx.lineTo(X, y(b.low));
        ctx.stroke();
        const bh = Math.max(1, bot - top);
        if (type === 'hollow' && isUp && bw > 3) ctx.strokeRect(X - bw / 2 + 0.5, top + 0.5, bw - 1, bh - 1);
        else ctx.fillRect(X - bw / 2, top, bw, bh);
      }
    }

    // overlay lines
    for (const c of overlays) {
      Object.entries(c.values).forEach(([name, arr], k) => {
        ctx.strokeStyle = c.color;
        ctx.lineWidth = name === 'BB mid' ? 1 : 1.5;
        ctx.setLineDash(name === 'BB mid' ? [4, 3] : k === 0 ? [] : [6, 3]);
        polyline(arr, from, to, L, y);
      });
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    drawMarkers(L, C, from, to, y);
  }

  // Buy / sell markers: green ▲ under the candle for buys, red ▼ over it for sells.
  function markersAt(i) {
    if (!markers.length || !bars[i]) return [];
    const t = bars[i].time;
    return markers.filter((m) => bucket(m.time, tfMs) === t);
  }

  function drawMarkers(L, C, from, to, y) {
    if (!markers.length) return;
    const size = Math.max(5, Math.min(9, L.barW * 0.45));
    for (let i = from; i <= to; i++) {
      const list = markersAt(i);
      if (!list.length) continue;
      const X = xOf(i, L);
      let below = 0;
      let above = 0;
      for (const mk of list) {
        const buy = mk.side === 'buy';
        const col = mk.color ?? (buy ? C.up : C.down);
        const yy = buy ? y(shown[i].low) + 6 + below * (size * 2 + 4) : y(shown[i].high) - 6 - above * (size * 2 + 4);
        if (buy) below++; else above++;
        ctx.fillStyle = col;
        ctx.beginPath();
        if (buy) { ctx.moveTo(X, yy); ctx.lineTo(X + size, yy + size * 1.6); ctx.lineTo(X - size, yy + size * 1.6); }
        else { ctx.moveTo(X, yy); ctx.lineTo(X + size, yy - size * 1.6); ctx.lineTo(X - size, yy - size * 1.6); }
        ctx.closePath();
        ctx.fill();
        // Dotted line at the fill price, if one was given.
        if (mk.price != null) {
          ctx.strokeStyle = col;
          ctx.setLineDash([1, 2]);
          ctx.beginPath();
          ctx.moveTo(X - L.barW, Math.round(y(mk.price)) + 0.5);
          ctx.lineTo(X + L.barW, Math.round(y(mk.price)) + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        const label = mk.text ?? (buy ? 'B' : 'S');
        if (label) {
          ctx.fillStyle = col;
          ctx.textAlign = 'center';
          ctx.fillText(label, X, buy ? yy + size * 1.6 + 8 : yy - size * 1.6 - 8);
        }
      }
    }
  }

  function markerText(m) {
    return `${m.side === 'buy' ? 'Buy' : 'Sell'}${m.size != null ? ` ${m.size}` : ''}${m.price != null ? ` at ${priceFmt(m.price)}` : ''}${m.text && m.text !== 'B' && m.text !== 'S' ? ` (${m.text})` : ''}`;
  }

  function drawSub(p, L, C, from, to, bw) {
    const c = p.c;
    let lo = Infinity;
    let hi = -Infinity;
    if (c.def.range) [lo, hi] = c.def.range;
    else for (const arr of Object.values(c.values)) for (let i = from; i <= to; i++) { const v = arr[i]; if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    if (c.def.hist) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const y = scaleFor(lo, hi, p.top, p.h, c.def.range ? 0.02 : 0.1);
    p.y = y;
    p.ticks = c.def.levels ?? y.ticks(3);
    p.fmt = (v) => (Math.abs(v) >= 100 || c.def.range ? Math.round(v).toString() : priceFmt(v));
    p.label = `${c.def.label} ${c.params.join(' ')}`;
    gridX(p, L, C, from, to);
    for (const lv of c.def.levels ?? []) {
      ctx.strokeStyle = C.grid;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y(lv)) + 0.5);
      ctx.lineTo(L.plotW, Math.round(y(lv)) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    Object.entries(c.values).forEach(([name, arr], k) => {
      if (name === c.def.hist) {
        for (let i = from; i <= to; i++) {
          const v = arr[i];
          if (v == null) continue;
          ctx.fillStyle = v >= 0 ? C.up : C.down;
          ctx.globalAlpha = 0.5;
          const y0 = y(0);
          ctx.fillRect(xOf(i, L) - bw / 2, Math.min(y0, y(v)), bw, Math.abs(y(v) - y0));
          ctx.globalAlpha = 1;
        }
        return;
      }
      ctx.strokeStyle = k === 0 ? c.color : PALETTE[(PALETTE.indexOf(c.color) + 1) % PALETTE.length];
      ctx.setLineDash(k === 0 ? [] : [6, 3]);
      ctx.lineWidth = 1.5;
      polyline(arr, from, to, L, y);
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    });
  }

  function polyline(arr, from, to, L, y) {
    ctx.beginPath();
    let pen = false;
    for (let i = from; i <= to; i++) {
      const v = arr[i];
      if (v == null) { pen = false; continue; }
      const X = xOf(i, L);
      pen ? ctx.lineTo(X, y(v)) : ctx.moveTo(X, y(v));
      pen = true;
    }
    ctx.stroke();
  }

  function gridY(p, L, C) {
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    for (const t of p.ticks) { const Y = Math.round(p.y(t)) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(L.plotW, Y); }
    ctx.stroke();
  }

  function timeStep(L) {
    const k = Math.max(1, Math.ceil(90 / L.barW));
    const nice = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 24, 30, 48, 60, 96, 120, 240, 480, 1000];
    return nice.find((n) => n >= k) ?? k;
  }

  function gridX(p, L, C, from, to) {
    const step = timeStep(L);
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    for (let i = from - (from % step); i <= to; i += step) { if (i < from) continue; const X = Math.round(xOf(i, L)) + 0.5; ctx.moveTo(X, p.top); ctx.lineTo(X, p.top + p.h); }
    ctx.stroke();
  }

  function fmtBarTime(t, full) {
    const d = new Date(t);
    if (tfMs >= UNITS.D) return fmtTime(full ? '%a %b %-d, %Y' : '%b %-d')(d);
    return fmtTime(full ? '%a %b %-d, %Y %H:%M' : '%H:%M')(d);
  }

  function drawTimeAxis(L, C, from, to) {
    const top = L.H - TIME_H;
    const step = timeStep(L);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'center';
    let prevDay = null;
    for (let i = from - (from % step); i <= to; i += step) {
      if (i < from) continue;
      const t = bars[i].time;
      const day = new Date(t).toDateString();
      let label = fmtBarTime(t, false);
      if (tfMs < UNITS.D && day !== prevDay && prevDay !== null) label = fmtTime('%b %-d')(new Date(t));
      if (tfMs >= UNITS.D && new Date(t).getMonth() === 0 && new Date(t).getDate() <= 7) label = fmtTime('%Y')(new Date(t));
      prevDay = day;
      ctx.fillText(label, xOf(i, L), top + TIME_H / 2);
    }
  }

  function tag(text, x, y, bg, fg, L) {
    const w = Math.max(AXIS_W - 4, ctx.measureText(text).width + 10);
    ctx.fillStyle = bg;
    ctx.fillRect(x, y - 9, w, 18);
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.fillText(text, x + 5, y);
  }

  function drawLastPrice(L, C) {
    const main = L.panes[0];
    const b = shown[bars.length - 1];
    if (!b) return;
    const Y = Math.round(main.y(bars[bars.length - 1].close)) + 0.5;
    if (Y < main.top || Y > main.top + main.h) return;
    const col = b.close >= b.open ? C.up : C.down;
    ctx.strokeStyle = col;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(0, Y);
    ctx.lineTo(L.plotW, Y);
    ctx.stroke();
    ctx.setLineDash([]);
    tag(priceFmt(bars[bars.length - 1].close), L.plotW + 2, Y, col, '#fff', L);
  }

  function drawCrosshair(L, C) {
    if (cursor < 0 || cursor >= bars.length) return;
    const X = Math.round(xOf(cursor, L)) + 0.5;
    if (X < 0 || X > L.plotW) return;
    ctx.strokeStyle = C.cross;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(X, 0);
    ctx.lineTo(X, L.H - TIME_H);
    const main = L.panes[0];
    const Y = pointerY ?? main.y(bars[cursor].close);
    const pane = L.panes.find((p) => Y >= p.top && Y <= p.top + p.h);
    if (pane) { ctx.moveTo(0, Math.round(Y) + 0.5); ctx.lineTo(L.plotW, Math.round(Y) + 0.5); }
    ctx.stroke();
    ctx.setLineDash([]);
    const inv = C.text;
    if (pane) tag(pane.fmt(pane.y.invert(Y)), L.plotW + 2, Y, inv, C.bg, L);
    const label = fmtBarTime(bars[cursor].time, true);
    const w = ctx.measureText(label).width + 12;
    ctx.fillStyle = inv;
    ctx.fillRect(Math.min(L.plotW - w, Math.max(0, X - w / 2)), L.H - TIME_H + 2, w, TIME_H - 4);
    ctx.fillStyle = C.bg;
    ctx.textAlign = 'center';
    ctx.fillText(label, Math.min(L.plotW - w / 2, Math.max(w / 2, X)), L.H - TIME_H / 2);
  }

  // ---------- text: legend, summary, announcements ----------
  function barText(i) {
    const b = shown[i];
    const prev = bars[i - 1];
    const chg = prev ? ((bars[i].close - prev.close) / prev.close) * 100 : 0;
    return { b, chg };
  }

  function updateLegend() {
    if (!bars.length) { legendEl.replaceChildren(); return; }
    const i = cursor >= 0 ? cursor : bars.length - 1;
    const { b, chg } = barText(i);
    const dir = chg >= 0 ? 'up' : 'down';
    const ind = computed.flatMap((c) => Object.entries(c.values).map(([name, arr]) => `<span style="color:${c.color}">${esc(name)} ${arr[i] == null ? '–' : esc((c.def.range ? arr[i].toFixed(1) : priceFmt(arr[i])))}</span>`));
    legendEl.innerHTML =
      `<div><strong>${esc(o.symbol ?? o.title ?? '')}</strong> <span class="pfc-muted">${tfLabel(tfMs)}</span> ` +
      `O <b>${priceFmt(b.open)}</b> H <b>${priceFmt(b.high)}</b> L <b>${priceFmt(b.low)}</b> C <b>${priceFmt(b.close)}</b> ` +
      `<span class="pfc-${dir}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</span>` +
      (specs.some((s) => s.name === 'volume') ? ` <span class="pfc-muted">Vol ${volFormat.format(bars[i].volume || 0)}</span>` : '') +
      `</div>${ind.length ? `<div class="pfc-ind">${ind.join(' ')}</div>` : ''}` +
      markersAt(i).map((mk) => `<div class="pfc-${mk.side === 'buy' ? 'up' : 'down'}">${mk.side === 'buy' ? '▲' : '▼'} ${esc(markerText(mk))}</div>`).join('');
  }

  let summaryAt = 0;
  function updateSummary(force) {
    const now = Date.now();
    if (!force && now - summaryAt < 2000) return;
    summaryAt = now;
    if (!bars.length) { canvas.setAttribute('aria-label', `${o.title ?? 'Price'} chart, no data`); return; }
    const [from, to] = visibleRange();
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = from; i <= to; i++) { lo = Math.min(lo, bars[i].low); hi = Math.max(hi, bars[i].high); }
    const first = bars[from].open;
    const last = bars[to].close;
    const chg = ((last - first) / first) * 100;
    canvas.setAttribute('aria-label',
      `${o.title ?? o.symbol ?? 'Price'} ${TYPES[o.type].toLowerCase()} chart, ${tfLabel(tfMs)} candles. Showing ${to - from + 1} candles from ${fmtBarTime(bars[from].time, true)} to ${fmtBarTime(bars[to].time, true)}. ` +
      `Last ${priceFmt(last)}, ${chg >= 0 ? 'up' : 'down'} ${Math.abs(chg).toFixed(2)}% over the view. High ${priceFmt(hi)}, low ${priceFmt(lo)}.` +
      (specs.length ? ` Indicators: ${specs.map((s) => s.def.label).join(', ')}.` : ''));
  }

  function announce(i) {
    const { b, chg } = barText(i);
    const ind = computed.flatMap((c) => Object.entries(c.values).filter(([, a]) => a[i] != null).map(([n, a]) => `${n} ${c.def.range ? a[i].toFixed(1) : priceFmt(a[i])}`));
    live.textContent = `${fmtBarTime(b.time, true)}. Open ${priceFmt(b.open)}, high ${priceFmt(b.high)}, low ${priceFmt(b.low)}, close ${priceFmt(b.close)}, ${chg >= 0 ? 'up' : 'down'} ${Math.abs(chg).toFixed(2)}%. Volume ${volFormat.format(bars[i].volume || 0)}.${ind.length ? ' ' + ind.join(', ') + '.' : ''}${markersAt(i).map((mk) => ' ' + markerText(mk) + '.').join('')}`;
  }

  // ---------- interaction ----------
  let drag = null;
  const localX = (e) => e.clientX - canvas.getBoundingClientRect().left;
  const localY = (e) => e.clientY - canvas.getBoundingClientRect().top;
  const on = (t, ev, fn, o2) => { t.addEventListener(ev, fn, o2); return () => t.removeEventListener(ev, fn, o2); };
  const offs = [
    on(canvas, 'pointerdown', (e) => { drag = { x: e.clientX, offset: view.offset }; canvas.setPointerCapture?.(e.pointerId); }),
    on(canvas, 'pointermove', (e) => {
      const L = layout();
      if (drag) {
        view.offset = drag.offset + (e.clientX - drag.x) / L.barW;
        clampView();
      }
      const px = localX(e);
      cursor = px <= L.plotW ? Math.max(0, Math.min(bars.length - 1, indexAt(px, L))) : -1;
      pointerY = localY(e);
      schedule();
    }),
    on(canvas, 'pointerup', () => { drag = null; }),
    on(canvas, 'pointerleave', () => { drag = null; cursor = -1; pointerY = null; schedule(); }),
    on(canvas, 'dblclick', () => api.fit()),
    on(canvas, 'wheel', (e) => {
      e.preventDefault();
      const L = layout();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        view.offset += (e.deltaX || e.deltaY) / L.barW;
      } else {
        const px = localX(e);
        const before = rightPos() + 0.5 - (L.plotW - px) / L.barW;
        view.count *= Math.exp(e.deltaY * 0.0015);
        clampView();
        const bw2 = L.plotW / view.count;
        // keep the bar under the pointer still
        view.offset = bars.length - 1 + RIGHT_PAD - (before - 0.5 + (L.plotW - px) / bw2);
      }
      clampView();
      schedule();
    }, { passive: false }),
    on(stage, 'keydown', (e) => {
      if (!bars.length) return;
      const n = bars.length;
      let handled = true;
      pointerY = null;
      if (e.key === 'ArrowLeft' && e.shiftKey) view.offset += 10;
      else if (e.key === 'ArrowRight' && e.shiftKey) view.offset -= 10;
      else if (e.key === 'ArrowLeft') cursor = cursor < 0 ? n - 1 : Math.max(0, cursor - 1);
      else if (e.key === 'ArrowRight') cursor = cursor < 0 ? n - 1 : Math.min(n - 1, cursor + 1);
      else if (e.key === 'Home') cursor = 0;
      else if (e.key === 'End') cursor = n - 1;
      else if (e.key === '+' || e.key === '=') view.count /= 1.25;
      else if (e.key === '-' || e.key === '_') view.count *= 1.25;
      else if (e.key === 'Escape') cursor = -1;
      else handled = false;
      if (!handled) return;
      e.preventDefault();
      clampView();
      if (cursor >= 0) {
        // keep the cursor in view
        const [from, to] = visibleRange();
        if (cursor < from) view.offset += from - cursor + 2;
        if (cursor > to) view.offset -= cursor - to + 2;
        clampView();
        announce(cursor);
      }
      schedule();
    }),
    on(stage, 'blur', () => { cursor = -1; schedule(); }),
  ];
  let ro = null;
  if (typeof ResizeObserver !== 'undefined' && o.width == null) {
    ro = new ResizeObserver(() => schedule());
    ro.observe(stage);
  }
  // Canvas colors come from CSS custom properties, so repaint when the theme flips:
  // the OS color scheme, or a data-theme attribute on <html>/<body> (as @profullstack/css uses).
  let mo = null;
  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) offs.push(on(mq, 'change', () => schedule()));
  }
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    mo = new MutationObserver(() => schedule());
    for (const t of [document.documentElement, document.body]) {
      if (t) mo.observe(t, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    }
  }

  // ---------- public API ----------
  const api = {
    el,
    kind: 'candlestick',
    /** Replace all bars (and optionally merge options). */
    update(newData, newOpts) {
      if (newOpts) {
        Object.assign(o, newOpts);
        if (newOpts.indicators) setIndicators(newOpts.indicators);
        if (newOpts.timeframe) tfMs = parseTf(newOpts.timeframe);
      }
      if (newData !== undefined) setData(newData);
      else recompute();
      buildToolbar();
      return api;
    },
    set(newOpts) { return api.update(undefined, newOpts); },
    /**
     * Stream data in. A bar ({time, open, high, low, close, volume}) replaces or appends;
     * a tick ({time?, price, volume?}) updates the forming candle or starts a new one.
     */
    push(item) {
      if (Array.isArray(item) && typeof item[0] === 'object') { item.forEach((x) => api.push(x)); return api; }
      const isTick = item.price != null || item.p != null;
      const now = item.time ?? item.t ?? Date.now();
      let bar;
      if (isTick) {
        const price = +(item.price ?? item.p);
        const vol = +(item.volume ?? item.size ?? item.q ?? 0);
        const t = bucket(toMs(now), baseMs || 6e4);
        const last = base[base.length - 1];
        if (last && last.time === t) {
          last.high = Math.max(last.high, price);
          last.low = Math.min(last.low, price);
          last.close = price;
          last.volume += vol;
        } else if (!last || t > last.time) {
          base.push({ time: t, open: last ? last.close : price, high: Math.max(price, last ? last.close : price), low: Math.min(price, last ? last.close : price), close: price, volume: vol });
          if (!o.interval && !baseMs) baseMs = 6e4;
        } else return api; // stale tick
      } else {
        bar = toBar(item);
        if (!Number.isFinite(bar.time)) bar.time = Date.now();
        const last = base[base.length - 1];
        if (last && last.time === bar.time) base[base.length - 1] = bar;
        else if (!last || bar.time > last.time) base.push(bar);
        else {
          const i = base.findIndex((b) => b.time === bar.time);
          if (i >= 0) base[i] = bar; else return api;
        }
        if (!o.interval && base.length === 3) { baseMs = detectInterval(base); buildToolbar(); }
      }
      if (base.length > o.maxBars) base.splice(0, base.length - o.maxBars);
      if (!tfMs) tfMs = baseMs;
      if (!o.priceFormat && base.length === 1) priceFmt = autoPriceFormat(base[0].close);
      const wasLive = Date.now() - lastLive < 15000;
      lastLive = Date.now();
      if (!wasLive) buildToolbar();
      recompute();
      return api;
    },
    /** Switch timeframe: "5m", "1h", "1D"... Must be a multiple of the data's interval. */
    timeframe(tf) {
      if (tf === undefined) return tfLabel(tfMs);
      const ms = parseTf(tf);
      if (ms < baseMs) throw new Error(`Timeframe ${tf} is finer than the data (${tfLabel(baseMs)})`);
      tfMs = ms;
      view.offset = 0;
      cursor = -1;
      recompute();
      buildToolbar();
      updateSummary(true);
      return api;
    },
    /** candles | hollow | heikin | ohlc | line | area */
    type(t) {
      if (t === undefined) return o.type;
      if (!TYPES[t]) throw new Error(`Unknown type "${t}". Use ${Object.keys(TYPES).join(', ')}`);
      o.type = t;
      recompute();
      buildToolbar();
      return api;
    },
    /** "sma:50", "bb:20:2", "rsi", "macd:12:26:9", "vwap", "stoch", "atr", "ema:200", "volume" */
    addIndicator(spec) {
      const s = parseIndicator(spec);
      if (!specs.some((x) => x.id === s.id)) specs.push(s);
      recompute();
      buildToolbar();
      return api;
    },
    /** Remove by full id ("sma:50") or by name ("sma" removes every SMA). */
    removeIndicator(spec) {
      const key = String(spec).toLowerCase();
      specs = specs.filter((s) => s.id !== key && s.name !== key);
      recompute();
      buildToolbar();
      return api;
    },
    get indicators() { return specs.map((s) => s.id); },
    /** Snap back to the latest candle at the default zoom. */
    /**
     * Buy/sell markers: [{ time, side: 'buy' | 'sell', price?, size?, text? }].
     * Replaces the list; call with no argument to read it.
     */
    markers(list) {
      if (list === undefined) return markers.slice();
      markers = (list ?? []).map(toMarker);
      schedule();
      return api;
    },
    /** Add one marker, e.g. when your bot fills an order. */
    mark(m) {
      markers.push(toMarker(m));
      schedule();
      return api;
    },
    fit() {
      view.offset = 0;
      view.count = o.visible ?? 120;
      clampView();
      schedule();
      return api;
    },
    get data() { return bars.slice(); },
    destroy() {
      destroyed = true;
      offs.forEach((f) => f());
      ro?.disconnect();
      mo?.disconnect();
      el.replaceChildren();
      el.classList.remove('pfc', 'pfc-trading');
    },
  };

  setIndicators(o.indicators);
  setData(data);
  buildToolbar();
  draw();
  return api;
}
