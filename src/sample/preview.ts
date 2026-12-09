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
