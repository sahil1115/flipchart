import type { Candle, TradingDate } from '../data/types';
import { calculate } from '../indicators/core';
import type { Parameters, Values } from '../indicators/core';
import type { IndicatorId } from '../indicators/presentation';
import { ewmaLambda } from './quant';

/**
 * Signal test: did the chart's own signals mean anything on this stock?
 *
 * An event study. Each time a signal fired, buy at the next session's open
 * (the signal is only known once its session has closed) and measure the
 * return to the close 5, 10 and 21 sessions after the signal. Compare the
 * average with the same trade entered on any day.
 *
 * Moves are divided by the volatility known on the signal day, so a few
 * entries in a wild spell cannot decide the answer. Signals bunch together
 * and their holding periods overlap, which makes an ordinary t-test far too
 * generous. So the signal's own dates are slid through the history, one
 * session at a time and wrapping at the end: every shift keeps the bunching
 * and the overlap and breaks only the link with what the price did next.
 * The share of shifts that do as well is how often luck does as well.
 *
 * Try twenty signals over three holding times and something always looks
 * good. Every signal is therefore slid by the same shift, and each result is
 * compared with the best of all of them at that shift (Westfall and Young's
 * max-statistic). It allows for the number of looks, and for signals that
 * mostly repeat each other. There are no random numbers, so the same history
 * always gives the same answer.
 */

export const holdingSessions = [5, 10, 21] as const;
export type Holding = (typeof holdingSessions)[number];
const longest = holdingSessions.at(-1)!;
/** With fewer entries than this a signal is listed but not tested. */
export const minimumEntries = 10;
/** Fewest sessions the entries are tested over, about a year. */
export const minimumWindow = 250;
/** Results luck reaches less often than this, in percent, stand out. */
export const standsOutBelow = 5;
/** Returns behind the first volatility estimate. */
const volatilityWarmUp = 20;

export class SignalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignalError';
  }
}

export interface SignalRule {
  id: string;
  indicator: IndicatorId;
  /** What chart books say to do when it fires. */
  side: 'buy' | 'sell';
  name: string;
}
interface LiveRule extends SignalRule {
  /** Whether the condition holds at a session; null while warming up. */
  state: (index: number) => boolean | null;
}

const compare =
  (a: Values, b: Values | number, above: boolean) =>
  (index: number): boolean | null => {
    const left = a[index] ?? null;
    const right = typeof b === 'number' ? b : (b[index] ?? null);
    if (left === null || right === null) return null;
    return above ? left > right : left < right;
  };

