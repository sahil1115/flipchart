import type { Connect, Plugin } from 'vite';
import { isTradingDate } from '../data/normalize';

const maxBytes = 3 * 1024 * 1024;
/**
 * NSE symbols end in .NS, London tickers in .L, Hong Kong codes in .HK and
 * Tokyo codes in .T; US tickers are bare (Yahoo uses '-' for class shares,
 * e.g. BRK-B).
 */
export const relaySymbolPattern =
  /^(?:[A-Z0-9][A-Z0-9&_-]{0,39}\.NS|[A-Z0-9][A-Z0-9-]{0,9}\.L|\d{4}\.HK|[0-9][0-9A-Z]{3}\.T|[A-Z][A-Z0-9-]{0,9})$/;
/**
 * Exchange-local midnight as a UTC offset. Standard time is used all year:
 * every session opens hours after midnight (London 08:00, New York 09:30),
 * so the daylight-saving hour never moves a bar across a date.
 */
const midnightOffsets: [suffix: string, offset: string][] = [
  ['.NS', '+05:30'],
  ['.L', '+00:00'],
  ['.HK', '+08:00'],
  ['.T', '+09:00'],
];
/** Company names or tickers: letters, digits, spaces and a few name punctuation marks. */
export const relayQueryPattern = /^[\p{L}\p{N}][\p{L}\p{N} .&'-]{0,39}$/u;
const requestsPerMinute = 60;
/** Pages load two histories at a time; the third slot answers a search. */
const requestsAtOnce = 3;

/** A loopback-only, same-origin route to one fixed public data endpoint. */
export function createYahooRelay(
  base = '/',
  fetcher: typeof fetch = fetch,
): Connect.NextHandleFunction {
  const prefix = `${base.replace(/\/$/, '')}/api/yahoo`;
  let active = 0;
  let recent: number[] = [];
  return (req, res, next) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      // Not a path this relay answers; let the server reply as it would.
      return next();
    }
    const route =
      url.pathname === `${prefix}/history`
        ? 'history'
        : url.pathname === `${prefix}/search`
          ? 'search'
          : null;
    if (!route) return next();
    const reply = (
      status: number,
      category: string,
      message: string,
      headers: Record<string, string> = {},
    ) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      });
      res.end(JSON.stringify({ error: { category, message } }));
    };
    const peer = req.socket.remoteAddress;
    let hostname = '';
    try {
      hostname = new URL(`http://${req.headers.host ?? 'invalid'}`).hostname;
    } catch {
      // Invalid Host headers are rejected by the loopback hostname check below.
    }
    // Browsers say where a request came from. A page on another site can
    // still point an <img> here without an Origin header, which would spend
    // this relay's request limit and the Yahoo quota behind it.
    const site = req.headers['sec-fetch-site'];
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer ?? '') ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(hostname) ||
      (req.headers.origin &&
        req.headers.origin !== `http://${req.headers.host}`) ||
      (site !== undefined && site !== 'same-origin' && site !== 'none')
    )
      return reply(
        403,
        'unsupported-endpoint',
        'Yahoo relay is local and same-origin only.',
      );
    if (req.method !== 'GET')
      return reply(
        405,
        'unsupported-endpoint',
        'Only GET requests are supported.',
      );
    let upstream: URL;
    let notFound: string;
    if (route === 'search') {
      const text = (url.searchParams.get('q') ?? '').trim();
      if (
        !relayQueryPattern.test(text) ||
        [...url.searchParams.keys()].some((key) => key !== 'q')
      )
        return reply(
          400,
          'unsupported-listing',
          'Search with a company name or ticker of at most 40 letters, digits and spaces.',
        );
      upstream = new URL('https://query1.finance.yahoo.com/v1/finance/search');
      upstream.searchParams.set('q', text);
      upstream.searchParams.set('quotesCount', '20');
      upstream.searchParams.set('newsCount', '0');
      upstream.searchParams.set('listsCount', '0');
      notFound = 'Yahoo did not find matching stocks.';
    } else {
      const symbol = url.searchParams.get('symbol') ?? '';
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if (
        !relaySymbolPattern.test(symbol) ||
        !isTradingDate(from) ||
        !isTradingDate(to) ||
        from > to ||
        Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) >
          30 * 366 * 86400_000 ||
        [...url.searchParams.keys()].some(
          (key) => !['symbol', 'from', 'to'].includes(key),
        )
      )
        return reply(
          400,
          'unsupported-listing',
          'Use a US ticker or a symbol ending in .NS (NSE), .L (London), .HK (Hong Kong) or .T (Tokyo), and an ordered date range of at most 30 years.',
        );
      upstream = new URL(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`,
      );
      upstream.searchParams.set('interval', '1d');
      const offset =
        midnightOffsets.find(([suffix]) => symbol.endsWith(suffix))?.[1] ??
        '-05:00';
      upstream.searchParams.set(
        'period1',
        String(Date.parse(`${from}T00:00:00${offset}`) / 1000),
      );
      upstream.searchParams.set(
        'period2',
        String(Date.parse(`${to}T00:00:00${offset}`) / 1000 + 86400),
      );
      notFound = 'Yahoo did not find history for this symbol.';
    }
    recent = recent.filter((time) => Date.now() - time < 60_000);
    if (active >= requestsAtOnce)
      return reply(
        429,
        'quota-exhausted',
        'Three Yahoo requests are already running. Try again in a moment.',
        { 'Retry-After': '2' },
      );
    if (recent.length >= requestsPerMinute) {
      // The oldest request leaves the one-minute window first.
      const wait = Math.max(
        1,
        Math.ceil((recent[0]! + 60_000 - Date.now()) / 1000),
      );
      return reply(
        429,
        'quota-exhausted',
        `The local relay allows ${requestsPerMinute} Yahoo requests a minute and they are used up. Try again in about ${wait} seconds.`,
        { 'Retry-After': String(wait) },
      );
    }
    active++;
    recent.push(Date.now());
    const controller = new AbortController();
    const cancel = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', cancel);
    void (async () => {
      try {
        const response = await fetcher(upstream, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(20_000),
          ]),
          redirect: 'error',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          // The error body is not needed; release the connection now.
          void response.body?.cancel().catch(() => {});
          if (response.status === 429)
            return reply(
              429,
              'quota-exhausted',
              'Yahoo is limiting requests. Try again manually later.',
            );
          if (response.status === 401 || response.status === 403)
            return reply(
              403,
              'unsupported-endpoint',
              'Yahoo rejected this request. Its unofficial endpoint may be unavailable; try a CSV import.',
            );
          if (response.status === 404)
            return reply(404, 'unsupported-listing', notFound);
          return reply(
            502,
            'provider-outage',
            'Yahoo is temporarily unavailable.',
          );
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error('Missing response');
        let bytes = 0;
        const parts: Uint8Array[] = [];
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > maxBytes) {
            await reader.cancel();
            throw new Error('Oversized response');
          }
          parts.push(chunk.value);
        }
        const data: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (res.destroyed) return;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify(data));
      } catch {
        if (!res.destroyed)
          reply(
            502,
            'provider-outage',
            'Could not retrieve Yahoo data. Check your internet connection and try again manually.',
          );
      } finally {
        active--;
        res.off('close', cancel);
      }
    })();
  };
}

export function yahooRelayPlugin(): Plugin {
  return {
    name: 'yahoo-local-relay',
    configureServer(server) {
      server.middlewares.use(createYahooRelay(server.config.base));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createYahooRelay(server.config.base));
    },
  };
}
