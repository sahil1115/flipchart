import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { yahooSearch } from '../fixtures/yahoo-finance';
test.use({ serviceWorkers: 'block' });

/** The app's "today" in these tests: a Wednesday in the middle of January. */
const today = new Date('2025-01-15T12:00:00Z');
/** Index returns repeat this pattern; every stock moves exactly twice as much. */
const pattern = [1, -0.5, 0.3, -0.8, 0.6];
/** One bad index close, at a tenth of the real price, as Yahoo sometimes has. */
const glitch = '2024-06-12';

/** Currency, exchange code and zone Yahoo reports, by symbol suffix. */
const places = [
  ['.NS', 'INR', 'NSI', 'Asia/Kolkata'],
  ['.L', 'GBp', 'LSE', 'Europe/London'],
  ['.HK', 'HKD', 'HKG', 'Asia/Hong_Kong'],
  ['.T', 'JPY', 'JPX', 'Asia/Tokyo'],
] as const;

function yahooDaily(symbol: string, from: string, to: string) {
  const index = [
    'SPY',
    'QQQ',
    'DIA',
    'NIFTYBEES.NS',
    'ISF.L',
    '2800.HK',
    '1306.T',
    '1321.T',
  ].includes(symbol);
  const [, currency, exchangeName, zone] = places.find(([suffix]) =>
    symbol.endsWith(suffix),
  ) ?? ['', 'USD', 'NMS', 'America/New_York'];
  const timestamp: number[] = [];
  const close: number[] = [];
  let level = 100;
  for (
    const day = new Date(`${from}T00:00:00Z`);
    day <= new Date(`${to}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    if ([0, 6].includes(day.getUTCDay())) continue;
    // The same return on the same date whatever range is requested.
    const move = pattern[Math.round(day.getTime() / 86_400_000) % 5]!;
    if (timestamp.length) level *= 1 + ((index ? 1 : 2) * move) / 100;
    timestamp.push(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 9) /
        1000,
    );
    const date = day.toISOString().slice(0, 10);
    close.push(
      Number((index && date === glitch ? level / 10 : level).toFixed(8)),
    );
  }
  return {
    chart: {
      error: null,
      result: [
        {
          meta: {
            symbol,
            currency,
            exchangeName,
            exchangeTimezoneName: zone,
            instrumentType: index ? 'ETF' : 'EQUITY',
            dataGranularity: '1d',
            longName: `${symbol} Ltd`,
          },
          timestamp,
          indicators: {
            quote: [
              {
                open: close,
                high: close.map((value) => value * 1.01),
                low: close.map((value) => value * 0.99),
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

/** Routes Yahoo search and history; the result records every history call. */
async function start(
  page: Page,
  failing: (symbol: string) => boolean = () => false,
) {
  await page.clock.setFixedTime(today);
  const requested: { symbol: string; from: string; to: string }[] = [];
  await page.route('**/api/yahoo/search?*', (route) =>
    route.fulfill({
      json: yahooSearch(
        { symbol: 'AAPL', exchange: 'NMS', name: 'Apple Inc.' },
        { symbol: 'MSFT', exchange: 'NMS', name: 'Microsoft Corporation' },
        {
          symbol: 'RELIANCE.NS',
          exchange: 'NSI',
          name: 'Reliance Industries Limited',
        },
        { symbol: 'HSBA.L', exchange: 'LSE', name: 'HSBC Holdings plc' },
        { symbol: '0700.HK', exchange: 'HKG', name: 'Tencent Holdings' },
        { symbol: '7203.T', exchange: 'JPX', name: 'Toyota Motor' },
      ),
    }),
  );
  await page.route('**/api/yahoo/history?*', (route: Route) => {
    const params = new URL(route.request().url()).searchParams;
    const item = {
      symbol: params.get('symbol')!,
      from: params.get('from')!,
      to: params.get('to')!,
    };
    requested.push(item);
    if (failing(item.symbol))
      return route.fulfill({
        status: 429,
        json: { error: { message: 'Too many requests.' } },
      });
    return route.fulfill({
      json: yahooDaily(item.symbol, item.from, item.to),
    });
  });
  await page.goto('/');
  return requested;
}
async function openQuant(page: Page) {
  await page.getByRole('link', { name: 'Quant analysis', exact: true }).click();
  // The address also names the stock, once the page has one.
  await expect(page).toHaveURL(/#quant(\/|$)/);
  await expect(
    page.getByRole('heading', { name: 'Quant analysis', exact: true }),
  ).toBeVisible();
}
async function chooseStock(
  page: Page,
  country: 'us' | 'india' | 'uk' | 'hk' | 'japan',
  query: string,
  button: RegExp,
) {
  await page.getByLabel('Country').selectOption(country);
  await page.getByLabel('Search stock for quant analysis').fill(query);
  await page.getByRole('button', { name: button }).click();
  await page.getByRole('button', { name: 'Load analysis' }).click();
  await expect(page.getByTestId('quant-grid')).toBeVisible();
}
const subject = (page: Page) => page.locator('.quant-subject');
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('loads a stock with its index and works out each formula', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const requested = await start(page);
  await openQuant(page);
  await expect(
    page.getByRole('status').filter({ hasText: 'No stock chosen yet' }),
  ).toBeVisible();
  expect(requested).toEqual([]);

  await chooseStock(page, 'us', 'apple', /^AAPL · NASDAQ/);
  // Five years by default, a month earlier for warm-up; the index over the same dates.
  await expect
    .poll(() => requested)
    .toEqual([
      { symbol: 'AAPL', from: '2019-12-11', to: '2025-01-15' },
      { symbol: 'SPY', from: '2019-12-11', to: '2025-01-15' },
    ]);
  await expect(subject(page)).toContainText('AAPL');
  await expect(subject(page)).toContainText('daily returns');
  for (const id of [
    'expected',
    'variance',
    'interval',
    'drag',
    'risk',
    'autoregression',
    'garch',
    'stops',
    'signals',
    'distribution',
  ])
    await expect(page.getByTestId(`quant-${id}`)).toBeVisible();
  await expect(page.getByTestId('quant-expected')).toContainText(
    'Average daily return',
  );
  await expect(page.getByTestId('quant-expected')).toContainText(
    'E[X] = Σ x · p(x)',
  );
  await expect(page.getByTestId('quant-variance')).toContainText(
    'Var(X) = E[X²] − E[X]²',
  );
  await expect(page.getByTestId('quant-interval')).toContainText('t (');
  await expect(page.getByTestId('quant-verdict')).toHaveText(
    /^The (interval includes zero|whole interval is (above|below) zero)/,
  );
  await expect(
    page.getByTestId('quant-distribution').locator('svg rect.quant-bar'),
  ).toHaveCount(20);

  // Value at Risk: the stock's worst day is always −1.6% (twice −0.8%), so
  // the 1-in-100 and 1-in-20 days and the shortfall are all exactly that.
  const risk = page.getByTestId('quant-risk');
  await expect(risk).toContainText('P(loss > VaR99) = 1%');
  await expect(risk.locator('.quant-figure')).toHaveText(
    '−1.60% or worse, 1 day in 100',
  );
  await expect(risk).toContainText('Average at or beyond it (shortfall)−1.60%');
  await expect(risk).toContainText(/1 day in 20, actual · normal−1\.60% · −/);
  await expect(risk).toContainText('On $10,000$160 lost or more');
  // Thin tails: nothing falls below the normal-curve figure.
  await expect(risk).toContainText('Days below the normal figure0 (normal:');
  const dots = await risk.locator('circle.quant-dot').count();
  expect(dots).toBeGreaterThan(10);
  await expect(risk.locator('.quant-readout')).toContainText(
    `the ${dots} at or below the 1-in-20 figure, −1.60%`,
  );
  await expect(risk.locator('line.quant-var')).toHaveCount(1);

  // Itô's lemma: swings make the compound year smaller than the average one.
  const drag = page.getByTestId('quant-drag');
  await expect(drag).toContainText('d ln S = dS/S − ½σ² dt');
  const headline = await drag.locator('.quant-figure').innerText();
  const [compounded, average] = [...headline.matchAll(/([+−])([\d.]+)%/g)].map(
    ([, sign, value]) => (sign === '−' ? -1 : 1) * Number(value),
  );
  expect(headline).toMatch(/a year compounded, not/);
  expect(compounded!).toBeLessThan(average!);
  await expect(drag.locator('path.quant-growth')).toHaveCount(1);
  await expect(drag).toContainText('σ²/2, the drag−0.0');

  // Itô's lemma sits beside the interval card and Value at Risk fills the
  // rest of that row, so the grid has no gap.
  const box = async (id: string) =>
    (await page.getByTestId(`quant-${id}`).boundingBox())!;
  const expected = await box('expected');
  const interval = await box('interval');
  const dragBox = await box('drag');
  const riskBox = await box('risk');
  expect(dragBox.x).toBeCloseTo(expected.x, 0);
  expect(riskBox.y).toBeCloseTo(dragBox.y, 0);
  expect(riskBox.x + riskBox.width).toBeCloseTo(interval.x + interval.width, 0);

  // AR(1): each day against the next, with a range around φ.
  const ar = page.getByTestId('quant-autoregression');
  await expect(ar).toContainText('Does yesterday predict today?');
  await expect(ar.locator('.quant-figure')).toHaveText(
    /^φ −?0\.\d{3} 95% range −?\d\.\d{3} to −?\d\.\d{3}$/,
  );
  await expect(page.getByTestId('quant-ar-verdict')).toHaveText(
    /^The (range includes zero|whole range is (above|below) zero)/,
  );
  const returns = Number(
    (await subject(page).innerText())
      .match(/([\d,]+) daily returns/)![1]!
      .replace(',', ''),
  );
  await expect(ar.locator('svg circle')).toHaveCount(returns - 1);

  // GARCH: rolling volatility against the whole history, read by pointing.
  const garch = page.getByTestId('quant-garch');
  await expect(garch.locator('.quant-figure')).toHaveText(
    /^\d+\.\d% volatility a year now, \d+\.\d% over the whole history$/,
  );
  await expect(garch).toContainText('ω, α, β (set, not fitted)0, 0.06, 0.94');
  await expect(garch.locator('path.quant-volatility')).toHaveCount(1);
  const readout = garch.locator('.quant-readout');
  await expect(readout).toContainText('The 21 days to 14 Jan 2025 swung at');
  await garch.locator('svg').hover({ position: { x: 60, y: 100 } });
  await expect(readout).toContainText('2020 swung at');

  // The two fill their own row, below Value at Risk.
  const arBox = await box('autoregression');
  const garchBox = await box('garch');
  expect(arBox.x).toBeCloseTo(expected.x, 0);
  // Pointing at the chart scrolled the page, so this row is measured again.
  const above = await box('risk');
  expect(arBox.y).toBeGreaterThan(above.y + above.height);
  expect(garchBox.y).toBeCloseTo(arBox.y, 0);
  expect(garchBox.x + garchBox.width).toBeCloseTo(
    interval.x + interval.width,
    0,
  );

  // The stock moves exactly twice as much as the index every day.
  const indexCard = page.getByTestId('quant-index');
  await expect(indexCard).toContainText('AAPL against S&P 500 (SPY)');
  await expect(page.getByTestId('quant-beta')).toHaveText('β 2.00');
  await expect(page.getByTestId('quant-correlation')).toHaveText('1.00');
  await expect(indexCard).toContainText('R² = ρ²1.00');
  await expect(indexCard.locator('svg circle').first()).toBeVisible();
  // The bad index close is left out, and the page says so.
  await expect(page.getByTestId('quant-check')).toHaveText(
    'Data check: 1 SPY close was left out (12 Jun 2024): the price jumped 3× or more and came straight back, which is a data error in the history.',
  );

  // Return periods reuse the loaded history.
  await page.getByRole('button', { name: 'Weekly', exact: true }).click();
  await expect(subject(page)).toContainText('weekly returns');
  await expect(page.getByTestId('quant-expected')).toContainText(
    'Average weekly return',
  );
  await expect(page.getByTestId('quant-distribution')).toContainText(
    'Beyond 2σ',
  );
  await page.getByRole('button', { name: 'Monthly', exact: true }).click();
  await expect(subject(page)).toContainText('monthly returns');
  await expect(page.getByTestId('quant-expected')).toContainText('per month');
  // 60 months are too few for a 1-in-100 month, so the card uses 1 in 20.
  await expect(page.getByTestId('quant-risk')).toContainText(
    '1 month in 100needs at least 100 months',
  );
  await expect(
    page.getByTestId('quant-risk').locator('.quant-figure'),
  ).toContainText('or worse, 1 month in 20');
  await expect(page.getByTestId('quant-autoregression')).toContainText(
    'Does last month predict this month?',
  );
  await expect(page.getByTestId('quant-garch')).toContainText(
    'The 12 months to 31 Dec 2024 swung at',
  );
  // Monthly returns: 2020-01 to 2024-12, the unfinished month left out.
  await expect(subject(page)).toContainText('60 monthly returns');
  await expect(subject(page)).toContainText('31 Dec 2024');
  expect(requested).toHaveLength(2);

  // Another index loads its own history.
  await page.getByLabel('Index to compare with').selectOption('QQQ');
  await expect(indexCard).toContainText('AAPL against Nasdaq-100 (QQQ)');
  await expect(page.getByTestId('quant-beta')).toBeVisible();
  expect(requested.at(-1)).toEqual({
    symbol: 'QQQ',
    from: '2019-12-11',
    to: '2025-01-15',
  });
});

test('downloads the returns with the matching index returns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await start(page);
  await openQuant(page);
  await chooseStock(page, 'us', 'apple', /^AAPL · NASDAQ/);
  await expect(page.getByTestId('quant-beta')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download returns CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(
    'flipchart-AAPL-daily-returns-2025-01-14.csv',
  );
  const rows = readFileSync((await file.path())!, 'utf8')
    .trim()
    .split('\r\n');
  expect(rows[0]).toBe('Period end,AAPL return %,SPY return %');
  const count = Number(
    (await subject(page).innerText())
      .match(/([\d,]+) daily returns/)![1]!
      .replace(',', ''),
  );
  expect(rows).toHaveLength(count + 1);
  const values = rows.slice(1).map((row) => row.split(','));
  // Every index return is exactly half the stock's, except around the bad
  // close: no index value on that day, and none on the next, whose index
  // return would span two days.
  for (const [date, stock, index] of values) {
    if (date === '2024-06-12' || date === '2024-06-13') {
      expect(index).toBe('');
      continue;
    }
    expect(Number(index)).toBeCloseTo(Number(stock) / 2, 5);
  }
  expect(values[0]![0]).toBe('2019-12-12');
  expect(values.at(-1)![0]).toBe('2025-01-14');
});

test('tests a stop and a target on the daily highs and lows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page);
  await openQuant(page);
  await chooseStock(page, 'us', 'apple', /^AAPL · NASDAQ/);
  const card = page.getByTestId('quant-stops');
  await expect(card).toContainText('Stop or target: which comes first?');
  await expect(card).toContainText('P(target first) = B / (A + B)');
  const hit = card.getByTestId('quant-stop-hit');
  // This history rises about 1% a week and never falls 5%: every target first.
  await expect(hit).toHaveText(
    /^100\.0% target first, against 33\.3% to break even · buying at each of 1,330 closes$/,
  );
  const facts = card.locator('.quant-facts');
  await expect(facts).toContainText('Stop first0');
  await expect(card.getByTestId('quant-stop-verdict')).toContainText(
    'more than the 33.3% needed to break even',
  );

  // A stop inside the daily range: break-even is 2 / (3 + 2).
  await card.getByLabel('Target above the entry, percent').fill('3');
  await card.getByLabel('Stop below the entry, percent').fill('2');
  await expect(hit).toContainText('against 40.0% to break even');
  await expect(facts).not.toContainText('Stop first0');
  const fact = async (label: string) =>
    Number(
      (await facts.locator('div', { hasText: label }).locator('dd').innerText())
        .split(' ')[0]!
        .replace(/,/g, ''),
    );
  const finished = await fact('Trades finished');
  const targets = await fact('Target first');
  const stops = await fact('Stop first');
  const both = await fact('Both in one session');
  expect(targets + stops + both).toBe(finished);
  expect(Number((await hit.innerText()).match(/^([\d.]+)%/)![1])).toBeCloseTo(
    (100 * targets) / finished,
    1,
  );

  // Hovering the chart reads out one trade.
  const readout = card.getByTestId('quant-stop-readout');
  await expect(readout).toContainText('Hover or tap the chart');
  await card
    .locator('svg')
    .first()
    .hover({ position: { x: 400, y: 100 } });
  await expect(readout).toHaveText(/^Bought \d+ \w+ 20\d\d at [\d,.]+: /);

  // Each finished trade is a row of the download.
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Download trades CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(
    'flipchart-AAPL-target-3-stop-2-2025-01-14.csv',
  );
  const rows = readFileSync((await file.path())!, 'utf8')
    .trim()
    .split('\r\n');
  expect(rows[0]).toBe(
    'Entry date,Entry close,Target (+3%),Stop (−2%),Exit date,Sessions,Outcome,Exit price,Result %',
  );
  expect(rows).toHaveLength(finished + 1);
  expect(
    rows.filter((row) => row.split(',')[6]!.startsWith('Target first')),
  ).toHaveLength(targets);

  // A holding limit sells what is left at the close.
  await card
    .getByLabel('Holding limit')
    .selectOption({ label: 'Up to 1 month' });
  await expect(facts).toContainText('Timed out, sold at the close');
  await expect(card.locator('.quant-legend')).toContainText('Timed out');

  // Levels out of range, or missing, explain themselves.
  await card.getByLabel('Stop below the entry, percent').fill('');
  await expect(card.getByRole('alert')).toHaveText(
    'Enter a target and a stop, in percent.',
  );
  await card.getByLabel('Stop below the entry, percent').fill('100');
  await expect(card.getByRole('alert')).toContainText(
    'a stop from 0.5% to 95%',
  );
  await card.getByLabel('Stop below the entry, percent').fill('2');
  await expect(card.getByRole('alert')).toHaveCount(0);

  // The test stays on daily sessions whatever the return period.
  const daily = await hit.innerText();
  await page.getByRole('button', { name: 'Monthly', exact: true }).click();
  await expect(hit).toHaveText(daily);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('an imported symbol that looks like a formula stays text in the downloads', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await start(page);
  // Forty weekdays of made-up prices, imported under a formula-like label.
  const rows = ['date,open,high,low,close,volume'];
  const day = new Date(Date.UTC(2024, 0, 1));
  for (let i = 0; rows.length <= 40; day.setUTCDate(day.getUTCDate() + 1)) {
    if (day.getUTCDay() % 6 === 0) continue;
    const close = 100 + ((i++ * 7) % 11);
    rows.push(
      `${day.toISOString().slice(0, 10)},${close},${close + 1},${close - 1},${close},10`,
    );
  }
  const symbol = '=HYPERLINK("x")';
  await page.getByRole('button', { name: /Import CSV/ }).click();
  await page.getByLabel('CSV file').setInputFiles({
    name: 'formula.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(rows.join('\n')),
  });
  await page.getByLabel('Listing symbol', { exact: true }).fill(symbol);
  await page.getByLabel('Currency', { exact: true }).fill('USD');
  await page
    .getByLabel('Exchange timezone', { exact: true })
    .fill('America/New_York');
  await page
    .getByLabel('Price adjustment', { exact: true })
    .selectOption('raw');
  await page
    .getByRole('button', { name: 'Validate data', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Load imported data', exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Dataset summary' }),
  ).toContainText(symbol);

  await openQuant(page);
  await page
    .getByRole('button', { name: `Copy ${symbol} from the Chart tab` })
    .click();
  await expect(page.getByTestId('quant-grid')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download returns CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(
    /^flipchart-_HYPERLINK__x__-daily-returns-2024-\d\d-\d\d\.csv$/,
  );
  const header = readFileSync((await file.path())!, 'utf8').split('\r\n')[0]!;
  expect(header.split(',')[1]).toBe(`"'=HYPERLINK(""x"") return %"`);
});

test('an Indian stock is compared with the Nifty 50 fund', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const requested = await start(page);
  await openQuant(page);
  await page.getByLabel('History length').selectOption('3');
  await chooseStock(page, 'india', 'reliance', /^RELIANCE\.NS · NSE/);
  await expect(page.getByTestId('quant-index')).toContainText(
    'RELIANCE.NS against Nifty 50 (NIFTYBEES)',
  );
  await expect(page.getByTestId('quant-beta')).toHaveText('β 2.00');
  // Money at risk is shown on ₹1,00,000 for rupee stocks.
  await expect(page.getByTestId('quant-risk')).toContainText(
    'On ₹1,00,000₹1,600 lost or more',
  );
  expect(requested.map((item) => item.symbol)).toEqual([
    'RELIANCE.NS',
    'NIFTYBEES.NS',
  ]);
  expect(requested[0]!.from).toBe('2021-12-11');
  await expect(
    page.getByLabel('Index to compare with').locator('option'),
  ).toHaveText(['Nifty 50 (NIFTYBEES)']);
});

test('London, Hong Kong and Tokyo stocks are compared with their own index funds', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const requested = await start(page);
  await openQuant(page);
  await page.getByLabel('History length').selectOption('3');
  const markets = [
    {
      country: 'uk',
      query: 'hsbc',
      button: /^HSBA\.L · LSE/,
      index: 'HSBA.L against FTSE 100 (ISF)',
      options: ['FTSE 100 (ISF)'],
      symbols: ['HSBA.L', 'ISF.L'],
      // Prices in pence still count money in pounds.
      money: 'On £10,000£160 lost or more',
    },
    {
      country: 'hk',
      query: 'tencent',
      button: /^0700\.HK · HKEX/,
      index: '0700.HK against Hang Seng (2800)',
      options: ['Hang Seng (2800)'],
      symbols: ['0700.HK', '2800.HK'],
      money: 'On HK$100,000HK$1,600 lost or more',
    },
    {
      country: 'japan',
      query: 'toyota',
      button: /^7203\.T · TSE/,
      index: '7203.T against TOPIX (1306)',
      options: ['TOPIX (1306)', 'Nikkei 225 (1321)'],
      symbols: ['7203.T', '1306.T'],
      money: 'On ¥1,000,000¥16,000 lost or more',
    },
  ] as const;
  for (const market of markets) {
    requested.length = 0;
    await chooseStock(page, market.country, market.query, market.button);
    await expect(page.getByTestId('quant-index')).toContainText(market.index);
    await expect(page.getByTestId('quant-beta')).toHaveText('β 2.00');
    await expect(page.getByTestId('quant-risk')).toContainText(market.money);
    await expect(
      page.getByLabel('Index to compare with').locator('option'),
    ).toHaveText([...market.options]);
    expect(requested.map((item) => item.symbol)).toEqual([...market.symbols]);
  }
  // The Nikkei 225 fund is the other Tokyo choice.
  await page
    .getByLabel('Index to compare with')
    .selectOption({ label: 'Nikkei 225 (1321)' });
  await expect(page.getByTestId('quant-index')).toContainText(
    '7203.T against Nikkei 225 (1321)',
  );
  await expect(page.getByTestId('quant-beta')).toHaveText('β 2.00');
  expect(requested.at(-1)!.symbol).toBe('1321.T');
  expect(await noOverflow(page)).toBe(true);
});

test('a failed index load keeps the other formulas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await start(page, (symbol) => symbol === 'SPY');
  await openQuant(page);
  await chooseStock(page, 'us', 'apple', /^AAPL · NASDAQ/);
  await expect(
    page.getByTestId('quant-index').getByRole('alert'),
  ).toContainText('Correlation and beta need the index history.');
  await expect(page.getByTestId('quant-expected')).toContainText('per day');
  await expect(page.getByTestId('quant-beta')).toHaveCount(0);
});

test('has its own stock, separate from the Chart tab, and fits a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await start(page);
  const tabs = await page
    .getByRole('navigation', { name: 'Pages' })
    .getByRole('link')
    .allInnerTexts();
  expect(tabs.slice(-2)).toEqual(['Monthly returns', 'Quant analysis']);
  await page.getByRole('button', { name: /Try Demo/ }).click();
  const summary = page.getByRole('region', { name: 'Dataset summary' });
  await expect(summary).toContainText('FLIP');

  await openQuant(page);
  expect(await noOverflow(page)).toBe(true);
  await chooseStock(page, 'us', 'apple', /^AAPL · NASDAQ/);
  await expect(page.getByTestId('quant-beta')).toHaveText('β 2.00');
  await expect(
    page.getByTestId('quant-distribution').locator('svg'),
  ).toBeVisible();
  await expect(page.getByTestId('quant-stops').locator('svg')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);

  // The Chart tab still shows its own stock.
  await page.getByRole('button', { name: 'Back to chart' }).click();
  await expect(summary).toContainText('FLIP');
  await expect(summary).not.toContainText('AAPL');

  // Its stock can be copied across once.
  await openQuant(page);
  await expect(subject(page)).toContainText('AAPL');
  await page
    .getByRole('button', { name: 'Copy FLIP from the Chart tab' })
    .click();
  await expect(subject(page)).toContainText('FLIP');
  await expect(page.getByTestId('quant-expected')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});
