import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { datasetAddress, sameView } from '../app/address';
import type { Address } from '../app/address';
import type { Dataset, Listing, TradingDate } from '../data/types';
import { LiveSession } from '../providers/live-session';
import { exchangeDate, MAX_PROVIDER_BARS } from '../providers/twelve-data';
import { ProviderError } from '../providers/types';
import type { HistoryRequest } from '../providers/types';
import {
  YahooFinanceProvider,
  yahooListing,
  yahooMarketIds,
  yahooMarketOf,
  yahooMarkets,
} from '../providers/yahoo-finance';
import type { YahooMarket } from '../providers/yahoo-finance';
import { sampleNameNote, samplePicks } from '../sample/catalog';
import type { SampleStock } from '../sample/catalog';
import { hostedPreview, usePreviewStart } from '../sample/preview';

type Country = YahooMarket;
const spans = [3, 5, 10, 15] as const;
export type Span = (typeof spans)[number];
/** A stock named by the page's address, as the address module reads it. */
export type AskedStock = Pick<Address, 'page' | 'stocks' | 'years'>;

const listingLabel = (listing: Listing) =>
  `${listing.symbol} · ${listing.exchange ?? listing.mic ?? 'Exchange unavailable'}`;
const safeError = (error: unknown) =>
  error instanceof ProviderError
    ? error.message
    : 'The request failed. Nothing was loaded.';

/** Daily history ending today, going back `years`, within the provider's bar cap. */
function request(
  listing: Listing,
  years: Span,
  session: LiveSession,
): HistoryRequest {
  const to = exchangeDate(listing.timezone);
  const from = new Date(`${to}T12:00:00Z`);
  from.setUTCFullYear(from.getUTCFullYear() - years);
  // A month earlier, so the first month shown still has a previous close.
  from.setUTCDate(from.getUTCDate() - 35);
  const oldest = new Date(`${to}T12:00:00Z`);
  oldest.setUTCDate(
    oldest.getUTCDate() - Math.floor((MAX_PROVIDER_BARS * 7) / 5) + 7,
  );
  if (from < oldest) from.setTime(oldest.getTime());
  return {
    listing,
    interval: 'daily',
    adjustment: 'unknown',
    from: from.toISOString().slice(0, 10) as TradingDate,
    to,
    accessProfile: session.accessProfile,
  };
}

/**
 * Finds a stock and loads its daily history for a page that keeps its own
 * stock (Monthly returns, Quant analysis). Each picker has its own Yahoo
 * session, so choosing a stock here never changes the Chart page, and the
 * Chart page never changes this one.
 */
