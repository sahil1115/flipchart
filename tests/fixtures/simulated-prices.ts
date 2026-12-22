import type { Candle, TradingDate } from '../../src/data/types';

/** The weekday `index` sessions after Monday 3 January 2005. */
export const simulatedDate = (index: number) =>
  new Date(Date.UTC(2005, 0, 3 + index + 2 * Math.floor(index / 5)))
    .toISOString()
    .slice(0, 10) as TradingDate;

/** Seeded normal numbers, so the simulated history is the same every run. */
function normals(seed: number) {
  let state = seed;
  const uniform = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}
/**
 * Daily prices with volatility that comes in spells and rises after falls.
 * Nothing predicts them, unless `lift` adds that many percent to each of the
 * ten sessions after a close below the lower Bollinger Band.
 */
export function simulated(seed: number, count: number, lift = 0): Candle[] {
  const normal = normals(seed);
  const closes: number[] = [];
  let variance = 2;
  let price = 100;
  let lifted = 0;
  return Array.from({ length: count }, (_, index) => {
    const shock = Math.sqrt(variance) * normal();
    variance = 0.06 + (shock < 0 ? 0.12 : 0.03) * shock ** 2 + 0.9 * variance;
    const before = price;
    price *= 1 + (0.03 + shock + (lifted-- > 0 ? lift : 0)) / 100;
    const open = before + 0.3 * (price - before);
    const reach = 0.004 * before * Math.abs(normal());
    closes.push(price);
    const last = closes.slice(-20);
    const mean = last.reduce((sum, value) => sum + value, 0) / 20;
    const sd = Math.sqrt(
      last.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 20,
    );
    if (index > 20 && price < mean - 2 * sd && lifted <= 0) lifted = 10;
    return {
      time: simulatedDate(index),
      open,
      high: Math.max(open, price) + reach,
      low: Math.min(open, price) - reach,
      close: price,
      volume: 1000,
    };
  });
}
