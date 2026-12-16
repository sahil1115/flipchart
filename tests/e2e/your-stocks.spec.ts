import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  yahooPlaceHistory,
  yahooSearch,
  yahooUsHistory,
} from '../fixtures/yahoo-finance';
test.use({ serviceWorkers: 'block' });

const places: Record<string, Parameters<typeof yahooPlaceHistory>[1]> = {
  '.NS': {
    currency: 'INR',
    exchangeName: 'NSI',
    zone: 'Asia/Kolkata',
    utcHour: 4,
  },
  '.L': {
    currency: 'GBp',
    exchangeName: 'LSE',
    zone: 'Europe/London',
    utcHour: 9,
  },
  '.T': {
    currency: 'JPY',
    exchangeName: 'JPX',
    zone: 'Asia/Tokyo',
    utcHour: 1,
  },
};
/** Answers the relay; `down` makes a stock fall in its latest session. */
async function relay(page: Page, down: string[] = []) {
  const state = { histories: [] as string[], limited: false };
  await page.route('**/api/yahoo/history?*', (route) => {
    const symbol = new URL(route.request().url()).searchParams.get('symbol')!;
    state.histories.push(symbol);
    if (state.limited) return route.fulfill({ status: 429, json: {} });
    const suffix = Object.keys(places).find((item) => symbol.endsWith(item));
    const json = suffix
      ? yahooPlaceHistory(symbol, places[suffix]!, 400)
      : yahooUsHistory(symbol, 400);
    json.chart.result[0]!.meta.longName = `${symbol} Company`;
    if (down.includes(symbol)) {
      const quote = json.chart.result[0]!.indicators.quote[0]!;
      for (const field of ['open', 'high', 'low', 'close'] as const)
        quote[field][399]! -= 10;
    }
    return route.fulfill({ json });
  });
  await page.route('**/api/yahoo/search?*', (route) =>
    route.fulfill({
      json: yahooSearch({
        symbol: 'NVDA',
        exchange: 'NMS',
        name: 'NVIDIA Corporation',
      }),
    }),
  );
  return state;
}
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const width of [375, 820, 1440])
  test(`the home page opens on saved stocks at ${width}px`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    const state = await relay(page, ['HSBA.L']);
    await page.goto('/');
    // A first visit starts by charting and asks for nothing.
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Chart any stock in seconds.',
      }),
    ).toBeVisible();
    expect(state.histories).toEqual([]);
    await page
      .getByRole('button', { name: /Start with four examples/ })
      .click();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: '3 of your 4 stocks are up.',
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/HSBA\.L Company moved most, down/),
    ).toBeVisible();
    expect([...state.histories].sort()).toEqual([
      '7203.T',
      'AAPL',
      'HSBA.L',
      'RELIANCE.NS',
    ]);
    // Adding from the home page keeps you there.
    const board = page.getByRole('region', { name: 'Your stocks' });
    await board
      .getByRole('combobox', { name: 'Search a stock to add' })
      .fill('nvidia');
    const match = board.getByRole('option', { name: /NVDA/ });
    await expect(match).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    await match.click();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: '4 of your 5 stocks are up.',
      }),
    ).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    const requested = state.histories.length;
    expect(requested).toBe(5);

    // A card opens its chart with the prices already here.
    await board.getByRole('button', { name: /^Chart .*\(7203\.T\)$/ }).click();
    const chart = page.getByTestId('price-chart').locator('canvas').first();
    const summary = page.getByRole('region', { name: 'Dataset summary' });
    await expect(chart).toBeVisible();
    await expect(summary).toContainText('7203.T');
    const strip = page.getByRole('navigation', { name: 'Your stocks' });
    const current = strip.getByRole('button', { name: /^7203\.T/ });
    await expect(current).toHaveAttribute('aria-current', 'true');
    await expect(current).toBeInViewport();
    await strip.getByRole('button', { name: /^HSBA\.L/ }).click();
    await expect(summary).toContainText('HSBA.L');
    expect(state.histories).toHaveLength(requested);
    expect(await noOverflow(page)).toBe(true);
    await strip.getByRole('button', { name: 'Your stocks' }).click();
    await expect(board).toBeVisible();

    // A removed stock can be put back where it was.
    const open = board.getByRole('button', { name: /^Chart / });
    const before = await open.allInnerTexts();
    await board
      .getByRole('button', { name: 'Remove RELIANCE.NS from your stocks' })
      .click();
    await expect(open).toHaveCount(4);
    const undo = board.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeFocused();
    await expect(undo).toBeInViewport();
    await undo.click();
    await expect(open).toHaveText(before);
    expect(state.histories).toHaveLength(requested);

    // The next visit opens on them, with new prices.
    await page.reload();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: '4 of your 5 stocks are up.',
      }),
    ).toBeVisible();
    expect(state.histories).toHaveLength(requested * 2);
    expect(errors).toEqual([]);
  });

