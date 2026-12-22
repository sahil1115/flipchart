import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { simulated, simulatedDate } from '../fixtures/simulated-prices';
test.use({ serviceWorkers: 'block' });

const sessions = 1500;
/** The day after the last simulated session, so all of them are finished. */
const today = new Date(`${simulatedDate(sessions)}T15:00:00Z`);

/**
 * Yahoo history in which the price climbs after each close below the lower
 * Bollinger Band (`lift`, in percent a day), or in which nothing works.
 */
async function start(page: Page, lift = 0, count = sessions) {
  await page.clock.setFixedTime(today);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const history = simulated(5, sessions, lift).slice(-count);
  const requested: string[] = [];
  await page.route('**/api/yahoo/history?*', (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const symbol = asked.get('symbol')!;
    const candles = history.filter(
      ({ time }) => time >= asked.get('from')! && time <= asked.get('to')!,
    );
    requested.push(symbol);
    return route.fulfill({
      json: {
        chart: {
          error: null,
          result: [
            {
              meta: {
                symbol,
                currency: 'USD',
                exchangeName: 'NMS',
                exchangeTimezoneName: 'America/New_York',
                instrumentType: 'EQUITY',
                dataGranularity: '1d',
                longName: `${symbol} Ltd`,
              },
              timestamp: candles.map(
                ({ time }) => Date.parse(`${time}T15:00:00Z`) / 1000,
              ),
              indicators: {
                quote: [
                  {
                    open: candles.map((bar) => bar.open),
                    high: candles.map((bar) => bar.high),
                    low: candles.map((bar) => bar.low),
                    close: candles.map((bar) => bar.close),
                    volume: candles.map(() => 1000),
                  },
                ],
              },
            },
          ],
        },
      },
    });
  });
  return { errors, requested };
}
const card = (page: Page) => page.getByTestId('quant-signals');
const rowOf = (page: Page, name: string) =>
  page
    .getByTestId('quant-signal-table')
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name }) });
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('opens on the signal that worked and lists every entry', async ({
  page,
}) => {
  const { errors } = await start(page, 0.8);
  await page.goto('/#quant/AAPL/5y');
  await expect(page.getByTestId('quant-signal-count')).toHaveText(
    /^[1-9]\d* of \d+ signals did what luck rarely does on AAPL/,
  );
  await expect(
    page.getByTestId('quant-signal-table').getByRole('row'),
  ).toHaveCount(23);
  // The planted effect is the one that stands out, and the card starts on it.
  const bands = rowOf(page, 'Price closes below the lower Bollinger Band');
  await expect(bands).toContainText('stands out');
  await expect(bands.getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('quant-signal-verdict')).toHaveText(
    /^This one stands out: .* better than after any day.*That is the way the textbook buy signal is meant to work\. It is still the past, before trading costs\.$/,
  );
  await expect(page.getByTestId('quant-signal-readout')).toContainText(
    'It is outside the band',
  );

  const waiting = page.waitForEvent('download');
  await card(page)
    .getByRole('button', { name: 'Download signals CSV' })
    .click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(
    /^flipchart-AAPL-signals-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const rows = readFileSync((await download.path())!, 'utf8')
    .trim()
    .split('\r\n');
  expect(rows[0]).toBe(
    'Signal,Textbook reading,Fired on,Close,Bought on,Open,5 sessions %,10 sessions %,21 sessions %',
  );
  const count = Number(await bands.getByRole('cell').first().innerText());
  expect(
    rows.filter((row) =>
      row.startsWith('Price closes below the lower Bollinger Band,buy,'),
    ),
  ).toHaveLength(count);
  expect(errors).toEqual([]);
});

test('reads other signals and holding times, by pointer and by keyboard', async ({
  page,
}) => {
  await start(page);
  await page.goto('/#quant/AAPL/5y');
  const macd = rowOf(page, 'MACD crosses above its signal line');
  await macd.getByRole('button').click();
  const detail = page.getByTestId('quant-signal-detail');
  await expect(
    detail.getByRole('heading', { name: 'MACD crosses above' }),
  ).toBeVisible();
  await expect(page.getByTestId('quant-signal-verdict')).toHaveText(
    /^Nothing to act on: luck does as well \d+% of the time once all \d+ signals are counted\./,
  );
  const readout = page.getByTestId('quant-signal-readout');
  await expect(readout).toContainText('10 sessions after the signal');
  const before = await macd.innerText();
  await card(page).getByRole('button', { name: '1 month' }).press('Enter');
  await expect(readout).toContainText('21 sessions after the signal');
  await expect(macd).not.toHaveText(before);
  // The table and the chart's reading are the same figure.
  const after = await macd.getByRole('cell').nth(1).innerText();
  await expect(readout).toContainText(`signal: ${after} on average`);
  await detail.locator('svg').hover({ position: { x: 60, y: 100 } });
  await expect(readout).toContainText(/^[1-3] sessions? after/);
  // Changing the return period leaves the daily test alone.
  const table = await page.getByTestId('quant-signal-table').innerText();
  await page.getByRole('button', { name: 'Weekly', exact: true }).click();
  await expect(page.locator('.quant-subject')).toContainText('weekly returns');
  expect(await page.getByTestId('quant-signal-table').innerText()).toBe(table);
});

for (const width of [375, 820, 1440])
  test(`the chart shows what its latest signals were worth at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { errors, requested } = await start(page, 0.8);
    await page.goto('/#chart/AAPL');
    const strip = page.locator('.signals-now');
    await expect(
      strip.getByRole('heading', {
        name: 'Do AAPL’s chart signals mean anything?',
      }),
    ).toBeVisible();
    for (const item of await strip.getByRole('listitem').allInnerTexts())
      expect(item).toMatch(
        /earlier ones averaged [+−]\d|too few to judge|Never fired/,
      );
    expect(await noOverflow(page)).toBe(true);

    await strip.getByRole('button', { name: /Test all 22 signals/ }).click();
    await expect(page).toHaveURL(/#quant\/AAPL\//);
    // It opens at the card, with the chart's prices already there.
    await expect(card(page)).toBeInViewport();
    const title = card(page).getByRole('heading', {
      name: 'Do the chart’s signals work on AAPL?',
    });
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    const header = await page.locator('header').first().boundingBox();
    const box = await title.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
    expect(requested.filter((symbol) => symbol === 'AAPL')).toHaveLength(1);
    expect(await noOverflow(page)).toBe(true);
    expect(errors).toEqual([]);
  });

test('uses the periods set on the chart', async ({ page }) => {
  await start(page);
  await page.goto('/#chart/AAPL');
  await page.getByText('Calculation parameters', { exact: true }).click();
  await page.getByLabel('RSI period').fill('5');
  await page.getByRole('button', { name: 'Apply parameters' }).click();
  await page.getByRole('button', { name: /Test all 22 signals/ }).click();
  await expect(rowOf(page, 'RSI 5 drops below 30')).toBeVisible();
});

test('says when the history is too short', async ({ page }) => {
  await start(page, 0, 200);
  await page.goto('/#quant/AAPL/3y');
  await expect(card(page).getByRole('alert')).toHaveText(
    'Testing the signals needs at least 291 finished sessions; this history has 200. Choose a longer history.',
  );
  // The other cards still work.
  await expect(page.getByTestId('quant-expected')).toBeVisible();
  await page.goto('/#chart/AAPL');
  await expect(
    page.getByRole('region', { name: 'AAPL at a glance' }),
  ).toBeVisible();
  await expect(page.locator('.signals-now')).toHaveCount(0);
});
