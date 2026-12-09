import { expect, it, vi } from 'vitest';
import {
  YahooFinanceProvider,
  marketOfListing,
  yahooListing,
  yahooMarketIds,
  yahooMarketOf,
  yahooMarkets,
  yahooNseListing,
} from './yahoo-finance';
import { relaySymbolPattern } from '../server/yahoo-relay';
import type { HistoryRequest } from './types';
import { LiveSession } from './live-session';
import { yahooHistory } from '../../tests/fixtures/yahoo-finance';

const request: HistoryRequest = {
  listing: yahooNseListing('FIXTURE'),
  interval: 'daily',
  adjustment: 'unknown',
  from: '2025-01-01',
  to: '2026-10-12',
  accessProfile: { sessionId: 'fixture', plan: null },
};
const signal = () => new AbortController().signal;
const now = () => new Date('2026-10-12T12:00:00Z');
function provider(payload: unknown, status = 200) {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(payload, { status }),
  );
  return {
    api: new YahooFinanceProvider(fetcher, now, '/flipchart/'),
    fetcher,
  };
}

const searchPayload = {
  quotes: [
    {
      exchange: 'NMS',
      quoteType: 'EQUITY',
      symbol: 'AAPL',
      longname: 'Apple Inc.',
      shortname: 'Apple Inc.',
    },
    {
      exchange: 'NYQ',
      quoteType: 'EQUITY',
      symbol: 'BRK-B',
      shortname: 'Berkshire',
    },
    {
      exchange: 'PCX',
      quoteType: 'ETF',
      symbol: 'SPY',
      longname: 'SPDR S&P 500',
    },
    { exchange: 'CME', quoteType: 'FUTURE', symbol: 'STSLA=F' },
    { exchange: 'NMS', quoteType: 'OPTION', symbol: 'AAPL250117C00100000' },
    {
      exchange: 'NSI',
      quoteType: 'EQUITY',
      symbol: 'RELIANCE.NS',
      longname: 'Reliance Industries Limited',
    },
    { exchange: 'BSE', quoteType: 'EQUITY', symbol: 'RELIANCE.BO' },
    null,
  ],
};

it('builds validated listings for NSE and US symbols', () => {
  expect(yahooNseListing('m&m.ns').symbol).toBe('M&M.NS');
  expect(yahooNseListing(' bajaj-auto ').symbol).toBe('BAJAJ-AUTO.NS');
  expect(yahooListing('brk.b', 'us')).toMatchObject({
    id: 'live:yahoo-finance:BRK-B',
    symbol: 'BRK-B',
    currency: 'USD',
    timezone: 'America/New_York',
  });
  for (const value of [
    'AAPL.BO',
    'Reliance Industries',
    'https://localhost/',
    '^NSEI',
    '../secret',
  ])
    expect(() => yahooNseListing(value)).toThrow();
  for (const value of ['^GSPC', 'Apple Inc', 'TOOLONGTICKER1', '1ABC'])
    expect(() => yahooListing(value, 'us')).toThrow();
});

it("builds London, Hong Kong and Tokyo listings in Yahoo's form", () => {
  expect(yahooListing('hsba', 'uk')).toMatchObject({
    id: 'live:yahoo-finance:HSBA.L',
    symbol: 'HSBA.L',
    exchange: 'LSE',
    mic: 'XLON',
    currency: 'GBX',
    timezone: 'Europe/London',
  });
  expect(yahooListing('BT.A', 'uk').symbol).toBe('BT-A.L');
  expect(yahooListing('av.', 'uk').symbol).toBe('AV.L');
  expect(yahooListing('SHEL.L', 'uk').symbol).toBe('SHEL.L');
  expect(yahooListing('700', 'hk')).toMatchObject({
    symbol: '0700.HK',
    exchange: 'HKEX',
    currency: 'HKD',
    timezone: 'Asia/Hong_Kong',
  });
  // HKEX writes five digits; Yahoo writes four.
  expect(yahooListing('00005', 'hk').symbol).toBe('0005.HK');
  expect(yahooListing('2800.hk', 'hk').symbol).toBe('2800.HK');
  expect(yahooListing('7203', 'japan')).toMatchObject({
    symbol: '7203.T',
    exchange: 'TSE',
    currency: 'JPY',
    timezone: 'Asia/Tokyo',
  });
  expect(yahooListing('285a.t', 'japan').symbol).toBe('285A.T');
  for (const [value, market] of [
    ['80700', 'hk'],
    ['Tencent Holdings', 'hk'],
    ['72030', 'japan'],
    ['A203', 'japan'],
    ['../x', 'uk'],
    ['HSBA.HK', 'uk'],
  ] as const)
    expect(() => yahooListing(value, market)).toThrow();
});

