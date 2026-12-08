import { expect, it } from 'vitest';
import { relaySymbolPattern } from '../server/yahoo-relay';
import { findMarket, markets, parseTickers } from './markets';

it('offers the seven markets, each starting with an all-sector list of ten', () => {
  expect(markets.map((market) => market.id)).toEqual([
    'dow',
    'sp500',
    'nasdaq100',
    'nse',
    'ftse100',
    'hangseng',
    'nikkei225',
  ]);
  for (const market of markets) {
    expect(market.industries[0]!.id).toBe('all');
    expect(market.industries[0]!.symbols).toHaveLength(10);
  }
});

it('keeps every curated ticker valid, unique and fetchable through the relay', () => {
  for (const market of markets)
    for (const industry of market.industries) {
      expect(industry.symbols.length).toBeGreaterThanOrEqual(2);
      expect(industry.symbols.length).toBeLessThanOrEqual(10);
      expect(new Set(industry.symbols).size).toBe(industry.symbols.length);
      for (const ticker of industry.symbols) {
        expect(ticker).toMatch(market.tickerPattern);
        expect(`${ticker}${market.suffix}`).toMatch(relaySymbolPattern);
      }
    }
});

it('parses edited tickers, strips the NSE suffix and reports invalid entries', () => {
  expect(parseTickers(findMarket('nse'), 'tcs.ns, infy  m&m,TCS')).toEqual({
    tickers: ['TCS', 'INFY', 'M&M'],
    invalid: [],
  });
  expect(parseTickers(findMarket('sp500'), 'aapl brk-b ../x 1ABC')).toEqual({
    tickers: ['AAPL', 'BRK-B'],
    invalid: ['../X', '1ABC'],
  });
});

it("puts London and Hong Kong tickers in Yahoo's form before checking them", () => {
  expect(
    parseTickers(findMarket('ftse100'), 'hsba.l, BT.A av. 0700.HK'),
  ).toEqual({
    tickers: ['HSBA', 'BT-A', 'AV'],
    invalid: ['0700.HK'],
  });
  expect(
    parseTickers(findMarket('hangseng'), '700 0005.hk 00005 80700 tencent'),
  ).toEqual({
    tickers: ['0700', '0005'],
    invalid: ['80700', 'TENCENT'],
  });
  expect(parseTickers(findMarket('nikkei225'), '7203.t 285a 72030')).toEqual({
    tickers: ['7203', '285A'],
    invalid: ['72030'],
  });
});

it('checks each market against the currencies and zone Yahoo reports for it', () => {
  expect(findMarket('ftse100')).toMatchObject({
    currencies: ['GBp', 'GBP', 'USD'],
    timezone: 'Europe/London',
    suffix: '.L',
  });
  expect(findMarket('hangseng')).toMatchObject({
    currencies: ['HKD'],
    timezone: 'Asia/Hong_Kong',
  });
  expect(findMarket('nikkei225')).toMatchObject({
    currencies: ['JPY'],
    timezone: 'Asia/Tokyo',
  });
  expect(findMarket('nse').currencies).toEqual(['INR']);
});
