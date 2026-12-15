import type { Listing } from '../data/types';
import { yahooListing, yahooMarkets } from '../providers/yahoo-finance';
import { sampleNameNote, sampleStocks } from '../sample/catalog';
import { hostedPreview } from '../sample/preview';

/** One-click starting points, a couple from each market. */
export const popularStocks: { label: string; listing: Listing }[] = (
  [
    ['Apple', 'AAPL'],
    ['NVIDIA', 'NVDA'],
    ['Microsoft', 'MSFT'],
    ['Reliance', 'RELIANCE'],
    ['HDFC Bank', 'HDFCBANK'],
    ['HSBC', 'HSBA'],
    ['Tencent', '0700'],
    ['Toyota', '7203'],
  ] as const
).map(([label, ticker]) => {
  const stock = sampleStocks.find((item) => item.ticker === ticker)!;
  const place = yahooMarkets[stock.market].exchanges[stock.exchange]!;
  return {
    label,
    listing: {
      ...yahooListing(stock.ticker, stock.market),
      // The preview's prices are generated, and its names say so.
      name: `${stock.name}${hostedPreview ? sampleNameNote : ''}`,
      exchange: place.exchange,
      mic: place.mic,
    },
  };
});
