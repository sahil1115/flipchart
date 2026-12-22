import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  yahooPlaceHistory,
  yahooSearch,
  yahooUsHistory,
} from '../fixtures/yahoo-finance';
// Wide enough for the header to show its search box.
test.use({
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 900 },
});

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
/** Answers the relay and records each history request. */
async function relay(page: Page) {
  const state = {
    histories: [] as { symbol: string; from: string; to: string }[],
    down: [] as string[],
  };
  const context = page.context();
  await context.route('**/api/yahoo/search?*', (route) => {
    const symbol = new URL(route.request().url()).searchParams
      .get('q')!
      .toUpperCase();
    return route.fulfill({
      json: yahooSearch({
        symbol,
        exchange: symbol.endsWith('.NS') ? 'NSI' : 'NMS',
        name: `${symbol} Company`,
      }),
    });
  });
  await context.route('**/api/yahoo/history?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const symbol = params.get('symbol')!;
    state.histories.push({
      symbol,
      from: params.get('from')!,
      to: params.get('to')!,
    });
    if (state.down.includes(symbol))
      return route.fulfill({ status: 429, json: {} });
    const suffix = Object.keys(places).find((item) => symbol.endsWith(item));
    const json = suffix
      ? yahooPlaceHistory(symbol, places[suffix]!, 400)
      : yahooUsHistory(symbol, 400);
    // Each stock moves its own way, so a pair can be fitted.
    const quote = json.chart.result[0]!.indicators.quote[0]!;
    const seed = symbol.charCodeAt(0);
    for (const field of ['open', 'high', 'low', 'close'] as const)
      quote[field] = quote[field].map(
        (value, index) => value + 4 * Math.sin((index * seed) / 97),
      );
    return route.fulfill({ json });
  });
  return state;
}
const symbols = (state: Awaited<ReturnType<typeof relay>>) =>
  state.histories.map(({ symbol }) => symbol);
const summary = (page: Page) =>
  page.getByRole('region', { name: 'Dataset summary' });
/** Picks a stock in the header search. */
async function pick(page: Page, symbol: string) {
  await page
    .getByRole('combobox', { name: 'Quick chart: search stocks' })
    .fill(symbol);
  await page
    .getByRole('listbox', { name: 'Matching stocks' })
    .getByRole('option', { name: `${symbol} Company` })
    .click();
}
async function chart(page: Page, symbol: string) {
  await pick(page, symbol);
  await expect(summary(page)).toContainText(symbol);
}

