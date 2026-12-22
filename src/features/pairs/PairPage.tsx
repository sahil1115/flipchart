import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { formatAddress, sameView } from '../../app/address';
import type { Address } from '../../app/address';
import { GlassPanel } from '../../components/GlassPanel';
import { groupFailures, loadCloses } from '../../correlation/history';
import { markets, parseTickers } from '../../correlation/markets';
import type { Market } from '../../correlation/markets';
import type { Listing } from '../../data/types';
import { downloadText, spreadsheetText } from '../../import-export/export';
import {
  formatSigma,
  gapWords,
  kalmanDelta,
  kalmanStart,
  levels,
  minimumSessions,
  pairCheck,
  PairError,
} from '../../pairs/pairs';
import type { Level, PairCheck, PairFit } from '../../pairs/pairs';
import { requireOnline } from '../../pwa/network';
import { ProviderError } from '../../providers/types';
import {
  yahooListing,
  yahooMarketIds,
  yahooMarketOf,
  yahooMarkets,
} from '../../providers/yahoo-finance';
import type { YahooMarket } from '../../providers/yahoo-finance';
import { formatNumber } from '../../quant/quant';
import {
  hostedPreview,
  loadNote,
  usePreviewStart,
  yahooBadge,
} from '../../sample/preview';
import { shortDate } from '../quant/chart-kit';
import { Card, Facts } from '../quant/QuantCard';
import { RatioChart, SpreadChart } from './PairCharts';

type Country = YahooMarket;
type Years = 1 | 2 | 3;
interface Pair {
  country: Country;
  first: string;
  second: string;
}

/** Well-known pairs from the same industry, per market. */
const pairIdeas: Record<Country, [string, string][]> = {
  india: [
    ['HDFCBANK', 'ICICIBANK'],
    ['TCS', 'INFY'],
    ['BAJFINANCE', 'BAJAJFINSV'],
  ],
  us: [
    ['KO', 'PEP'],
    ['V', 'MA'],
    ['XOM', 'CVX'],
    ['HD', 'LOW'],
  ],
  uk: [
    ['SHEL', 'BP'],
    ['HSBA', 'BARC'],
    ['LLOY', 'NWG'],
  ],
  hk: [
    ['0939', '1398'],
    ['0005', '2888'],
    ['0700', '9988'],
  ],
  japan: [
    ['8306', '8316'],
    ['7203', '7267'],
  ],
};
const savedPairLimit = 6;

/** Any market list for the country: only its Yahoo rules are used here. */
const marketFor = (country: Country): Market =>
  markets.find((market) => market.yahoo === country)!;

/** Pairs of saved stocks from the same market, in saved order. */
function savedPairs(saved: readonly Listing[]): Pair[] {
  const byMarket = new Map<Country, string[]>();
  for (const listing of saved) {
    const country = yahooMarketOf(listing.symbol);
    const ticker = yahooMarkets[country].normalize(listing.symbol);
    const list = byMarket.get(country) ?? [];
    if (!list.includes(ticker)) list.push(ticker);
    byMarket.set(country, list);
  }
  const pairs: Pair[] = [];
  for (const [country, tickers] of byMarket)
    tickers.forEach((first, i) =>
      tickers
        .slice(i + 1)
        .forEach((second) => pairs.push({ country, first, second })),
    );
  return pairs.slice(0, savedPairLimit);
}

const share = (value: number) => `${Math.round(value * 100)}%`;
const statistic = (value: number) =>
  `${value < 0 ? '−' : ''}${formatNumber(Math.abs(value))}`;
const yearsText = (years: Years) => (years === 1 ? 'year' : `${years} years`);

function verdictOf(level: Level | null) {
  return level === '1%' || level === '5%'
    ? 'Tied together'
    : level === '10%'
      ? 'Loosely tied'
      : 'Not tied';
}
const tied = (fit: PairFit) =>
  fit.test.level === '1%' || fit.test.level === '5%';

