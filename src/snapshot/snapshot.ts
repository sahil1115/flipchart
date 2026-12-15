import type { Candle, Dataset, TradingDate } from '../data/types';
import { rsi } from '../indicators/core';
import { dailySummary } from '../indicators/summary';
import {
  checkPrices,
  histogram,
  periodCloses,
  periodReturns,
  QuantError,
  returnStatistics,
  valueAtRisk,
  volatilitySpells,
} from '../quant/quant';
import type { HistogramBin, RiskLevel, VolatilitySpells } from '../quant/quant';
import { monthlyReturns, SeasonalityError } from '../seasonality/seasonality';
import type { YearRow } from '../seasonality/seasonality';

/** Finished daily bars, or none when the dataset is not daily. */
const finishedBars = (dataset: Dataset): Candle[] =>
  dataset.metadata.interval === 'daily'
    ? dataset.candles.filter(
        (bar) => !bar.incomplete && Number.isFinite(bar.close) && bar.close > 0,
      )
    : [];

/** The last item that passes, as ES2023's findLast. */
function lastWhere<T>(items: readonly T[], passes: (item: T) => boolean) {
  for (let index = items.length - 1; index >= 0; index--)
    if (passes(items[index]!)) return items[index]!;
  return null;
}
const addDays = (date: string, days: number) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};
/** The same day `months` earlier, or that month's last day if it is shorter. */
const monthsBefore = (date: string, months: number) => {
  const day = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() - months + 1, 0);
  const last = day.toISOString().slice(0, 10);
  const same = `${last.slice(0, 7)}-${date.slice(8)}`;
  return same < last ? same : last;
};

export interface LatestChange {
  close: number;
  date: TradingDate;
  /** Against the previous bar's close; null when there is none. */
  change: number | null;
  percent: number | null;
}
/** The newest bar's close, a session still in progress included. */
export function latestChange({ candles }: Dataset): LatestChange {
  const latest = candles.at(-1)!;
  const previous = candles.at(-2);
  const change = previous ? latest.close - previous.close : null;
  return {
    close: latest.close,
    date: latest.time,
    change,
    percent:
      change !== null && previous && previous.close !== 0
        ? (change / previous.close) * 100
        : null,
  };
}

/** Finished daily closes over the year to the latest one, oldest first. */
export function yearCloses(dataset: Dataset): number[] {
  const bars = finishedBars(dataset);
  const latest = bars.at(-1);
  if (!latest) return [];
  const start = monthsBefore(latest.time, 12);
  return bars.filter((bar) => bar.time >= start).map((bar) => bar.close);
}

const spans = [
  ['1W', '1 week', (date: string) => addDays(date, -7)],
  ['1M', '1 month', (date: string) => monthsBefore(date, 1)],
  ['3M', '3 months', (date: string) => monthsBefore(date, 3)],
  ['6M', '6 months', (date: string) => monthsBefore(date, 6)],
  [
    'YTD',
    'Year to date',
    (date: string) => `${Number(date.slice(0, 4)) - 1}-12-31`,
  ],
  ['1Y', '1 year', (date: string) => monthsBefore(date, 12)],
] as const;
/** A start close older than this before its target date means missing data. */
const longestBreak = 14;

export interface SpanReturn {
  id: (typeof spans)[number][0];
  name: string;
  /** The close the change is measured from; null when history is missing. */
  from: TradingDate | null;
  /** Percent change to the latest finished close. */
  value: number | null;
}

/**
 * The change in the closing price over standard spans, up to the latest
 * finished day. Each starts from the last close on or before its start date;
 * a span the history does not reach, or where it has a hole, is null.
 */
