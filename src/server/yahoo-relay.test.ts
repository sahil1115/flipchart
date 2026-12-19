import { createServer } from 'node:http';
import { connect } from 'node:net';
import { once } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { createYahooRelay } from './yahoo-relay';

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
async function relay(fetcher: typeof fetch, base = '/') {
  const handler = createYahooRelay(base, fetcher);
  const server = createServer((req, res) =>
    handler(req, res, () => {
      res.writeHead(404);
      res.end();
    }),
  );
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No server address');
  return `http://127.0.0.1:${address.port}`;
}
const query = 'symbol=M%26M.NS&from=2025-01-01&to=2025-02-01';

it('relays only the fixed Yahoo chart endpoint, respects base paths, and never caches', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ chart: { result: [], error: null } }),
  );
  const origin = await relay(fetcher, '/flipchart/');
  const result = await fetch(`${origin}/flipchart/api/yahoo/history?${query}`, {
    headers: { Origin: origin },
  });
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.origin).toBe('https://query1.finance.yahoo.com');
  expect(url.pathname).toBe('/v8/finance/chart/M%26M.NS');
  expect(url.searchParams.get('interval')).toBe('1d');
  expect(Number(url.searchParams.get('period1'))).toBe(
    Date.parse('2025-01-01T00:00:00+05:30') / 1000,
  );
  expect(Number(url.searchParams.get('period2'))).toBe(
    Date.parse('2025-02-02T00:00:00+05:30') / 1000,
  );
  expect((await fetch(`${origin}/api/yahoo/history?${query}`)).status).toBe(
    404,
  );
});

it('accepts US tickers and requests their exchange-local day window', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ chart: { result: [], error: null } }),
  );
  const origin = await relay(fetcher);
  for (const symbol of ['AAPL', 'BRK-B'])
    expect(
      (
        await fetch(
          `${origin}/api/yahoo/history?symbol=${symbol}&from=2025-01-01&to=2025-02-01`,
        )
      ).status,
    ).toBe(200);
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.pathname).toBe('/v8/finance/chart/AAPL');
  expect(Number(url.searchParams.get('period1'))).toBe(
    Date.parse('2025-01-01T00:00:00-05:00') / 1000,
  );
  for (const symbol of ['aapl', 'BRK.B', 'TOOLONGTICKER', '-ABC'])
    expect(
      (
        await fetch(
          `${origin}/api/yahoo/history?symbol=${symbol}&from=2025-01-01&to=2025-02-01`,
        )
      ).status,
    ).toBe(400);
});

it('accepts London, Hong Kong and Tokyo symbols and requests each exchange-local day', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ chart: { result: [], error: null } }),
  );
  const origin = await relay(fetcher);
  const offsets = {
    'HSBA.L': '+00:00',
    'BT-A.L': '+00:00',
    '0700.HK': '+08:00',
    '7203.T': '+09:00',
    '285A.T': '+09:00',
  };
  for (const [symbol, offset] of Object.entries(offsets)) {
    expect(
      (
        await fetch(
          `${origin}/api/yahoo/history?symbol=${symbol}&from=2025-07-01&to=2025-07-31`,
        )
      ).status,
    ).toBe(200);
    const url = new URL(String(fetcher.mock.calls.at(-1)![0]));
    expect(url.pathname).toBe(`/v8/finance/chart/${symbol}`);
    expect(Number(url.searchParams.get('period1'))).toBe(
      Date.parse(`2025-07-01T00:00:00${offset}`) / 1000,
    );
    expect(Number(url.searchParams.get('period2'))).toBe(
      Date.parse(`2025-07-31T00:00:00${offset}`) / 1000 + 86400,
    );
  }
  for (const symbol of [
    '700.HK',
    '80700.HK',
    'HSBA.HK',
    'hsba.l',
    '72030.T',
    'A203.T',
    'TOM.F',
  ])
    expect(
      (
        await fetch(
          `${origin}/api/yahoo/history?symbol=${symbol}&from=2025-01-01&to=2025-02-01`,
        )
      ).status,
    ).toBe(400);
});

it('blocks foreign origins, non-GET methods, invalid symbols, excessive ranges, and arbitrary destinations before contacting Yahoo', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const origin = await relay(fetcher);
  expect(
    (
      await fetch(`${origin}/api/yahoo/history?${query}`, {
        headers: { Origin: 'https://foreign.example' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(`${origin}/api/yahoo/history?${query}`, {
        headers: { Host: 'foreign.example', Origin: 'http://foreign.example' },
      })
    ).status,
  ).toBe(403);
  expect(
    (await fetch(`${origin}/api/yahoo/history?${query}`, { method: 'POST' }))
      .status,
  ).toBe(405);
  for (const params of [
    'symbol=https://localhost&from=2025-01-01&to=2025-02-01',
    'symbol=TCS.BO&from=2025-01-01&to=2025-02-01',
    'symbol=TCS.NS&from=1900-01-01&to=2026-01-01',
    `${query}&url=https://other.example/`,
    `${query.replace('2025-01-01', '2025-02-30')}`,
  ])
    expect((await fetch(`${origin}/api/yahoo/history?${params}`)).status).toBe(
      400,
    );
  expect(fetcher).not.toHaveBeenCalled();
});

it('refuses requests another site makes, even without an Origin header', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ chart: { result: [], error: null } }),
  );
  const origin = await relay(fetcher);
  // An <img> or no-cors fetch from another page sends no Origin.
  for (const site of ['cross-site', 'same-site'])
    expect(
      (
        await fetch(`${origin}/api/yahoo/history?${query}`, {
          headers: { 'Sec-Fetch-Site': site },
        })
      ).status,
    ).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  // The app's own requests, and one typed into the address bar, still work.
  for (const site of ['same-origin', 'none'])
    expect(
      (
        await fetch(`${origin}/api/yahoo/history?${query}`, {
          headers: { 'Sec-Fetch-Site': site },
        })
      ).status,
    ).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('passes a request path it cannot parse to the next handler', async () => {
  const origin = new URL(await relay(vi.fn<typeof fetch>()));
  const socket = connect(Number(origin.port), origin.hostname);
  await once(socket, 'connect');
  socket.write(
    'GET //[bad HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n',
  );
  let response = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => (response += chunk));
  await once(socket, 'end');
  expect(response).toMatch(/^HTTP\/1\.1 404/);
});

