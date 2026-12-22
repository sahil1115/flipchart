import { Fragment } from 'react';
import { chartAddress, onPlainClick } from '../../app/address';
import { GlassPanel } from '../../components/GlassPanel';
import { Star } from '../../components/Star';
import { SymbolSearch } from '../../components/SymbolSearch';
import { popularStocks } from '../../components/popular-stocks';
import { groupFailures } from '../../correlation/history';
import { formatPrice } from '../../data/currency';
import type { Dataset, Listing } from '../../data/types';
import { hostedPreview, yahooName } from '../../sample/preview';
import { formatReturn } from '../../seasonality/seasonality';
import {
  latestChange,
  spanReturns,
  yearCloses,
  yearRange,
} from '../../snapshot/snapshot';
import type { WatchEntry } from '../../storage/watchlist';
import { thin } from '../../watchlist/quotes';
import type { Quote, Quotes } from '../../watchlist/quotes';
import type { Watchlist } from '../../watchlist/useWatchlist';
import { stockName } from './stock-name';

const providerNames: Record<string, string> = {
  'alpha-vantage': 'Alpha Vantage',
  'twelve-data': 'Twelve Data',
};
/** A stock from three markets, so the first board shows what it can hold. */
const starters = popularStocks.filter(({ listing }) =>
  ['AAPL', 'RELIANCE.NS', 'HSBA.L', '7203.T'].includes(listing.symbol),
);
const starterNames = starters
  .map(({ label }) => label)
  .join(', ')
  .replace(/, ([^,]*)$/, ' and $1');

export interface RemovedStock {
  entry: WatchEntry;
  index: number;
}

/**
 * The home page's own view of the market: every saved stock with its price,
 * its latest change and its year, one click from its chart. Before anything
 * is saved it says what it is for and offers a first set.
 */
