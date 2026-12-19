import { useCallback, useEffect, useState } from 'react';
import {
  autoPricesKey,
  maxWatched,
  readAutoPrices,
  readWatchlist,
  watchlistKey,
  writeAutoPrices,
  writeWatchlist,
} from '../storage/watchlist';
import type { WatchEntry } from '../storage/watchlist';

export interface Watchlist {
  entries: readonly WatchEntry[];
  full: boolean;
  /** False when the browser could not store the latest change. */
  stored: boolean;
  has: (id: string) => boolean;
  /** Puts a stock at the end, or back at `index`. */
  add: (entry: WatchEntry, index?: number) => void;
  /** Adds those not saved yet, as far as the list has room. */
  addAll: (entries: readonly WatchEntry[]) => void;
  remove: (id: string) => void;
  /** Whether the home page gets prices as soon as it opens. */
  autoPrices: boolean;
  setAutoPrices: (on: boolean) => void;
}

/** The saved stocks, shared by the home page, the chart and the drawer. */
export function useWatchlist(): Watchlist {
  const [entries, setEntries] = useState<WatchEntry[]>(readWatchlist);
  const [autoPrices, setAuto] = useState(readAutoPrices);
  const [stored, setStored] = useState(true);
  useEffect(() => {
    // Another tab changed the list, so this one must not write the old one.
    // The auto-prices switch follows the same way.
    const sync = (event: StorageEvent) => {
      if (event.key === watchlistKey || event.key === null)
        setEntries(readWatchlist());
      if (event.key === autoPricesKey || event.key === null)
        setAuto(readAutoPrices());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const save = useCallback((next: WatchEntry[]) => {
    setEntries(next);
    setStored(writeWatchlist(next));
  }, []);
  const has = (id: string) => entries.some((entry) => entry.listing.id === id);
  return {
    entries,
    full: entries.length >= maxWatched,
    stored,
    has,
    add: (entry, index = entries.length) => {
      if (entries.length < maxWatched && !has(entry.listing.id))
        save([...entries.slice(0, index), entry, ...entries.slice(index)]);
    },
    addAll: (added) =>
      save(
        [...entries, ...added.filter((entry) => !has(entry.listing.id))].slice(
          0,
          maxWatched,
        ),
      ),
    remove: (id) => save(entries.filter((entry) => entry.listing.id !== id)),
    autoPrices,
    setAutoPrices: (on) => {
      setAuto(on);
      setStored(writeAutoPrices(on));
    },
  };
}
