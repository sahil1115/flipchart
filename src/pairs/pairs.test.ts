import { describe, expect, it } from 'vitest';
import type { TradingDate } from '../data/types';
import type { CloseSeries } from '../correlation/history';
import {
  criticalValues,
  engleGranger,
  halfLife,
  kalmanDelta,
  kalmanRatios,
  kalmanStart,
  leastSquares,
  minimumSessions,
  pairCheck,
  PairError,
} from './pairs';

/** mulberry32 with Box–Muller: the same normal draws on every run. */
function normals(seed: number) {
  let state = seed;
  const uniform = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return (((mixed ^ (mixed >>> 14)) >>> 0) + 0.5) / 4_294_967_296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** Weekday dates from 2 January 2023, one per value. */
function sessions(count: number) {
  const dates: TradingDate[] = [];
  const day = new Date(Date.UTC(2023, 0, 2));
  while (dates.length < count) {
    if (day.getUTCDay() % 6)
      dates.push(day.toISOString().slice(0, 10) as TradingDate);
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dates;
}
const series = (
  symbol: string,
  dates: readonly TradingDate[],
  logs: readonly number[],
): CloseSeries => ({
  symbol,
  closes: new Map(dates.map((date, i) => [date, Math.exp(logs[i]!)])),
});

/** B wanders; A follows 1.2·ln B plus a gap that is pulled back each day. */
function tiedPair(count = 500, pull = 0.9) {
  const draw = normals(11);
  const logB = [Math.log(50)];
  const gap = [0];
  for (let t = 1; t < count; t++) {
    logB.push(logB[t - 1]! + 0.015 * draw());
    gap.push(pull * gap[t - 1]! + 0.01 * draw());
  }
  const dates = sessions(count);
  return {
    dates,
    a: series(
      'AAA',
      dates,
      logB.map((value, t) => 0.3 + 1.2 * value + gap[t]!),
    ),
    b: series('BBB', dates, logB),
  };
}
/** Two independent random walks. */
function loosePair(count = 500) {
  const draw = normals(29);
  const logA = [Math.log(40)];
  const logB = [Math.log(80)];
  for (let t = 1; t < count; t++) {
    logA.push(logA[t - 1]! + 0.012 * draw());
    logB.push(logB[t - 1]! + 0.015 * draw());
  }
  const dates = sessions(count);
  return {
    dates,
    a: series('AAA', dates, logA),
    b: series('BBB', dates, logB),
  };
}

describe('least squares', () => {
  it('recovers an exact line and reports standard errors', () => {
    const fit = leastSquares(
      [0, 1, 2, 3, 4].map((x) => [1, x]),
      [1, 3, 5, 7, 9],
    );
    expect(fit.coefficients[0]).toBeCloseTo(1, 12);
    expect(fit.coefficients[1]).toBeCloseTo(2, 12);
    expect(fit.ssr).toBeCloseTo(0, 20);
  });
  it('refuses a regressor that never varies', () => {
    expect(() =>
      leastSquares(
        [1, 1, 1, 1].map((x) => [1, x]),
        [1, 2, 3, 4],
      ),
    ).toThrow(PairError);
  });
});

describe('Engle–Granger critical values', () => {
  // statsmodels mackinnoncrit(N=2, regression='c', nobs=499).
  it('match MacKinnon (2010) as statsmodels computes them', () => {
    const critical = criticalValues(499);
    expect(critical['1%']).toBeCloseTo(-3.91852234, 7);
    expect(critical['5%']).toBeCloseTo(-3.34840209, 7);
    expect(critical['10%']).toBeCloseTo(-3.05296032, 7);
  });
});

// statsmodels 0.15 on the two seeded pairs.
const STAT_TIED = -3.442959118964572;
const LAGS_TIED = 9;
const BETA_TIED = 1.1399499899042635;
const SLOPE_TIED = -0.08719768747655286;
const LEVEL_TIED = '5%';
const STAT_LOOSE = -2.1665465530257606;
const LAGS_LOOSE = 0;
const BETA_LOOSE = 0.4377613247920464;
const SLOPE_LOOSE = -0.020983043947381593;

describe('pair check', () => {
  // Expected values from statsmodels 0.15: coint(ln A, ln B, trend='c',
  // autolag='aic'), adfuller(resid, autolag='aic', regression='n') for the
  // lags, and OLS of Δe on a constant and e(t−1) for the half-life slope.
  it('finds a tied pair, its hedge ratio and half-life', () => {
    const { a, b } = tiedPair();
    const check = pairCheck(a, b);
    expect(check.test.statistic).toBeCloseTo(STAT_TIED, 6);
    expect(check.test.lags).toBe(LAGS_TIED);
    expect(check.ratio).toBeCloseTo(BETA_TIED, 6);
    expect(check.halfLife.slope).toBeCloseTo(SLOPE_TIED, 8);
    expect(check.test.level).toBe(LEVEL_TIED);
    expect(check.halfLife.sessions).toBeCloseTo(
      -Math.LN2 / Math.log(1 + SLOPE_TIED),
      6,
    );
    expect(check.sessions).toBe(500);
    expect(check.spread).toHaveLength(500);
    // The z-scores are standardised.
    const zs = check.spread.map((point) => point.z);
    const mean = zs.reduce((sum, z) => sum + z, 0) / zs.length;
    const variance = zs.reduce((sum, z) => sum + (z - mean) ** 2, 0) / 499;
    expect(mean).toBeCloseTo(0, 10);
    expect(variance).toBeCloseTo(1, 10);
    expect(check.zNow).toBe(zs.at(-1));
    expect(check.asWide).toBeGreaterThan(0);
    expect(check.asWide).toBeLessThanOrEqual(1);
    expect(check.crossings).toBeGreaterThan(10);
    expect(check.halves[0].sessions + check.halves[1].sessions).toBe(500);
    expect(check.halves[1].from > check.halves[0].to).toBe(true);
  });

  it('finds no tie between two independent walks', () => {
    const { a, b } = loosePair();
    const check = pairCheck(a, b);
    expect(check.test.statistic).toBeCloseTo(STAT_LOOSE, 6);
    expect(check.test.lags).toBe(LAGS_LOOSE);
    expect(check.ratio).toBeCloseTo(BETA_LOOSE, 6);
    expect(check.halfLife.slope).toBeCloseTo(SLOPE_LOOSE, 8);
    expect(check.test.level).toBeNull();
  });

  it('uses only the sessions both stocks traded', () => {
    const { a, b, dates } = tiedPair(300);
    a.closes.delete(dates[10]!);
    b.closes.delete(dates[20]!);
    const check = pairCheck(a, b);
    expect(check.sessions).toBe(298);
    expect(check.dates).not.toContain(dates[10]);
    expect(check.dates).not.toContain(dates[20]);
    expect(check.closes[0]).toHaveLength(298);
  });

  it('refuses the same stock twice and too short a history', () => {
    const { a, b } = tiedPair(minimumSessions - 1);
    expect(() => pairCheck(a, a)).toThrow('two different stocks');
    expect(() => pairCheck(a, b)).toThrow(
      `share only ${minimumSessions - 1} trading sessions`,
    );
  });

  it('gives no half-life when the gap drifts away', () => {
    const draw = normals(3);
    const spread = [0.01];
    for (let t = 1; t < 200; t++)
      spread.push(1.02 * spread[t - 1]! + 0.001 * draw());
    expect(halfLife(spread).sessions).toBeNull();
    expect(engleGranger(spread).level).toBeNull();
  });
});

describe('Kalman hedge ratio', () => {
  it('stays near a fixed ratio', () => {
    const { a, b, dates } = tiedPair(400, 0.5);
    const logA = dates.map((date) => Math.log(a.closes.get(date)!));
    const logB = dates.map((date) => Math.log(b.closes.get(date)!));
    const ratios = kalmanRatios(dates, logA, logB);
    expect(ratios).toHaveLength(400 - kalmanStart);
    expect(ratios[0]!.date).toBe(dates[kalmanStart]);
    expect(ratios.at(-1)!.ratio).toBeGreaterThan(1.05);
    expect(ratios.at(-1)!.ratio).toBeLessThan(1.35);
  });

  it('starts from the opening fit with its full covariance', () => {
    const { a, b, dates } = tiedPair(400, 0.5);
    const logA = dates.map((date) => Math.log(a.closes.get(date)!));
    const logB = dates.map((date) => Math.log(b.closes.get(date)!));
    // The opening least-squares fit and its covariance, from the textbook
    // formulas for one regressor and a constant.
    const n = kalmanStart;
    const x = logB.map((value) => value - logB[0]!);
    const xs = x.slice(0, n);
    const ys = logA.slice(0, n);
    const xBar = xs.reduce((sum, value) => sum + value, 0) / n;
    const yBar = ys.reduce((sum, value) => sum + value, 0) / n;
    const sxx = xs.reduce((sum, value) => sum + (value - xBar) ** 2, 0);
    const sxy = xs.reduce(
      (sum, value, i) => sum + (value - xBar) * (ys[i]! - yBar),
      0,
    );
    const beta = sxy / sxx;
    const alpha = yBar - beta * xBar;
    const s2 =
      ys.reduce(
        (sum, value, i) => sum + (value - alpha - beta * xs[i]!) ** 2,
        0,
      ) /
      (n - 2);
    const drift = kalmanDelta / (1 - kalmanDelta);
    const r11 = s2 / sxx + drift;
    const r12 = (-xBar * s2) / sxx;
    const r22 = s2 * (1 / n + xBar ** 2 / sxx) + drift;
    // One Kalman step on the first session after the opening.
    const h = x[n]!;
    const q = h * h * r11 + 2 * h * r12 + r22 + s2;
    const error = logA[n]! - (beta * h + alpha);
    const expected = beta + ((r11 * h + r12) / q) * error;
    expect(xBar).not.toBeCloseTo(0, 2);
    expect(kalmanRatios(dates, logA, logB)[0]!.ratio).toBeCloseTo(expected, 10);
  });

  it('follows a ratio that changes', () => {
    const draw = normals(5);
    const count = 600;
    const logB = [Math.log(60)];
    for (let t = 1; t < count; t++) logB.push(logB[t - 1]! + 0.02 * draw());
    // The true ratio slides from 0.5 to 1.5 over the period.
    const truth = logB.map((_, t) => 0.5 + t / (count - 1));
    const origin = logB[0]!;
    const logA = logB.map(
      (value, t) => 1 + truth[t]! * (value - origin) + 0.002 * draw(),
    );
    const dates = sessions(count);
    const ratios = kalmanRatios(dates, logA, logB);
    expect(Math.abs(ratios.at(-1)!.ratio - 1.5)).toBeLessThan(0.2);
    expect(ratios.at(-1)!.ratio).toBeGreaterThan(ratios[0]!.ratio + 0.5);
  });

  it('is empty when the history is too short to start it', () => {
    const dates = sessions(kalmanStart);
    const logs = dates.map((_, t) => t / 100);
    expect(kalmanRatios(dates, logs, logs)).toEqual([]);
  });
});
