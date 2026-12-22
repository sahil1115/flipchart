import { useState } from 'react';
import type { PointerEvent } from 'react';
import { formatNumber, formatPercent } from '../../quant/quant';
import type { Holding, PathPoint } from '../../quant/signals';
import { niceTicks, useWidth } from './chart-kit';

/**
 * The average path after a signal against the average path from any day, over
 * the band where 95% of shifted dates fall. It reads the chosen holding time
 * until another session is pointed at.
 */
export function SignalChart({
  path,
  name,
  holding,
}: {
  path: PathPoint[];
  name: string;
  holding: Holding;
}) {
  const [host, width] = useWidth(620);
  const height = width < 420 ? 210 : 250;
  const margin = { left: 48, right: 12, top: 12, bottom: 40 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const last = path.at(-1)!.session;
  const values = path.flatMap(({ after, anyDay, low, high }) => [
    after,
    anyDay,
    low,
    high,
  ]);
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const ticks = niceTicks(lowest, highest, 5);
  const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
  const bottom = Math.min(lowest, ticks[0]!);
  const top = Math.max(highest, ticks.at(-1)!);
  const x = (session: number) => margin.left + (session / last) * plotWidth;
  const y = (value: number) =>
    margin.top + (1 - (value - bottom) / (top - bottom || 1)) * plotHeight;
  const line = (points: [number, number][]) =>
    points
      .map(
        ([session, value], index) =>
          `${index ? 'L' : 'M'}${x(session).toFixed(1)},${y(value).toFixed(1)}`,
      )
      .join(' ');
  const [hover, setHover] = useState<number | null>(null);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * width;
    const session = Math.round(((position - margin.left) / plotWidth) * last);
    setHover(Math.max(1, Math.min(last, session)));
  };
  const shown = path[hover ?? holding]!;
  const percent = (value: number) => formatPercent(value, 2);
  const inside = shown.after >= shown.low && shown.after <= shown.high;

  return (
    <div className="quant-chart" ref={host}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Average return over the ${last} sessions after “${name}”: ${percent(path.at(-1)!.after)}, against ${percent(path.at(-1)!.anyDay)} from any day.`}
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
              {formatNumber(tick, step < 0.1 ? 2 : step < 1 ? 1 : 0)}%
            </text>
          </g>
        ))}
        <path
          className="signal-band"
          d={`${line(path.map((p) => [p.session, p.high]))} ${line(
            [...path].reverse().map((p) => [p.session, p.low]),
          ).replace('M', 'L')}Z`}
        />
        <line
          className="quant-zero"
          x1={x(shown.session)}
          x2={x(shown.session)}
          y1={margin.top}
          y2={margin.top + plotHeight}
        />
        <path
          className="quant-normal"
          d={line(path.map((p) => [p.session, p.anyDay]))}
        />
        <path
          className="quant-growth"
          d={line(path.map((p) => [p.session, p.after]))}
        />
        <circle
          className="quant-steady"
          cx={x(shown.session)}
          cy={y(shown.anyDay)}
          r={4}
        />
        <circle
          className="quant-mean"
          cx={x(shown.session)}
          cy={y(shown.after)}
          r={4}
        />
        {[0, 5, 10, 15, 21].map((session) => (
          <text
            key={session}
            className="quant-tick"
            x={x(session)}
            y={margin.top + plotHeight + 16}
            textAnchor={session === last ? 'end' : 'middle'}
          >
            {session}
          </text>
        ))}
        <text
          className="quant-axis-title"
          x={margin.left + plotWidth / 2}
          y={height - 6}
          textAnchor="middle"
        >
          Sessions after the signal
        </text>
      </svg>
      <p className="quant-legend small">
        <span className="quant-legend-item">
          <span className="quant-key line" aria-hidden="true" /> After the
          signal
        </span>
        <span className="quant-legend-item">
          <span className="quant-key curve" aria-hidden="true" /> From any day
        </span>
        <span className="quant-legend-item">
          <span className="quant-key signal-key-band" aria-hidden="true" /> 95%
          of shifted dates
        </span>
      </p>
      <p
        className="quant-readout small"
        aria-live="polite"
        data-testid="quant-signal-readout"
      >
        {shown.session} {shown.session === 1 ? 'session' : 'sessions'} after the
        signal: {percent(shown.after)} on average, against{' '}
        {percent(shown.anyDay)} from any day. It is{' '}
        {inside ? 'inside' : 'outside'} the band from {percent(shown.low)} to{' '}
        {percent(shown.high)}.
      </p>
    </div>
  );
}
