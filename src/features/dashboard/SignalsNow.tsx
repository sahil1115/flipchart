import { useMemo } from 'react';
import { GlassPanel } from '../../components/GlassPanel';
import type { Dataset } from '../../data/types';
import type { Parameters } from '../../indicators/core';
import { checkPrices, formatPercent } from '../../quant/quant';
import { SignalError, latestSignals, signalTest } from '../../quant/signals';
import type { SignalResult, SignalTest } from '../../quant/signals';
import { shortDate } from '../quant/chart-kit';
import {
  firstHolding,
  holdingWords,
  luckText,
  sideMark,
  sideWords,
  untested,
} from '../quant/signal-words';

/** Signals this recent, in sessions, count as being on the chart now. */
const recent = 5;
const mostShown = 6;

/**
 * The signals on the chart now, each with what followed the earlier ones on
 * this stock. The full test is on the Quant page.
 */
export function SignalsNow({
  dataset,
  parameters,
  today,
  onOpen,
}: {
  dataset: Dataset;
  parameters: Parameters;
  today: string;
  onOpen: () => void;
}) {
  const test = useMemo((): SignalTest | null => {
    if (dataset.metadata.interval !== 'daily') return null;
    try {
      // The same steps as the Quant page, so the figures agree with it.
      return signalTest(
        checkPrices(dataset.candles).candles,
        parameters,
        today,
      );
    } catch (failure) {
      if (failure instanceof SignalError) return null;
      throw failure;
    }
  }, [dataset, parameters, today]);
  if (!test) return null;
  const { symbol } = dataset.metadata.listing;
  const now = latestSignals(test, recent);
  const standing = test.signals.filter((signal) =>
    signal.results.some((result) => result.standsOut),
  ).length;
  return (
    <GlassPanel className="insight-card signals-now">
      <h2>Do {symbol}’s chart signals mean anything?</h2>
      <p className="small">
        {now.length
          ? `Fired in the last ${recent} sessions, with what followed the earlier ones over ${holdingWords[firstHolding]}:`
          : `No signal fired in the last ${recent} sessions.`}
      </p>
      {now.length > 0 && (
        <ul role="list">
          {now.slice(0, mostShown).map(({ signal, date }) => (
            <li key={signal.id}>
              <span
                className={`insight-mark ${signal.side === 'buy' ? 'up' : 'down'}`}
                aria-hidden="true"
              >
                {sideMark[signal.side]}
              </span>
              <span>
                <strong>
                  <span className="visually-hidden">
                    {sideWords[signal.side]}:{' '}
                  </span>
                  {signal.name}
                </strong>
                <span className="small">
                  {shortDate(date)}. {record(signal)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {now.length > mostShown && (
        <p className="small">And {now.length - mostShown} more.</p>
      )}
      <div className="signals-foot">
        <p className="small">
          {test.tested === 0
            ? 'No signal has fired often enough on this history to judge.'
            : standing === 0
              ? `None of the ${test.tested} signals tested on this history did better or worse than luck explains.`
              : `${standing} of the ${test.tested} signals tested on this history did what luck rarely does.`}{' '}
          A longer history is a stronger test.
        </p>
        <button type="button" className="signals-open" onClick={onOpen}>
          Test all {test.signals.length} signals{' '}
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </GlassPanel>
  );
}

function record(signal: SignalResult) {
  const result = signal.results.find((item) => item.sessions === firstHolding);
  if (!result) return `${untested(signal)}.`;
  return `${signal.entries.length} earlier ones averaged ${formatPercent(result.after, 1)}, any day ${formatPercent(result.anyDay, 1)}. Luck does as well ${luckText(result.luck)} of the time.`;
}
