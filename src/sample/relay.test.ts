import { expect, it } from 'vitest';
import { loadCloses, clearCloseCache } from '../correlation/history';
import { markets } from '../correlation/markets';
import type { TradingDate } from '../data/types';
import type { HistoryRequest } from '../providers/types';
import {
  YahooFinanceProvider,
  yahooListing,
  yahooMarketIds,
  yahooMarkets,
} from '../providers/yahoo-finance';
import { rotationUniverses } from '../rotation/universes';
import { samplePicks } from './catalog';
import {
  createSampleRelay,
  sampleBars,
  sessionDate,
  sessionIndex,
} from './relay';

const now = new Date('2026-12-08T15:00:00Z');
const relay = createSampleRelay({ now: () => now, pause: 0 });
const provider = new YahooFinanceProvider(relay, () => now, '/flipchart/');
const signal = () => new AbortController().signal;
const history = (
  symbol: string,
  from: TradingDate,
  to: TradingDate,
): HistoryRequest => {
  const market =
    yahooMarketIds.find(
      (id) =>
        yahooMarkets[id].suffix && symbol.endsWith(yahooMarkets[id].suffix),
    ) ?? 'us';
  return {
    listing: yahooListing(symbol, market),
    interval: 'daily',
    adjustment: 'unknown',
    from,
    to,
    accessProfile: { sessionId: 'sample', plan: null },
  };
};

it('numbers weekdays from the epoch and skips weekends', () => {
  expect(sessionIndex('1995-01-02')).toBe(0);
  expect(sessionIndex('1995-01-06')).toBe(4);
  expect(sessionIndex('1995-01-07')).toBeNull();
  expect(sessionIndex('1995-01-09')).toBe(5);
  expect(sessionIndex('1994-12-30')).toBeNull();
  for (const index of [0, 4, 5, 1234, 8000])
    expect(sessionIndex(sessionDate(index))).toBe(index);
});

it('loads valid history for every market through the Yahoo provider', async () => {
  for (const pick of samplePicks) {
    const symbol = pick.stock.ticker + yahooMarkets[pick.stock.market].suffix;
    const dataset = await provider.getOHLCV(
      history(symbol, '2021-12-01', '2026-12-08'),
      '',
      signal(),
    );
    const { candles, metadata } = dataset;
    expect(candles.length).toBeGreaterThan(1250);
    expect(metadata.skippedSessions).toBeUndefined();
    // Sample sessions close each weekday; today's is not in yet. At 15:00
    // UTC it is already 9 December in Tokyo.
    expect(candles.at(-1)!.time).toBe(
      pick.stock.market === 'japan' ? '2026-12-08' : '2026-12-07',
    );
    expect(candles.every((bar) => !bar.incomplete)).toBe(true);
    expect(metadata.listing.name).toMatch(/\(sample prices\)$/);
    expect(metadata.listing.currency).toBe(
      Object.values(yahooMarkets[pick.stock.market].currencies)[0],
    );
    for (const bar of candles) {
      expect(new Date(`${bar.time}T00:00:00Z`).getUTCDay()).not.toBe(0);
      expect(new Date(`${bar.time}T00:00:00Z`).getUTCDay()).not.toBe(6);
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeGreaterThan(0);
      expect(Number.isInteger(bar.volume)).toBe(true);
    }
  }
});

it('serves every market list and rotation fund through the page loader', async () => {
  clearCloseCache();
  for (const market of markets) {
    const tickers = market.industries[0]!.symbols;
    const loaded = await loadCloses(market, tickers, signal(), () => {}, {
      fetcher: relay,
      base: '/flipchart/',
      now,
    });
    expect(loaded.failures).toEqual([]);
    expect(loaded.series).toHaveLength(tickers.length);
    for (const series of loaded.series)
      expect(series.closes.size).toBeGreaterThan(40);
  }
  for (const universe of rotationUniverses) {
    const market = markets.find((item) => item.id === universe.marketId)!;
    const tickers = [
      universe.benchmark.ticker,
      ...universe.sectors.map((sector) => sector.ticker),
    ];
    const loaded = await loadCloses(market, tickers, signal(), () => {}, {
      fetcher: relay,
      base: '/flipchart/',
      now,
      lookback: 400,
    });
    expect(loaded.failures).toEqual([]);
  }
});

