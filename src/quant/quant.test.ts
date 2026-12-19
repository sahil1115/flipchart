import { describe, expect, it } from 'vitest';
import type { Candle, TradingDate } from '../data/types';
import {
  autoregression,
  checkPrices,
  formatNumber,
  formatPercent,
  histogram,
  normalCdf,
  onSharedDates,
  pairedReturns,
  periodCloses,
  periodReturns,
  QuantError,
  regression,
  returnStatistics,
  tCritical,
  valueAtRisk,
  volatilityDrag,
  volatilitySpells,
} from './quant';
import type { PeriodClose, PeriodReturn } from './quant';

const candle = (time: string, close: number, incomplete = false): Candle => ({
  time: time as TradingDate,
  open: close,
  high: close,
  low: close,
  close,
  volume: 1,
  ...(incomplete ? { incomplete: true } : {}),
});
const returnsOf = (values: number[]): PeriodReturn[] =>
  values.map((value, index) => {
    const date = new Date(Date.UTC(2024, 0, 1 + index))
      .toISOString()
      .slice(0, 10) as TradingDate;
    return { key: date, date, value };
  });
const close = (key: string, value: number, date = key): PeriodClose => ({
  key,
  date: date as TradingDate,
  close: value,
});

describe('period closes and returns', () => {
  it('keeps finalized daily closes before today', () => {
    const closes = periodCloses(
      [
        candle('2025-01-13', 100),
        candle('2025-01-14', 101),
        candle('2025-01-14', 999, true),
        candle('2025-01-15', 102, true),
        candle('2025-01-15', 103),
      ],
      'daily',
      '2025-01-15',
    );
    expect(closes.map((item) => [item.key, item.close])).toEqual([
      ['2025-01-13', 100],
      ['2025-01-14', 101],
    ]);
  });

  it('takes the last close of each week and month, without the current one', () => {
    const candles = [
      candle('2024-12-30', 90), // Monday of the week of 1 Jan 2025
      candle('2025-01-03', 100), // Friday, same week
      candle('2025-01-06', 105), // next Monday
      candle('2025-01-10', 110), // Friday
      candle('2025-01-13', 120), // the current week: left out
    ];
    expect(
      periodCloses(candles, 'weekly', '2025-01-15').map((item) => [
        item.key,
        item.date,
        item.close,
      ]),
    ).toEqual([
      ['2024-12-30', '2025-01-03', 100],
      ['2025-01-06', '2025-01-10', 110],
    ]);
    expect(
      periodCloses(candles, 'monthly', '2025-01-15').map((item) => [
        item.key,
        item.close,
      ]),
    ).toEqual([['2024-12', 90]]);
  });

  it('counts this week as finished at the weekend', () => {
    const candles = [
      candle('2025-01-10', 100), // Friday
      candle('2025-01-17', 110), // next Friday
    ];
    // Thursday: the week of the 13th is still running.
    expect(periodCloses(candles, 'weekly', '2025-01-16')).toHaveLength(1);
    // Saturday and Sunday: it is done.
    expect(periodCloses(candles, 'weekly', '2025-01-18')).toHaveLength(2);
    expect(periodCloses(candles, 'weekly', '2025-01-19')).toHaveLength(2);
  });

  it('never bridges a missing week or month', () => {
    const monthly = periodReturns(
      [close('2024-01', 100), close('2024-02', 110), close('2024-04', 121)],
      'monthly',
    );
    expect(monthly).toHaveLength(1);
    expect(monthly[0]!.key).toBe('2024-02');
    expect(monthly[0]!.value).toBeCloseTo(10, 12);
    const weekly = periodReturns(
      [
        close('2024-12-30', 100),
        close('2025-01-06', 90),
        close('2025-01-20', 99),
      ],
      'weekly',
    );
    expect(weekly.map((item) => item.key)).toEqual(['2025-01-06']);
    expect(weekly[0]!.value).toBeCloseTo(-10, 12);
    // Trading days are always adjacent, whatever the calendar gap.
    expect(
      periodReturns(
        [close('2025-01-03', 100), close('2025-01-06', 102)],
        'daily',
      )[0]!.value,
    ).toBeCloseTo(2, 12);
  });
});

