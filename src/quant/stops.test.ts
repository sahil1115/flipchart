import { describe, expect, it } from 'vitest';
import type { Candle, TradingDate } from '../data/types';
import {
  StopError,
  driftedHitRate,
  fairHitRate,
  minimumTrades,
  stopTest,
  tradeFrom,
} from './stops';

const date = (index: number) => {
  const day = new Date(Date.UTC(2024, 0, 1 + index));
  return day.toISOString().slice(0, 10) as TradingDate;
};
const bar = (
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
  incomplete = false,
): Candle => ({
  time: date(index),
  open,
  high,
  low,
  close,
  volume: 1000,
  ...(incomplete ? { incomplete } : {}),
});
const flat = (index: number, price = 100) =>
  bar(index, price, price, price, price);
const rule = { target: 10, stop: 5, limit: null };

/** Direct gambler's ruin with drift, without the overflow guards. */
function direct(target: number, stop: number, drift: number, variance: number) {
  const a = Math.log(1 + target / 100);
  const b = -Math.log(1 - stop / 100);
  const k = (2 * drift) / variance;
  return (100 * (1 - Math.exp(k * b))) / (Math.exp(-k * a) - Math.exp(k * b));
}

/** Seeded uniform numbers, so the simulated history is the same every run. */
function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('gambler’s ruin', () => {
  it('gives the fair-game odds B / (A + B)', () => {
    expect(fairHitRate(10, 5)).toBeCloseTo(100 / 3, 12);
    expect(fairHitRate(5, 5)).toBe(50);
    expect(fairHitRate(20, 5)).toBe(20);
  });

  it('reduces to b / (a + b) on the log scale without drift', () => {
    const a = Math.log(1.1);
    const b = -Math.log(0.95);
    expect(driftedHitRate(10, 5, 0, 0.0004)).toBeCloseTo(
      (100 * b) / (a + b),
      12,
    );
  });

  it('gives B / (A + B) exactly when the price itself is a fair game', () => {
    // A log drift of −σ²/2 is a price with no drift (Itô).
    for (const variance of [0.0001, 0.0004, 0.002])
      for (const [target, stop] of [
        [10, 5],
        [3, 3],
        [25, 10],
      ] as const)
        expect(
          driftedHitRate(target, stop, -variance / 2, variance),
        ).toBeCloseTo(fairHitRate(target, stop), 9);
  });

  it('matches the direct formula for drift either way', () => {
    for (const drift of [0.0005, 0.002, -0.0008, -0.003])
      expect(driftedHitRate(10, 5, drift, 0.0003)).toBeCloseTo(
        direct(10, 5, drift, 0.0003),
        9,
      );
    // A rising drift favours the target.
    expect(driftedHitRate(10, 5, 0.001, 0.0003)).toBeGreaterThan(
      fairHitRate(10, 5),
    );
  });

  it('stays a probability where the direct formula overflows', () => {
    expect(driftedHitRate(10, 5, 0.05, 1e-6)).toBeCloseTo(100, 9);
    expect(driftedHitRate(10, 5, -0.05, 1e-6)).toBeCloseTo(0, 9);
    expect(Number.isNaN(direct(10, 5, 0.05, 1e-6))).toBe(true);
  });
});

describe('one trade', () => {
  it('exits at the target when a high reaches it', () => {
    const days = [
      flat(0),
      bar(1, 100, 105, 98, 104),
      bar(2, 104, 111, 103, 110),
    ];
    expect(tradeFrom(days, 0, rule)).toEqual({
      start: 0,
      entry: date(0),
      price: 100,
      end: 2,
      exit: date(2),
      sessions: 2,
      outcome: 'target',
      result: expect.closeTo(10, 9) as number,
      gap: false,
    });
  });

  it('exits at the open when the session gaps past a level', () => {
    const down = tradeFrom([flat(0), bar(1, 90, 92, 88, 91)], 0, rule)!;
    expect([down.outcome, down.gap]).toEqual(['stop', true]);
    expect(down.result).toBeCloseTo(-10, 9);
    const up = tradeFrom([flat(0), bar(1, 112, 113, 111, 112)], 0, rule)!;
    expect([up.outcome, up.gap]).toEqual(['target', true]);
    expect(up.result).toBeCloseTo(12, 9);
  });

  it('takes the stop when one session reaches both levels', () => {
    const trade = tradeFrom([flat(0), bar(1, 100, 111, 94, 100)], 0, rule)!;
    expect(trade.outcome).toBe('both');
    expect(trade.result).toBeCloseTo(-5, 9);
  });

  it('exits at the close at the holding limit', () => {
    const days = [flat(0), flat(1, 102), flat(2, 103), flat(3, 200)];
    const trade = tradeFrom(days, 0, { ...rule, limit: 2 })!;
    expect([trade.outcome, trade.sessions, trade.exit]).toEqual([
      'timeout',
      2,
      date(2),
    ]);
    expect(trade.result).toBeCloseTo(3, 9);
    // Without a limit it waits for the target.
    expect(tradeFrom(days, 0, rule)!.outcome).toBe('target');
  });

  it('stays open when the history ends first', () => {
    expect(tradeFrom([flat(0), flat(1, 101), flat(2, 99)], 0, rule)).toBeNull();
    expect(
      tradeFrom([flat(0), flat(1, 101)], 0, { ...rule, limit: 5 }),
    ).toBeNull();
  });

  it('falls back to the open and close around a missing high or low', () => {
    const trade = tradeFrom(
      [flat(0), bar(1, 100, Number.NaN, Number.NaN, 94)],
      0,
      rule,
    )!;
    expect(trade.outcome).toBe('stop');
    // A high below the close is widened to the close.
    expect(
      tradeFrom([flat(0), bar(1, 100, 100, 99, 111)], 0, rule)!.outcome,
    ).toBe('target');
  });
});

