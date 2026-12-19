import { object, validateListing } from '../data/validate';
import type { Listing } from '../data/types';
export const watchlistKey = 'flipchart:watchlist';
export const autoPricesKey = 'flipchart:watchlist-prices';
export const maxWatched = 30;
export interface WatchEntry {
  provider: string;
  listing: Listing;
}
export function validateWatchlist(input: unknown): WatchEntry[] {
  const raw = object(input, 'watchlist');
  if (
    raw.version !== 1 ||
    !Array.isArray(raw.entries) ||
    raw.entries.length > maxWatched
  )
    throw new Error('Invalid watchlist');
  const entries = raw.entries.map((value) => {
    const entry = object(value, 'watch entry');
    if (
      !['alpha-vantage', 'twelve-data', 'yahoo-finance'].includes(
        String(entry.provider),
      )
    )
      throw new Error('Unknown provider');
    const listing = validateListing(entry.listing);
    if (!listing.id.startsWith(`live:${String(entry.provider)}:`))
      throw new Error('Provider identity mismatch');
    return { provider: String(entry.provider), listing };
  });
  return entries.filter(
    (entry, index) =>
      entries.findIndex((item) => item.listing.id === entry.listing.id) ===
      index,
  );
}
export function readWatchlist(): WatchEntry[] {
  try {
    return validateWatchlist(
      JSON.parse(localStorage.getItem(watchlistKey) ?? 'null'),
    );
  } catch {
    return [];
  }
}
export function writeWatchlist(entries: WatchEntry[]): boolean {
  try {
    localStorage.setItem(
      watchlistKey,
      JSON.stringify({
        version: 1,
        entries: validateWatchlist({ version: 1, entries }),
      }),
    );
    return true;
  } catch {
    return false;
  }
}
/** On unless the user turned it off: saving a stock asks for its price. */
export function readAutoPrices(): boolean {
  try {
    return localStorage.getItem(autoPricesKey) !== 'off';
  } catch {
    return true;
  }
}
export function writeAutoPrices(on: boolean): boolean {
  try {
    localStorage.setItem(autoPricesKey, on ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}