function halfLifeText(sessions: number | null) {
  if (sessions === null) return 'Does not come back';
  if (sessions > 250) return 'Over a year';
  const days = Math.max(1, Math.round(sessions));
  return `${days} trading ${days === 1 ? 'day' : 'days'}`;
}
/** Trading days as calendar weeks or months, for a sense of scale. */
function halfLifeScale(sessions: number) {
  const weeks = sessions / 5;
  if (weeks < 1.5) return 'about a week';
  if (weeks < 9) return `about ${Math.round(weeks)} weeks`;
  const months = sessions / 21;
  return `about ${Math.round(months)} months`;
}

/** The pair an address names, as this page's own country and tickers. */
function pairOf(stocks: readonly string[]): Pair | null {
  const [first, second] = stocks;
  if (!first || !second) return null;
  const country = yahooMarketOf(first);
  const ticker = (symbol: string) =>
    symbol.slice(0, symbol.length - yahooMarkets[country].suffix.length);
  return { country, first: ticker(first), second: ticker(second) };
}
const pairAddress = (
  country: Country,
  tickers: readonly string[],
  years: Years,
): Address => ({
  page: 'pairs',
  stocks: tickers.map((ticker) => yahooListing(ticker, country).symbol),
  years,
});
const defaultYears: Years = 2;
const yearsOf = (asked: Address | null): Years =>
  ([1, 2, 3] as const).find((years) => years === asked?.years) ?? defaultYears;

type Loaded = PairCheck & { country: Country; years: Years; generatedAt: Date };

/**
 * Pair check: whether two stocks from one market have moved as a pair, how
 * fast the gap between them closed, how wide it is now, and whether the
 * hedge ratio and the tie held over the whole period.
 */
