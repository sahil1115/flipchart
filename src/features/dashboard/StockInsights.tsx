import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { GlassPanel } from '../../components/GlassPanel';
import { cellColors } from '../../correlation/heatmap';
import type { HeatmapPalette } from '../../correlation/heatmap';
import type { Dataset } from '../../data/types';
import type { Parameters } from '../../indicators/core';
import { safeToday } from '../../providers/twelve-data';
import { hostedPreview } from '../../sample/preview';
import { formatReturn, monthNames } from '../../seasonality/seasonality';
import { readStock } from '../../snapshot/snapshot';
import type {
  Finding,
  MonthPreview,
  RiskPreview,
} from '../../snapshot/snapshot';
import { SignalsNow } from './SignalsNow';

export type StockPage = 'monthly' | 'quant';
/** A part of a page to open it at. */
export type StockSection = 'signals';

const marks: Record<Finding['tone'], string> = {
  up: '▲',
  down: '▼',
  level: '●',
};

/**
 * What the chart above shows in words, and a first look at this stock on the
 * Monthly returns and Quant analysis pages, drawn from the loaded prices. A
 * card opens its page with the stock already there. Below them, the signals
 * on the chart now and what the earlier ones were worth.
 */
export function StockInsights({
  dataset,
  parameters,
  palette,
  onOpen,
}: {
  dataset: Dataset;
  parameters: Parameters;
  palette: HeatmapPalette;
  onOpen: (page: StockPage, section?: StockSection) => void;
}) {
  const { symbol, timezone } = dataset.metadata.listing;
  const today = safeToday(timezone);
  const reading = useMemo(() => readStock(dataset, today), [dataset, today]);
  if (!reading) return null;
  const { findings, months, risk } = reading;
  if (!findings.length && !months && !risk) return null;
  return (
    <section className="stock-insights" aria-label={`${symbol} at a glance`}>
      {findings.length > 0 && (
        <GlassPanel className="insight-card insight-reading">
          <h2>{symbol} in plain English</h2>
          <ul role="list">
            {findings.map((finding) => (
              <li key={finding.id}>
                <span
                  className={`insight-mark ${finding.tone}`}
                  aria-hidden="true"
                >
                  {marks[finding.tone]}
                </span>
                <span>
                  <strong>{finding.title}</strong>
                  <span className="small">{finding.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="small insight-note">
            {hostedPreview && 'Sample prices. '}Describes daily closes to{' '}
            {reading.date}. It is not a forecast or advice.
          </p>
        </GlassPanel>
      )}
      {months && (
        <PageCard
          page="monthly"
          title={`How has ${symbol} done month by month?`}
          finding={`Up in ${months.up} of ${months.count} months. Best ${monthText(months.best)}, worst ${monthText(months.worst)}.`}
          action="Open Monthly returns"
          onOpen={onOpen}
        >
          <MonthGrid months={months} palette={palette} />
        </PageCard>
      )}
      {risk && (
        <PageCard
          page="quant"
          title={`How bad can a day in ${symbol} get?`}
          finding={`1 day in ${risk.level.oneIn} ended worse than ${formatReturn(risk.level.historical)}%, over ${risk.count.toLocaleString('en-US')} daily returns.`}
          action="Open Quant analysis"
          onOpen={onOpen}
        >
          <RiskBars risk={risk} />
        </PageCard>
      )}
      <SignalsNow
        dataset={dataset}
        parameters={parameters}
        today={today}
        onOpen={() => onOpen('quant', 'signals')}
      />
    </section>
  );
}

const monthText = (item: MonthPreview['best']) =>
  `${monthNames[item.month]} ${item.year} (${formatReturn(item.value)}%)`;

function PageCard({
  page,
  title,
  finding,
  action,
  onOpen,
  children,
}: {
  page: StockPage;
  title: string;
  finding: string;
  action: string;
  onOpen: (page: StockPage) => void;
  children: ReactNode;
}) {
  return (
    <GlassPanel className="insight-card insight-page">
      <span className="insight-art" aria-hidden="true">
        {children}
      </span>
      <h2>{title}</h2>
      <p className="small">{finding}</p>
      {/* The stock travels in memory, so this is a button: a link opened in a
          new tab would arrive without it. */}
      <button
        type="button"
        className="insight-open"
        onClick={() => onOpen(page)}
      >
        {action} <span aria-hidden="true">→</span>
      </button>
    </GlassPanel>
  );
}

const view = { width: 240, height: 108 };

function MonthGrid({
  months,
  palette,
}: {
  months: MonthPreview;
  palette: HeatmapPalette;
}) {
  const left = 26;
  const step = (view.width - left) / 12;
  const row = 92 / months.years.length;
  return (
    <svg viewBox={`0 0 ${view.width} ${view.height}`}>
      {monthNames.map((name, month) => (
        <text
          key={name}
          className="tool-label"
          x={left + (month + 0.5) * step}
          y={9}
          textAnchor="middle"
        >
          {name[0]}
        </text>
      ))}
      {months.years.map((entry, index) => (
        <g key={entry.year}>
          <text className="tool-label" x={0} y={16 + (index + 0.5) * row + 3}>
            {entry.year}
          </text>
          {entry.months.map((cell, month) => (
            <rect
              key={month}
              className={cell.value === null ? 'insight-empty' : undefined}
              x={left + month * step + 1}
              y={16 + index * row + 1}
              width={step - 2}
              height={row - 2}
              rx={2.5}
              fill={
                cell.value === null
                  ? 'none'
                  : cellColors(cell.value / months.scale, palette).background
              }
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

function RiskBars({ risk }: { risk: RiskPreview }) {
  const { bins, level } = risk;
  const low = bins[0]!.from;
  const width = bins.at(-1)!.to - low;
  const x = (value: number) => (view.width * (value - low)) / width;
  const tallest = Math.max(...bins.map((bin) => bin.count));
  const base = 94;
  const room = 74;
  const cut = x(level.historical);
  return (
    <svg viewBox={`0 0 ${view.width} ${view.height}`}>
      {bins.map((bin) => {
        if (!bin.count) return null;
        // Rare days must stay visible beside the tall middle.
        const height = Math.max(2, (room * bin.count) / tallest);
        return (
          <rect
            key={bin.from}
            className={
              (bin.from + bin.to) / 2 < level.historical
                ? 'tool-tail'
                : 'tool-bar'
            }
            x={x(bin.from) + 1}
            y={base - height}
            width={x(bin.to) - x(bin.from) - 2}
            height={height}
            rx={1.5}
          />
        );
      })}
      <path className="tool-axis" d={`M0 ${base}H${view.width}`} />
      <path className="tool-cut" d={`M${cut} 14V${base}`} />
      <text
        className="tool-label tool-cut-label"
        x={cut}
        y={9}
        textAnchor="middle"
      >
        {`${formatReturn(level.historical)}%`}
      </text>
      <text className="tool-label" x={x(0)} y={105} textAnchor="middle">
        0%
      </text>
    </svg>
  );
}
