import { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { GlassPanel } from '../../components/GlassPanel';
import { groupFailures, loadCloses } from '../../correlation/history';
import type { CloseSeries } from '../../correlation/history';
import {
  constituentsAsOf,
  findMarket,
  markets,
  parseTickers,
} from '../../correlation/markets';
import type { MarketId } from '../../correlation/markets';
import type { Listing } from '../../data/types';
import { yahooMarketOf } from '../../providers/yahoo-finance';
import type { YahooMarket } from '../../providers/yahoo-finance';
import type { Quotes } from '../../watchlist/quotes';
import { stockName } from '../dashboard/stock-name';
import { canvasBlob } from '../../correlation/image';
import {
  downloadBlob,
  downloadText,
  spreadsheetText,
} from '../../import-export/export';
import { requireOnline } from '../../pwa/network';
import { ProviderError } from '../../providers/types';
import { drawPerformance } from '../../performance/image';
import { benchmarkColor, lineColors } from '../../performance/layout';
import {
  benchmarks,
  comparePerformance,
  datasetCloses,
  formatChange,
  maxStocks,
  PerformanceHistoryError,
  performanceLookbackDays,
  performancePeriods,
  periodNames,
} from '../../performance/performance';
import type {
  PerformancePeriod,
  PerformanceResult,
} from '../../performance/performance';
import { PerformanceChart } from './PerformanceChart';
import {
  loadNote,
  usePreviewStart,
  yahooBadge,
  yahooCredit,
} from '../../sample/preview';

interface Loaded {
  title: string;
  stocks: CloseSeries[];
  /** The index line's history, unless it failed or is one of the stocks. */
  index: CloseSeries | null;
  benchmark: { ticker: string; name: string } | null;
  generatedAt: Date;
  /** Stocks from more than one market, lined up by calendar date. */
  acrossMarkets: boolean;
}
const footer = (loaded: Loaded) =>
  `Data: ${yahooCredit} · Generated ${new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(
    loaded.generatedAt,
  )} · Past performance does not predict future results`;

/** The saved stocks and this session's prices for them, from the home page. */
export interface SavedStocks {
  /** Saved Yahoo stocks, in the order they were saved. */
  stocks: readonly Listing[];
  quotes: Quotes;
  online: boolean;
  /** Prices are requested without asking, as on the home page. */
  autoPrices: boolean;
  /** Requests the missing prices, or every one again with `force`. */
  request: (listings: readonly Listing[], force?: boolean) => void;
}
/** The index each Yahoo market is measured against. */
const marketIndex: Record<YahooMarket, MarketId> = {
  us: 'sp500',
  india: 'nse',
  uk: 'ftse100',
  hk: 'hangseng',
  japan: 'nikkei225',
};
/** The index of the market most of the stocks trade in. */
function usualIndex(stocks: readonly Listing[]): MarketId {
  const counts = new Map<MarketId, number>();
  for (const { symbol } of stocks) {
    const id = marketIndex[yahooMarketOf(symbol)];
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? marketIndex.us;
}
const noStocks: readonly Listing[] = [];
type IndexLine =
  | { id: MarketId; status: 'ready'; series: CloseSeries }
  | { id: MarketId; status: 'failed'; message: string };

/** An index fund's closes, fetched once a day like the market lines. */
async function fetchIndex(
  id: MarketId,
  signal: AbortSignal,
): Promise<IndexLine | null> {
  const { ticker } = benchmarks[id];
  try {
    const response = await loadCloses(
      findMarket(id),
      [ticker],
      signal,
      () => {},
      { lookback: performanceLookbackDays },
    );
    const series = response.series[0];
    return series
      ? { id, status: 'ready', series }
      : {
          id,
          status: 'failed',
          message: response.failures[0]?.message ?? 'Its prices did not load.',
        };
  } catch (failure) {
    if (signal.aborted) return null;
    return {
      id,
      status: 'failed',
      message:
        failure instanceof Error ? failure.message : 'Its prices did not load.',
    };
  }
}

export function PerformancePage({
  onBack,
  dark = false,
  saved,
}: {
  onBack: () => void;
  dark?: boolean;
  saved?: SavedStocks;
}) {
  const savedStocks = saved?.stocks ?? noStocks;
  const [source, setSource] = useState<'yours' | 'market'>(
    savedStocks.length >= 2 ? 'yours' : 'market',
  );
  const yours = source === 'yours' && saved !== undefined;
  const [picked, setPicked] = useState<readonly string[]>(() =>
    savedStocks.slice(0, maxStocks).map(({ id }) => id),
  );
  // Saved order, and only stocks still saved (another tab can remove one).
  const chosen = useMemo(
    () => savedStocks.filter(({ id }) => picked.includes(id)),
    [savedStocks, picked],
  );
  const [indexId, setIndexId] = useState<MarketId | 'none'>(() =>
    usualIndex(chosen),
  );
  const [indexLine, setIndexLine] = useState<IndexLine | null>(null);
  const [marketId, setMarketId] = useState<MarketId>('sp500');
  const market = findMarket(marketId);
  const [industryId, setIndustryId] = useState('all');
  const industry =
    market.industries.find((item) => item.id === industryId) ??
    market.industries[0]!;
  const [count, setCount] = useState<5 | 8>(5);
  const [period, setPeriod] = useState<PerformancePeriod>('3M');
  const [showIndex, setShowIndex] = useState(true);
  const preset = industry.symbols.slice(0, count).join(', ');
  const [tickerText, setTickerText] = useState(preset);
  const [presetKey, setPresetKey] = useState(preset);
  if (preset !== presetKey) {
    setPresetKey(preset);
    setTickerText(preset);
  }
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [failures, setFailures] = useState<
    { ticker: string; message: string }[]
  >([]);
  const [marketLoaded, setLoaded] = useState<Loaded | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [imageStatus, setImageStatus] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  // Your stocks open on prices already loaded; missing ones are asked for
  // only when the home page would ask too.
  const autoPrices = yours && saved.autoPrices && saved.online;
  useEffect(() => {
    if (autoPrices) saved?.request(chosen);
  }, [autoPrices, chosen, saved]);
  const wantedIndex = yours && indexId !== 'none' ? indexId : null;
  // The index line follows the same rule; a click on Get or Refresh prices
  // also asks for it, and again after it failed.
  const [indexRound, setIndexRound] = useState(0);
  const indexAllowed = saved?.autoPrices === true || indexRound > 0;
  useEffect(() => {
    if (!wantedIndex || !indexAllowed || !navigator.onLine) return;
    const current = new AbortController();
    void fetchIndex(wantedIndex, current.signal).then((line) => {
      if (line) setIndexLine(line);
    });
    return () => current.abort();
  }, [wantedIndex, indexAllowed, indexRound]);

  const quotes = saved?.quotes;
  const waiting = yours
    ? chosen.filter(({ id }) => quotes?.get(id)?.status === 'loading').length
    : 0;
  const savedFailures = yours
    ? chosen.flatMap(({ id, symbol }) => {
        const quote = quotes?.get(id);
        return quote?.status === 'failed'
          ? [{ ticker: symbol, message: quote.message ?? 'Failed.' }]
          : [];
      })
    : [];
  // Chosen with autoPrices off, or failed: asked for with Get prices.
  const missing = yours
    ? chosen.filter(({ id }) => {
        const quote = quotes?.get(id);
        return !quote?.dataset && quote?.status !== 'loading';
      })
    : [];
  const unpriced = missing
    .filter(({ id }) => quotes?.get(id)?.status !== 'failed')
    .map(({ symbol }) => symbol);
  const yoursLoaded = useMemo((): Loaded | null => {
    if (!yours || !quotes) return null;
    const ready = chosen.flatMap(({ id }) => {
      const quote = quotes.get(id);
      return quote?.dataset && quote.status !== 'loading'
        ? [{ dataset: quote.dataset, at: quote.at ?? 0 }]
        : [];
    });
    // Wait for every chosen stock, so colours do not move as they arrive.
    if (
      !ready.length ||
      chosen.some(({ id }) => quotes.get(id)?.status === 'loading')
    )
      return null;
    const stocks = ready.map(({ dataset }) => datasetCloses(dataset));
    const index =
      wantedIndex &&
      indexLine?.id === wantedIndex &&
      indexLine.status === 'ready' &&
      !stocks.some((item) => item.symbol === indexLine.series.symbol)
        ? indexLine.series
        : null;
    const places = new Set(stocks.map(({ symbol }) => yahooMarketOf(symbol)));
    if (index && wantedIndex) places.add(findMarket(wantedIndex).yahoo);
    return {
      title: 'Your stocks',
      stocks,
      index,
      benchmark: index && wantedIndex ? benchmarks[wantedIndex] : null,
      generatedAt: new Date(Math.max(...ready.map(({ at }) => at))),
      acrossMarkets: places.size > 1,
    };
  }, [yours, quotes, chosen, wantedIndex, indexLine]);
  const loaded = yours ? yoursLoaded : marketLoaded;

  // Period and index-line changes reuse the loaded history; nothing is fetched.
  const computed = useMemo((): {
    result: PerformanceResult | null;
    problem: string;
  } => {
    if (!loaded) return { result: null, problem: '' };
    const index = showIndex || yours ? loaded.index : null;
    try {
      return {
        result: comparePerformance(
          [...loaded.stocks, ...(index ? [index] : [])],
          period,
          index?.symbol ?? null,
          loaded.acrossMarkets,
        ),
        problem: '',
      };
    } catch (failure) {
      return {
        result: null,
        problem:
          failure instanceof PerformanceHistoryError
            ? failure.message
            : 'The comparison could not be calculated.',
      };
    }
  }, [loaded, period, showIndex, yours]);
  const result = computed.result;

  async function load() {
    const { tickers, invalid } = parseTickers(market, tickerText);
    setError('');
    setFailures([]);
    setImageStatus('');
    if (invalid.length) {
      setError(
        `Not a valid ${market.name} ticker: ${invalid.join(', ')}. Use symbols such as ${market.industries[0]!.symbols.slice(0, 2).join(', ')}.`,
      );
      return;
    }
    if (tickers.length < 1 || tickers.length > maxStocks) {
      setError(`Choose between 1 and ${maxStocks} stocks.`);
      return;
    }
    try {
      requireOnline();
    } catch (offline) {
      setError(offline instanceof Error ? offline.message : 'You are offline.');
      return;
    }
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    const benchmark = benchmarks[market.id];
    const requested = [
      ...tickers,
      ...(tickers.includes(benchmark.ticker) ? [] : [benchmark.ticker]),
    ];
    setBusy(true);
    setStatus(`Loading 0 of ${requested.length}…`);
    try {
      const response = await loadCloses(
        market,
        requested,
        current.signal,
        (done, total) => setStatus(`Loading ${done} of ${total}…`),
        { lookback: performanceLookbackDays },
      );
      setFailures(response.failures);
      const stocks = response.series.filter((item) =>
        tickers.includes(item.symbol),
      );
      if (!stocks.length) {
        setLoaded(null);
        setStatus('');
        setError('No stock loaded, so there is nothing to compare.');
        return;
      }
      setHighlight(null);
      setLoaded({
        title: `${market.name} · ${industry.name}`,
        stocks,
        index: tickers.includes(benchmark.ticker)
          ? null
          : (response.series.find((item) => item.symbol === benchmark.ticker) ??
            null),
        benchmark,
        generatedAt: new Date(),
        acrossMarkets: false,
      });
      setStatus(`Loaded ${stocks.length} of ${tickers.length} stocks.`);
    } catch (failure) {
      if (failure instanceof ProviderError && failure.category === 'cancelled')
        return;
      setStatus('');
      setError(
        failure instanceof ProviderError
          ? failure.message
          : 'The prices could not be loaded.',
      );
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  // The preview opens on its default example rather than an empty form.
  usePreviewStart(() => {
    if (source === 'market') void load();
  });

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setStatus('Request cancelled. The previous chart is retained.');
  }

  const title = (data: Loaded) => data.title;
  const subtitle = (data: PerformanceResult, info: Loaded) =>
    `% change over ${periodNames[data.period]}, ${data.dates[0]} – ${data.dates.at(-1)}${data.benchmark && info.benchmark ? `; dashed line: ${info.benchmark.name}` : ''}${info.acrossMarkets ? '; each in its own currency' : ''}`;
  const imageName = (data: PerformanceResult) =>
    `flipchart-performance-${data.period.toLowerCase()}-${data.dates.at(-1)}`;
  const renderImage = (data: PerformanceResult, info: Loaded) =>
    drawPerformance(
      {
        title: title(info),
        subtitle: subtitle(data, info),
        footer: footer(info),
        result: data,
      },
      2,
      getComputedStyle(document.body).fontFamily,
    );

  /** Browsers only put PNG on the clipboard; it pastes like any picture. */
  async function copyImage() {
    if (!result || !loaded) return;
    const png = canvasBlob(renderImage(result, loaded), 'image/png');
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write)
        throw new Error('Image clipboard unsupported');
      // Pass the pending blob so Safari keeps the click's permission.
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': png }),
      ]);
      setImageStatus(
        'Chart image copied. Paste it into Docs, Slides, email or chat.',
      );
    } catch {
      downloadBlob(await png, `${imageName(result)}.png`);
      setImageStatus(
        'This browser did not allow copying images, so the image was downloaded as PNG instead.',
      );
    }
  }

  async function downloadJpg() {
    if (!result || !loaded) return;
    downloadBlob(
      await canvasBlob(renderImage(result, loaded), 'image/jpeg'),
      `${imageName(result)}.jpg`,
    );
    setImageStatus('Chart image downloaded as JPG.');
  }

  function exportCsv() {
    if (!result) return;
    const lines = [
      ...result.stocks,
      ...(result.benchmark ? [result.benchmark] : []),
    ];
    const csv = Papa.unparse(
      {
        fields: [
          'date',
          ...lines.map((line) =>
            spreadsheetText(
              `${line.symbol}${line === result.benchmark ? ' (index)' : ''} change_pct`,
            ),
          ),
        ],
        data: result.dates.map((date, index) => [
          date,
          ...lines.map((line) => line.changes[index]),
        ]),
      },
      { newline: '\r\n' },
    );
    downloadText(csv, `${imageName(result)}.csv`, 'text/csv;charset=utf-8');
  }

  const colors = lineColors[dark ? 'dark' : 'light'];
  const ranked = result
    ? result.stocks
        .map((line, index) => ({ line, color: colors[index % colors.length]! }))
        .sort((a, b) => b.line.total - a.line.total)
    : [];
  return (
    <GlassPanel
      className="correlation-page performance-page"
      aria-labelledby="performance-title"
    >
      <div className="panel-heading">
        <div>
          <span className="badge">{yahooBadge}</span>
          <h2 id="performance-title">Performance comparison</h2>
          <p className="small">
            {yours
              ? 'How your saved stocks did from the same starting point, next to an index of your choice.'
              : `How several stocks did from the same starting point, next to their index. ${loadNote}`}
          </p>
        </div>
        <button onClick={onBack}>Back to chart</button>
      </div>
      <form
        className="correlation-controls"
        onSubmit={(event) => {
          event.preventDefault();
          if (yours) {
            saved.request(missing.length ? missing : chosen, true);
            setIndexRound((round) => round + 1);
          } else void load();
        }}
      >
        {saved && savedStocks.length > 0 && (
          <fieldset className="performance-source">
            <legend>Compare</legend>
            <div className="segmented">
              <button
                type="button"
                aria-pressed={yours}
                onClick={() => setSource('yours')}
              >
                Your stocks
              </button>
              <button
                type="button"
                aria-pressed={!yours}
                onClick={() => setSource('market')}
              >
                A market
              </button>
            </div>
          </fieldset>
        )}
        {yours ? (
          <label>
            Index line
            <select
              aria-label="Index line"
              value={indexId}
              onChange={(event) =>
                setIndexId(event.target.value as MarketId | 'none')
              }
            >
              <option value="none">None</option>
              {markets.map((item) => (
                <option key={item.id} value={item.id}>
                  {benchmarks[item.id].name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              Market
              <select
                aria-label="Market"
                value={marketId}
                onChange={(event) => {
                  setMarketId(event.target.value as MarketId);
                  setIndustryId('all');
                }}
              >
                {markets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Industry
              <select
                aria-label="Industry"
                value={industry.id}
                onChange={(event) => setIndustryId(event.target.value)}
              >
                {market.industries.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend>Stocks</legend>
              <div className="segmented">
                {([5, 8] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={count === value}
                    onClick={() => setCount(value)}
                  >
                    Top {value}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}
        <fieldset>
          <legend>Period</legend>
          <div className="segmented">
            {performancePeriods.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                aria-label={periodNames[value]}
                onClick={() => setPeriod(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </fieldset>
        {yours ? (
          <fieldset className="performance-picks">
            <legend>
              Stocks to compare ({chosen.length} of {savedStocks.length}
              {savedStocks.length > maxStocks ? `, up to ${maxStocks}` : ''})
            </legend>
            <div className="performance-pick-list">
              {savedStocks.map((listing) => {
                const on = picked.includes(listing.id);
                return (
                  <button
                    key={listing.id}
                    type="button"
                    className="performance-pick"
                    aria-pressed={on}
                    title={stockName(listing)}
                    disabled={
                      on ? chosen.length === 1 : chosen.length >= maxStocks
                    }
                    onClick={() =>
                      setPicked(
                        on
                          ? picked.filter((id) => id !== listing.id)
                          : [...picked, listing.id],
                      )
                    }
                  >
                    {listing.symbol}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ) : (
          <>
            <label className="performance-index">
              <input
                type="checkbox"
                checked={showIndex}
                onChange={(event) => setShowIndex(event.target.checked)}
              />
              Show index ({benchmarks[market.id].ticker})
            </label>
            <label className="correlation-tickers">
              Tickers ({market.tickerNoun}, up to {maxStocks}, editable)
              <input
                aria-label="Tickers"
                value={tickerText}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setTickerText(event.target.value)}
              />
            </label>
          </>
        )}
        <div className="provider-actions">
          {yours ? (
            <button
              className="primary"
              type="submit"
              disabled={waiting > 0 || !saved.online}
            >
              {missing.length ? 'Get prices' : 'Refresh prices'}
            </button>
          ) : (
            <>
              <button className="primary" type="submit" disabled={busy}>
                Load performance
              </button>
              {busy && (
                <button type="button" onClick={cancel}>
                  Cancel
                </button>
              )}
            </>
          )}
        </div>
      </form>
      {yours ? (
        <p className="small">
          Uses the prices loaded for your stocks on the home page, so nothing is
          asked for twice. Each line is the percent change in closing price from
          the first day of the period, in the stock&apos;s own currency. Stocks
          from different markets are lined up by date; on a day a market was
          shut, its stocks keep their last close. Prices are not adjusted for
          dividends. Switching the period does not fetch again.
        </p>
      ) : (
        <p className="small">
          Members are curated by approximate market cap as of {constituentsAsOf}{' '}
          and may be outdated; edit the tickers if needed. Each line is the
          percent change in closing price from the first day of the period, on
          days every stock traded. Prices are not adjusted for dividends.
          Switching the period does not fetch again.
        </p>
      )}
      {yours && (
        <p className="small" role="status">
          {waiting
            ? `Getting prices, ${chosen.length - waiting} of ${chosen.length} done…`
            : unpriced.length
              ? `${unpriced.length === chosen.length ? 'Prices are not loaded yet.' : `No prices yet for ${unpriced.join(', ')}.`}${saved.online ? '' : ' You are offline.'}`
              : ''}
          {wantedIndex &&
            indexLine?.id === wantedIndex &&
            indexLine.status === 'failed' &&
            ` The index line did not load: ${indexLine.message}`}
        </p>
      )}
      {yours && savedFailures.length > 0 && !waiting && (
        <div className="notice" role="status">
          No new price for {groupFailures(savedFailures)}
        </div>
      )}
      {!yours && status && (
        <p className="small" role="status">
          {status}
        </p>
      )}
      {((!yours && error) || computed.problem) && (
        <div className="notice" role="alert">
          {(!yours && error) || computed.problem}
        </div>
      )}
      {!yours && failures.length > 0 && (
        <div className="notice" role="status">
          Not loaded and excluded: {groupFailures(failures)}
        </div>
      )}
      {result && result.skipped.length > 0 && (
        <div className="notice" role="status">
          Left out of this period:{' '}
          {result.skipped
            .map((item) => `${item.symbol} (${item.reason})`)
            .join('; ')}
        </div>
      )}
      {result && loaded && (
        <div className="correlation-result">
          <figure
            className="heatmap-card performance-card"
            data-testid="performance-card"
          >
            <div className="heatmap-card-header">
              <p className="heatmap-title">
                <strong>{title(loaded)}</strong>
                <span>{subtitle(result, loaded)}</span>
              </p>
              <p className="heatmap-brand">
                <span className="heatmap-brand-mark" aria-hidden="true">
                  F
                </span>
                <span>
                  Prepared by <strong>FlipChart</strong>
                </span>
              </p>
            </div>
            <PerformanceChart
              result={result}
              dark={dark}
              highlight={highlight}
            />
            <figcaption className="heatmap-footer">{footer(loaded)}</figcaption>
          </figure>
          <div className="provider-actions heatmap-actions">
            <button type="button" onClick={() => void copyImage()}>
              Copy image
            </button>
            <button type="button" onClick={() => void downloadJpg()}>
              Download JPG
            </button>
            <button type="button" onClick={exportCsv}>
              Download CSV
            </button>
          </div>
          {imageStatus && (
            <p className="small" role="status">
              {imageStatus}
            </p>
          )}
          <div className="rotation-scroll">
            <table
              className="rotation-table performance-table"
              data-testid="performance-table"
              onMouseLeave={() => setHighlight(null)}
            >
              <caption className="visually-hidden">
                Return, difference from the index and largest fall over{' '}
                {periodNames[result.period]}, best first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Stock</th>
                  <th scope="col">Return</th>
                  <th scope="col" title="Return minus the index return">
                    vs index
                  </th>
                  <th scope="col" title="Largest fall from a peak">
                    Max drawdown
                  </th>
                </tr>
              </thead>
              <tbody>
                {ranked.map(({ line, color }) => (
                  <tr
                    key={line.symbol}
                    tabIndex={0}
                    onMouseEnter={() => setHighlight(line.symbol)}
                    onFocus={() => setHighlight(line.symbol)}
                    onBlur={() => setHighlight(null)}
                  >
                    <th scope="row">
                      <span
                        className="series-swatch"
                        style={{ background: color }}
                        aria-hidden="true"
                      />
                      {line.symbol}
                    </th>
                    <td>{formatChange(line.total)}</td>
                    <td>
                      {result.benchmark
                        ? `${formatChange(line.total - result.benchmark.total).replace('%', '')} pts`
                        : '–'}
                    </td>
                    <td>{formatChange(line.maxDrawdown)}</td>
                  </tr>
                ))}
                {result.benchmark && (
                  <tr className="performance-benchmark-row">
                    <th scope="row">
                      <span
                        className="series-swatch dashed"
                        style={{
                          borderColor: benchmarkColor[dark ? 'dark' : 'light'],
                        }}
                        aria-hidden="true"
                      />
                      {loaded.benchmark?.name}
                    </th>
                    <td>{formatChange(result.benchmark.total)}</td>
                    <td>–</td>
                    <td>{formatChange(result.benchmark.maxDrawdown)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </GlassPanel>
  );
}
