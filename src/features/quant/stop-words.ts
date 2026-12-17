import { formatNumber, formatPercent } from '../../quant/quant';
import type { StopOutcome, StopTest, StopTrade } from '../../quant/stops';
import { shortDate } from './chart-kit';

export const outcomeWords: Record<StopOutcome, string> = {
  target: 'Target first',
  stop: 'Stop first',
  both: 'Both in one session',
  timeout: 'Timed out',
};

/** What happened to the trade bought at one close, in a sentence. */
export function tradeSentence(
  test: StopTest,
  index: number,
  trade: StopTrade | undefined,
) {
  const { target, stop } = test.rule;
  const entry = test.sessions[index]!;
  const price = formatNumber(entry.close);
  const bought = `Bought ${shortDate(entry.date)} at ${price}`;
  if (!trade)
    return `${bought}: still open. Neither ${formatNumber(entry.close * (1 + target / 100))} nor ${formatNumber(entry.close * (1 - stop / 100))} was reached by ${shortDate(test.sessions.at(-1)!.date)}.`;
  const after = `after ${trade.sessions} ${trade.sessions === 1 ? 'session' : 'sessions'}`;
  const result = formatPercent(trade.result, 1);
  switch (trade.outcome) {
    case 'target':
      return `${bought}: target reached ${shortDate(trade.exit)} ${after}${trade.gap ? ', opening above it' : ''}, ${result}.`;
    case 'stop':
      return `${bought}: stopped out ${shortDate(trade.exit)} ${after}${trade.gap ? ', opening below the stop' : ''}, ${result}.`;
    case 'both':
      return `${bought}: ${shortDate(trade.exit)} reached both levels ${after}; taken as the stop, ${result}.`;
    case 'timeout':
      return `${bought}: neither level by ${shortDate(trade.exit)}, sold at the close ${after}, ${result}.`;
  }
}
