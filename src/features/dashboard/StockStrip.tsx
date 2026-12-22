import { useEffect, useRef } from 'react';
import { chartAddress, onPlainClick } from '../../app/address';
import { latestChange } from '../../snapshot/snapshot';
import type { Quotes } from '../../watchlist/quotes';
import type { Listing } from '../../data/types';
import { stockName } from './stock-name';

/** The saved stocks above a chart: the next one is a click, not a search. */
export function StockStrip({
  stocks,
  quotes,
  current,
  onChart,
  onAll,
}: {
  stocks: readonly Listing[];
  quotes: Quotes;
  /** The charted listing's id. */
  current: string;
  onChart: (listing: Listing) => void;
  onAll: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // A long list scrolls sideways; the charted stock stays in sight.
  useEffect(() => {
    const row = list.current;
    const item = row?.querySelector('[aria-current]');
    if (!row || !item) return;
    const [outer, inner] = [row, item].map((node) =>
      node.getBoundingClientRect(),
    );
    if (inner!.left < outer!.left || inner!.right > outer!.right)
      row.scrollLeft += inner!.left - outer!.left - 8;
  }, [current]);
  return (
    <nav className="stock-strip" aria-label="Your stocks">
      <button type="button" className="stock-strip-all" onClick={onAll}>
        <span aria-hidden="true">←</span> Your stocks
      </button>
      <ul role="list" ref={list}>
        {stocks.map((listing) => {
          const dataset = quotes.get(listing.id)?.dataset;
          const percent = dataset ? latestChange(dataset).percent : null;
          const size = percent === null ? null : Math.abs(percent).toFixed(2);
          const flat = size === null || size === '0.00';
          return (
            <li key={listing.id}>
              <a
                href={chartAddress(listing.symbol)}
                title={stockName(listing)}
                aria-current={listing.id === current ? 'true' : undefined}
                onClick={(event) =>
                  onPlainClick(event, () => {
                    if (listing.id !== current) onChart(listing);
                  })
                }
              >
                {listing.symbol}
                {size !== null && (
                  <span
                    className={
                      flat ? '' : percent! < 0 ? 'negative' : 'positive'
                    }
                  >
                    {flat ? '' : percent! < 0 ? '−' : '+'}
                    {size}%
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
