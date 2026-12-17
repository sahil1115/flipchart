import { expect, test } from '@playwright/test';
import { trackViolations } from '../fixtures/csp';
test.use({ serviceWorkers: 'block' });

const noOverflow = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const width of [375, 1024, 1440])
  test(`the home page opens on a live chart that asks for nothing at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const violations = await trackViolations(page);
    const relay: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/')) relay.push(request.url());
    });
    await page.goto('/');
    // One title: the hero's.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Chart any stock in seconds.',
    );
    const hero = page.locator('.hero-chart');
    await expect(hero).toContainText('FlipChart Demo');
    // The search's button is never greyed out; empty, it puts you in the box.
    const go = page.getByRole('button', { name: 'Chart it' });
    await expect(go).toBeEnabled();
    await go.click();
    await expect(
      page.getByRole('combobox', { name: 'Search a stock to chart' }),
    ).toBeFocused();

    // Six months of daily candles with a 20-day average and volume.
    const plot = hero.getByRole('img');
    await expect(plot).toHaveAttribute(
      'aria-label',
      /^FlipChart Demo, daily candles for 6M: .+ to .+, [+−]?\d+\.\d%\.$/,
    );
    await expect(hero.locator('.hero-candles > g')).toHaveCount(126);
    await expect(hero.locator('.hero-average')).toHaveCount(1);
    await hero.getByRole('button', { name: '1Y' }).click();
    await expect(hero.locator('.hero-candles > g')).toHaveCount(252);
    await expect(hero.getByRole('button', { name: '1Y' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Hovering reads out that day.
    const readout = hero.locator('.hero-readout');
    const latest = await readout.innerText();
    const box = (await plot.boundingBox())!;
    await plot.hover({ position: { x: box.width * 0.3, y: box.height / 2 } });
    await expect(readout).not.toHaveText(latest);
    await expect(readout).toContainText(/O [\d.]+ · H [\d.]+ · L [\d.]+ · C/);
    expect(await noOverflow(page)).toBe(true);
    // Nothing is fetched: the preview is the bundled demo.
    expect(relay).toEqual([]);

    // The readout changes with every day, but the button beside it never
    // moves, so it can be clicked straight from the chart.
    const open = hero.getByRole('button', { name: /Open the full demo chart/ });
    const place = () =>
      open.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return [Math.round(rect.x), Math.round(rect.y + scrollY)];
      });
    const resting = await place();
    for (const share of [0.05, 0.5, 0.95]) {
      await plot.hover({
        position: { x: box.width * share, y: box.height / 2 },
      });
      expect(await place()).toEqual(resting);
    }
    await page.mouse.move(0, 0);
    expect(await place()).toEqual(resting);

    // One click opens the full chart.
    await open.click();
    await expect(
      page.getByRole('region', { name: 'Dataset summary' }),
    ).toContainText('FLIP');
    await expect(
      page.getByTestId('price-chart').locator('canvas').first(),
    ).toBeVisible();
    expect(relay).toEqual([]);
    expect(await violations()).toEqual([]);
  });

test('other ways to start sit under the search', async ({ page }) => {
  await page.goto('/');
  const ways = page.getByRole('group', { name: 'Other ways to start' });
  await expect(ways.getByRole('button')).toHaveText([
    /Try Demo/,
    /Import CSV/,
    /Connect Provider/,
  ]);
  await ways.getByRole('button', { name: /Import CSV/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Bring your own daily data' }),
  ).toBeVisible();
});

test('the chart does not animate when motion is reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const svg = page.locator('.hero-chart-plot svg');
  await expect(svg).toBeVisible();
  expect(
    await svg.evaluate((element) => getComputedStyle(element).animationName),
  ).toBe('none');
});