it("keeps every market's symbols inside the relay and its suffix unique", () => {
  const examples = {
    india: 'RELIANCE',
    us: 'AAPL',
    uk: 'HSBA',
    hk: '0700',
    japan: '7203',
  };
  for (const id of yahooMarketIds) {
    const { symbol } = yahooListing(examples[id], id);
    expect(symbol).toMatch(relaySymbolPattern);
    expect(yahooMarketOf(symbol)).toBe(id);
  }
  expect(yahooMarketOf('BRK-B')).toBe('us');
  expect(marketOfListing('HSBA.L', 'GBX')).toBe('uk');
  expect(marketOfListing('VUAG.L', 'GBP')).toBe('uk');
  // Imported files without a Yahoo suffix fall back to their currency.
  expect(marketOfListing('RELIANCE', 'INR')).toBe('india');
  expect(marketOfListing('7203', 'JPY')).toBe('japan');
  expect(marketOfListing('SAP', 'EUR')).toBeNull();
  expect(Object.keys(yahooMarkets.uk.currencies)).toEqual([
    'GBp',
    'GBP',
    'USD',
  ]);
});

it('searches by name or symbol and keeps only stocks and ETFs on the chosen market', async () => {
  const { api, fetcher } = provider(searchPayload);
  const us = await api.searchSymbol('apple', '', signal(), { market: 'us' });
  expect(us.map((listing) => listing.symbol)).toEqual(['AAPL', 'BRK-B', 'SPY']);
  expect(us[0]).toMatchObject({
    name: 'Apple Inc.',
    exchange: 'NASDAQ',
    mic: 'XNAS',
    currency: 'USD',
  });
  expect(us[2]).toMatchObject({ exchange: 'NYSE Arca', mic: 'ARCX' });
  const india = await api.searchSymbol('reliance', '', signal(), {
    market: 'india',
  });
  expect(india).toEqual([
    expect.objectContaining({
      symbol: 'RELIANCE.NS',
      name: 'Reliance Industries Limited',
      exchange: 'NSE',
      currency: 'INR',
    }),
  ]);
  expect(String(fetcher.mock.calls[0]![0])).toBe(
    '/flipchart/api/yahoo/search?q=apple',
  );
  expect(fetcher.mock.calls[0]![1]).toMatchObject({
    cache: 'no-store',
    credentials: 'omit',
  });
  // India is the default market.
  expect(
    (await api.searchSymbol('reliance', '', signal())).map((l) => l.symbol),
  ).toEqual(['RELIANCE.NS']);
});

it('searches London, Hong Kong and Tokyo, leaving out other counters', async () => {
  const { api } = provider({
    quotes: [
      { exchange: 'NYQ', quoteType: 'EQUITY', symbol: 'HSBC' },
      {
        exchange: 'HKG',
        quoteType: 'EQUITY',
        symbol: '0005.HK',
        longname: 'HSBC Holdings plc',
      },
      {
        exchange: 'LSE',
        quoteType: 'EQUITY',
        symbol: 'HSBA.L',
        longname: 'HSBC Holdings plc',
      },
      {
        exchange: 'LSE',
        quoteType: 'ETF',
        symbol: 'ISF.L',
        longname: 'iShares Core FTSE 100',
      },
      { exchange: 'HKG', quoteType: 'MUTUALFUND', symbol: '0P00008SPX.HK' },
      // The renminbi counter of Tencent.
      { exchange: 'HKG', quoteType: 'EQUITY', symbol: '80700.HK' },
      {
        exchange: 'JPX',
        quoteType: 'EQUITY',
        symbol: '7203.T',
        longname: 'Toyota Motor Corporation',
      },
      { exchange: 'FRA', quoteType: 'EQUITY', symbol: 'TOM.F' },
    ],
  });
  const find = async (market: string) =>
    (await api.searchSymbol('hsbc', '', signal(), { market })).map(
      (listing) => `${listing.symbol} ${listing.exchange} ${listing.currency}`,
    );
  expect(await find('uk')).toEqual(['HSBA.L LSE GBX', 'ISF.L LSE GBX']);
  expect(await find('hk')).toEqual(['0005.HK HKEX HKD']);
  expect(await find('japan')).toEqual(['7203.T TSE JPY']);
  expect(await find('us')).toEqual(['HSBC NYSE USD']);
});

