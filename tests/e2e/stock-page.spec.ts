import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { yahooUsHistory } from '../fixtures/yahoo-finance';
test.use({ serviceWorkers: 'block' });

const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Charts Apple from the home page and records every history request. */
async function chartApple(page: Page) {
  const requests: URL[] = [];
  await page.route('**/api/yahoo/history?*', (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    return route.fulfill({
      json: yahooUsHistory(url.searchParams.get('symbol')!),
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Chart Apple (AAPL)' }).click();
  await expect(
    page.getByTestId('price-chart').locator('canvas').first(),
  ).toBeVisible();
  return requests;
}

for (const width of [375, 820, 1440])
  test(`the chart page reads a stock at a glance at ${width}px`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: /Try Demo/ }).click();
    await expect(
      page.getByTestId('price-chart').locator('canvas').first(),
    ).toBeVisible();

    // One header: the price, its 52-week range and the returns that led here.
    const returns = page.getByRole('region', { name: 'Returns by period' });
    await expect(returns.getByRole('listitem')).toHaveCount(6);
    for (const item of await returns.getByRole('listitem').allInnerTexts())
      expect(item).toMatch(/^(1W|1M|3M|6M|YTD|1Y)\s+([+−]\d+\.\d|0\.0)%$/);
    await expect(
      page.getByRole('img', { name: /way from the 52-week low to the high/ }),
    ).toBeVisible();

    const glance = page.getByRole('region', { name: 'FLIP at a glance' });
    await expect(
      glance.getByRole('heading', { name: 'FLIP in plain English' }),
    ).toBeVisible();
    await expect(
      glance.locator('.insight-reading').getByRole('listitem'),
    ).toHaveCount(4);
    await expect(glance).toContainText('not a forecast or advice');

    const boxes = await page.evaluate(() =>
      ['.chart-panel', '.stock-insights', '.readout-rail'].map((name) => {
        const box = document.querySelector(name)!.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, left: box.left };
      }),
    );
    const [chart, insights, rail] = boxes;
    expect(insights!.top).toBeGreaterThanOrEqual(chart!.bottom);
    if (width > 900) {
      // It fills the space beside the readout instead of pushing it down.
      expect(insights!.left).toBe(chart!.left);
      expect(rail!.top).toBe(chart!.top);
      expect(insights!.top).toBeLessThan(rail!.bottom);
      const toolbar = await page.locator('.reference-toolbar').boundingBox();
      expect(toolbar!.height).toBeLessThan(70);
    } else expect(rail!.top).toBeGreaterThanOrEqual(insights!.bottom);
    expect(await noOverflow(page)).toBe(true);

    // The reading describes daily closes, whatever the chart's interval is.
    const reading = await glance.innerText();
    const spans = await returns.innerText();
    await page.getByRole('button', { name: 'Weekly interval' }).click();
    await expect(
      page.getByRole('region', { name: 'Dataset summary' }),
    ).toContainText('Previous-bar change');
    expect(await glance.innerText()).toBe(reading);
    expect(await returns.innerText()).toBe(spans);
    expect(errors).toEqual([]);
  });

test('opens the charted stock on Quant analysis and Monthly returns in one click', async ({
  page,
}) => {
  const requests = await chartApple(page);
  const symbols = () => requests.map((url) => url.searchParams.get('symbol'));
  expect(symbols()).toEqual(['AAPL']);
  const glance = page.getByRole('region', { name: 'AAPL at a glance' });

  /** A signed figure such as −3.4% as a number. */
  const signed = (text: string) =>
    Number(text.match(/[+−]\d+\.\d+/)![0].replace('−', '-'));
  const card = signed(await glance.getByText(/^1 day in/).innerText());
  await glance.getByRole('button', { name: 'Open Quant analysis' }).click();
  await expect(page).toHaveURL(/#quant\/AAPL\/3y$/);
  await expect(page.locator('.quant-subject')).toContainText('AAPL');
  // The card and the page it opens agree.
  const actual = await page
    .getByTestId('quant-risk')
    .locator('.quant-figure')
    .innerText();
  expect(Math.abs(signed(actual) - card)).toBeLessThan(0.051);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  // Only the index was requested; the stock's prices came with it.
  await expect.poll(() => new Set(symbols()).size).toBe(2);
  expect(symbols().filter((symbol) => symbol === 'AAPL')).toHaveLength(1);

  // The stock is already chosen, so a longer history is one click.
  await expect(page.locator('.stock-picker').getByLabel('Country')).toHaveValue(
    'us',
  );
  await expect(page.getByLabel('Search stock for quant analysis')).toHaveValue(
    'AAPL',
  );
  await page.getByLabel('History length').selectOption('10');
  await page.getByRole('button', { name: 'Load analysis' }).click();
  await expect
    .poll(() => symbols().filter((symbol) => symbol === 'AAPL').length)
    .toBe(2);

  await page.getByRole('button', { name: 'Back to chart' }).click();
  await glance.getByRole('button', { name: 'Open Monthly returns' }).click();
  await expect(page).toHaveURL(/#monthly\/AAPL\/3y$/);
  await expect(page.getByTestId('seasonality-card')).toContainText(
    'AAPL · Monthly returns',
  );
  expect(await noOverflow(page)).toBe(true);
});

test('keeps where the data came from one click away', async ({ page }) => {
  await chartApple(page);
  const line = page.locator('.data-line');
  await expect(line.locator('summary')).toContainText('Yahoo Finance');
  const detail = line.getByText(/exchange delay are not verified/);
  await expect(detail).toBeHidden();
  await line.locator('summary').click();
  await expect(detail).toBeVisible();
  // Nothing sits between the header and the chart but that line.
  await expect(page.locator('.workspace-view .notice')).toHaveCount(0);
});

for (const [theme, id] of [
  ['Ocean Blue', 'ocean-blue'],
  ['Midnight Clay', 'midnight-clay'],
  ['Frosted Mono', 'frosted-mono'],
] as const)
  test(`the price panel stays readable in ${theme}`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Try Demo/ }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('radio', { name: theme, exact: true }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', id);
    const lightness = await page.evaluate(() =>
      ['.quote-name', '.quote-price > strong', '.quote-pill'].map((name) => {
        const color = getComputedStyle(document.querySelector(name)!).color;
        const [r, g, b] = color.match(/\d+/g)!.map(Number);
        return (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255;
      }),
    );
    // These panels are dark, so the text on them must be light.
    for (const value of lightness) expect(value).toBeGreaterThan(0.55);
    // The home page's headline is not shown over the chart.
    const heading = await page.locator('.workspace-heading').boundingBox();
    expect(heading?.height ?? 0).toBe(0);
  });
