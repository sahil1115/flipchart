import type { MouseEvent } from 'react';
import type { Dataset } from '../data/types';
import {
  yahooListing,
  yahooMarketOf,
  yahooMarkets,
} from '../providers/yahoo-finance';

/*
 * Every stock view has its own address, kept after the # so it never leaves
 * the browser: #chart/AAPL, #quant/HSBA.L/5y, #pairs/KO/PEP/2y. Reloading,
 * Back and Forward, bookmarks and new tabs all come from it. Only Yahoo
 * symbols are written there: they load again without a key or a file.
 */

export const pages = [
  'correlation',
  'pairs',
  'rotation',
  'performance',
  'monthly',
  'quant',
] as const;
/** `workspace` is the home page and the Chart page, which share a view. */
export type Page = 'workspace' | (typeof pages)[number];
export const pageNames: Record<Page, string> = {
  workspace: 'Chart',
  correlation: 'Correlation',
  pairs: 'Pair check',
  rotation: 'Sector rotation',
  performance: 'Performance',
  monthly: 'Monthly returns',
  quant: 'Quant analysis',
};

/** How many stocks a page's address names, and the years it can ask for. */
const stockPages: Partial<
  Record<Page, { stocks: number; years: readonly number[] }>
> = {
  workspace: { stocks: 1, years: [1, 3, 5] },
  monthly: { stocks: 1, years: [3, 5, 10, 15] },
  quant: { stocks: 1, years: [3, 5, 10, 15] },
  pairs: { stocks: 2, years: [1, 2, 3] },
};

export interface Address {
  page: Page;
  /** Yahoo symbols, normalized; empty for the page on its own. */
  stocks: readonly string[];
  /** Years of history; null leaves it to the page. */
  years: number | null;
  /** Why the stocks in the address cannot be loaded. */
  problem?: string;
}
export const home: Address = { page: 'workspace', stocks: [], years: null };

/** The Chart page's address only says how long when it is not a year. */
const chartYears = 1;

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
/** A typed symbol as Yahoo writes it; null when no market has such a ticker. */
function symbolOf(text: string): string | null {
  const typed = text.trim().toUpperCase();
  const market = yahooMarketOf(typed);
  // US share classes take one letter (BRK.B); more is another market's suffix.
  if (market === 'us' && /\.[^.]{2,}$/.test(typed)) return null;
  try {
    return yahooListing(typed, market).symbol;
  } catch {
    return null;
  }
}

/**
 * Reads location.hash. Null means it names no page, such as a link to a part
 * of the current one, so the view stays as it is.
 */
export function parseAddress(hash: string): Address | null {
  const [name = '', ...rest] = hash.replace(/^#/, '').split('/').map(decode);
  if (!name) return home;
  const page =
    name === 'chart' ? 'workspace' : pages.find((item) => item === name);
  if (!page) return null;
  const parts = rest.filter((part) => part.trim());
  const rule = stockPages[page];
  if (!rule || !parts.length) return { page, stocks: [], years: null };
  const span = /^(\d{1,2})y$/i.exec(parts.at(-1)!);
  if (span) parts.pop();
  const asked = span ? Number(span[1]) : null;
  const years = asked !== null && rule.years.includes(asked) ? asked : null;
  const bad = (problem: string): Address => ({
    page,
    stocks: [],
    years: null,
    problem,
  });
  if (parts.length !== rule.stocks)
    return bad(
      rule.stocks === 1
        ? `The address should name one stock, such as #${name}/AAPL.`
        : `The address should name two stocks, such as #${name}/KO/PEP.`,
    );
  const stocks: string[] = [];
  for (const part of parts) {
    const symbol = symbolOf(part);
    if (!symbol)
      return bad(
        `“${part.slice(0, 40)}” in the address is not a ticker FlipChart can load. Use one such as AAPL, RELIANCE.NS or 0700.HK.`,
      );
    stocks.push(symbol);
  }
  if (stocks.length === 2) {
    if (stocks[0] === stocks[1])
      return bad('The address names the same stock twice. Choose two.');
    if (yahooMarketOf(stocks[0]!) !== yahooMarketOf(stocks[1]!))
      return bad(
        `The address names stocks from two markets, ${stocks.map((symbol) => yahooMarkets[yahooMarketOf(symbol)].label).join(' and ')}. A pair needs one market.`,
      );
  }
  return { page, stocks, years };
}

export function formatAddress({ page, stocks, years }: Address): string {
  const name = page === 'workspace' ? 'chart' : page;
  if (!stocks.length) return page === 'workspace' ? '' : `#${name}`;
  const span =
    years === null || (page === 'workspace' && years === chartYears)
      ? []
      : [`${years}y`];
  return `#${[name, ...stocks.map(encodeURIComponent), ...span].join('/')}`;
}
/** The Chart page's address for a stock. */
export const chartAddress = (symbol: string) =>
  formatAddress({ page: 'workspace', stocks: [symbol], years: null });

/** Whether an address already shows what another one asks for. */
export function sameView(shown: Address, asked: Address): boolean {
  const span = (address: Address) =>
    address.years ?? (address.page === 'workspace' ? chartYears : null);
  return (
    shown.page === asked.page &&
    shown.stocks.length === asked.stocks.length &&
    shown.stocks.every((symbol, index) => symbol === asked.stocks[index]) &&
    (span(asked) === null || span(shown) === span(asked))
  );
}

/**
 * The address of a dataset on a page that keeps its own stock, or null when
 * it cannot be loaded again from an address: an import, the demo, or a stock
 * from a provider with a key. The years are the page's choice nearest to the
 * history that was requested, as one copied from the chart has its own length.
 */
export function datasetAddress(
  page: 'monthly' | 'quant',
  { metadata }: Dataset,
): Address | null {
  const { provider, listing, requestedRange: range } = metadata;
  if (provider !== 'yahoo-finance') return null;
  const length = range
    ? (Date.parse(range.to) - Date.parse(range.from)) / (365.25 * 86_400_000)
    : null;
  return {
    page,
    stocks: [listing.symbol],
    years:
      length === null
        ? null
        : stockPages[page]!.years.reduce((best, years) =>
            Math.abs(years - length) < Math.abs(best - length) ? years : best,
          ),
  };
}

/**
 * For a link that also works in place: a plain click runs `action`, and a
 * click asking for a new tab or window is left to the browser.
 */
export function onPlainClick(event: MouseEvent, action: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  action();
}