it('searches every market at once for the quick search, in Yahoo order', async () => {
  const { api } = provider({
    quotes: [
      { exchange: 'NYQ', quoteType: 'EQUITY', symbol: 'HSBC' },
      { exchange: 'HKG', quoteType: 'EQUITY', symbol: '0005.HK' },
      { exchange: 'HKG', quoteType: 'MUTUALFUND', symbol: '0P00008SPX.HK' },
      { exchange: 'LSE', quoteType: 'EQUITY', symbol: 'HSBA.L' },
      { exchange: 'HKG', quoteType: 'EQUITY', symbol: '80700.HK' },
      { exchange: 'NSI', quoteType: 'EQUITY', symbol: 'HSBC.NS' },
      { exchange: 'JPX', quoteType: 'EQUITY', symbol: '7203.T' },
      { exchange: 'TOR', quoteType: 'EQUITY', symbol: 'AAPL.TO' },
      { exchange: 'FRA', quoteType: 'EQUITY', symbol: 'TOM.F' },
      // A London code reported on another market's exchange is refused.
      { exchange: 'NMS', quoteType: 'EQUITY', symbol: 'BARC.L' },
    ],
  });
  expect(
    (await api.searchSymbol('hsbc', '', signal(), { market: 'all' })).map(
      (listing) => `${listing.symbol} ${listing.exchange} ${listing.currency}`,
    ),
  ).toEqual([
    'HSBC NYSE USD',
    '0005.HK HKEX HKD',
    'HSBA.L LSE GBX',
    'HSBC.NS NSE INR',
    '7203.T TSE JPY',
  ]);
  // With no matches, a typed symbol is read by its suffix; bare ones are US.
  const empty = provider({ quotes: [] }).api;
  const typed = async (text: string) =>
    (await empty.searchSymbol(text, '', signal(), { market: 'all' })).map(
      (listing) => listing.symbol,
    );
  expect(await typed('aapl')).toEqual(['AAPL']);
  expect(await typed('reliance.ns')).toEqual(['RELIANCE.NS']);
  expect(await typed('0700.hk')).toEqual(['0700.HK']);
  expect(await typed('7203')).toEqual([]);
});

it('loads London history in pence, pounds or dollars and refuses other currencies', async () => {
  const london = (currency: string) => {
    const payload = yahooHistory(3);
    const result = payload.chart.result[0]!;
    Object.assign(result.meta, {
      symbol: 'HSBA.L',
      currency,
      exchangeName: 'LSE',
      exchangeTimezoneName: 'Europe/London',
      longName: 'HSBC Holdings plc',
    });
    result.timestamp = result.timestamp.map(
      (_, index) => Date.UTC(2025, 0, 2 + index, 8) / 1000,
    );
    return payload;
  };
  const londonRequest: HistoryRequest = {
    ...request,
    listing: yahooListing('HSBA', 'uk'),
  };
  const pence = await provider(london('GBp')).api.getOHLCV(
    londonRequest,
    '',
    signal(),
  );
  expect(pence.metadata.listing).toMatchObject({
    symbol: 'HSBA.L',
    currency: 'GBX',
    exchange: 'LSE',
    timezone: 'Europe/London',
  });
  expect(pence.candles[0]!.time).toBe('2025-01-02');
  const pounds = await provider(london('GBP')).api.getOHLCV(
    londonRequest,
    '',
    signal(),
  );
  expect(pounds.metadata.listing.currency).toBe('GBP');
  // A loaded pound-quoted listing can be requested again.
  await expect(
    provider(london('GBP')).api.getOHLCV(
      { ...londonRequest, listing: pounds.metadata.listing },
      '',
      signal(),
    ),
  ).resolves.toMatchObject({ metadata: { listing: { currency: 'GBP' } } });
  // Compass and IHG trade in dollars in London.
  const dollars = await provider(london('USD')).api.getOHLCV(
    londonRequest,
    '',
    signal(),
  );
  expect(dollars.metadata.listing).toMatchObject({
    currency: 'USD',
    timezone: 'Europe/London',
  });
  await expect(
    provider(london('EUR')).api.getOHLCV(londonRequest, '', signal()),
  ).rejects.toMatchObject({
    category: 'unsupported-listing',
    message: expect.stringContaining(
      'in EUR, which FlipChart does not load for this market (GBp, GBP or USD only)',
    ),
  });
});