/** The textbook reading of each indicator that has one, in chart order. */
function rulesFor(days: readonly Candle[], p: Parameters): LiveRule[] {
  const o = calculate(days, p, 'daily');
  const close: Values = days.map((day) => day.close);
  const pair = (
    id: string,
    indicator: IndicatorId,
    buy: [string, LiveRule['state']],
    sell: [string, LiveRule['state']],
  ): LiveRule[] => [
    { id: `${id}-buy`, indicator, side: 'buy', name: buy[0], state: buy[1] },
    {
      id: `${id}-sell`,
      indicator,
      side: 'sell',
      name: sell[0],
      state: sell[1],
    },
  ];
  /** A crosses above B, and A crosses below B. */
  const cross = (
    id: string,
    indicator: IndicatorId,
    a: Values,
    b: Values | number,
    name: (way: 'above' | 'below') => string,
  ) =>
    pair(
      id,
      indicator,
      [name('above'), compare(a, b, true)],
      [name('below'), compare(a, b, false)],
    );
  /** Oversold is read as a buy and overbought as a sell. */
  const extremes = (
    id: string,
    indicator: IndicatorId,
    values: Values,
    low: number,
    high: number,
    name: string,
  ) =>
    pair(
      id,
      indicator,
      [
        `${name} drops below ${String(low).replace('-', '−')}`,
        compare(values, low, false),
      ],
      [
        `${name} rises above ${String(high).replace('-', '−')}`,
        compare(values, high, true),
      ],
    );
  return [
    ...cross(
      'trend',
      'sma',
      close,
      o.smaLong,
      (way) => `Price crosses ${way} SMA ${p.smaLong}`,
    ),
    ...cross(
      'golden',
      'sma',
      o.smaMedium,
      o.smaLong,
      (way) =>
        `SMA ${p.smaMedium} crosses ${way} SMA ${p.smaLong} (${way === 'above' ? 'golden' : 'death'} cross)`,
    ),
    ...cross(
      'ema',
      'ema',
      o.emaFast,
      o.emaSlow,
      (way) => `EMA ${p.emaFast} crosses ${way} EMA ${p.emaSlow}`,
    ),
    ...pair(
      'bands',
      'bands',
      [
        'Price closes below the lower Bollinger Band',
        compare(close, o.bollinger.lower, false),
      ],
      [
        'Price closes above the upper Bollinger Band',
        compare(close, o.bollinger.upper, true),
      ],
    ),
    ...cross(
      'adx',
      'adx',
      o.directional.plus,
      o.directional.minus,
      (way) => `+DI crosses ${way} −DI`,
    ),
    ...extremes('rsi', 'rsi', o.rsi, 30, 70, `RSI ${p.rsiPeriod}`),
    ...cross(
      'macd',
      'macd',
      o.macd.line,
      o.macd.signal,
      (way) => `MACD crosses ${way} its signal line`,
    ),
    ...extremes(
      'stochastic',
      'stochastic',
      o.stochastic.k,
      20,
      80,
      'Stochastic %K',
    ),
    ...extremes('cci', 'cci', o.cci, -100, 100, `CCI ${p.cciPeriod}`),
    ...extremes(
      'williams',
      'williams',
      o.williams,
      -80,
      -20,
      `Williams %R ${p.williamsPeriod}`,
    ),
    ...cross(
      'roc',
      'roc',
      o.roc,
      0,
      (way) => `ROC ${p.rocPeriod} crosses ${way} zero`,
    ),
  ];
}

export interface HoldingResult {
  sessions: Holding;
  /** Average return after the signal, in percent. */
  after: number;
  /** The same trade entered on any day of the test, in percent. */
  anyDay: number;
  /** after − anyDay, in percentage points. */
  edge: number;
  /** Share of entries that ended higher, in percent, and of all days. */
  up: number;
  upAnyDay: number;
  /**
   * How often a shift of the dates does at least as well, either way, in
   * percent: for this signal and holding time alone, and against the best of
   * every signal and holding time tested.
   */
  luckAlone: number;
  luck: number;
  /**
   * Luck this rare, and the plain and the volatility-scaled averages lean the
   * same way.
   */
  standsOut: boolean;
  /** About the edge that would have stood out, in percentage points. */
  needed: number;
  /** The edge over any day in the earlier and later half of the test. */
  halves: [Half, Half];
}
export interface Half {
  entries: number;
  edge: number | null;
}
export interface SignalResult extends SignalRule {
  /**
   * `few`: under `minimumEntries` entries. `history`: the indicator takes too
   * long to start for this history.
   */
  status: 'tested' | 'few' | 'history';
  /** Sessions it fired on during the test, as indexes of `SignalTest.days`. */
  entries: number[];
  /** The latest session it fired on, even one too recent to test. */
  last: number | null;
  /** One per holding time, or empty when not tested. */
  results: HoldingResult[];
}
export interface SignalTest {
  /** The finalized sessions used, oldest first. */
  days: Candle[];
  /** Entries are taken from sessions `start` up to, not including, `end`. */
  start: number;
  end: number;
  signals: SignalResult[];
  /** Signals with a result. */
  tested: number;
}

const valid = (value: number) => Number.isFinite(value) && value > 0;
const mean = (values: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]!;
  return sum / values.length;
};

/** Bought at the open after session `index`, held to `sessions` after it. */
const forward = (days: readonly Candle[], index: number, sessions: number) => {
  const next = days[index + 1]!.open;
  const price = valid(next) ? next : days[index]!.close;
  return 100 * (days[index + sessions]!.close / price - 1);
};

/**
 * Daily volatility known at each close, in percent: RiskMetrics weights, from
 * that close's return and earlier ones only. A stock that stops trading would
 * take it to zero, so it never goes below a quarter of the overall level.
 */
