import type { TradingDate } from '../data/types';
import type { CloseSeries } from '../correlation/history';

/*
 * Pair check: whether two stocks' prices are tied together (cointegrated),
 * how fast the gap between them has closed, and how wide it is now.
 *
 * - Hedge ratio: least squares of ln A on ln B over the shared sessions,
 *   ln A = α + β ln B + e. The residual e is the gap, the spread.
 * - Engle–Granger: an augmented Dickey–Fuller test on the spread, with no
 *   constant and its lags chosen by AIC up to 12·(n/100)^¼, judged against
 *   MacKinnon's (2010) critical values for two series with a constant.
 * - Half-life: the spread as an Ornstein–Uhlenbeck process in discrete time,
 *   Δe = c + b·e(t−1); the gap halves in −ln 2 / ln(1 + b) sessions.
 * - A Kalman filter lets the hedge ratio drift, to show whether one fixed
 *   ratio described the whole period.
 */

export class PairError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PairError';
  }
}

/** Fewer shared sessions than this and the test says too little. */
export const minimumSessions = 120;

export interface Fit {
  coefficients: number[];
  standardErrors: number[];
  /** Covariance matrix of the coefficients, σ²(XᵀX)⁻¹. */
  covariance: number[][];
  residuals: number[];
  /** Sum of squared residuals. */
  ssr: number;
}

/**
 * Ordinary least squares through the normal equations. Each row holds the
 * regressors of one observation (add a 1 for a constant).
 */
export function leastSquares(rows: readonly number[][], y: readonly number[]) {
  const n = rows.length;
  const k = rows[0]?.length ?? 0;
  if (n !== y.length || n <= k || k === 0)
    throw new PairError('Too few observations for the regression.');
  const xtx = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);
  for (let i = 0; i < n; i++) {
    const row = rows[i]!;
    for (let a = 0; a < k; a++) {
      xty[a]! += row[a]! * y[i]!;
      for (let b = a; b < k; b++) xtx[a]![b]! += row[a]! * row[b]!;
    }
  }
  for (let a = 0; a < k; a++)
    for (let b = 0; b < a; b++) xtx[a]![b] = xtx[b]![a]!;
  const inverse = invert(xtx);
  const coefficients = inverse.map((row) =>
    row.reduce((sum, value, b) => sum + value * xty[b]!, 0),
  );
  const residuals = rows.map(
    (row, i) =>
      y[i]! - row.reduce((sum, value, a) => sum + value * coefficients[a]!, 0),
  );
  const ssr = residuals.reduce((sum, value) => sum + value * value, 0);
  const variance = ssr / (n - k);
  return {
    coefficients,
    standardErrors: inverse.map((row, a) => Math.sqrt(variance * row[a]!)),
    covariance: inverse.map((row) => row.map((value) => variance * value)),
    residuals,
    ssr,
  } satisfies Fit;
}

/** Gauss–Jordan inverse with partial pivoting. */
function invert(matrix: readonly number[][]) {
  const k = matrix.length;
  const work = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: k }, (_, j) => (i === j ? 1 : 0)),
  ]);
  const scale = Math.max(...matrix.map((row, i) => Math.abs(row[i]!)), 1e-300);
  for (let column = 0; column < k; column++) {
    let pivot = column;
    for (let row = column + 1; row < k; row++)
      if (Math.abs(work[row]![column]!) > Math.abs(work[pivot]![column]!))
        pivot = row;
    if (Math.abs(work[pivot]![column]!) <= scale * 1e-13)
      throw new PairError(
        'The prices do not vary enough to fit a hedge ratio.',
      );
    [work[column], work[pivot]] = [work[pivot]!, work[column]!];
    const lead = work[column]!;
    const divisor = lead[column]!;
    for (let j = 0; j < 2 * k; j++) lead[j]! /= divisor;
    for (let row = 0; row < k; row++) {
      if (row === column) continue;
      const factor = work[row]![column]!;
      if (factor === 0) continue;
      for (let j = 0; j < 2 * k; j++) work[row]![j]! -= factor * lead[j]!;
    }
  }
  return work.map((row) => row.slice(k));
}

