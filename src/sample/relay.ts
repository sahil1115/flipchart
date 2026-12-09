import { isTradingDate } from '../data/normalize';
import { markets } from '../correlation/markets';
import { benchmarks } from '../performance/performance';
import { exchangeDate } from '../providers/twelve-data';
import { yahooMarketOf, yahooMarkets } from '../providers/yahoo-finance';
import type { YahooMarket } from '../providers/yahoo-finance';
import { rotationUniverses } from '../rotation/universes';
import { relayQueryPattern, relaySymbolPattern } from '../server/yahoo-relay';
import { sampleNameNote, sampleStocks } from './catalog';

/*
 * The hosted preview's stand-in for the local Yahoo relay. It answers the
 * relay's two routes in the browser, in Yahoo's response format, with prices
 * generated from a small factor model: a world shock, one factor per market
 * with calm and stormy spells and rare large moves, one factor per sector
 * that drifts in and out of favour, and each stock's own noise. The same
 * symbol and date always give the same price, so pages agree with each other.
 * Names carry "(sample prices)", and the pages credit sample data, not Yahoo.
 */

const DAY = 86_400_000;
/** Monday 2 January 1995: session 0. */
const EPOCH = Date.UTC(1995, 0, 2);
/** Prices are scaled so this session has the stock's sample level. */
const ANCHOR_DATE = '2026-01-02';

/** Weekday sessions since the epoch; null for a weekend or a date before it. */
export function sessionIndex(date: string): number | null {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - EPOCH) / DAY);
  const weekday = days % 7;
  if (days < 0 || weekday > 4) return null;
  return Math.floor(days / 7) * 5 + weekday;
}
export function sessionDate(index: number): string {
  const days = Math.floor(index / 5) * 7 + (index % 5);
  return new Date(EPOCH + days * DAY).toISOString().slice(0, 10);
}
/** The last session on or before a date. */
function sessionAtOrBefore(date: string): number {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - EPOCH) / DAY);
  return Math.floor(days / 7) * 5 + Math.min(days % 7, 4);
}