test('a chart survives a reload, and Back and Forward move between stocks', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = await relay(page);
  await page.goto('/');
  await chart(page, 'KO');
  await expect(page).toHaveURL(/#chart\/KO$/);
  await expect(page).toHaveTitle('KO chart · FlipChart');
  await chart(page, 'INFY.NS');
  await expect(page).toHaveURL(/#chart\/INFY\.NS$/);

  await page.reload();
  await expect(summary(page)).toContainText('INFY.NS');
  // Loaded from the address, it still says which exchange it trades on.
  await expect(summary(page)).toContainText('LIVE · NSE · INR');
  expect(symbols(state)).toEqual(['KO', 'INFY.NS', 'INFY.NS']);

  await page.goBack();
  await expect(page).toHaveURL(/#chart\/KO$/);
  await expect(summary(page)).toContainText('KO');
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Chart any stock in seconds.' }),
  ).toBeVisible();
  await page.goForward();
  await expect(summary(page)).toContainText('KO');

  // A page in between keeps its place, and the tabs lead to the same stock.
  await page.getByRole('link', { name: 'Sector rotation' }).click();
  await expect(
    page.getByRole('link', { name: 'Chart', exact: true }),
  ).toHaveAttribute('href', '#chart/KO');
  const before = state.histories.length;
  await page.goBack();
  await expect(summary(page)).toContainText('KO');
  expect(state.histories).toHaveLength(before);
  expect(errors).toEqual([]);
});

test('a typed address charts at once, in any spelling, for the years it asks', async ({
  page,
}) => {
  const state = await relay(page);
  await page.goto('/#chart/m&m.ns/5y');
  await expect(summary(page)).toContainText('M&M.NS');
  await expect(page).toHaveURL(/#chart\/M%26M\.NS\/5y$/);
  const [first] = state.histories;
  const years = (from: string, to: string) =>
    (Date.parse(to) - Date.parse(from)) / (365.25 * 86_400_000);
  expect(years(first!.from, first!.to)).toBeGreaterThan(5);
  // Editing the address in place is followed too.
  await page.goto('/#chart/KO');
  await expect(summary(page)).toContainText('KO');
  await page.goto('/#chart/AAPL.TO');
  await expect(
    page.getByText('“AAPL.TO” in the address is not a ticker'),
  ).toBeVisible();
  expect(symbols(state)).toEqual(['M&M.NS', 'KO']);
});

test('a chart that could not load says so and can be tried again', async ({
  page,
}) => {
  const state = await relay(page);
  state.down = ['KO', 'V'];
  await page.goto('/#chart/KO');
  await expect(page.getByText(/KO could not be charted/)).toBeVisible();
  await expect(page).toHaveURL(/#chart\/KO$/);
  state.down = ['V'];
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(summary(page)).toContainText('KO');
  await expect(page.getByText(/could not be charted/)).toHaveCount(0);

  // With a chart still showing, the address goes back to that one.
  await pick(page, 'V');
  await expect(
    page.getByText(/V could not be charted.*unchanged/),
  ).toBeVisible();
  await expect(page).toHaveURL(/#chart\/KO$/);
  await expect(summary(page)).toContainText('KO');
});

for (const [hash, label, card] of [
  ['monthly', 'Load monthly returns', 'seasonality-card'],
  ['quant', 'Load analysis', 'quant-risk'],
] as const)
  test(`the ${hash} page keeps its stock and years in its address`, async ({
    page,
  }) => {
    const state = await relay(page);
    const stock = () => symbols(state).filter((symbol) => symbol !== 'SPY');
    await page.goto('/');
    await page.goto(`/#${hash}/KO/10y`);
    await expect(page.getByTestId(card)).toBeVisible();
    await expect(page.getByLabel('History length')).toHaveValue('10');
    const { from, to } = state.histories[0]!;
    expect(
      Math.round((Date.parse(to) - Date.parse(from)) / (365.25 * 86_400_000)),
    ).toBe(10);

    // Choosing another stock here is one Back away from the first.
    await page.getByRole('textbox', { name: /^Search stock/ }).fill('PEP');
    await page.getByRole('button', { name: /^PEP · / }).click();
    await page.getByRole('button', { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`#${hash}/PEP/10y$`));
    await expect(page).toHaveTitle(/^PEP · /);
    expect(stock()).toEqual(['KO', 'PEP']);
    await page.reload();
    await expect(page.getByTestId(card)).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: /^Search stock/ }),
    ).toHaveValue('PEP');
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`#${hash}/KO/10y$`));
    await expect(
      page.getByRole('textbox', { name: /^Search stock/ }),
    ).toHaveValue('KO');
    await expect(page.getByTestId(card)).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole('heading', { name: 'Chart any stock in seconds.' }),
    ).toBeVisible();
  });

test('a checked pair has an address and is still there after leaving', async ({
  page,
}) => {
  const state = await relay(page);
  const verdict = page.getByTestId('pair-verdict');
  await page.goto('/#pairs/KO/PEP/1y');
  await expect(verdict).toContainText('KO against PEP');
  await expect(page).toHaveTitle('KO and PEP · Pair check · FlipChart');
  await expect(page.getByLabel('Country')).toHaveValue('us');
  await expect(
    page.getByRole('button', { name: '1 year', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'V · MA' }).click();
  await expect(verdict).toContainText('V against MA');
  await expect(page).toHaveURL(/#pairs\/V\/MA\/1y$/);
  const requested = state.histories.length;
  expect(requested).toBe(4);
  await page.goBack();
  await expect(verdict).toContainText('KO against PEP');
  // Leaving the page and returning by its tab brings the pair back.
  await page.getByRole('link', { name: 'Sector rotation' }).click();
  await page.getByRole('link', { name: 'Correlation', exact: true }).click();
  await page.getByRole('link', { name: 'Pair check' }).click();
  await expect(verdict).toContainText('KO against PEP');
  expect(state.histories).toHaveLength(requested);
});

test('saved stocks are links, so they open side by side in new tabs', async ({
  page,
  context,
}) => {
  await relay(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Start with four examples/ }).click();
  const board = page.getByRole('region', { name: 'Your stocks' });
  await expect(board.locator('.stock-price')).toHaveCount(4);
  const card = board.getByRole('link', { name: /^Chart .*\(AAPL\)$/ });
  await expect(card).toHaveAttribute('href', '#chart/AAPL');
  const [opened] = await Promise.all([
    context.waitForEvent('page'),
    card.click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await expect(summary(opened)).toContainText('AAPL');
  // The page it was opened from has not moved.
  await expect(board).toBeVisible();
  await expect(page).not.toHaveURL(/#chart/);
});

test('an import and the demo keep their place in the history', async ({
  page,
}) => {
  await relay(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Try Demo/ }).click();
  await expect(summary(page)).toContainText('FLIP');
  await expect(page).not.toHaveURL(/#/);
  await chart(page, 'KO');
  await page.goBack();
  await expect(summary(page)).toContainText('FLIP');
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Chart any stock in seconds.' }),
  ).toBeVisible();
});
