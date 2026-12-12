import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, RefObject } from 'react';
import { formatNumber, formatPercent, normalDensity } from '../../quant/quant';
import type {
  ConfidenceInterval,
  HistogramBin,
  Regression,
  ReturnStatistics,
  RiskLevel,
  VolatilitySpells,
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

/** Pairs of returns (`index` across, `stock` up) with the least-squares line. */
export function ReturnScatter({
  fit,
  yTitle,
  xTitle,
  shape = 0.82,
}: {
  fit: Pick<Regression, 'n' | 'alpha' | 'beta' | 'points'>;
  yTitle: string;
  xTitle: string;
  /** Height as a share of the width. */
  shape?: number;
}) {
  const clip = useId();
  const [host, width] = useWidth(520);
  const height = Math.round(Math.min(420, width * shape));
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
        aria-label={`Scatter of ${fit.n} pairs of returns: ${yTitle} against ${xTitle}, with the least-squares line of slope ${formatNumber(fit.beta)}.`}
      >
        <defs>
          <clipPath id={clip}>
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
          clipPath={`url(#${clip})`}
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
          {xTitle}
        </text>
        <text
          className="quant-axis-title"
          transform={`translate(12 ${margin.top + plotHeight / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {yTitle}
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

const shortDate = (date: string, withDay = true) =>
  new Intl.DateTimeFormat('en-GB', {
    ...(withDay ? { day: 'numeric' } : {}),
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

interface LabelledLine {
  key: string;
  className: string;
  value: number;
  label: string;
}

/**
 * The worst 5% of returns as a dot plot, one dot per period, with the
 * historical and the normal-curve Value at Risk drawn across it.
 */
export function TailDots({
  stats,
  level,
  cutoff,
  noun,
}: {
  stats: ReturnStatistics;
  /** The VaR level drawn as lines. */
  level: RiskLevel;
  /** Returns at or below this (the 95% historical VaR) are shown. */
  cutoff: number;
  noun: [string, string];
}) {
  const [host, width] = useWidth(560);
  const margin = { left: 12, right: 12, bottom: 30 };
  const plotWidth = width - margin.left - margin.right;
  const tail = stats.returns
    .filter((item) => item.value <= cutoff)
    .sort((a, b) => a.value - b.value);
  const values = tail.map((item) => item.value);
  const lowest = Math.min(...values, level.normal, level.historical);
  const highest = Math.max(cutoff, level.normal, level.historical);
  const pad = (highest - lowest || 1) * 0.06;
  const low = lowest - pad;
  const high = highest + pad;
  const x = (value: number) =>
    margin.left + ((value - low) / (high - low)) * plotWidth;
  // Each line's label sits on its outer side, kept inside the chart; if the
  // two would still touch, they go on two rows.
  const [leftLine, rightLine] = [
    {
      key: 'normal',
      className: 'quant-normal',
      value: level.normal,
      label: `Normal ${formatPercent(level.normal)}`,
    },
    {
      key: 'actual',
      className: 'quant-var',
      value: level.historical,
      label: `Actual ${formatPercent(level.historical)}`,
    },
  ].sort((a, b) => a.value - b.value) as [LabelledLine, LabelledLine];
  const textWidth = (text: string) => text.length * 6.6;
  const leftEnd = Math.max(
    x(leftLine.value) - 4,
    margin.left + textWidth(leftLine.label),
  );
  const rightStart = Math.min(
    x(rightLine.value) + 4,
    width - margin.right - textWidth(rightLine.label),
  );
  const twoRows = rightStart < leftEnd + 8;
  const top = twoRows ? 40 : 26;
  const labels = [
    { line: leftLine, x: leftEnd, y: twoRows ? 14 : top - 12, anchor: 'end' },
    { line: rightLine, x: rightStart, y: top - 12, anchor: 'start' },
  ] as const;
  // Stack dots that share a column; shrink them when a column grows too tall.
  const maxStack = Math.round(Math.min(240, Math.max(140, width * 0.45)));
  const stack = (radius: number) => {
    const step = 2 * radius + 1;
    const counts = new Map<number, number>();
    return tail.map((item) => {
      const column = Math.round(x(item.value) / step);
      const row = counts.get(column) ?? 0;
      counts.set(column, row + 1);
      return row;
    });
  };
  let radius = 4;
  let rows = stack(radius);
  const tallest = () => Math.max(0, ...rows) + 1;
  while (radius > 1.5 && tallest() * (2 * radius + 1) > maxStack) {
    radius -= 0.5;
    rows = stack(radius);
  }
  const step = 2 * radius + 1;
  // Many equal returns can still overflow; their dots then overlap.
  const rise = Math.min(step, (maxStack - step) / Math.max(1, tallest() - 1));
  const stackHeight = (tallest() - 1) * rise + step;
  const height = top + Math.max(60, stackHeight) + margin.bottom;
  const base = height - margin.bottom;
  const dotX = (value: number) => Math.round(x(value) / step) * step;
  const dotY = (index: number) => base - radius - 1 - rows[index]! * rise;
  const ticks = niceTicks(low, high, width < 420 ? 3 : 5);
  const tickStep = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
  const [hover, setHover] = useState<number | null>(null);
  const active = hover === null ? null : tail[hover]!;
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`The worst ${tail.length} ${noun[1]}, one dot each. One ${noun[0]} in ${level.oneIn} was worse than ${formatPercent(level.historical)}; a normal curve says ${formatPercent(level.normal)}. The worst was ${formatPercent(values[0] ?? 0)}.`}
        onPointerLeave={() => setHover(null)}
      >
        <line
          className="quant-axis"
          x1={margin.left}
          x2={width - margin.right}
          y1={base}
          y2={base}
        />
        {ticks.map((tick) => (
          <text
            key={tick}
            className="quant-tick"
            x={x(tick)}
            y={base + 18}
            textAnchor="middle"
          >
            {tickLabel(tick, tickStep)}
          </text>
        ))}
        {tail.map((item, index) => (
          <circle
            key={item.key}
            className={`quant-dot${item.value <= level.historical ? ' beyond' : ''}${hover === index ? ' active' : ''}`}
            cx={dotX(item.value)}
            cy={dotY(index)}
            r={radius}
          />
        ))}
        {labels.map(({ line, x: labelX, y: labelY, anchor }) => (
          <g key={line.key}>
            <line
              className={line.className}
              x1={x(line.value)}
              x2={x(line.value)}
              y1={top - 6}
              y2={base}
            />
            <text
              className="quant-line-label"
              x={labelX}
              y={labelY}
              textAnchor={anchor}
            >
              {line.label}
            </text>
          </g>
        ))}
        {tail.map((item, index) => (
          <circle
            key={item.key}
            className="quant-hit"
            cx={dotX(item.value)}
            cy={dotY(index)}
            r={Math.max(radius + 2, 6)}
            onPointerEnter={() => setHover(index)}
            onPointerDown={() => setHover(index)}
          >
            <title>{`${shortDate(item.date)}: ${formatPercent(item.value)}`}</title>
          </circle>
        ))}
      </svg>
      <p className="quant-readout small" aria-live="polite">
        {active
          ? `${shortDate(active.date)}: ${formatPercent(active.value)}${active.value <= level.historical ? `, at or beyond the 1-in-${level.oneIn} figure` : ''}.`
          : `Each dot is one of the worst ${noun[1]}: the ${tail.length.toLocaleString('en-US')} at or below the 1-in-20 figure, ${formatPercent(cutoff)}. Point at one to read it.`}
      </p>
    </div>
  );
}

/**
 * Growth of 100 at the actual returns against every period earning the
 * average return: the gap between the two lines is the volatility drag.
 */
export function GrowthLines({
  stats,
  noun,
}: {
  stats: ReturnStatistics;
  noun: [string, string];
}) {
  const [host, width] = useWidth(520);
  const height = width < 420 ? 190 : 210;
  const margin = { left: 44, right: 12, top: 12, bottom: 28 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const { returns } = stats;
  const average = 1 + stats.expected.mean / 100;
  const actual = [100];
  const steady = [100];
  for (const item of returns) {
    actual.push(actual.at(-1)! * (1 + item.value / 100));
    steady.push(steady.at(-1)! * average);
  }
  const lowest = Math.min(...actual, ...steady);
  const highest = Math.max(...actual, ...steady);
  const ticks = niceTicks(lowest, highest, 4);
  const low = Math.min(lowest, ticks[0]!);
  const high = Math.max(highest, ticks.at(-1)!);
  const x = (index: number) =>
    margin.left + (index / Math.max(1, returns.length)) * plotWidth;
  const y = (value: number) =>
    margin.top + (1 - (value - low) / (high - low || 1)) * plotHeight;
  const path = (series: number[]) =>
    series
      .map(
        (value, index) =>
          `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`,
      )
      .join(' ');
  const [hover, setHover] = useState<number | null>(null);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * width;
    const index = Math.round(
      ((position - margin.left) / plotWidth) * returns.length,
    );
    setHover(Math.max(1, Math.min(returns.length, index)));
  };
  const end = returns.length;
  const shown = hover ?? end;
  const label = (value: number) =>
    value >= 1000
      ? Math.round(value).toLocaleString('en-US')
      : value.toFixed(0);
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Growth of 100 over ${returns.length} ${noun[1]}: ${label(actual[end]!)} at the actual returns, ${label(steady[end]!)} if every ${noun[0]} had earned the average.`}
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
              {label(tick)}
            </text>
          </g>
        ))}
        <path className="quant-normal" d={path(steady)} />
        <path className="quant-growth" d={path(actual)} />
        {hover !== null && (
          <g>
            <line
              className="quant-zero"
              x1={x(hover)}
              x2={x(hover)}
              y1={margin.top}
              y2={margin.top + plotHeight}
            />
            <circle
              className="quant-mean"
              cx={x(hover)}
              cy={y(actual[hover]!)}
              r={4}
            />
            <circle
              className="quant-steady"
              cx={x(hover)}
              cy={y(steady[hover]!)}
              r={4}
            />
          </g>
        )}
        <text
          className="quant-tick"
          x={margin.left}
          y={height - 8}
          textAnchor="start"
        >
          {shortDate(returns[0]!.date, false)}
        </text>
        <text
          className="quant-tick"
          x={width - margin.right}
          y={height - 8}
          textAnchor="end"
        >
          {shortDate(returns.at(-1)!.date, false)}
        </text>
      </svg>
      <p className="quant-legend small">
        <span className="quant-legend-item">
          <span className="quant-key line" aria-hidden="true" /> Actual
        </span>
        <span className="quant-legend-item">
          <span className="quant-key curve" aria-hidden="true" /> Every{' '}
          {noun[0]} at the average
        </span>
      </p>
      <p className="quant-readout small" aria-live="polite">
        {`${hover === null ? 'At the end' : shortDate(returns[shown - 1]!.date)}, 100 had become ${label(actual[shown]!)}, against ${label(steady[shown]!)} at the average.`}
      </p>
    </div>
  );
}