describe('price check', () => {
  const series = (closes: number[]) =>
    closes.map((value, index) =>
      candle(
        new Date(Date.UTC(2019, 11, 16 + index)).toISOString().slice(0, 10),
        value,
      ),
    );

  it('drops a tenfold dip that comes straight back', () => {
    // The shape of Yahoo's NIFTYBEES error in December 2019.
    const result = checkPrices(
      series([128.6, 129.25, 13.02, 13.03, 129.93, 129.45]),
    );
    expect(result.dropped).toEqual(['2019-12-18', '2019-12-19']);
    expect(result.suspect).toEqual([]);
    expect(result.candles.map((item) => item.close)).toEqual([
      128.6, 129.25, 129.93, 129.45,
    ]);
  });

  it('drops a one-day spike up as well', () => {
    const result = checkPrices(series([50, 51, 200, 52, 53]));
    expect(result.dropped).toEqual(['2019-12-18']);
  });

  it('keeps big real moves and flags a jump that stays', () => {
    // A 60% fall that recovers is kept: it is under the 3× threshold.
    expect(checkPrices(series([100, 40, 95, 100])).dropped).toEqual([]);
    // A 3× jump that does not return within ten percent is kept and flagged.
    const split = checkPrices(series([300, 301, 100, 101, 102, 103, 104, 105]));
    expect(split.dropped).toEqual([]);
    expect(split.suspect).toEqual(['2019-12-18']);
    expect(split.candles).toHaveLength(8);
    // A spike that comes back only after more than five sessions is kept.
    const slow = checkPrices(series([10, 40, 40, 40, 40, 40, 40, 10]));
    expect(slow.dropped).toEqual([]);
    expect(slow.suspect).toEqual(['2019-12-17', '2019-12-23']);
  });
});

describe('return statistics', () => {
  // Ten returns of +2% and ten of −1%, worked out by hand.
  const stats = returnStatistics(
    returnsOf([...Array(10).fill(2), ...Array(10).fill(-1)]),
    'daily',
  );

  it('computes the expected value and its up/down split', () => {
    expect(stats.expected.mean).toBeCloseTo(0.5, 12);
    expect(stats.expected.annual).toBeCloseTo(126, 10);
    expect(stats.expected.up).toEqual({ share: 50, average: 2, count: 10 });
    expect(stats.expected.down).toEqual({ share: 50, average: -1, count: 10 });
    // E[X] = Σ x·p(x)
    expect(
      (stats.expected.up.share / 100) * stats.expected.up.average! +
        (stats.expected.down.share / 100) * stats.expected.down.average!,
    ).toBeCloseTo(stats.expected.mean, 12);
  });

  it('computes variance as E[X²] − E[X]²', () => {
    expect(stats.variance.meanSquare).toBeCloseTo(2.5, 12);
    expect(stats.variance.squaredMean).toBeCloseTo(0.25, 12);
    expect(stats.variance.variance).toBeCloseTo(2.25, 12);
    expect(stats.variance.sd).toBeCloseTo(1.5, 12);
    expect(stats.variance.annualSd).toBeCloseTo(1.5 * Math.sqrt(252), 10);
  });

  it('builds a t interval with the sample standard deviation', () => {
    const s = Math.sqrt((2.25 * 20) / 19);
    expect(stats.interval.s).toBeCloseTo(s, 12);
    expect(stats.interval.t).toBeCloseTo(2.093024, 5);
    const half = (stats.interval.t * s) / Math.sqrt(20);
    expect(stats.interval.low).toBeCloseTo(0.5 - half, 12);
    expect(stats.interval.high).toBeCloseTo(0.5 + half, 12);
    expect(stats.interval.annualLow).toBeCloseTo((0.5 - half) * 252, 9);
    expect(stats.interval.verdict).toBe('includes-zero');
  });

  it('reads the verdict from where zero sits', () => {
    const up = returnStatistics(
      returnsOf(Array.from({ length: 30 }, (_, i) => 1 + (i % 2) * 0.1)),
      'monthly',
    );
    expect(up.interval.verdict).toBe('above-zero');
    expect(up.expected.annual).toBeCloseTo(1.05 * 12, 10);
    const down = returnStatistics(
      returnsOf(Array.from({ length: 30 }, (_, i) => -1 - (i % 2) * 0.1)),
      'weekly',
    );
    expect(down.interval.verdict).toBe('below-zero');
  });

  it('describes the shape against a normal curve', () => {
    // Symmetric two-point distribution: no skew, kurtosis 1 (excess −2).
    expect(stats.distribution.skewness).toBeCloseTo(0, 12);
    expect(stats.distribution.excessKurtosis).toBeCloseTo(-2, 12);
    expect(stats.distribution.tails[0]).toEqual({
      z: 2,
      observed: 0,
      expected: expect.closeTo(20 * 0.0455, 3) as number,
    });
    expect(stats.distribution.worst.value).toBe(-1);
    expect(stats.distribution.best.value).toBe(2);
    // One crash among small moves: negative skew, fat tails, a 3σ day.
    const crash = returnStatistics(
      returnsOf([
        ...Array.from({ length: 199 }, (_, i) => (i % 2 ? 0.5 : -0.5)),
        -10,
      ]),
      'daily',
    );
    expect(crash.distribution.skewness).toBeLessThan(-5);
    expect(crash.distribution.excessKurtosis).toBeGreaterThan(50);
    expect(crash.distribution.tails[1]!.observed).toBe(1);
    expect(crash.distribution.tails[1]!.expected).toBeCloseTo(200 * 0.0027, 2);
  });

  it('refuses too few returns', () => {
    expect(() => returnStatistics(returnsOf([1, 2, 3]), 'monthly')).toThrow(
      QuantError,
    );
  });
});

