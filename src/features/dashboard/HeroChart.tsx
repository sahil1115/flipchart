import { useEffect, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Candle, Dataset } from '../../data/types';
import { niceTicks, shortDate, useWidth } from '../quant/chart-kit';

const ranges = [
  { id: '3M', label: '3M', bars: 63 },
  { id: '6M', label: '6M', bars: 126 },
  { id: '1Y', label: '1Y', bars: 252 },
] as const;
type Range = (typeof ranges)[number]['id'];
/** Bars of the moving average drawn over the candles. */
const averageBars = 20;

const priceText = (value: number, currency?: string | null) => {
  try {
    return new Intl.NumberFormat('en-US', {
      style: currency ? 'currency' : 'decimal',
      currency: (currency === 'GBp' ? 'GBP' : currency) ?? undefined,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(currency === 'GBp' ? value / 100 : value);
  } catch {
    return value.toFixed(2);
  }
};
const percentText = (value: number) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}%`;
const volumeText = (value: number) =>
  new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);

/**
 * The home page's live preview: a real chart of one stock, drawn from data
 * that needs no request (the bundled demo, or the preview's sample prices),
 * with a crosshair to read any day and one click to the full chart.
 */
export function HeroChart({
  load,
  onOpen,
  openLabel,
}: {
  load: () => Promise<Dataset>;
  onOpen: () => void;
  /** Text of the button that opens the full chart. */
  openLabel: string;
}) {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [range, setRange] = useState<Range>('6M');
  useEffect(() => {
    let live = true;
    load()
      .then((loaded) => {
        if (live) setDataset(loaded);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [load]);

  if (failed) return null;
  return (
    <figure className="hero-chart" aria-busy={dataset ? undefined : true}>
      {dataset ? (
        <HeroPlot
          dataset={dataset}
          range={range}
          onRange={setRange}
          onOpen={onOpen}
          openLabel={openLabel}
        />
      ) : (
        <div className="hero-chart-loading">
          <span className="skeleton" />
          <span className="small">Drawing a chart…</span>
        </div>
      )}
    </figure>
  );
}

function HeroPlot({
  dataset,
  range,
  onRange,
  onOpen,
  openLabel,
}: {
  dataset: Dataset;
  range: Range;
  onRange: (range: Range) => void;
  onOpen: () => void;
  openLabel: string;
}) {
  const [host, width] = useWidth(1000);
  const height = width < 420 ? 210 : 260;
  const { listing } = dataset.metadata;
  const all = dataset.candles.filter((candle) => !candle.incomplete);
  const count = ranges.find((item) => item.id === range)!.bars;
  const start = Math.max(0, all.length - count);
  const bars = all.slice(start);
  // The average is worked out on the bars before the window too.
  const average = bars.map((_, i) => {
    const at = start + i;
    if (at + 1 < averageBars) return null;
    let sum = 0;
    for (let j = at + 1 - averageBars; j <= at; j++) sum += all[j]!.close;
    return sum / averageBars;
  });
  const [hover, setHover] = useState<number | null>(null);
  const margin = { left: 8, right: 54, top: 10, bottom: 22 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const priceHeight = plotHeight * 0.78;
  const volumeTop = margin.top + plotHeight * 0.84;
  const volumeHeight = plotHeight * 0.16;
  const low = Math.min(...bars.map((bar) => bar.low));
  const high = Math.max(...bars.map((bar) => bar.high));
  const pad = (high - low) * 0.06 || 1;
  const ticks = niceTicks(low - pad, high + pad, 4).filter(
    (tick) => tick >= low - pad && tick <= high + pad,
  );
  const y = (value: number) =>
    margin.top +
    ((high + pad - value) / (high + pad - (low - pad))) * priceHeight;
  const step = plotWidth / bars.length;
  const x = (index: number) => margin.left + step * (index + 0.5);
  const body = Math.max(1, Math.min(9, step * 0.62));
  const maxVolume = Math.max(...bars.map((bar) => bar.volume ?? 0), 1);
  const path = average
    .map((value, i) =>
      value === null ? '' : `${x(i).toFixed(1)},${y(value).toFixed(1)}`,
    )
    .filter(Boolean)
    .map((point, i) => `${i ? 'L' : 'M'}${point}`)
    .join(' ');
  const first = bars[0]!;
  const last = bars.at(-1)!;
  const change = ((last.close - first.close) / first.close) * 100;
  const shown: Candle = bars[hover ?? bars.length - 1]!;
  const name = listing.name ?? listing.symbol;
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * width;
    const index = Math.floor((position - margin.left) / step);
    setHover(Math.max(0, Math.min(bars.length - 1, index)));
  };
  return (
    <>
      <div className="hero-chart-head">
        <div className="hero-chart-name">
          <strong>{name}</strong>
          <span>
            {listing.symbol}
            {listing.exchange ? ` · ${listing.exchange}` : ''} · daily
          </span>
        </div>
        <div className="hero-chart-price">
          <strong>{priceText(last.close, listing.currency)}</strong>
          <span className={change >= 0 ? 'is-up' : 'is-down'}>
            <span aria-hidden="true">{change >= 0 ? '▲' : '▼'}</span>{' '}
            {percentText(change)} in {range}
          </span>
        </div>
      </div>
      <div className="hero-chart-tools">
        <div className="segmented" role="group" aria-label="Preview range">
          {ranges.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={range === item.id}
              onClick={() => {
                setHover(null);
                onRange(item.id);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="hero-chart-key small">
          <span className="hero-key-line" aria-hidden="true" /> {averageBars}
          -day average
        </span>
      </div>
      <div className="hero-chart-plot" ref={host}>
        <svg
          key={range}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${name}, daily candles for ${range}: ${priceText(first.close, listing.currency)} on ${shortDate(first.time)} to ${priceText(last.close, listing.currency)} on ${shortDate(last.time)}, ${percentText(change)}.`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((tick) => (
            <g key={tick} className="hero-grid">
              <line
                x1={margin.left}
                x2={width - margin.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text x={width - margin.right + 6} y={y(tick)} dy="0.32em">
                {tick.toLocaleString('en-US')}
              </text>
            </g>
          ))}
          <g className="hero-volume">
            {bars.map((bar, i) => {
              const size = ((bar.volume ?? 0) / maxVolume) * volumeHeight;
              return (
                <rect
                  key={bar.time}
                  className={bar.close >= bar.open ? 'up' : 'down'}
                  x={x(i) - body / 2}
                  y={volumeTop + volumeHeight - size}
                  width={body}
                  height={Math.max(0.5, size)}
                />
              );
            })}
          </g>
          <g className="hero-candles">
            {bars.map((bar, i) => {
              const up = bar.close >= bar.open;
              const top = y(Math.max(bar.open, bar.close));
              const bottom = y(Math.min(bar.open, bar.close));
              return (
                <g key={bar.time} className={up ? 'up' : 'down'}>
                  <line x1={x(i)} x2={x(i)} y1={y(bar.high)} y2={y(bar.low)} />
                  <rect
                    x={x(i) - body / 2}
                    y={top}
                    width={body}
                    height={Math.max(1, bottom - top)}
                    rx={body > 4 ? 1 : 0}
                  />
                </g>
              );
            })}
          </g>
          {path && <path className="hero-average" d={path} pathLength={1} />}
          {hover !== null && (
            <g className="hero-cross">
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={margin.top}
                y2={volumeTop + volumeHeight}
              />
              <line
                x1={margin.left}
                x2={width - margin.right}
                y1={y(shown.close)}
                y2={y(shown.close)}
              />
              <rect
                className="hero-tag"
                x={width - margin.right + 2}
                y={y(shown.close) - 9}
                width={margin.right - 4}
                height={18}
                rx={5}
              />
              <text
                className="hero-tag-text"
                x={width - margin.right / 2}
                y={y(shown.close)}
                dy="0.34em"
                textAnchor="middle"
              >
                {shown.close.toFixed(2)}
              </text>
            </g>
          )}
          <circle
            className="hero-last"
            cx={x(hover ?? bars.length - 1)}
            cy={y(shown.close)}
            r={4}
          />
          <text className="hero-date" x={margin.left} y={height - 6}>
            {shortDate(first.time)}
          </text>
          <text
            className="hero-date"
            x={width - margin.right}
            y={height - 6}
            textAnchor="end"
          >
            {shortDate(last.time)}
          </text>
        </svg>
      </div>
      <figcaption className="hero-chart-foot">
        <p className="small hero-readout" aria-live="polite">
          <strong>{shortDate(shown.time)}</strong> O {priceText(shown.open)} · H{' '}
          {priceText(shown.high)} · L {priceText(shown.low)} · C{' '}
          {priceText(shown.close)}
          {shown.volume !== null && ` · Vol ${volumeText(shown.volume)}`}
        </p>
        <button type="button" className="primary" onClick={onOpen}>
          {openLabel} <span aria-hidden="true">→</span>
        </button>
      </figcaption>
    </>
  );
}
