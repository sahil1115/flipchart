import { expect, test } from '@playwright/test';
import {
  yahooPlaceHistory,
  yahooSearch,
  yahooUsHistory,
} from '../fixtures/yahoo-finance';
test.use({ serviceWorkers: 'block' });

const india = {
  currency: 'INR',
  exchangeName: 'NSI',
  zone: 'Asia/Kolkata',
  utcHour: 4,
};

for (const width of [375, 1440]) {
  test(`charts any stock from the home and header search in one step at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const searches: string[] = [];
    const histories: string[] = [];
    await page.route('**/api/yahoo/search?*', (route) => {
      const q = new URL(route.request().url()).searchParams.get('q') ?? '';
      searches.push(q);
      return route.fulfill({
        json: yahooSearch(
          { symbol: 'HSBC', exchange: 'NYQ', name: 'HSBC Holdings plc' },
          { symbol: '0005.HK', exchange: 'HKG', name: 'HSBC Holdings plc' },
          { symbol: 'HSBA.L', exchange: 'LSE', name: 'HSBC Holdings plc' },
          { symbol: 'AAPL', exchange: 'NMS', name: 'Apple Inc.' },
        ),
      });
    });
    await page.route('**/api/yahoo/history?*', (route) => {
      const symbol = new URL(route.request().url()).searchParams.get('symbol')!;
      histories.push(symbol);
      return route.fulfill({
        json:
          symbol === 'RELIANCE.NS'
            ? yahooPlaceHistory(symbol, india)
            : yahooUsHistory(symbol),
      });
    });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Chart any stock in seconds.' }),
    ).toBeVisible();
    // A popular stock charts with one click.
    await page
      .getByRole('button', { name: 'Chart Reliance (RELIANCE.NS)' })
      .click();
    const chart = page.getByTestId('price-chart');
    await expect(chart.locator('canvas').first()).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Dataset summary' }),
    ).toContainText('RELIANCE.NS');
    expect(histories).toEqual(['RELIANCE.NS']);
    expect(searches).toEqual([]);
    // The header search lists every market's matches; Enter charts one.
    if (width < 761)
      await page.getByRole('button', { name: 'Search stocks' }).click();
    else await page.keyboard.press('/');
    const header = page.getByRole('combobox', {
      name: 'Quick chart: search stocks',
    });
    await expect(header).toBeFocused();
    await header.pressSequentially('hsbc');
    const options = page
      .getByRole('listbox', { name: 'Matching stocks' })
      .getByRole('option');
    await expect(options).toHaveCount(4);
    await expect(options.nth(1)).toContainText('HKEX · Hong Kong');
    await expect(options.nth(2)).toContainText('LSE · UK');
    await header.press('ArrowDown');
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
    await header.press('ArrowUp');
    await header.press('Escape');
    await expect(options).toHaveCount(0);
    await header.press('ArrowDown');
    await options.filter({ hasText: 'Apple Inc.' }).click();
    await expect(
      page.getByRole('region', { name: 'Dataset summary' }),
    ).toContainText('AAPL');
    await expect(
      page.getByRole('button', { name: 'Data source: Yahoo Finance · AAPL' }),
    ).toBeVisible();
    expect(histories).toEqual(['RELIANCE.NS', 'AAPL']);
    expect(searches.every((q) => 'hsbc'.startsWith(q))).toBe(true);
    // The analysis pages keep the search.
    await page.getByRole('link', { name: 'Quant analysis' }).click();
    if (width < 761)
      await expect(
        page.getByRole('button', { name: 'Search stocks' }),
      ).toBeVisible();
    else await expect(header).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