export function StockBoard({
  watchlist,
  removed,
  onRemoved,
  quotes,
  online,
  onChart,
  onProvider,
  onAdd,
  onRefresh,
  onCompare,
  search,
  cancelSearch,
}: {
  watchlist: Watchlist;
  /** The stock just taken off the list, kept so it can be put back. */
  removed: RemovedStock | null;
  onRemoved: (removed: RemovedStock | null) => void;
  quotes: Quotes;
  online: boolean;
  onChart: (listing: Listing) => void;
  /** Opens the data-source drawer on another provider's saved stock. */
  onProvider: (provider: string) => void;
  onAdd: (listings: Listing[]) => void;
  /** Requests every price again, or the missing ones. */
  onRefresh: () => void;
  /** Opens the Performance page on the saved stocks. */
  onCompare: () => void;
  search: (query: string) => Promise<Listing[]>;
  cancelSearch: () => void;
}) {
  const { entries } = watchlist;
  const yahoo = entries.filter((entry) => entry.provider === 'yahoo-finance');
  const states = yahoo.map((entry) => quotes.get(entry.listing.id));
  const waiting = states.filter((quote) => quote?.status === 'loading').length;
  const loaded = states.filter((quote) => quote?.dataset);
  const oldest = Math.min(...loaded.map((quote) => quote!.at ?? Infinity));
  const failures = yahoo.flatMap(({ listing }) => {
    const quote = quotes.get(listing.id);
    return quote?.status === 'failed'
      ? [{ ticker: listing.symbol, message: quote.message ?? 'Failed.' }]
      : [];
  });
  const undo = removed && (
    <p className="board-undo" role="status">
      Removed {stockName(removed.entry.listing)}.{' '}
      <button
        type="button"
        className="link-button"
        autoFocus
        onClick={() => {
          watchlist.add(removed.entry, removed.index);
          onRemoved(null);
        }}
      >
        Undo
      </button>
    </p>
  );
  const add = (listing: Listing) => {
    onRemoved(null);
    onAdd([listing]);
  };
  if (!entries.length)
    return (
      <GlassPanel
        className="board-start"
        role="region"
        aria-labelledby="board-title"
      >
        <span className="board-start-icon star-button" aria-hidden="true">
          <Star />
        </span>
        <div>
          <h2 id="board-title">Keep your stocks on this page</h2>
          <p>
            Save the stocks you follow and FlipChart opens on them, each with
            its price, latest change and past year. The list stays in this
            browser.
          </p>
          {undo}
        </div>
        <div className="board-start-action">
          <button
            type="button"
            onClick={() => {
              onRemoved(null);
              onAdd(starters.map(({ listing }) => listing));
            }}
          >
            Start with four examples <span aria-hidden="true">→</span>
          </button>
          <p className="small">{starterNames}</p>
        </div>
      </GlassPanel>
    );
  // The message stays where the card was, so it is in view on a long list.
  const gap = undo && <li className="stock-card stock-removed">{undo}</li>;
  return (
    <section className="stock-board" aria-label="Your stocks">
      <ul className="board-grid" role="list">
        {entries.map((entry, index) => {
          const remove = () => {
            watchlist.remove(entry.listing.id);
            onRemoved({ entry, index });
          };
          const card =
            entry.provider === 'yahoo-finance' ? (
              <StockCard
                listing={entry.listing}
                quote={quotes.get(entry.listing.id)}
                onChart={() => onChart(entry.listing)}
                onRemove={remove}
              />
            ) : (
              <li className="stock-card">
                <CardHead
                  listing={entry.listing}
                  label={`Load ${entry.listing.symbol} from ${providerNames[entry.provider]}`}
                  onOpen={() => onProvider(entry.provider)}
                  onRemove={remove}
                />
                <p className="stock-empty small">
                  Saved from {providerNames[entry.provider]}, which has a
                  limited number of requests. Choose this card to load it there.
                </p>
              </li>
            );
          return (
            <Fragment key={entry.listing.id}>
              {removed?.index === index && gap}
              {card}
            </Fragment>
          );
        })}
        {removed && removed.index >= entries.length && gap}
        <li className="stock-card stock-add">
          <h3>Add a stock</h3>
          {watchlist.full ? (
            <p className="small">
              This list holds {entries.length} stocks. Remove one to add
              another.
            </p>
          ) : (
            <>
              <SymbolSearch
                variant="add"
                search={search}
                cancelSearch={cancelSearch}
                onChoose={add}
              />
              <p className="small">
                Any US, Indian, UK, Hong Kong or Japanese stock.
              </p>
            </>
          )}
        </li>
      </ul>
      {yahoo.length > 0 && (
        <div className="board-foot">
          <p className="small" role="status">
            {waiting
              ? `Getting prices, ${yahoo.length - waiting} of ${yahoo.length} done…`
              : loaded.length
                ? `${yahooName}${hostedPreview ? ', generated for this preview' : ' (unofficial)'} · updated ${new Date(oldest).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · lines show the past year, dashed at its start`
                : failures.length
                  ? ''
                  : 'Prices are not loaded yet.'}
            {failures.length > 0 &&
              !waiting &&
              ` No new price for ${groupFailures(failures)}`}
          </p>
          <label className="small">
            <input
              type="checkbox"
              checked={watchlist.autoPrices}
              onChange={(event) =>
                watchlist.setAutoPrices(event.target.checked)
              }
            />
            Get prices when this page opens
          </label>
          <button
            type="button"
            disabled={waiting > 0 || !online}
            onClick={onRefresh}
          >
            {loaded.length ? 'Refresh prices' : 'Get prices'}
          </button>
          {yahoo.length >= 2 && (
            <button type="button" className="primary" onClick={onCompare}>
              Compare performance <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function CardHead({
  listing,
  label,
  href,
  onOpen,
  onRemove,
}: {
  listing: Listing;
  label: string;
  /** The chart's address, when the stock has one. */
  href?: string;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="stock-head">
      <div>
        <h3>
          {href ? (
            <a
              href={href}
              className="stock-open"
              aria-label={label}
              onClick={(event) => onPlainClick(event, onOpen)}
            >
              {stockName(listing)}
            </a>
          ) : (
            <button
              type="button"
              className="stock-open"
              aria-label={label}
              onClick={onOpen}
            >
              {stockName(listing)}
            </button>
          )}
        </h3>
        <p className="small">
          {[listing.symbol, listing.exchange].filter(Boolean).join(' · ')}
        </p>
      </div>
      <button
        type="button"
        className="star-button"
        aria-label={`Remove ${listing.symbol} from your stocks`}
        title="Remove from your stocks"
        onClick={onRemove}
      >
        <Star />
      </button>
    </div>
  );
}

function StockCard({
  listing,
  quote,
  onChart,
  onRemove,
}: {
  listing: Listing;
  quote: Quote | undefined;
  onChart: () => void;
  onRemove: () => void;
}) {
  const dataset = quote?.dataset ?? null;
  return (
    <li
      className="stock-card"
      aria-busy={quote?.status === 'loading' || undefined}
    >
      <CardHead
        listing={listing}
        label={`Chart ${stockName(listing)} (${listing.symbol})`}
        href={chartAddress(listing.symbol)}
        onOpen={onChart}
        onRemove={onRemove}
      />
      {dataset ? (
        <StockFigures dataset={dataset} />
      ) : quote?.status === 'loading' ? (
        <div className="stock-skeleton" aria-hidden="true" />
      ) : (
        <p className="stock-empty small">
          {quote?.status === 'failed'
            ? 'No price this time. Choose this card to try its chart.'
            : 'Choose Get prices below, or this card for its chart.'}
        </p>
      )}
    </li>
  );
}

function StockFigures({ dataset }: { dataset: Dataset }) {
  const { currency } = dataset.metadata.listing;
  const { close, percent, date } = latestChange(dataset);
  const range = yearRange(dataset);
  const spans = spanReturns(dataset).filter(({ id }) =>
    ['1W', '1M', '1Y'].includes(id),
  );
  // The size that is printed decides the direction, so 0.00% has none.
  const size = percent === null ? null : Math.abs(percent).toFixed(2);
  const tone =
    size === null || size === '0.00'
      ? ''
      : percent! < 0
        ? 'negative'
        : 'positive';
  return (
    <>
      <p className="stock-price">
        <strong>{formatPrice(close, currency)}</strong>
        <span
          className={`quote-pill ${tone}`}
          title={`Latest session, ${date}, against the previous close`}
        >
          {size === null
            ? 'No change yet'
            : `${tone === 'negative' ? '▼ −' : tone ? '▲ +' : ''}${size}%`}
        </span>
      </p>
      <Sparkline closes={yearCloses(dataset)} />
      <dl className="stock-spans">
        {spans.map((span) => (
          <div key={span.id}>
            <dt>
              <abbr title={span.name}>{span.id}</abbr>
            </dt>
            <dd>
              {span.value === null ? '–' : `${formatReturn(span.value)}%`}
            </dd>
          </div>
        ))}
      </dl>
      <p className="small stock-note">
        {range === null
          ? 'Less than a year of history'
          : range.fromHigh > -0.05
            ? 'At its 52-week high'
            : `${Math.abs(range.fromHigh).toFixed(1)}% below its 52-week high`}
      </p>
    </>
  );
}

/** A year of closes. The figures beside it carry the values. */
function Sparkline({ closes }: { closes: readonly number[] }) {
  if (closes.length < 2) return <div className="stock-line" />;
  const points = thin(closes);
  const low = Math.min(...points);
  const reach = Math.max(...points) - low;
  const [width, height, pad] = [240, 56, 5];
  const x = (index: number) =>
    pad + (index * (width - 2 * pad)) / (points.length - 1);
  const y = (value: number) =>
    reach === 0
      ? height / 2
      : height - pad - ((value - low) * (height - 2 * pad)) / reach;
  const line = points
    .map(
      (value, index) =>
        `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`,
    )
    .join('');
  return (
    <svg
      className="stock-line"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="stock-area" d={`${line}V${height}H${pad}Z`} />
      <path
        className="stock-base"
        d={`M${pad} ${y(points[0]!).toFixed(1)}H${width - pad}`}
      />
      <path className="stock-path" d={line} />
    </svg>
  );
}
