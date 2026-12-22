import { describe, expect, it } from 'vitest';
import { fixtureDataset } from '../../tests/fixtures/dataset';
import {
  chartAddress,
  datasetAddress,
  formatAddress,
  home,
  pages,
  parseAddress,
  sameView,
} from './address';

const read = (hash: string) => {
  const address = parseAddress(hash);
  if (!address) throw new Error(`${hash} names no page`);
  return address;
};

describe('parseAddress', () => {
  it('reads the pages and leaves other fragments alone', () => {
    expect(read('')).toEqual(home);
    expect(read('#')).toEqual(home);
    expect(read('#chart')).toEqual(home);
    for (const page of pages)
      expect(read(`#${page}`)).toEqual({ page, stocks: [], years: null });
    // The skip link's target is a place on the page, not a page.
    expect(parseAddress('#workspace')).toBeNull();
    expect(parseAddress('#nonsense/AAPL')).toBeNull();
    // Object keys are not page names.
    expect(parseAddress('#constructor')).toBeNull();
  });
  it('reads a stock from every market as Yahoo writes it', () => {
    for (const [typed, symbol] of [
      ['aapl', 'AAPL'],
      ['BRK.B', 'BRK-B'],
      ['reliance.ns', 'RELIANCE.NS'],
      ['M%26M.NS', 'M&M.NS'],
      ['M&M.NS', 'M&M.NS'],
      ['BT.A.L', 'BT-A.L'],
      ['700.HK', '0700.HK'],
      ['285a.t', '285A.T'],
    ] as const)
      expect(read(`#chart/${typed}`)).toEqual({
        page: 'workspace',
        stocks: [symbol],
        years: null,
      });
  });
  it('reads the years only where the page offers them', () => {
    expect(read('#quant/AAPL/10y').years).toBe(10);
    expect(read('#quant/AAPL/10Y').years).toBe(10);
    expect(read('#quant/AAPL/7y')).toMatchObject({
      stocks: ['AAPL'],
      years: null,
    });
    expect(read('#chart/AAPL/5y').years).toBe(5);
    expect(read('#chart/AAPL/10y').years).toBeNull();
    expect(read('#pairs/KO/PEP/3y')).toEqual({
      page: 'pairs',
      stocks: ['KO', 'PEP'],
      years: 3,
    });
  });
  it('says what is wrong instead of asking Yahoo', () => {
    for (const [hash, problem] of [
      ['#chart/^GSPC', '“^GSPC” in the address is not a ticker'],
      ['#quant/AAPL.TO', '“AAPL.TO”'],
      ['#chart/..%2Fetc', '“../etc”'],
      ['#chart/%E0%A4%A', '“%E0%A4%A”'],
      ['#chart/AAPL/MSFT', 'should name one stock'],
      ['#monthly/5y', 'should name one stock'],
      ['#pairs/KO', 'should name two stocks'],
      ['#pairs/KO/ko', 'the same stock twice'],
      ['#pairs/KO/HSBA.L', 'needs one market'],
    ] as const) {
      const address = read(hash);
      expect(address.stocks).toEqual([]);
      expect(address.problem).toContain(problem);
    }
    // A long one is quoted only in part.
    expect(read(`#chart/${'x'.repeat(5000)}`).problem!.length).toBeLessThan(
      200,
    );
  });
});

describe('formatAddress', () => {
  it('writes addresses that read back the same', () => {
    for (const hash of [
      '',
      '#correlation',
      '#chart/AAPL',
      '#chart/AAPL/5y',
      '#chart/M%26M.NS',
      '#monthly/0700.HK/15y',
      '#pairs/HDFCBANK.NS/ICICIBANK.NS/2y',
    ])
      expect(formatAddress(read(hash))).toBe(hash);
    expect(chartAddress('M&M.NS')).toBe('#chart/M%26M.NS');
    // A year is what the Chart page opens with, so it goes unsaid.
    expect(formatAddress(read('#chart/AAPL/1y'))).toBe('#chart/AAPL');
  });
});

it('knows when the view asked for is already shown', () => {
  const same = (shown: string, asked: string) =>
    sameView(read(shown), read(asked));
  expect(same('#quant/AAPL/5y', '#quant/AAPL/5y')).toBe(true);
  expect(same('#quant/AAPL/5y', '#quant/AAPL')).toBe(true);
  expect(same('#quant/AAPL/5y', '#quant/AAPL/10y')).toBe(false);
  expect(same('#quant/AAPL/5y', '#monthly/AAPL/5y')).toBe(false);
  expect(same('#chart/AAPL/5y', '#chart/AAPL')).toBe(false);
  expect(same('#pairs/KO/PEP', '#pairs/PEP/KO')).toBe(false);
});

it('gives only Yahoo stocks an address, with the nearest length of history', () => {
  const dataset = fixtureDataset();
  expect(datasetAddress('quant', dataset)).toBeNull();
  const yahoo = (from: string) => ({
    ...dataset,
    metadata: {
      ...dataset.metadata,
      provider: 'yahoo-finance',
      listing: { ...dataset.metadata.listing, symbol: 'AAPL' },
      requestedRange: { from, to: '2026-12-22' } as NonNullable<
        typeof dataset.metadata.requestedRange
      >,
    },
  });
  const years = (from: string) =>
    datasetAddress('quant', yahoo(from))?.years ?? null;
  // The picker asks for 35 extra days; the chart for a year plus a warm-up.
  expect(years('2021-11-17')).toBe(5);
  expect(years('2011-11-17')).toBe(15);
  expect(years('2023-12-23')).toBe(3);
});
