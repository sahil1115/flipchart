import type { Dataset, Listing } from '../data/types';
import { ProviderError } from '../providers/types';
import { latestChange } from '../snapshot/snapshot';

export interface Quote {
  status: 'loading' | 'ready' | 'failed';
  /** Kept while a newer one loads, and when that fails. */
  dataset: Dataset | null;
  /** When the dataset arrived; null before the first one. */
  at: number | null;
  /** Why the latest request failed. */
  message: string | null;
}
export type Quotes = ReadonlyMap<string, Quote>;

/** Prices this recent are reused instead of requested again. */
export const freshFor = 15 * 60_000;
/** One relay slot stays free, so a search answers while prices load. */
const atOnce = 2;

/**
 * This session's prices for the saved stocks. They are requested two at a
 * time and held in memory only. Each is the history the Chart page needs, so
 * a stock opened from the home page is charted without another request.
 */
export class QuoteStore {
  private quotes: Quotes = new Map();
  private readonly listeners = new Set<() => void>();
  private pending: { listing: Listing; bars: number }[] = [];
  private controller = new AbortController();
  private running = 0;
  constructor(
    private readonly fetchHistory: (
      listing: Listing,
      warmupBars: number,
      signal: AbortSignal,
    ) => Promise<Dataset>,
    private readonly now: () => number = Date.now,
  ) {}
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly snapshot = () => this.quotes;
  private update(changes: Iterable<readonly [string, Quote]>) {
    this.quotes = new Map([...this.quotes, ...changes]);
    this.listeners.forEach((listener) => listener());
  }
  /** The stock's dataset if it is recent enough to use as it is. */
  fresh(id: string): Dataset | null {
    const quote = this.quotes.get(id);
    return quote?.dataset &&
      quote.at !== null &&
      this.now() - quote.at < freshFor
      ? quote.dataset
      : null;
  }
  /**
   * Requests the stocks without recent prices. A stock that just failed is
   * only asked for again with `force`, which also replaces recent prices.
   */
  request(listings: readonly Listing[], warmupBars: number, force = false) {
    const wanted = listings.filter((listing) => {
      const status = this.quotes.get(listing.id)?.status;
      return (
        status !== 'loading' &&
        (force || (status !== 'failed' && !this.fresh(listing.id)))
      );
    });
    if (!wanted.length) return;
    this.pending.push(
      ...wanted.map((listing) => ({ listing, bars: warmupBars })),
    );
    this.update(
      wanted.map(({ id }) => [
        id,
        {
          dataset: null,
          at: null,
          ...this.quotes.get(id),
          status: 'loading',
          message: null,
        },
      ]),
    );
    while (this.running < Math.min(atOnce, this.pending.length + this.running))
      void this.work(this.controller);
  }
  private async work(controller: AbortController) {
    this.running++;
    const { signal } = controller;
    while (!signal.aborted) {
      const next = this.pending.shift();
      if (!next) break;
      const { id } = next.listing;
      try {
        const dataset = await this.fetchHistory(
          next.listing,
          next.bars,
          signal,
        );
        if (signal.aborted) break;
        this.update([[id, this.ready(dataset)]]);
      } catch (error) {
        if (signal.aborted) break;
        const message =
          error instanceof ProviderError
            ? error.message
            : 'The request failed.';
        const limited =
          error instanceof ProviderError &&
          error.category === 'quota-exhausted';
        // After a rate limit the rest would only be refused too.
        const failed = [
          id,
          ...(limited
            ? this.pending.splice(0).map(({ listing }) => listing.id)
            : []),
        ];
        this.update(
          failed.map((item) => [
            item,
            {
              dataset: null,
              at: null,
              ...this.quotes.get(item),
              status: 'failed',
              message,
            },
          ]),
        );
      }
    }
    // stop() already reset the count for the workers it ended.
    if (controller === this.controller) this.running--;
  }
  private ready(dataset: Dataset): Quote {
    return { status: 'ready', dataset, at: this.now(), message: null };
  }
  /** Uses a newer dataset loaded elsewhere, such as on the Chart page. */
  put(dataset: Dataset) {
    const { id } = dataset.metadata.listing;
    const at = Date.parse(dataset.metadata.retrievedAt);
    if (at > (this.quotes.get(id)?.at ?? -Infinity))
      this.update([[id, { ...this.ready(dataset), at }]]);
  }
  /**
   * Cancels requests in progress and keeps the prices already loaded. Stocks
   * that failed are forgotten, so the page asks for them when it next opens.
   */
  stop() {
    this.controller.abort();
    this.controller = new AbortController();
    this.pending = [];
    this.running = 0;
    if ([...this.quotes.values()].every((quote) => quote.status === 'ready'))
      return;
    const kept = [...this.quotes].filter(([, quote]) => quote.dataset);
    this.quotes = new Map();
    this.update(
      kept.map(([id, quote]) => [
        id,
        { ...quote, status: 'ready', message: null },
      ]),
    );
  }
  clear() {
    this.stop();
    this.quotes = new Map();
    this.update([]);
  }
}