describe('stop and target test', () => {
  /** Every session reaches 10% above the previous close and never 5% below. */
  const rising = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      index ? bar(index, 100, 111, 99, 100) : flat(index),
    );

  it('counts every finished entry and leaves the last one open', () => {
    const test = stopTest(rising(30), rule, date(40));
    expect(test.trades).toHaveLength(29);
    expect(test.open).toBe(1);
    expect(test.counts).toEqual({ target: 29, stop: 0, both: 0, timeout: 0 });
    expect(test.hitRate).toBe(100);
    expect(test.average).toBeCloseTo(10, 9);
    expect(test.averageSessions).toBe(1);
    expect(test.fair).toBeCloseTo(100 / 3, 12);
    // The close never moves, so there is no drift and no volatility.
    expect(test.dailyDrift).toBe(0);
    expect(test.driftAlone).toBe(0);
    expect(test.drifted).toBeNull();
    // In turn, each trade buys at the close the last one exited on.
    expect(test.inTurn.trades).toBe(29);
    expect(test.inTurn.targets).toBe(29);
    expect(test.inTurn.growth).toBeCloseTo(100 * (1.1 ** 29 - 1), 6);
  });

  it('leaves out provisional sessions and the session dated today', () => {
    const candles = rising(30);
    // Both would stop out the last entry if they were used.
    candles.push(bar(30, 100, 100, 50, 60, true));
    const withToday = [...candles, bar(31, 100, 100, 50, 60)];
    const test = stopTest(withToday, rule, date(31));
    expect(test.sessions).toHaveLength(30);
    expect(test.open).toBe(1);
    expect(test.counts.stop).toBe(0);
  });

  it('counts stops, both-level sessions, gaps and the extremes', () => {
    // Pattern of four sessions after the start: a target, a gap down, a
    // session that reaches both, then a quiet one.
    const candles: Candle[] = [flat(0)];
    for (let index = 1; index <= 60; index++) {
      const kind = index % 4;
      candles.push(
        kind === 1
          ? bar(index, 100, 111, 99, 100)
          : kind === 2
            ? bar(index, 90, 101, 89, 100)
            : kind === 3
              ? bar(index, 100, 111, 94, 100)
              : flat(index),
      );
    }
    const test = stopTest(candles, rule, date(99));
    const { counts } = test;
    expect(counts.target).toBeGreaterThan(0);
    expect(counts.stop).toBeGreaterThan(0);
    expect(counts.both).toBeGreaterThan(0);
    expect(counts.timeout).toBe(0);
    expect(counts.target + counts.stop + counts.both).toBe(test.trades.length);
    expect(test.hitRate).toBeCloseTo(
      (100 * counts.target) / test.trades.length,
      9,
    );
    expect(test.stopGaps).toBe(
      test.trades.filter((trade) => trade.gap && trade.outcome === 'stop')
        .length,
    );
    expect(test.worst.result).toBeCloseTo(-10, 9);
    expect(test.best.result).toBeCloseTo(10, 9);
    expect(test.average).toBeCloseTo(
      test.trades.reduce((sum, trade) => sum + trade.result, 0) /
        test.trades.length,
      9,
    );
  });

  it('times trades out at the holding limit', () => {
    const candles = Array.from({ length: 40 }, (_, index) =>
      flat(index, 100 + index * 0.1),
    );
    const test = stopTest(candles, { ...rule, limit: 5 }, date(99));
    expect(test.counts.timeout).toBe(35);
    expect(test.open).toBe(5);
    expect(test.hitRate).toBeNull();
    expect(test.averageSessions).toBe(5);
  });

  it('averages about zero on a fair game, as optional stopping says', () => {
    // A price with no drift: each session moves ±1% with even odds, and the
    // session's high and low are its open and close.
    const random = mulberry32(7);
    const candles: Candle[] = [flat(0)];
    for (let index = 1; index < 6000; index++) {
      const before = candles.at(-1)!.close;
      const after = before * (random() < 0.5 ? 1.01 : 0.99);
      candles.push(
        bar(
          index,
          before,
          Math.max(before, after),
          Math.min(before, after),
          after,
        ),
      );
    }
    const test = stopTest(candles, rule, date(99999));
    expect(Math.abs(test.dailyDrift)).toBeLessThan(0.05);
    // The hit rate sits near B / (A + B) and the average near zero.
    expect(Math.abs(test.hitRate! - test.fair)).toBeLessThan(5);
    expect(Math.abs(test.average - test.driftAlone)).toBeLessThan(1);
  });

  it('refuses levels out of range and histories that are too short', () => {
    const candles = rising(30);
    expect(() => stopTest(candles, { ...rule, target: 0 }, date(99))).toThrow(
      StopError,
    );
    expect(() => stopTest(candles, { ...rule, stop: 100 }, date(99))).toThrow(
      StopError,
    );
    expect(() =>
      stopTest(candles, { ...rule, stop: Number.NaN }, date(99)),
    ).toThrow(StopError);
    expect(() => stopTest(candles, { ...rule, limit: 0 }, date(99))).toThrow(
      StopError,
    );
    expect(() => stopTest(rising(minimumTrades), rule, date(99))).toThrow(
      `at least ${minimumTrades} finished trades; this history gives ${minimumTrades - 1}`,
    );
  });
});
