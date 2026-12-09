import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Listing } from '../data/types';
import { ProviderError } from '../providers/types';
import {
  yahooListing,
  yahooMarketOf,
  yahooMarkets,
} from '../providers/yahoo-finance';
import type { YahooMarket } from '../providers/yahoo-finance';
import { sampleNameNote, sampleStocks } from '../sample/catalog';
import { hostedPreview } from '../sample/preview';

const marketNames: Record<YahooMarket, string> = {
  us: 'US',
  india: 'India',
  uk: 'UK',
  hk: 'Hong Kong',
  japan: 'Japan',
};

/** One-click starting points, a couple from each market. */
const popularStocks: { label: string; listing: Listing }[] = (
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

const failure = (error: unknown) =>
  error instanceof ProviderError
    ? error.message
    : 'Search failed. Nothing was loaded.';

/**
 * Finds a stock on any of the five Yahoo markets and charts it in one step:
 * no provider choice, key or separate Load button. `hero` is the home
 * page's large search with popular stocks; `header` is the compact search
 * at the top of every page, focused with the / key.
 */
export function SymbolSearch({
  variant,
  search,
  cancelSearch,
  onChoose,
  shortcut = false,
}: {
  variant: 'hero' | 'header';
  search: (query: string) => Promise<Listing[]>;
  cancelSearch: () => void;
  onChoose: (listing: Listing) => void;
  /** Focus this search when / is pressed outside a text field. */
  shortcut?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The text whose results are showing, so reopening the list reuses them. */
  const answered = useRef('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Listing[]>([]);
  const [active, setActive] = useState(-1);
  const [listOpen, setListOpen] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  /** Narrow headers show a search button that opens the field over the header. */
  const [expanded, setExpanded] = useState(false);
  const text = query.trim();

  useEffect(() => {
    if (!listOpen || !text || answered.current === text) return;
    const current = ++generation.current;
    timer.current = setTimeout(() => {
      setStatus(
        hostedPreview ? 'Searching sample stocks…' : 'Searching Yahoo Finance…',
      );
      void search(text)
        .then((matches) => {
          if (current !== generation.current) return;
          answered.current = text;
          setResults(matches);
          setActive(matches.length ? 0 : -1);
          setStatus(
            matches.length
              ? `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}. Press Enter to chart the highlighted stock.`
              : 'No stocks or ETFs found on the US, Indian, UK, Hong Kong or Japanese markets. Try a ticker such as AAPL or RELIANCE.NS.',
          );
        })
        .catch((reason) => {
          if (
            current !== generation.current ||
            (reason instanceof ProviderError && reason.category === 'cancelled')
          )
            return;
          setStatus('');
          setError(failure(reason));
        });
    }, 250);
    return () => {
      clearTimeout(timer.current);
      generation.current = current + 1;
      cancelSearch();
    };
  }, [listOpen, text, search, cancelSearch]);

  useEffect(() => {
    if (!shortcut) return;
    const focus = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key !== '/' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target.closest('input,textarea,select,[contenteditable="true"]')
      )
        return;
      event.preventDefault();
      flushSync(() => setExpanded(true));
      input.current?.focus();
    };
    document.addEventListener('keydown', focus);
    return () => document.removeEventListener('keydown', focus);
  }, [shortcut]);

  /**
   * Shows the field, if a narrow header hides it, and focuses it at once:
   * phones only raise the keyboard for focus given during the tap.
   */
  function expand() {
    flushSync(() => setExpanded(true));
    input.current?.focus();
  }
  function reset() {
    generation.current++;
    answered.current = '';
    cancelSearch();
    setQuery('');
    setResults([]);
    setActive(-1);
    setListOpen(false);
    setStatus('');
    setError('');
  }
  function choose(listing: Listing) {
    reset();
    setExpanded(false);
    input.current?.blur();
    onChoose(listing);
  }
  /** Enter before the results arrive searches at once and charts the best match. */
  async function submit() {
    const chosen = results[active] ?? results[0];
    if (chosen) return choose(chosen);
    if (!text) return;
    // The search typed so far is replaced by this one.
    clearTimeout(timer.current);
    const current = ++generation.current;
    cancelSearch();
    setStatus(
      hostedPreview ? 'Searching sample stocks…' : 'Searching Yahoo Finance…',
    );
    try {
      const matches = await search(text);
      if (current !== generation.current) return;
      if (matches[0]) choose(matches[0]);
      else
        setStatus(
          'No stocks or ETFs found on the US, Indian, UK, Hong Kong or Japanese markets. Try a ticker such as AAPL or RELIANCE.NS.',
        );
    } catch (reason) {
      if (
        current !== generation.current ||
        (reason instanceof ProviderError && reason.category === 'cancelled')
      )
        return;
      setStatus('');
      setError(failure(reason));
    }
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!results.length) return;
      event.preventDefault();
      setListOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) =>
        Math.min(results.length - 1, Math.max(0, index + step)),
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      // Escape closes the list first, then clears the text, then leaves.
      event.preventDefault();
      if (listOpen && (results.length || status || error)) setListOpen(false);
      else if (query) reset();
      else {
        setExpanded(false);
        input.current?.blur();
      }
    }
  }

  const listId = `${id}-list`;
  const statusId = `${id}-status`;
  const showList = listOpen && text !== '' && results.length > 0;
  const showMenu = listOpen && text !== '' && (showList || status || error);
  const label =
    variant === 'hero'
      ? 'Search a stock to chart'
      : 'Quick chart: search stocks';
  return (
    <div
      className={`symbol-search ${variant}${expanded ? ' is-expanded' : ''}`}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null))
          return;
        setListOpen(false);
        if (!query) setExpanded(false);
      }}
    >
      {variant === 'header' && (
        <button
          type="button"
          className="icon-button symbol-search-toggle"
          aria-label="Search stocks"
          aria-expanded={expanded}
          onClick={expand}
        >
          <SearchIcon />
        </button>
      )}
      <div className="symbol-search-field">
        <SearchIcon />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={
            showList && active >= 0 ? `${id}-option-${active}` : undefined
          }
          aria-describedby={showMenu ? statusId : undefined}
          placeholder={
            variant === 'hero' ? 'Company name or ticker' : 'Search any stock'
          }
          maxLength={40}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          value={query}
          onFocus={() => setListOpen(true)}
          onChange={(event) => {
            generation.current++;
            answered.current = '';
            setQuery(event.target.value);
            setResults([]);
            setActive(-1);
            setListOpen(true);
            setStatus('');
            setError('');
          }}
          onKeyDown={onKeyDown}
        />
        {variant === 'header' && !query && (
          <kbd className="symbol-search-key" aria-hidden="true">
            /
          </kbd>
        )}
        {variant === 'hero' && (
          <button
            type="button"
            className="primary symbol-search-go"
            disabled={!text}
            onClick={() => void submit()}
          >
            Chart it
          </button>
        )}
      </div>
      <div className="symbol-search-menu" hidden={!showMenu}>
        <p
          id={statusId}
          className={`small symbol-search-status${error ? ' is-error' : ''}`}
          role={error ? 'alert' : 'status'}
        >
          {error || status}
        </p>
        <ul id={listId} role="listbox" aria-label="Matching stocks">
          {showList &&
            results.map((listing, index) => {
              const market = yahooMarketOf(listing.symbol);
              return (
                <li
                  key={listing.id}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(listing)}
                >
                  <span className="symbol-ticker">{listing.symbol}</span>
                  <span className="symbol-name">{listing.name ?? ''}</span>
                  <span className="symbol-place">
                    {[listing.exchange, marketNames[market]]
                      .filter(
                        (part, at, all) => part && all.indexOf(part) === at,
                      )
                      .join(' · ')}
                  </span>
                </li>
              );
            })}
        </ul>
      </div>
      {variant === 'hero' && (
        <div
          className="symbol-search-picks"
          role="group"
          aria-label="Popular stocks"
        >
          <span className="small">Popular:</span>
          {popularStocks.map(({ label: name, listing }) => (
            <button
              key={listing.id}
              type="button"
              className="chip"
              aria-label={`Chart ${name} (${listing.symbol})`}
              onClick={() => choose(listing)}
            >
              {name}
              <span aria-hidden="true">{listing.symbol}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="symbol-search-icon">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
