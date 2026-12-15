import { describe, expect, it, vi } from 'vitest';
import type { Dataset, Listing } from '../data/types';
import { ProviderError } from '../providers/types';
import { digest, freshFor, QuoteStore, thin } from './quotes';

const listing = (symbol: string): Listing => ({
  id: `live:yahoo-finance:${symbol}`,
  symbol,
  name: `${symbol} Ltd`,
  exchange: 'NSE',
  mic: null,
  currency: 'INR',
  timezone: 'Asia/Kolkata',
});
const dataset = (
  symbol: string,
  closes: number[],
  retrievedAt = '2026-12-11T10:00:00Z',
  last = 11,
) =>
  ({
    candles: closes.map((close, index) => ({
      time: `2026-12-${String(last - closes.length + 1 + index).padStart(2, '0')}`,
      open: close,
      high: close,
      low: close,
      close,
      volume: 1,
    })),
    metadata: { listing: listing(symbol), interval: 'daily', retrievedAt },
  }) as unknown as Dataset;
const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

describe('QuoteStore', () => {
  it('loads two at a time, then reuses recent prices unless forced', async () => {
    let now = 0;
    let most = 0;
    let active = 0;
    const fetcher = vi.fn(async ({ symbol }: Listing) => {
      most = Math.max(most, ++active);
      await Promise.resolve();
      active--;
      return dataset(symbol, [1, 2]);
    });
    const store = new QuoteStore(fetcher, () => now);
    const stocks = ['A', 'B', 'C', 'D', 'E'].map(listing);
    store.request(stocks, 500);
    // Asking again while they load adds nothing.
    store.request(stocks, 500);
    expect(store.snapshot().get(stocks[4]!.id)?.status).toBe('loading');
    await settle();
    expect(most).toBe(2);
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(fetcher.mock.calls[0]).toEqual([
      stocks[0],
      500,
      expect.any(AbortSignal),
    ]);
    store.request(stocks, 500);
    expect(fetcher).toHaveBeenCalledTimes(5);
    store.request([stocks[0]!], 500, true);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(6);
    now = freshFor;
    expect(store.fresh(stocks[0]!.id)).toBeNull();
    store.request(stocks, 500);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(11);
  });

  it('stops asking after a rate limit and keeps older prices on a failure', async () => {
    let limited = false;
    const fetcher = vi.fn(async ({ symbol }: Listing) => {
      if (limited) throw new ProviderError('quota-exhausted', 'Slow down.');
      return dataset(symbol, [1, 2]);
    });
    const store = new QuoteStore(fetcher, () => 0);
    const [first, ...rest] = ['A', 'B', 'C', 'D', 'E'].map(listing);
    store.request([first!], 500);
    await settle();
    limited = true;
    store.request([first!, ...rest], 500, true);
    await settle();
    expect(fetcher.mock.calls.length).toBeLessThanOrEqual(3);
    const failed = [...store.snapshot().values()];
    expect(failed).toHaveLength(5);
    expect(failed.every((quote) => quote.message === 'Slow down.')).toBe(true);
    expect(store.snapshot().get(first!.id)?.dataset).not.toBeNull();
    // A failure is not repeated by itself, and closing the page forgets it.
    const calls = fetcher.mock.calls.length;
    store.request(rest, 500);
    expect(fetcher).toHaveBeenCalledTimes(calls);
    store.stop();
    expect(
      [...store.snapshot()].map(([id, quote]) => [id, quote.status]),
    ).toEqual([[first!.id, 'ready']]);
  });

  it('cancels on stop, ignores the late answer and can start again', async () => {
    const signals: AbortSignal[] = [];
    const answers: ((value: Dataset) => void)[] = [];
    const store = new QuoteStore((_, __, signal) => {
      signals.push(signal);
      return new Promise((resolve) => answers.push(resolve));
    });
    const stocks = ['A', 'B', 'C'].map(listing);
    store.request(stocks, 500);
    store.stop();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
    expect(store.snapshot().size).toBe(0);
    store.request(stocks, 500);
    answers.slice(0, 2).forEach((answer) => answer(dataset('A', [9, 9])));
    await settle();
    expect(store.snapshot().get(stocks[0]!.id)?.status).toBe('loading');
    expect(answers).toHaveLength(4);
    answers[2]!(dataset('A', [1, 2]));
    answers[3]!(dataset('B', [1, 2]));
    await settle();
    expect(answers).toHaveLength(5);
    answers[4]!(dataset('C', [1, 2]));
    await settle();
    expect([...store.snapshot().values()].map((quote) => quote.status)).toEqual(
      ['ready', 'ready', 'ready'],
    );
  });

  it('takes a newer dataset from the chart, never an older one', () => {
    const store = new QuoteStore(async () => dataset('A', [1]));
    const newer = dataset('A', [1, 3], '2026-12-11T11:00:00Z');
    store.put(newer);
    store.put(dataset('A', [1, 2], '2026-12-11T10:00:00Z'));
    expect(store.snapshot().get(listing('A').id)?.dataset).toBe(newer);
    store.clear();
    expect(store.snapshot().size).toBe(0);
  });
});

describe('digest', () => {
  const name = (item: Dataset) => item.metadata.listing.name!;
  const read = (...items: Dataset[]) => digest(items, name);
  it('leads with the larger side and names the largest move', () => {
    expect(
      read(
        dataset('A', [100, 101]),
        dataset('B', [100, 95]),
        dataset('C', [100, 99]),
      ),
    ).toEqual({
      headline: '2 of your 3 stocks are down.',
      detail:
        'B Ltd moved most, down 5.00% on its previous close. From the session on 11 December.',
    });
    expect(
      read(dataset('A', [100, 101]), dataset('B', [100, 99]))?.headline,
    ).toBe('1 of your 2 stocks is up.');
    expect(
      read(dataset('A', [100, 99]), dataset('B', [100, 98]))?.headline,
    ).toBe('Both of your stocks are down.');
  });
  it('gives the range when the latest sessions differ', () => {
    expect(
      read(
        dataset('A', [100, 102], undefined, 11),
        dataset('B', [100, 101], undefined, 10),
      )?.detail,
    ).toContain('From their latest sessions, 10 December to 11 December.');
  });
  it('reads one stock, flat stocks and none', () => {
    expect(read(dataset('A', [100, 102]))).toEqual({
      headline: 'A Ltd is up 2.00%.',
      detail: 'Against the previous close, in the session on 11 December.',
    });
    expect(
      read(dataset('A', [1e6, 1e6 + 1]), dataset('B', [5, 5]))?.headline,
    ).toBe('Neither of your stocks moved.');
    expect(read(dataset('A', [100]))).toBeNull();
    expect(read()).toBeNull();
  });
});

it('thins a long line and keeps both ends', () => {
  const values = Array.from({ length: 251 }, (_, index) => index);
  const points = thin(values);
  expect(points).toHaveLength(90);
  expect([points[0], points.at(-1)]).toEqual([0, 250]);
  expect(thin([3, 1])).toEqual([3, 1]);
});
