import { describe, expect, it } from 'vitest';
import { createDemoDataset } from '../demo/dataset';
import type { Candle, Dataset, TradingDate } from '../data/types';
import {
  periodCloses,
  periodReturns,
  returnStatistics,
  valueAtRisk,
  volatilitySpells,
} from '../quant/quant';
import {
  latestChange,
  readStock,
  spanReturns,
  yearCloses,
  yearRange,
} from './snapshot';

const demo = createDemoDataset('2026-10-09T12:00:00Z');
const bar = (time: string, close: number): Candle => ({
  time: time as TradingDate,
  open: close,
  high: close,
  low: close,
  close,
  volume: 100,
});
const withBars = (candles: Candle[], interval = 'daily'): Dataset => ({
  ...demo,
  candles,
  metadata: {
    ...demo.metadata,
    interval: interval as Dataset['metadata']['interval'],
  },
});
/** Every weekday from a start date, priced by the given function. */
function weekdays(start: string, count: number, price: (i: number) => number) {
  const bars: Candle[] = [];
  const day = new Date(`${start}T00:00:00Z`);
  while (bars.length < count) {
    if (day.getUTCDay() % 6)
      bars.push(bar(day.toISOString().slice(0, 10), price(bars.length)));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return bars;
}
const spanOf = (dataset: Dataset, id: string) =>
  spanReturns(dataset).find((span) => span.id === id)!;

describe('spanReturns', () => {
  it('measures each span from the last close on or before its start', () => {
    const dataset = withBars([
      bar('2025-03-31', 50),
      bar('2025-09-30', 60),
      bar('2025-12-30', 75),
      bar('2025-12-31', 80),
      bar('2026-02-27', 90),
      bar('2026-03-23', 96),
      bar('2026-03-31', 120),
    ]);
    // 24 March has no session, so the week starts from the 23rd.
    expect(spanOf(dataset, '1W')).toMatchObject({ from: '2026-03-23' });
    expect(spanOf(dataset, '1W').value).toBeCloseTo(25);
    // A month before 31 March is the end of February, not 3 March.
    expect(spanOf(dataset, '1M')).toMatchObject({ from: '2026-02-27' });
    expect(spanOf(dataset, '1M').value).toBeCloseTo(33.333, 2);
    expect(spanOf(dataset, '3M')).toMatchObject({ from: '2025-12-31' });
    expect(spanOf(dataset, '6M')).toMatchObject({ from: '2025-09-30' });
    expect(spanOf(dataset, '6M').value).toBeCloseTo(100);
    expect(spanOf(dataset, 'YTD').value).toBeCloseTo(50);
    expect(spanOf(dataset, '1Y')).toMatchObject({ from: '2025-03-31' });
    expect(spanOf(dataset, '1Y').value).toBeCloseTo(140);
  });
  it('leaves a span empty rather than bridging missing history', () => {
    const dataset = withBars([
      bar('2025-11-03', 50),
      bar('2026-03-23', 96),
      bar('2026-03-31', 120),
    ]);
    expect(spanOf(dataset, '1W').value).toBeCloseTo(25);
    // The last close before 28 February is from November.
    expect(spanOf(dataset, '1M').value).toBeNull();
    expect(spanOf(dataset, '1Y').value).toBeNull();
    expect(
      spanReturns(withBars(demo.candles, 'weekly')).every(
        (span) => span.value === null,
      ),
    ).toBe(true);
    expect(spanReturns(withBars([]))).toHaveLength(6);
  });
  it('ignores a provisional last bar', () => {
    const dataset = withBars([
      bar('2026-03-24', 100),
      bar('2026-03-31', 110),
      { ...bar('2026-04-01', 500), incomplete: true },
    ]);
    expect(spanOf(dataset, '1W').value).toBeCloseTo(10);
  });
});

describe('yearRange', () => {
  it('places the close between the 52-week low and high', () => {
    const bars = weekdays('2025-01-01', 300, () => 100);
    bars[200] = { ...bars[200]!, high: 180 };
    bars[210] = { ...bars[210]!, low: 80 };
    const range = yearRange(withBars(bars))!;
    expect(range).toMatchObject({ low: 80, high: 180, close: 100 });
    expect(range.position).toBeCloseTo(20);
    expect(range.fromHigh).toBeCloseTo(-44.444, 2);
  });
  it('is unavailable without 52 weeks of history', () => {
    expect(yearRange(withBars(demo.candles.slice(-100)))).toBeNull();
  });
});

describe('readStock', () => {
  const read = (candles: Candle[]) =>
    readStock(withBars(candles), '2027-01-01')!;
  const finding = (candles: Candle[], id: string) =>
    read(candles).findings.find((item) => item.id === id);

  it('describes a steady climb and a steady fall', () => {
    // A saw-tooth on a slope, so both gains and losses exist.
    const climb = weekdays('2025-01-01', 300, (i) => 100 + i + (i % 3));
    expect(finding(climb, 'trend')).toMatchObject({
      tone: 'up',
      title: 'Trading above its averages',
    });
    expect(finding(climb, 'high')!.title).toBe('Close to its 52-week high');
    const fall = weekdays('2025-01-01', 300, (i) => 500 - i - (i % 3));
    expect(finding(fall, 'trend')).toMatchObject({
      tone: 'down',
      title: 'Trading below its averages',
    });
    expect(finding(fall, 'high')!.title).toBe('Close to its 52-week low');
    expect(finding(fall, 'pace')!.tone).toBe('down');
  });
  it('says when the price is between its averages', () => {
    // A long flat stretch, a fall, then a partial recovery.
    const bars = weekdays('2025-01-01', 300, (i) =>
      i < 250 ? 100 + (i % 2) : i < 290 ? 70 : 80,
    );
    expect(finding(bars, 'trend')).toMatchObject({
      tone: 'level',
      title: 'Caught between its averages',
    });
    // 50-day: (40 × 70 + 10 × 80) / 50 = 72. 80 / 72 − 1 = 11.1%.
    expect(finding(bars, 'trend')!.detail).toContain(
      '11.1% above the 50-day average',
    );
  });
  it('shows the same risk and volatility as the Quant page', () => {
    const reading = readStock(demo, '2026-10-09')!;
    const stats = returnStatistics(
      periodReturns(periodCloses(demo.candles, 'daily', '2026-10-09'), 'daily'),
      'daily',
    );
    const worst = valueAtRisk(stats).find((item) => item.oneIn === 100)!;
    expect(reading.risk!.level).toEqual(worst);
    expect(reading.risk!.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(
      stats.returns.length,
    );
    const spells = volatilitySpells(stats)!;
    expect(
      reading.findings.find((item) => item.id === 'swings')!.detail,
    ).toContain(`${spells.now.toFixed(0)}% a year now`);
  });
  it('uses 1 day in 20 when there are too few days for 1 in 100', () => {
    const bars = weekdays('2026-06-01', 60, (i) => 100 + ((i * 7) % 5));
    const reading = read(bars);
    expect(reading.risk!.level.oneIn).toBe(20);
    expect(reading.findings.map((item) => item.id)).toEqual(['pace', 'swings']);
  });
  it('counts finished months only and leaves out years with no return', () => {
    // December 2024 only supplies the close January is measured from.
    const bars = [
      bar('2024-12-31', 100),
      bar('2025-01-31', 110),
      bar('2025-02-28', 99),
      bar('2025-03-31', 198),
      bar('2025-04-30', 99),
      bar('2025-05-09', 990),
    ];
    const months = readStock(withBars(bars), '2025-05-10')!.months!;
    expect(months.years.map((row) => row.year)).toEqual([2025]);
    expect(months).toMatchObject({ up: 2, count: 4 });
    expect(months.best).toMatchObject({ month: 2, year: 2025 });
    expect(months.best.value).toBeCloseTo(100);
    expect(months.worst.value).toBeCloseTo(-50);
  });
  it('stays quiet about a price that never moved', () => {
    const flat = weekdays('2025-01-01', 300, () => 100);
    const reading = read(flat);
    expect(reading.risk).toBeNull();
    expect(reading.findings.find((item) => item.id === 'trend')).toMatchObject({
      tone: 'level',
      title: 'Level with its averages',
    });
    expect(reading.findings.some((item) => item.id === 'pace')).toBe(false);
    expect(reading.findings.some((item) => item.id === 'swings')).toBe(false);
  });
  it('has nothing to say about weekly, monthly or empty data', () => {
    expect(
      readStock(withBars(demo.candles, 'weekly'), '2027-01-01'),
    ).toBeNull();
    expect(readStock(withBars([]), '2027-01-01')).toBeNull();
  });
});

describe('latestChange and yearCloses', () => {
  it('counts a session in progress in the change but not in the year', () => {
    const demo = createDemoDataset('2026-10-09T00:00:00Z');
    const bars = demo.candles.map((bar) => ({ ...bar }));
    const last = bars.at(-1)!;
    const before = bars.at(-2)!;
    last.incomplete = true;
    const dataset = { ...demo, candles: bars };
    expect(latestChange(dataset)).toEqual({
      close: last.close,
      date: last.time,
      change: last.close - before.close,
      percent: ((last.close - before.close) / before.close) * 100,
    });
    const closes = yearCloses(dataset);
    expect(closes.at(-1)).toBe(before.close);
    expect(closes.length).toBeGreaterThan(240);
    expect(closes.length).toBeLessThan(270);
  });
  it('has no change on a first session', () => {
    const demo = createDemoDataset('2026-10-09T00:00:00Z');
    const one = { ...demo, candles: demo.candles.slice(0, 1) };
    expect(latestChange(one).percent).toBeNull();
    expect(yearCloses(one)).toHaveLength(1);
  });
});
