import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { formatNumber, formatPercent, normalDensity } from '../../quant/quant';
import type {
  ConfidenceInterval,
  HistogramBin,
  Regression,
  ReturnStatistics,
} from '../../quant/quant';

/** The element's width, clamped, so SVG text stays the same size on phones. */
function useWidth(max: number): [RefObject<HTMLDivElement | null>, number] {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(max);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const update = () =>
      setWidth(Math.round(Math.min(max, Math.max(280, node.clientWidth))));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [max]);
  return [host, width];
}

/** Round tick values covering [low, high]. */
function niceTicks(low: number, high: number, count = 5) {
  if (!(high > low)) return [low];
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ??
    10 * power;
  const ticks: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high + step * 1e-9; v += step)
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return ticks;
}
const tickLabel = (value: number, step: number) =>
  `${formatNumber(value, step < 0.1 ? 2 : step < 1 ? 1 : 0)}%`;

/** Bars of actual returns with the normal curve of the same mean and σ. */
export function ReturnHistogram({
  stats,
  bins,
  noun,
}: {
  stats: ReturnStatistics;
  bins: HistogramBin[];
  /** Singular and plural, e.g. ['day', 'days']. */
  noun: [string, string];
}) {
  const [host, width] = useWidth(760);
  const height = width < 520 ? 240 : 280;
  const margin = { left: 44, right: 12, top: 12, bottom: 34 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const low = bins[0]!.from;
  const high = bins.at(-1)!.to;
  const binWidth = bins[0]!.to - bins[0]!.from || 1;
  const { mean } = stats.expected;
  const sd = stats.variance.sd;
  const n = stats.returns.length;
  const curve = (value: number) =>
    sd > 0 ? (n * binWidth * normalDensity((value - mean) / sd)) / sd : 0;
  const top = Math.max(1, ...bins.map((bin) => bin.count), curve(mean));
  const x = (value: number) =>
    margin.left + ((value - low) / (high - low || 1)) * plotWidth;
  const y = (count: number) => margin.top + plotHeight * (1 - count / top);
  const xTicks = niceTicks(low, high, width < 520 ? 4 : 7);
  const xStep = xTicks.length > 1 ? xTicks[1]! - xTicks[0]! : 1;
  const yTicks = niceTicks(0, top, 4).filter((tick) => Number.isInteger(tick));
  const samples = Array.from(
    { length: 121 },
    (_, i) => low + ((high - low) * i) / 120,
  );
  const path = samples
    .map(
      (value, i) =>
        `${i ? 'L' : 'M'}${x(value).toFixed(1)},${y(curve(value)).toFixed(1)}`,
    )
    .join(' ');
  const [hover, setHover] = useState<number | null>(null);
  const active = hover === null ? null : bins[hover]!;
  const range = (bin: HistogramBin) =>
    bin.open === 'low'
      ? `below ${formatPercent(bin.to)}`
      : bin.open === 'high'
        ? `above ${formatPercent(bin.from)}`
        : `${formatPercent(bin.from)} to ${formatPercent(bin.to)}`;
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Histogram of ${n} returns with a normal curve of the same mean and standard deviation. The tallest bar holds ${Math.max(...bins.map((bin) => bin.count))} ${noun[1]}.`}
        onPointerLeave={() => setHover(null)}
      >
        {yTicks.map((tick) => (
          <g key={tick} className="quant-grid-line">
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text x={margin.left - 6} y={y(tick)} dy="0.32em" textAnchor="end">
              {tick}
            </text>
          </g>
        ))}
        {bins.map((bin, index) => {
          const left = x(bin.from) + 1;
          const barWidth = Math.max(1, x(bin.to) - x(bin.from) - 2);
          return (
            <g key={index}>
              <rect
                className={`quant-bar${hover === index ? ' active' : ''}`}
                x={left}
                width={barWidth}
                y={y(bin.count)}
                height={Math.max(0, y(0) - y(bin.count))}
                rx={Math.min(3, barWidth / 2)}
              />
              <rect
                className="quant-hit"
                x={x(bin.from)}
                width={x(bin.to) - x(bin.from)}
                y={margin.top}
                height={plotHeight}
                onPointerEnter={() => setHover(index)}
                onPointerDown={() => setHover(index)}
              >
                <title>{`${range(bin)}: ${bin.count} ${bin.count === 1 ? noun[0] : noun[1]} (normal curve: ${bin.expected.toFixed(1)})`}</title>
              </rect>
            </g>
          );
        })}
        <path className="quant-normal" d={path} />
        <line
          className="quant-axis"
          x1={margin.left}
          x2={width - margin.right}
          y1={y(0)}
          y2={y(0)}
        />
        {xTicks.map((tick) => (
          <text
            key={tick}
            className="quant-tick"
            x={x(tick)}
            y={height - margin.bottom + 18}
            textAnchor="middle"
          >
            {tickLabel(tick, xStep)}
          </text>
        ))}
      </svg>
      <p className="quant-readout small" aria-live="polite">
        {active
          ? `${range(active)}: ${active.count} ${active.count === 1 ? noun[0] : noun[1]}; a normal curve would put ${active.expected.toFixed(1)} here.`
          : `Point at a bar to read it. The end bars also hold every return beyond them.`}
      </p>
    </div>
  );
}

/** Stock returns against index returns with the least-squares line. */
export function ReturnScatter({
  fit,
  stockLabel,
  indexLabel,
}: {
  fit: Regression;
  stockLabel: string;
  indexLabel: string;
}) {
  const [host, width] = useWidth(520);
  const height = Math.round(Math.min(420, width * 0.82));
  const margin = { left: 48, right: 12, top: 12, bottom: 40 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  // Scale to the 1st–99th percentile so one crash does not squash the cloud.
  const spread = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
    const reach = Math.max(Math.abs(at(0.01)), Math.abs(at(0.99))) * 1.15;
    return reach > 0 ? reach : 1;
  };
  const xReach = spread(fit.points.map((point) => point.index));
  const yReach = spread(fit.points.map((point) => point.stock));
  const x = (value: number) =>
    margin.left + ((value + xReach) / (2 * xReach)) * plotWidth;
  const y = (value: number) =>
    margin.top + (1 - (value + yReach) / (2 * yReach)) * plotHeight;
  const clamp = (value: number, reach: number) =>
    Math.max(-reach, Math.min(reach, value));
  const xTicks = niceTicks(-xReach, xReach, width < 420 ? 4 : 6);
  const yTicks = niceTicks(-yReach, yReach, 6);
  const xStep = xTicks.length > 1 ? xTicks[1]! - xTicks[0]! : 1;
  const yStep = yTicks.length > 1 ? yTicks[1]! - yTicks[0]! : 1;
  // The fitted line, cut to the plot box.
  const lineAt = (value: number) => fit.alpha + fit.beta * value;
  const outside = fit.points.filter(
    (point) => Math.abs(point.index) > xReach || Math.abs(point.stock) > yReach,
  ).length;
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Scatter of ${fit.n} pairs of returns: ${stockLabel} against ${indexLabel}, with the least-squares line of slope ${formatNumber(fit.beta)}.`}
      >
        <defs>
          <clipPath id="quant-scatter-clip">
            <rect
              x={margin.left}
              y={margin.top}
              width={plotWidth}
              height={plotHeight}
            />
          </clipPath>
        </defs>
        {xTicks.map((tick) => (
          <g key={`x${tick}`} className="quant-grid-line">
            <line
              x1={x(tick)}
              x2={x(tick)}
              y1={margin.top}
              y2={margin.top + plotHeight}
            />
            <text
              x={x(tick)}
              y={height - margin.bottom + 16}
              textAnchor="middle"
            >
              {tickLabel(tick, xStep)}
            </text>
          </g>
        ))}
        {yTicks.map((tick) => (
          <g key={`y${tick}`} className="quant-grid-line">
            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text x={margin.left - 6} y={y(tick)} dy="0.32em" textAnchor="end">
              {tickLabel(tick, yStep)}
            </text>
          </g>
        ))}
        <line
          className="quant-axis"
          x1={x(0)}
          x2={x(0)}
          y1={margin.top}
          y2={margin.top + plotHeight}
        />
        <line
          className="quant-axis"
          x1={margin.left}
          x2={width - margin.right}
          y1={y(0)}
          y2={y(0)}
        />
        <g className="quant-points">
          {fit.points.map((point) => (
            <circle
              key={point.key}
              cx={x(clamp(point.index, xReach))}
              cy={y(clamp(point.stock, yReach))}
              r={fit.points.length > 1500 ? 1.8 : 2.6}
            />
          ))}
        </g>
        <line
          className="quant-fit"
          clipPath="url(#quant-scatter-clip)"
          x1={x(-xReach)}
          y1={y(lineAt(-xReach))}
          x2={x(xReach)}
          y2={y(lineAt(xReach))}
        />
        <text
          className="quant-axis-title"
          x={margin.left + plotWidth / 2}
          y={height - 4}
          textAnchor="middle"
        >
          {indexLabel} return
        </text>
        <text
          className="quant-axis-title"
          transform={`translate(12 ${margin.top + plotHeight / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {stockLabel} return
        </text>
      </svg>
      {outside > 0 && (
        <p className="quant-readout small">
          {outside} extreme {outside === 1 ? 'pair is' : 'pairs are'} drawn at
          the edge so the rest stay readable; all are in the figures.
        </p>
      )}
    </div>
  );
}

/** The 95% interval for the mean as a bar, with zero marked. */
export function IntervalBar({
  interval,
  unit,
}: {
  interval: ConfidenceInterval;
  unit: string;
}) {
  const [host, width] = useWidth(420);
  const height = 64;
  const pad = 16;
  const reach =
    Math.max(Math.abs(interval.low), Math.abs(interval.high), 1e-9) * 1.25;
  const x = (value: number) =>
    pad + ((value + reach) / (2 * reach)) * (width - 2 * pad);
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`95% interval for the average ${unit} return: ${formatPercent(interval.low, 3)} to ${formatPercent(interval.high, 3)}, average ${formatPercent(interval.mean, 3)}.`}
      >
        <line
          className="quant-axis"
          x1={pad}
          x2={width - pad}
          y1={32}
          y2={32}
        />
        <line className="quant-zero" x1={x(0)} x2={x(0)} y1={12} y2={52} />
        <text className="quant-tick" x={x(0)} y={62} textAnchor="middle">
          0
        </text>
        <rect
          className="quant-interval"
          x={x(interval.low)}
          y={26}
          width={Math.max(2, x(interval.high) - x(interval.low))}
          height={12}
          rx={6}
        >
          <title>{`${formatPercent(interval.low, 3)} to ${formatPercent(interval.high, 3)}`}</title>
        </rect>
        <circle className="quant-mean" cx={x(interval.mean)} cy={32} r={5}>
          <title>{`Average ${formatPercent(interval.mean, 3)}`}</title>
        </circle>
      </svg>
    </div>
  );
}
