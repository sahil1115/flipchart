vi.mock('virtual:pwa-register', () => ({ registerSW: () => async () => {} }));
// @vitest-environment jsdom
import {
  fireEvent,
  render,
  screen,
  cleanup,
  act,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { App } from './App';
import { ErrorBoundary } from './ErrorBoundary';
import { createDemoDataset } from '../demo/dataset';
import { DatasetRepository } from '../storage/datasets';
import { fixtureDataset } from '../../tests/fixtures/dataset';
import {
  yahooHistory,
  yahooSearch,
  yahooUsHistory,
} from '../../tests/fixtures/yahoo-finance';
import { YahooFinanceProvider } from '../providers/yahoo-finance';
function repository() {
  return new DatasetRepository({
    read: async () => null,
    write: async () => {},
  });
}
vi.mock('../charts/SplitChart', () => ({
  SplitChart: () => <div>Chart ready</div>,
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  history.replaceState(null, '', location.pathname);
});
it('switches and restores themes without dropping the active dataset', async () => {
  const view = render(
    <App
      repository={repository()}
      demoLoader={async () => createDemoDataset('2026-10-09T00:00:00Z')}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Try Demo/ }));
  expect(await screen.findByText('Chart ready')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Soft Clay' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'soft-clay');
  expect(screen.getByText('Chart ready')).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: 'Midnight Clay' }));
  expect(document.documentElement.style.colorScheme).toBe('dark');
  fireEvent.click(screen.getByRole('radio', { name: 'Frosted Mono' }));
  expect(document.documentElement).toHaveAttribute(
    'data-theme',
    'frosted-mono',
  );
  expect(screen.getByText('Chart ready')).toBeVisible();
  view.unmount();
  render(<App repository={repository()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.getByRole('radio', { name: 'Frosted Mono' })).toBeChecked();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Settings/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset Preferences' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'glass-light');
  expect(document.documentElement.style.colorScheme).toBe('light');
  expect(
    document.documentElement.style.getPropertyValue('--inset-shadow'),
  ).toBe('none');
});
it('shows explicit initial, loading and empty states', async () => {
  const dataset = createDemoDataset('2026-10-09T00:00:00Z');
  let finish: (value: typeof dataset) => void = () => {};
  render(
    <App
      repository={repository()}
      demoLoader={() =>
        new Promise((resolve) => {
          finish = resolve;
        })
      }
    />,
  );
  expect(screen.getByRole('button', { name: /Try Demo/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Try Demo/ }));
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  finish({
    ...dataset,
    candles: [],
    metadata: { ...dataset.metadata, coverage: null, latestCandleTime: null },
  });
  expect(await screen.findByText('No candles available')).toBeVisible();
});
it('handles a failed load and lets the user retry', async () => {
  const loader = vi
    .fn()
    .mockRejectedValueOnce(new Error('fixture failure'))
    .mockResolvedValueOnce(createDemoDataset('2026-10-09T00:00:00Z'));
  render(<App demoLoader={loader} repository={repository()} />);
  fireEvent.click(screen.getByRole('button', { name: /Try Demo/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load the demo',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Chart ready')).toBeVisible();
  expect(loader).toHaveBeenCalledTimes(2);
});
it('provides an unexpected render error recovery screen', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  function Broken() {
    throw new Error('render fixture');
    return null;
  }
  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Something unexpected happened',
  );
  expect(
    screen.getByRole('button', { name: 'Reload FlipChart' }),
  ).toBeVisible();
  log.mockRestore();
});
it('restores the selected import but a slow restore cannot overwrite a new user selection', async () => {
  const saved = fixtureDataset();
  const store = new DatasetRepository({
    read: async () => ({
      version: 1,
      datasets: [saved],
      selectedId: saved.metadata.id,
    }),
    write: async () => {},
  });
  const view = render(<App repository={store} />);
  expect(await screen.findByText('Chart ready')).toBeVisible();
  expect(
    screen.getByRole('region', { name: 'Dataset summary' }),
  ).toHaveTextContent('FIXTURE');
  view.unmount();
  let finish: (value: unknown) => void = () => {};
  const slow = new DatasetRepository({
    read: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    write: async () => {},
  });
  render(
    <App
      repository={slow}
      demoLoader={async () => createDemoDataset('2026-10-09T00:00:00Z')}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Try Demo/ }));
  expect(await screen.findByText('Chart ready')).toBeVisible();
  await act(async () => {
    finish({ version: 1, datasets: [saved], selectedId: saved.metadata.id });
  });
  expect(
    screen.getByRole('region', { name: 'Dataset summary' }),
  ).toHaveTextContent('FLIP');
});
it('opens each analysis page from the home gallery without fetching', () => {
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const fetcher = vi.spyOn(globalThis, 'fetch');
  try {
    render(<App repository={repository()} />);
    const gallery = screen.getByRole('region', {
      name: 'Six more ways to read a market',
    });
    expect(
      within(gallery)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '#correlation',
      '#pairs',
      '#rotation',
      '#performance',
      '#monthly',
      '#quant',
    ]);
    fireEvent.click(
      screen.getByRole('link', { name: 'Which stocks move together?' }),
    );
    expect(location.hash).toBe('#correlation');
    expect(
      screen.getByRole('heading', { name: 'Correlation heatmap' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Correlation' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The card is hidden now, so focus and scroll move to the page's top.
    expect(document.getElementById('workspace')).toHaveFocus();
    expect(scroll).toHaveBeenCalledWith({ top: 0 });
    // Only the hosted preview loads an example by itself.
    expect(
      screen.getByText(/Data is fetched only when you choose Load/),
    ).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
    fetcher.mockRestore();
    history.replaceState(null, '', location.pathname);
  }
});

it('charts a stock from the quick search in one step and keeps the chart when one fails', async () => {
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const requests: string[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    requests.push(`${url.pathname} ${url.search}`);
    if (url.pathname.endsWith('/search'))
      return Response.json(
        url.searchParams.get('q') === 'fixture'
          ? yahooSearch({
              symbol: 'FIXTURE.NS',
              exchange: 'NSI',
              name: 'Fictional NSE Company',
            })
          : yahooSearch({ symbol: 'LIMIT', exchange: 'NYQ', name: 'Limited' }),
      );
    return url.searchParams.get('symbol') === 'FIXTURE.NS'
      ? Response.json(yahooHistory())
      : Response.json({ error: 'limited' }, { status: 429 });
  });
  try {
    render(
      <App
        repository={repository()}
        provider={new YahooFinanceProvider(fetcher)}
      />,
    );
    const hero = screen.getByRole('combobox', {
      name: 'Search a stock to chart',
    });
    expect(
      screen.getByRole('group', { name: 'Popular stocks' }),
    ).toHaveTextContent('Reliance');
    fireEvent.focus(hero);
    fireEvent.change(hero, { target: { value: 'fixture' } });
    expect(
      await screen.findByRole('option', { name: /FIXTURE\.NS/ }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(requests).toEqual(['/api/yahoo/search ?q=fixture']);
    // Enter charts the highlighted match: no drawer, key or Load button.
    fireEvent.keyDown(hero, { key: 'Enter' });
    expect(await screen.findByText('Chart ready')).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Data source: Yahoo Finance · FIXTURE.NS',
      }),
    ).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatch(/^\/api\/yahoo\/history \?symbol=FIXTURE\.NS/);
    // The / key focuses the header search from anywhere but a text field.
    fireEvent.keyDown(document.body, { key: '/' });
    const header = screen.getByRole('combobox', {
      name: 'Quick chart: search stocks',
    });
    expect(header).toHaveFocus();
    fireEvent.change(header, { target: { value: 'limit' } });
    await screen.findByRole('option', { name: /LIMIT/ });
    fireEvent.keyDown(header, { key: 'Enter' });
    expect(
      await screen.findByText(/LIMIT could not be charted/),
    ).toHaveTextContent('Your current chart is unchanged.');
    expect(screen.getByText('Chart ready')).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Data source: Yahoo Finance · FIXTURE.NS',
      }),
    ).toBeVisible();
  } finally {
    scroll.mockRestore();
  }
});

