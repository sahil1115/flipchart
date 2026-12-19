// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { autoPricesKey, watchlistKey } from '../storage/watchlist';
import { useWatchlist } from './useWatchlist';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('follows another tab that turns automatic prices off and on', () => {
  const { result } = renderHook(() => useWatchlist());
  expect(result.current.autoPrices).toBe(true);
  // Another tab writes the setting; this tab only hears the storage event.
  localStorage.setItem(autoPricesKey, 'off');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: autoPricesKey }));
  });
  expect(result.current.autoPrices).toBe(false);
  localStorage.setItem(autoPricesKey, 'on');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
  });
  expect(result.current.autoPrices).toBe(true);
});

it('ignores storage events for other keys', () => {
  const { result } = renderHook(() => useWatchlist());
  localStorage.setItem(autoPricesKey, 'off');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: watchlistKey }));
  });
  expect(result.current.autoPrices).toBe(true);
});