export type Level = '1%' | '5%' | '10%';
export const levels: Level[] = ['1%', '5%', '10%'];

/**
 * MacKinnon (2010), Table 1: the Engle–Granger test for two series with a
 * constant, as τ∞ + β₁/T + β₂/T².
 */
const criticalSurface: Record<Level, [number, number, number]> = {
  '1%': [-3.89644, -10.9519, -33.527],
  '5%': [-3.33613, -6.1101, -6.823],
  '10%': [-3.04445, -4.2412, -2.72],
};
export function criticalValues(observations: number): Record<Level, number> {
  const t = observations;
  const value = ([infinity, first, second]: [number, number, number]) =>
    infinity + first / t + second / (t * t);
  return {
    '1%': value(criticalSurface['1%']),
    '5%': value(criticalSurface['5%']),
    '10%': value(criticalSurface['10%']),
  };
}

export interface UnitRootTest {
  /** The t-statistic of γ in Δe = γ·e(t−1) + Σ φ·Δe(t−j). */
  statistic: number;
  lags: number;
  /** Observations in the final test regression. */
  observations: number;
  critical: Record<Level, number>;
  /** The strictest level the statistic passes, or null for none. */
  level: Level | null;
}

/** The ADF regression of Δe on e(t−1) and `lags` lagged changes, no constant. */
function adfRows(series: readonly number[], lags: number, start: number) {
  const diff = series.slice(1).map((value, i) => value - series[i]!);
  const rows: number[][] = [];
  const y: number[] = [];
  // diff[t] = e[t+1] − e[t]; it needs diff[t−1..t−lags] and e[t].
  for (let t = start; t < diff.length; t++) {
    const row = [series[t]!];
    for (let j = 1; j <= lags; j++) row.push(diff[t - j]!);
    rows.push(row);
    y.push(diff[t]!);
  }
  return { rows, y };
}

/**
 * The Engle–Granger second step: an augmented Dickey–Fuller test on the
 * residuals of the hedge regression, with lags chosen by AIC over one common
 * sample and the chosen regression then run on every usable session.
 * The critical values use one fewer than the sessions, as statsmodels does.
 */
export function engleGranger(spread: readonly number[]): UnitRootTest {
  const n = spread.length;
  const maxLag = Math.min(
    Math.ceil(12 * Math.pow(n / 100, 1 / 4)),
    Math.floor(n / 2) - 1,
  );
  let best = 0;
  let bestAic = Infinity;
  for (let lags = 0; lags <= maxLag; lags++) {
    const { rows, y } = adfRows(spread, lags, maxLag);
    const fit = leastSquares(rows, y);
    const aic = rows.length * Math.log(fit.ssr / rows.length) + 2 * (lags + 1);
    if (aic < bestAic - 1e-12) {
      bestAic = aic;
      best = lags;
    }
  }
  const { rows, y } = adfRows(spread, best, best);
  const fit = leastSquares(rows, y);
  const statistic = fit.coefficients[0]! / fit.standardErrors[0]!;
  const critical = criticalValues(n - 1);
  return {
    statistic,
    lags: best,
    observations: rows.length,
    critical,
    level: levels.find((level) => statistic < critical[level]) ?? null,
  };
}

export interface HalfLife {
  /** b in Δe = c + b·e(t−1). */
  slope: number;
  /** Sessions for the gap to halve; null when it does not come back. */
  sessions: number | null;
}

export function halfLife(spread: readonly number[]): HalfLife {
  const fit = leastSquares(
    spread.slice(0, -1).map((value) => [1, value]),
    spread.slice(1).map((value, i) => value - spread[i]!),
  );
  const slope = fit.coefficients[1]!;
  return {
    slope,
    sessions: slope < 0 && slope > -1 ? -Math.LN2 / Math.log(1 + slope) : null,
  };
}

/** Sessions used to start the Kalman filter with a fixed fit. */
export const kalmanStart = 60;
/** How freely the Kalman hedge ratio may move each session. */
export const kalmanDelta = 1e-4;