it('gives the same prices for a date whatever the window', () => {
  const start = sessionIndex('2024-01-02')!;
  const end = sessionIndex('2024-12-31')!;
  const wide = sampleBars('AAPL', start - 500, end);
  const narrow = sampleBars('AAPL', start, end);
  expect(wide.slice(-narrow.length)).toEqual(narrow);
  expect(sampleBars('AAPL', start, end)).toEqual(narrow);
  expect(sampleBars('MSFT', start, end)).not.toEqual(narrow);
});

it('moves stocks of one sector together more than stocks of different sectors', () => {
  const start = sessionIndex('2024-01-02')!;
  const end = sessionIndex('2025-12-31')!;
  const returns = (symbol: string) => {
    const closes = sampleBars(symbol, start, end).map((bar) => bar.close);
    return closes.slice(1).map((close, i) => Math.log(close / closes[i]!));
  };
  const average = (pairs: [string, string][]) =>
    pairs.reduce((sum, [a, b]) => {
      const [x, y] = [returns(a), returns(b)];
      const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length;
      const [mx, my] = [mean(x), mean(y)];
      let sxy = 0,
        sxx = 0,
        syy = 0;
      x.forEach((value, i) => {
        sxy += (value - mx) * (y[i]! - my);
        sxx += (value - mx) ** 2;
        syy += (y[i]! - my) ** 2;
      });
      return sum + sxy / Math.sqrt(sxx * syy) / pairs.length;
    }, 0);
  const tech = average([
    ['AAPL', 'MSFT'],
    ['NVDA', 'AVGO'],
    ['MSFT', 'ORCL'],
  ]);
  const mixed = average([
    ['AAPL', 'XOM'],
    ['MSFT', 'JNJ'],
    ['NVDA', 'PG'],
  ]);
  expect(tech).toBeGreaterThan(mixed + 0.1);
  expect(mixed).toBeGreaterThan(0.15);
  // A market fund follows its market closely.
  expect(average([['SPY', 'DIA']])).toBeGreaterThan(0.95);
});

it('searches sample names across markets and keeps the market filter', async () => {
  const search = (query: string, market: string) =>
    provider.searchSymbol(query, '', signal(), { market });
  expect((await search('apple', 'us')).map((item) => item.symbol)).toEqual([
    'AAPL',
  ]);
  expect((await search('HSBC', 'uk')).map((item) => item.symbol)).toEqual([
    'HSBA.L',
  ]);
  expect((await search('HSBC', 'hk')).map((item) => item.symbol)).toEqual([
    '0005.HK',
  ]);
  const [reliance] = await search('reli', 'india');
  expect(reliance).toMatchObject({
    symbol: 'RELIANCE.NS',
    exchange: 'NSE',
    name: 'Reliance Industries Limited (sample prices)',
  });
  // A ticker outside the catalog still loads as typed.
  expect((await search('ZOMATO', 'india')).map((item) => item.symbol)).toEqual([
    'ZOMATO.NS',
  ]);
});

it('refuses what the local relay refuses, with the same messages', async () => {
  const bad = await relay(
    '/flipchart/api/yahoo/history?symbol=%5EGSPC&from=2026-01-01&to=2026-02-01',
  );
  expect(bad.status).toBe(400);
  expect(await bad.json()).toMatchObject({
    error: { category: 'unsupported-listing' },
  });
  const reversed = await relay(
    '/flipchart/api/yahoo/history?symbol=AAPL&from=2026-02-01&to=2026-01-01',
  );
  expect(reversed.status).toBe(400);
  const query = await relay('/flipchart/api/yahoo/search?q=%3Cscript%3E');
  expect(query.status).toBe(400);
});

it('stops when the request is cancelled', async () => {
  const controller = new AbortController();
  const pending = relay(
    '/flipchart/api/yahoo/history?symbol=AAPL&from=2026-01-01&to=2026-02-01',
    { signal: controller.signal },
  );
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});
