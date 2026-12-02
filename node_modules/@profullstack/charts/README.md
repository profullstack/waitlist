# @profullstack/charts

Accessible charts in one call. Basic charts in SVG and a live candlestick trading chart on
canvas, with indicators, timeframes, zoom and pan. Built on d3. MIT.

**Demo and docs:** https://profullstack.com/charts/

```sh
npm i @profullstack/charts
```

```js
import $ from '@profullstack/charts';

$('#sales').chart('line', [
  { month: 'Jan', sales: 120, costs: 80 },
  { month: 'Feb', sales: 140, costs: 95 },
]);
$('#share').chart('pie', { Chrome: 64, Safari: 19, Firefox: 7 });
$('#trend').chart('sparkline', [12, 14, 13, 17, 16, 19]);

const btc = $('#btc').chart('candlestick', bars, {
  title: 'BTC/USD',
  indicators: ['volume', 'sma:20', 'ema:50', 'bb:20:2', 'rsi', 'macd'],
});
btc.push({ price: 64123.5, volume: 0.2 }); // a live tick updates the forming candle
```

No element yet? `$.chart(type, data, options)` returns a chart whose `chart.el` you append anywhere.

No bundler? Use the script tag:

```html
<script src="https://unpkg.com/@profullstack/charts/dist/charts.global.js"></script>
<script>$('#el').chart('bar', [3, 1, 4]);</script>
```

It sets `window.$` only when nothing else has claimed `$`, so jQuery is safe. It always sets
`window.pfcharts`. An ESM bundle with d3 inlined is at `@profullstack/charts/bundle`.

## Chart types

| type | data |
| --- | --- |
| `line`, `area`, `bar` (`column`), `scatter` | `[{ x, y1, y2 }]`: x is the first key, y is every other numeric key. Or `[3, 1, 4]`, or `{ a: 1, b: 2 }` |
| `pie`, `donut` | `{ label: value }`, or rows plus `x`/`y` |
| `sparkline` | `[numbers]` |
| `candlestick` (`ohlc`) | `[{ time, open, high, low, close, volume }]` or `[[t, o, h, l, c, v]]`. `time` can be ms, unix seconds, a Date or an ISO string |

### More types

| type | data | notable options |
| --- | --- | --- |
| `histogram` | `[numbers]` or rows + `value` | `bins` |
| `heatmap` | `[{ x, y, value }]` or `{ x: [...], y: [...], values: [[...]] }` | `colors`, `min`, `max` (diverging colors when values cross 0) |
| `calendar` | a list of dates (counted per day), `{ '2026-12-01': 4 }`, or `[{ date, value }]` | `unit`, `from`, `to`, `colors` |
| `gauge` (`meter`) | `72` or `{ value, min, max }` | `bands: [{ to, color }]`, `label` (renders as an ARIA `meter`) |
| `radar` | `[{ axis: 'Speed', A: 3, B: 5 }]` | `max` |
| `treemap` | `{ label: value }`, rows + `group`/`value`, or a `{ name, children }` tree | `group`, `value` |
| `funnel` | `{ step: value }` in order | shows the share of previous and of first |
| `waterfall` | `{ step: delta }` | `total`, `start`, `totalLabel` |
| `ranking` / `barh` | `{ label: value }` | `sort` (ranking sorts), `limit` |
| `boxplot` | `{ group: [numbers] }` or rows + `x`/`value` | quartiles, 1.5×IQR whiskers, outliers |
| `stat` (`kpi`) | `48200`, `{ value, previous, trend: [...] }` | `prefix`, `suffix`, `goodWhen: 'down'` |
| `depth` (`orderbook`) | `{ bids: [[price, size]], asks: [[price, size]] }` | `range` (± % around mid). Feed it by calling `update(book)` |
| `bubble` | scatter rows | `size: 'key'` |
| `combo` | bar rows | `line: 'key'` draws that series as a line |

Bars and areas also take `stacked: 'percent'`.

## Options

Every chart: `title`, `description`, `height`, `width` (omit it to fill the container and
redraw on resize), `colors`, `table` (false hides the data table), `legend`.

Cartesian charts take these too:

- `x`, `y` (a key or an array of keys) and `labels` (`{ key: 'Display name' }`)
- `format` and `xFormat`: a d3-format string like `'$,.0f'` or `'.1%'`, or a function
- `stacked`, `smooth`, `curve` (`linear`, `smooth` or `step`), `points`, `zero`, `min`, `max`

