import { useMemo } from 'react';
import { Star } from '../../components/Star';
import { GlassPanel } from '../../components/GlassPanel';
import { formatPrice } from '../../data/currency';
import type { Dataset } from '../../data/types';
import { dailySummary } from '../../indicators/summary';
import { formatReturn } from '../../seasonality/seasonality';
import { latestChange, spanReturns, yearRange } from '../../snapshot/snapshot';
import { formatValue } from './readout';

/**
 * The top of the Chart page: the stock and its price, where that price sits
 * in the past year, and how it got there. The price follows the chart's
 * interval; the other two always use the finished daily bars.
 */
export function StockQuote({
  source,
  dataset,
  status,
  saved,
  onToggleSaved,
}: {
  /** The loaded dataset. */
  source: Dataset;
  /** The same dataset at the chart's interval. */
  dataset: Dataset;
  /** Where the price comes from and how far to trust it. */
  status: string;
  /** Whether the stock is one of the saved stocks on the home page. */
  saved?: boolean;
  /** Saves or removes it; absent when the stock cannot be saved. */
  onToggleSaved?: (() => void) | undefined;
}) {
  const { listing, mode, interval } = dataset.metadata;
  const latest = dataset.candles.at(-1)!;
  const { change, percent } = latestChange(dataset);
  const money = (value: number) => formatPrice(value, listing.currency);
  const summary = useMemo(() => dailySummary(source), [source]);
  const range = useMemo(() => yearRange(source), [source]);
  const spans = useMemo(() => spanReturns(source), [source]);
  const values = spans.map((span) => span.value ?? 0);
  const top = Math.max(0, ...values);
  const reach = top - Math.min(0, ...values) || 1;
  const distance = summary.distance200;
  return (
    <section className="summary workspace-summary" aria-label="Dataset summary">
      <div className="quote-strip">
        <GlassPanel className="metric-card summary-price quote-price">
          <div className="quote-top">
            <h2 className="quote-name">
              <span>{listing.name ?? listing.symbol}</span>
              <span className="quote-symbol">{listing.symbol}</span>
            </h2>
            {onToggleSaved && (
              <button
                type="button"
                className="star-button quote-save"
                data-saved={saved ?? false}
                title={
                  saved
                    ? 'On your home page. Choose to remove it.'
                    : 'Shows its price and change on your home page'
                }
                onClick={onToggleSaved}
              >
                <Star />
                {saved ? 'In your stocks' : 'Add to your stocks'}
              </button>
            )}
          </div>
          <strong>{money(latest.close)}</strong>
          <p className="quote-change">
            <span
              className={`quote-pill ${change === null ? '' : change < 0 ? 'negative' : 'positive'}`}
            >
              {change === null
                ? 'Change unavailable'
                : `${change < 0 ? '▼ −' : change > 0 ? '▲ +' : ''}${money(Math.abs(change))}${
                    percent === null
                      ? ''
                      : ` (${percent < 0 ? '−' : percent > 0 ? '+' : ''}${Math.abs(percent).toFixed(2)}%)`
                  }`}
            </span>
            <span className="small">
              {interval === 'daily'
                ? 'Previous-session change'
                : 'Previous-bar change'}
            </span>
          </p>
          <p className="small">
            {latest.time} · {interval}
            {latest.incomplete ? ' · PROVISIONAL' : ''} · {status} · Volume{' '}
            <span title={latest.volume?.toLocaleString('en-US')}>
              {latest.volume === null
                ? 'unavailable'
                : formatValue(latest.volume, 'volume')}
            </span>
          </p>
          <p className="small">
            {mode === 'demo' ? 'SYNTHETIC' : mode.toUpperCase()} ·{' '}
            {listing.exchange ?? 'Exchange unavailable'} ·{' '}
            {listing.currency ?? 'Currency unavailable'} ·{' '}
            {listing.timezone ?? 'Timezone unavailable'}
          </p>
        </GlassPanel>
        <GlassPanel
          className="metric-card quote-year"
          role="region"
          aria-label="Daily coverage metrics"
        >
          <span className="metric-label">52-WEEK RANGE</span>
          {range ? (
            <>
              <div
                className="quote-track"
                role="img"
                aria-label={`The latest close is ${range.position.toFixed(0)}% of the way from the 52-week low to the high`}
              >
                <span style={{ width: `${range.position}%` }} />
                <i style={{ left: `${range.position}%` }} />
              </div>
              <div className="quote-ends">
                <span>
                  <strong>{money(range.low)}</strong> low
                </span>
                <span>
                  <strong>{money(range.high)}</strong> high
                </span>
              </div>
              <p className="small">
                {range.position.toFixed(0)}% of the way up · Finalized daily
                source · {summary.time}
              </p>
            </>
          ) : (
            <p className="small">
              <strong>Unavailable</strong> · Needs 52 weeks of finalized daily
              history
            </p>
          )}
          <p className="quote-average">
            <span className="metric-label">DISTANCE FROM SMA-200</span>
            {distance === null ? (
              <span className="small">
                <strong>Unavailable</strong> · Needs 200 finalized daily bars
                and nonzero average
              </span>
            ) : (
              <strong>
                {distance < 0 ? '−' : '+'}
                {Math.abs(distance).toFixed(2)}%
              </strong>
            )}
          </p>
        </GlassPanel>
        <GlassPanel
          className="metric-card quote-returns"
          role="region"
          aria-label="Returns by period"
        >
          <span className="metric-label">RETURN OVER</span>
          <ul role="list">
            {spans.map((span) => {
              const value = span.value ?? 0;
              return (
                <li
                  key={span.id}
                  title={
                    span.from
                      ? `${span.name}: from the close on ${span.from}`
                      : `${span.name}: not enough history`
                  }
                >
                  <span className="quote-bar" aria-hidden="true">
                    {span.value !== null && (
                      <i
                        className={value < 0 ? 'down' : 'up'}
                        style={{
                          top: `${(100 * (top - Math.max(0, value))) / reach}%`,
                          height: `${(100 * Math.abs(value)) / reach}%`,
                        }}
                      />
                    )}
                    <b style={{ top: `${(100 * top) / reach}%` }} />
                  </span>
                  <span className="quote-span">
                    <abbr title={span.name}>{span.id}</abbr>
                  </span>
                  <strong>
                    {span.value === null ? '–' : `${formatReturn(value)}%`}
                  </strong>
                </li>
              );
            })}
          </ul>
          <p className="small">
            {spans.some((span) => span.value !== null)
              ? `Closing price to ${summary.time}, without dividends`
              : 'Needs finished daily history'}
          </p>
        </GlassPanel>
      </div>
    </section>
  );
}
