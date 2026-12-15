import { useState } from 'react';
import type { PointerEvent } from 'react';
import { formatSigma, gapWords } from '../../pairs/pairs';
import type { PairCheck } from '../../pairs/pairs';
import { formatNumber } from '../../quant/quant';
import { niceTicks, shortDate, useWidth } from '../quant/chart-kit';

const margin = { left: 44, right: 12, top: 12, bottom: 28 };

/** Hover or touch picks the nearest session; leaving shows the latest. */
function useHover(width: number, last: number) {
  const [hover, setHover] = useState<number | null>(null);
  const plotWidth = width - margin.left - margin.right;
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * width;
    const index = Math.round(((position - margin.left) / plotWidth) * last);
    setHover(Math.max(0, Math.min(last, index)));
  };
  return {
    hover,
    handlers: {
      onPointerMove: pick,
      onPointerDown: pick,
      onPointerLeave: () => setHover(null),
    },
    x: (index: number) => margin.left + (index / Math.max(1, last)) * plotWidth,
  };
}

function DateEnds({
  first,
  last,
  width,
  height,
}: {
  first: string;
  last: string;
  width: number;
  height: number;
}) {
  return (
    <>
      <text className="quant-tick" x={margin.left} y={height - 8}>
        {shortDate(first, false)}
      </text>
      <text
        className="quant-tick"
        x={width - margin.right}
        y={height - 8}
        textAnchor="end"
      >
        {shortDate(last, false)}
      </text>
    </>
  );
}

/**
 * The spread in standard deviations from its average, with the usual band
 * (±1σ) shaded and ±2σ marked. A pair that is tied keeps crossing zero.
 */
export function SpreadChart({ check }: { check: PairCheck }) {
  const [host, width] = useWidth(1400);
  const height = width < 420 ? 200 : width < 700 ? 240 : 280;
  const plotHeight = height - margin.top - margin.bottom;
  const points = check.spread;
  const last = points.length - 1;
  const { hover, handlers, x } = useHover(width, last);
  const reach = Math.max(
    3,
    Math.ceil(Math.max(...points.map((point) => Math.abs(point.z)))),
  );
  const y = (z: number) =>
    margin.top + ((reach - z) / (2 * reach)) * plotHeight;
  const ticks = Array.from(
    { length: 2 * reach + 1 },
    (_, i) => reach - i,
  ).filter((tick) => reach <= 4 || tick % 2 === 0);
  const path = points
    .map(
      (point, index) =>
        `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point.z).toFixed(1)}`,
    )
    .join(' ');
  const shown = points[hover ?? last]!;
  const [a, b] = check.symbols;
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`The gap between ${a} and ${b} in standard deviations, ${shortDate(points[0]!.date)} to ${shortDate(points[last]!.date)}: it crossed its average ${check.crossings} times and is ${formatSigma(check.zNow)} now.`}
        {...handlers}
      >
        <rect
          className="pair-band"
          x={margin.left}
          y={y(1)}
          width={width - margin.left - margin.right}
          height={y(-1) - y(1)}
        />
        {ticks.map((tick) => (
          <g key={tick} className="quant-grid-line">
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text x={margin.left - 6} y={y(tick)} dy="0.32em" textAnchor="end">
              {tick === 0 ? '0' : `${tick > 0 ? '+' : '−'}${Math.abs(tick)}σ`}
            </text>
          </g>
        ))}
        {[2, -2].map((limit) => (
          <line
            key={limit}
            className="pair-limit"
            x1={margin.left}
            x2={width - margin.right}
            y1={y(limit)}
            y2={y(limit)}
          />
        ))}
        <line
          className="quant-zero"
          x1={margin.left}
          x2={width - margin.right}
          y1={y(0)}
          y2={y(0)}
        />
        <path className="quant-growth quant-volatility" d={path} />
        {hover !== null && (
          <line
            className="quant-zero"
            x1={x(hover)}
            x2={x(hover)}
            y1={margin.top}
            y2={margin.top + plotHeight}
          />
        )}
        <circle
          className="quant-mean"
          cx={x(hover ?? last)}
          cy={y(shown.z)}
          r={4}
        />
        <DateEnds
          first={points[0]!.date}
          last={points[last]!.date}
          width={width}
          height={height}
        />
      </svg>
      <p className="quant-legend small">
        <span className="quant-legend-item">
          <span className="quant-key line" aria-hidden="true" /> Gap, ln {a} −
          β·ln {b}, in σ
        </span>
        <span className="quant-legend-item">
          <span className="quant-key pair-key-band" aria-hidden="true" /> Within
          1σ
        </span>
        <span className="quant-legend-item">
          <span className="quant-key pair-key-limit" aria-hidden="true" /> 2σ
        </span>
      </p>
      <p className="quant-readout small" aria-live="polite">
        {`${hover === null ? 'Latest, ' : ''}${shortDate(shown.date)}: ${formatSigma(shown.z)}, ${gapWords(check.symbols, shown.z)}.`}
      </p>
    </div>
  );
}

