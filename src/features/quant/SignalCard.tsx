import { useMemo, useState } from 'react';
import Papa from 'papaparse';
import type { ReactNode } from 'react';
import type { Candle } from '../../data/types';
import { downloadText, fileSymbol } from '../../import-export/export';
import { formatNumber, formatPercent } from '../../quant/quant';
import {
  SignalError,
  holdingSessions,
  minimumEntries,
  signalEntries,
  signalPath,
  signalTest,
} from '../../quant/signals';
import type {
  Half,
  Holding,
  SignalResult,
  SignalTest,
} from '../../quant/signals';
import { useDashboard } from '../../state/dashboard';
import { shortDate } from './chart-kit';
import { Card, Facts } from './QuantCard';
import { SignalChart } from './SignalChart';
import {
  firstHolding,
  holdingWords,
  luckText,
  pointsText,
  sideMark,
  sideWords,
  signalVerdict,
  untested,
} from './signal-words';

const resultAt = (signal: SignalResult, holding: Holding) =>
  signal.results.find((result) => result.sessions === holding);

/**
 * Where to start: the result luck matches least often if one stands out, or
 * the nearest thing to one at the usual holding time.
 */
function leading(test: SignalTest): { signal: SignalResult; holding: Holding } {
  const results = test.signals.flatMap((signal) =>
    signal.results.map((result) => ({ signal, result })),
  );
  const standing = results.filter(({ result }) => result.standsOut);
  const [first] = (
    standing.length
      ? standing
      : results.filter(({ result }) => result.sessions === firstHolding)
  ).sort(
    (a, b) =>
      a.result.luck - b.result.luck || a.result.luckAlone - b.result.luckAlone,
  );
  return first
    ? { signal: first.signal, holding: first.result.sessions }
    : { signal: test.signals[0]!, holding: firstHolding };
}

/**
 * Event study of the chart's own signals, with the chart's own periods:
 * what the price did after each one, against any day, and how often luck
 * does as well. Always on daily sessions, whatever the return period.
 */
