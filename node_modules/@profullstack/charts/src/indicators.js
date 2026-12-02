// Technical indicators. Pure functions: every output array is aligned with its input
// and holds null until the indicator has enough data (the "warm-up").

/** Simple moving average. Skips leading nulls. */
export function sma(values, n = 20) {
  const out = new Array(values.length).fill(null);
  const win = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    win.push(v);
    sum += v;
    if (win.length > n) sum -= win.shift();
    if (win.length === n) out[i] = sum / n;
  }
  return out;
}

/** Exponential moving average, seeded with the SMA of the first n values. Skips leading nulls. */
export function ema(values, n = 20) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let seed = 0;
  let seen = 0;
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    if (prev == null) {
      seed += v;
      seen++;
      if (seen === n) out[i] = prev = seed / n;
    } else {
      out[i] = prev = v * k + prev * (1 - k);
    }
  }
  return out;
}

/** Weighted moving average (linear weights). */
export function wma(values, n = 20) {
  const out = new Array(values.length).fill(null);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < values.length; i++) {
    let s = 0;
    let ok = true;
    for (let j = 0; j < n; j++) {
      const v = values[i - j];
      if (v == null) { ok = false; break; }
      s += v * (n - j);
    }
    if (ok) out[i] = s / denom;
  }
  return out;
}

/** Bollinger Bands: middle SMA ± k population standard deviations. */
export function bollinger(values, n = 20, k = 2) {
  const mid = sma(values, n);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    if (mid[i] == null) continue;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (values[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / n);
    upper[i] = mid[i] + k * sd;
    lower[i] = mid[i] - k * sd;
  }
  return { mid, upper, lower };
}

/** Relative Strength Index with Wilder smoothing (0-100). */
export function rsi(values, n = 14) {
  const out = new Array(values.length).fill(null);
  let gain = 0;
  let loss = 0;
  const score = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    if (i <= n) {
      gain += g;
      loss += l;
      if (i === n) {
        gain /= n;
        loss /= n;
        out[i] = score();
      }
    } else {
      gain = (gain * (n - 1) + g) / n;
      loss = (loss * (n - 1) + l) / n;
      out[i] = score();
    }
  }
  return out;
}

/** MACD: fast EMA - slow EMA, a signal EMA of that, and the histogram between them. */
export function macd(values, fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast);
  const s = ema(values, slow);
  const line = values.map((_, i) => (f[i] == null || s[i] == null ? null : f[i] - s[i]));
  const sig = ema(line, signal);
  const hist = line.map((v, i) => (v == null || sig[i] == null ? null : v - sig[i]));
  return { macd: line, signal: sig, hist };
}

/** Volume-weighted average price, reset at each UTC day. Needs {time, high, low, close, volume}. */
export function vwap(bars) {
  const out = new Array(bars.length).fill(null);
  let pv = 0;
  let vol = 0;
  let day = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const d = Math.floor(b.time / 86400000);
    if (d !== day) { day = d; pv = 0; vol = 0; }
    const typical = (b.high + b.low + b.close) / 3;
    pv += typical * (b.volume || 0);
    vol += b.volume || 0;
    out[i] = vol ? pv / vol : typical;
  }
  return out;
}

/** Average True Range with Wilder smoothing. */
export function atr(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  let prev = null;
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const tr = i === 0
      ? b.high - b.low
      : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close));
    if (i < n) {
      sum += tr;
      if (i === n - 1) out[i] = prev = sum / n;
    } else {
      out[i] = prev = (prev * (n - 1) + tr) / n;
    }
  }
  return out;
}

/** Stochastic oscillator: %K over n bars, %D = SMA(d) of %K. */
export function stochastic(bars, n = 14, d = 3) {
  const k = new Array(bars.length).fill(null);
  for (let i = n - 1; i < bars.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    k[i] = hi === lo ? 50 : ((bars[i].close - lo) / (hi - lo)) * 100;
  }
  return { k, d: sma(k, d) };
}

/** Heikin-Ashi transform of OHLC bars. */
export function heikinAshi(bars) {
  const out = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    out.push({ ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) });
  }
  return out;
}

const closes = (bars) => bars.map((b) => b.close);

/**
 * Indicator registry used by the candlestick chart. `pane: 'main'` draws over price,
 * anything else gets its own pane below. Specs are strings like "sma:50" or "bb:20:2".
 */
export const INDICATORS = {
  sma: { label: 'SMA', pane: 'main', params: [20], calc: (b, [n]) => ({ [`SMA ${n}`]: sma(closes(b), n) }) },
  ema: { label: 'EMA', pane: 'main', params: [50], calc: (b, [n]) => ({ [`EMA ${n}`]: ema(closes(b), n) }) },
  wma: { label: 'WMA', pane: 'main', params: [20], calc: (b, [n]) => ({ [`WMA ${n}`]: wma(closes(b), n) }) },
  bb: {
    label: 'Bollinger', pane: 'main', params: [20, 2],
    calc: (b, [n, k]) => {
      const r = bollinger(closes(b), n, k);
      return { 'BB upper': r.upper, 'BB mid': r.mid, 'BB lower': r.lower };
    },
  },
  vwap: { label: 'VWAP', pane: 'main', params: [], calc: (b) => ({ VWAP: vwap(b) }) },
  volume: { label: 'Volume', pane: 'volume', params: [], calc: () => ({}) },
  rsi: {
    label: 'RSI', pane: 'sub', params: [14], range: [0, 100], levels: [30, 70],
    calc: (b, [n]) => ({ [`RSI ${n}`]: rsi(closes(b), n) }),
  },
  macd: {
    label: 'MACD', pane: 'sub', params: [12, 26, 9], hist: 'Hist',
    calc: (b, [f, s, g]) => {
      const r = macd(closes(b), f, s, g);
      return { MACD: r.macd, Signal: r.signal, Hist: r.hist };
    },
  },
  stoch: {
    label: 'Stochastic', pane: 'sub', params: [14, 3], range: [0, 100], levels: [20, 80],
    calc: (b, [n, d]) => {
      const r = stochastic(b, n, d);
      return { '%K': r.k, '%D': r.d };
    },
  },
  atr: { label: 'ATR', pane: 'sub', params: [14], calc: (b, [n]) => ({ [`ATR ${n}`]: atr(b, n) }) },
};

/** "bb:20:2" -> { name: 'bb', params: [20, 2], id: 'bb:20:2' } */
export function parseIndicator(spec) {
  const [name, ...rest] = String(spec).toLowerCase().trim().split(':');
  const def = INDICATORS[name];
  if (!def) throw new Error(`Unknown indicator "${name}". Known: ${Object.keys(INDICATORS).join(', ')}`);
  const params = def.params.map((p, i) => (rest[i] != null && rest[i] !== '' ? Number(rest[i]) : p));
  return { name, params, id: [name, ...params].join(':'), def };
}