/** The Kalman hedge ratio session by session, against the fixed one. */
export function RatioChart({ check }: { check: PairCheck }) {
  const [host, width] = useWidth(1400);
  const height = width < 420 ? 180 : 220;
  const plotHeight = height - margin.top - margin.bottom;
  const points = check.ratios;
  const last = points.length - 1;
  const { hover, handlers, x } = useHover(width, last);
  const values = [check.ratio, ...points.map((point) => point.ratio)];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max((high - low) * 0.08, 0.02);
  const ticks = niceTicks(low - pad, high + pad, 4);
  const bottom = Math.min(low - pad, ticks[0]!);
  const top = Math.max(high + pad, ticks.at(-1)!);
  const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
  const y = (value: number) =>
    margin.top + ((top - value) / (top - bottom)) * plotHeight;
  const path = points
    .map(
      (point, index) =>
        `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point.ratio).toFixed(1)}`,
    )
    .join(' ');
  const shown = points[hover ?? last]!;
  // Enough decimals that every tick reads exactly (0.25, not 0.3).
  const digits =
    [0, 1, 2, 3].find(
      (places) =>
        Math.abs(step * 10 ** places - Math.round(step * 10 ** places)) < 1e-6,
    ) ?? 3;
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Hedge ratio session by session: between ${formatNumber(Math.min(...points.map((point) => point.ratio)))} and ${formatNumber(Math.max(...points.map((point) => point.ratio)))}, against ${formatNumber(check.ratio)} fixed over the whole period.`}
        {...handlers}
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
              {formatNumber(tick, digits)}
            </text>
          </g>
        ))}
        <line
          className="quant-normal"
          x1={margin.left}
          x2={width - margin.right}
          y1={y(check.ratio)}
          y2={y(check.ratio)}
        />
        <path className="quant-growth quant-volatility" d={path} />
        {hover !== null && (
          <line
            className="quant-zero"
            x1={x(hover)}
            x2={x(hover)}
            y1={margin.top}
            y2={margin.top + plotHeight}
          />
        )}
        <circle
          className="quant-mean"
          cx={x(hover ?? last)}
          cy={y(shown.ratio)}
          r={4}
        />
        <DateEnds
          first={points[0]!.date}
          last={points[last]!.date}
          width={width}
          height={height}
        />
      </svg>
      <p className="quant-legend small">
        <span className="quant-legend-item">
          <span className="quant-key line" aria-hidden="true" /> Session by
          session (Kalman filter)
        </span>
        <span className="quant-legend-item">
          <span className="quant-key curve" aria-hidden="true" /> One ratio for
          the whole period
        </span>
      </p>
      <p className="quant-readout small" aria-live="polite">
        {`${hover === null ? 'Latest, ' : ''}${shortDate(shown.date)}: ${formatNumber(shown.ratio)}, against ${formatNumber(check.ratio)} for the whole period.`}
      </p>
    </div>
  );
}
