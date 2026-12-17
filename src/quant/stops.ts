import type { Candle, TradingDate } from '../data/types';

/**
 * Stop and target tester: buy at a close, then walk forward session by
 * session on the highs and lows until the price reaches the target above or
 * the stop below.
 *
 * Gambler's ruin gives the odds of reaching one level before the other. If
 * the price is a fair game (a martingale) the target comes first with
 * probability B / (A + B), for a target A% above and a stop B% below. That is
 * also the break-even hit rate. Optional stopping says no rule for when to
 * stop can make a fair game pay: the average result stays at zero, and with
 * a drift it is about the drift times the average time held (Wald).
 */

export type StopOutcome = 'target' | 'stop' | 'both' | 'timeout';

export interface StopRule {
  /** Percent above the entry close, more than zero. */
  target: number;
  /** Percent below the entry close, between zero and 100. */
  stop: number;
  /** Most sessions to hold; null holds until a level is reached. */
  limit: number | null;
}

export interface StopTrade {
  /** Index of the entry session in `StopTest.sessions`. */
  start: number;
  entry: TradingDate;
  price: number;
  /** Index of the exit session in `StopTest.sessions`. */
  end: number;
  exit: TradingDate;
  sessions: number;
  outcome: StopOutcome;
  /** Percent from the entry close to the exit price. */
  result: number;
  /** The session opened beyond the level, so the exit is at the open. */
  gap: boolean;
}

export interface StopTest {
  rule: StopRule;
  /** The finalized sessions used, oldest first. */
  sessions: { date: TradingDate; close: number }[];
  /** One trade per finished entry, in entry order. */
  trades: StopTrade[];
  /** Entries too recent to have reached a level or the holding limit. */
  open: number;
  counts: Record<StopOutcome, number>;
  /**
   * Share of trades that reached a level where the target came first, in
   * percent. A session that reached both counts against it: the order
   * within the session is not known, so the stop is assumed first.
   */
  hitRate: number | null;
  /** Gambler's ruin for a fair game: B / (A + B), in percent. */
  fair: number;
  /** Gambler's ruin with this history's daily drift and volatility. */
  drifted: number | null;
  /** Average result of the finished trades, in percent. */
  average: number;
  averageSessions: number;
  /** Average daily return over the history, in percent. */
  dailyDrift: number;
  /** About what drift alone gives over the average holding time (Wald). */
  driftAlone: number;
  /** Exits at an open beyond the stop. */
  stopGaps: number;
  worst: StopTrade;
  best: StopTrade;
  /** Trades one after another, each bought at the previous one's exit. */
  inTurn: {
    trades: number;
    targets: number;
    /** Percent, compounded. */
    growth: number;
    from: TradingDate;
    to: TradingDate;
  };
}

/** Below this many finished trades the results are too noisy to show. */
export const minimumTrades = 20;
export const holdingLimits: (number | null)[] = [null, 252, 63, 21];
export const targetRange = [0.5, 500] as const;
export const stopRange = [0.5, 95] as const;

export class StopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StopError';
  }
}

/** Gambler's ruin for a fair game: the break-even hit rate, in percent. */
export function fairHitRate(target: number, stop: number) {
  return (100 * stop) / (target + stop);
}

/**
 * Gambler's ruin with drift, for a log price that is Brownian motion with
 * this drift and variance per session. The target is ln(1 + A) above and the
 * stop −ln(1 − B) below; with no drift the answer is b / (a + b).
 * In percent.
 */
export function driftedHitRate(
  target: number,
  stop: number,
  drift: number,
  variance: number,
) {
  const a = Math.log(1 + target / 100);
  const b = -Math.log(1 - stop / 100);
  const k = (2 * drift) / variance;
  // Without a usable drift (or with one too small to matter) the walk is
  // symmetric; this also avoids 0 / 0.
  if (!Number.isFinite(k) || Math.abs(k * (a + b)) < 1e-9)
    return (100 * b) / (a + b);
  // P = (1 − e^{kb}) / (e^{−ka} − e^{kb}), written so neither power
  // overflows for a large k of either sign.
  const p =
    k > 0
      ? -Math.expm1(-k * b) / -Math.expm1(-k * (a + b))
      : (Math.expm1(k * b) * Math.exp(k * a)) / Math.expm1(k * (a + b));
  return 100 * Math.min(1, Math.max(0, p));
}

const valid = (value: number) => Number.isFinite(value) && value > 0;

/**
 * Finalized daily sessions with a usable close: provisional candles and any
 * session dated `today` or later are left out.
 */
function finished(candles: readonly Candle[], today: string) {
  return [...candles]
    .filter(
      (candle) =>
        !candle.incomplete && valid(candle.close) && candle.time < today,
    )
    .sort((a, b) => a.time.localeCompare(b.time));
}

/**
 * One trade bought at the close of `days[i]`. A session that opens beyond a
 * level exits at its open; otherwise a high at or above the target or a low
 * at or below the stop exits at that level, and a session that reaches both
 * is taken as the stop. Without either by the holding limit the trade exits
 * at that session's close. Null if the history ends first.
 */
