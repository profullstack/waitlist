// @profullstack/charts: one function, every chart.
//
//   import $ from '@profullstack/charts';
//   $('#sales').chart('line', rows);
//   $('#share').chart('pie', { apples: 3, pears: 5 });
//   const btc = $('#btc').chart('candlestick', bars, { indicators: ['volume', 'sma:20', 'rsi'] });
//   btc.push({ price: 43120.5 });                      // live tick
//   const c = $.chart('bar', [3, 1, 4]);  document.body.append(c.el);  // detached
import { cartesian, pie, sparkline } from './basic.js';
import { candlestick } from './candlestick.js';
import { histogram, heatmap, calendar, gauge, radar, treemap, funnel, waterfall, barh, boxplot, stat, depth } from './more.js';
import { resolveEl } from './core.js';
import { injectCss, css } from './style.js';
import * as indicators from './indicators.js';

const types = {
  line: (el, d, o) => cartesian(el, d, o, 'line'),
  area: (el, d, o) => cartesian(el, d, o, 'area'),
  bar: (el, d, o) => cartesian(el, d, o, 'bar'),
  scatter: (el, d, o) => cartesian(el, d, o, 'scatter'),
  pie: (el, d, o) => pie(el, d, o, 'pie'),
  donut: (el, d, o) => pie(el, d, o, 'donut'),
  sparkline: (el, d, o) => sparkline(el, d, o),
  candlestick: (el, d, o) => candlestick(el, d, o),
};
Object.assign(types, { histogram, heatmap, calendar, gauge, radar, treemap, funnel, waterfall, barh, boxplot, stat, depth });
types.bubble = (el, d, o) => cartesian(el, d, o, 'scatter');
types.combo = (el, d, o) => cartesian(el, d, o, 'bar');
types.ranking = (el, d, o) => barh(el, d, { sort: true, ...o });
types.hbar = types.barh;
types.box = types.boxplot;
types.kpi = types.stat;
types.orderbook = types.depth;
types.meter = types.gauge;
types.column = types.bar;
types.doughnut = types.donut;
types.candles = types.candlestick;
types.ohlc = (el, d, o) => candlestick(el, d, { type: 'ohlc', ...o });
types.trading = types.candlestick;

function render(el, type, data, opts = {}) {
  // $('#x').chart({ type: 'pie', data, ...opts }) also works.
  if (type && typeof type === 'object') ({ type, data, ...opts } = type);
  const make = types[String(type).toLowerCase()];
  if (!make) throw new Error(`@profullstack/charts: unknown chart type "${type}". Try: ${Object.keys(types).join(', ')}`);
  if ($.injectCss !== false) injectCss();
  el.__pfcChart?.destroy();
  const chart = make(el, data, opts);
  el.__pfcChart = chart;
  return chart;
}

/**
 * Wrap an element (or selector) so you can draw a chart in it.
 * @param {string|Element} target
 */
export default function $(target) {
  const el = resolveEl(target);
  return {
    el,
    /** Draw a chart here. Calling it again replaces the previous chart. */
    chart: (type, data, opts) => render(el, type, data, opts),
    /** The chart currently drawn in this element, if any. */
    get current() { return el.__pfcChart ?? null; },
  };
}

/**
 * Make a chart without an element: it renders into a new <div> you append anywhere
 * (chart.el). Pass { el: '#target' } in opts to render into an existing element instead.
 */
$.chart = (type, data, opts = {}) => {
  if (type && typeof type === 'object') ({ type, data, ...opts } = type);
  const el = opts.el ? resolveEl(opts.el) : document.createElement('div');
  const { el: _ignored, ...rest } = opts;
  return render(el, type, data, rest);
};

/** Add your own chart type: $.register('gauge', (el, data, opts) => api). */
$.register = (name, factory) => { types[name.toLowerCase()] = factory; return $; };
$.types = () => Object.keys(types);
$.indicators = indicators;
$.css = css;
$.injectCss = true;
$.version = '0.2.0';

export { $, indicators, css };
export { parseTf, resample, toBar } from './candlestick.js';