function knownVolatility(days: readonly Candle[]): Float64Array {
  const squares = days.map((day, index) =>
    index ? (100 * (day.close / days[index - 1]!.close - 1)) ** 2 : 0,
  );
  const overall = mean(squares.slice(1));
  if (!(overall > 0))
    throw new SignalError(
      'The price did not move over this history, so there is nothing to test.',
    );
  const result = new Float64Array(days.length);
  let variance = mean(squares.slice(1, volatilityWarmUp + 1));
  for (let i = volatilityWarmUp; i < days.length; i++) {
    if (i > volatilityWarmUp)
      variance = ewmaLambda * variance + (1 - ewmaLambda) * squares[i]!;
    result[i] = Math.sqrt(Math.max(variance, overall / 16));
  }
  return result;
}

/**
 * The average of `values` over the entries, for every shift of them through
 * the window; shift 0 is the signal itself.
 */
function shifted(values: Float64Array, entries: readonly number[]) {
  const n = values.length;
  const sums = new Float64Array(n);
  for (const entry of entries) {
    // Two straight runs, up to the end of the window and on from its start.
    const wrap = n - entry;
    for (let s = 0; s < wrap; s++) sums[s]! += values[s + entry]!;
    for (let s = wrap; s < n; s++) sums[s]! += values[s - wrap]!;
  }
  for (let s = 0; s < n; s++) sums[s]! /= entries.length;
  return sums;
}

/** Sessions where the condition starts to hold, from the history given. */
function firings(rule: LiveRule, count: number) {
  const at: number[] = [];
  let first: number | null = null;
  let before: boolean | null = null;
  for (let i = 0; i < count; i++) {
    const now = rule.state(i);
    if (now !== null && before !== null) {
      first ??= i;
      if (now && !before) at.push(i);
    }
    before = now;
  }
  return { at, first };
}

export function signalTest(
  candles: readonly Candle[],
  parameters: Parameters,
  today: string,
): SignalTest {
  const days = [...candles]
    .filter(
      (candle) =>
        !candle.incomplete && valid(candle.close) && candle.time < today,
    )
    .sort((a, b) => a.time.localeCompare(b.time));
  const end = days.length - longest;
  // The latest session testing can start and still cover the window.
  const latestStart = end - minimumWindow;
  if (latestStart < volatilityWarmUp)
    throw new SignalError(
      `Testing the signals needs at least ${minimumWindow + longest + volatilityWarmUp} finished sessions; this history has ${days.length}. Choose a longer history.`,
    );
  const volatility = knownVolatility(days);
  const found = rulesFor(days, parameters).map(({ state, ...rule }) => ({
    rule,
    ...firings({ ...rule, state }, days.length),
  }));
  const ready = ({ first }: { first: number | null }) =>
    first !== null && first <= latestStart;
  // One window for every signal, so they share the same "any day".
  const start = Math.max(
    volatilityWarmUp,
    ...found.filter(ready).map(({ first }) => first!),
  );
  const n = end - start;
  const raw = holdingSessions.map((sessions) =>
    Float64Array.from({ length: n }, (_, i) =>
      forward(days, start + i, sessions),
    ),
  );
  const anyDay = raw.map(mean);
  const upAnyDay = raw.map(
    (values) => (100 * values.filter((value) => value > 0).length) / n,
  );
  /** Moves in units of what was usual for that long at the time. */
  const scaled = raw.map((values, h) => {
    const units = values.map(
      (value, i) =>
        value / (volatility[start + i]! * Math.sqrt(holdingSessions[h]!)),
    );
    const average = mean(units);
    return units.map((value) => value - average);
  });
  const usual = mean(volatility.subarray(start, end));

  const best = new Float64Array(n);
  const drafts = found.map((item) => {
    const entries = item.at.filter((index) => index >= start && index < end);
    const status: SignalResult['status'] = !ready(item)
      ? 'history'
      : entries.length < minimumEntries
        ? 'few'
        : 'tested';
    const relative = entries.map((index) => index - start);
    const scores =
      status !== 'tested'
        ? []
        : scaled.map((values) => {
            const averages = shifted(values, relative);
            // The shifts average exactly zero, as the values were centred.
            const spread = Math.sqrt(mean(averages.map((v) => v * v)));
            // Every day is alike: no shift can differ from another.
            const score =
              spread < 1e-9
                ? new Float64Array(n)
                : averages.map((value) => value / spread);
            for (let s = 0; s < n; s++)
              best[s] = Math.max(best[s]!, Math.abs(score[s]!));
            return { score, spread };
          });
    return { ...item, entries, relative, status, scores };
  });
  const atLeast = (values: Float64Array, level: number) => {
    let count = 0;
    for (const value of values)
      if (Math.abs(value) >= Math.abs(level) - 1e-9) count++;
    return (100 * count) / n;
  };
  const bar =
    Float64Array.from(best).sort()[
      Math.min(n - 1, Math.floor(n * (1 - standsOutBelow / 100)))
    ]!;
  const middle = n / 2;

  const signals = drafts.map(
    ({ rule, at, entries, relative, status, scores }): SignalResult => ({
      ...rule,
      status,
      entries,
      last: at.at(-1) ?? null,
      results: scores.map(({ score, spread }, h) => {
        const values = raw[h]!;
        const picked = relative.map((i) => values[i]!);
        const after = mean(picked);
        const edge = after - anyDay[h]!;
        const luck = atLeast(best, score[0]!);
        const half = (later: boolean): Half => {
          const inside = (i: number) => i >= middle === later;
          const own = relative.filter(inside).map((i) => values[i]!);
          return {
            entries: own.length,
            edge: own.length
              ? mean(own) - mean(values.filter((_, i) => inside(i)))
              : null,
          };
        };
        return {
          sessions: holdingSessions[h]!,
          after,
          anyDay: anyDay[h]!,
          edge,
          up:
            (100 * picked.filter((value) => value > 0).length) / picked.length,
          upAnyDay: upAnyDay[h]!,
          luckAlone: atLeast(score, score[0]!),
          luck,
          standsOut: luck < standsOutBelow && edge * score[0]! > 0,
          needed: bar * spread * usual * Math.sqrt(holdingSessions[h]!),
          halves: [half(false), half(true)],
        };
      }),
    }),
  );
  return {
    days,
    start,
    end,
    signals,
    tested: signals.filter((signal) => signal.status === 'tested').length,
  };
}