export function spanReturns(dataset: Dataset): SpanReturn[] {
  const bars = finishedBars(dataset);
  const latest = bars.at(-1);
  return spans.map(([id, name, start]) => {
    const empty = { id, name, from: null, value: null };
    if (!latest) return empty;
    const target = start(latest.time);
    const base = lastWhere(bars, (bar) => bar.time <= target);
    if (!base || base.time < addDays(target, -longestBreak)) return empty;
    return {
      id,
      name,
      from: base.time,
      value: 100 * (latest.close / base.close - 1),
    };
  });
}

export interface YearRange {
  low: number;
  high: number;
  close: number;
  /** Where the latest finished close sits: 0 at the low, 100 at the high. */
  position: number;
  /** Percent below the 52-week high, zero or negative. */
  fromHigh: number;
}
export function yearRange(dataset: Dataset): YearRange | null {
  const { high52: high, low52: low } = dailySummary(dataset);
  const close = finishedBars(dataset).at(-1)?.close;
  if (high === null || low === null || close === undefined || !(high > 0))
    return null;
  const share = high > low ? (close - low) / (high - low) : 0.5;
  return {
    low,
    high,
    close,
    position: 100 * Math.min(1, Math.max(0, share)),
    fromHigh: Math.min(0, 100 * (close / high - 1)),
  };
}

export interface Finding {
  id: 'trend' | 'pace' | 'high' | 'swings';
  tone: 'up' | 'down' | 'level';
  title: string;
  detail: string;
}

const size = (value: number) => `${Math.abs(value).toFixed(1)}%`;
const side = (value: number) =>
  size(value) === '0.0%'
    ? 'level with'
    : `${size(value)} ${value > 0 ? 'above' : 'below'}`;

const average = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function trend(closes: readonly number[]): Finding | null {
  if (closes.length < 200) return null;
  const close = closes.at(-1)!;
  const from50 = 100 * (close / average(closes.slice(-50)) - 1);
  const from200 = 100 * (close / average(closes.slice(-200)) - 1);
  const tone =
    from50 > 0 && from200 > 0
      ? 'up'
      : from50 < 0 && from200 < 0
        ? 'down'
        : 'level';
  return {
    id: 'trend',
    tone,
    title:
      tone === 'up'
        ? 'Trading above its averages'
        : tone === 'down'
          ? 'Trading below its averages'
          : from50 * from200 < 0
            ? 'Caught between its averages'
            : 'Level with its averages',
    detail: `${side(from50)} the 50-day average, ${side(from200)} the 200-day.`,
  };
}

/** Wilder's RSI is above 50 when the average gain beats the average loss. */
function pace(closes: readonly number[]): Finding | null {
  const value = rsi(closes, 14).at(-1) ?? null;
  // A price that never moved has no gains or losses to compare.
  if (value === null || closes.every((close) => close === closes[0]))
    return null;
  const reading = `RSI 14 is ${value.toFixed(0)}`;
  if (value >= 70)
    return {
      id: 'pace',
      tone: 'up',
      title: 'Stretched by recent gains',
      detail: `${reading}; 70 or more is often called overbought.`,
    };
  if (value <= 30)
    return {
      id: 'pace',
      tone: 'down',
      title: 'Stretched by recent falls',
      detail: `${reading}; 30 or less is often called oversold.`,
    };
  return {
    id: 'pace',
    tone: value > 50 ? 'up' : value < 50 ? 'down' : 'level',
    title:
      value > 50
        ? 'Gains outweigh falls lately'
        : value < 50
          ? 'Falls outweigh gains lately'
          : 'Gains and falls are even lately',
    detail: `${reading}, inside the usual 30 to 70 band.`,
  };
}

function nearHigh(range: YearRange | null): Finding | null {
  if (!range) return null;
  const { fromHigh, position } = range;
  const tone = fromHigh > -5 ? 'up' : position < 20 ? 'down' : 'level';
  return {
    id: 'high',
    tone,
    title:
      tone === 'up'
        ? 'Close to its 52-week high'
        : tone === 'down'
          ? 'Close to its 52-week low'
          : 'Off its 52-week high',
    detail:
      size(fromHigh) === '0.0%'
        ? 'The latest close is at the top of the past year.'
        : `${size(fromHigh)} below the highest price of the past year.`,
  };
}