export function StockPicker({
  loaded,
  chartDataset,
  onDataset,
  searchLabel,
  loadLabel,
  keptMessage,
  defaultYears = 10,
  asked = null,
  onKept,
}: {
  /** The stock currently shown on this page. */
  loaded: Dataset | null;
  /** The Chart page's stock, offered as a one-time copy, never as a link. */
  chartDataset: Dataset | null;
  onDataset: (dataset: Dataset) => void;
  /** Accessible name of the search box, unique on the page. */
  searchLabel: string;
  /** Text of the load button, e.g. "Load monthly returns". */
  loadLabel: string;
  /** Said after a failed load when results are already shown. */
  keptMessage: string;
  defaultYears?: Span;
  /** The stock in the page's address: loaded unless it is already shown. */
  asked?: AskedStock | null;
  /** Loading `asked` failed and the stock before it is still shown. */
  onKept?: (() => void) | undefined;
}) {
  const session = useMemo(
    () => new LiveSession(new YahooFinanceProvider()),
    [],
  );
  // A Yahoo stock already on the page stays chosen, so loading a longer
  // history for it takes one click.
  const [start] = useState(() =>
    loaded?.metadata.provider === 'yahoo-finance'
      ? loaded.metadata.listing
      : null,
  );
  const [country, setCountry] = useState<Country>(() =>
    start ? yahooMarketOf(start.symbol) : 'india',
  );
  const [query, setQuery] = useState(start?.symbol ?? '');
  const [results, setResults] = useState<Listing[]>([]);
  const [selected, setSelected] = useState<Listing | null>(start);
  const [years, setYears] = useState<Span>(defaultYears);
  const [status, setStatus] = useState(
    start
      ? `${start.symbol} is shown below. For a longer history, change History and choose ${loadLabel}.`
      : '',
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const operation = useRef(0);
  useEffect(() => () => session.cancel(), [session]);

  useEffect(() => {
    if (selected || query.trim().length < 2) return;
    const current = ++generation.current;
    const timer = setTimeout(() => {
      setStatus(
        hostedPreview ? 'Searching sample stocks…' : 'Searching Yahoo Finance…',
      );
      void session
        .search(query, { market: country })
        .then((matches) => {
          if (current !== generation.current) return;
          setResults(matches);
          setError('');
          setStatus(
            matches.length
              ? `${matches.length} stock/ETF matches. Select one, then ${loadLabel}.`
              : 'No supported stock/ETF matches. Try another symbol or company name.',
          );
        })
        .catch((failure) => {
          if (
            current !== generation.current ||
            (failure instanceof ProviderError &&
              failure.category === 'cancelled')
          )
            return;
          setStatus('');
          setError(safeError(failure));
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      generation.current = current + 1;
      session.cancelSearch();
    };
  }, [query, country, selected, session, loadLabel]);

  /** Loads a stock's history; true when that failed. */
  async function load(listing = selected, span = years) {
    if (!listing) return false;
    const token = ++operation.current;
    session.cancelSearch();
    setBusy(true);
    setError('');
    setStatus('Loading daily history…');
    try {
      const dataset = await session.load(request(listing, span, session));
      if (token !== operation.current) return false;
      onDataset(dataset);
      const skipped = dataset.metadata.skippedSessions ?? 0;
      setStatus(
        `Loaded ${dataset.candles.length.toLocaleString('en-US')} daily bars, ${dataset.metadata.coverage?.from} – ${dataset.metadata.coverage?.to}.${skipped ? ` ${skipped.toLocaleString('en-US')} ${skipped === 1 ? 'session' : 'sessions'} with missing or inconsistent prices skipped.` : ''}`,
      );
      return false;
    } catch (failure) {
      if (
        token !== operation.current ||
        (failure instanceof ProviderError && failure.category === 'cancelled')
      )
        return false;
      setError(safeError(failure));
      setStatus(
        loaded
          ? `History was not loaded. ${keptMessage}`
          : 'History was not loaded.',
      );
      return true;
    } finally {
      if (token === operation.current) setBusy(false);
    }
  }

  /** The preview's one-click start: choose a sample stock and load it. */
  function loadSample(stock: SampleStock) {
    operation.current++;
    session.cancel();
    const place = yahooMarkets[stock.market].exchanges[stock.exchange]!;
    const listing: Listing = {
      ...yahooListing(stock.ticker, stock.market),
      name: `${stock.name}${sampleNameNote}`,
      exchange: place.exchange,
      mic: place.mic,
    };
    setCountry(stock.market);
    setQuery(stock.name);
    setResults([listing]);
    setSelected(listing);
    void load(listing);
  }
  /** Loads the stock the address names, unless it is the one shown. */
  const openAsked = useEffectEvent(async () => {
    const symbol = asked?.stocks[0];
    if (!asked || !symbol) return;
    const shown =
      loaded && (asked.page === 'monthly' || asked.page === 'quant')
        ? datasetAddress(asked.page, loaded)
        : null;
    if (shown && sameView(shown, asked)) return;
    const market = yahooMarketOf(symbol);
    const listing = yahooListing(symbol, market);
    const span = spans.find((item) => item === asked.years) ?? defaultYears;
    operation.current++;
    session.cancel();
    setCountry(market);
    setQuery(symbol);
    setResults([listing]);
    setSelected(listing);
    setYears(span);
    if ((await load(listing, span)) && loaded) onKept?.();
  });
  const askedKey = asked && `${asked.stocks[0]} ${asked.years}`;
  useEffect(() => {
    if (!askedKey) return;
    const timer = setTimeout(() => void openAsked(), 0);
    return () => clearTimeout(timer);
  }, [askedKey]);
  // The preview opens on its first sample stock rather than an empty page.
  usePreviewStart(() => {
    if (!loaded && !asked) loadSample(samplePicks[0]!.stock);
  });

  const copyable =
    chartDataset &&
    chartDataset.metadata.interval === 'daily' &&
    chartDataset.metadata.id !== loaded?.metadata.id
      ? chartDataset
      : null;

  return (
    <form
      className="correlation-controls stock-picker"
      onSubmit={(event) => {
        event.preventDefault();
        void load();
      }}
    >
      <label>
        Country
        <select
          aria-label="Country"
          value={country}
          onChange={(event) => {
            operation.current++;
            session.cancel();
            setBusy(false);
            setCountry(event.target.value as Country);
            setResults([]);
            setSelected(null);
            setStatus('');
            setError('');
          }}
        >
          {yahooMarketIds.map((id) => (
            <option key={id} value={id}>
              {yahooMarkets[id].label}
            </option>
          ))}
        </select>
      </label>
      <label className="stock-picker-search">
        Stock
        <input
          aria-label={searchLabel}
          placeholder={yahooMarkets[country].placeholder}
          maxLength={80}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            operation.current++;
            setBusy(false);
            setQuery(event.target.value);
            setResults([]);
            setSelected(null);
            setStatus('');
            setError('');
          }}
        />
      </label>
      <label>
        History
        <select
          aria-label="History length"
          value={years}
          onChange={(event) => setYears(Number(event.target.value) as Span)}
        >
          {spans.map((span) => (
            <option key={span} value={span}>
              {span} years
            </option>
          ))}
        </select>
      </label>
      {hostedPreview && (
        <div
          className="saved-chips stock-picker-samples"
          role="group"
          aria-label="Sample stocks"
        >
          <span className="small">Try a sample stock:</span>
          {samplePicks.map(({ label, stock }) => (
            <button
              key={stock.ticker}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => loadSample(stock)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {status && (
        <p className="small stock-picker-status" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="stock-picker-status" role="alert">
          {error}
        </p>
      )}
      {results.length > 0 && (
        <ul className="provider-results stock-picker-results">
          {results.map((listing) => (
            <li key={listing.id}>
              <button
                type="button"
                aria-pressed={selected?.id === listing.id}
                onClick={() => {
                  setSelected(listing);
                  setResults([listing]);
                  setStatus(
                    `Stock selected. Choose ${loadLabel} to request its history.`,
                  );
                }}
              >
                {listingLabel(listing)}
                {listing.name && <span>{listing.name}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="provider-actions">
        <button className="primary" type="submit" disabled={!selected || busy}>
          {loadLabel}
        </button>
        {copyable && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              operation.current++;
              session.cancel();
              setBusy(false);
              onDataset(copyable);
              setSelected(null);
              setResults([]);
              setQuery('');
              setError('');
              setStatus(
                `Copied ${copyable.metadata.listing.symbol} from the Chart tab. Changing it there will not change this page.`,
              );
            }}
          >
            Copy {copyable.metadata.listing.symbol} from the Chart tab
          </button>
        )}
      </div>
    </form>
  );
}