describe('histogram', () => {
  it('keeps every return and matches the normal total', () => {
    const values = Array.from({ length: 400 }, (_, i) => Math.sin(i * 1.7) * 2);
    values[0] = 40; // far beyond five standard deviations
    values[1] = -40;
    const stats = returnStatistics(returnsOf(values), 'daily');
    const bins = histogram(stats);
    expect(bins).toHaveLength(20);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(400);
    expect(bins.reduce((sum, bin) => sum + bin.expected, 0)).toBeCloseTo(
      400,
      6,
    );
    expect(bins[0]!.open).toBe('low');
    expect(bins.at(-1)!.open).toBe('high');
    expect(bins[0]!.count).toBeGreaterThanOrEqual(1);
    expect(bins.at(-1)!.count).toBeGreaterThanOrEqual(1);
    const width = bins[1]!.to - bins[1]!.from;
    expect(width).toBeCloseTo(stats.variance.sd / 2, 10);
  });

  it('uses wider bins when there are few returns', () => {
    const stats = returnStatistics(
      returnsOf(Array.from({ length: 60 }, (_, i) => (i % 5) - 2)),
      'monthly',
    );
    expect(histogram(stats)).toHaveLength(10);
  });
});

describe('value at risk', () => {
  // 25 returns, mean 0.66, population σ 3.5825; reference figures from NumPy.
  const values = [
    -10, -6, -4, -3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1, 1, 1.5, 2, 2, 2.5, 3, 3,
    3.5, 4, 4, 4.5, 5, 6,
  ];
  const stats = returnStatistics(returnsOf([...values].reverse()), 'daily');
  const [ninetyFive, ninetyNine] = valueAtRisk(stats);

  it('reads the historical figure off the returns, interpolating', () => {
    // Position (25 − 1) × 5% = 1.2: −6 plus 0.2 of the way to −4.
    expect(ninetyFive!.oneIn).toBe(20);
    expect(ninetyFive!.historical).toBeCloseTo(-5.6, 10);
    expect(ninetyNine!.oneIn).toBe(100);
    expect(ninetyNine!.historical).toBeCloseTo(-9.04, 10);
  });

  it('averages the returns beyond it for the expected shortfall', () => {
    expect(ninetyFive!.shortfall).toBeCloseTo(-8, 10);
    expect(ninetyNine!.shortfall).toBeCloseTo(-10, 10);
  });

  it('sets the normal-curve figure and counts the returns below it', () => {
    expect(ninetyFive!.normal).toBeCloseTo(-5.232709640500045, 6);
    expect(ninetyNine!.normal).toBeCloseTo(-7.674171697650811, 6);
    expect(ninetyFive!.breaches).toBe(2);
    expect(ninetyNine!.breaches).toBe(1);
    expect(ninetyFive!.expectedBreaches).toBeCloseTo(1.25, 10);
    expect(ninetyNine!.expectedBreaches).toBeCloseTo(0.25, 10);
  });

  it('marks the 1-in-100 figure unreliable below 100 returns', () => {
    expect(ninetyFive!.reliable).toBe(true);
    expect(ninetyNine!.reliable).toBe(false);
    const long = returnStatistics(
      returnsOf(Array.from({ length: 100 }, (_, i) => (i % 7) - 3)),
      'daily',
    );
    expect(valueAtRisk(long)[1]!.reliable).toBe(true);
  });
});