export interface RatioPoint {
  date: TradingDate;
  ratio: number;
}

/**
 * A hedge ratio and level that may drift as random walks, observed through
 * ln A = α(t) + β(t)·(ln B − ln B₀) + ε. It starts from a least-squares fit of
 * the first sessions, whose residual variance also sets ε's; each later
 * session updates the estimate from that day's prices only.
 */
export function kalmanRatios(
  dates: readonly TradingDate[],
  logA: readonly number[],
  logB: readonly number[],
): RatioPoint[] {
  if (logA.length <= kalmanStart + 1) return [];
  const origin = logB[0]!;
  const x = logB.map((value) => value - origin);
  const opening = leastSquares(
    x.slice(0, kalmanStart).map((value) => [value, 1]),
    logA.slice(0, kalmanStart),
  );
  let beta = opening.coefficients[0]!;
  let alpha = opening.coefficients[1]!;
  const noise = Math.max(opening.ssr / (kalmanStart - 2), 1e-10);
  // Covariance of (β, α): the opening fit's, so the start is not overconfident.
  // x is measured from the first session, not the opening average, so β and
  // α are correlated and the cross term matters.
  let p11 = opening.covariance[0]![0]!;
  let p22 = opening.covariance[1]![1]!;
  let p12 = opening.covariance[0]![1]!;
  const drift = kalmanDelta / (1 - kalmanDelta);
  const points: RatioPoint[] = [];
  for (let t = kalmanStart; t < logA.length; t++) {
    const r11 = p11 + drift,
      r22 = p22 + drift,
      r12 = p12;
    const h = x[t]!;
    const forecast = beta * h + alpha;
    const q = h * h * r11 + 2 * h * r12 + r22 + noise;
    const error = logA[t]! - forecast;
    const k1 = (r11 * h + r12) / q;
    const k2 = (r12 * h + r22) / q;
    beta += k1 * error;
    alpha += k2 * error;
    // P = R − K·x·R, with x = (h, 1).
    const xr1 = h * r11 + r12;
    const xr2 = h * r12 + r22;
    p11 = r11 - k1 * xr1;
    p12 = r12 - k1 * xr2;
    p22 = r22 - k2 * xr2;
    points.push({ date: dates[t]!, ratio: beta });
  }
  return points;
}

export interface SpreadPoint {
  date: TradingDate;
  /** ln A − α − β ln B. */
  value: number;
  /** In standard deviations of the spread from its average. */
  z: number;
}

export interface PairFit {
  sessions: number;
  from: TradingDate;
  to: TradingDate;
  /** β: a 1% move in B went with about β% in A. */
  ratio: number;
  intercept: number;
  /** Share of ln A's variation the fit explains. */
  rSquared: number;
  test: UnitRootTest;
}

export interface PairCheck extends PairFit {
  symbols: [string, string];
  dates: TradingDate[];
  closes: [number[], number[]];
  spread: SpreadPoint[];
  /** Standard deviation of the spread, in log points. */
  spreadDeviation: number;
  halfLife: HalfLife;
  /** The spread's z-score on the last shared session. */
  zNow: number;
  /** Share of sessions with the gap at least as wide as now. */
  asWide: number;
  /** Times the gap crossed its average. */
  crossings: number;
  /** Correlation of the two stocks' daily log returns. */
  returnCorrelation: number | null;
  /** The same test run separately on each half of the period. */
  halves: [PairFit, PairFit];
  ratios: RatioPoint[];
}

/** Sessions both stocks traded, oldest first. */
export function sharedSessions(a: CloseSeries, b: CloseSeries) {
  return [...a.closes.keys()].filter((date) => b.closes.has(date)).sort();
}

