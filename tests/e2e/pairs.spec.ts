import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { trackViolations } from '../fixtures/csp';
test.use({ serviceWorkers: 'block' });

/** Currency, zone and a session hour (UTC) Yahoo reports, by symbol suffix. */
const places = [
  ['.NS', 'INR', 'Asia/Kolkata', 4, 'NSI'],
  ['.L', 'GBp', 'Europe/London', 10, 'LSE'],
  ['.HK', 'HKD', 'Asia/Hong_Kong', 3, 'HKG'],
  ['.T', 'JPY', 'Asia/Tokyo', 2, 'JPX'],
] as const;

/** A uniform number in (0, 1) for a seed and a counter. */
function uniform(seed: number, counter: number) {
  let x = (seed ^ Math.imul(counter + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x ^= x >>> 16;
  return ((x >>> 0) + 0.5) / 4_294_967_296;
}
const normal = (seed: number, counter: number) =>
  Math.sqrt(-2 * Math.log(uniform(seed, 2 * counter))) *
  Math.cos(2 * Math.PI * uniform(seed, 2 * counter + 1));
const seedOf = (text: string) =>
  [...text].reduce(
    (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619),
    2166136261,
  ) >>> 0;

/** Weekday sessions from 2020, so every request sees the same prices. */
const sessions: string[] = [];
for (
  const day = new Date(Date.UTC(2020, 0, 1));
  sessions.length < 3000;
  day.setUTCDate(day.getUTCDate() + 1)
)
  if (day.getUTCDay() % 6) sessions.push(day.toISOString().slice(0, 10));

/** A random walk in log price, one step per session. */
function walk(seed: number, start: number, step: number) {
  const logs = [start];
  for (let t = 1; t < sessions.length; t++)
    logs.push(logs[t - 1]! + step * normal(seed, t));
  return logs;
}
const base = walk(seedOf('KO'), Math.log(50), 0.012);
/** PEP follows KO: 1.2 × ln KO plus a gap pulled back each day. */
const tied = (() => {
  let gap = 0;
  return base.map((value, t) => {
    gap = 0.8 * gap + 0.006 * normal(seedOf('gap'), t);
    return 0.3 + 1.2 * value + gap;
  });
})();
function logPrices(symbol: string) {
  if (symbol === 'KO') return base;
  if (symbol === 'PEP') return tied;
  return walk(seedOf(symbol), Math.log(40 + (seedOf(symbol) % 60)), 0.014);
}

function history(symbol: string, from: string, to: string) {
  const [, currency, zone, hour, exchange] = places.find(([suffix]) =>
    symbol.endsWith(suffix),
  ) ?? ['', 'USD', 'America/New_York', 15, 'NMS'];
  const logs = logPrices(symbol);
  const timestamp: number[] = [];
  const close: number[] = [];
  sessions.forEach((date, t) => {
    if (date < from || date > to) return;
    timestamp.push(
      Date.parse(`${date}T${String(hour).padStart(2, '0')}:30:00Z`) / 1000,
    );
    close.push(Number(Math.exp(logs[t]!).toFixed(4)));
  });
  return {
    chart: {
      error: null,
      result: [
        {
          meta: {
            symbol,
            currency,
            exchangeName: exchange,
            exchangeTimezoneName: zone,
            instrumentType: 'EQUITY',
            dataGranularity: '1d',
            longName: `${symbol} Company`,
          },
          timestamp,
          indicators: {
            quote: [
              {
                open: close,
                high: close,
                low: close,
                close,
                volume: close.map(() => 1000),
              },
            ],
          },
        },
      ],
    },
  };
}

async function mockRelay(page: Page, failing: string[] = []) {
  const requested: string[] = [];
  await page.route('**/api/yahoo/history?*', async (route) => {
    const url = new URL(route.request().url());
    const symbol = url.searchParams.get('symbol')!;
    requested.push(symbol);
    await route.fulfill(
      failing.includes(symbol)
        ? { status: 404, json: { error: { category: 'unsupported-listing' } } }
        : {
            json: history(
              symbol,
              url.searchParams.get('from')!,
              url.searchParams.get('to')!,
            ),
          },
    );
  });
  return requested;
}
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const verdict = (page: Page) => page.getByTestId('pair-verdict');

async function openPairs(page: Page) {
  await page
    .getByRole('navigation', { name: 'Pages' })
    .getByRole('link', { name: 'Correlation', exact: true })
    .click();
  await page
    .getByRole('navigation', { name: 'Correlation pages' })
    .getByRole('link', { name: 'Pair check' })
    .click();
  await expect(page).toHaveURL(/#pairs$/);
  await expect(page.getByRole('heading', { name: 'Pair check' })).toBeVisible();
  // The Correlation tab stays current; the heatmap is one click back.
  await expect(
    page
      .getByRole('navigation', { name: 'Pages' })
      .getByRole('link', { name: 'Correlation', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
}
async function choose(
  page: Page,
  country: string,
  first: string,
  second: string,
) {
  await page.getByLabel('Country').selectOption(country);
  await page.getByLabel('First stock').fill(first);
  await page.getByLabel('Second stock').fill(second);
  await page.getByRole('button', { name: 'Check the pair' }).click();
}

for (const width of [375, 1440])
  test(`finds a tied pair and explains it at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const violations = await trackViolations(page);
    const requested = await mockRelay(page);
    await page.goto('/');
    await openPairs(page);
    // Nothing is fetched until the pair is checked.
    expect(requested).toEqual([]);
    await expect(page.getByLabel('First stock')).toHaveValue('HDFCBANK');
    await expect(page.getByLabel('Second stock')).toHaveValue('ICICIBANK');

    await choose(page, 'us', 'ko', 'PEP');
    await expect(verdict(page)).toContainText('Tied together');
    await expect(verdict(page)).toContainText(
      'KO and PEP moved as a pair over the last 2 years',
    );
    await expect(verdict(page)).toContainText('closing halfway in about');
    expect(requested.sort()).toEqual(['KO', 'PEP']);
    const tie = page.getByTestId('quant-pair-tie');
    await expect(tie).toContainText('passes at the 1% level');
    await expect(page.getByTestId('quant-pair-halves')).toContainText(
      /First half.*Tied together.*Second half.*Tied together/s,
    );
    // KO is the first stock: the fit is ln KO on ln PEP, so β is near 1/1.2.
    await expect(page.getByTestId('quant-pair-ratio')).toContainText(
      /β = 0\.8\d/,
    );
    await expect(
      page.getByTestId('quant-pair-gap').locator('svg[role="img"]'),
    ).toHaveAttribute('aria-label', /crossed its average \d+ times/);
    await expect(
      page.getByTestId('quant-pair-ratio').locator('svg[role="img"]'),
    ).toBeVisible();
    expect(await noOverflow(page)).toBe(true);

    // Hovering the gap chart reads out that session.
    const chart = page.getByTestId('quant-pair-gap').locator('svg[role="img"]');
    const box = (await chart.boundingBox())!;
    await chart.hover({ position: { x: box.width / 3, y: box.height / 2 } });
    await expect(
      page.getByTestId('quant-pair-gap').locator('.quant-readout'),
    ).not.toContainText('Latest');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download pair CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(
      /^flipchart-pair-KO-PEP-\d{4}-\d{2}-\d{2}\.csv$/,
    );
    const csv = readFileSync((await download.path())!, 'utf8').split('\r\n');
    expect(csv[0]).toBe(
      'Date,KO close,PEP close,Gap (log),Gap (σ),Hedge ratio (Kalman)',
    );
    expect(csv.length).toBeGreaterThan(480);
    expect(await violations()).toEqual([]);
  });

test('reports an untied pair, bad input and a failed stock', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mockRelay(page, ['NOPE']);
  await page.goto('/#pairs');
  await choose(page, 'us', 'KO', 'XYZ');
  await expect(verdict(page)).toContainText('Not tied');
  await expect(verdict(page)).toContainText(
    'No evidence that the gap between KO and XYZ comes back',
  );
  await expect(page.getByTestId('quant-pair-gap')).toContainText(
    'says nothing about what comes next',
  );

  // The swap button exchanges the two stocks without loading.
  await page.getByRole('button', { name: 'Swap the two stocks' }).click();
  await expect(page.getByLabel('First stock')).toHaveValue('XYZ');
  await expect(page.getByLabel('Second stock')).toHaveValue('KO');

  await choose(page, 'us', 'KO', 'KO');
  await expect(page.getByRole('alert')).toHaveText(
    'Choose two different stocks.',
  );
  await choose(page, 'us', 'KO', 'not a ticker!');
  await expect(page.getByRole('alert')).toContainText('Not a valid US ticker');
  await choose(page, 'us', 'KO', 'NOPE');
  await expect(page.getByRole('alert')).toContainText('Not loaded: NOPE');
  await expect(page.getByRole('alert')).toContainText(
    'The previous check is still shown.',
  );
  // The untied result stays on screen.
  await expect(verdict(page)).toContainText('KO and XYZ');

  // A pair idea fills both boxes and checks at once.
  await page
    .getByRole('group', { name: 'Pair ideas' })
    .getByRole('button', { name: 'KO · PEP' })
    .click();
  await expect(page.getByLabel('First stock')).toHaveValue('KO');
  await expect(verdict(page)).toContainText('Tied together');
});

test('saved stocks from one market are offered as pairs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mockRelay(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Start with four examples/ }).click();
  const board = page.getByRole('region', { name: 'Your stocks' });
  await expect(board.locator('.stock-price')).toHaveCount(4);
  // Add a second US stock by copying the saved AAPL entry.
  await page.evaluate(() => {
    const key = 'flipchart:watchlist';
    const saved = JSON.parse(localStorage.getItem(key)!);
    const apple = saved.entries.find(
      (entry: { listing: { symbol: string } }) =>
        entry.listing.symbol === 'AAPL',
    );
    saved.entries.push(
      JSON.parse(JSON.stringify(apple).replaceAll('AAPL', 'PEP')),
    );
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  await openPairs(page);
  const yours = page.getByRole('group', { name: 'Your stocks' });
  await expect(yours.getByRole('button')).toHaveText(['AAPL · PEP']);
  await expect(page.getByLabel('Country')).toHaveValue('us');
  await expect(page.getByLabel('First stock')).toHaveValue('AAPL');
  await expect(page.getByLabel('Second stock')).toHaveValue('PEP');
  await yours.getByRole('button', { name: 'AAPL · PEP' }).click();
  await expect(verdict(page)).toContainText('AAPL against PEP');
});

test('the home page gallery opens the pair check', async ({ page }) => {
  await mockRelay(page);
  await page.goto('/');
  await page
    .getByRole('link', { name: 'Do these two move as a pair?' })
    .click();
  await expect(page).toHaveURL(/#pairs$/);
  await expect(page.getByRole('heading', { name: 'Pair check' })).toBeVisible();
});
