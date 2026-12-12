import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Papa from 'papaparse';
import { GlassPanel } from '../../components/GlassPanel';
import { StockPicker } from '../../components/StockPicker';
import type { Dataset, TradingDate } from '../../data/types';
import { downloadText } from '../../import-export/export';
import { benchmarks } from '../../performance/performance';
import { LiveSession } from '../../providers/live-session';
import { exchangeDate } from '../../providers/twelve-data';
import { ProviderError } from '../../providers/types';
import {
  YahooFinanceProvider,
  marketOfListing,
  yahooListing,
} from '../../providers/yahoo-finance';
import type { YahooMarket } from '../../providers/yahoo-finance';
import {
  autoregression,
  checkPrices,
  ewmaLambda,
  formatNumber,
  glitchFactor,
  formatPercent,
  histogram,
  pairedReturns,
  periodCloses,
  periodNoun,
  periodReturns,
  periodsPerYear,
  QuantError,
  regression,
  returnPeriods,
  returnStatistics,
  valueAtRisk,
  volatilityDrag,
  volatilitySpells,
} from '../../quant/quant';
import type {
  PriceCheck,
  Regression,
  ReturnPeriod,
  ReturnStatistics,
  RiskLevel,
} from '../../quant/quant';
import {
  GrowthLines,
  IntervalBar,
  ReturnHistogram,
  ReturnScatter,
  TailDots,
  VolatilityLine,
} from './QuantCharts';

