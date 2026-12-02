type Series = Array<number | null>;
interface OHLCV { time: number; open: number; high: number; low: number; close: number; volume?: number }

export function sma(values: Series, n?: number): Series;
export function ema(values: Series, n?: number): Series;
export function wma(values: Series, n?: number): Series;
export function bollinger(values: number[], n?: number, k?: number): { mid: Series; upper: Series; lower: Series };
export function rsi(values: number[], n?: number): Series;
export function macd(values: number[], fast?: number, slow?: number, signal?: number): { macd: Series; signal: Series; hist: Series };
export function vwap(bars: OHLCV[]): Series;
export function atr(bars: OHLCV[], n?: number): Series;
export function stochastic(bars: OHLCV[], n?: number, d?: number): { k: Series; d: Series };
export function heikinAshi<T extends OHLCV>(bars: T[]): T[];
export const INDICATORS: Record<string, { label: string; pane: 'main' | 'volume' | 'sub'; params: number[]; range?: [number, number]; levels?: number[] }>;
export function parseIndicator(spec: string): { name: string; params: number[]; id: string };