describe('volatility drag', () => {
  it('shows that +10% then −10% loses money', () => {
    const stats = returnStatistics(
      returnsOf(Array.from({ length: 20 }, (_, i) => (i % 2 ? -10 : 10))),
      'monthly',
    );
    const drag = volatilityDrag(stats);
    expect(drag.mean).toBeCloseTo(0, 12);
    // σ² = 100 %², so σ²/2 = 0.5%.
    expect(drag.drag).toBeCloseTo(0.5, 12);
    expect(drag.estimate).toBeCloseTo(-0.5, 12);
    // Each pair multiplies by 1.1 × 0.9 = 0.99.
    expect(drag.compound).toBeCloseTo(100 * (Math.sqrt(0.99) - 1), 10);
    expect(drag.averageYear).toBeCloseTo(0, 10);
    expect(drag.compoundYear).toBeCloseTo(100 * (0.99 ** 6 - 1), 10);
  });

  it('has no drag when every return is the same', () => {
    const drag = volatilityDrag(
      returnStatistics(returnsOf(Array(30).fill(1)), 'daily'),
    );
    expect(drag.drag).toBeCloseTo(0, 12);
    expect(drag.compound).toBeCloseTo(1, 10);
    expect(drag.compoundYear).toBeCloseTo(drag.averageYear, 8);
    expect(drag.averageYear).toBeCloseTo(100 * (1.01 ** 252 - 1), 8);
  });
});

/** A fixed irregular series with a wild spell in returns 20 to 31. */
const spellSeries = Array.from(
  { length: 60 },
  (_, i) => ((((i * 37) % 23) - 11) / 5) * (i >= 20 && i < 32 ? 3 : 1),
);

