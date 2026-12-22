import { isTradingDate, normalizeCandles } from '../data/normalize';
import { object, validateDataset, validateListing } from '../data/validate';
import type { Candle, Dataset, Listing } from '../data/types';
import type {
  HistoryRequest,
  ProviderCapabilities,
  SearchOptions,
} from './types';
import { ProviderError } from './types';
import { hostedPreview, relayFetch } from '../sample/preview';
import { exchangeDate } from './twelve-data';
import type { ConnectedProvider, ConnectionReport } from './twelve-data';

export type YahooMarket = 'india' | 'us' | 'uk' | 'hk' | 'japan';
export interface YahooMarketConfig {
  /** Shown in the country menus. */
  label: string;
  placeholder: string;
  /** Yahoo's symbol suffix; US tickers have none. */
  suffix: '' | '.NS' | '.L' | '.HK' | '.T';
  /** A ticker without its suffix, as Yahoo writes it. */
  pattern: RegExp;
  /** Typed text, upper-cased, to Yahoo's ticker without the suffix. */
  normalize: (text: string) => string;
  /** Said when typed text is not a ticker of this market. */
  example: string;
  /** What the market's tickers are called, e.g. "London tickers". */
  tickerNoun: string;
  /**
   * Currencies Yahoo may quote for this market, and the listing currency
   * each becomes; the first is assumed until history confirms it. Yahoo
   * quotes most London lines in pence as GBp, stored as GBX; a few, such as
   * Compass and IHG, trade in pounds or dollars.
   */
  currencies: Record<string, string>;
  timezone: string;
  /** Exchange and MIC of a typed symbol, before a search result names them. */
  listing: { exchange: string; mic: string | null };
  /** Yahoo `exchange` codes accepted for this market. */
  exchanges: Record<string, { exchange: string; mic: string | null }>;
}
/** "a", "a or b", "a, b or c". */
const listOr = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`
    : (items[0] ?? '');
const strip = (suffix: string) => (text: string) =>
  text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
export const yahooMarkets: Record<YahooMarket, YahooMarketConfig> = {
  india: {
    label: 'India (NSE)',
    placeholder: 'Company or NSE symbol, e.g. Reliance',
    suffix: '.NS',
    pattern: /^[A-Z0-9][A-Z0-9&_-]{0,39}$/,
    normalize: strip('.NS'),
    example:
      'Enter an NSE trading symbol, such as RELIANCE.NS, TCS.NS, or M&M.NS.',
    tickerNoun: 'NSE symbols',
    currencies: { INR: 'INR' },
    timezone: 'Asia/Kolkata',
    listing: { exchange: 'NSE', mic: 'XNSE' },
    exchanges: {
      NSI: { exchange: 'NSE', mic: 'XNSE' },
      NSE: { exchange: 'NSE', mic: 'XNSE' },
    },
  },
  us: {
    label: 'United States (NASDAQ · NYSE)',
    placeholder: 'Company or ticker, e.g. Apple or AAPL',
    suffix: '',
    pattern: /^[A-Z][A-Z0-9-]{0,9}$/,
    // Yahoo writes class shares with a hyphen: BRK.B is BRK-B.
    normalize: (text) => text.replace(/\./g, '-'),
    example: 'Enter a US ticker, such as AAPL, MSFT, or BRK-B.',
    tickerNoun: 'US tickers',
    currencies: { USD: 'USD' },
    timezone: 'America/New_York',
    listing: { exchange: 'US', mic: null },
    exchanges: {
      NMS: { exchange: 'NASDAQ', mic: 'XNAS' },
      NGM: { exchange: 'NASDAQ', mic: 'XNAS' },
      NCM: { exchange: 'NASDAQ', mic: 'XNAS' },
      NYQ: { exchange: 'NYSE', mic: 'XNYS' },
      ASE: { exchange: 'NYSE American', mic: 'XASE' },
      PCX: { exchange: 'NYSE Arca', mic: 'ARCX' },
      BTS: { exchange: 'Cboe BZX', mic: 'BATS' },
    },
  },
  uk: {
    label: 'United Kingdom (LSE)',
    placeholder: 'Company or LSE ticker, e.g. HSBC or HSBA',
    suffix: '.L',
    pattern: /^[A-Z0-9][A-Z0-9-]{0,9}$/,
    // A class letter takes a hyphen (BT.A is BT-A.L) and a trailing dot goes
    // (AV. is AV.L); any other dot, such as another market's suffix, is refused.
    normalize: (text) =>
      strip('.L')(text)
        .replace(/\.$/, '')
        .replace(/\.([A-Z])$/, '-$1'),
    example: 'Enter a London ticker, such as HSBA.L, SHEL.L, or BT-A.L.',
    tickerNoun: 'London tickers',
    currencies: { GBp: 'GBX', GBP: 'GBP', USD: 'USD' },
    timezone: 'Europe/London',
    listing: { exchange: 'LSE', mic: 'XLON' },
    exchanges: { LSE: { exchange: 'LSE', mic: 'XLON' } },
  },
  hk: {
    label: 'Hong Kong (HKEX)',
    placeholder: 'Company or stock code, e.g. Tencent or 0700',
    suffix: '.HK',
    // Four digits; five-digit codes are mostly renminbi counters.
    pattern: /^\d{4}$/,
    // HKEX writes 00700; Yahoo writes 0700.HK.
    normalize: (text) => {
      const code = strip('.HK')(text);
      return /^\d{1,5}$/.test(code)
        ? String(Number(code)).padStart(4, '0')
        : code;
    },
    example:
      'Enter a Hong Kong stock code, such as 0700.HK, 0005.HK, or 2800.HK.',
    tickerNoun: 'HKEX codes',
    currencies: { HKD: 'HKD' },
    timezone: 'Asia/Hong_Kong',
    listing: { exchange: 'HKEX', mic: 'XHKG' },
    exchanges: { HKG: { exchange: 'HKEX', mic: 'XHKG' } },
  },
  japan: {
    label: 'Japan (Tokyo)',
    placeholder: 'Company or stock code, e.g. Toyota or 7203',
    suffix: '.T',
    // Four characters; codes issued since 2024 can end in a letter (285A).
    pattern: /^[0-9][0-9A-Z]{3}$/,
    normalize: strip('.T'),
    example: 'Enter a Tokyo stock code, such as 7203.T, 6758.T, or 285A.T.',
    tickerNoun: 'Tokyo codes',
    currencies: { JPY: 'JPY' },
    timezone: 'Asia/Tokyo',
    listing: { exchange: 'TSE', mic: 'XTKS' },
    exchanges: { JPX: { exchange: 'TSE', mic: 'XTKS' } },
  },
};
export const yahooMarketIds = Object.keys(yahooMarkets) as YahooMarket[];
export const isYahooMarket = (value: unknown): value is YahooMarket =>
  typeof value === 'string' && Object.hasOwn(yahooMarkets, value);
/** The market a Yahoo symbol belongs to, by its suffix; bare tickers are US. */
export const yahooMarketOf = (symbol: string): YahooMarket =>
  yahooMarketIds.find(
    (id) => yahooMarkets[id].suffix && symbol.endsWith(yahooMarkets[id].suffix),
  ) ?? 'us';
/**
 * The market of any listing, including an imported one: by Yahoo suffix,
 * otherwise by currency. Null when neither fits a supported market.
 */
export function marketOfListing(
  symbol: string,
  currency: string | null,
): YahooMarket | null {
  const bySuffix = yahooMarketOf(symbol);
  if (bySuffix !== 'us') return bySuffix;
  return (
    yahooMarketIds.find(
      (id) =>
        currency !== null &&
        Object.values(yahooMarkets[id].currencies).includes(currency),
    ) ?? null
  );
}

/** A listing built from a typed symbol; Yahoo confirms it when history loads. */
export function yahooListing(query: string, market: YahooMarket): Listing {
  const config = yahooMarkets[market];
  const ticker = config.normalize(query.trim().toUpperCase());
  if (!config.pattern.test(ticker))
    throw new ProviderError('unsupported-listing', config.example);
  const symbol = `${ticker}${config.suffix}`;
  return {
    id: `live:yahoo-finance:${symbol}`,
    symbol,
    name: null,
    exchange: config.listing.exchange,
    mic: config.listing.mic,
    currency: Object.values(config.currencies)[0]!,
    timezone: config.timezone,
  };
}
export const yahooNseListing = (query: string) => yahooListing(query, 'india');

/**
 * Stocks and ETFs from Yahoo's search payload on the given markets, in
 * Yahoo's order. A quote's market comes from its symbol's suffix.
 */
function searchListings(
  payload: unknown,
  markets: readonly YahooMarket[],
): Listing[] {
  const quotes = object(payload, 'Yahoo search').quotes;
  if (!Array.isArray(quotes)) throw new Error('Invalid search');
  const listings: Listing[] = [];
  for (const item of quotes) {
    if (typeof item !== 'object' || item === null) continue;
    const quote = item as Record<string, unknown>;
    if (typeof quote.symbol !== 'string') continue;
    const market = yahooMarketOf(quote.symbol);
    const config = yahooMarkets[market];
    const place =
      typeof quote.exchange === 'string' &&
      Object.hasOwn(config.exchanges, quote.exchange)
        ? config.exchanges[quote.exchange]
        : undefined;
    if (
      !place ||
      !markets.includes(market) ||
      !['EQUITY', 'ETF'].includes(String(quote.quoteType)) ||
      !config.pattern.test(
        config.suffix
          ? quote.symbol.slice(0, -config.suffix.length)
          : quote.symbol,
      )
    )
      continue;
    const name = [quote.longname, quote.shortname].find(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    try {
      const listing = {
        ...yahooListing(quote.symbol, market),
        name: name?.slice(0, 120) ?? null,
        exchange: place.exchange,
        mic: place.mic,
      };
      if (!listings.some((existing) => existing.id === listing.id))
        listings.push(listing);
    } catch {
      // Skip symbols the app cannot represent.
    }
  }
  return listings.slice(0, 10);
}

export class YahooFinanceProvider implements ConnectedProvider {
  readonly id = 'yahoo-finance';
  readonly requiresCredential = false;
  constructor(
    private readonly fetcher: typeof fetch = relayFetch,
    private readonly now = () => new Date(),
    private readonly base = import.meta.env.BASE_URL,
  ) {}
  async searchSymbol(
    query: string,
    _credential: string,
    signal: AbortSignal,
    options: SearchOptions = {},
  ): Promise<Listing[]> {
    const cancelled = () =>
      new ProviderError('cancelled', 'The request was cancelled.');
    if (signal.aborted) throw cancelled();
    // "all" searches every supported market at once, as the quick search does.
    const all = options.market === 'all';
    const market: YahooMarket = all
      ? yahooMarketOf(query.trim().toUpperCase())
      : isYahooMarket(options.market)
        ? options.market
        : 'india';
    const text = query.trim();
    let typed: Listing | null = null;
    try {
      typed = yahooListing(text, market);
    } catch {
      // Not a symbol; a name search can still match.
    }
    // A typed symbol stays usable when search is unavailable.
    const fallback = (error: ProviderError) => {
      if (typed) return [typed];
      throw error;
    };
    let response: Response;
    try {
      response = await this.fetcher(
        `${this.base}api/yahoo/search?${new URLSearchParams({ q: text })}`,
        { signal, cache: 'no-store', credentials: 'omit' },
      );
    } catch {
      if (signal.aborted) throw cancelled();
      return fallback(
        new ProviderError(
          'network-cors',
          'Could not reach the local Yahoo relay. Run npm run dev or npm run preview and check your connection.',
        ),
      );
    }
    if (signal.aborted) throw cancelled();
    let payload: unknown;
    try {
      if (!response.ok) throw new Error('Search unavailable');
      payload = await response.json();
    } catch {
      if (signal.aborted) throw cancelled();
      return fallback(
        new ProviderError(
          response.status === 429 ? 'quota-exhausted' : 'unsupported-endpoint',
          response.status === 429
            ? 'Yahoo or the local relay is limiting requests. Try again manually later.'
            : 'Yahoo search is unavailable. Enter the exact ticker, or import a CSV instead.',
        ),
      );
    }
    if (signal.aborted) throw cancelled();
    let matches: Listing[];
    try {
      matches = searchListings(payload, all ? yahooMarketIds : [market]);
    } catch {
      return fallback(
        new ProviderError(
          'malformed-response',
          'Yahoo search returned data the app could not validate.',
        ),
      );
    }
    return matches.length || !typed ? matches : [typed];
  }
  getCapabilities(): ProviderCapabilities {
    return {
      intervals: ['daily'],
      adjustmentModes: ['unknown'],
      historyLimit: { maxBars: 5000, earliestDate: null },
      access: 'unknown',
      unavailableFeatures: [
        'Daily history only; availability is verified when you load.',
        'Yahoo OHLC is used as supplied. Corporate-action adjustment is unverified; adjusted close is not mixed with OHLC.',
        'Unofficial personal-use connection; access and accuracy are not guaranteed.',
        'Provider data is session-only. A reload asks again for the stock in the address. The home page gets prices for the stocks you saved, and you can turn that off there.',
      ],
    };
  }
  async testConnection(): Promise<ConnectionReport> {
    return {
      checkedAt: this.now().toISOString(),
      usage: null,
      limit: null,
      plan: null,
    };
  }
  async getOHLCV(
    request: HistoryRequest,
    _credential: string,
    signal: AbortSignal,
  ): Promise<Dataset> {
    if (signal.aborted)
      throw new ProviderError('cancelled', 'The request was cancelled.');
    if (request.interval !== 'daily')
      throw new ProviderError(
        'unsupported-interval',
        'Load daily Yahoo history; weekly and monthly views are aggregated locally.',
      );
    if (request.adjustment !== 'unknown')
      throw new ProviderError(
        'unsupported-endpoint',
        'Yahoo corporate-action adjustment is unverified.',
      );
    const market = yahooMarketOf(request.listing.symbol);
    const config = yahooMarkets[market];
    const expected = yahooListing(request.listing.symbol, market);
    const listing = request.listing;
    if (
      expected.id !== listing.id ||
      !Object.values(config.currencies).includes(listing.currency ?? '') ||
      expected.timezone !== listing.timezone ||
      !isTradingDate(request.from) ||
      !isTradingDate(request.to) ||
      request.from > request.to
    )
      throw new ProviderError(
        'unsupported-listing',
        'Choose a valid Yahoo listing and history window.',
      );
    const query = new URLSearchParams({
      symbol: listing.symbol,
      from: request.from,
      to: request.to,
    });
    let response: Response;
    try {
      response = await this.fetcher(`${this.base}api/yahoo/history?${query}`, {
        signal,
        cache: 'no-store',
        credentials: 'omit',
      });
    } catch {
      throw new ProviderError(
        signal.aborted ? 'cancelled' : 'network-cors',
        signal.aborted
          ? 'The request was cancelled.'
          : 'Could not reach the local Yahoo relay. Run npm run dev or npm run preview and check your connection.',
      );
    }
    if (signal.aborted)
      throw new ProviderError('cancelled', 'The request was cancelled.');
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (signal.aborted)
        throw new ProviderError('cancelled', 'The request was cancelled.');
      throw new ProviderError(
        'unsupported-endpoint',
        'Yahoo needs the local relay provided by npm run dev or npm run preview. Static hosting alone does not include it; you can import a CSV instead.',
      );
    }
    if (signal.aborted)
      throw new ProviderError('cancelled', 'The request was cancelled.');
    if (!response.ok) {
      const categories = {
        400: 'unsupported-listing',
        403: 'unsupported-endpoint',
        404: 'unsupported-listing',
        429: 'quota-exhausted',
      } as const;
      const category =
        categories[response.status as keyof typeof categories] ??
        'provider-outage';
      const messages = {
        'unsupported-listing':
          'Yahoo did not return history for this symbol. Check the ticker or use a CSV import.',
        'unsupported-endpoint':
          'Yahoo rejected this request or the local relay is unavailable. Try a CSV import.',
        'quota-exhausted':
          'Yahoo or the local relay is limiting requests. Try again manually later.',
        'provider-outage':
          'Yahoo history is temporarily unavailable. Your existing chart is retained.',
      };
      throw new ProviderError(category, messages[category]);
    }
    try {
      const chart = object(
        object(payload, 'Yahoo response').chart,
        'Yahoo chart',
      );
      if (chart.error !== null)
        throw new ProviderError(
          'unsupported-listing',
          'Yahoo did not find history for this symbol.',
        );
      if (!Array.isArray(chart.result) || chart.result.length !== 1)
        throw new Error('Invalid result');
      const result = object(chart.result[0], 'Yahoo history');
      const meta = object(result.meta, 'Yahoo metadata');
      if (
        meta.symbol === listing.symbol &&
        typeof meta.currency === 'string' &&
        !Object.hasOwn(config.currencies, meta.currency)
      )
        throw new ProviderError(
          'unsupported-listing',
          `Yahoo quotes ${listing.symbol} in ${meta.currency.slice(0, 8)}, which FlipChart does not load for this market (${listOr(Object.keys(config.currencies))} only).`,
        );
      if (
        meta.symbol !== listing.symbol ||
        !Object.hasOwn(config.currencies, String(meta.currency)) ||
        !Object.hasOwn(config.exchanges, String(meta.exchangeName)) ||
        meta.exchangeTimezoneName !== config.timezone ||
        !['EQUITY', 'ETF'].includes(String(meta.instrumentType)) ||
        meta.dataGranularity !== '1d'
      )
        throw new Error('Listing mismatch');
      if (
        !Array.isArray(result.timestamp) ||
        !result.timestamp.length ||
        result.timestamp.length > 5000
      )
        throw new Error('Invalid timestamps');
      const indicators = object(result.indicators, 'Yahoo indicators');
      if (!Array.isArray(indicators.quote) || indicators.quote.length !== 1)
        throw new Error('Invalid quote');
      const quote = object(indicators.quote[0], 'Yahoo quotes');
      for (const field of ['open', 'high', 'low', 'close'])
        if (
          !Array.isArray(quote[field]) ||
          quote[field].length !== result.timestamp.length
        )
          throw new Error('Unaligned quotes');
      if (
        quote.volume !== undefined &&
        quote.volume !== null &&
        (!Array.isArray(quote.volume) ||
          quote.volume.length !== result.timestamp.length)
      )
        throw new Error('Unaligned volume');
      const now = this.now();
      const today = exchangeDate(listing.timezone, now);
      let skipped = 0;
      let inconsistent = 0;
      const candles = normalizeCandles(
        result.timestamp.flatMap((stamp, index): Candle[] => {
          if (typeof stamp !== 'number' || !Number.isInteger(stamp))
            throw new Error('Invalid timestamp');
          const time = exchangeDate(listing.timezone, new Date(stamp * 1000));
          if (time < request.from || time > request.to)
            throw new Error('Out-of-range candle');
          const fields = ['open', 'high', 'low', 'close'].map(
            (field) => (quote[field] as unknown[])[index],
          );
          // Yahoo can return empty or partial slots for sessions with no quote.
          // Skip those sessions rather than rejecting otherwise usable history;
          // never fill in missing prices.
          if (fields.some((value) => value === null)) {
            skipped++;
            return [];
          }
          if (
            fields.some(
              (value) => typeof value !== 'number' || !Number.isFinite(value),
            )
          )
            throw new Error('Invalid OHLC');
          const volume = Array.isArray(quote.volume)
            ? quote.volume[index]
            : null;
          if (
            volume !== null &&
            (typeof volume !== 'number' ||
              !Number.isFinite(volume) ||
              volume < 0)
          )
            throw new Error('Invalid volume');
          const [open, high, low, close] = fields as number[];
          // Yahoo also has sessions whose open or close lies outside the day's
          // own range: every London line on 1 May 2024, for one. Skip those
          // too, never adjust them; a history full of them is still refused.
          if (
            low! > Math.min(open!, close!) ||
            high! < Math.max(open!, close!)
          ) {
            skipped++;
            inconsistent++;
            return [];
          }
          return [
            {
              time,
              open: open!,
              high: high!,
              low: low!,
              close: close!,
              volume: volume as number | null,
              ...(time >= today ? { incomplete: true } : {}),
            },
          ];
        }),
      );
      if (inconsistent > Math.max(1, Math.floor(result.timestamp.length / 100)))
        throw new Error(
          `${inconsistent} sessions have an open or close outside their high–low range`,
        );
      if (!candles.length)
        throw new ProviderError(
          'empty-response',
          'Yahoo returned no usable OHLCV bars in this window.',
        );
      const place = config.exchanges[String(meta.exchangeName)]!;
      const actualListing = validateListing({
        ...listing,
        // A symbol typed or taken from an address names only its market.
        exchange: place.exchange,
        mic: place.mic,
        currency: config.currencies[String(meta.currency)],
        name:
          typeof meta.longName === 'string'
            ? meta.longName
            : typeof meta.shortName === 'string'
              ? meta.shortName
              : null,
      });
      return validateDataset({
        candles,
        metadata: {
          id: `live:yahoo-finance:${encodeURIComponent(JSON.stringify([listing.id, request.from, request.to]))}`,
          revision: crypto.randomUUID(),
          mode: 'live',
          source: hostedPreview
            ? 'Generated sample prices from the FlipChart preview, not real market data'
            : 'Data provided by Yahoo Finance (unofficial connection)',
          provider: this.id,
          listing: actualListing,
          interval: 'daily',
          adjustment: 'unknown',
          requestedRange: { from: request.from, to: request.to },
          coverage: { from: candles[0]!.time, to: candles.at(-1)!.time },
          retrievedAt: now.toISOString(),
          latestCandleTime: candles.at(-1)!.time,
          freshness: 'unknown',
          delay: 'unknown',
          aggregation: null,
          ...(skipped ? { skippedSessions: skipped } : {}),
        },
      });
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError(
        'malformed-response',
        `Yahoo returned history the app could not validate (${error instanceof Error ? error.message : 'invalid response'}). It was not loaded.`,
      );
    }
  }
}