/** Rolling volatility through the history, against its long-run level. */
export function VolatilityLine({
  spells,
  noun,
}: {
  spells: VolatilitySpells;
  noun: [string, string];
}) {
  const [host, width] = useWidth(1000);
  const height = width < 420 ? 200 : width < 700 ? 260 : 320;
  const margin = { left: 44, right: 12, top: 12, bottom: 28 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const { rolling, longRun, window: size } = spells;
  const last = rolling.length - 1;
  const highest = Math.max(longRun, ...rolling.map((point) => point.value));
  const ticks = niceTicks(0, highest, 4);
  const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
  const top = Math.max(highest * 1.05, ticks.at(-1)!);
  const x = (index: number) =>
    margin.left + (index / Math.max(1, last)) * plotWidth;
  const y = (value: number) => margin.top + (1 - value / top) * plotHeight;
  const path = rolling
    .map(
      (point, index) =>
        `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`,
    )
    .join(' ');
  const [hover, setHover] = useState<number | null>(null);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * width;
    const index = Math.round(((position - margin.left) / plotWidth) * last);
    setHover(Math.max(0, Math.min(last, index)));
  };
  const percent = (value: number) => formatPercent(value, 1, false);
  const shown = rolling[hover ?? last]!;
  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Volatility a year over each run of ${size} ${noun[1]}: between ${percent(spells.calmest!.value)} and ${percent(spells.wildest!.value)}, against ${percent(longRun)} over the whole history.`}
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
              {tickLabel(tick, step)}
            </text>
          </g>
        ))}
        <path className="quant-growth quant-volatility" d={path} />
        <line
          className="quant-normal"
          x1={margin.left}
          x2={width - margin.right}
          y1={y(longRun)}
          y2={y(longRun)}
        />
        {hover !== null && (
          <g>
            <line
              className="quant-zero"
              x1={x(hover)}
              x2={x(hover)}
              y1={margin.top}
              y2={margin.top + plotHeight}
            />
            <circle
              className="quant-mean"
              cx={x(hover)}
              cy={y(shown.value)}
              r={4}
            />
          </g>
        )}
        <text
          className="quant-tick"
          x={margin.left}
          y={height - 8}
          textAnchor="start"
        >
          {shortDate(rolling[0]!.date, false)}
        </text>
        <text
          className="quant-tick"
          x={width - margin.right}
          y={height - 8}
          textAnchor="end"
        >
          {shortDate(rolling[last]!.date, false)}
        </text>
      </svg>
      <p className="quant-legend small">
        <span className="quant-legend-item">
          <span className="quant-key line" aria-hidden="true" /> Each run of{' '}
          {size} {noun[1]}
        </span>
        <span className="quant-legend-item">
          <span className="quant-key curve" aria-hidden="true" /> Whole history
        </span>
      </p>
      <p className="quant-readout small" aria-live="polite">
        {`The ${size} ${noun[1]} to ${shortDate(shown.date)} swung at ${percent(shown.value)} a year, against ${percent(longRun)} over the whole history.`}
      </p>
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