type Market = YahooMarket;
/** Index funds to compare with, per market; the first is the default. */
const indexChoices: Record<Market, { ticker: string; name: string }[]> = {
  india: [benchmarks.nse],
  us: [benchmarks.sp500, benchmarks.nasdaq100, benchmarks.dow],
  uk: [benchmarks.ftse100],
  hk: [benchmarks.hangseng],
  japan: [{ ticker: '1306', name: 'TOPIX (1306)' }, benchmarks.nikkei225],
};
const periodLabel: Record<ReturnPeriod, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const safeToday = (timezone: string | null) => {
  try {
    return exchangeDate(timezone);
  } catch {
    // A mistyped timezone in an imported file must not break the page.
    return new Date().toISOString().slice(0, 10);
  }
};
/** The market whose index funds fit this stock, if any. */
function marketOf(dataset: Dataset): Market | null {
  const { symbol, currency } = dataset.metadata.listing;
  return marketOfListing(symbol, currency);
}
const dateText = (date: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
const count = (value: number) => value.toLocaleString('en-US');

/**
 * Quant analysis: expected value, variance, a confidence interval for the
 * average, the distribution against a normal curve, and correlation and beta
 * against an index. It has its own stock and does not follow the Chart page.
 */
export function QuantPage({
  dataset,
  chartDataset,
  onDataset,
  onBack,
}: {
  dataset: Dataset | null;
  chartDataset: Dataset | null;
  onDataset: (dataset: Dataset) => void;
  onBack: () => void;
}) {
  return (
    <GlassPanel className="quant-panel" aria-labelledby="quant-title">
      <div className="panel-heading">
        <div>
          <h2 id="quant-title">Quant analysis</h2>
          <p className="small">
            Ten formulas from quant finance, worked out on one stock&apos;s
            returns: expected value, variance, a confidence interval, Itô&apos;s
            lemma, Value at Risk, AR(1), GARCH, the normal curve, correlation
            and least squares. Choose a stock here; it is separate from the
            Chart tab.
          </p>
        </div>
        <button onClick={onBack}>Back to chart</button>
      </div>
      <StockPicker
        loaded={dataset}
        chartDataset={chartDataset}
        onDataset={onDataset}
        searchLabel="Search stock for quant analysis"
        loadLabel="Load analysis"
        keptMessage="The analysis shown is unchanged."
        defaultYears={5}
      />
      {dataset ? (
        <QuantResults key={dataset.metadata.id} dataset={dataset} />
      ) : (
        <p className="small" role="status">
          No stock chosen yet. Search for one above, or copy the one from the
          Chart tab.
        </p>
      )}
    </GlassPanel>
  );
}

function QuantResults({ dataset }: { dataset: Dataset }) {
  const [period, setPeriod] = useState<ReturnPeriod>('daily');
  const market = marketOf(dataset);
  const choices = market ? indexChoices[market] : [];
  const [indexTicker, setIndexTicker] = useState(choices[0]?.ticker ?? null);
  const index = choices.find((choice) => choice.ticker === indexTicker) ?? null;
  // The latest index load, kept with its ticker so a change of index shows
  // nothing stale while the new one loads.
  const [indexLoad, setIndexLoad] = useState<{
    ticker: string;
    data?: Dataset;
    error?: string;
  } | null>(null);
  const current = indexLoad?.ticker === index?.ticker ? indexLoad : null;
  const indexData = current?.data ?? null;
  const indexError = current?.error ?? '';
  const session = useMemo(
    () => new LiveSession(new YahooFinanceProvider()),
    [],
  );
  useEffect(() => () => session.cancel(), [session]);
  const symbol = dataset.metadata.listing.symbol;
  const today = safeToday(dataset.metadata.listing.timezone);
  const from = dataset.metadata.coverage?.from ?? dataset.candles[0]?.time;

  // The index history over the same dates, loaded once per index.
  useEffect(() => {
    if (!market || !index || !from) return;
    let live = true;
    const ticker = index.ticker;
    const listing = yahooListing(index.ticker, market);
    session
      .load({
        listing,
        interval: 'daily',
        adjustment: 'unknown',
        from: from as TradingDate,
        to: exchangeDate(listing.timezone),
        accessProfile: session.accessProfile,
      })
      .then((loaded) => {
        if (live) setIndexLoad({ ticker, data: loaded });
      })
      .catch((failure) => {
        if (
          !live ||
          (failure instanceof ProviderError && failure.category === 'cancelled')
        )
          return;
        setIndexLoad({
          ticker,
          error:
            failure instanceof ProviderError
              ? failure.message
              : 'The index history could not be loaded.',
        });
      });
    return () => {
      live = false;
    };
  }, [market, index, from, session]);

  // Obvious data errors are removed before any statistic, and reported.
  const stockCheck = useMemo(() => checkPrices(dataset.candles), [dataset]);
  const indexCheck = useMemo(
    () => (indexData ? checkPrices(indexData.candles) : null),
    [indexData],
  );
  const stockCloses = useMemo(
    () => periodCloses(stockCheck.candles, period, today),
    [stockCheck, period, today],
  );
  const analysis = useMemo(():
    | { stats: ReturnStatistics; error?: undefined }
    | { stats?: undefined; error: string } => {
    try {
      return {
        stats: returnStatistics(periodReturns(stockCloses, period), period),
      };
    } catch (failure) {
      if (failure instanceof QuantError) return { error: failure.message };
      throw failure;
    }
  }, [stockCloses, period]);
  const comparison = useMemo(():
    | { fit: Regression; error?: undefined }
    | { fit?: undefined; error: string }
    | null => {
    if (!indexCheck) return null;
    try {
      const pairs = pairedReturns(
        stockCloses,
        periodCloses(indexCheck.candles, period, today),
        period,
      );
      return { fit: regression(pairs, period) };
    } catch (failure) {
      if (failure instanceof QuantError) return { error: failure.message };
      throw failure;
    }
  }, [indexCheck, stockCloses, period, today]);

  const noun = periodNoun[period];
  const stats = analysis.stats;
  const checks = [
    ...checkNotes(symbol, stockCheck),
    ...(index && indexCheck ? checkNotes(index.ticker, indexCheck) : []),
  ];

  function downloadCsv() {
    if (!stats) return;
    // An index return is written only where it spans the same dates as the
    // stock's own return; around a missing close the pair spans longer.
    const indexByKey = new Map(
      comparison?.fit?.points.map((point) => [point.key, point]) ?? [],
    );
    const indexFor = (key: string, value: number) => {
      const point = indexByKey.get(key);
      return point && Math.abs(point.stock - value) < 1e-9
        ? point.index
        : undefined;
    };
    const round = (value: number | undefined) =>
      value === undefined ? '' : Number(value.toFixed(6));
    const csv = Papa.unparse(
      {
        fields: [
          'Period end',
          `${symbol} return %`,
          ...(index && comparison?.fit ? [`${index.ticker} return %`] : []),
        ],
        data: stats.returns.map((item) => [
          item.date,
          round(item.value),
          ...(index && comparison?.fit
            ? [round(indexFor(item.key, item.value))]
            : []),
        ]),
      },
      { newline: '\r\n' },
    );
    downloadText(
      csv,
      `flipchart-${symbol}-${period}-returns-${stats.returns.at(-1)!.date}.csv`,
      'text/csv;charset=utf-8',
    );
  }

  return (
    <div className="quant-results">
      <div className="correlation-controls quant-controls">
        <fieldset>
          <legend>Return period</legend>
          <div className="segmented">
            {returnPeriods.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
              >
                {periodLabel[value]}
              </button>
            ))}
          </div>
        </fieldset>
        {choices.length > 0 && (
          <label>
            Compare with
            <select
              aria-label="Index to compare with"
              value={indexTicker ?? ''}
              onChange={(event) => setIndexTicker(event.target.value)}
            >
              {choices.map((choice) => (
                <option key={choice.ticker} value={choice.ticker}>
                  {choice.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="quant-subject">
        <strong>{symbol}</strong>
        {dataset.metadata.listing.name && (
          <span> {dataset.metadata.listing.name}</span>
        )}
        {stats && (
          <span className="small">
            {' '}
            · {count(stats.returns.length)} {period} returns,{' '}
            {dateText(stats.returns[0]!.date)} –{' '}
            {dateText(stats.returns.at(-1)!.date)} · price changes, dividends
            not included
          </span>
        )}
      </p>
      {checks.map((note) => (
        <p key={note} className="small quant-check" data-testid="quant-check">
          <strong>Data check:</strong> {note}
        </p>
      ))}
      {analysis.error ? (
        <p role="alert">{analysis.error}</p>
      ) : (
        stats && (
          <>
            <div className="quant-grid" data-testid="quant-grid">
              <ExpectedValueCard stats={stats} noun={noun} />
              <VarianceCard stats={stats} noun={noun} />
              <IntervalCard stats={stats} noun={noun} />
              <DragCard stats={stats} noun={noun} />
              <RiskCard
                stats={stats}
                noun={noun}
                currency={dataset.metadata.listing.currency ?? null}
              />
              <AutoregressionCard stats={stats} noun={noun} />
              <SpellsCard stats={stats} noun={noun} />
              <DistributionCard stats={stats} noun={noun} period={period} />
              <IndexCard
                symbol={symbol}
                index={index}
                market={market}
                comparison={comparison}
                error={indexError}
                noun={noun}
              />
            </div>
            <div className="provider-actions quant-actions">
              <button type="button" onClick={downloadCsv}>
                Download returns CSV
              </button>
            </div>
            <p className="small quant-footnote">
              Returns are simple percent changes between period closes, as
              supplied by the data source, without dividends. Yearly figures
              multiply by {periodsPerYear[period]} (or its square root for
              volatility); they are not compounded, except on the Itô&apos;s
              lemma card, which compounds to show the difference. Value at Risk
              reads the 1-in-20 and 1-in-100 returns off the history,
              interpolating between neighbours. The AR(1) range allows for
              volatility that changes over time, and the GARCH card sets its
              weights (0.06 and 0.94) rather than fitting them. The unfinished
              current {noun[0]} is left out. Past statistics describe this
              history only; they are not forecasts and not financial advice.
            </p>
          </>
        )
      )}
    </div>
  );
}

const dateList = (dates: string[]) =>
  dates.length <= 4
    ? dates.map(dateText).join(', ')
    : `${dates.slice(0, 3).map(dateText).join(', ')} and ${dates.length - 3} more`;
/** Plain-English notes on closes the price check removed or flagged. */
function checkNotes(name: string, check: PriceCheck): string[] {
  const notes: string[] = [];
  if (check.dropped.length)
    notes.push(
      `${check.dropped.length} ${name} ${check.dropped.length === 1 ? 'close was' : 'closes were'} left out (${dateList(check.dropped)}): the price jumped ${glitchFactor}× or more and came straight back, which is a data error in the history.`,
    );
  if (check.suspect.length)
    notes.push(
      `${name} moved ${glitchFactor}× or more in one session on ${dateList(check.suspect)}. If that is a split the prices were not adjusted for, the figures around it are wrong.`,
    );
  return notes;
}

function Card({
  id,
  tag,
  title,
  formula,
  children,
  wide = false,
  double = false,
  solo = false,
}: {
  id: string;
  tag: string;
  title: string;
  formula: ReactNode;
  children: ReactNode;
  /** The whole row. */
  wide?: boolean;
  /** Two columns of the grid (the whole row when there are two or fewer). */
  double?: boolean;
  /** One column of three, but the whole row of two, where it has no partner. */
  solo?: boolean;
}) {
  return (
    <article
      className={`quant-card${wide ? ' wide' : double ? ' double' : solo ? ' solo' : ''}`}
      aria-labelledby={`${id}-title`}
      data-testid={`quant-${id}`}
    >
      <p className="quant-tag">{tag}</p>
      <h3 id={`${id}-title`}>{title}</h3>
      <p className="quant-formula" aria-label={`Formula: ${tag}`}>
        {formula}
      </p>
      {children}
    </article>
  );
}
function Facts({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="quant-facts">
      {rows.map(([label, value], i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExpectedValueCard({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const { expected } = stats;
  const yearly = periodsPerYear[stats.period];
  const share = (value: number) => `${value.toFixed(1)}%`;
  return (
    <Card
      id="expected"
      tag="Expected value"
      title={`Average ${stats.period} return`}
      formula={
        <>
          E[X] = Σ <i>x</i> · <i>p</i>(<i>x</i>)
        </>
      }
    >
      <p className="quant-figure">
        {formatPercent(expected.mean, 3)}
        <span> per {noun[0]}</span>
      </p>
      <Facts
        rows={[
          [
            `Up ${noun[1]}`,
            `${share(expected.up.share)} · average ${expected.up.average === null ? '–' : formatPercent(expected.up.average)}`,
          ],
          [
            `Down ${noun[1]}`,
            `${share(expected.down.share)} · average ${expected.down.average === null ? '–' : formatPercent(expected.down.average)}`,
          ],
          ...(expected.flat.count
            ? ([[`Flat ${noun[1]}`, share(expected.flat.share)]] as [
                string,
                string,
              ][])
            : []),
          [`Over a year (× ${yearly})`, formatPercent(expected.annual, 1)],
        ]}
      />
      <p className="quant-explain">
        The average result if the same {noun[0]} were repeated many times: each
        outcome times how often it happens. Up {noun[1]} times their average
        size plus down {noun[1]} times theirs gives this figure.
      </p>
    </Card>
  );
}

function VarianceCard({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const { variance } = stats;
  const yearly = periodsPerYear[stats.period];
  return (
    <Card
      id="variance"
      tag="Variance"
      title="How far returns swing"
      formula={<>Var(X) = E[X²] − E[X]²</>}
    >
      <p className="quant-figure">
        {formatPercent(variance.annualSd, 1, false)}
        <span> volatility a year</span>
      </p>
      <Facts
        rows={[
          ['E[X²]', `${formatNumber(variance.meanSquare, 4)} %²`],
          ['E[X]²', `${formatNumber(variance.squaredMean, 4)} %²`],
          ['Var(X)', `${formatNumber(variance.variance, 4)} %²`],
          [`σ = √Var, per ${noun[0]}`, formatPercent(variance.sd, 2, false)],
          [`σ × √${yearly}`, formatPercent(variance.annualSd, 1, false)],
        ]}
      />
      <p className="quant-explain">
        Risk in one number. The average squared return minus the squared
        average; its square root, σ, is the typical distance of a {noun[0]}
        &apos;s return from the average.
      </p>
    </Card>
  );
}

function IntervalCard({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const { interval } = stats;
  const yearly = periodsPerYear[stats.period];
  const verdict = {
    'includes-zero': `The interval includes zero, so this history cannot rule out a true average of zero: the positive or negative average may be luck.`,
    'above-zero': `The whole interval is above zero, so the average gain is unlikely to be chance alone over this history. It is still not a forecast.`,
    'below-zero': `The whole interval is below zero, so the average loss is unlikely to be chance alone over this history. It is still not a forecast.`,
  }[interval.verdict];
  return (
    <Card
      id="interval"
      tag="Confidence interval"
      title="Is the average real?"
      formula={
        <>
          <i>x̄</i> ± <i>t</i> · <i>s</i> / √<i>n</i>
        </>
      }
    >
      <p className="quant-figure">
        {formatPercent(interval.low, 3)} to {formatPercent(interval.high, 3)}
        <span> per {noun[0]}, 95%</span>
      </p>
      <IntervalBar interval={interval} unit={stats.period} />
      <Facts
        rows={[
          ['n', count(interval.n)],
          ['x̄ (average)', formatPercent(interval.mean, 3)],
          ['s (sample σ, n − 1)', formatPercent(interval.s, 3, false)],
          ['s / √n', formatPercent(interval.standardError, 4, false)],
          [`t (${count(interval.n - 1)} df)`, interval.t.toFixed(3)],
          [
            `Over a year (× ${yearly})`,
            `${formatPercent(interval.annualLow, 1)} to ${formatPercent(interval.annualHigh, 1)}`,
          ],
        ]}
      />
      <p className="quant-explain" data-testid="quant-verdict">
        {verdict}
      </p>
    </Card>
  );
}

function DragCard({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const drag = useMemo(() => volatilityDrag(stats), [stats]);
  const yearly = periodsPerYear[stats.period];
  const gap = drag.averageYear - drag.compoundYear;
  return (
    <Card
      id="drag"
      tag="Itô's lemma"
      title="What the swings cost"
      formula={
        <>
          d ln <i>S</i> = d<i>S</i>/<i>S</i> − ½σ² d<i>t</i>
        </>
      }
    >
      <p className="quant-figure">
        {formatPercent(drag.compoundYear, 1)}
        <span>
          {' '}
          a year compounded, not {formatPercent(drag.averageYear, 1)}
        </span>
      </p>
      <GrowthLines stats={stats} noun={noun} />
      <Facts
        rows={[
          [`x̄, average ${noun[0]}`, formatPercent(drag.mean, 3)],
          ['σ²/2, the drag', formatPercent(-drag.drag, 3)],
          ['x̄ − σ²/2', formatPercent(drag.estimate, 3)],
          [`Actual compound ${noun[0]}`, formatPercent(drag.compound, 3)],
          [
            `${yearly} average ${noun[1]}, compounded`,
            formatPercent(drag.averageYear, 1),
          ],
          [
            `${yearly} actual ${noun[1]}, compounded`,
            formatPercent(drag.compoundYear, 1),
          ],
        ]}
      />
      <p className="quant-explain">
        +10% then −10% leaves 0.99, not 1. In a random world the second-order
        term does not vanish: the compound rate is about the average minus σ²/2,
        so the more a stock swings, the further its growth falls behind its
        average {noun[0]}. Here that cost {formatNumber(gap, 1)} points a year.
      </p>
    </Card>
  );
}

/**
 * A sum of money that means something in each market: ₹1,00,000, £10,000
 * (London prices in pence count in pounds), HK$100,000, ¥1,000,000, and
 * otherwise 10,000 of the listing's currency.
 */
const stakes: Record<
  string,
  { amount: number; currency: string; locale: string }
> = {
  INR: { amount: 100_000, currency: 'INR', locale: 'en-IN' },
  GBX: { amount: 10_000, currency: 'GBP', locale: 'en-GB' },
  GBP: { amount: 10_000, currency: 'GBP', locale: 'en-GB' },
  HKD: { amount: 100_000, currency: 'HKD', locale: 'en-US' },
  JPY: { amount: 1_000_000, currency: 'JPY', locale: 'en-US' },
};
function moneyAtRisk(listingCurrency: string | null, loss: number) {
  if (!listingCurrency || !(loss < 0)) return null;
  const { amount, currency, locale } = stakes[listingCurrency] ?? {
    amount: 10_000,
    currency: listingCurrency,
    locale: 'en-US',
  };
  try {
    const money = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    });
    return {
      label: `On ${money.format(amount)}`,
      value: `${money.format((amount * -loss) / 100)} lost or more`,
    };
  } catch {
    return null;
  }
}

function RiskCard({
  stats,
  noun,
  currency,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
  currency: string | null;
}) {
  const [ninetyFive, ninetyNine] = useMemo(
    () => valueAtRisk(stats),
    [stats],
  ) as [RiskLevel, RiskLevel];
  // The 1-in-100 figure needs at least 100 returns to mean anything.
  const main = ninetyNine.reliable ? ninetyNine : ninetyFive;
  const { worst } = stats.distribution;
  const money = moneyAtRisk(currency, main.historical);
  const fatter = main.breaches > 1.25 * main.expectedBreaches;
  return (
    <Card
      id="risk"
      tag="Value at Risk"
      title={`How bad is a bad ${noun[0]}?`}
      double
      formula={
        <>
          <i>P</i>(loss &gt; VaR<sub>99</sub>) = 1%
        </>
      }
    >
      <div className="quant-split">
        <div>
          <p className="quant-figure">
            {formatPercent(main.historical)}
            <span>
              {' '}
              or worse, 1 {noun[0]} in {main.oneIn}
            </span>
          </p>
          <TailDots
            stats={stats}
            level={main}
            cutoff={ninetyFive.historical}
            noun={noun}
          />
          <p className="quant-legend small">
            <span className="quant-legend-item">
              <span className="quant-key rule" aria-hidden="true" /> Actual 1 in{' '}
              {main.oneIn}
            </span>
            <span className="quant-legend-item">
              <span className="quant-key curve" aria-hidden="true" /> Normal
              curve with the same average and σ
            </span>
          </p>
        </div>
        <div>
          <Facts
            rows={[
              [
                `Actual, 1 ${noun[0]} in ${main.oneIn}`,
                formatPercent(main.historical),
              ],
              [`Normal curve, 1 in ${main.oneIn}`, formatPercent(main.normal)],
              ['Average beyond it (shortfall)', formatPercent(main.shortfall)],
              [
                `${noun[1][0]!.toUpperCase()}${noun[1].slice(1)} below the normal figure`,
                `${count(main.breaches)} (normal: ${main.expectedBreaches.toFixed(1)})`,
              ],
              main === ninetyNine
                ? [
                    `1 ${noun[0]} in 20, actual · normal`,
                    `${formatPercent(ninetyFive.historical)} · ${formatPercent(ninetyFive.normal)}`,
                  ]
                : [`1 ${noun[0]} in 100`, `needs at least 100 ${noun[1]}`],
              ...(money
                ? ([[money.label, money.value]] as [string, string][])
                : []),
            ]}
          />
          <p className="quant-explain">
            The loss to expect 1 {noun[0]} in {main.oneIn}. Not the worst{' '}
            {noun[0]}: on the {noun[1]} beyond it the average was{' '}
            {formatPercent(main.shortfall)}, and the worst was{' '}
            {formatPercent(worst.value)} on {dateText(worst.date)}.{' '}
            {fatter
              ? `The normal-curve figure was beaten ${count(main.breaches)} times, not ${main.expectedBreaches.toFixed(1)}: fat tails make it too small.`
              : `The normal-curve figure was beaten ${count(main.breaches)} times against ${main.expectedBreaches.toFixed(1)} expected.`}
          </p>
        </div>
      </div>
    </Card>
  );
}

/** "Yesterday" and "today" for each return period. */
const thenNow: Record<ReturnPeriod, [string, string]> = {
  daily: ['yesterday', 'today'],
  weekly: ['last week', 'this week'],
  monthly: ['last month', 'this month'],
};

function AutoregressionCard({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const fit = useMemo(() => autoregression(stats), [stats]);
  const [then, now] = thenNow[stats.period];
  const average = (value: number | null) =>
    value === null ? '–' : formatPercent(value, 3);
  const explained = fit && formatPercent(100 * fit.rSquared, 1, false);
  return (
    <Card
      id="autoregression"
      tag="AR(1)"
      title={`Does ${then} predict ${now}?`}
      solo
      formula={
        <>
          <i>r</i>
          <sub>t</sub> = <i>c</i> + φ <i>r</i>
          <sub>t−1</sub> + ε<sub>t</sub>
        </>
      }
    >
      {!fit ? (
        <p className="small" role="status">
          Too few {noun[1]} in a row moved to compare each with the one before.
        </p>
      ) : (
        <>
          <p className="quant-figure">
            φ {formatNumber(fit.phi, 3)}
            <span>
              {' '}
              95% range {formatNumber(fit.low, 3)} to{' '}
              {formatNumber(fit.high, 3)}
            </span>
          </p>
          <div className="quant-duo">
            <ReturnScatter
              fit={{
                n: fit.n,
                alpha: fit.intercept,
                beta: fit.phi,
                points: fit.points,
              }}
              yTitle={`The next ${noun[0]}`}
              xTitle={`One ${noun[0]}`}
              shape={0.68}
            />
            <Facts
              rows={[
                [`Pairs of ${noun[1]}`, count(fit.n)],
                ['c, the intercept', formatPercent(fit.intercept, 3)],
                ['R², share explained', explained],
                [`Average after an up ${noun[0]}`, average(fit.afterUp)],
                [`Average after a down ${noun[0]}`, average(fit.afterDown)],
              ]}
            />
          </div>
          <p className="quant-explain" data-testid="quant-ar-verdict">
            {
              {
                'no-link': `The range includes zero: over this history ${then} says nothing reliable about ${now}. That is the usual answer for a widely traded stock.`,
                momentum: `The whole range is above zero: moves tended to carry on into the next ${noun[0]}. The link explains ${explained} of the next ${noun[0]}'s swings, and it may not last.`,
                reversal: `The whole range is below zero: moves tended to be partly undone the next ${noun[0]}. The link explains ${explained} of the next ${noun[0]}'s swings, and it may not last.`,
              }[fit.verdict]
            }
          </p>
          <p className="quant-explain">
            φ is the share of one {noun[0]}&apos;s move that shows up in the
            next. A flat line through the dots means none of it does.
          </p>
        </>
      )}
    </Card>
  );
}

function SpellsCard({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const spells = useMemo(() => volatilitySpells(stats), [stats]);
  const percent = (value: number) => formatPercent(value, 1, false);
  const point = (item: { date: string; value: number } | null) =>
    item ? `${percent(item.value)} · to ${dateText(item.date)}` : '–';
  // Two windows are the least that make a line.
  const drawn = spells !== null && spells.rolling.length > 1;
  return (
    <Card
      id="garch"
      tag="GARCH(1,1)"
      title="Calm spells and wild spells"
      double
      formula={
        <>
          σ²<sub>t</sub> = ω + α ε²<sub>t−1</sub> + β σ²<sub>t−1</sub>
        </>
      }
    >
      {!spells ? (
        <p className="small" role="status">
          The price did not move over this history, so there is no volatility to
          follow.
        </p>
      ) : (
        <>
          <p className="quant-figure">
            {percent(spells.now)}
            <span>
              {' '}
              volatility a year now, {percent(spells.longRun)} over the whole
              history
            </span>
          </p>
          {drawn ? (
            <VolatilityLine spells={spells} noun={noun} />
          ) : (
            <p className="small" role="status">
              The chart needs at least {spells.window + 1} {noun[1]}.
            </p>
          )}
          <div className="quant-below">
            <Facts
              rows={[
                ['Now ÷ whole history', `${formatNumber(spells.ratio)}×`],
                [
                  `Last ${spells.window} ${noun[1]}`,
                  drawn ? percent(spells.rolling.at(-1)!.value) : '–',
                ],
                [`Calmest ${spells.window} ${noun[1]}`, point(spells.calmest)],
                [`Wildest ${spells.window} ${noun[1]}`, point(spells.wildest)],
                [
                  'ε² against the next ε²',
                  `${formatNumber(spells.clustering)} (chance: ±${formatNumber(spells.chance)})`,
                ],
                [
                  'ω, α, β (set, not fitted)',
                  `0, ${formatNumber(1 - ewmaLambda)}, ${formatNumber(ewmaLambda)}`,
                ],
              ]}
            />
            <div>
              <p className="quant-explain" data-testid="quant-garch-verdict">
                {spells.clustered
                  ? `Big moves came in spells: a large ${noun[0]}, up or down, tended to be followed by another.`
                  : `No clear spells here: the size of one ${noun[0]}'s move said little about the size of the next.`}{' '}
                {spells.ratio > 1.1
                  ? 'Recent swings are larger than usual for this stock.'
                  : spells.ratio < 0.9
                    ? 'Recent swings are smaller than usual for this stock.'
                    : 'Recent swings are about the usual size for this stock.'}
              </p>
              <p className="quant-explain">
                &ldquo;Now&rdquo; is the simplest GARCH, an average that
                forgets: each {noun[0]} keeps 94% of the last variance and takes
                6% from the newest squared shock, ε, the distance from the
                average return. It gives the size of the swings, not their
                direction.
              </p>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

function DistributionCard({
  stats,
  noun,
  period,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
  period: ReturnPeriod;
}) {
  const { distribution } = stats;
  const bins = useMemo(() => histogram(stats), [stats]);
  const [two, three] = distribution.tails as [
    (typeof distribution.tails)[number],
    (typeof distribution.tails)[number],
  ];
  return (
    <Card
      id="distribution"
      tag="Normal distribution"
      title="The shape of returns against the bell curve"
      wide
      formula={
        <>
          <i>f</i>(<i>x</i>) = e<sup>−(x−μ)²/2σ²</sup> / (σ√2π)
        </>
      }
    >
      <div className="quant-split">
        <div>
          <ReturnHistogram stats={stats} bins={bins} noun={noun} />
          <p className="quant-legend small">
            <span className="quant-legend-item">
              <span className="quant-key bar" aria-hidden="true" /> Actual{' '}
              {noun[1]}
            </span>
            <span className="quant-legend-item">
              <span className="quant-key curve" aria-hidden="true" /> Normal
              curve with the same average and σ
            </span>
          </p>
        </div>
        <div>
          <Facts
            rows={[
              [
                'Beyond 2σ',
                `${count(two.observed)} ${noun[1]} (normal: ${two.expected.toFixed(1)})`,
              ],
              [
                'Beyond 3σ',
                `${count(three.observed)} ${noun[1]} (normal: ${three.expected.toFixed(1)})`,
              ],
              ['Excess kurtosis', formatNumber(distribution.excessKurtosis)],
              ['Skewness', formatNumber(distribution.skewness)],
              [
                `Worst ${noun[0]}`,
                `${formatPercent(distribution.worst.value)} · ${dateText(distribution.worst.date)}`,
              ],
              [
                `Best ${noun[0]}`,
                `${formatPercent(distribution.best.value)} · ${dateText(distribution.best.date)}`,
              ],
            ]}
          />
          <p className="quant-explain">
            The bell curve behind most risk models. Real returns usually have
            fatter tails: more big moves than the curve expects. Excess kurtosis
            above zero says the same; negative skewness means the big moves lean
            to the downside.
          </p>
          <p className="quant-explain">
            <strong>Central limit theorem:</strong>{' '}
            {period === 'monthly'
              ? 'each month adds up about 21 daily returns, so its shape usually sits closer to the bell curve than daily returns do. Compare with Daily.'
              : `switch the return period to Monthly. Each month adds up about 21 daily returns, and sums like that drift towards the bell curve, so the tails usually thin out.`}
          </p>
        </div>
      </div>
    </Card>
  );
}

function IndexCard({
  symbol,
  index,
  market,
  comparison,
  error,
  noun,
}: {
  symbol: string;
  index: { ticker: string; name: string } | null;
  market: Market | null;
  comparison: { fit?: Regression; error?: string } | null;
  error: string;
  noun: [string, string];
}) {
  const fit = comparison?.fit;
  const body = !market ? (
    <p className="small" role="status">
      There is no index to compare with for this listing&apos;s market.
    </p>
  ) : error ? (
    <p role="alert">{error} Correlation and beta need the index history.</p>
  ) : comparison?.error ? (
    <p role="alert">{comparison.error}</p>
  ) : !fit ? (
    <p className="small" role="status">
      Loading {index?.name} history…
    </p>
  ) : (
    <div className="quant-split">
      <ReturnScatter
        fit={fit}
        yTitle={`${symbol} return`}
        xTitle={`${index!.ticker} return`}
      />
      <div className="quant-pair">
        <section aria-labelledby="quant-correlation-title">
          <p className="quant-tag">Correlation</p>
          <h4 id="quant-correlation-title">Do they move together?</h4>
          <p className="quant-formula">
            ρ = Cov(X, Y) / (σ<sub>X</sub> σ<sub>Y</sub>)
          </p>
          <p className="quant-figure" data-testid="quant-correlation">
            {formatNumber(fit.correlation)}
          </p>
          <Facts
            rows={[
              ['Cov(X, Y)', `${formatNumber(fit.covariance, 4)} %²`],
              [`σ ${symbol}`, formatPercent(fit.stockSd, 2, false)],
              [`σ ${index!.ticker}`, formatPercent(fit.indexSd, 2, false)],
              ['Pairs', count(fit.n)],
            ]}
          />
          <p className="quant-explain">
            From −1 to +1: do the stock and the index move together? Near +1
            they rise and fall as one; near 0 they are unrelated.
          </p>
        </section>
        <section aria-labelledby="quant-beta-title">
          <p className="quant-tag">Least squares</p>
          <h4 id="quant-beta-title">Beta: the line through the cloud</h4>
          <p className="quant-formula">
            <i>y</i> = α + β<i>x</i>, β = Cov(X, Y) / Var(X)
          </p>
          <p className="quant-figure" data-testid="quant-beta">
            β {formatNumber(fit.beta)}
          </p>
          <Facts
            rows={[
              [
                `α per ${noun[0]}`,
                `${formatPercent(fit.alpha, 3)} (${formatPercent(fit.annualAlpha, 1)} a year)`,
              ],
              ['R² = ρ²', formatNumber(fit.rSquared)],
            ]}
          />
          <p className="quant-explain">
            The straight line that best fits the dots. A 1% move in{' '}
            {index!.ticker} came with about {formatNumber(fit.beta)}% in{' '}
            {symbol} on average. R² is the share of {symbol}&apos;s swings the
            line explains; α is the average return left over.
          </p>
        </section>
      </div>
    </div>
  );
  return (
    <Card
      id="index"
      tag="Correlation · least squares"
      title={index ? `${symbol} against ${index.name}` : 'Against the market'}
      wide
      formula={<>X = index return, Y = stock return</>}
    >
      {body}
    </Card>
  );
}