const monthNames =
  'January February March April May June July August September October November December'.split(
    ' ',
  );
const day = (date: string) =>
  `${Number(date.slice(8))} ${monthNames[Number(date.slice(5, 7)) - 1]}`;

export interface Digest {
  headline: string;
  detail: string;
}
/**
 * The home page's headline: how many of the saved stocks rose or fell in their
 * latest session, whichever is more, and which moved most. Only stocks with prices are counted.
 */
export function digest(
  datasets: readonly Dataset[],
  nameOf: (dataset: Dataset) => string,
): Digest | null {
  const moves = datasets.flatMap((dataset) => {
    const move = latestChange(dataset);
    return move.percent === null
      ? []
      : [{ name: nameOf(dataset), date: move.date, percent: move.percent }];
  });
  if (!moves.length) return null;
  // A move that prints as 0.00% is not called a rise or a fall.
  const shown = moves.map((move) => ({
    ...move,
    percent: Math.abs(move.percent) < 0.005 ? 0 : move.percent,
  }));
  const total = shown.length;
  const up = shown.filter((move) => move.percent > 0).length;
  const down = shown.filter((move) => move.percent < 0).length;
  const most = shown.reduce((a, b) =>
    Math.abs(b.percent) > Math.abs(a.percent) ? b : a,
  );
  const dates = shown.map((move) => move.date).sort();
  const [first, last] = [dates[0]!, dates.at(-1)!];
  const when =
    first === last
      ? `the session on ${day(last)}`
      : `their latest sessions, ${day(first)} to ${day(last)}`;
  const size = (value: number) =>
    `${value > 0 ? 'up' : 'down'} ${Math.abs(value).toFixed(2)}%`;
  if (total === 1)
    return {
      headline:
        most.percent === 0
          ? `${most.name} did not move.`
          : `${most.name} is ${size(most.percent)}.`,
      detail: `Against the previous close, in ${when}.`,
    };
  // The larger side leads, so the headline says how the list did overall.
  const [count, way] = down > up ? [down, 'down'] : [up, 'up'];
  const headline =
    count === 0
      ? `${total === 2 ? 'Neither' : 'None'} of your stocks moved.`
      : count === total
        ? `${total === 2 ? 'Both' : `All ${total}`} of your stocks are ${way}.`
        : `${count} of your ${total} stocks ${count === 1 ? 'is' : 'are'} ${way}.`;
  return {
    headline,
    detail:
      most.percent === 0
        ? `Against the previous close, in ${when}.`
        : `${most.name} moved most, ${size(most.percent)} on its previous close. From ${when}.`,
  };
}

/** A chart line's points, thinned to at most `limit` and keeping both ends. */
export function thin(values: readonly number[], limit = 90): number[] {
  if (values.length <= limit) return [...values];
  const step = (values.length - 1) / (limit - 1);
  return Array.from(
    { length: limit },
    (_, index) => values[Math.round(index * step)]!,
  );
}
