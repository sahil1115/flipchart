/**
 * A price in its listing currency. London lines quoted in pence carry GBX,
 * which is not an ISO currency, so they read as pence: 1,261.20p.
 */
export function formatPrice(value: number, currency: string | null) {
  if (!currency) return value.toFixed(2);
  if (currency === 'GBX')
    return `${value.toLocaleString('en-GB', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}p`;
  try {
    return value.toLocaleString('en-US', { style: 'currency', currency });
  } catch {
    // An imported file can name a currency the browser does not know.
    return `${value.toFixed(2)} ${currency}`;
  }
}
