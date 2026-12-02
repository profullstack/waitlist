export type ChartType =
  | 'line' | 'area' | 'bar' | 'column' | 'scatter'
  | 'pie' | 'donut' | 'doughnut' | 'sparkline'
  | 'candlestick' | 'candles' | 'ohlc' | 'trading'
  | 'histogram' | 'heatmap' | 'calendar' | 'gauge' | 'meter' | 'radar' | 'treemap'
  | 'funnel' | 'waterfall' | 'barh' | 'hbar' | 'ranking' | 'boxplot' | 'box'
  | 'stat' | 'kpi' | 'depth' | 'orderbook' | 'bubble' | 'combo'
  | (string & {});

/** depth: price levels as [price, size] or { price, size }. */
export interface OrderBook {
  bids: Array<[number | string, number | string, ...unknown[]] | { price: number; size: number }>;
  asks: Array<[number | string, number | string, ...unknown[]] | { price: number; size: number }>;
}

export interface Marker {
  time: number | string | Date;
  side: 'buy' | 'sell';
  price?: number;
  size?: number;
  /** Label under/over the triangle. Default B or S. */
  text?: string;
  color?: string;
}

/** [3, 1, 4] | { a: 1, b: 2 } | [{ x: ..., y1: ..., y2: ... }] */
export type ChartData = number[] | Record<string, number> | Array<Record<string, unknown>>;

export type Formatter = string | ((value: any) => string);

export interface ChartOptions {
  title?: string;
  /** Overrides the description generated from the data. */
  description?: string;
  height?: number;
  /** Fixed width; omitted, the chart fills its container and redraws on resize. */
  width?: number;
  /** Key for the x axis. Default: the first key of the first row. */
  x?: string;
  /** Key(s) to plot. Default: every other numeric key. */
  y?: string | string[];
  /** Display names per key. */
  labels?: Record<string, string>;
  colors?: string[];
  /** d3-format specifier ('$,.0f', '.1%') or a function. */
  format?: Formatter;
  /** d3-format / d3-time-format specifier or a function, for x values. */
  xFormat?: Formatter;
  smooth?: boolean;
  curve?: 'linear' | 'smooth' | 'step';
  points?: boolean;
  zero?: boolean;
  min?: number;
  /** y-axis maximum; on pie / donut, the slice count before the rest is grouped into "Other" (default 8). */
  max?: number;
  legend?: boolean;
  /** Show the "Data table" disclosure under the chart. Default true. */
  table?: boolean;
  innerRadius?: number;
  centerLabel?: string;
  /** bar / area: true, or 'percent' for 100% stacking. */
  stacked?: boolean | 'percent';
  /** combo: series keys drawn as lines over the bars. */
  line?: string | string[];
  /** bubble: key that sizes each point. */
  size?: string;
  maxRadius?: number;
  /** histogram bin count; heatmap/boxplot/treemap value key; treemap group key. */
  bins?: number;
  value?: string;
  group?: string;
  /** ranking / barh */
  sort?: boolean;
  limit?: number;
  /** gauge: colored bands, e.g. [{ to: 60, color: 'green' }, { to: 100, color: 'red' }] */
  bands?: Array<{ to: number; color: string }>;
  label?: string;
  /** waterfall */
  total?: boolean;
  totalLabel?: string;
  start?: number;
  /** calendar */
  unit?: string;
  from?: string | Date;
  to?: string | Date;
  /** stat */
  prefix?: string;
  suffix?: string;
  goodWhen?: 'up' | 'down';
  compareLabel?: string;
  /** depth: window around mid in percent */
  range?: number;
  priceFormat?: (v: number) => string;
  sizeFormat?: Formatter;
  /** sparkline */
  color?: string;
  trend?: boolean;
  area?: boolean;
  [key: string]: unknown;
}

export interface Bar {
  time: number | string | Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Tick {
  price: number;
  volume?: number;
  time?: number | string | Date;
}

export type CandleType = 'candles' | 'hollow' | 'heikin' | 'ohlc' | 'line' | 'area';

export interface CandlestickOptions {
  title?: string;
  symbol?: string;
  height?: number;
  width?: number;
  /** 'volume', 'sma:20', 'ema:50', 'wma:20', 'bb:20:2', 'vwap', 'rsi:14', 'macd:12:26:9', 'stoch:14:3', 'atr:14' */
  indicators?: string[];
  timeframe?: string;
  timeframes?: string[];
  /** Interval of the input bars. Detected when omitted. */
  interval?: string;
  type?: CandleType;
  /** Candles visible at the default zoom. Default 120. */
  visible?: number;
  priceFormat?: (price: number) => string;
  utc?: boolean;
  toolbar?: boolean;
  maxBars?: number;
  /** Buy / sell triangles on candles. */
  markers?: Marker[];
}

export interface Chart {
  el: HTMLElement;
  kind: string;
  readonly data: unknown;
  update(data?: unknown, options?: Record<string, unknown>): this;
  set(options: Record<string, unknown>): this;
  destroy(): void;
}

export interface CandlestickChart extends Chart {
  readonly data: Bar[];
  push(item: Tick | Bar | Bar[] | [number, number, number, number, number, number?]): this;
  timeframe(): string;
  timeframe(tf: string | number): this;
  type(): CandleType;
  type(t: CandleType): this;
  addIndicator(spec: string): this;
  removeIndicator(specOrName: string): this;
  readonly indicators: string[];
  markers(): Marker[];
  markers(list: Marker[]): this;
  mark(marker: Marker): this;
  fit(): this;
}

export interface Wrapped {
  el: HTMLElement;
  chart(type: 'candlestick' | 'candles' | 'ohlc' | 'trading', data: Array<Bar | number[]>, options?: CandlestickOptions): CandlestickChart;
  chart(type: 'depth' | 'orderbook', data: OrderBook, options?: ChartOptions): Chart;
  chart(type: ChartType, data: ChartData, options?: ChartOptions): Chart;
  chart(config: { type: ChartType; data: unknown } & Record<string, unknown>): Chart;
  readonly current: Chart | null;
}

export interface Dollar {
  (target: string | HTMLElement): Wrapped;
  chart(type: 'candlestick' | 'candles' | 'ohlc' | 'trading', data: Array<Bar | number[]>, options?: CandlestickOptions & { el?: string | HTMLElement }): CandlestickChart;
  chart(type: ChartType, data: ChartData, options?: ChartOptions & { el?: string | HTMLElement }): Chart;
  chart(config: { type: ChartType; data: unknown } & Record<string, unknown>): Chart;
  register(name: string, factory: (el: HTMLElement, data: unknown, options: Record<string, unknown>) => Chart): Dollar;
  types(): string[];
  indicators: typeof import('./indicators.js');
  css: string;
  injectCss: boolean;
  version: string;
}

declare const $: Dollar;
export default $;
export { $ };
export declare const css: string;
export * as indicators from './indicators.js';
export declare function parseTf(tf: string | number): number;
export declare function resample(bars: Bar[], ms: number): Bar[];
export declare function toBar(b: unknown): Bar & { time: number; volume: number };