function fitPair(
  dates: readonly TradingDate[],
  logA: readonly number[],
  logB: readonly number[],
): PairFit & { residuals: number[] } {
  const fit = leastSquares(
    logB.map((value) => [1, value]),
    logA,
  );
  const mean = logA.reduce((sum, value) => sum + value, 0) / logA.length;
  const total = logA.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return {
    sessions: dates.length,
    from: dates[0]!,
    to: dates.at(-1)!,
    ratio: fit.coefficients[1]!,
    intercept: fit.coefficients[0]!,
    rSquared: total > 0 ? 1 - fit.ssr / total : 0,
    test: engleGranger(fit.residuals),
    residuals: fit.residuals,
  };
}

function withoutResiduals(fit: PairFit & { residuals: number[] }): PairFit {
  return {
    sessions: fit.sessions,
    from: fit.from,
    to: fit.to,
    ratio: fit.ratio,
    intercept: fit.intercept,
    rSquared: fit.rSquared,
    test: fit.test,
  };
}

function correlation(x: readonly number[], y: readonly number[]) {
  const mx = x.reduce((sum, value) => sum + value, 0) / x.length;
  const my = y.reduce((sum, value) => sum + value, 0) / y.length;
  let sxy = 0,
    sxx = 0,
    syy = 0;
  x.forEach((value, i) => {
    sxy += (value - mx) * (y[i]! - my);
    sxx += (value - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  });
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** The whole check for stock A against stock B over their shared sessions. */
export function pairCheck(a: CloseSeries, b: CloseSeries): PairCheck {
  if (a.symbol === b.symbol)
    throw new PairError('Choose two different stocks.');
  const dates = sharedSessions(a, b);
  if (dates.length < minimumSessions)
    throw new PairError(
      `${a.symbol} and ${b.symbol} share only ${dates.length} trading sessions in this history; at least ${minimumSessions} are needed. Choose a longer history or another pair.`,
    );
  const closesA = dates.map((date) => a.closes.get(date)!);
  const closesB = dates.map((date) => b.closes.get(date)!);
  const logA = closesA.map(Math.log);
  const logB = closesB.map(Math.log);
  const whole = fitPair(dates, logA, logB);
  const residuals = whole.residuals;
  const mean = residuals.reduce((sum, value) => sum + value, 0) / dates.length;
  const deviation = Math.sqrt(
    residuals.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      (dates.length - 1),
  );
  if (!(deviation > 0))
    throw new PairError('The prices do not vary enough to fit a hedge ratio.');
  const spread = residuals.map((value, i) => ({
    date: dates[i]!,
    value,
    z: (value - mean) / deviation,
  }));
  const zNow = spread.at(-1)!.z;
  let crossings = 0;
  for (let i = 1; i < spread.length; i++)
    if (Math.sign(spread[i]!.z) * Math.sign(spread[i - 1]!.z) < 0) crossings++;
  const middle = Math.floor(dates.length / 2);
  const half = (from: number, to: number) =>
    withoutResiduals(
      fitPair(
        dates.slice(from, to),
        logA.slice(from, to),
        logB.slice(from, to),
      ),
    );
  const returnsA = logA.slice(1).map((value, i) => value - logA[i]!);
  const returnsB = logB.slice(1).map((value, i) => value - logB[i]!);
  return {
    ...withoutResiduals(whole),
    symbols: [a.symbol, b.symbol],
    dates,
    closes: [closesA, closesB],
    spread,
    spreadDeviation: deviation,
    halfLife: halfLife(residuals),
    zNow,
    asWide:
      spread.filter((point) => Math.abs(point.z) >= Math.abs(zNow) - 1e-12)
        .length / spread.length,
    crossings,
    returnCorrelation: correlation(returnsA, returnsB),
    halves: [half(0, middle), half(middle, dates.length)],
    ratios: kalmanRatios(dates, logA, logB),
  };
}

/** Which stock is high against the other when the gap is `z`. */
export function gapWords([a, b]: readonly [string, string], z: number) {
  if (Math.abs(z) < 0.25) return `${a} and ${b} near their usual gap`;
  return z > 0 ? `${a} high against ${b}` : `${a} low against ${b}`;
}

/** A z-score as "+1.4σ", "−0.7σ" or "0.0σ". */
export function formatSigma(z: number) {
  const rounded = Math.round(z * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toFixed(1)}σ`;
}