it('dates Hong Kong and Tokyo bars in their own time zones', async () => {
  const asia = (
    symbol: string,
    currency: string,
    exchangeName: string,
    zone: string,
    utcHour: number,
  ) => {
    const payload = yahooHistory(2);
    const result = payload.chart.result[0]!;
    Object.assign(result.meta, {
      symbol,
      currency,
      exchangeName,
      exchangeTimezoneName: zone,
    });
    // 09:30 in Hong Kong and 09:00 in Tokyo are the previous evening in UTC
    // only for Tokyo's midnight-adjacent stamps; both stay on their own date.
    result.timestamp = [
      Date.UTC(2025, 0, 6, utcHour, 30) / 1000,
      Date.UTC(2025, 0, 7, utcHour, 30) / 1000,
    ];
    return payload;
  };
  const hk = await provider(
    asia('0700.HK', 'HKD', 'HKG', 'Asia/Hong_Kong', 1),
  ).api.getOHLCV(
    { ...request, listing: yahooListing('700', 'hk') },
    '',
    signal(),
  );
  expect(hk.candles.map((bar) => bar.time)).toEqual([
    '2025-01-06',
    '2025-01-07',
  ]);
  const tokyo = await provider(
    asia('7203.T', 'JPY', 'JPX', 'Asia/Tokyo', 0),
  ).api.getOHLCV(
    { ...request, listing: yahooListing('7203', 'japan') },
    '',
    signal(),
  );
  expect(tokyo.candles.map((bar) => bar.time)).toEqual([
    '2025-01-06',
    '2025-01-07',
  ]);
  expect(tokyo.metadata.listing).toMatchObject({
    currency: 'JPY',
    mic: 'XTKS',
  });
});

it('falls back to the typed symbol when search is empty or unavailable, but not for names', async () => {
  const empty = provider({ quotes: [] }).api;
  expect(await empty.searchSymbol('fixture', '', signal())).toEqual([
    request.listing,
  ]);
  expect(
    await empty.searchSymbol('fixture', '', signal(), { market: 'us' }),
  ).toEqual([yahooListing('FIXTURE', 'us')]);
  expect(await empty.searchSymbol('no such company', '', signal())).toEqual([]);
  const down = provider({}, 502).api;
  expect(await down.searchSymbol('tcs', '', signal())).toEqual([
    yahooListing('TCS', 'india'),
  ]);
  await expect(
    down.searchSymbol('Tata Consultancy', '', signal()),
  ).rejects.toMatchObject({ category: 'unsupported-endpoint' });
  const malformed = provider({ quotes: 'nope' }).api;
  await expect(
    malformed.searchSymbol('Tata Consultancy', '', signal()),
  ).rejects.toMatchObject({ category: 'malformed-response' });
  const limited = provider({}, 429).api;
  await expect(
    limited.searchSymbol('Tata Consultancy', '', signal()),
  ).rejects.toMatchObject({ category: 'quota-exhausted' });
  const controller = new AbortController();
  controller.abort();
  await expect(
    empty.searchSymbol('fixture', '', controller.signal),
  ).rejects.toMatchObject({ category: 'cancelled' });
});