Pie and donut take `max` (the slice count before the rest becomes "Other", default 8),
`innerRadius` and `centerLabel`.

Every chart has `chart.update(data, options?)`, `chart.set(options)` and `chart.destroy()`.

## Candlestick

Options:

- `title`, `symbol`, `height`
- `indicators`: a list of specs (below)
- `timeframe`: the starting timeframe, e.g. `'15m'`
- `timeframes`: the toolbar buttons. The default is 1m 5m 15m 1h 4h 1D 1W, limited to multiples of the data's interval
- `interval`: the interval of your bars. It is detected when omitted
- `type`: `candles`, `hollow`, `heikin`, `ohlc`, `line` or `area`
- `visible`: candles shown at the default zoom
- `priceFormat`, `utc`, `toolbar`, `maxBars`

```js
chart.push({ price, volume, time });                  // tick
chart.push({ time, open, high, low, close, volume }); // bar: replaces the same time or appends
chart.timeframe('1h');      // resamples; read it back with chart.timeframe()
chart.type('heikin');
chart.addIndicator('vwap'); chart.removeIndicator('rsi'); chart.indicators;
chart.fit();                // back to the latest candle

// Buy / sell markers: green ▲ under the candle, red ▼ over it, read out on keyboard focus.
chart.markers([{ time, side: 'buy', price: 64010, size: 0.5 }, { time, side: 'sell', text: 'TP' }]);
chart.mark({ time: Date.now(), side: 'buy', price: 64100 });   // add one, e.g. on a fill
```

Market depth (the buy/sell "valley"): bids are a green stepped area to the left of mid and
asks a red one to the right. Stream the book with `update`:

```js
const book = $('#depth').chart('depth', { bids, asks }, { title: 'BTC-USD' });
setInterval(async () => book.update(await (await fetch(bookUrl)).json()), 2000);
```

Indicator specs take the form `name:param:param`: `volume`, `sma:20`, `ema:50`, `wma:20`,
`bb:20:2`, `vwap`, `rsi:14`, `macd:12:26:9`, `stoch:14:3`, `atr:14`. You can also use the math
on its own:

```js
import { sma, ema, rsi, macd, bollinger, vwap, atr, stochastic, heikinAshi } from '@profullstack/charts/indicators';
```

Wiring a real feed takes one line per message:

```js
ws.onmessage = (e) => { const t = JSON.parse(e.data); chart.push({ time: Date.parse(t.time), price: +t.price }); };
```

## Accessibility

- Every chart gets a description written from its data (range, highs, lows, trend). The candlestick summary updates as data streams in.
- Keyboard: focus a chart and use the arrows; each value is announced in a live region. On the candlestick, Shift+arrows pans, `+`/`-` zooms, and Home/End jump.
- A "Data table" disclosure under each basic chart.
- A color-blind-safe palette (Okabe-Ito). Lines also differ by dash pattern, scatter series by shape, and `hollow` candles show direction without color.
- Legends are real toggle buttons (`aria-pressed`) that filter series.
- Light and dark follow `prefers-color-scheme` (or set `data-theme="dark"`). Supports forced colors and reduced motion.

## Theming

The stylesheet is injected once (set `$.injectCss = false` and import
`@profullstack/charts/charts.css` to manage it yourself). Everything is low specificity
(`:where()`), and colors are custom properties:

```css
.pfc { --pfc-c0: #0072B2; --pfc-up: #089981; --pfc-down: #F23645; --pfc-grid: #eee; --pfc-text: #222; --pfc-bg: #fff; }
```

### With @profullstack/css

On a page that uses [@profullstack/css](https://profullstack.com/css/), charts pick up its
tokens on their own: ink, muted ink, surface, border, focus, success/danger (candle up/down),
radius and the sans font. Light, dark and `data-theme="light|dark"` on `<html>` all follow the
page, and the canvas trading chart repaints when the theme flips. No glue CSS needed. Any
`--pfc-*` you set still wins. Example: https://profullstack.com/css/examples/charts.html

## Your own chart types

```js
$.register('gauge', (el, data, opts) => { /* draw */ return { el, update() {}, set() {}, destroy() {} }; });
$('#g').chart('gauge', 72);
```

## Develop

```sh
pnpm install && pnpm test && pnpm build   # docs/index.html is the demo page
```