export function PairPage({
  onBack,
  saved = [],
  asked = null,
  onChecked,
  onKept,
}: {
  onBack: () => void;
  /** Saved Yahoo stocks, offered as ready-made pairs. */
  saved?: readonly Listing[];
  /** The pair in the page's address: checked unless it is already shown. */
  asked?: Address | null;
  /** A pair was checked; this is its address. */
  onChecked?: (address: Address) => void;
  /** Checking `asked` failed and the pair before it is still shown. */
  onKept?: () => void;
}) {
  const yourPairs = useMemo(() => savedPairs(saved), [saved]);
  const [start] = useState<Pair>(
    () =>
      pairOf(asked?.stocks ?? []) ??
      yourPairs[0] ?? {
        country: 'india',
        first: pairIdeas.india[0]![0],
        second: pairIdeas.india[0]![1],
      },
  );
  const [country, setCountry] = useState<Country>(start.country);
  const [first, setFirst] = useState(start.first);
  const [second, setSecond] = useState(start.second);
  const [years, setYears] = useState<Years>(() => yearsOf(asked));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Loaded | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  /** Loads and checks a pair; true when that failed. */
  async function check(
    pair: Pair = { country, first, second },
    span: Years = years,
  ): Promise<boolean> {
    const market = marketFor(pair.country);
    setError('');
    const parsed = [pair.first, pair.second].map((text) =>
      parseTickers(market, text),
    );
    const invalid = parsed.flatMap((item) => item.invalid);
    const tickers = parsed.map((item) => item.tickers[0]);
    if (invalid.length || tickers.some((ticker) => !ticker)) {
      setError(
        invalid.length
          ? `Not a valid ${market.tickerNoun.replace(/s$/, '')}: ${invalid.join(', ')}.`
          : 'Enter a ticker for both stocks.',
      );
      return true;
    }
    if (parsed.some((item) => item.tickers.length > 1)) {
      setError('Enter one ticker in each box.');
      return true;
    }
    const [a, b] = tickers as [string, string];
    if (a === b) {
      setError('Choose two different stocks.');
      return true;
    }
    try {
      requireOnline();
    } catch (offline) {
      setError(offline instanceof Error ? offline.message : 'You are offline.');
      return true;
    }
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setBusy(true);
    setStatus(`Loading ${a} and ${b}…`);
    try {
      const loaded = await loadCloses(
        market,
        [a, b],
        current.signal,
        (done, total) => setStatus(`Loaded ${done} of ${total} stocks…`),
        // A few extra days so the first year starts on a full session.
        { lookback: span * 366 + 7 },
      );
      if (loaded.failures.length) {
        setStatus('');
        setError(
          `Not loaded: ${groupFailures(loaded.failures)}.${result ? ' The previous check is still shown.' : ''}`,
        );
        return true;
      }
      const checked = pairCheck(loaded.series[0]!, loaded.series[1]!);
      setResult({
        ...checked,
        country: pair.country,
        years: span,
        generatedAt: new Date(),
      });
      onChecked?.(pairAddress(pair.country, checked.symbols, span));
      setStatus(
        `Checked ${a} against ${b} over ${checked.sessions.toLocaleString('en-US')} shared sessions, ${checked.from} – ${checked.to}.`,
      );
      return false;
    } catch (failure) {
      if (failure instanceof ProviderError && failure.category === 'cancelled')
        return false;
      setStatus('');
      setError(
        failure instanceof PairError || failure instanceof ProviderError
          ? failure.message
          : 'The pair could not be checked.',
      );
      return true;
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  /** Checks the pair the address names, unless it is the one shown. */
  const openAsked = useEffectEvent(async () => {
    const pair = pairOf(asked?.stocks ?? []);
    if (!asked || !pair) return;
    if (
      result &&
      sameView(pairAddress(result.country, result.symbols, result.years), asked)
    )
      return;
    const span = yearsOf(asked);
    setCountry(pair.country);
    setFirst(pair.first);
    setSecond(pair.second);
    setYears(span);
    if ((await check(pair, span)) && result) onKept?.();
  });
  const askedKey = asked && formatAddress(asked);
  useEffect(() => {
    if (!askedKey) return;
    const timer = setTimeout(() => void openAsked(), 0);
    return () => clearTimeout(timer);
  }, [askedKey]);
  // The preview opens on its default pair rather than an empty form.
  usePreviewStart(() => {
    if (!asked) void check();
  });

  function choose(pair: Pair) {
    setCountry(pair.country);
    setFirst(pair.first);
    setSecond(pair.second);
    void check(pair);
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setStatus(
      result
        ? 'Request cancelled. The previous check is still shown.'
        : 'Request cancelled.',
    );
  }

  function exportCsv() {
    if (!result) return;
    const [a, b] = result.symbols;
    const ratioByDate = new Map(
      result.ratios.map((point) => [point.date, point.ratio]),
    );
    const round = (value: number | undefined, digits = 6) =>
      value === undefined ? '' : Number(value.toFixed(digits));
    const csv = Papa.unparse(
      {
        fields: [
          'Date',
          `${spreadsheetText(a)} close`,
          `${spreadsheetText(b)} close`,
          'Gap (log)',
          'Gap (σ)',
          'Hedge ratio (Kalman)',
        ],
        data: result.spread.map((point, i) => [
          point.date,
          result.closes[0][i],
          result.closes[1][i],
          round(point.value),
          round(point.z, 4),
          round(ratioByDate.get(point.date), 4),
        ]),
      },
      { newline: '\r\n' },
    );
    downloadText(
      csv,
      `flipchart-pair-${a}-${b}-${result.to}.csv`,
      'text/csv;charset=utf-8',
    );
  }

  const ideas = pairIdeas[country];
  return (
    <GlassPanel className="pair-page" aria-labelledby="pair-title">
      <div className="panel-heading">
        <div>
          <span className="badge">{yahooBadge}</span>
          <h2 id="pair-title">Pair check</h2>
          <p className="small">
            Do two stocks move as a pair? Whether the gap between them keeps
            coming back, how fast it closes, how wide it is today, and whether
            that held all along.{' '}
            {hostedPreview
              ? loadNote
              : 'Data is fetched only when you check a pair or open its address, and is kept for this session.'}
          </p>
        </div>
        <button onClick={onBack}>Back to chart</button>
      </div>
      <form
        className="correlation-controls pair-controls"
        onSubmit={(event) => {
          event.preventDefault();
          void check();
        }}
      >
        <label>
          Country
          <select
            aria-label="Country"
            value={country}
            onChange={(event) => {
              const next = event.target.value as Country;
              setCountry(next);
              setFirst(pairIdeas[next][0]![0]);
              setSecond(pairIdeas[next][0]![1]);
            }}
          >
            {yahooMarketIds.map((id) => (
              <option key={id} value={id}>
                {yahooMarkets[id].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          First stock
          <input
            aria-label="First stock"
            value={first}
            maxLength={20}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setFirst(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="pair-swap"
          aria-label="Swap the two stocks"
          title="Swap the two stocks"
          onClick={() => {
            setFirst(second);
            setSecond(first);
          }}
        >
          ⇄
        </button>
        <label>
          Second stock
          <input
            aria-label="Second stock"
            value={second}
            maxLength={20}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setSecond(event.target.value)}
          />
        </label>
        <fieldset>
          <legend>History</legend>
          <div className="segmented">
            {([1, 2, 3] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={years === value}
                onClick={() => setYears(value)}
              >
                {value} {value === 1 ? 'year' : 'years'}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="provider-actions">
          <button className="primary" type="submit" disabled={busy}>
            Check the pair
          </button>
          {busy && (
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          )}
        </div>
      </form>
      <div className="pair-ideas">
        {yourPairs.length > 0 && (
          <div className="saved-chips" role="group" aria-label="Your stocks">
            <span className="small">Your stocks:</span>
            {yourPairs.map((pair) => (
              <button
                key={`${pair.country}:${pair.first}:${pair.second}`}
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => choose(pair)}
              >
                {pair.first} · {pair.second}
              </button>
            ))}
          </div>
        )}
        <div className="saved-chips" role="group" aria-label="Pair ideas">
          <span className="small">Same-industry ideas:</span>
          {ideas.map(([a, b]) => (
            <button
              key={`${a}:${b}`}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => choose({ country, first: a, second: b })}
            >
              {a} · {b}
            </button>
          ))}
        </div>
      </div>
      <p className="small">
        Enter {yahooMarkets[country].tickerNoun} for two stocks from the same
        market, ideally the same industry. The order matters a little: the first
        is fitted against the second, so swap them to check the other way. At
        least {minimumSessions} sessions both stocks traded are needed.
      </p>
      {status && (
        <p className="small" role="status">
          {status}
        </p>
      )}
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}
      {result && <PairResult result={result} onCsv={exportCsv} />}
    </GlassPanel>
  );
}

function PairResult({ result, onCsv }: { result: Loaded; onCsv: () => void }) {
  const [a, b] = result.symbols;
  const { test, halfLife } = result;
  const verdict = verdictOf(test.level);
  const isTied = tied(result);
  const heldBoth = result.halves.every(tied);
  const heldNeither = result.halves.every((half) => !tied(half));
  const ratios = result.ratios.map((point) => point.ratio);
  const typicalGap = (Math.exp(result.spreadDeviation) - 1) * 100;
  const period = `${shortDate(result.from)} – ${shortDate(result.to)}`;
  const summary = isTied
    ? `${a} and ${b} moved as a pair over the last ${yearsText(result.years)}: the gap between them kept coming back${halfLife.sessions === null ? '' : halfLife.sessions > 250 ? ', though slowly, over more than a year' : `, closing halfway in about ${halfLifeText(halfLife.sessions)}`}.`
    : test.level === '10%'
      ? `There is some sign that the gap between ${a} and ${b} comes back, but not enough to rely on.`
      : `No evidence that the gap between ${a} and ${b} comes back. They can drift apart and stay apart${result.returnCorrelation !== null && result.returnCorrelation > 0.5 ? `, even with day-to-day moves this correlated (${formatNumber(result.returnCorrelation)})` : ''}.`;
  const today = `Today the gap is ${formatSigma(result.zNow)}, ${gapWords(result.symbols, result.zNow)}; it was at least this wide on ${share(result.asWide)} of sessions.`;
  const stability = isTied
    ? heldBoth
      ? 'The tie held in both halves of the period.'
      : 'The tie did not hold in both halves of the period, so treat it with care.'
    : heldNeither
      ? ''
      : 'One half of the period shows a tie the whole period does not.';
  return (
    <section className="pair-result" aria-label="Pair check result">
      <div className="pair-verdict" data-testid="pair-verdict">
        <p
          className={`pair-verdict-tag ${isTied ? 'tied' : test.level ? 'loose' : 'apart'}`}
        >
          {verdict}
        </p>
        <p className="pair-verdict-text">
          {summary} {isTied && today} {stability}
        </p>
        <p className="small">
          {a} against {b} · {result.sessions.toLocaleString('en-US')} sessions
          both traded, {period} · closes as supplied, dividends not included
        </p>
      </div>
      <div className="quant-grid" data-testid="pair-grid">
        <Card
          id="pair-gap"
          tag="Spread · z-score"
          title="The gap between them, today and before"
          formula={
            <>
              <i>z</i> = (<i>e</i> − <i>ē</i>) / σ<sub>e</sub>, <i>e</i> = ln{' '}
              {a} − α − β·ln {b}
            </>
          }
          wide
        >
          <p className="quant-figure">
            {formatSigma(result.zNow)}
            <span> {gapWords(result.symbols, result.zNow)}</span>
          </p>
          <SpreadChart check={result} />
          <Facts
            rows={[
              ['As wide or wider', `${share(result.asWide)} of sessions`],
              ['Crossed its average', `${result.crossings} times`],
              ['Typical gap (1σ)', `about ${formatNumber(typicalGap, 1)}%`],
            ]}
          />
          <p className="quant-explain">
            {isTied
              ? `The gap is how far ${a} sits above or below where ${b} would put it. For a tied pair it keeps returning to zero, so a wide gap has tended to narrow, though not on any timetable.`
              : `Without a tie the gap has no pull back to zero: a wide gap can stay wide or widen, so it says nothing about what comes next.`}
          </p>
        </Card>
        <Card
          id="pair-tie"
          tag="Engle–Granger"
          title="Are they tied together?"
          formula={
            <>
              Δ<i>e</i>
              <sub>t</sub> = γ·<i>e</i>
              <sub>t−1</sub> + Σ φ·Δ<i>e</i>
              <sub>t−j</sub>
            </>
          }
        >
          <p className="quant-figure">
            {verdict}
            <span>
              {' '}
              {test.level
                ? `passes at the ${test.level} level`
                : 'passes at no usual level'}
            </span>
          </p>
          <Facts
            rows={[
              ['Test statistic', statistic(test.statistic)],
              ...levels.map((level): [string, string] => [
                `Needed for ${level}`,
                `below ${statistic(test.critical[level])}`,
              ]),
              ['Lagged changes (AIC)', `${test.lags}`],
            ]}
          />
          <p className="quant-explain">
            The test asks whether the gap pulls back toward zero more than
            chance would. The further below zero the statistic, the stronger the
            pull; a pair is called tied when it beats the 5% value.
          </p>
        </Card>
        <Card
          id="pair-halflife"
          tag="Ornstein–Uhlenbeck"
          title="How fast the gap closes"
          formula={
            <>
              Δ<i>e</i> = <i>c</i> + <i>b</i>·<i>e</i>
              <sub>t−1</sub>, half-life = −ln 2 / ln(1 + <i>b</i>)
            </>
          }
        >
          <p className="quant-figure">
            {halfLifeText(halfLife.sessions)}
            {halfLife.sessions !== null && halfLife.sessions <= 250 && (
              <span> {halfLifeScale(halfLife.sessions)}</span>
            )}
          </p>
          <Facts
            rows={[
              ['Pull back each session (b)', formatNumber(halfLife.slope, 4)],
              [
                'Gap left after 20 sessions',
                halfLife.sessions === null
                  ? '—'
                  : share((1 + halfLife.slope) ** 20),
              ],
            ]}
          />
          <p className="quant-explain">
            {isTied
              ? 'The half-life is how long the gap has taken, on average, to shrink by half. It is an average: single gaps have closed much faster or much slower.'
              : 'Every gap estimate shrinks a little by chance, so without a tie this figure is not reliable.'}
          </p>
        </Card>
        <Card
          id="pair-halves"
          tag="Stability"
          title="Did it hold all along?"
          formula={<>each half of the period, fitted on its own</>}
        >
          <Facts
            rows={result.halves.map((half, i): [string, string] => [
              `${i ? 'Second' : 'First'} half, ${shortDate(half.from, false)} – ${shortDate(half.to, false)}`,
              `${verdictOf(half.test.level)}, β ${formatNumber(half.ratio)}`,
            ])}
          />
          <p className="quant-explain">
            Ties break: a merger, a new business line or a change of regulation
            can end one. A pair tied in only one half is weaker evidence than
            one tied in both.
          </p>
        </Card>
        <Card
          id="pair-ratio"
          tag="Hedge ratio · Kalman filter"
          title={`How much ${b} matches ${a}`}
          formula={
            <>
              ln {a} = α + β·ln {b}
            </>
          }
          wide
        >
          <p className="quant-figure">
            β = {formatNumber(result.ratio)}
            <span>
              {' '}
              a 1% move in {b} went with about {formatNumber(result.ratio)}% in{' '}
              {a}
            </span>
          </p>
          {result.ratios.length > 1 && <RatioChart check={result} />}
          <Facts
            rows={[
              ['Fit of the prices (R²)', formatNumber(result.rSquared)],
              [
                'Correlation of daily returns',
                result.returnCorrelation === null
                  ? '—'
                  : formatNumber(result.returnCorrelation),
              ],
              ...(ratios.length
                ? [
                    [
                      'Hedge ratio range, session by session',
                      `${formatNumber(Math.min(...ratios))} to ${formatNumber(Math.max(...ratios))}`,
                    ] as [string, string],
                  ]
                : []),
            ]}
          />
          <p className="quant-explain">
            The line lets the ratio drift a little each session (a Kalman filter
            started on the first {kalmanStart} sessions, drift δ = {kalmanDelta}
            ). If it wanders far from the dashed line, one fixed ratio did not
            describe the whole period. Correlation is about day-to-day moves; a
            tie is about the gap over months, and the two often disagree.
          </p>
        </Card>
      </div>
      <div className="provider-actions quant-actions">
        <button type="button" onClick={onCsv}>
          Download pair CSV
        </button>
      </div>
      <p className="small quant-footnote">
        Method: least squares of ln {a} on ln {b} gives the hedge ratio and the
        gap; the Engle–Granger test is an augmented Dickey–Fuller test on the
        gap (no constant, lags chosen by AIC) against MacKinnon&apos;s 2010
        critical values for two series, as in statsmodels. The half-life comes
        from a one-lag regression of the gap&apos;s change on its level. Only
        sessions both stocks traded are used; the unfinished current session is
        left out. This describes the past: it is not a trade signal and not
        financial advice.
      </p>
    </section>
  );
}