it('releases an upstream error body it does not read', async () => {
  let cancelled = false;
  const origin = await relay(
    vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled = true;
            },
          }),
          { status: 404 },
        ),
    ) as typeof fetch,
  );
  expect((await fetch(`${origin}/api/yahoo/history?${query}`)).status).toBe(
    404,
  );
  expect(cancelled).toBe(true);
});

it('passes quota/access failures honestly and limits repeated local requests', async () => {
  const fetcher = vi.fn<typeof fetch>(
    async () => new Response('', { status: 429 }),
  );
  const origin = await relay(fetcher);
  for (let i = 0; i < 61; i++)
    expect((await fetch(`${origin}/api/yahoo/history?${query}`)).status).toBe(
      429,
    );
  expect(fetcher).toHaveBeenCalledTimes(60);
  const rejected = await relay(
    vi.fn(async () => new Response('', { status: 403 })) as typeof fetch,
  );
  expect((await fetch(`${rejected}/api/yahoo/history?${query}`)).status).toBe(
    403,
  );
});

it('rejects oversized or invalid upstream JSON', async () => {
  for (const body of ['bad json', ' '.repeat(3 * 1024 * 1024 + 1)]) {
    const origin = await relay(
      vi.fn(async () => new Response(body)) as typeof fetch,
    );
    expect((await fetch(`${origin}/api/yahoo/history?${query}`)).status).toBe(
      502,
    );
  }
});

it('aborts the upstream request when the browser cancels', async () => {
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  let aborted = false;
  const fetcher = vi.fn<typeof fetch>(async (_input, options) => {
    started();
    return new Promise<Response>((_resolve, reject) => {
      options!.signal!.addEventListener(
        'abort',
        () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true },
      );
    });
  });
  const origin = await relay(fetcher);
  const controller = new AbortController();
  const pending = fetch(`${origin}/api/yahoo/history?${query}`, {
    signal: controller.signal,
  });
  await ready;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await expect.poll(() => aborted).toBe(true);
});

it('relays name search to the fixed Yahoo search endpoint and rejects unsafe queries', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ quotes: [] }),
  );
  const origin = await relay(fetcher, '/flipchart/');
  const result = await fetch(
    `${origin}/flipchart/api/yahoo/search?q=${encodeURIComponent("Levi's & Co")}`,
    { headers: { Origin: origin } },
  );
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.origin + url.pathname).toBe(
    'https://query1.finance.yahoo.com/v1/finance/search',
  );
  expect(url.searchParams.get('q')).toBe("Levi's & Co");
  expect(url.searchParams.get('newsCount')).toBe('0');
  expect(url.searchParams.get('quotesCount')).toBe('20');
  for (const params of [
    'q=',
    'q=%20',
    `q=${'a'.repeat(41)}`,
    'q=a%2Fb',
    'q=a%0Ab',
    'q=apple&url=https://other.example/',
    'symbol=AAPL',
  ])
    expect(
      (await fetch(`${origin}/flipchart/api/yahoo/search?${params}`)).status,
    ).toBe(400);
  expect(
    (
      await fetch(`${origin}/flipchart/api/yahoo/search?q=apple`, {
        headers: { Origin: 'https://evil.example' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await fetch(`${origin}/flipchart/api/yahoo/search?q=apple`, {
        method: 'POST',
      })
    ).status,
  ).toBe(405);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('tells the browser how long to wait when the local limit is reached', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json({ chart: { result: [], error: null } }),
  );
  const origin = await relay(fetcher);
  for (let i = 0; i < 60; i++)
    expect((await fetch(`${origin}/api/yahoo/history?${query}`)).status).toBe(
      200,
    );
  const limited = await fetch(`${origin}/api/yahoo/history?${query}`);
  expect(limited.status).toBe(429);
  const wait = Number(limited.headers.get('retry-after'));
  expect(wait).toBeGreaterThanOrEqual(1);
  expect(wait).toBeLessThanOrEqual(60);
  const body = (await limited.json()) as {
    error: { category: string; message: string };
  };
  expect(body.error.category).toBe('quota-exhausted');
  expect(body.error.message).toContain('60 Yahoo requests a minute');
  expect(body.error.message).toContain(`about ${wait} seconds`);
  expect(fetcher).toHaveBeenCalledTimes(60);
});

it('answers a search while two histories load, and refuses a fourth request', async () => {
  const waiting: (() => void)[] = [];
  const fetcher = vi.fn<typeof fetch>(
    () =>
      new Promise((resolve) =>
        waiting.push(() => resolve(Response.json({ quotes: [] }))),
      ),
  );
  const origin = await relay(fetcher);
  const open = [
    fetch(`${origin}/api/yahoo/history?${query}`),
    fetch(`${origin}/api/yahoo/history?${query}`),
    fetch(`${origin}/api/yahoo/search?q=apple`),
  ];
  await vi.waitFor(() => expect(waiting).toHaveLength(3));
  expect((await fetch(`${origin}/api/yahoo/search?q=more`)).status).toBe(429);
  waiting.forEach((answer) => answer());
  expect((await Promise.all(open)).map(({ status }) => status)).toEqual([
    200, 200, 200,
  ]);
});