it('loads US history with USD, New York dates and exchange-code validation', async () => {
  const us = (mutate?: (meta: Record<string, unknown>) => void) => {
    const payload = yahooHistory(3);
    const result = payload.chart.result[0]!;
    Object.assign(result.meta, {
      symbol: 'AAPL',
      currency: 'USD',
      exchangeName: 'NMS',
      exchangeTimezoneName: 'America/New_York',
      longName: 'Apple Inc.',
    });
    mutate?.(result.meta);
    result.timestamp = result.timestamp.map(
      (_, index) => Date.UTC(2025, 0, 2 + index, 15) / 1000,
    );
    return payload;
  };
  const usRequest: HistoryRequest = {
    ...request,
    listing: yahooListing('AAPL', 'us'),
  };
  const data = await provider(us()).api.getOHLCV(usRequest, '', signal());
  expect(data.candles.map((bar) => bar.time)).toEqual([
    '2025-01-02',
    '2025-01-03',
    '2025-01-04',
  ]);
  expect(data.metadata.listing).toMatchObject({
    symbol: 'AAPL',
    currency: 'USD',
    timezone: 'America/New_York',
    name: 'Apple Inc.',
  });
  // A line in another currency is named and refused.
  await expect(
    provider(us((meta) => (meta.currency = 'INR'))).api.getOHLCV(
      usRequest,
      '',
      signal(),
    ),
  ).rejects.toMatchObject({
    category: 'unsupported-listing',
    message: expect.stringContaining('Yahoo quotes AAPL in INR'),
  });
  const mismatches: ((meta: Record<string, unknown>) => void)[] = [
    (meta) => (meta.exchangeName = 'NSI'),
    (meta) => (meta.exchangeName = 'SNP'),
    (meta) => (meta.exchangeTimezoneName = 'Asia/Kolkata'),
    (meta) => (meta.instrumentType = 'INDEX'),
  ];
  for (const mutate of mismatches)
    await expect(
      provider(us(mutate)).api.getOHLCV(usRequest, '', signal()),
    ).rejects.toMatchObject({ category: 'malformed-response' });
  // A listing whose currency or zone disagrees with its market is refused up front.
  await expect(
    provider(us()).api.getOHLCV(
      { ...usRequest, listing: { ...usRequest.listing, currency: 'INR' } },
      '',
      signal(),
    ),
  ).rejects.toMatchObject({ category: 'unsupported-listing' });
});

it('loads a keyless session through the base-aware relay and preserves provider OHLC and zero volume', async () => {
  const { api, fetcher } = provider(yahooHistory());
  const session = new LiveSession(api);
  expect(session.connected).toBe(true);
  const data = await session.load(request);
  expect(data.candles[0]).toMatchObject({
    time: '2025-01-01',
    close: 100,
    volume: 0,
  });
  expect(data.metadata).toMatchObject({
    provider: 'yahoo-finance',
    mode: 'live',
    adjustment: 'unknown',
    freshness: 'unknown',
    delay: 'unknown',
    listing: { currency: 'INR', timezone: 'Asia/Kolkata', exchange: 'NSE' },
  });
  const [url, options] = fetcher.mock.calls[0]!;
  expect(String(url)).toMatch(/^\/flipchart\/api\/yahoo\/history\?/);
  expect(options).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  expect(String(url)).not.toMatch(/apikey|credential/);
  await session.load(request);
  expect(fetcher).toHaveBeenCalledTimes(1);
  session.clearCache();
});

it('rejects identity mismatches, malformed arrays, invalid OHLC, and excessive responses', async () => {
  const wrongCurrency = yahooHistory();
  wrongCurrency.chart.result[0]!.meta.currency = 'USD';
  await expect(
    provider(wrongCurrency).api.getOHLCV(request, '', signal()),
  ).rejects.toMatchObject({ category: 'unsupported-listing' });
  const mutations = [
    (data: ReturnType<typeof yahooHistory>) => {
      data.chart.result[0]!.meta.symbol = 'OTHER.NS';
    },
    (data: ReturnType<typeof yahooHistory>) => {
      data.chart.result[0]!.meta.exchangeName = 'BSE';
    },
    (data: ReturnType<typeof yahooHistory>) => {
      data.chart.result[0]!.indicators.quote[0]!.volume.pop();
    },
    // Inconsistent prices on more than 1% of sessions.
    (data: ReturnType<typeof yahooHistory>) => {
      for (let index = 0; index < 4; index++)
        data.chart.result[0]!.indicators.quote[0]!.high[index] = 1;
    },
    (data: ReturnType<typeof yahooHistory>) => {
      data.chart.result[0]!.timestamp[0] = Date.UTC(2024, 0, 1) / 1000;
    },
  ];
  for (const mutate of mutations) {
    const payload = yahooHistory();
    mutate(payload);
    await expect(
      provider(payload).api.getOHLCV(request, '', signal()),
    ).rejects.toMatchObject({ category: 'malformed-response' });
  }
  await expect(
    provider(yahooHistory(5001)).api.getOHLCV(request, '', signal()),
  ).rejects.toMatchObject({ category: 'malformed-response' });
});

