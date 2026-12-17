import type { BaseDef, SignalValue } from './types';

let counter = 0;

export function uid(prefix: string): string {
  counter += 1;
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${random}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function now(): number {
  return Date.now();
}

export function formatSI(value: number, unit: string, digits = 3): string {
  if (!Number.isFinite(value)) return `— ${unit}`;
  const abs = Math.abs(value);
  if (abs === 0) return `0 ${unit}`;
  const prefixes: Array<{ exponent: number; symbol: string }> = [
    { exponent: 12, symbol: 'T' },
    { exponent: 9, symbol: 'G' },
    { exponent: 6, symbol: 'M' },
    { exponent: 3, symbol: 'k' },
    { exponent: 0, symbol: '' },
    { exponent: -3, symbol: 'm' },
    { exponent: -6, symbol: 'µ' },
    { exponent: -9, symbol: 'n' },
    { exponent: -12, symbol: 'p' },
    { exponent: -15, symbol: 'f' },
    { exponent: -18, symbol: 'a' }
  ];
  let chosen = prefixes[prefixes.length - 1];
  for (const prefix of prefixes) {
    if (abs >= 10 ** prefix.exponent) {
      chosen = prefix;
      break;
    }
  }
  if (!chosen) chosen = { exponent: 0, symbol: '' };
  const scaled = value / 10 ** chosen.exponent;
  const text = Math.abs(scaled) >= 1000 ? scaled.toFixed(0) : scaled.toPrecision(digits);
  return `${trimNumber(text)} ${chosen.symbol}${unit}`;
}

export function trimNumber(value: string): string {
  if (!value.includes('.')) return value;
  return value.replace(/\.?0+$/, '');
}

export function hex(value: number, width = 2): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(width, '0')}`;
}

export function binary(value: number, width = 8): string {
  return (value >>> 0).toString(2).padStart(width, '0').slice(-width);
}

export function popcount(value: number): number {
  let n = value >>> 0;
  let count = 0;
  while (n > 0) {
    count += n & 1;
    n >>>= 1;
  }
  return count;
}

/** Number of nets that changed from 0 to 1 between two words. */
export function risingTransitions(previous: number, next: number, width = 8): number {
  const mask = width >= 32 ? 0xffffffff : (1 << width) - 1;
  return popcount((~previous & next) & mask);
}

export function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function signalBool(value: SignalValue): boolean | undefined {
  if (value === '1') return true;
  if (value === '0') return false;
  return undefined;
}

export function boolSignal(value: boolean | undefined): SignalValue {
  if (value === true) return '1';
  if (value === false) return '0';
  return 'X';
}

export function signalName(value: SignalValue): string {
  switch (value) {
    case '1':
      return 'HIGH';
    case '0':
      return 'LOW';
    case 'X':
      return 'unknown';
    case 'Z':
      return 'high impedance';
  }
}

export function baseSnapshot(def: BaseDef): Record<string, unknown> {
  const { history: _history, ...rest } = def;
  return rest;
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function normalizeDegrees(angle: number): number {
  const twoPi = Math.PI * 2;
  let a = angle % twoPi;
  if (a < 0) a += twoPi;
  return a;
}

export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
