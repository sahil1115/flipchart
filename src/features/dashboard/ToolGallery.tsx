import type { ComponentType } from 'react';
import { cellColors } from '../../correlation/heatmap';
import type { HeatmapPalette } from '../../correlation/heatmap';
import { benchmarkColor, lineColors } from '../../performance/layout';
import { quadrantInfo } from '../../rotation/layout';
import { hostedPreview } from '../../sample/preview';

export type ToolPage =
  'correlation' | 'pairs' | 'rotation' | 'performance' | 'monthly' | 'quant';

interface Look {
  palette: HeatmapPalette;
  dark: boolean;
}

/**
 * The home page's map of the analysis pages: what question each answers and a
 * small drawing of what it shows. The drawings are fixed illustrations, not
 * data, so the home page never requests anything.
 */
export function ToolGallery({
  palette,
  dark,
  onOpen,
}: Look & { onOpen: (page: ToolPage) => void }) {
  return (
    <section className="tool-gallery" aria-labelledby="tool-gallery-title">
      <div className="tool-gallery-heading">
        <p className="eyebrow">MARKET ANALYSIS</p>
        <h2 id="tool-gallery-title">Six more ways to read a market</h2>
        <p className="small">
          {hostedPreview
            ? 'Each page opens with a worked example on generated sample prices. Change the stocks and load again to explore.'
            : 'Stocks from the US, India, UK, Hong Kong and Japan through Yahoo Finance (unofficial). Nothing is fetched until you choose Load.'}
        </p>
      </div>
      <ul className="tool-grid" role="list">
        {tools.map((tool) => (
          <li className="tool-card" key={tool.page}>
            <span className="tool-art" aria-hidden="true">
              <tool.Art palette={palette} dark={dark} />
            </span>
            <span className="tool-name">{tool.name}</span>
            <h3>
              <a
                href={`#${tool.page}`}
                aria-describedby={`tool-${tool.page}-text`}
                onClick={(event) => {
                  // A modified click still opens the page in a new tab.
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  onOpen(tool.page);
                }}
              >
                {tool.question}
              </a>
            </h3>
            <p className="small" id={`tool-${tool.page}-text`}>
              {tool.text}
            </p>
            <span className="tool-cta" aria-hidden="true">
              {hostedPreview ? 'See the example' : `Open ${tool.short}`}{' '}
              <span>→</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const tools: {
  page: ToolPage;
  name: string;
  short: string;
  question: string;
  text: string;
  Art: ComponentType<Look>;
}[] = [
  {
    page: 'correlation',
    name: 'Correlation heatmap',
    short: 'the heatmap',
    question: 'Which stocks move together?',
    text: 'Day-to-day correlations for up to ten of the largest stocks in a market or sector.',
    Art: CorrelationArt,
  },
  {
    page: 'pairs',
    name: 'Pair check',
    short: 'the pair check',
    question: 'Do these two move as a pair?',
    text: 'Whether the gap between two stocks keeps coming back, how fast it closes and how wide it is today.',
    Art: PairArt,
  },
  {
    page: 'rotation',
    name: 'Sector rotation',
    short: 'sector rotation',
    question: 'Which sectors are leading?',
    text: "Each sector's strength and momentum against its index, with a trail of recent weeks.",
    Art: RotationArt,
  },
  {
    page: 'performance',
    name: 'Performance comparison',
    short: 'the comparison',
    question: 'Who gained the most?',
    text: 'Up to eight stocks from the same starting point, beside their index, over one month to a year.',
    Art: PerformanceArt,
  },
  {
    page: 'monthly',
    name: 'Monthly returns',
    short: 'monthly returns',
    question: 'Which months tend to be strong?',
    text: "A year-by-month heatmap of one stock's returns, with each month's average and up months.",
    Art: MonthlyArt,
  },
  {
    page: 'quant',
    name: 'Quant analysis',
    short: 'the analysis',
    question: 'How risky is it?',
    text: 'Volatility, Value at Risk, fat tails and beta against an index, each with its formula.',
    Art: QuantArt,
  },
];

const view = '0 0 240 120';

/** Two groups that move together, and little between them. */
const matrix = [
  [1, 0.82, 0.74, 0.21, 0.34, 0.12],
  [0.82, 1, 0.69, 0.28, -0.18, 0.07],
  [0.74, 0.69, 1, 0.25, 0.16, 0.31],
  [0.21, 0.28, 0.25, 1, 0.58, 0.63],
  [0.34, -0.18, 0.16, 0.58, 1, 0.51],
  [0.12, 0.07, 0.31, 0.63, 0.51, 1],
];

function CorrelationArt({ palette }: Look) {
  return (
    <svg viewBox={view}>
      {matrix.flatMap((row, r) =>
        row.map((value, c) => (
          <rect
            key={`${r}-${c}`}
            x={1 + c * 40}
            y={1 + r * 20}
            width={38}
            height={18}
            rx={3}
            fill={cellColors(value, palette).background}
          />
        )),
      )}
    </svg>
  );
}

/** A gap that wanders around zero inside its usual band. */
const gapLine = Array.from({ length: 48 }, (_, step) => {
  const slow = Math.sin(step * 0.42) * 0.9 + Math.sin(step * 1.3 + 1) * 0.35;
  return Math.max(-2.3, Math.min(2.3, slow * 1.6));
});

function PairArt() {
  const x = (step: number) => 6 + step * 4.95;
  const y = (z: number) => 60 - z * 20;
  const path = gapLine
    .map(
      (z, step) =>
        `${step ? 'L' : 'M'}${x(step).toFixed(1)} ${y(z).toFixed(1)}`,
    )
    .join('');
  return (
    <svg viewBox={view}>
      <rect className="tool-band" x={0} y={y(1)} width={240} height={40} />
      <path className="tool-limit" d={`M0 ${y(2)}H240M0 ${y(-2)}H240`} />
      <path className="tool-grid-line" d="M0 60H240" />
      <path className="tool-gap" d={path} />
      <circle
        className="tool-ring tool-gap-end"
        cx={x(gapLine.length - 1)}
        cy={y(gapLine.at(-1)!)}
        r={4}
      />
      <text className="tool-label" x={236} y={y(2) - 4} textAnchor="end">
        +2σ
      </text>
      <text className="tool-label" x={236} y={y(-2) + 11} textAnchor="end">
        −2σ
      </text>
    </svg>
  );
}

/** One trail per quadrant, turning clockwise as sectors usually do. */
const trails: {
  quadrant: keyof typeof quadrantInfo;
  points: [number, number][];
}[] = [
  {
    quadrant: 'leading',
    points: [
      [98, 72],
      [110, 54],
      [128, 42],
      [148, 34],
      [170, 31],
    ],
  },
  {
    quadrant: 'weakening',
    points: [
      [182, 36],
      [196, 46],
      [202, 60],
      [197, 74],
      [186, 86],
    ],
  },
  {
    quadrant: 'lagging',
    points: [
      [146, 94],
      [128, 100],
      [108, 101],
      [90, 95],
      [74, 86],
    ],
  },
  {
    quadrant: 'improving',
    points: [
      [44, 92],
      [36, 78],
      [40, 62],
      [52, 49],
      [70, 40],
    ],
  },
];

function RotationArt() {
  const corners = [
    ['improving', 0, 0],
    ['leading', 120, 0],
    ['lagging', 0, 60],
    ['weakening', 120, 60],
  ] as const;
  return (
    <svg viewBox={view}>
      {corners.map(([id, x, y]) => (
        <rect
          key={id}
          x={x}
          y={y}
          width={120}
          height={60}
          fill={quadrantInfo[id].color}
          opacity={0.13}
        />
      ))}
      <path className="tool-axis" d="M0 60H240M120 0V120" />
      {corners.map(([id, x, y]) => (
        <text
          key={id}
          className="tool-corner"
          x={x ? 236 : 4}
          y={y ? 115 : 11}
          textAnchor={x ? 'end' : 'start'}
          fill={quadrantInfo[id].color}
        >
          {quadrantInfo[id].name.toUpperCase()}
        </text>
      ))}
      {trails.map(({ quadrant, points }) => {
        const color = quadrantInfo[quadrant].color;
        const [endX, endY] = points.at(-1)!;
        return (
          <g key={quadrant}>
            <polyline
              points={points.map((point) => point.join(',')).join(' ')}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.75}
            />
            {points.slice(0, -1).map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r={2} fill={color} />
            ))}
            <circle
              className="tool-ring"
              cx={endX}
              cy={endY}
              r={5}
              fill={color}
            />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * A seeded random walk pinned to finish at `end`, so the drawing is the same
 * on every visit.
 */
function walk(seed: number, end: number, steps = 36) {
  let state = seed;
  const raw = [0];
  for (let step = 1; step < steps; step++) {
    // mulberry32: a small, well-mixed 32-bit generator.
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    const uniform = ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    raw.push(raw[step - 1]! + (uniform - 0.5) * 4);
  }
  const drift = raw.at(-1)!;
  return raw.map((value, step) => value + ((end - drift) * step) / (steps - 1));
}

const performanceLines = [
  { seed: 7, end: 26 },
  { seed: 23, end: 10 },
  { seed: 41, end: -12 },
].map((line) => walk(line.seed, line.end));
const indexLine = walk(5, 4);

function PerformanceArt({ dark }: Look) {
  const mode = dark ? 'dark' : 'light';
  const x = (step: number) => 8 + step * 5.4;
  const y = (value: number) => 68 - value * 2.1;
  const path = (values: number[]) =>
    values
      .map((value, step) => `${step ? 'L' : 'M'}${x(step)} ${y(value)}`)
      .join('');
  return (
    <svg viewBox={view}>
      <path className="tool-grid-line" d="M0 68H240" />
      <path
        d={path(indexLine)}
        fill="none"
        stroke={benchmarkColor[mode]}
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      {performanceLines.map((values, index) => (
        <g key={index}>
          <path
            d={path(values)}
            fill="none"
            stroke={lineColors[mode][index]}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <circle
            className="tool-ring"
            cx={x(values.length - 1)}
            cy={y(values.at(-1)!)}
            r={4}
            fill={lineColors[mode][index]}
          />
        </g>
      ))}
      <circle className="tool-start" cx={x(0)} cy={y(0)} r={3} />
      {[performanceLines[0]!, performanceLines[2]!].map((values) => (
        <text
          key={values.at(-1)}
          className="tool-label"
          x={x(values.length - 1) + 8}
          y={y(values.at(-1)!) + 3}
        >
          {`${values.at(-1)! > 0 ? '+' : '−'}${Math.abs(Math.round(values.at(-1)!))}%`}
        </text>
      ))}
    </svg>
  );
}

const months = 'JFMAMJJASOND';
/** A seasonal shape plus a little noise per year, as a share of the scale. */
const seasonal = [
  0.35, 0.1, -0.25, 0.45, 0.05, -0.45, 0.3, -0.3, -0.6, 0.2, 0.5, 0.65,
];
const monthlyGrid = [0, 1, 2, 3].map((year) =>
  seasonal.map((base, month) => {
    const noise = Math.sin((year + 1) * 12.9898 + (month + 1) * 78.233) * 0.55;
    return Math.max(-0.95, Math.min(0.95, base + noise));
  }),
);

function MonthlyArt({ palette }: Look) {
  return (
    <svg viewBox={view}>
      {[...months].map((letter, month) => (
        <text
          key={month}
          className="tool-label"
          x={12.25 + month * 19.5}
          y={9}
          textAnchor="middle"
        >
          {letter}
        </text>
      ))}
      {monthlyGrid.flatMap((row, year) =>
        row.map((value, month) => (
          <rect
            key={`${year}-${month}`}
            x={3.5 + month * 19.5}
            y={15 + year * 26.5}
            width={17.5}
            height={24.5}
            rx={3}
            fill={cellColors(value, palette).background}
          />
        )),
      )}
    </svg>
  );
}

/** Daily returns: a bell, a little heavier at the ends than the curve. */
const bins = Array.from({ length: 15 }, (_, index) => {
  const distance = index - 7;
  const bell = Math.exp(-(distance * distance) / (2 * 2.4 * 2.4));
  return 92 * bell + (Math.abs(distance) >= 5 ? 7 : 0);
});

function QuantArt() {
  const base = 112;
  const left = 15;
  const step = 14.5;
  const curve = Array.from({ length: 43 }, (_, index) => {
    const x = left + index * 5;
    const distance = (x - (left + 7 * step + 6)) / step;
    const height = 92 * Math.exp(-(distance * distance) / (2 * 2.4 * 2.4));
    return `${index ? 'L' : 'M'}${x} ${(base - height).toFixed(1)}`;
  }).join('');
  const cut = left + 2 * step - 1.5;
  return (
    <svg viewBox={view}>
      {bins.map((height, index) => {
        const x = left + index * step;
        const top = base - height;
        const width = 12;
        return (
          <path
            key={index}
            className={index < 2 ? 'tool-tail' : 'tool-bar'}
            d={`M${x} ${base}V${top + 3}Q${x} ${top} ${x + 3} ${top}H${x + width - 3}Q${x + width} ${top} ${x + width} ${top + 3}V${base}Z`}
          />
        );
      })}
      <path className="tool-curve" d={curve} />
      <path className="tool-cut" d={`M${cut} 18V${base}`} />
      <text className="tool-label tool-cut-label" x={cut + 4} y={24}>
        VaR 99%
      </text>
      <path className="tool-grid-line" d={`M0 ${base + 0.5}H240`} />
    </svg>
  );
}