describe('one return against the next, AR(1)', () => {
  it('matches a NumPy least-squares fit with HC1 standard errors', () => {
    const fit = autoregression(
      returnStatistics(returnsOf(spellSeries), 'daily'),
    )!;
    expect(fit.n).toBe(59);
    expect(fit.phi).toBeCloseTo(-0.45127604, 8);
    expect(fit.intercept).toBeCloseTo(-0.12067717, 8);
    expect(fit.standardError).toBeCloseTo(0.10782089, 8);
    expect(fit.low).toBeCloseTo(-0.667184, 5);
    expect(fit.high).toBeCloseTo(-0.235368, 5);
    expect(fit.rSquared).toBeCloseTo(0.20367074, 8);
    expect(fit.afterUp).toBeCloseTo(-0.91851852, 8);
    expect(fit.afterDown).toBeCloseTo(0.91724138, 8);
    expect(fit.verdict).toBe('reversal');
    expect(fit.points[0]).toMatchObject({
      date: '2024-01-02',
      index: spellSeries[0],
      stock: spellSeries[1],
    });
  });

  it('sees no link in returns that do not depend on the last one', () => {
    // Each block of four holds every pair of signs once, so φ is about zero.
    const fit = autoregression(
      returnStatistics(
        returnsOf(Array.from({ length: 41 }, (_, i) => (i % 4 < 2 ? 1 : -1))),
        'daily',
      ),
    )!;
    expect(fit.phi).toBeCloseTo(0, 10);
    expect(fit.verdict).toBe('no-link');
  });

  it('finds moves that carry on', () => {
    const fit = autoregression(
      returnStatistics(
        returnsOf(Array.from({ length: 60 }, (_, i) => (i % 20 < 10 ? 1 : -1))),
        'daily',
      ),
    )!;
    expect(fit.phi).toBeGreaterThan(0.7);
    expect(fit.verdict).toBe('momentum');
  });

  it('never pairs returns across a missing period', () => {
    const months = Array.from({ length: 30 }, (_, i) => i)
      .filter((i) => i !== 10)
      .map((i) => {
        const key = `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
        return {
          key,
          date: `${key}-28` as TradingDate,
          value: i % 3,
        };
      });
    const fit = autoregression(returnStatistics(months, 'monthly'))!;
    // 29 returns make 28 neighbours, one of them across the gap.
    expect(fit.n).toBe(27);
    expect(fit.points.some((point) => point.key === '2020-12')).toBe(false);
    expect(fit.points.some((point) => point.key === '2021-01')).toBe(true);
  });

  it('gives nothing for a price that never moved', () => {
    const stats = returnStatistics(returnsOf(Array(30).fill(0)), 'daily');
    expect(autoregression(stats)).toBeNull();
    expect(volatilitySpells(stats)).toBeNull();
  });
});

describe('volatility spells, GARCH', () => {
  it('matches NumPy for the rolling, EWMA and long-run volatility', () => {
    const spells = volatilitySpells(
      returnStatistics(returnsOf(spellSeries), 'daily'),
    )!;
    expect(spells.window).toBe(21);
    expect(spells.rolling).toHaveLength(40);
    expect(spells.now).toBeCloseTo(28.79307973, 7);
    expect(spells.longRun).toBeCloseTo(34.59764732, 7);
    expect(spells.ratio).toBeCloseTo(28.79307973 / 34.59764732, 8);
    expect(spells.calmest!.value).toBeCloseTo(21.23016722, 7);
    expect(spells.calmest).toBe(spells.rolling[37]);
    expect(spells.wildest!.value).toBeCloseTo(52.10036468, 7);
    expect(spells.wildest).toBe(spells.rolling[13]);
    // The first window ends on the 21st return.
    expect(spells.rolling[0]!.date).toBe('2024-01-21');
    expect(spells.clustering).toBeCloseTo(0.03451394, 8);
    expect(spells.chance).toBeCloseTo(0.25303026, 8);
    expect(spells.clustered).toBe(false);
  });

  it('sees a calm spell followed by a wild one', () => {
    const spells = volatilitySpells(
      returnStatistics(
        returnsOf(
          Array.from(
            { length: 40 },
            (_, i) => (i % 2 ? -1 : 1) * (i < 20 ? 1 : 3),
          ),
        ),
        'daily',
      ),
    )!;
    // ε² is 1 then 9 around a variance of 5: 38 neighbours agree (+16) and
    // one does not (−16), over 40 × 16.
    expect(spells.clustering).toBeCloseTo(592 / 640, 10);
    expect(spells.clustered).toBe(true);
    // EWMA from 5: the 1s decay it for 20 days, then the 9s raise it.
    const calm = 1 + 4 * 0.94 ** 20;
    const now = 9 + (calm - 9) * 0.94 ** 20;
    expect(spells.now).toBeCloseTo(Math.sqrt(252 * now), 10);
  });

  it('has no chart when the history is shorter than the window', () => {
    const spells = volatilitySpells(
      returnStatistics(returnsOf(spellSeries.slice(0, 20)), 'daily'),
    )!;
    expect(spells.rolling).toEqual([]);
    expect(spells.wildest).toBeNull();
    expect(spells.now).toBeGreaterThan(0);
  });
});

describe('stock against index', () => {
  it('matches closes on shared dates before taking returns', () => {
    const stock = [
      close('2025-01-02', 100),
      close('2025-01-03', 110),
      close('2025-01-06', 121),
    ];
    const index = [close('2025-01-02', 100), close('2025-01-06', 120)];
    const pairs = pairedReturns(stock, index, 'daily');
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.stock).toBeCloseTo(21, 10);
    expect(pairs[0]!.index).toBeCloseTo(20, 10);
  });

  it('pairs weekly returns over the same days when one history misses a session', () => {
    // Week of 6 Jan: the index has no Friday close. Week of 13 Jan: both full.
    const stock = [
      candle('2025-01-02', 100),
      candle('2025-01-03', 100),
      candle('2025-01-06', 100),
      candle('2025-01-09', 110),
      candle('2025-01-10', 121),
      candle('2025-01-17', 133.1),
    ];
    const index = [
      candle('2025-01-03', 200),
      candle('2025-01-06', 200),
      candle('2025-01-09', 210),
      candle('2025-01-17', 220.5),
    ];
    const [a, b] = onSharedDates(stock, index);
    expect(a.map((item) => item.time)).toEqual([
      '2025-01-03',
      '2025-01-06',
      '2025-01-09',
      '2025-01-17',
    ]);
    expect(b.map((item) => item.time)).toEqual(a.map((item) => item.time));
    const pairs = pairedReturns(
      periodCloses(a, 'weekly', '2025-01-22'),
      periodCloses(b, 'weekly', '2025-01-22'),
      'weekly',
    );
    // Both weeks of 6 Jan end on Thursday 9 Jan: +10% and +5%. Matched on
    // the week alone, the stock's would run to Friday and read +21%.
    expect(pairs.map((pair) => pair.key)).toEqual(['2025-01-06', '2025-01-13']);
    expect(pairs[0]!.stock).toBeCloseTo(10, 10);
    expect(pairs[0]!.index).toBeCloseTo(5, 10);
    expect(pairs[1]!.stock).toBeCloseTo(21, 10);
    expect(pairs[1]!.index).toBeCloseTo(5, 10);
  });

  it('leaves provisional and unusable closes out of the shared dates', () => {
    const [a, b] = onSharedDates(
      [candle('2025-01-02', 100), candle('2025-01-03', 101, true)],
      [candle('2025-01-02', 50), candle('2025-01-03', 51)],
    );
    expect(a.map((item) => item.time)).toEqual(['2025-01-02']);
    expect(b.map((item) => item.time)).toEqual(['2025-01-02']);
  });

  it('fits the least-squares line', () => {
    const points = Array.from({ length: 30 }, (_, i) => {
      const x = Math.sin(i) * 2;
      return {
        key: String(i),
        date: '2025-01-01' as TradingDate,
        index: x,
        stock: 0.1 + 2 * x,
      };
    });
    const fit = regression(points, 'daily');
    expect(fit.beta).toBeCloseTo(2, 12);
    expect(fit.alpha).toBeCloseTo(0.1, 12);
    expect(fit.annualAlpha).toBeCloseTo(25.2, 10);
    expect(fit.correlation).toBeCloseTo(1, 12);
    expect(fit.rSquared).toBeCloseTo(1, 12);
    expect(fit.covariance / (fit.stockSd * fit.indexSd)).toBeCloseTo(1, 12);
    const inverse = regression(
      points.map((point) => ({ ...point, stock: -point.index })),
      'daily',
    );
    expect(inverse.correlation).toBeCloseTo(-1, 12);
    expect(inverse.beta).toBeCloseTo(-1, 12);
  });

  it('matches a hand-worked noisy example', () => {
    // x: 1, 2, 3, 4, 5 repeated; y = x plus a fixed wobble.
    const wobble = [0.5, -0.5, 0, 0.5, -0.5];
    const points = Array.from({ length: 20 }, (_, i) => ({
      key: String(i),
      date: '2025-01-01' as TradingDate,
      index: (i % 5) + 1,
      stock: (i % 5) + 1 + wobble[i % 5]!,
    }));
    const fit = regression(points, 'monthly');
    // Each block of five: y = 1.5, 1.5, 3, 4.5, 4.5, so x̄ = ȳ = 3.
    // x − x̄ = −2, −1, 0, 1, 2 and y − ȳ = −1.5, −1.5, 0, 1.5, 1.5.
    // Per block Σxy = 3 + 1.5 + 0 + 1.5 + 3 = 9, Σx² = 10, Σy² = 9.
    // β = 9/10 = 0.9, α = 3 − 0.9·3 = 0.3, ρ = 9/√90.
    expect(fit.beta).toBeCloseTo(0.9, 12);
    expect(fit.alpha).toBeCloseTo(0.3, 12);
    expect(fit.correlation).toBeCloseTo(9 / Math.sqrt(90), 12);
    expect(fit.rSquared).toBeCloseTo(0.9, 12);
    expect(fit.covariance).toBeCloseTo(36 / 19, 12);
  });

  it('refuses a flat series or too few pairs', () => {
    const flat = Array.from({ length: 25 }, (_, i) => ({
      key: String(i),
      date: '2025-01-01' as TradingDate,
      index: 0,
      stock: i,
    }));
    expect(() => regression(flat, 'daily')).toThrow(QuantError);
    expect(() => regression(flat.slice(0, 5), 'daily')).toThrow(/at least 20/);
  });
});

describe('maths helpers and formatting', () => {
  it('approximates the normal CDF and the t critical value', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.959963984540054)).toBeCloseTo(0.975, 6);
    expect(normalCdf(-3)).toBeCloseTo(0.0013499, 6);
    // Exact values from statistical tables.
    expect(tCritical(10)).toBeCloseTo(2.228139, 4);
    expect(tCritical(19)).toBeCloseTo(2.093024, 5);
    expect(tCritical(30)).toBeCloseTo(2.042272, 5);
    expect(tCritical(120)).toBeCloseTo(1.97993, 5);
    expect(() => tCritical(0)).toThrow(RangeError);
  });

  it('formats signed percents and numbers with a true minus', () => {
    expect(formatPercent(0.1234)).toBe('+0.12%');
    expect(formatPercent(-1.5, 1)).toBe('−1.5%');
    expect(formatPercent(-0.001)).toBe('0.00%');
    expect(formatPercent(12.3, 1, false)).toBe('12.3%');
    expect(formatNumber(-0.456)).toBe('−0.46');
    expect(formatNumber(1.2, 3)).toBe('1.200');
  });
});
