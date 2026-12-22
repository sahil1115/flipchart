import { describe, expect, it } from 'vitest';
import type { Candle } from '../data/types';
import { calculate, defaults } from '../indicators/core';
import {
  SignalError,
  holdingSessions,
  latestSignals,
  minimumEntries,
  signalEntries,
  signalPath,
  signalTest,
} from './signals';
import {
  simulatedDate as date,
  simulated,
} from '../../tests/fixtures/simulated-prices';

const never = '2100-01-01';
const stock = simulated(11, 900);
const find = (test: ReturnType<typeof signalTest>, id: string) =>
  test.signals.find((signal) => signal.id === id)!;
const average = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

describe('signal test', () => {
  const test = signalTest(stock, defaults, never);

  it('covers every indicator with a textbook signal, both ways', () => {
    expect(test.signals).toHaveLength(22);
    expect(new Set(test.signals.map((signal) => signal.id)).size).toBe(22);
    expect(test.signals.filter((signal) => signal.side === 'buy').length).toBe(
      11,
    );
    // SMA 200 first exists at session 199, so a cross can first be seen at
    // 200, and the last 21 sessions have no finished month after them.
    expect([test.start, test.end]).toEqual([200, 900 - 21]);
  });

  it('fires only on the session a condition starts to hold', () => {
    const { rsi, macd } = calculate(stock, defaults);
    const drops: number[] = [];
    const crosses: number[] = [];
    for (let i = test.start; i < test.end; i++) {
      if (rsi[i]! < 30 && rsi[i - 1]! >= 30) drops.push(i);
      if (
        macd.line[i]! > macd.signal[i]! &&
        macd.line[i - 1]! <= macd.signal[i - 1]!
      )
        crosses.push(i);
    }
    expect(drops.length).toBeGreaterThan(2);
    expect(find(test, 'rsi-buy').entries).toEqual(drops);
    expect(find(test, 'macd-buy').entries).toEqual(crosses);
  });

  it('buys at the next open and compares with every day', () => {
    const { entries, results } = find(test, 'macd-buy');
    holdingSessions.forEach((sessions, h) => {
      const trade = (i: number) =>
        100 * (stock[i + sessions]!.close / stock[i + 1]!.open - 1);
      const every = Array.from({ length: test.end - test.start }, (_, i) =>
        trade(test.start + i),
      );
      const result = results[h]!;
      expect(result.after).toBeCloseTo(average(entries.map(trade)), 10);
      expect(result.anyDay).toBeCloseTo(average(every), 10);
      expect(result.edge).toBeCloseTo(result.after - result.anyDay, 10);
      expect(result.up).toBeCloseTo(
        (100 * entries.filter((i) => trade(i) > 0).length) / entries.length,
        10,
      );
    });
  });

  it('counts the shifts that do as well, one signal at a time and in all', () => {
    // The same sums the slow way: every shift of every tested signal.
    const n = test.end - test.start;
    const overall =
      average(
        stock
          .slice(1)
          .map((day, i) => (100 * (day.close / stock[i]!.close - 1)) ** 2),
      ) / 16;
    const known: number[] = [];
    let variance = 0;
    for (let i = 1; i < stock.length; i++) {
      const square = (100 * (stock[i]!.close / stock[i - 1]!.close - 1)) ** 2;
      variance =
        i <= 20 ? variance + square / 20 : 0.94 * variance + 0.06 * square;
      if (i >= 20) known[i] = Math.sqrt(Math.max(variance, overall));
    }
    const best = Array<number>(n).fill(0);
    const scores = new Map<string, number[]>();
    for (const signal of test.signals) {
      if (signal.status !== 'tested') continue;
      for (const sessions of holdingSessions) {
        const units = Array.from({ length: n }, (_, k) => {
          const i = test.start + k;
          return (
            (100 * (stock[i + sessions]!.close / stock[i + 1]!.open - 1)) /
            (known[i]! * Math.sqrt(sessions))
          );
        });
        const usual = average(units);
        const sums = Array.from({ length: n }, (_, s) =>
          average(
            signal.entries.map((i) => units[(i - test.start + s) % n]! - usual),
          ),
        );
        const spread = Math.sqrt(average(sums.map((value) => value ** 2)));
        const score = sums.map((value) => Math.abs(value) / spread);
        scores.set(`${signal.id} ${sessions}`, score);
        score.forEach((value, s) => (best[s] = Math.max(best[s]!, value)));
      }
    }
    const share = (values: number[], level: number) =>
      (100 * values.filter((value) => value >= level - 1e-9).length) / n;
    expect(scores.size).toBe(3 * test.tested);
    for (const signal of test.signals)
      for (const result of signal.results) {
        const score = scores.get(`${signal.id} ${result.sessions}`)!;
        expect(result.luckAlone).toBeCloseTo(share(score, score[0]!), 8);
        expect(result.luck).toBeCloseTo(share(best, score[0]!), 8);
        expect(result.luck).toBeGreaterThanOrEqual(result.luckAlone);
      }
  });

  it('splits the edge into an earlier and a later half', () => {
    const { entries, results } = find(test, 'stochastic-sell');
    const [early, late] = results[0]!.halves;
    expect(early.entries + late.entries).toBe(entries.length);
    const middle = (test.start + test.end) / 2;
    expect(early.entries).toBe(entries.filter((i) => i < middle).length);
  });

  it('draws the path the results are read from', () => {
    const signal = find(test, 'macd-buy');
    const path = signalPath(test, signal);
    expect(path).toHaveLength(22);
    for (const result of signal.results) {
      const point = path[result.sessions]!;
      expect(point.after).toBeCloseTo(result.after, 10);
      expect(point.anyDay).toBeCloseTo(result.anyDay, 10);
      expect(point.low).toBeLessThan(point.anyDay);
      expect(point.high).toBeGreaterThan(point.anyDay);
    }
  });

  it('never uses a price before it was known', () => {
    // Later prices change what followed the last entries, not the entries.
    const cut = 700;
    const shorter = signalTest(stock.slice(0, cut), defaults, never);
    for (const signal of test.signals)
      expect(find(shorter, signal.id).entries).toEqual(
        signal.entries.filter((index) => index < cut - 21),
      );
  });

  it('leaves out today and provisional candles', () => {
    const more: Candle[] = [
      ...stock,
      { ...stock.at(-1)!, time: date(900), close: 1, low: 1, incomplete: true },
      { ...stock.at(-1)!, time: date(901), close: 500, high: 500 },
    ];
    expect(signalTest(more, defaults, date(901))).toEqual(test);
  });

  it('lists what fired lately, newest first, even when it is too new to test', () => {
    const recent = latestSignals(test, 60);
    expect(recent.length).toBeGreaterThan(3);
    recent.forEach(({ signal, date: fired, ago }, index) => {
      expect(signal.last).toBe(899 - ago);
      expect(fired).toBe(date(signal.last!));
      if (index) expect(ago).toBeGreaterThanOrEqual(recent[index - 1]!.ago);
    });
    expect(
      recent.some(({ signal }) => !signal.entries.includes(signal.last!)),
    ).toBe(true);
    expect(latestSignals(test, 0)).toEqual([]);
  });

  it('lists each entry with its trade', () => {
    const signal = find(test, 'rsi-buy');
    const rows = signalEntries(test, signal);
    expect(rows).toHaveLength(signal.entries.length);
    const first = signal.entries[0]!;
    expect(rows[0]).toMatchObject({
      date: date(first),
      entry: date(first + 1),
      open: stock[first + 1]!.open,
    });
    expect(rows[0]!.returns[1]).toBeCloseTo(
      100 * (stock[first + 10]!.close / stock[first + 1]!.open - 1),
      10,
    );
  });

  it('follows the chart’s own periods', () => {
    const own = signalTest(stock, { ...defaults, rsiPeriod: 5 }, never);
    expect(find(own, 'rsi-buy').name).toBe('RSI 5 drops below 30');
    expect(find(own, 'rsi-buy').entries.length).toBeGreaterThan(
      find(test, 'rsi-buy').entries.length,
    );
    expect(find(own, 'macd-buy').entries).toEqual(
      find(test, 'macd-buy').entries,
    );
  });

  it('does not judge a signal that is rare or needs a longer history', () => {
    const golden = find(test, 'golden-buy');
    expect(golden.entries.length).toBeLessThan(minimumEntries);
    expect(golden).toMatchObject({ status: 'few', results: [] });
    // 400 sessions cannot hold SMA 200 and a year of testing after it, so
    // those signals step aside and the rest keep the longer window.
    const short = signalTest(stock.slice(0, 400), defaults, never);
    expect(find(short, 'trend-buy')).toMatchObject({
      status: 'history',
      results: [],
    });
    expect(short.start).toBeLessThan(60);
    expect(short.tested).toBeGreaterThan(5);
  });

  it('says so when there is nothing to test', () => {
    expect(() => signalTest(stock.slice(0, 290), defaults, never)).toThrow(
      /at least 291 finished sessions; this history has 290/,
    );
    expect(() =>
      signalTest(stock.slice(0, 291), defaults, never),
    ).not.toThrow();
    const flat = stock.map((day) => ({
      ...day,
      open: 10,
      high: 10,
      low: 10,
      close: 10,
    }));
    expect(() => signalTest(flat, defaults, never)).toThrow(SignalError);
  });

  it('finds nothing special when every day is alike', () => {
    // Up 1%, down 1%, over and over: a signal cannot beat a repeating price.
    const repeating = stock.map((day, i) => {
      const close = i % 2 ? 101 : 100;
      const open = i % 2 ? 100 : 101;
      return { ...day, open, close, high: 101, low: 100 };
    });
    const { signals } = signalTest(repeating, defaults, never);
    for (const result of signals.flatMap((signal) => signal.results)) {
      expect(Number.isFinite(result.luck)).toBe(true);
      expect(Number.isFinite(result.needed)).toBe(true);
    }
  });
});

describe('what stands out', () => {
  const standing = (test: ReturnType<typeof signalTest>) =>
    test.signals.filter((signal) =>
      signal.results.some((result) => result.standsOut),
    );

  it('finds a real effect', () => {
    const test = signalTest(simulated(5, 2500, 0.8), defaults, never);
    const bands = find(test, 'bands-buy');
    expect(bands.results[1]!.standsOut).toBe(true);
    expect(bands.results[1]!.edge).toBeGreaterThan(1);
  });

  it('seldom finds one where there is none, unlike testing one by one', () => {
    let alarms = 0;
    let uncorrected = 0;
    const stocks = 40;
    for (let seed = 0; seed < stocks; seed++) {
      const test = signalTest(simulated(100 + seed, 900), defaults, never);
      if (standing(test).length) alarms++;
      if (
        test.signals.some((signal) =>
          signal.results.some((result) => result.luckAlone < 5),
        )
      )
        uncorrected++;
    }
    // About 1 in 20 at most by design; about 4 in 5 without the correction.
    expect(alarms).toBeLessThanOrEqual(5);
    expect(uncorrected).toBeGreaterThan(stocks / 2);
  });
});