export function SignalCard({
  candles,
  today,
  symbol,
}: {
  candles: readonly Candle[];
  today: string;
  symbol: string;
}) {
  const parameters = useDashboard((state) => state.parameters);
  const [held, setHeld] = useState<Holding | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const outcome = useMemo(():
    | { test: SignalTest; error?: undefined }
    | { test?: undefined; error: string } => {
    try {
      return { test: signalTest(candles, parameters, today) };
    } catch (failure) {
      if (failure instanceof SignalError) return { error: failure.message };
      throw failure;
    }
  }, [candles, parameters, today]);
  const test = outcome.test;
  const lead = useMemo(() => (test ? leading(test) : null), [test]);
  const holding = held ?? lead?.holding ?? firstHolding;
  const picked =
    test?.signals.find((item) => item.id === chosen) ?? lead?.signal;
  const signal = picked?.status === 'tested' ? picked : null;
  const path = useMemo(
    () => (test && signal ? signalPath(test, signal) : null),
    [test, signal],
  );
  const result = signal && resultAt(signal, holding);

  function downloadEntries() {
    if (!test) return;
    const round = (value: number) => Number(value.toFixed(6));
    const csv = Papa.unparse(
      {
        fields: [
          'Signal',
          'Textbook reading',
          'Fired on',
          'Close',
          'Bought on',
          'Open',
          ...holdingSessions.map((sessions) => `${sessions} sessions %`),
        ],
        data: test.signals.flatMap((item) =>
          signalEntries(test, item).map((entry) => [
            // A name can start with +, which a spreadsheet reads as a sum.
            item.name.replace(/^\+/, 'Plus '),
            item.side,
            entry.date,
            entry.close,
            entry.entry,
            entry.open,
            ...entry.returns.map(round),
          ]),
        ),
      },
      { newline: '\r\n' },
    );
    downloadText(
      csv,
      `flipchart-${fileSymbol(symbol)}-signals-${test.days.at(-1)!.time}.csv`,
      'text/csv;charset=utf-8',
    );
  }

  return (
    <Card
      id="signals"
      tag="Event study · Randomization test"
      title={`Do the chart’s signals work on ${symbol}?`}
      wide
      formula={
        <>
          edge = E[<i>r</i> | signal] − E[<i>r</i>], luck = P(max |<i>z</i>
          <sub>shifted</sub>| ≥ |<i>z</i>|)
        </>
      }
    >
      {outcome.error ? (
        <p role="alert">{outcome.error}</p>
      ) : (
        test && (
          <SignalResults
            test={test}
            symbol={symbol}
            holding={holding}
            onHolding={setHeld}
            signal={signal}
            onSignal={setChosen}
          >
            {signal && result && path && (
              <div className="signal-detail" data-testid="quant-signal-detail">
                <h4>
                  <span
                    className={`signal-mark ${signal.side}`}
                    aria-hidden="true"
                  >
                    {sideMark[signal.side]}
                  </span>{' '}
                  {signal.name}
                </h4>
                <SignalChart
                  key={signal.id}
                  path={path}
                  name={signal.name}
                  holding={holding}
                />
                <Facts
                  rows={[
                    [
                      `After it, held ${holdingWords[holding]}`,
                      `${formatPercent(result.after)} · any day ${formatPercent(result.anyDay)}`,
                    ],
                    [
                      'Ended higher',
                      `${formatPercent(result.up, 0, false)} · any day ${formatPercent(result.upAnyDay, 0, false)}`,
                    ],
                    [
                      'Luck does as well, on its own',
                      luckText(result.luckAlone),
                    ],
                    [
                      `Counting all ${test.tested} signals tested`,
                      luckText(result.luck),
                    ],
                    [
                      'Edge that would stand out',
                      `about ±${formatNumber(result.needed, 1)} pts`,
                    ],
                    ['Edge, earlier half', halfText(result.halves[0])],
                    ['Edge, later half', halfText(result.halves[1])],
                    [
                      'Last fired',
                      signal.last === null
                        ? '–'
                        : shortDate(test.days[signal.last]!.time),
                    ],
                  ]}
                />
                <p className="quant-explain" data-testid="quant-signal-verdict">
                  {signalVerdict(signal, result, test.tested)}
                </p>
              </div>
            )}
          </SignalResults>
        )
      )}
      {test && (
        <>
          <div className="quant-below">
            <p className="quant-explain">
              <strong>How it is tested:</strong> each time a signal fired, buy
              at the next session&apos;s open and hold. Moves are scaled by the
              volatility known that day, so one wild month cannot decide the
              answer. The periods are the ones set on the Chart tab. Then the
              same dates are slid through the history one session at a time,{' '}
              {sessionCount(test)} times over, to see how often dates that know
              nothing do as well. The chart shows plain averages, so a line
              outside its band can still fail the scaled test.
            </p>
            <p className="quant-explain">
              <strong>Why so few pass:</strong> with this many signals and three
              holding times, something always looks good. On simulated prices
              where no signal can work, about 4 stocks in 5 still had one that
              passed the usual 5% test. Counting every look brings that below 1
              in 20. Most signals failing here is the normal result, and a
              reason not to trade on them alone.
            </p>
          </div>
          <div className="provider-actions quant-actions">
            <button type="button" onClick={downloadEntries}>
              Download signals CSV
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

const sessionCount = ({ start, end }: SignalTest) =>
  (end - start).toLocaleString('en-US');
const halfText = ({ entries, edge }: Half) =>
  edge === null ? 'No entries' : `${pointsText(edge)} · ${entries}`;

function SignalResults({
  test,
  symbol,
  holding,
  onHolding,
  signal,
  onSignal,
  children,
}: {
  test: SignalTest;
  symbol: string;
  holding: Holding;
  onHolding: (holding: Holding) => void;
  signal: SignalResult | null;
  onSignal: (id: string) => void;
  children: ReactNode;
}) {
  const standing = test.signals.filter((item) =>
    item.results.some((result) => result.standsOut),
  );
  const any = signal && resultAt(signal, holding);
  return (
    <>
      <p className="quant-figure" data-testid="quant-signal-count">
        {test.tested ? `${standing.length} of ${test.tested}` : 'None'}
        <span>
          {' '}
          {test.tested
            ? `signals did what luck rarely does on ${symbol}`
            : `of the signals fired ${minimumEntries} times or more on ${symbol}`}
        </span>
      </p>
      <p className="quant-explain">
        Entries on {sessionCount(test)} sessions,{' '}
        {shortDate(test.days[test.start]!.time)} –{' '}
        {shortDate(test.days[test.end - 1]!.time)}; the last month is too recent
        to judge.
      </p>
      <div className="correlation-controls quant-controls signal-controls">
        <fieldset>
          <legend>Hold for</legend>
          <div className="segmented">
            {holdingSessions.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={holding === value}
                onClick={() => onHolding(value)}
              >
                {holdingWords[value]}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="quant-split signal-split">
        <div>
          <table className="signal-table" data-testid="quant-signal-table">
            <caption className="small">
              {any
                ? `Any day, held ${holdingWords[holding]}: ${formatPercent(any.anyDay)} on average, higher ${formatPercent(any.upAnyDay, 0, false)} of the time. Choose a signal to see its path.`
                : 'A signal needs to fire at least ten times to be tested.'}
            </caption>
            <thead>
              <tr>
                <th scope="col">Signal</th>
                <th scope="col">Times</th>
                <th scope="col" className="signal-extra">
                  After it
                </th>
                <th scope="col">Against any day</th>
                <th scope="col" className="signal-extra">
                  Luck does as well, alone
                </th>
                <th scope="col">Luck, all counted</th>
              </tr>
            </thead>
            <tbody>
              {test.signals.map((item) => {
                const result = resultAt(item, holding);
                return (
                  <tr
                    key={item.id}
                    className={
                      item.id === signal?.id ? 'signal-chosen' : undefined
                    }
                  >
                    <th scope="row">
                      <span className="signal-name">
                        <span
                          className={`signal-mark ${item.side}`}
                          aria-hidden="true"
                        >
                          {sideMark[item.side]}
                        </span>
                        <span className="visually-hidden">
                          {sideWords[item.side]}:{' '}
                        </span>
                        {result ? (
                          <button
                            type="button"
                            className="signal-choose"
                            aria-pressed={item.id === signal?.id}
                            onClick={() => onSignal(item.id)}
                          >
                            {item.name}
                          </button>
                        ) : (
                          <span>{item.name}</span>
                        )}
                      </span>
                    </th>
                    {result ? (
                      <>
                        <td>{item.entries.length}</td>
                        <td className="signal-extra">
                          {formatPercent(result.after)}
                        </td>
                        <td>{pointsText(result.edge)}</td>
                        <td className="signal-extra">
                          {luckText(result.luckAlone)}
                        </td>
                        <td>
                          {result.standsOut ? (
                            <strong className="signal-stands">
                              {luckText(result.luck)}
                              <span className="visually-hidden">
                                , stands out
                              </span>
                            </strong>
                          ) : (
                            luckText(result.luck)
                          )}
                        </td>
                      </>
                    ) : (
                      <td className="signal-untested" colSpan={5}>
                        {untested(item)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>{children}</div>
      </div>
    </>
  );
}