/** FNV-1a: a stable 32-bit seed from a name. */
function seedOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
/** A uniform number in (0, 1) for a seed and a counter, in any order. */
function uniform(seed: number, counter: number): number {
  let x = (seed ^ Math.imul(counter + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x ^= x >>> 16;
  return ((x >>> 0) + 0.5) / 4_294_967_296;
}
/** A standard normal draw (Box–Muller) for a seed and a counter. */
function normal(seed: number, counter: number): number {
  return (
    Math.sqrt(-2 * Math.log(uniform(seed, 2 * counter))) *
    Math.cos(2 * Math.PI * uniform(seed, 2 * counter + 1))
  );
}
/** A fixed parameter in [low, high) drawn from a name. */
const parameter = (name: string, slot: number, low: number, high: number) =>
  low + (high - low) * uniform(seedOf(name), 1_000_000 + slot);

interface MarketStyle {
  /** Session open, exchange standard time, as Yahoo stamps daily bars. */
  open: string;
  offset: string;
  /** Range of sample price levels at the anchor date. */
  levels: [number, number];
  /** Yearly drift and typical daily move of the market factor. */
  drift: number;
  move: number;
  /** Typical daily share volume. */
  volume: [number, number];
}
const styles: Record<YahooMarket, MarketStyle> = {
  us: {
    open: '09:30',
    offset: '-05:00',
    levels: [40, 650],
    drift: 0.09,
    move: 0.0095,
    volume: [3e6, 8e7],
  },
  india: {
    open: '09:15',
    offset: '+05:30',
    levels: [180, 4200],
    drift: 0.12,
    move: 0.0095,
    volume: [8e5, 2e7],
  },
  uk: {
    open: '08:00',
    offset: '+00:00',
    levels: [120, 4800],
    drift: 0.05,
    move: 0.009,
    volume: [1e6, 4e7],
  },
  hk: {
    open: '09:30',
    offset: '+08:00',
    levels: [6, 480],
    drift: 0.04,
    move: 0.0125,
    volume: [2e6, 6e7],
  },
  japan: {
    open: '09:00',
    offset: '+09:00',
    levels: [700, 12_000],
    drift: 0.06,
    move: 0.011,
    volume: [5e5, 2e7],
  },
};

/** Industry ids from the market lists, grouped into shared sector factors. */
const sectorOfIndustry: Record<string, string> = {
  technology: 'tech',
  'information-technology': 'tech',
  semiconductors: 'tech',
  'software-hardware': 'tech',
  it: 'tech',
  electronics: 'tech',
  'communication-services': 'telecom',
  'telecom-services': 'telecom',
  'utilities-telecom': 'utilities',
  financials: 'financials',
  banking: 'financials',
  'financial-services': 'financials',
  'health-care': 'health',
  pharma: 'health',
  consumer: 'consumer',
  'consumer-discretionary': 'consumer',
  services: 'consumer',
  autos: 'autos',
  auto: 'autos',
  'consumer-staples': 'staples',
  fmcg: 'staples',
  industrials: 'industrials',
  'capital-goods': 'industrials',
  'autos-machinery': 'industrials',
  trading: 'industrials',
  energy: 'energy',
  'energy-telecom': 'energy',
  'energy-mining': 'energy',
  'energy-utilities': 'energy',
  materials: 'materials',
  metals: 'materials',
  utilities: 'utilities',
  'real-estate': 'property',
  property: 'property',
};
const sectorNames = [...new Set(Object.values(sectorOfIndustry))];
/** The sector each rotation fund follows. */
const fundSectors: Record<string, string> = {
  XLK: 'tech',
  XLC: 'telecom',
  XLY: 'consumer',
  XLP: 'staples',
  XLE: 'energy',
  XLF: 'financials',
  XLV: 'health',
  XLI: 'industrials',
  XLB: 'materials',
  XLRE: 'property',
  XLU: 'utilities',
  'BANKBEES.NS': 'financials',
  'PSUBNKBEES.NS': 'financials',
  'ITBEES.NS': 'tech',
  'PHARMABEES.NS': 'health',
  'AUTOBEES.NS': 'autos',
  'FMCGIETF.NS': 'staples',
  'METALIETF.NS': 'materials',
  'OILIETF.NS': 'energy',
  'CONSUMBEES.NS': 'consumer',
  'MOREALTY.NS': 'property',
};

/** Funds that track a whole market. */
const indexFunds = new Set([
  ...Object.entries(benchmarks).map(
    ([id, fund]) =>
      fund.ticker + markets.find((market) => market.id === id)!.suffix,
  ),
  ...rotationUniverses.map(
    (universe) =>
      universe.benchmark.ticker +
      markets.find((market) => market.id === universe.marketId)!.suffix,
  ),
  '1306.T',
]);

/** The sector factor a stock follows: from the market lists, else by name. */
function sectorOf(symbol: string, market: YahooMarket): string {
  const fund = fundSectors[symbol];
  if (fund) return fund;
  for (const list of markets) {
    if (list.yahoo !== market || !symbol.endsWith(list.suffix)) continue;
    const ticker = list.suffix ? symbol.slice(0, -list.suffix.length) : symbol;
    const industry = list.industries.find(
      (item) => item.id !== 'all' && item.symbols.includes(ticker),
    );
    if (industry) return sectorOfIndustry[industry.id] ?? industry.id;
  }
  return sectorNames[Math.floor(parameter(symbol, 0, 0, sectorNames.length))]!;
}

/** Factor paths, built once from the epoch and extended when needed. */
const factors = new Map<string, Float64Array>();
function factor(
  key: string,
  length: number,
  build: (length: number) => Float64Array,
): Float64Array {
  const cached = factors.get(key);
  if (cached && cached.length >= length) return cached;
  const built = build(length + 260);
  factors.set(key, built);
  return built;
}

/** How stormy each market's session is: calm and stormy spells, around 1. */
function weather(market: YahooMarket, length: number) {
  return factor(`weather:${market}`, length, (size) => {
    const out = new Float64Array(size);
    const seed = seedOf(`weather:${market}`);
    let level = 0;
    for (let i = 0; i < size; i++) {
      level = 0.985 * level + 0.06 * normal(seed, i);
      out[i] = Math.exp(level);
    }
    return out;
  });
}
/** A market's daily log return: a shared world shock plus its own. */
function marketReturns(market: YahooMarket, length: number) {
  return factor(`market:${market}`, length, (size) => {
    const out = new Float64Array(size);
    const style = styles[market];
    const storm = weather(market, size);
    const world = seedOf('world');
    const own = seedOf(`market:${market}`);
    const jumps = seedOf(`jumps:${market}`);
    for (let i = 0; i < size; i++) {
      let shock = 0.5 * normal(world, i) + 0.866 * normal(own, i);
      // Rare large moves, falls more often than rises.
      const jump = uniform(jumps, i);
      if (jump < 0.005) shock = -3.2 * Math.abs(shock) - 1.5;
      else if (jump < 0.008) shock = 2.6 * Math.abs(shock) + 1;
      out[i] = style.drift / 252 + style.move * storm[i]! * shock;
    }
    return out;
  });
}
/** A sector's return beyond the market: its own noise and a slow cycle. */
function sectorReturns(market: YahooMarket, sector: string, length: number) {
  const key = `sector:${market}:${sector}`;
  return factor(key, length, (size) => {
    const out = new Float64Array(size);
    const storm = weather(market, size);
    const seed = seedOf(key);
    const move = parameter(key, 1, 0.006, 0.009);
    const tilt = parameter(key, 2, -0.03, 0.05) / 252;
    const swing = parameter(key, 3, 0.1, 0.22) / 252;
    const period = parameter(key, 4, 140, 320);
    const phase = parameter(key, 5, 0, 2 * Math.PI);
    for (let i = 0; i < size; i++)
      out[i] =
        tilt +
        swing * Math.sin((2 * Math.PI * i) / period + phase) +
        move * Math.sqrt(storm[i]!) * normal(seed, i);
    return out;
  });
}

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
/** Rounded as an exchange would quote it, never to zero. */
function price(value: number) {
  const places = value >= 1000 ? 1 : value >= 1 ? 2 : 4;
  return Math.max(Number(value.toFixed(places)), 10 ** -places);
}

/** Daily bars for sessions first..last of one symbol. */
export function sampleBars(symbol: string, first: number, last: number): Bar[] {
  const market = yahooMarketOf(symbol);
  const style = styles[market];
  const anchor = sessionIndex(ANCHOR_DATE)!;
  const length = Math.max(last, anchor) + 1;
  const storm = weather(market, length);
  const broad = marketReturns(market, length);
  const fund = indexFunds.has(symbol);
  const sector = fund
    ? null
    : sectorReturns(market, sectorOf(symbol, market), length);
  const etf = fund || symbol in fundSectors;
  const beta = fund
    ? 1
    : parameter(symbol, 1, etf ? 0.85 : 0.65, etf ? 1.1 : 1.35);
  const load = parameter(symbol, 2, etf ? 0.95 : 0.6, etf ? 1.05 : 1.2);
  const own = fund ? 0.0004 : etf ? 0.002 : parameter(symbol, 3, 0.007, 0.015);
  const alpha = fund
    ? 0
    : parameter(symbol, 4, etf ? -0.01 : -0.04, etf ? 0.02 : 0.12) / 252;
  const level = Math.exp(
    parameter(symbol, 5, Math.log(style.levels[0]), Math.log(style.levels[1])),
  );
  const shares = Math.exp(
    parameter(symbol, 6, Math.log(style.volume[0]), Math.log(style.volume[1])),
  );
  const seed = seedOf(`stock:${symbol}`);
  const gaps = seedOf(`gap:${symbol}`);
  const highs = seedOf(`high:${symbol}`);
  const lows = seedOf(`low:${symbol}`);
  const turnover = seedOf(`volume:${symbol}`);

  // Log price from the epoch; the anchor session sits at the sample level.
  const returns = new Float64Array(length);
  const logs = new Float64Array(length);
  let total = 0;
  for (let i = 0; i < length; i++) {
    let noise = normal(seed, i);
    if (!fund && uniform(seed, 1e7 + i) < 0.004) noise *= 3.5;
    const value =
      alpha +
      beta * broad[i]! +
      (sector ? load * sector[i]! : 0) +
      own * Math.sqrt(storm[i]!) * noise;
    returns[i] = value;
    total += value;
    logs[i] = total;
  }
  const shift = Math.log(level) - logs[anchor]!;
  const bars: Bar[] = [];
  for (let i = Math.max(first, 1); i <= last; i++) {
    const close = Math.exp(logs[i]! + shift);
    const previous = Math.exp(logs[i - 1]! + shift);
    const typical = Math.hypot(
      beta * style.move * storm[i]!,
      own * Math.sqrt(storm[i]!),
      0.005,
    );
    const open =
      previous * Math.exp(0.3 * returns[i]! + 0.25 * typical * normal(gaps, i));
    const rounded = { open: price(open), close: price(close) };
    const high = price(
      Math.max(open, close) *
        Math.exp(0.6 * typical * Math.abs(normal(highs, i))),
    );
    const low = price(
      Math.min(open, close) *
        Math.exp(-0.6 * typical * Math.abs(normal(lows, i))),
    );
    bars.push({
      date: sessionDate(i),
      ...rounded,
      high: Math.max(high, rounded.open, rounded.close),
      low: Math.min(low, rounded.open, rounded.close),
      volume: Math.round(
        shares *
          Math.exp(
            0.3 * normal(turnover, i) +
              Math.min(2, (Math.abs(returns[i]!) / typical) * 0.35),
          ),
      ),
    });
  }
  return bars;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const refuse = (status: number, category: string, message: string) =>
  json(status, { error: { category, message } });

const marketExchange = (market: YahooMarket) =>
  Object.keys(yahooMarkets[market].exchanges)[0]!;
const tickerOf = (symbol: string, market: YahooMarket) => {
  const suffix = yahooMarkets[market].suffix;
  return suffix ? symbol.slice(0, -suffix.length) : symbol;
};

function history(url: URL, now: Date): Response {
  const symbol = url.searchParams.get('symbol') ?? '';
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  // The same checks, and the same refusal, as the local relay.
  if (
    !relaySymbolPattern.test(symbol) ||
    !isTradingDate(from) ||
    !isTradingDate(to) ||
    from > to ||
    Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) >
      30 * 366 * DAY ||
    [...url.searchParams.keys()].some(
      (key) => !['symbol', 'from', 'to'].includes(key),
    )
  )
    return refuse(
      400,
      'unsupported-listing',
      'Use a US ticker or a symbol ending in .NS (NSE), .L (London), .HK (Hong Kong) or .T (Tokyo), and an ordered date range of at most 30 years.',
    );
  const market = yahooMarketOf(symbol);
  const config = yahooMarkets[market];
  const style = styles[market];
  // Sample sessions close each weekday; today's is not in yet.
  const today = exchangeDate(config.timezone, now);
  const start = Math.max(
    0,
    sessionAtOrBefore(from) + (sessionIndex(from) === null ? 1 : 0),
  );
  const last = Math.min(
    sessionAtOrBefore(to),
    sessionAtOrBefore(today) - (sessionIndex(today) === null ? 0 : 1),
  );
  const bars = last >= start ? sampleBars(symbol, start, last) : [];
  const known = sampleStocks.find(
    (item) =>
      item.market === market && item.ticker === tickerOf(symbol, market),
  );
  const fund = indexFunds.has(symbol) || symbol in fundSectors;
  const name = `${known?.name ?? tickerOf(symbol, market)}${sampleNameNote}`;
  return json(200, {
    chart: {
      error: null,
      result: [
        {
          meta: {
            currency: Object.keys(config.currencies)[0],
            symbol,
            exchangeName: known?.exchange ?? marketExchange(market),
            instrumentType: known?.type ?? (fund ? 'ETF' : 'EQUITY'),
            exchangeTimezoneName: config.timezone,
            dataGranularity: '1d',
            longName: name,
            shortName: name,
          },
          timestamp: bars.map(
            (bar) =>
              Date.parse(`${bar.date}T${style.open}:00${style.offset}`) / 1000,
          ),
          indicators: {
            quote: [
              {
                open: bars.map((bar) => bar.open),
                high: bars.map((bar) => bar.high),
                low: bars.map((bar) => bar.low),
                close: bars.map((bar) => bar.close),
                volume: bars.map((bar) => bar.volume),
              },
            ],
          },
        },
      ],
    },
  });
}

function search(url: URL): Response {
  const text = (url.searchParams.get('q') ?? '').trim();
  if (
    !relayQueryPattern.test(text) ||
    [...url.searchParams.keys()].some((key) => key !== 'q')
  )
    return refuse(
      400,
      'unsupported-listing',
      'Search with a company name or ticker of at most 40 letters, digits and spaces.',
    );
  const query = text.toLowerCase();
  const matches = sampleStocks.filter((item) => {
    const name = item.name.toLowerCase();
    return (
      item.ticker.toLowerCase().startsWith(query) ||
      name.startsWith(query) ||
      name.split(/[\s,.&-]+/).some((word) => word && word.startsWith(query)) ||
      (query.length >= 4 && name.includes(query))
    );
  });
  return json(200, {
    quotes: matches.slice(0, 20).map((item) => {
      const name = `${item.name}${sampleNameNote}`;
      return {
        symbol: item.ticker + yahooMarkets[item.market].suffix,
        shortname: name,
        longname: name,
        exchange: item.exchange,
        quoteType: item.type,
      };
    }),
  });
}

/**
 * A fetch for the relay's routes that answers in the browser. Other URLs
 * go to the network unchanged.
 */
export function createSampleRelay({
  now = () => new Date(),
  pause = 80,
}: {
  now?: () => Date;
  /** Milliseconds before each answer, like a quick network. */
  pause?: number;
} = {}): typeof fetch {
  return async (input, init) => {
    const href =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(href, globalThis.location?.href ?? 'http://localhost/');
    const route = url.pathname.endsWith('/api/yahoo/history')
      ? history
      : url.pathname.endsWith('/api/yahoo/search')
        ? search
        : null;
    if (!route) return fetch(input, init);
    const signal = init?.signal;
    // Loading states show briefly, as they would on a quick network.
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener('abort', stop);
        resolve();
      };
      const stop = () => {
        clearTimeout(timer);
        reject(new DOMException('The request was cancelled.', 'AbortError'));
      };
      const timer = setTimeout(done, pause);
      if (signal?.aborted) stop();
      else signal?.addEventListener('abort', stop, { once: true });
    });
    return route(url, now());
  };
}
export const sampleRelayFetch = createSampleRelay();