it('uses exchange dates, skips completely empty slots, and keeps the current day provisional', async () => {
  const payload = yahooHistory(2);
  payload.chart.result[0]!.timestamp[1] =
    Date.parse('2026-10-11T20:00:00Z') / 1000;
  const data = await provider(payload).api.getOHLCV(request, '', signal());
  expect(data.candles[1]).toMatchObject({
    time: '2026-10-12',
    incomplete: true,
  });
  const empty = structuredClone(payload) as unknown as Record<string, unknown>;
  const raw = empty as {
    chart: { result: { indicators: { quote: Record<string, unknown[]>[] } }[] };
  };
  for (const field of ['open', 'high', 'low', 'close', 'volume'])
    raw.chart.result[0]!.indicators.quote[0]![field]![1] = null;
  expect(
    (await provider(empty).api.getOHLCV(request, '', signal())).candles,
  ).toHaveLength(1);
});

it('skips partially empty slots, accepts the NSE exchange alias and tolerates a missing volume series', async () => {
  const payload = yahooHistory(3);
  const result = payload.chart.result[0]!;
  const quote = result.indicators.quote[0] as unknown as Record<
    string,
    (number | null)[] | undefined
  >;
  quote.close![1] = null;
  result.meta.exchangeName = 'NSE';
  delete quote.volume;
  const data = await provider(payload).api.getOHLCV(request, '', signal());
  expect(data.candles.map((bar) => bar.time)).toEqual([
    '2025-01-01',
    '2025-01-03',
  ]);
  expect(data.candles.every((bar) => bar.volume === null)).toBe(true);
  expect(data.metadata.skippedSessions).toBe(1);
  const clean = await provider(yahooHistory(3)).api.getOHLCV(
    request,
    '',
    signal(),
  );
  expect(clean.metadata.skippedSessions).toBeUndefined();
});

it('skips a session whose open or close lies outside its own range, without changing it', async () => {
  const payload = yahooHistory();
  const quote = payload.chart.result[0]!.indicators.quote[0]!;
  // Yahoo's London bars on 1 May 2024 look like this: open above the high.
  quote.open[10] = quote.high[10]! + 5;
  quote.low[20] = quote.close[20]! + 1;
  quote.high[30] = null as unknown as number;
  const data = await provider(payload).api.getOHLCV(request, '', signal());
  expect(data.candles).toHaveLength(297);
  expect(data.metadata.skippedSessions).toBe(3);
  expect(data.candles.map((bar) => bar.time)).not.toContain('2025-01-11');
  // Every kept bar is exactly as supplied.
  expect(data.candles[10]).toMatchObject({
    time: '2025-01-12',
    open: quote.open[11],
    high: quote.high[11],
    low: quote.low[11],
    close: quote.close[11],
  });
});

it('names the failed validation in the malformed-response message', async () => {
  const payload = yahooHistory(2);
  payload.chart.result[0]!.indicators.quote[0]!.volume.pop();
  await expect(
    provider(payload).api.getOHLCV(request, '', signal()),
  ).rejects.toMatchObject({
    category: 'malformed-response',
    message: expect.stringContaining('Unaligned volume'),
  });
});

it.each([
  [403, 'unsupported-endpoint'],
  [404, 'unsupported-listing'],
  [429, 'quota-exhausted'],
  [502, 'provider-outage'],
])(
  'maps HTTP %s without retry or demo substitution',
  async (status, category) => {
    const { api, fetcher } = provider({}, Number(status));
    await expect(api.getOHLCV(request, '', signal())).rejects.toMatchObject({
      category,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);

it('explains a missing static-host relay and classifies cancelled requests', async () => {
  const api = new YahooFinanceProvider(
    vi.fn(async () => new Response('<html>App shell</html>')) as typeof fetch,
    now,
  );
  await expect(api.getOHLCV(request, '', signal())).rejects.toMatchObject({
    category: 'unsupported-endpoint',
    message: expect.stringContaining('local relay'),
  });
  const controller = new AbortController();
  controller.abort();
  const aborted = new YahooFinanceProvider(
    vi.fn(async () => {
      throw new DOMException('Aborted', 'AbortError');
    }) as typeof fetch,
    now,
  );
  await expect(
    aborted.getOHLCV(request, '', controller.signal),
  ).rejects.toMatchObject({ category: 'cancelled' });
});
