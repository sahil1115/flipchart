import { useMemo, useState } from 'react';
import type { PointerEvent } from 'react';
import { formatNumber, formatPercent } from '../../quant/quant';
import type { StopOutcome, StopTest } from '../../quant/stops';
import { niceTicks, shortDate, useWidth } from './chart-kit';
import { outcomeWords, tradeSentence } from './stop-words';

/**
 * The closes over the history, with a strip below that shows, for the trade
 * bought at each close, which level came first. Hovering an entry draws its
 * target and stop.
 */
export function StopChart({ test }: { test: StopTest }) {
  const [host, width] = useWidth(1000);
  const priceHeight = width < 420 ? 170 : width < 700 ? 220 : 260;
  const strip = 16;
  const margin = { left: 52, right: 12, top: 12, bottom: 28 };
  const height = margin.top + priceHeight + 10 + strip + margin.bottom;
  const plotWidth = width - margin.left - margin.right;
  const { sessions, trades } = test;
  const last = sessions.length - 1;
  const byStart = useMemo(
    () => new Map(trades.map((trade) => [trade.start, trade])),
    [trades],
  );
  const closes = sessions.map((session) => session.close);
  const lowest = Math.min(...closes);
  const highest = Math.max(...closes);
  const ticks = niceTicks(lowest, highest, 4);
  const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : highest || 1;
  const bottom = Math.min(lowest, ticks[0]!);
  const top = Math.max(highest, ticks.at(-1)!);
  const span = top - bottom || 1;
  const x = (index: number) =>
    margin.left + (index / Math.max(1, last)) * plotWidth;
  const y = (value: number) =>
    margin.top + (1 - (value - bottom) / span) * priceHeight;
  const line = closes
    .map(
      (close, index) =>
        `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(close).toFixed(1)}`,
    )
    .join(' ');
  // One path per outcome keeps the strip to a handful of elements.
  const stripTop = margin.top + priceHeight + 10;
  const cell = Math.max(plotWidth / Math.max(1, last), 1);
  const bands = useMemo(() => {
    const paths: Record<StopOutcome | 'open', string[]> = {
      target: [],
      stop: [],
      both: [],
      timeout: [],
      open: [],
    };
    for (let index = 0; index <= last; index++) {
      const trade = byStart.get(index);
      const left = margin.left + (index / Math.max(1, last)) * plotWidth;
      paths[trade?.outcome ?? 'open'].push(
        `M${(left - cell / 2).toFixed(2)},${stripTop}h${cell.toFixed(2)}v${strip}h${(-cell).toFixed(2)}z`,
      );
    }
    return paths;
  }, [byStart, last, margin.left, plotWidth, cell, stripTop]);

  const [hover, setHover] = useState<number | null>(null);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * width;
    const index = Math.round(((position - margin.left) / plotWidth) * last);
    setHover(Math.max(0, Math.min(last, index)));
  };
  const shown = hover ?? null;
  const trade = shown === null ? undefined : byStart.get(shown);
  const entry = shown === null ? null : sessions[shown]!;
  const end = trade ? trade.end : last;
  const { target, stop } = test.rule;
  const tickText = (value: number) =>
    formatNumber(value, step < 1 ? 2 : step < 10 ? 1 : 0);
  const share = (count: number) =>
    formatPercent((100 * count) / Math.max(1, trades.length), 0, false);

  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Closes from ${shortDate(sessions[0]!.date)} to ${shortDate(sessions[last]!.date)}, with the outcome of buying at each close: target first ${share(test.counts.target)}, stop first ${share(test.counts.stop + test.counts.both)}${test.counts.timeout ? `, timed out ${share(test.counts.timeout)}` : ''}; ${test.open} still open.`}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((tick) => (
          <g key={tick} className="quant-grid-line">
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text x={margin.left - 6} y={y(tick)} dy="0.32em" textAnchor="end">
              {tickText(tick)}
            </text>
          </g>
        ))}
        <path className="quant-growth stop-price" d={line} />
        {(Object.keys(bands) as (keyof typeof bands)[]).map((outcome) => (
          <path
            key={outcome}
            className={`stop-band stop-${outcome}`}
            d={bands[outcome].join('')}
          />
        ))}
        {entry && shown !== null && (
          <g className="stop-hover">
            <rect
              className="stop-window"
              x={x(shown)}
              y={margin.top}
              width={Math.max(1, x(end) - x(shown))}
              height={priceHeight}
            />
            <line
              className="stop-level stop-level-target"
              x1={x(shown)}
              x2={x(end)}
              y1={y(entry.close * (1 + target / 100))}
              y2={y(entry.close * (1 + target / 100))}
            />
            <line
              className="stop-level stop-level-stop"
              x1={x(shown)}
              x2={x(end)}
              y1={y(entry.close * (1 - stop / 100))}
              y2={y(entry.close * (1 - stop / 100))}
            />
            <line
              className="quant-zero"
              x1={x(shown)}
              x2={x(shown)}
              y1={margin.top}
              y2={stripTop + strip}
            />
            <circle
              className="quant-mean"
              cx={x(shown)}
              cy={y(entry.close)}
              r={4}
            />
            {trade && (
              <circle
                className={`stop-exit stop-exit-${trade.outcome}`}
                cx={x(trade.end)}
                cy={y(entry.close * (1 + trade.result / 100))}
                r={4}
              />
            )}
          </g>
        )}
        <text
          className="quant-tick"
          x={margin.left}
          y={height - 8}
          textAnchor="start"
        >
          {shortDate(sessions[0]!.date, false)}
        </text>
        <text
          className="quant-tick"
          x={width - margin.right}
          y={height - 8}
          textAnchor="end"
        >
          {shortDate(sessions[last]!.date, false)}
        </text>
      </svg>
      <p className="quant-legend small">
        <span className="quant-legend-item">
          <span className="quant-key line" aria-hidden="true" /> Close
        </span>
        {(['target', 'stop', 'both', 'timeout'] as const)
          .filter(
            (outcome) => outcome !== 'timeout' || test.rule.limit !== null,
          )
          .map((outcome) => (
            <span key={outcome} className="quant-legend-item">
              <span
                className={`quant-key stop-key stop-${outcome}`}
                aria-hidden="true"
              />{' '}
              {outcomeWords[outcome]}
            </span>
          ))}
        <span className="quant-legend-item">
          <span className="quant-key stop-key stop-open" aria-hidden="true" />{' '}
          Still open
        </span>
      </p>
      <p
        className="quant-readout small"
        aria-live="polite"
        data-testid="quant-stop-readout"
      >
        {shown === null
          ? 'Each mark in the strip is a trade bought at that close. Hover or tap the chart to see one.'
          : tradeSentence(test, shown, trade)}
      </p>
    </div>
  );
}