test('a stock is saved from its chart, and a removal can be undone', async ({
  page,
}) => {
  const state = await relay(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Chart Apple (AAPL)' }).click();
  await page.getByRole('button', { name: 'Add to your stocks' }).click();
  await expect(
    page.getByRole('button', { name: 'In your stocks' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'FlipChart home' }).click();
  const board = page.getByRole('region', { name: 'Your stocks' });
  await expect(
    page.getByRole('heading', { level: 1, name: /^AAPL Company is up/ }),
  ).toBeVisible();
  // The chart's own prices fill the card.
  expect(state.histories).toEqual(['AAPL']);
  await board
    .getByRole('button', { name: 'Remove AAPL from your stocks' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Keep your stocks on this page' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(
    board.getByRole('button', { name: /^Chart .*\(AAPL\)$/ }),
  ).toBeVisible();
  // The data-source drawer shows the same list.
  await page.getByRole('button', { name: /^Data source/ }).click();
  await page.getByRole('radio', { name: 'Yahoo Finance' }).check();
  await page.getByRole('button', { name: /^Remove saved AAPL/ }).click();
  await page.getByRole('button', { name: /^Data source/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Keep your stocks on this page' }),
  ).toBeVisible();
  // The demo is not a stock that can be saved.
  await page.getByRole('button', { name: /Try Demo/ }).click();
  await expect(
    page.getByRole('region', { name: 'Dataset summary' }),
  ).toContainText('FLIP');
  await expect(
    page.getByRole('button', { name: 'Add to your stocks' }),
  ).toHaveCount(0);
});

test('prices wait for a click when that is chosen, and a limit is explained once', async ({
  page,
}) => {
  const state = await relay(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Start with four examples/ }).click();
  const board = page.getByRole('region', { name: 'Your stocks' });
  const refresh = board.getByRole('button', { name: 'Refresh prices' });
  await expect(refresh).toBeEnabled();
  // A failed refresh keeps the prices and says why they are old.
  state.limited = true;
  await refresh.click();
  await expect(board).toContainText(/No new price for .*limiting requests/);
  await expect(board.locator('.stock-price')).toHaveCount(4);
  state.limited = false;
  await board.getByLabel('Get prices when this page opens').uncheck();
  state.histories.length = 0;
  await page.reload();
  await expect(board).toContainText('Prices are not loaded yet.');
  expect(state.histories).toEqual([]);
  await board.getByRole('button', { name: 'Get prices' }).click();
  await expect(board.locator('.stock-price')).toHaveCount(4);
  expect(state.histories).toHaveLength(4);
  // Another page opened directly asks for none of them.
  await board.getByLabel('Get prices when this page opens').check();
  state.histories.length = 0;
  await page.goto('/#quant');
  await page.reload();
  await expect(
    page.getByRole('heading', { name: /Quant analysis/ }).first(),
  ).toBeVisible();
  expect(state.histories).toEqual([]);
});

test('saved stocks from four markets are compared without asking for them again', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = await relay(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Start with four examples/ }).click();
  const board = page.getByRole('region', { name: 'Your stocks' });
  await expect(board.locator('.stock-price')).toHaveCount(4);
  state.histories.length = 0;
  await board.getByRole('button', { name: /Compare performance/ }).click();
  await expect(page).toHaveURL(/#performance$/);
  await expect(
    page.getByRole('button', { name: 'Your stocks', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByTestId('performance-card');
  const rows = page.getByTestId('performance-table').locator('tbody tr');
  await expect(card).toContainText('Your stocks');
  await expect(card).toContainText('dashed line: S&P 500 (SPY)');
  await expect(card).toContainText('each in its own currency');
  await expect(rows).toHaveCount(5);
  await expect(rows.last()).toContainText('S&P 500 (SPY)');
  // Only the index line is new; the stocks' prices came from the home page.
  expect(state.histories).toEqual(['SPY']);
  // A stock left out of the comparison leaves the chart and the table.
  await page.getByRole('button', { name: 'HSBA.L', exact: true }).click();
  await expect(rows).toHaveCount(4);
  await expect(card).not.toContainText('HSBA.L');
  await page.getByLabel('Index line').selectOption('none');
  await expect(rows).toHaveCount(3);
  await expect(card).not.toContainText('dashed line');
  await page.getByRole('button', { name: '1 year' }).click();
  await expect(card).toContainText('% change over 1 year');
  expect(state.histories).toEqual(['SPY']);
  // The last stock cannot be left out.
  await page.getByRole('button', { name: 'AAPL', exact: true }).click();
  await page.getByRole('button', { name: '7203.T', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'RELIANCE.NS', exact: true }),
  ).toBeDisabled();
  await expect(rows).toHaveCount(1);
  // A market's leaders work as before.
  await page.getByRole('button', { name: 'A market', exact: true }).click();
  await expect(page.getByLabel('Tickers')).toBeVisible();
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});

test('the comparison waits for a click when prices are not asked for by themselves', async ({
  page,
}) => {
  const state = await relay(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Start with four examples/ }).click();
  const board = page.getByRole('region', { name: 'Your stocks' });
  await expect(board.locator('.stock-price')).toHaveCount(4);
  await board.getByLabel('Get prices when this page opens').uncheck();
  state.histories.length = 0;
  await page.goto('/#performance');
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: 'Performance comparison' })
      .getByRole('status'),
  ).toHaveText('Prices are not loaded yet.');
  expect(state.histories).toEqual([]);
  await page.getByRole('button', { name: 'Get prices' }).click();
  await expect(
    page.getByTestId('performance-table').locator('tbody tr'),
  ).toHaveCount(5);
  expect([...state.histories].sort()).toEqual([
    '7203.T',
    'AAPL',
    'HSBA.L',
    'RELIANCE.NS',
    'SPY',
  ]);
  await expect(
    page.getByRole('button', { name: 'Refresh prices' }),
  ).toBeEnabled();
});