export function tradeFrom(
  days: readonly Candle[],
  i: number,
  { target, stop, limit }: StopRule,
): StopTrade | null {
  const price = days[i]!.close;
  const up = price * (1 + target / 100);
  const down = price * (1 - stop / 100);
  const last =
    limit === null ? days.length - 1 : Math.min(days.length - 1, i + limit);
  for (let j = i + 1; j <= last; j++) {
    const day = days[j]!;
    // Highs and lows are widened to cover the open and close, in case the
    // source has them inconsistent.
    const opened = valid(day.open) ? day.open : null;
    const high = Math.max(
      valid(day.high) ? day.high : day.close,
      day.close,
      opened ?? day.close,
    );
    const low = Math.min(
      valid(day.low) ? day.low : day.close,
      day.close,
      opened ?? day.close,
    );
    const exit = (
      outcome: StopOutcome,
      value: number,
      gap = false,
    ): StopTrade => ({
      start: i,
      entry: days[i]!.time,
      price,
      end: j,
      exit: day.time,
      sessions: j - i,
      outcome,
      result: 100 * (value / price - 1),
      gap,
    });
    if (opened !== null && opened >= up) return exit('target', opened, true);
    if (opened !== null && opened <= down) return exit('stop', opened, true);
    if (high >= up && low <= down) return exit('both', down);
    if (high >= up) return exit('target', up);
    if (low <= down) return exit('stop', down);
    if (limit !== null && j === i + limit) return exit('timeout', day.close);
  }
  return null;
}

/**
 * Tests the rule from every finalized close (see `tradeFrom`). Entries that
 * run out of history before a level or the holding limit are left open.
 */
export function stopTest(
  candles: readonly Candle[],
  rule: StopRule,
  today: string,
): StopTest {
  const { target, stop, limit } = rule;
  if (
    !(target >= targetRange[0] && target <= targetRange[1]) ||
    !(stop >= stopRange[0] && stop <= stopRange[1])
  )
    throw new StopError(
      `Choose a target from ${targetRange[0]}% to ${targetRange[1]}% and a stop from ${stopRange[0]}% to ${stopRange[1]}%.`,
    );
  if (limit !== null && !(Number.isInteger(limit) && limit >= 1))
    throw new StopError(
      'The holding limit must be a whole number of sessions.',
    );
  const days = finished(candles, today);
  const n = days.length;
  const trades: StopTrade[] = [];
  let open = 0;
  for (let i = 0; i < n; i++) {
    const trade = tradeFrom(days, i, rule);
    if (trade) trades.push(trade);
    else open++;
  }
  if (trades.length < minimumTrades)
    throw new StopError(
      `This test needs at least ${minimumTrades} finished trades; this history gives ${trades.length}. Choose a longer history, levels closer to the price, or a holding limit.`,
    );

  const counts: Record<StopOutcome, number> = {
    target: 0,
    stop: 0,
    both: 0,
    timeout: 0,
  };
  let total = 0;
  let held = 0;
  let stopGaps = 0;
  let worst = trades[0]!;
  let best = trades[0]!;
  for (const trade of trades) {
    counts[trade.outcome]++;
    total += trade.result;
    held += trade.sessions;
    if (trade.gap && trade.outcome === 'stop') stopGaps++;
    if (trade.result < worst.result) worst = trade;
    if (trade.result > best.result) best = trade;
  }
  const reached = counts.target + counts.stop + counts.both;

  // Daily drift and volatility over the same sessions.
  const simple: number[] = [];
  const logs: number[] = [];
  for (let i = 1; i < n; i++) {
    const ratio = days[i]!.close / days[i - 1]!.close;
    simple.push(100 * (ratio - 1));
    logs.push(Math.log(ratio));
  }
  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const dailyDrift = mean(simple);
  const logMean = mean(logs);
  const logVariance =
    logs.reduce((sum, value) => sum + (value - logMean) ** 2, 0) /
    (logs.length - 1);
  const averageSessions = held / trades.length;

  // One trade at a time: the next one buys at the close it exited on.
  const byStart = new Map(trades.map((trade) => [trade.start, trade]));
  let turns = 0;
  let turnTargets = 0;
  let growth = 1;
  let at = 0;
  let to = days[0]!.time;
  for (let trade = byStart.get(at); trade; trade = byStart.get(at)) {
    turns++;
    if (trade.outcome === 'target') turnTargets++;
    growth *= 1 + trade.result / 100;
    to = trade.exit;
    at = trade.end;
  }

  return {
    rule: { ...rule },
    sessions: days.map((day) => ({ date: day.time, close: day.close })),
    trades,
    open,
    counts,
    hitRate: reached ? (100 * counts.target) / reached : null,
    fair: fairHitRate(target, stop),
    drifted:
      logVariance > 0
        ? driftedHitRate(target, stop, logMean, logVariance)
        : null,
    average: total / trades.length,
    averageSessions,
    dailyDrift,
    driftAlone: dailyDrift * averageSessions,
    stopGaps,
    worst,
    best,
    inTurn: {
      trades: turns,
      targets: turnTargets,
      growth: 100 * (growth - 1),
      from: days[0]!.time,
      to,
    },
  };
}
