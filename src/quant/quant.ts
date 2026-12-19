import type { Candle, TradingDate } from '../data/types';

/**
 * Plain statistics on a stock's period returns: expected value, variance, a
 * confidence interval for the mean, the shape of the distribution against a
 * normal curve, Value at Risk, volatility drag, whether one return predicts
 * the next, volatility that comes in spells, and correlation and least-squares
 * beta against an index.
 * Returns are simple price changes in percent (not log returns, and not total
 * returns: dividends are not included).
 */

export type ReturnPeriod = 'daily' | 'weekly' | 'monthly';
export const returnPeriods: ReturnPeriod[] = ['daily', 'weekly', 'monthly'];
/** Periods in a year, used to scale per-period figures to a year. */
export const periodsPerYear: Record<ReturnPeriod, number> = {
  daily: 252,
  weekly: 52,
  monthly: 12,
};
export const periodNoun: Record<ReturnPeriod, [string, string]> = {
  daily: ['day', 'days'],
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
};
/** Below this many returns the statistics are too noisy to show. */
export const minimumReturns = 20;

export class QuantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuantError';
  }
}

export interface PeriodClose {
  /** Day, Monday of the week, or YYYY-MM. */
  key: string;
  /** The date of the last close in the period. */
  date: TradingDate;
  close: number;
}
export interface PeriodReturn {
  key: string;
  date: TradingDate;
  /** Percent change from the previous period's last close. */
  value: number;
}

