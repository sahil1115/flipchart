import { formatPercent } from '../../quant/quant';
import type { Holding, HoldingResult, SignalResult } from '../../quant/signals';

export const holdingWords: Record<Holding, string> = {
  5: '1 week',
  10: '2 weeks',
  21: '1 month',
};
/** The holding time shown first, on the Quant page and beside the chart. */
export const firstHolding: Holding = 10;

export const sideMark = { buy: '▲', sell: '▼' } as const;
export const sideWords = { buy: 'Buy signal', sell: 'Sell signal' } as const;

/** How often luck does as well, never rounded down to nothing. */
export const luckText = (percent: number) =>
  percent < 1 ? 'under 1%' : formatPercent(percent, 0, false);
export const pointsText = (value: number) =>
  formatPercent(value, 2).replace('%', ' pts');

/** Why a signal has no result. */
export const untested = (signal: SignalResult) =>
  signal.status === 'history'
    ? 'Needs a longer history'
    : signal.entries.length === 0
      ? 'Never fired'
      : `Fired ${signal.entries.length === 1 ? 'once' : `${signal.entries.length} times`}, too few to judge`;

/** What the test says about one signal and holding time. */
export function signalVerdict(
  signal: SignalResult,
  result: HoldingResult,
  tested: number,
) {
  const held = holdingWords[result.sessions];
  const better = result.edge > 0;
  if (!result.standsOut)
    return `Nothing to act on: luck does as well ${luckText(result.luck)} of the time once all ${tested} signals are counted. A real edge smaller than about ${formatPercent(result.needed, 1, false)} over ${held} could still be hidden in ${signal.entries.length} entries.`;
  const agrees = better === (signal.side === 'buy');
  return `This one stands out: ${held} after it, the price did ${better ? 'better' : 'worse'} than after any day, and luck does as well only ${luckText(result.luck)} of the time. ${
    agrees
      ? `That is the way the textbook ${signal.side} signal is meant to work.`
      : `That is the opposite of the textbook ${signal.side} signal.`
  } It is still the past, before trading costs.`;
}
