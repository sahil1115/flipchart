import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

// Built the way the GitHub Pages workflow builds it.
execFileSync(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-subpath'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      FLIPCHART_BASE: '/flipchart/',
      VITE_HOSTED_PREVIEW: 'true',
    },
  },
);
const root = resolve('dist-subpath');
let revision = 0;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:4174');
  if (url.pathname === '/__verification-bump') {
    revision++;
    res.end('ok');
    return;
  }
  if (!url.pathname.startsWith('/flipchart/')) {
    res.writeHead(404);
    res.end();
    return;
  }
  const file = resolve(
    root,
    decodeURIComponent(url.pathname.slice('/flipchart/'.length)) ||
      'index.html',
  );
  if (!file.startsWith(root + sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    let body = await readFile(file);
    if (file.endsWith('sw.js'))
      body = Buffer.concat([
        body,
        Buffer.from(`\n// verification revision ${revision}\n`),
      ]);
    const mime =
      {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.webmanifest': 'application/manifest+json',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
      }[extname(file)] ?? 'text/plain';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(4174, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(
    process.env.FLIPCHART_BROWSER_PATH
      ? { executablePath: process.env.FLIPCHART_BROWSER_PATH }
      : {},
  );
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:4174/flipchart/');
  // The hosted copy says it is a preview with generated sample prices, and
  // that real prices need a local run.
  const preview = page.getByRole('note');
  await expect(preview).toContainText('This is just a preview.');
  await expect(preview).toContainText(
    'Every page works, on generated sample prices instead of real market data.',
  );
  // The hero's live chart is Apple on sample prices, made in the browser.
  const hero = page.locator('.hero-chart');
  await expect(hero).toContainText('Apple Inc. (sample prices)');
  await expect(hero.locator('.hero-candles > g')).toHaveCount(126);
  await expect(
    preview.getByRole('link', { name: 'Run FlipChart locally' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/sahil1115/flipchart#run-locally',
  );
  await page.getByRole('button', { name: /Import CSV/ }).click();
  const rows = Array.from(
    { length: 250 },
    (_, i) =>
      `${new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10)},10,12,9,11,100`,
  );
  await page.getByLabel('CSV file').setInputFiles({
    name: 'update-preservation.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('date,open,high,low,close,volume\n' + rows.join('\n')),
  });
  await page.getByLabel('Listing symbol', { exact: true }).fill('UPDATE');
  await page.getByLabel('Currency', { exact: true }).fill('USD');
  await page.getByLabel('Exchange timezone', { exact: true }).fill('UTC');
  await page
    .getByRole('button', { name: 'Validate data', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Load imported data', exact: true })
    .click();
  await page.getByText('Calculation parameters', { exact: true }).click();
  await page.getByLabel('RSI period', { exact: true }).fill('7');
  await page
    .getByRole('button', { name: 'Apply parameters', exact: true })
    .click();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const registration = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    return r.scope;
  });
  assert.equal(registration, 'http://127.0.0.1:4174/flipchart/');
  const manifest = await page.evaluate(
    async () =>
      await (
        await fetch(new URL('manifest.webmanifest', location.href))
      ).json(),
  );
  assert.equal(manifest.start_url, './');
  await context.addInitScript(() =>
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => false,
    }),
  );
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('article', { name: 'RSI 7', exact: true }).waitFor();
  assert.match(await page.locator('body').innerText(), /Offline/);
  const blocked = await page.evaluate(
    async () =>
      await fetch(new URL('index.html', location.href), {
        cache: 'no-store',
        headers: { Authorization: 'fixture-only' },
      })
        .then(() => false)
        .catch(() => true),
  );
  assert.equal(blocked, true);
  const queryBlocked = await page.evaluate(
    async () =>
      await fetch(new URL('index.html?apikey=fixture-only', location.href))
        .then(() => false)
        .catch(() => true),
  );
  assert.equal(queryBlocked, true);
  await context.setOffline(false);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => true,
    });
    window.dispatchEvent(new Event('online'));
  });
  await page.request.get('http://127.0.0.1:4174/__verification-bump');
  await page.evaluate(
    async () => await (await navigator.serviceWorker.ready).update(),
  );
  await page
    .getByRole('button', { name: 'Update and reload', exact: true })
    .waitFor();
  // A waiting update must not replace the active worker before the explicit action.
  assert.equal(
    await page.evaluate(
      async () =>
        (await navigator.serviceWorker.getRegistration()).waiting?.state,
    ),
    'installed',
  );
  await page.getByRole('button', { name: 'Later', exact: true }).click();
  await page.reload();
  await page
    .getByRole('button', { name: 'Update and reload', exact: true })
    .waitFor();
  await page
    .getByRole('button', { name: 'Update and reload', exact: true })
    .click();
  await page.getByRole('article', { name: 'RSI 7', exact: true }).waitFor();
  await page.waitForFunction(
    async () => !(await navigator.serviceWorker.getRegistration()).waiting,
  );
  await expect(
    page.getByRole('region', { name: 'Dataset summary' }),
  ).toContainText('UPDATE');
  await expect(
    page.getByRole('region', { name: 'Price workspace' }),
  ).toContainText('Imported daily candles');
  const keys = await page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys())
        urls.push(request.url);
    return urls;
  });
  assert(keys.length > 0);
  assert(
    keys.every(
      (url) =>
        url.startsWith('http://127.0.0.1:4174/flipchart/') &&
        !url.includes('apikey') &&
        !url.includes('fixture-only'),
    ),
  );
  // Static hosting has no relay: the Yahoo pages run on the preview's sample
  // prices, answered in the browser, and say so. A fresh context, since the
  // one above still reports itself offline on every load.
  const online = await (await browser.newContext()).newPage();
  online.on('pageerror', (error) => errors.push(error.message));
  const relayRequests = [];
  online.on('request', (request) => {
    if (request.url().includes('/api/')) relayRequests.push(request.url());
  });
  // Each home-page card opens its page with the default example already
  // loaded, so nothing waits on an empty form.
  await online.goto('http://127.0.0.1:4174/flipchart/');
  const card = async (question) => {
    await online.getByRole('link', { name: 'Chart', exact: true }).click();
    await online.getByRole('link', { name: question }).click();
  };
  await card('Which stocks move together?');
  await expect(online).toHaveURL(/#correlation$/);
  await expect(
    online.getByText('SAMPLE DATA · GENERATED PRICES'),
  ).toBeVisible();
  await expect(online.getByTestId('heatmap-card')).toContainText(
    'Data: Sample prices, not real market data (FlipChart preview)',
  );
  await expect(online.locator('.heatmap tbody tr')).toHaveCount(10);
  await card('Do these two move as a pair?');
  // The example it opens with is in the address, so it can be shared.
  await expect(online).toHaveURL(/#pairs\/HDFCBANK\.NS\/ICICIBANK\.NS\/2y$/);
  await expect(online.getByTestId('pair-verdict')).toContainText(
    'HDFCBANK against ICICIBANK',
  );
  await expect(online.getByTestId('quant-pair-gap')).toBeVisible();
  await card('Which sectors are leading?');
  await expect(online.locator('.rotation-chart')).toBeVisible();
  await card('Who gained the most?');
  await expect(online.locator('.performance-chart-host')).toBeVisible();
  await card('Which months tend to be strong?');
  await expect(
    online.getByText('AAPL · Monthly returns').first(),
  ).toBeVisible();
  await card('How risky is it?');
  await expect(online.getByText(/^Loaded [\d,]+ daily bars/)).toBeVisible();
  await expect(
    online.getByRole('article', { name: 'AAPL against S&P 500 (SPY)' }),
  ).toBeVisible();
  await expect(
    online.getByText('Apple Inc. (sample prices)').first(),
  ).toBeVisible();
  // The stop and target tester runs on the sample highs and lows too.
  await expect(
    online.getByTestId('quant-stops').getByTestId('quant-stop-hit'),
  ).toContainText('against 33.3% to break even');
  // A sample stock from another market replaces the example.
  await online
    .getByRole('group', { name: 'Sample stocks' })
    .getByRole('button', { name: 'Reliance', exact: true })
    .click();
  await expect(
    online.getByRole('article', { name: /^RELIANCE\.NS against/ }),
  ).toBeVisible();
  // The header's quick search charts a sample stock from any page.
  await online.getByRole('button', { name: 'Search stocks' }).click();
  const quick = online.getByRole('combobox', {
    name: 'Quick chart: search stocks',
  });
  await quick.pressSequentially('toyota');
  await expect(
    online
      .getByRole('listbox', { name: 'Matching stocks' })
      .getByRole('option')
      .first(),
  ).toContainText('Toyota Motor Corporation (sample prices)');
  await quick.press('Enter');
  await expect(online).toHaveURL(/#chart\/7203\.T$/);
  await expect(
    online.getByRole('region', { name: 'Dataset summary' }),
  ).toContainText('7203.T');
  // So do the home page's popular stocks.
  await online.getByRole('link', { name: 'FlipChart home' }).click();
  await online.getByRole('button', { name: 'Chart Apple (AAPL)' }).click();
  await expect(
    online.getByRole('region', { name: 'Dataset summary' }),
  ).toContainText('Apple Inc. (sample prices)');
  // Saved stocks open the home page with sample prices, and keep after a reload.
  await online.getByRole('link', { name: 'FlipChart home' }).click();
  await online
    .getByRole('button', { name: /Start with four examples/ })
    .click();
  const board = online.getByRole('region', { name: 'Your stocks' });
  await expect(board.locator('.stock-price')).toHaveCount(4);
  await expect(board).toContainText(
    'Sample prices, generated for this preview',
  );
  await online.reload();
  await expect(board.locator('.stock-price')).toHaveCount(4);
  await expect(online.locator('h1')).toContainText(/your (4 )?stocks/);
  // They compare on the Performance page from the same sample prices.
  await board.getByRole('button', { name: /Compare performance/ }).click();
  await expect(
    online.getByTestId('performance-table').locator('tbody tr'),
  ).toHaveCount(5);
  await expect(online.getByTestId('performance-card')).toContainText(
    'each in its own currency',
  );
  // A shared link opens on its stock, on sample prices and without a sample
  // stock taking its place, and Back leaves no trap behind.
  const shared = await (await browser.newContext()).newPage();
  shared.on('pageerror', (error) => errors.push(error.message));
  await shared.goto('http://127.0.0.1:4174/flipchart/');
  await shared.goto('http://127.0.0.1:4174/flipchart/#quant/HSBA.L/10y');
  await expect(
    shared.getByRole('article', { name: /^HSBA\.L against/ }),
  ).toBeVisible();
  await expect(shared).toHaveTitle('HSBA.L · Quant analysis · FlipChart');
  await shared.reload();
  await expect(
    shared.getByRole('article', { name: /^HSBA\.L against/ }),
  ).toBeVisible();
  await shared.goBack();
  await expect(
    shared.getByRole('heading', { name: 'Chart any stock in seconds.' }),
  ).toBeVisible();
  await shared.getByRole('link', { name: 'How risky is it?' }).click();
  await expect(shared).toHaveURL(/#quant\/HSBA\.L\/10y$/);
  await online.goto('http://127.0.0.1:4174/flipchart/');
  // The hero's button opens the full Apple chart, still on sample prices.
  await online
    .locator('.hero-chart')
    .getByRole('button', { name: /Open the full Apple chart/ })
    .click();
  await expect(
    online.getByRole('region', { name: 'Dataset summary' }),
  ).toContainText('AAPL');
  assert.deepEqual(relayRequests, []);
  assert.deepEqual(errors, []);
  console.log(
    'Subpath static host, offline reopen, authenticated/query bypass, controlled waiting update, retained dataset/parameters, the home gallery sample-price Yahoo pages and the quick search: passed.',
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