export interface PathPoint {
  /** Sessions after the signal; 0 is the next open, where the trade starts. */
  session: number;
  /** Average return so far, in percent: after the signal, and on any day. */
  after: number;
  anyDay: number;
  /** Where 95% of the shifts fall. */
  low: number;
  high: number;
}
/** The average path after a signal, session by session. */
export function signalPath(
  { days, start, end }: SignalTest,
  { entries }: SignalResult,
): PathPoint[] {
  const n = end - start;
  const relative = entries.map((index) => index - start);
  const path: PathPoint[] = [
    { session: 0, after: 0, anyDay: 0, low: 0, high: 0 },
  ];
  for (let session = 1; session <= longest; session++) {
    const values = Float64Array.from({ length: n }, (_, i) =>
      forward(days, start + i, session),
    );
    const averages = shifted(values, relative);
    const after = averages[0]!;
    averages.sort();
    path.push({
      session,
      after,
      anyDay: mean(values),
      low: averages[Math.round(0.025 * (n - 1))]!,
      high: averages[Math.round(0.975 * (n - 1))]!,
    });
  }
  return path;
}

/** Signals from the last few finished sessions, newest first. */
export function latestSignals(
  { days, signals }: SignalTest,
  sessions: number,
): { signal: SignalResult; date: TradingDate; ago: number }[] {
  return signals
    .flatMap((signal) => {
      if (signal.last === null) return [];
      const ago = days.length - 1 - signal.last;
      return ago < sessions
        ? [{ signal, date: days[signal.last]!.time, ago }]
        : [];
    })
    .sort((a, b) => a.ago - b.ago);
}

/** One row per entry: what each trade did, for a spreadsheet. */
export function signalEntries({ days }: SignalTest, signal: SignalResult) {
  return signal.entries.map((index) => ({
    date: days[index]!.time,
    close: days[index]!.close,
    entry: days[index + 1]!.time,
    open: days[index + 1]!.open,
    returns: holdingSessions.map((sessions) => forward(days, index, sessions)),
  }));
}