function swings(spells: VolatilitySpells | null): Finding | null {
  if (!spells) return null;
  const { ratio, now, longRun } = spells;
  return {
    id: 'swings',
    tone: 'level',
    title:
      ratio >= 1.25
        ? 'Wilder than usual'
        : ratio <= 0.8
          ? 'Calmer than usual'
          : 'Swinging about as usual',
    detail: `Volatility is ${now.toFixed(0)}% a year now, ${longRun.toFixed(0)}% over this history.`,
  };
}

export interface MonthPreview {
  /** The newest years, newest first. */
  years: YearRow[];
  /** Largest absolute month among them, for the colour scale. */
  scale: number;
  up: number;
  /** Finished months with a return, over the whole history. */
  count: number;
  best: { value: number; month: number; year: number };
  worst: { value: number; month: number; year: number };
}
function monthPreview(dataset: Dataset, today: string): MonthPreview | null {
  let rows: YearRow[];
  try {
    rows = monthlyReturns(dataset.candles, today).years;
  } catch (failure) {
    if (failure instanceof SeasonalityError) return null;
    throw failure;
  }
  const finished = rows.flatMap(({ year, months }) =>
    months.flatMap((cell, month) =>
      cell.value === null || cell.partial
        ? []
        : [{ value: cell.value, month, year }],
    ),
  );
  if (finished.length < 3) return null;
  const years = rows
    .filter((row) => row.months.some((cell) => cell.value !== null))
    .slice(-4)
    .reverse();
  return {
    years,
    scale: Math.max(
      5,
      ...years
        .flatMap((row) => row.months)
        .map((cell) => Math.abs(cell.value ?? 0)),
    ),
    up: finished.filter((item) => item.value > 0).length,
    count: finished.length,
    best: finished.reduce((a, b) => (b.value > a.value ? b : a)),
    worst: finished.reduce((a, b) => (b.value < a.value ? b : a)),
  };
}

export interface RiskPreview {
  bins: HistogramBin[];
  /** 1 day in 100, or 1 in 20 when the history is too short for that. */
  level: RiskLevel;
  count: number;
}

export interface StockReading {
  /** The latest finished day the reading describes. */
  date: TradingDate;
  findings: Finding[];
  months: MonthPreview | null;
  risk: RiskPreview | null;
}

/**
 * A plain-language reading of a daily chart, with the figures the Monthly
 * returns and Quant analysis pages would open on. It describes the loaded
 * prices only and always uses the standard settings it names, whatever the
 * chart's own indicator periods are. Null when the dataset is not daily.
 */
export function readStock(
  dataset: Dataset,
  today: string,
): StockReading | null {
  const bars = finishedBars(dataset);
  const latest = bars.at(-1);
  if (!latest) return null;
  const closes = bars.map((bar) => bar.close);
  let risk: RiskPreview | null = null;
  let spells: VolatilitySpells | null = null;
  try {
    // The same steps as the Quant page, so the figures agree with it.
    const stats = returnStatistics(
      periodReturns(
        periodCloses(checkPrices(dataset.candles).candles, 'daily', today),
        'daily',
      ),
      'daily',
    );
    spells = volatilitySpells(stats);
    const levels = valueAtRisk(stats);
    const level =
      lastWhere(levels, (item) => item.reliable) ?? levels[0] ?? null;
    if (level && spells)
      risk = {
        bins: histogram(stats),
        level,
        count: stats.returns.length,
      };
  } catch (failure) {
    if (!(failure instanceof QuantError)) throw failure;
  }
  return {
    date: latest.time,
    findings: [
      trend(closes),
      pace(closes),
      nearHigh(yearRange(dataset)),
      swings(spells),
    ].filter((item) => item !== null),
    months: monthPreview(dataset, today),
    risk,
  };
}