describe('addresses', () => {
  /** Answers history for any US stock; `down` makes it refuse. */
  function relay() {
    const state = { requests: [] as string[], down: false };
    const provider = new YahooFinanceProvider(
      vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input), 'http://localhost');
        const symbol = url.searchParams.get('symbol')!;
        state.requests.push(symbol);
        return state.down
          ? Response.json({}, { status: 429 })
          : Response.json(yahooUsHistory(symbol));
      }),
    );
    return { state, provider };
  }
  /** Generous, as a busy machine renders the whole app slowly. */
  const patience = { timeout: 5000 };
  const shown = (symbol: string) =>
    screen.findByRole(
      'button',
      { name: `Data source: Yahoo Finance · ${symbol}` },
      patience,
    );
  /** Browser history moves in its own task in jsdom. */
  const move = async (by: number) => {
    await act(async () => {
      const moved = new Promise((resolve) =>
        window.addEventListener('popstate', resolve, { once: true }),
      );
      history.go(by);
      await moved;
    });
  };
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens on the stock in the address, and Back returns to the one before', async () => {
    history.replaceState(null, '', '#chart/aapl');
    const { state, provider } = relay();
    render(<App repository={repository()} provider={provider} />);
    // It is on its way from the first paint: the home page never shows.
    expect(screen.getByText('Charting AAPL…')).toBeVisible();
    await shown('AAPL');
    expect(location.hash).toBe('#chart/AAPL');
    expect(document.title).toBe('AAPL chart · FlipChart');
    expect(state.requests).toEqual(['AAPL']);

    const header = screen.getByRole('combobox', {
      name: 'Quick chart: search stocks',
    });
    fireEvent.focus(header);
    fireEvent.change(header, { target: { value: 'KO' } });
    // The fixture's search answer is not a search result, so the typed
    // symbol itself is offered.
    fireEvent.click(
      await screen.findByRole('option', { name: /KO/ }, patience),
    );
    await shown('KO');
    expect(location.hash).toBe('#chart/KO');
    await move(-1);
    await shown('AAPL');
    expect(location.hash).toBe('#chart/AAPL');
    await move(1);
    await shown('KO');
    // The brand still leads home, which is one Back away from the chart.
    fireEvent.click(screen.getByRole('link', { name: 'FlipChart home' }));
    expect(location.hash).toBe('');
    expect(
      screen.getByRole('heading', { name: 'Chart any stock in seconds.' }),
    ).toBeVisible();
    await move(-1);
    await shown('KO');
  });

  it('keeps an address that failed, offers to try again, and then charts it', async () => {
    history.replaceState(null, '', '#chart/AAPL/5y');
    const { state, provider } = relay();
    state.down = true;
    render(<App repository={repository()} provider={provider} />);
    expect(
      await screen.findByText(/AAPL could not be charted/, {}, patience),
    ).toBeVisible();
    expect(location.hash).toBe('#chart/AAPL/5y');
    state.down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await shown('AAPL');
    expect(location.hash).toBe('#chart/AAPL/5y');
    expect(screen.queryByText(/could not be charted/)).toBeNull();
  });

  it('explains an address it cannot load and asks for nothing', async () => {
    history.replaceState(null, '', '#chart/^GSPC');
    const { state, provider } = relay();
    render(<App repository={repository()} provider={provider} />);
    expect(screen.getByText(/“\^GSPC” in the address/)).toBeVisible();
    expect(
      await screen.findByRole('heading', {
        name: 'Chart any stock in seconds.',
      }),
    ).toBeVisible();
    expect(state.requests).toEqual([]);
  });

  it('goes back to an imported dataset, which has no address of its own', async () => {
    const saved = fixtureDataset();
    const store = new DatasetRepository({
      read: async () => ({
        version: 1,
        datasets: [saved],
        selectedId: saved.metadata.id,
      }),
      write: async () => {},
    });
    const { provider } = relay();
    render(<App repository={store} provider={provider} />);
    expect(
      await screen.findByRole('region', { name: 'Dataset summary' }),
    ).toHaveTextContent('FIXTURE');
    expect(location.hash).toBe('');
    fireEvent.click(screen.getByRole('link', { name: 'Correlation' }));
    await move(-1);
    expect(
      screen.getByRole('region', { name: 'Dataset summary' }),
    ).toHaveTextContent('FIXTURE');
  });

  it('does not leave a chart loading forever when another source is opened', async () => {
    history.replaceState(null, '', '#chart/AAPL');
    const provider = new YahooFinanceProvider(
      () => new Promise<Response>(() => {}),
    );
    render(<App repository={repository()} provider={provider} />);
    expect(screen.getByText('Charting AAPL…')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^Data source/ }));
    expect(screen.queryByText('Charting AAPL…')).toBeNull();
    expect(location.hash).toBe('');
  });

  it('skips to the workspace without leaving the page', () => {
    history.replaceState(null, '', '#correlation');
    render(<App repository={repository()} />);
    fireEvent.click(screen.getByRole('link', { name: 'Skip to workspace' }));
    expect(document.getElementById('workspace')).toHaveFocus();
    expect(location.hash).toBe('#correlation');
    expect(
      screen.getByRole('heading', { name: 'Correlation heatmap' }),
    ).toBeVisible();
  });
});