const addDays = (date: string, days: number) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};
/** Monday of the week the date falls in. */
const weekOf = (date: string) => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
};
const previousMonth = (key: string) => {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  return month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, '0')}`;
};
export function periodKey(date: string, period: ReturnPeriod) {
  return period === 'daily'
    ? date
    : period === 'weekly'
      ? weekOf(date)
      : date.slice(0, 7);
}

/**
 * The first period that has not finished on `today`: today itself, this
 * month, or this week (next week at a weekend, when this week is done).
 */
function firstOpenPeriod(today: string, period: ReturnPeriod) {
  if (period !== 'weekly') return periodKey(today, period);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDays(weekOf(today), weekday === 0 || weekday === 6 ? 7 : 0);
}

/**
 * The last finalized close of each day, week or month. Provisional candles
 * are ignored, and so is the period that contains `today` while it is still
 * running.
 */
export function periodCloses(
  candles: readonly Candle[],
  period: ReturnPeriod,
  today: string,
): PeriodClose[] {
  const current = firstOpenPeriod(today, period);
  const closes = new Map<string, PeriodClose>();
  for (const candle of candles) {
    if (
      candle.incomplete ||
      !Number.isFinite(candle.close) ||
      candle.close <= 0
    )
      continue;
    const key = periodKey(candle.time, period);
    if (key >= current) continue;
    const existing = closes.get(key);
    if (!existing || candle.time > existing.date)
      closes.set(key, { key, date: candle.time, close: candle.close });
  }
  return [...closes.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** A one-session change this large (either way) is treated as suspect. */
export const glitchFactor = 3;
/** A glitch must come back to within this share of the price before it. */
export const glitchReturnBand = 0.1;
/** …within this many sessions. */
export const glitchSessions = 5;
export interface PriceCheck {
  candles: Candle[];
  /** Closes left out: they jumped by 3× or more and came straight back. */
  dropped: TradingDate[];
  /** Sessions with a 3× move that did not come back, e.g. an unadjusted split. */
  suspect: TradingDate[];
}

/**
 * Removes short runs of closes that jump by a factor of three or more and
 * return to within 10% of the earlier price within five sessions. Yahoo's
 * history has this kind of error (NIFTYBEES on 19–20 Dec 2019 is a tenth of
 * its real price), and real prices do not do it. A 3× move that does not come
 * back is kept, but reported, because it may be an unadjusted split.
 */
export function checkPrices(candles: readonly Candle[]): PriceCheck {
  const sorted = [...candles].sort((a, b) => a.time.localeCompare(b.time));
  const usable = (candle: Candle) =>
    Number.isFinite(candle.close) && candle.close > 0;
  const dropped = new Set<number>();
  const suspect: TradingDate[] = [];
  let last = sorted.findIndex(usable);
  for (let index = last + 1; last >= 0 && index < sorted.length; index++) {
    const candle = sorted[index]!;
    if (!usable(candle)) continue;
    const base = sorted[last]!.close;
    const ratio = candle.close / base;
    if (ratio >= glitchFactor || ratio <= 1 / glitchFactor) {
      let back = -1;
      for (
        let ahead = index + 1;
        ahead < sorted.length && ahead <= index + glitchSessions;
        ahead++
      ) {
        const later = sorted[ahead]!;
        if (
          usable(later) &&
          Math.abs(later.close / base - 1) <= glitchReturnBand
        ) {
          back = ahead;
          break;
        }
      }
      if (back > 0) {
        for (let skip = index; skip < back; skip++) dropped.add(skip);
        index = back - 1;
        continue;
      }
      suspect.push(candle.time);
    }
    last = index;
  }
  return {
    candles: sorted.filter((_, index) => !dropped.has(index)),
    dropped: [...dropped].map((index) => sorted[index]!.time),
    suspect,
  };
}

/**
 * Percent change between consecutive period closes. A week or month whose
 * previous week or month is missing from the data gets no return; it is never
 * bridged across the gap. Consecutive trading days are always adjacent.
 */
export function periodReturns(
  closes: readonly PeriodClose[],
  period: ReturnPeriod,
): PeriodReturn[] {
  const returns: PeriodReturn[] = [];
  for (let index = 1; index < closes.length; index++) {
    const before = closes[index - 1]!;
    const current = closes[index]!;
    const adjacent =
      period === 'daily' ||
      (period === 'weekly'
        ? addDays(current.key, -7) === before.key
        : previousMonth(current.key) === before.key);
    if (adjacent)
      returns.push({
        key: current.key,
        date: current.date,
        value: 100 * (current.close / before.close - 1),
      });
  }
  return returns;
}

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Standard normal CDF (Abramowitz and Stegun 7.1.26, error below 1.5e-7). */
export function normalCdf(z: number) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
export const normalDensity = (z: number) =>
  Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI);

/** z for a two-sided 95% interval. */
export const z975 = 1.959963984540054;
/**
 * Two-sided 95% critical value of Student's t with `df` degrees of freedom,
 * from the Cornish–Fisher expansion around the normal value. Within 0.0001 of
 * the exact value from 10 degrees of freedom up; this page needs at least 19.
 */
export function tCritical(df: number) {
  if (!Number.isFinite(df) || df < 1)
    throw new RangeError('Degrees of freedom must be at least 1.');
  const z = z975;
  const z2 = z * z;
  const g1 = (z2 * z + z) / 4;
  const g2 = (5 * z2 ** 2 * z + 16 * z2 * z + 3 * z) / 96;
  const g3 = (3 * z2 ** 3 * z + 19 * z2 ** 2 * z + 17 * z2 * z - 15 * z) / 384;
  const g4 =
    (79 * z2 ** 4 * z +
      776 * z2 ** 3 * z +
      1482 * z2 ** 2 * z -
      1920 * z2 * z -
      945 * z) /
    92160;
  return z + g1 / df + g2 / df ** 2 + g3 / df ** 3 + g4 / df ** 4;
}

export interface ExpectedValue {
  /** E[X], percent per period. */
  mean: number;
  /** E[X] scaled to a year by periods per year (not compounded). */
  annual: number;
  up: { share: number; average: number | null; count: number };
  down: { share: number; average: number | null; count: number };
  flat: { share: number; count: number };
}
export interface Variance {
  /** E[X²] in %². */
  meanSquare: number;
  /** (E[X])² in %². */
  squaredMean: number;
  /** E[X²] − (E[X])², dividing by n. */
  variance: number;
  /** √Var(X), percent per period. */
  sd: number;
  /** σ × √(periods per year). */
  annualSd: number;
}
export interface ConfidenceInterval {
  n: number;
  mean: number;
  /** Sample standard deviation (divides by n − 1). */
  s: number;
  standardError: number;
  t: number;
  low: number;
  high: number;
  annualLow: number;
  annualHigh: number;
  /** Where zero sits relative to the interval. */
  verdict: 'above-zero' | 'below-zero' | 'includes-zero';
}
export interface TailCount {
  /** Distance from the mean in standard deviations. */
  z: number;
  observed: number;
  /** Count a normal distribution with the same mean and σ would give. */
  expected: number;
}
export interface Distribution {
  skewness: number;
  /** Kurtosis minus 3: zero for a normal distribution, above zero for fat tails. */
  excessKurtosis: number;
  tails: TailCount[];
  worst: PeriodReturn;
  best: PeriodReturn;
}
export interface ReturnStatistics {
  period: ReturnPeriod;
  returns: PeriodReturn[];
  expected: ExpectedValue;
  variance: Variance;
  interval: ConfidenceInterval;
  distribution: Distribution;
}

/** Every single-stock statistic on the page, from its period returns. */
export function returnStatistics(
  returns: readonly PeriodReturn[],
  period: ReturnPeriod,
): ReturnStatistics {
  const n = returns.length;
  if (n < minimumReturns)
    throw new QuantError(
      `These statistics need at least ${minimumReturns} ${period} returns; this history has ${n}. Choose a longer history or a shorter return period.`,
    );
  const values = returns.map((item) => item.value);
  const average = mean(values);
  const deviations = values.map((value) => value - average);
  const m2 = mean(deviations.map((value) => value ** 2));
  const m3 = mean(deviations.map((value) => value ** 3));
  const m4 = mean(deviations.map((value) => value ** 4));
  const yearly = periodsPerYear[period];
  const ups = values.filter((value) => value > 0);
  const downs = values.filter((value) => value < 0);
  const flats = n - ups.length - downs.length;
  const sd = Math.sqrt(m2);
  const s = Math.sqrt((m2 * n) / (n - 1));
  const standardError = s / Math.sqrt(n);
  const t = tCritical(n - 1);
  const low = average - t * standardError;
  const high = average + t * standardError;
  const tails = [2, 3].map((z) => ({
    z,
    observed: deviations.filter((value) => Math.abs(value) > z * sd).length,
    expected: n * 2 * (1 - normalCdf(z)),
  }));
  let worst = returns[0]!;
  let best = returns[0]!;
  for (const item of returns) {
    if (item.value < worst.value) worst = item;
    if (item.value > best.value) best = item;
  }
  return {
    period,
    returns: [...returns],
    expected: {
      mean: average,
      annual: average * yearly,
      up: {
        share: (100 * ups.length) / n,
        average: ups.length ? mean(ups) : null,
        count: ups.length,
      },
      down: {
        share: (100 * downs.length) / n,
        average: downs.length ? mean(downs) : null,
        count: downs.length,
      },
      flat: { share: (100 * flats) / n, count: flats },
    },
    variance: {
      meanSquare: mean(values.map((value) => value ** 2)),
      squaredMean: average ** 2,
      variance: m2,
      sd,
      annualSd: sd * Math.sqrt(yearly),
    },
    interval: {
      n,
      mean: average,
      s,
      standardError,
      t,
      low,
      high,
      annualLow: low * yearly,
      annualHigh: high * yearly,
      verdict:
        low > 0 ? 'above-zero' : high < 0 ? 'below-zero' : 'includes-zero',
    },
    distribution: {
      skewness: m2 > 0 ? m3 / m2 ** 1.5 : 0,
      excessKurtosis: m2 > 0 ? m4 / m2 ** 2 - 3 : 0,
      tails,
      worst,
      best,
    },
  };
}

export interface HistogramBin {
  from: number;
  to: number;
  count: number;
  /** Count a normal distribution with the same mean and σ would put here. */
  expected: number;
  /** The end bins also hold everything beyond them. */
  open: 'low' | 'high' | null;
}
/**
 * Bins half a standard deviation wide (one when there are few returns),
 * centred on the mean and reaching five standard deviations each side. The
 * end bins also collect the rare returns beyond that, so none is dropped.
 */
export function histogram(stats: ReturnStatistics): HistogramBin[] {
  const { mean: centre } = stats.expected;
  const sd = stats.variance.sd;
  const n = stats.returns.length;
  if (!(sd > 0))
    return [{ from: centre, to: centre, count: n, expected: n, open: null }];
  const width = (n >= 200 ? 0.5 : 1) * sd;
  const half = Math.round((5 * sd) / width);
  const bins: HistogramBin[] = Array.from({ length: 2 * half }, (_, index) => {
    const from = centre + (index - half) * width;
    const to = from + width;
    const open = index === 0 ? 'low' : index === 2 * half - 1 ? 'high' : null;
    const lower = open === 'low' ? 0 : normalCdf((from - centre) / sd);
    const upper = open === 'high' ? 1 : normalCdf((to - centre) / sd);
    return { from, to, count: 0, expected: n * (upper - lower), open };
  });
  for (const { value } of stats.returns) {
    const index = Math.floor((value - centre) / width) + half;
    bins[Math.max(0, Math.min(bins.length - 1, index))]!.count++;
  }
  return bins;
}

/**
 * The q-quantile of sorted values, interpolating between neighbours, as
 * Excel's PERCENTILE.INC and NumPy's default percentile do.
 */
function quantile(sorted: readonly number[], q: number) {
  const position = (sorted.length - 1) * q;
  const below = Math.floor(position);
  const above = Math.min(sorted.length - 1, below + 1);
  return (
    sorted[below]! + (position - below) * (sorted[above]! - sorted[below]!)
  );
}

export interface RiskLevel {
  /** One period in this many is worse: 20 (95%) or 100 (99%). */
  oneIn: 20 | 100;
  /** Historical VaR: the return at the 1-in-`oneIn` quantile, percent. */
  historical: number;
  /** The same quantile of a normal curve with the history's mean and σ. */
  normal: number;
  /** Expected shortfall: the average of the returns at or below `historical`. */
  shortfall: number;
  /** Returns below the normal figure… */
  breaches: number;
  /** …and how many a normal distribution would put there, n / oneIn. */
  expectedBreaches: number;
  /** False when the history has fewer than `oneIn` returns. */
  reliable: boolean;
}
/** z of the standard normal 1 in 20 and 1 in 100 from the bottom. */
const lowerTailZ = { 20: 1.6448536269514722, 100: 2.3263478740408408 };

/**
 * Value at Risk at 95% and 99%: the return that one period in 20, or in 100,
 * was worse than. Historical VaR reads it off the returns themselves; normal
 * VaR is μ − zσ for a bell curve with the same mean and σ. Expected shortfall
 * is the average return at or beyond the historical figure.
 */
export function valueAtRisk(stats: ReturnStatistics): RiskLevel[] {
  const values = stats.returns.map((item) => item.value);
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const { mean: average } = stats.expected;
  const { sd } = stats.variance;
  return ([20, 100] as const).map((oneIn) => {
    const historical = quantile(sorted, 1 / oneIn);
    const normal = average - lowerTailZ[oneIn] * sd;
    return {
      oneIn,
      historical,
      normal,
      shortfall: mean(sorted.filter((value) => value <= historical)),
      breaches: values.filter((value) => value < normal).length,
      expectedBreaches: n / oneIn,
      reliable: n >= oneIn,
    };
  });
}

export interface VolatilityDrag {
  /** x̄, percent per period. */
  mean: number;
  /** σ²/2 in percent per period (σ is in percent, so σ²/200). */
  drag: number;
  /** x̄ − σ²/2: Itô's estimate of the compound rate. */
  estimate: number;
  /** The actual compound (geometric mean) rate per period, percent. */
  compound: number;
  /** (1 + x̄)^N − 1: a year of average periods, compounded. */
  averageYear: number;
  /** (1 + compound rate)^N − 1: a year at the actual compound rate. */
  compoundYear: number;
}

/**
 * How much the swings cost: by Itô's lemma, d ln S = dS/S − ½σ² dt, so the
 * compound growth rate is about the average return minus σ²/2.
 */
export function volatilityDrag(stats: ReturnStatistics): VolatilityDrag {
  const yearly = periodsPerYear[stats.period];
  const average = stats.expected.mean;
  const drag = stats.variance.variance / 200;
  const logMean = mean(
    stats.returns.map((item) => Math.log1p(item.value / 100)),
  );
  return {
    mean: average,
    drag,
    estimate: average - drag,
    compound: 100 * Math.expm1(logMean),
    averageYear: 100 * ((1 + average / 100) ** yearly - 1),
    compoundYear: 100 * Math.expm1(yearly * logMean),
  };
}

/** Each return after the first with the one before it, skipping any gap. */
function consecutive(stats: ReturnStatistics): [PeriodReturn, PeriodReturn][] {
  const { returns, period } = stats;
  const next = (before: string, key: string) =>
    period === 'daily' ||
    (period === 'weekly'
      ? addDays(key, -7) === before
      : previousMonth(key) === before);
  return returns.flatMap((item, index) => {
    const before = returns[index - 1];
    return before && next(before.key, item.key)
      ? [[before, item] as [PeriodReturn, PeriodReturn]]
      : [];
  });
}

export interface Autoregression {
  /** Pairs of one return and the next. */
  n: number;
  /** φ: the least-squares slope of each return on the one before it. */
  phi: number;
  /** c: the intercept, percent per period. */
  intercept: number;
  /** Heteroskedasticity-robust (HC1) standard error of φ. */
  standardError: number;
  low: number;
  high: number;
  /** Share of a return's variance that the one before it explains, 0–1. */
  rSquared: number;
  /** Average return after a rise and after a fall; null when there were none. */
  afterUp: number | null;
  afterDown: number | null;
  verdict: 'no-link' | 'momentum' | 'reversal';
  /** `index` holds the earlier return and `stock` the one after it. */
  points: PairedReturn[];
}

/**
 * AR(1): r(t) = c + φ·r(t−1) + ε, by least squares. Volatility comes in
 * spells, which makes the textbook standard error too small, so the 95% range
 * uses White's robust one with the n/(n − 2) correction. Null when nothing
 * moved or too few periods are consecutive.
 */
export function autoregression(stats: ReturnStatistics): Autoregression | null {
  const pairs = consecutive(stats);
  const n = pairs.length;
  // 20 returns in a row, the page's minimum, make 19 pairs.
  if (n < minimumReturns - 1 || !(stats.variance.variance > 1e-18)) return null;
  const x = pairs.map(([before]) => before.value);
  const y = pairs.map(([, after]) => after.value);
  const xMean = mean(x);
  const yMean = mean(y);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (x[i]! - xMean) ** 2;
    sxy += (x[i]! - xMean) * (y[i]! - yMean);
    syy += (y[i]! - yMean) ** 2;
  }
  if (!(sxx > 0) || !(syy > 0)) return null;
  const phi = sxy / sxx;
  const intercept = yMean - phi * xMean;
  let meat = 0;
  for (let i = 0; i < n; i++)
    meat += ((x[i]! - xMean) * (y[i]! - intercept - phi * x[i]!)) ** 2;
  const standardError = Math.sqrt((n / (n - 2)) * meat) / sxx;
  const reach = tCritical(n - 2) * standardError;
  const low = phi - reach;
  const high = phi + reach;
  const ups = y.filter((_, i) => x[i]! > 0);
  const downs = y.filter((_, i) => x[i]! < 0);
  return {
    n,
    phi,
    intercept,
    standardError,
    low,
    high,
    rSquared: sxy ** 2 / (sxx * syy),
    afterUp: ups.length ? mean(ups) : null,
    afterDown: downs.length ? mean(downs) : null,
    verdict: low > 0 ? 'momentum' : high < 0 ? 'reversal' : 'no-link',
    points: pairs.map(([before, after]) => ({
      key: after.key,
      date: after.date,
      index: before.value,
      stock: after.value,
    })),
  };
}

/** Returns in each rolling window: about a month, a quarter and a year. */
export const volatilityWindow: Record<ReturnPeriod, number> = {
  daily: 21,
  weekly: 13,
  monthly: 12,
};
/** RiskMetrics' weight on the last variance; the newest shock gets the rest. */
export const ewmaLambda = 0.94;

export interface VolatilityPoint {
  /** The last date in the window. */
  date: TradingDate;
  /** Volatility a year, percent. */
  value: number;
}
export interface VolatilitySpells {
  window: number;
  /** Rolling sample volatility a year; empty when the history is too short. */
  rolling: VolatilityPoint[];
  calmest: VolatilityPoint | null;
  wildest: VolatilityPoint | null;
  /** EWMA volatility after the last return, percent a year. */
  now: number;
  /** σ over the whole history, percent a year. */
  longRun: number;
  /** now ÷ long run. */
  ratio: number;
  /** Lag-1 autocorrelation of the squared shocks, −1 to +1. */
  clustering: number;
  /** Chance alone stays within ± this about 95% of the time, 1.96/√n. */
  chance: number;
  clustered: boolean;
}

/**
 * Volatility that comes in spells. GARCH(1,1) is σ²(t) = ω + α·ε²(t−1) +
 * β·σ²(t−1), with ε the distance from the average return. This uses its
 * simplest member, the exponentially weighted average, with ω = 0, α = 0.06
 * and β = 0.94 set rather than fitted, starting from the long-run variance.
 * Null when the price never moved.
 */
export function volatilitySpells(
  stats: ReturnStatistics,
): VolatilitySpells | null {
  const { returns, period } = stats;
  const { variance, annualSd } = stats.variance;
  if (!(variance > 1e-18)) return null;
  const yearly = Math.sqrt(periodsPerYear[period]);
  const average = stats.expected.mean;
  const window = volatilityWindow[period];
  const rolling: VolatilityPoint[] = [];
  for (let end = window; end <= returns.length; end++) {
    const values = returns.slice(end - window, end).map((item) => item.value);
    const centre = mean(values);
    const squares = values.reduce((sum, v) => sum + (v - centre) ** 2, 0);
    rolling.push({
      date: returns[end - 1]!.date,
      value: yearly * Math.sqrt(squares / (window - 1)),
    });
  }
  let calmest = rolling[0] ?? null;
  let wildest = calmest;
  for (const point of rolling) {
    if (point.value < calmest!.value) calmest = point;
    if (point.value > wildest!.value) wildest = point;
  }
  let current = variance;
  for (const item of returns)
    current =
      ewmaLambda * current + (1 - ewmaLambda) * (item.value - average) ** 2;
  const now = yearly * Math.sqrt(current);
  // How far each squared shock is from the usual one, against the next.
  const excess = (item: PeriodReturn) => (item.value - average) ** 2 - variance;
  const spread = returns.reduce((sum, item) => sum + excess(item) ** 2, 0);
  const linked = consecutive(stats).reduce(
    (sum, [before, after]) => sum + excess(before) * excess(after),
    0,
  );
  // Equal-sized moves every time leave nothing to correlate.
  const clustering = spread > 1e-12 * variance ** 2 ? linked / spread : 0;
  const chance = z975 / Math.sqrt(returns.length);
  return {
    window,
    rolling,
    calmest,
    wildest,
    now,
    longRun: annualSd,
    ratio: now / annualSd,
    clustering,
    chance,
    clustered: clustering > chance,
  };
}

export interface PairedReturn {
  key: string;
  date: TradingDate;
  stock: number;
  index: number;
}
export interface Regression {
  n: number;
  covariance: number;
  stockSd: number;
  indexSd: number;
  /** Pearson correlation, −1 to +1. */
  correlation: number;
  /** Least-squares slope of stock returns on index returns. */
  beta: number;
  /** Intercept, percent per period. */
  alpha: number;
  annualAlpha: number;
  /** Share of the stock's variance the index line explains, 0–1. */
  rSquared: number;
  points: PairedReturn[];
}

const usableClose = (candle: Candle) =>
  !candle.incomplete && Number.isFinite(candle.close) && candle.close > 0;
/**
 * Both histories cut to the sessions where each has a usable close. Weeks and
 * months built from them end on the same day for both, even when one history
 * is missing a session the other has.
 */
export function onSharedDates(
  a: readonly Candle[],
  b: readonly Candle[],
): [Candle[], Candle[]] {
  const inA = new Set(a.filter(usableClose).map((candle) => candle.time));
  const inB = new Set(b.filter(usableClose).map((candle) => candle.time));
  return [
    a.filter((candle) => usableClose(candle) && inB.has(candle.time)),
    b.filter((candle) => usableClose(candle) && inA.has(candle.time)),
  ];
}

/**
 * Stock and index returns over the same periods, matched on the period. Build
 * both sets of closes from `onSharedDates` so each pair of returns spans
 * exactly the same days.
 */
export function pairedReturns(
  stock: readonly PeriodClose[],
  index: readonly PeriodClose[],
  period: ReturnPeriod,
): PairedReturn[] {
  const indexByKey = new Map(index.map((item) => [item.key, item]));
  const common = stock.filter((item) => indexByKey.has(item.key));
  const stockReturns = periodReturns(common, period);
  const indexReturns = new Map(
    periodReturns(
      common.map((item) => indexByKey.get(item.key)!),
      period,
    ).map((item) => [item.key, item.value]),
  );
  return stockReturns.flatMap((item) => {
    const value = indexReturns.get(item.key);
    return value === undefined
      ? []
      : [{ key: item.key, date: item.date, stock: item.value, index: value }];
  });
}

/** Correlation and the least-squares line y = α + βx, y the stock and x the index. */
export function regression(
  points: readonly PairedReturn[],
  period: ReturnPeriod,
): Regression {
  const n = points.length;
  if (n < minimumReturns)
    throw new QuantError(
      `The stock and the index share only ${n} ${period} returns; at least ${minimumReturns} are needed.`,
    );
  const x = points.map((point) => point.index);
  const y = points.map((point) => point.stock);
  const xMean = mean(x);
  const yMean = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - xMean) * (y[i]! - yMean);
    sxx += (x[i]! - xMean) ** 2;
    syy += (y[i]! - yMean) ** 2;
  }
  if (!(sxx > 0) || !(syy > 0))
    throw new QuantError(
      'The stock or the index did not move over this history, so there is no correlation to measure.',
    );
  const beta = sxy / sxx;
  const alpha = yMean - beta * xMean;
  const correlation = sxy / Math.sqrt(sxx * syy);
  return {
    n,
    covariance: sxy / (n - 1),
    stockSd: Math.sqrt(syy / (n - 1)),
    indexSd: Math.sqrt(sxx / (n - 1)),
    correlation,
    beta,
    alpha,
    annualAlpha: alpha * periodsPerYear[period],
    rSquared: correlation ** 2,
    points: [...points],
  };
}

/** Signed percent with `digits` decimals and a true minus, e.g. "+0.12%". */
export function formatPercent(value: number, digits = 2, sign = true) {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return `${(0).toFixed(digits)}%`;
  return `${value < 0 ? '−' : sign ? '+' : ''}${text}%`;
}
/** Plain number with a true minus. */
export function formatNumber(value: number, digits = 2) {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return (0).toFixed(digits);
  return `${value < 0 ? '−' : ''}${text}`;
}
