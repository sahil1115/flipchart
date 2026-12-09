import { useEffect, useState } from 'react';

/**
 * True in the GitHub Pages build. That copy is static, so it has no Yahoo
 * relay: the relay's requests are answered in the browser with generated
 * sample prices instead, and every page that credits its data says so.
 */
export const hostedPreview = import.meta.env.VITE_HOSTED_PREVIEW === 'true';

/** Badge on the Correlation, Sector rotation and Performance pages. */
export const yahooBadge = hostedPreview
  ? 'SAMPLE DATA · GENERATED PRICES'
  : 'YAHOO FINANCE · UNOFFICIAL';
/** Data credit in the footer of exported Yahoo-page images. */
export const yahooCredit = hostedPreview
  ? 'Sample prices, not real market data (FlipChart preview)'
  : 'Yahoo Finance (unofficial)';
/** The data source named where a loaded Yahoo dataset is shown. */
export const yahooName = hostedPreview ? 'Sample prices' : 'Yahoo Finance';

/**
 * fetch for the Yahoo relay's routes. In the preview the sample relay is
 * loaded on first use, so the regular build never includes it.
 */
export const relayFetch: typeof fetch = hostedPreview
  ? async (input, init) =>
      (await import('./relay')).sampleRelayFetch(input, init)
  : (input, init) => fetch(input, init);

/** How the Yahoo pages say when they fetch data. */
export const loadNote = hostedPreview
  ? 'This preview opens with the default choices already loaded from sample prices.'
  : 'Data is fetched only when you choose Load and is kept for this session.';

/**
 * Runs `start` once, just after a page opens, in the preview only. Sample
 * prices need no network, so a page can open on its default example instead
 * of an empty form; the regular build still waits for Load, and so does an
 * offline preview, so a page never opens on an error nobody asked for.
 * `start` is the first render's, so it sees the page's default choices.
 */
export function usePreviewStart(start: () => void) {
  const [first] = useState(() => start);
  useEffect(() => {
    if (!hostedPreview || !navigator.onLine) return;
    const timer = setTimeout(first, 0);
    return () => clearTimeout(timer);
  }, [first]);
}
