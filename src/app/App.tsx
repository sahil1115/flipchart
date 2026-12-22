import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { PwaControls } from '../pwa/PwaControls';
import { GlassPanel } from '../components/GlassPanel';
import { SettingsMenu } from '../components/SettingsMenu';
import { SymbolSearch } from '../components/SymbolSearch';
import { TypographyContext } from '../themes/TypographyContext';
import {
  applyTypography,
  defaultTypography,
  readTypographyPreference,
} from '../storage/typography-preference';
import type { Dataset, Listing } from '../data/types';
import { loadDemo } from '../demo/load';
import { useWorkspace } from '../state/workspace';
import {
  applyTheme,
  loadThemeFont,
  resolveTheme,
  themeFontReady,
} from '../themes/themes';
import {
  readThemePreference,
  writeThemePreference,
} from '../storage/theme-preference';
import {
  defaultWorkspacePreference,
  resetPreferences,
} from '../storage/workspace-preference';
import { DatasetRepository } from '../storage/datasets';
import type { LibrarySnapshot } from '../storage/datasets';
import { CsvImportPanel } from '../import-export/CsvImportPanel';
import { DatasetWorkspace } from '../features/dashboard/DatasetWorkspace';
import { Landing } from '../features/dashboard/Landing';
import { StockStrip } from '../features/dashboard/StockStrip';
import { stockName } from '../features/dashboard/stock-name';
import { requireOnline, useOnline } from '../pwa/network';
import { digest, QuoteStore } from '../watchlist/quotes';
import { useWatchlist } from '../watchlist/useWatchlist';
import { ProviderPanel } from '../features/settings/ProviderPanel';
import { CorrelationPage } from '../features/correlation/CorrelationPage';
import { RotationPage } from '../features/rotation/RotationPage';
import { PerformancePage } from '../features/performance/PerformancePage';
import { SeasonalityPanel } from '../features/seasonality/SeasonalityPanel';
import type { StockSection } from '../features/dashboard/StockInsights';
import { QuantPage } from '../features/quant/QuantPage';
import { PairPage } from '../features/pairs/PairPage';
import { AlphaVantageProvider } from '../providers/alpha-vantage';
import { TwelveDataProvider } from '../providers/twelve-data';
import {
  YahooFinanceProvider,
  yahooListing,
  yahooMarketOf,
} from '../providers/yahoo-finance';
import type { ConnectedProvider } from '../providers/twelve-data';
import { historyRequest, LiveSession } from '../providers/live-session';
import type { HistoryWindow } from '../providers/live-session';
import { popularStocks } from '../components/popular-stocks';
import { ProviderError } from '../providers/types';
import type { HistoryRequest } from '../providers/types';
import { useDashboard } from '../state/dashboard';
import { readCredential } from '../storage/provider-credential';
import { hostedPreview, yahooName } from '../sample/preview';
import {
  datasetAddress,
  formatAddress,
  home as homeAddress,
  onPlainClick,
  pageNames,
  parseAddress,
  sameView,
} from './address';
import type { Address, Page } from './address';

type Settled =
  | { status: 'initial' | 'error' }
  /** `window` is the history a Yahoo chart was asked for, a year if absent. */
  | {
      status: 'ready';
      dataset: Dataset;
      window?: HistoryWindow | undefined;
    };
type LoadState =
  | Settled
  | {
      status: 'loading';
      /** The stock being charted; none for the demo. */
      stock?: { symbol: string; window: HistoryWindow };
      /** What was showing, put back if this load fails or is abandoned. */
      previous: Settled;
    };
/** What the address bar stands for: an address, or a dataset kept here. */
interface View {
  address: Address;
  /** A dataset no address can load, remembered by its history entry. */
  dataset: string | null;
}
/** Brings one card of the Quant page into view, for the keyboard as well. */
function showSection(section: StockSection) {
  const title = document.getElementById(`${section}-title`);
  if (!title) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
  title.closest('article')?.scrollIntoView();
}
const bare = (page: Page): Address => ({ ...homeAddress, page });
const windowYears = (window: HistoryWindow = '1Y') =>
  Number(window.slice(0, -1));
/** The dataset a history entry remembers; see View. */
function entryDataset(): string | null {
  const state: unknown = history.state;
  return typeof state === 'object' &&
    state !== null &&
    'dataset' in state &&
    typeof state.dataset === 'string'
    ? state.dataset
    : null;
}
/** What is on the Chart page, or was before the load in progress. */
const settled = (state: LoadState): Settled =>
  state.status === 'loading' ? state.previous : state;
const historyName = (window: HistoryWindow) =>
  window === '1Y' ? 'a year' : `${windowYears(window)} years`;
const listingOf = (symbol: string) =>
  yahooListing(symbol, yahooMarketOf(symbol));
/** Daily Yahoo history for the chart plus the indicators' warm-up. */
const chartRequest = (
  listing: Listing,
  session: LiveSession,
  warmupBars: number,
  window: HistoryWindow = '1Y',
): HistoryRequest => ({
  ...historyRequest(listing, window, 'raw', session.accessProfile, warmupBars),
  adjustment: 'unknown',
});

/** A page's tab. It is a link, so it also opens in a new browser tab. */
function PageTab({
  href,
  current,
  onOpen,
  children,
}: {
  href: string;
  current: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      aria-current={current ? 'page' : undefined}
      onClick={(event) => onPlainClick(event, onOpen)}
    >
      {children}
    </a>
  );
}

export function App({
  demoLoader = loadDemo,
  repository,
  provider,
}: {
  demoLoader?: () => Promise<Dataset>;
  repository?: DatasetRepository;
  provider?: ConnectedProvider;
}) {
  const [store] = useState(() => repository ?? new DatasetRepository());
  const [connection, setConnection] = useState(() => {
    const saved = readCredential();
    return {
      saved,
      session: new LiveSession(
        provider ?? new TwelveDataProvider(),
        saved.credential,
      ),
    };
  });
  const live = connection.session;
  /** Quick search always looks on Yahoo, whichever provider is connected. */
  const [finder] = useState(
    () =>
      new LiveSession(
        provider?.id === 'yahoo-finance'
          ? provider
          : new YahooFinanceProvider(),
      ),
  );
  const findStocks = useCallback(
    (query: string) => finder.search(query, { market: 'all' }),
    [finder],
  );
  const cancelFind = useCallback(() => finder.cancelSearch(), [finder]);
  useEffect(() => () => finder.cancel(), [finder]);
  const online = useOnline();
  /** The stocks saved to the home page, and this session's prices for them. */
  const watchlist = useWatchlist();
  const [quoteStore] = useState(
    () =>
      new QuoteStore(async (listing, bars, signal) => {
        requireOnline();
        return finder.provider.getOHLCV(
          chartRequest(listing, finder, bars),
          '',
          signal,
        );
      }),
  );
  const quotes = useSyncExternalStore(
    quoteStore.subscribe,
    quoteStore.snapshot,
  );
  const [providerOpen, setProviderOpen] = useState(false);
  const [warmupBars, setWarmupBars] = useState(500);
  const [nativeWarmupBars, setNativeWarmupBars] = useState(500);
  const historyRequirement = useCallback((bars: number, nativeBars: number) => {
    setWarmupBars(bars);
    setNativeWarmupBars(nativeBars);
  }, []);
  const [library, setLibrary] = useState<LibrarySnapshot>(() =>
    store.snapshot(),
  );
  /** The view in the address bar; `go` changes both. */
  const [address, setAddress] = useState<Address>(
    () => parseAddress(location.hash) ?? homeAddress,
  );
  const page = address.page;
  // A stock in the address is on its way from the first paint, so the home
  // page neither flashes past nor asks for the saved stocks' prices.
  const [state, setState] = useState<LoadState>(() =>
    page === 'workspace' && address.stocks[0]
      ? {
          status: 'loading',
          stock: {
            symbol: address.stocks[0],
            window: `${address.years ?? 1}Y` as HistoryWindow,
          },
          previous: { status: 'initial' },
        }
      : { status: 'initial' },
  );
  /** True once a dataset kept from an earlier visit had its chance to open. */
  const [restored, setRestored] = useState(false);
  const [notice, setNotice] = useState(address.problem ?? '');
  /** The load a failure notice offers to repeat. */
  const [retry, setRetry] = useState<{
    notice: string;
    listing: Listing;
    window: HistoryWindow;
  } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const [working, setWorking] = useState(false);
  const [preferenceWarning, setPreferenceWarning] = useState('');
  const [preference, setPreference] = useState(readThemePreference);
  const [typography, setTypography] = useState(readTypographyPreference);
  const generation = useRef(0);
  // Bumped when a theme's web font finishes loading; the fresh theme object
  // makes the canvas charts re-apply their font with real glyph metrics.
  const [fontRevision, setFontRevision] = useState(0);
  const theme = useMemo(
    () => ({
      ...resolveTheme(preference.themeId, preference.terminal),
      fontRevision,
    }),
    [preference.themeId, preference.terminal, fontRevision],
  );
  useEffect(() => {
    if (themeFontReady(theme)) return;
    let current = true;
    void loadThemeFont(theme).then(() => {
      // Only re-render once the font is usable; a failed load must not loop.
      if (current && themeFontReady(theme))
        setFontRevision((revision) => revision + 1);
    });
    return () => {
      current = false;
    };
  }, [theme]);
  const preferenceSaved = useWorkspace((value) => value.preferenceSaved);
  /** The Monthly returns page's own stock, independent of the Chart page. */
  const [monthlyDataset, setMonthlyDataset] = useState<Dataset | null>(null);
  /** The Quant analysis page's own stock, also independent of the Chart page. */
  const [quantDataset, setQuantDataset] = useState<Dataset | null>(null);
  /** The last pair checked, so the Pair check reopens on it. */
  const [pair, setPair] = useState<Address | null>(null);
  /** The history entry last shown, so one move is not followed twice. */
  const entry = useRef('');
  const markEntry = () => {
    entry.current = `${location.hash} ${entryDataset() ?? ''}`;
  };
  /**
   * Puts a view in the address bar. A different view gets its own history
   * entry; `replace`, or another spelling of the same one, does not.
   */
  function go({ address: next, dataset: id }: View, replace = false) {
    const hash = formatAddress(next);
    const now = parseAddress(location.hash);
    if (location.hash !== hash || entryDataset() !== id) {
      const respelled =
        now !== null && now.stocks.length > 0 && sameView(next, now);
      history[replace || respelled ? 'replaceState' : 'pushState'](
        id === null ? null : { dataset: id },
        '',
        `${location.pathname}${location.search}${hash}`,
      );
    }
    markEntry();
    setAddress(next);
  }
  /** Where the Chart page is, for what it shows or is loading. */
  function chartView(shown: LoadState = state): View {
    const stock =
      shown.status === 'loading'
        ? shown.stock
        : shown.status === 'ready' &&
            shown.dataset.metadata.provider === 'yahoo-finance'
          ? {
              symbol: shown.dataset.metadata.listing.symbol,
              window: shown.window,
            }
          : undefined;
    if (stock)
      return {
        address: {
          page: 'workspace',
          stocks: [stock.symbol],
          years: windowYears(stock.window),
        },
        dataset: null,
      };
    return {
      address: homeAddress,
      dataset: shown.status === 'ready' ? shown.dataset.metadata.id : null,
    };
  }
  /** Where a page with its own stock is, for the stock it shows. */
  function stockView(
    page: 'monthly' | 'quant',
    shown: Dataset | null = page === 'monthly' ? monthlyDataset : quantDataset,
  ): View {
    const address = shown && datasetAddress(page, shown);
    return {
      address: address ?? bare(page),
      dataset: shown && !address ? shown.metadata.id : null,
    };
  }
  const viewOf = (page: Page): View =>
    page === 'workspace'
      ? chartView()
      : page === 'monthly' || page === 'quant'
        ? stockView(page)
        : {
            address: (page === 'pairs' && pair) || bare(page),
            dataset: null,
          };
  const showPage = (next: Page) => go(viewOf(next));
  const hrefOf = (next: Page) => formatAddress(viewOf(next).address) || '#';
  /** Corrects the Chart page's address after its chart changed by itself. */
  function settle(shown: Settled) {
    setState(shown);
    if (parseAddress(location.hash)?.page === 'workspace')
      go(chartView(shown), true);
  }
  /** Gives a dataset just opened on the Chart page its history entry. */
  function opened(dataset: Dataset) {
    if (parseAddress(location.hash)?.page === 'workspace')
      go(chartView({ status: 'ready', dataset }));
  }
  /** Shows a stock on Monthly returns or Quant analysis. */
  function showStock(page: 'monthly' | 'quant', next: Dataset) {
    const first = !(page === 'monthly' ? monthlyDataset : quantDataset);
    (page === 'monthly' ? setMonthlyDataset : setQuantDataset)(next);
    // The empty form is not worth going back to.
    go(
      stockView(page, next),
      first && !address.stocks.length && entryDataset() === null,
    );
  }
  // Browser tabs, bookmarks and the history list tell the stocks apart.
  const charted = state.status === 'ready' ? state.dataset.metadata : null;
  const title =
    page === 'workspace'
      ? charted
        ? `${charted.listing.symbol} chart`
        : state.status === 'loading' && state.stock
          ? `${state.stock.symbol} chart`
          : null
      : [address.stocks.join(' and '), pageNames[page]]
          .filter(Boolean)
          .join(' · ');
  useEffect(() => {
    document.title = title
      ? `${title} · FlipChart`
      : 'FlipChart · A clearer view of the market';
  }, [title]);
  /**
   * Opens a page from a card. The card is hidden then, so the page starts at
   * its top and focus moves to it.
   */
  function enterPage(next: Page, view = viewOf(next)) {
    go(view);
    window.scrollTo({ top: 0 });
    document.getElementById('workspace')?.focus({ preventScroll: true });
  }
  useEffect(() => {
    applyTheme(theme, preference.reducedEffects);
  }, [theme, preference.reducedEffects]);
  useEffect(() => applyTypography(typography), [typography]);
  useEffect(() => () => live.clearCache(), [live]);
  const restore = useEffectEvent((snapshot: LibrarySnapshot, token: number) => {
    setLibrary(snapshot);
    setRestored(true);
    const find = (id: string | null) =>
      snapshot.datasets.find((dataset) => dataset.metadata.id === id);
    // An import copied to one of these pages is only named by its entry.
    const copied = find(entryDataset());
    if (copied && page === 'monthly') setMonthlyDataset(copied);
    if (copied && page === 'quant') setQuantDataset(copied);
    // A stock in the address comes before the dataset kept from last time.
    if (token !== generation.current || state.status === 'loading') return;
    const selected = find(snapshot.selectedId);
    if (selected) settle({ status: 'ready', dataset: selected });
    else if (page === 'workspace' && !address.problem && !address.stocks.length)
      go(chartView(), true);
  });
  useEffect(() => {
    let cancelled = false;
    const token = generation.current;
    void store.initialize().then((snapshot) => {
      if (!cancelled) restore(snapshot, token);
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  // The data-source drawer sits directly below the sticky header.
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const update = () =>
      document.documentElement.style.setProperty(
        '--header-height',
        `${header.getBoundingClientRect().height}px`,
      );
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  async function activate(dataset: Dataset, token = ++generation.current) {
    live.cancel();
    setProviderOpen(false);
    setState({ status: 'ready', dataset });
    opened(dataset);
    setImportOpen(false);
    setWorking(true);
    try {
      await store.save(dataset);
      setLibrary(store.snapshot());
    } catch {
      if (token === generation.current)
        setNotice(
          'The dataset could not be added to the library. Please check its metadata.',
        );
    } finally {
      if (token === generation.current) setWorking(false);
    }
  }
  async function tryDemo() {
    live.cancel();
    setProviderOpen(false);
    const token = ++generation.current;
    setNotice('');
    setImportOpen(false);
    setState((shown) => ({ status: 'loading', previous: settled(shown) }));
    try {
      const dataset = await demoLoader();
      if (token === generation.current) await activate(dataset, token);
    } catch {
      if (token === generation.current) setState({ status: 'error' });
    }
  }
  async function libraryAction(
    operation: () => Promise<LibrarySnapshot>,
    action: () => void = () => {},
  ) {
    live.cancel();
    const token = ++generation.current;
    setWorking(true);
    try {
      await operation();
      setLibrary(store.snapshot());
      if (token === generation.current) {
        action();
      }
    } catch {
      if (token === generation.current)
        setNotice(
          'The library action could not be completed. Please try again.',
        );
    } finally {
      if (token === generation.current) setWorking(false);
    }
  }
  /** Closes the chart, leaving the home page. */
  function leaveChart() {
    live.cancel();
    setProviderOpen(false);
    setState({ status: 'initial' });
    setImportOpen(false);
    setNotice('');
    void libraryAction(() => store.select(null));
  }
  function home() {
    go({ address: homeAddress, dataset: null });
    leaveChart();
  }
  /** Opens a dataset from the library on the Chart page. */
  function openKept(item: Dataset) {
    void libraryAction(
      () => store.select(item.metadata.id),
      () => {
        setState({ status: 'ready', dataset: item });
        opened(item);
        setImportOpen(false);
      },
    );
  }
  /** Drops a chart still loading, for the panel that was opened instead. */
  function abandonLoad() {
    if (state.status !== 'loading') return;
    live.cancel();
    settle(state.previous);
  }
  const dataset = state.status === 'ready' ? state.dataset : null;
  const atHome =
    page === 'workspace' && state.status === 'initial' && !importOpen;
  const boardOpen = restored && atHome;
  const yahooStocks = useMemo(
    () =>
      watchlist.entries
        .filter((entry) => entry.provider === 'yahoo-finance')
        .map((entry) => entry.listing),
    [watchlist.entries],
  );
  // Saved stocks are the only prices the app asks for by itself, and only
  // while the home page shows them.
  useEffect(() => {
    if (boardOpen && watchlist.autoPrices && online)
      quoteStore.request(yahooStocks, warmupBars);
  }, [
    boardOpen,
    online,
    quoteStore,
    warmupBars,
    watchlist.autoPrices,
    yahooStocks,
  ]);
  useEffect(() => {
    if (!boardOpen) return;
    return () => quoteStore.stop();
  }, [boardOpen, quoteStore]);
  // A saved stock's chart also brings its card up to date.
  useEffect(() => {
    if (
      dataset?.metadata.provider === 'yahoo-finance' &&
      yahooStocks.some(({ id }) => id === dataset.metadata.listing.id)
    )
      quoteStore.put(dataset);
  }, [dataset, quoteStore, yahooStocks]);
  /** The saved stocks for the Performance page, sharing the home page's prices. */
  const savedForPerformance = useMemo(
    () => ({
      stocks: yahooStocks,
      quotes,
      online,
      autoPrices: watchlist.autoPrices,
      request: (listings: readonly Listing[], force = false) =>
        quoteStore.request(listings, warmupBars, force),
    }),
    [yahooStocks, quotes, online, watchlist.autoPrices, quoteStore, warmupBars],
  );
  // Requests made for the Performance page end when it closes.
  useEffect(() => {
    if (page !== 'performance') return;
    return () => quoteStore.stop();
  }, [page, quoteStore]);
  function addStocks(listings: Listing[]) {
    watchlist.addAll(
      listings.map((listing) => ({ provider: 'yahoo-finance', listing })),
    );
    if (online) quoteStore.request(listings, warmupBars);
  }
  function toggleSaved({ metadata: { listing, provider: id } }: Dataset) {
    if (watchlist.has(listing.id)) watchlist.remove(listing.id);
    else if (id) watchlist.addAll([{ provider: id, listing }]);
  }
  /** The home page's heading when it opens on saved stocks. */
  const summary =
    atHome && watchlist.entries.length
      ? yahooStocks.some(({ id }) => {
          const quote = quotes.get(id);
          return quote?.status === 'loading' && !quote.dataset;
        })
        ? { headline: 'Your stocks.', detail: 'Getting their latest prices…' }
        : (digest(
            yahooStocks.flatMap(({ id }) => quotes.get(id)?.dataset ?? []),
            (item) => stockName(item.metadata.listing),
          ) ?? {
            headline: 'Your stocks.',
            detail: 'Choose one to chart it, or get their latest prices below.',
          })
      : null;
  /** A first visit: no saved stocks, no chart, so the hero is the title. */
  const firstVisit = atHome && !summary;
  /**
   * The home page's live chart needs no request: the bundled demo locally,
   * where nothing is fetched until you choose, or Apple's sample prices,
   * generated in the browser, in the hosted preview.
   */
  const previewStock = popularStocks[0]!.listing;
  const loadPreview = useCallback(async () => {
    if (!hostedPreview) return loadDemo();
    const session = new LiveSession(new YahooFinanceProvider());
    return session.load(chartRequest(previewStock, session, 0));
  }, [previewStock]);
  const source: {
    name: string;
    symbol: string | null;
    tone: 'live' | 'local' | 'idle';
  } = !dataset
    ? { name: 'Connect data', symbol: null, tone: 'idle' }
    : dataset.metadata.mode === 'live'
      ? {
          name:
            dataset.metadata.provider === 'yahoo-finance'
              ? yahooName
              : dataset.metadata.provider === 'alpha-vantage'
                ? 'Alpha Vantage'
                : 'Twelve Data',
          symbol: dataset.metadata.listing.symbol,
          tone: 'live',
        }
      : {
          name: dataset.metadata.mode === 'demo' ? 'Demo' : 'CSV',
          symbol: dataset.metadata.listing.symbol,
          tone: 'local',
        };
  function openImport() {
    live.cancel();
    abandonLoad();
    setProviderOpen(false);
    ++generation.current;
    setWorking(false);
    setImportOpen(true);
    setNotice('');
  }
  function openProvider() {
    abandonLoad();
    ++generation.current;
    setWorking(false);
    setProviderOpen(true);
    setImportOpen(false);
    setNotice('');
  }
  function closeProvider() {
    setProviderOpen(false);
    pillRef.current?.focus();
  }
  function switchProvider(id: string) {
    if (id === live.provider.id) return;
    live.disconnect();
    connectionChanged();
    const selectedProvider =
      id === 'yahoo-finance'
        ? new YahooFinanceProvider()
        : id === 'alpha-vantage'
          ? new AlphaVantageProvider()
          : new TwelveDataProvider();
    const saved = readCredential(selectedProvider.id);
    setConnection({
      saved,
      session: new LiveSession(selectedProvider, saved.credential),
    });
  }
  /**
   * Charts a stock from the quick search in one step: a year of daily Yahoo
   * history plus the indicators' warm-up, on the Chart page. Another
   * provider's connection is swapped for Yahoo, as choosing Yahoo in the
   * data-source drawer would. A failure keeps the chart that was showing.
   */
  async function chartStock(listing: Listing, window: HistoryWindow = '1Y') {
    const previous = settled(state);
    let session = live;
    const switched = live.provider.id !== 'yahoo-finance';
    if (switched) {
      live.disconnect();
      const yahoo =
        provider?.id === 'yahoo-finance'
          ? provider
          : new YahooFinanceProvider();
      session = new LiveSession(yahoo);
      setConnection({ saved: readCredential(yahoo.id), session });
    } else live.cancel();
    const token = ++generation.current;
    setProviderOpen(false);
    setImportOpen(false);
    setNotice('');
    setWorking(false);
    const loading: LoadState = {
      status: 'loading',
      stock: { symbol: listing.symbol, window },
      previous,
    };
    go(chartView(loading));
    const request = chartRequest(listing, session, warmupBars, window);
    const known = quoteStore.fresh(listing.id);
    const range = known?.metadata.requestedRange;
    globalThis.scrollTo({ top: 0 });
    if (
      known &&
      range &&
      range.from <= request.from &&
      range.to === request.to
    ) {
      setState({ status: 'ready', dataset: known, window });
      void store.select(null).then(() => setLibrary(store.snapshot()));
      return;
    }
    setState(loading);
    try {
      const dataset = await session.load(request);
      if (token !== generation.current) return;
      setState({ status: 'ready', dataset, window });
      void store.select(null).then(() => setLibrary(store.snapshot()));
    } catch (error) {
      if (
        token !== generation.current ||
        (error instanceof ProviderError && error.category === 'cancelled')
      )
        return;
      const keep =
        previous.status === 'ready' &&
        !(switched && previous.dataset.metadata.mode === 'live');
      // With no chart to go back to, the address keeps the stock, so a
      // reload tries it again.
      if (keep) settle(previous);
      else setState({ status: 'initial' });
      const message = `${listing.symbol} could not be charted. ${
        error instanceof ProviderError ? error.message : 'The request failed.'
      }${keep ? ' Your current chart is unchanged.' : ''}`;
      setNotice(message);
      setRetry({ notice: message, listing, window });
    }
  }
  /** Shows what the address asks for, after Back, Forward or a new address. */
  const follow = useEffectEvent(() => {
    const before = entry.current;
    markEntry();
    if (entry.current === before) return;
    const next = parseAddress(location.hash);
    if (!next) return;
    setAddress(next);
    const id = entryDataset();
    const kept = id
      ? library.datasets.find((item) => item.metadata.id === id)
      : undefined;
    const [symbol] = next.stocks;
    if (next.page === 'workspace') {
      const shown = chartView();
      if (symbol) {
        if (!sameView(shown.address, next))
          void chartStock(
            listingOf(symbol),
            `${next.years ?? 1}Y` as HistoryWindow,
          );
      } else if (shown.address.stocks.length || shown.dataset !== id) {
        if (kept) openKept(kept);
        else leaveChart();
      } else if (state.status === 'loading') leaveChart();
    } else if (!symbol && !next.problem) {
      // A page loads the stocks its address names; without any, it goes on
      // showing what it has, under that one's address.
      if (next.page !== 'monthly' && next.page !== 'quant')
        go(viewOf(next.page), true);
      else if (id === null) go(stockView(next.page), true);
      else if (stockView(next.page).dataset !== id)
        (next.page === 'monthly' ? setMonthlyDataset : setQuantDataset)(
          kept ?? null,
        );
    }
    if (next.problem) setNotice(next.problem);
  });
  useEffect(() => {
    const sync = () => follow();
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);
  /** Charts the stock the app was opened on: a reload, bookmark or new tab. */
  const start = useEffectEvent(() => {
    markEntry();
    if (state.status === 'loading' && state.stock)
      void chartStock(listingOf(state.stock.symbol), state.stock.window);
  });
  useEffect(() => {
    const timer = setTimeout(() => start(), 0);
    return () => clearTimeout(timer);
  }, []);
  function updatePreference(next: typeof preference) {
    setPreference(next);
    setPreferenceWarning(
      writeThemePreference(next)
        ? ''
        : 'Browser storage is unavailable. Appearance applies for this session.',
    );
  }
  function clearCache() {
    void libraryAction(
      () => {
        live.clearCache();
        quoteStore.clear();
        return store.clear();
      },
      () => {
        settle({ status: 'initial' });
        setImportOpen(false);
        setNotice(
          'Dataset caches and recent listings cleared. Appearance, chart view and saved key preferences retained.',
        );
      },
    );
  }
  function connectionChanged() {
    ++generation.current;
    setWorking(false);
    const shown = settled(state);
    if (shown.status === 'ready' && shown.dataset.metadata.mode === 'live')
      settle({ status: 'initial' });
    else if (state.status === 'loading') settle(shown);
  }
  function resetSavedPreferences() {
    const saved = resetPreferences();
    useDashboard.getState().reset();
    setTypography({ ...defaultTypography });
    setPreference({
      version: 1,
      themeId: 'glass-light',
      reducedEffects: false,
    });
    useWorkspace.setState({
      chartStyle: defaultWorkspacePreference.chartStyle,
      range: defaultWorkspacePreference.range,
      resetRevision: useWorkspace.getState().resetRevision + 1,
      preferenceSaved: saved,
    });
    setPreferenceWarning(
      saved
        ? ''
        : 'Preferences reset for this session; browser storage is unavailable.',
    );
    setNotice(
      'Appearance, chart view, panel layout and parameter preferences reset. Saved datasets and the current selection were retained.',
    );
  }

  return (
    <TypographyContext value={typography}>
      <div className={`app-shell${dataset ? ' has-dataset' : ''}`}>
        <a
          className="skip-link"
          href="#workspace"
          onClick={(event) => {
            // Moving the focus is all it does; the address names the view.
            event.preventDefault();
            document.getElementById('workspace')?.focus();
          }}
        >
          Skip to workspace
        </a>
        <header className="app-header" ref={headerRef}>
          <a
            href="#"
            className="brand"
            aria-label="FlipChart home"
            onClick={(event) => onPlainClick(event, home)}
          >
            <span className="brand-mark" aria-hidden="true">
              F<span />
            </span>
            <span>
              FlipChart<span className="brand-caption">A clearer view</span>
            </span>
          </a>
          <nav className="page-tabs" aria-label="Pages">
            <PageTab
              href={hrefOf('workspace')}
              current={page === 'workspace'}
              onOpen={() => showPage('workspace')}
            >
              Chart
            </PageTab>
            <PageTab
              href={hrefOf('correlation')}
              current={page === 'correlation' || page === 'pairs'}
              onOpen={() => showPage('correlation')}
            >
              Correlation
            </PageTab>
            <PageTab
              href={hrefOf('rotation')}
              current={page === 'rotation'}
              onOpen={() => showPage('rotation')}
            >
              Sector rotation
            </PageTab>
            <PageTab
              href={hrefOf('performance')}
              current={page === 'performance'}
              onOpen={() => showPage('performance')}
            >
              Performance
            </PageTab>
            <PageTab
              href={hrefOf('monthly')}
              current={page === 'monthly'}
              onOpen={() => showPage('monthly')}
            >
              Monthly returns
            </PageTab>
            <PageTab
              href={hrefOf('quant')}
              current={page === 'quant'}
              onOpen={() => showPage('quant')}
            >
              Quant analysis
            </PageTab>
          </nav>
          <div className="header-actions">
            <SymbolSearch
              variant="header"
              search={findStocks}
              cancelSearch={cancelFind}
              onChoose={(listing) => void chartStock(listing)}
              shortcut={!providerOpen}
            />
            <button
              ref={pillRef}
              className={`source-pill ${source.tone}${source.symbol ? ' has-symbol' : ''}`}
              aria-label={`Data source: ${source.name}${source.symbol ? ` · ${source.symbol}` : ''}`}
              aria-expanded={providerOpen}
              aria-controls="data-source"
              onClick={() => (providerOpen ? closeProvider() : openProvider())}
            >
              <span className="status-dot" aria-hidden="true" />
              <span className="source-name">{source.name}</span>
              {source.symbol && (
                <>
                  <span className="source-sep" aria-hidden="true">
                    ·
                  </span>
                  <strong>{source.symbol}</strong>
                </>
              )}
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <SettingsMenu
              theme={theme}
              preference={preference}
              onPreference={updatePreference}
              typography={typography}
              onTypography={setTypography}
              working={working}
              onResetPreferences={resetSavedPreferences}
              onClearCache={clearCache}
            />
          </div>
        </header>
        <ProviderPanel
          key={live.provider.id}
          open={providerOpen}
          session={live}
          saved={connection.saved}
          watchlist={watchlist}
          activeDataset={dataset}
          warmupBars={warmupBars}
          nativeWarmupBars={nativeWarmupBars}
          onIntent={() => {
            const token = ++generation.current;
            setWorking(false);
            return token;
          }}
          onConnectionChanged={connectionChanged}
          onClose={closeProvider}
          onProvider={switchProvider}
          onDataset={(item, token, window) => {
            if (token !== generation.current) return;
            const kept = settled(state);
            // A refresh keeps the length of history the chart was loaded with.
            const ready: Settled = {
              status: 'ready',
              dataset: item,
              window:
                window ?? (kept.status === 'ready' ? kept.window : undefined),
            };
            setState(ready);
            setImportOpen(false);
            go(chartView(ready));
            void store.select(null).then(() => setLibrary(store.snapshot()));
          }}
          onRefreshFailure={(token) => {
            if (token !== generation.current) return;
            setState((previous) =>
              previous.status === 'ready' &&
              previous.dataset.metadata.mode === 'live'
                ? {
                    ...previous,
                    dataset: {
                      ...previous.dataset,
                      metadata: {
                        ...previous.dataset.metadata,
                        freshness: 'stale',
                      },
                    },
                  }
                : previous,
            );
          }}
        />
        <main id="workspace" tabIndex={-1}>
          <PwaControls />
          {/* A first visit opens on the hero, whose title is the page title. */}
          {!firstVisit && (
            <div className="workspace-heading">
              <div>
                <p className="eyebrow">
                  {summary ? 'YOUR STOCKS' : 'YOUR MARKET WORKSPACE'}
                </p>
                <h1>
                  {summary
                    ? summary.headline
                    : dataset
                      ? 'Price, in perspective.'
                      : 'Start with a clearer view.'}
                </h1>
                <p className="intro">
                  {summary
                    ? summary.detail
                    : 'Chart a stock, then see what moves with it, which sectors lead and how risky it is, all worked out in your browser.'}
                </p>
              </div>
              {!summary && (
                <span className="phase-badge">
                  Prices · volume · independent calculations
                </span>
              )}
            </div>
          )}
          {/* The GitHub Pages copy is static, so it has no Yahoo relay. */}
          {hostedPreview && (
            <div className="notice" role="note">
              <span>
                <strong>This is just a preview.</strong> Every page works, on
                generated sample prices instead of real market data.{' '}
                <a
                  href="https://github.com/sahil1115/flipchart#run-locally"
                  target="_blank"
                  rel="noreferrer"
                >
                  Run FlipChart locally
                </a>{' '}
                for live prices.
              </span>
            </div>
          )}
          {library.warning && (
            <div className="notice" role="status">
              {library.warning}
            </div>
          )}
          {(preferenceWarning || !preferenceSaved) && (
            <div className="notice" role="status">
              {preferenceWarning ||
                'Chart preferences apply for this session only; browser storage is unavailable.'}
            </div>
          )}
          {!watchlist.stored && (
            <div className="notice" role="status">
              Your stocks apply for this session only; browser storage is
              unavailable.
            </div>
          )}
          {notice && (
            <div className="notice" role="status">
              <span>
                {notice}{' '}
                {retry?.notice === notice && (
                  <button
                    className="link-button"
                    disabled={!online}
                    onClick={() => void chartStock(retry.listing, retry.window)}
                  >
                    Try again
                  </button>
                )}
              </span>
              <button
                aria-label="Dismiss message"
                onClick={() => setNotice('')}
              >
                ×
              </button>
            </div>
          )}
          {(page === 'correlation' || page === 'pairs') && (
            <nav className="sub-tabs" aria-label="Correlation pages">
              {(
                [
                  ['correlation', 'Heatmap'],
                  ['pairs', 'Pair check'],
                ] as const
              ).map(([id, label]) => (
                <PageTab
                  key={id}
                  href={hrefOf(id)}
                  current={page === id}
                  onOpen={() => showPage(id)}
                >
                  {label}
                </PageTab>
              ))}
            </nav>
          )}
          {page === 'correlation' && (
            <CorrelationPage
              onBack={() => showPage('workspace')}
              palette={preference.heatmapPalette}
            />
          )}
          {page === 'pairs' && (
            <PairPage
              onBack={() => showPage('workspace')}
              saved={yahooStocks}
              asked={address.stocks.length ? address : null}
              onChecked={(checked) => {
                setPair(checked);
                go(
                  { address: checked, dataset: null },
                  !pair && !address.stocks.length,
                );
              }}
              onKept={() => go(viewOf('pairs'), true)}
            />
          )}
          {page === 'rotation' && (
            <RotationPage onBack={() => showPage('workspace')} />
          )}
          {page === 'performance' && (
            <PerformancePage
              onBack={() => showPage('workspace')}
              dark={theme.colorScheme === 'dark'}
              saved={savedForPerformance}
            />
          )}
          {page === 'monthly' && (
            <SeasonalityPanel
              dataset={monthlyDataset}
              chartDataset={dataset}
              onDataset={(next) => showStock('monthly', next)}
              asked={address.stocks.length ? address : null}
              onKept={() => go(viewOf('monthly'), true)}
              palette={preference.heatmapPalette}
              onBack={() => showPage('workspace')}
            />
          )}
          {page === 'quant' && (
            <QuantPage
              dataset={quantDataset}
              chartDataset={dataset}
              onDataset={(next) => showStock('quant', next)}
              asked={address.stocks.length ? address : null}
              onKept={() => go(viewOf('quant'), true)}
              onBack={() => showPage('workspace')}
            />
          )}
          <div className="workspace-view" hidden={page !== 'workspace'}>
            {importOpen && (
              <CsvImportPanel
                onImport={(item) => void activate(item)}
                onCancel={() => setImportOpen(false)}
              />
            )}
            {state.status === 'initial' && !importOpen && (
              <Landing
                onDemo={() => void tryDemo()}
                onImport={openImport}
                onProvider={openProvider}
                search={findStocks}
                cancelSearch={cancelFind}
                onChoose={(listing) => void chartStock(listing)}
                onOpen={enterPage}
                board={{
                  watchlist,
                  quotes,
                  online,
                  onAdd: addStocks,
                  onProvider: (id) => {
                    switchProvider(id);
                    openProvider();
                  },
                  onRefresh: () =>
                    quoteStore.request(yahooStocks, warmupBars, true),
                  onCompare: () => enterPage('performance'),
                }}
                preview={{
                  load: loadPreview,
                  onOpen: () =>
                    void (hostedPreview ? chartStock(previewStock) : tryDemo()),
                  openLabel: hostedPreview
                    ? `Open the full ${popularStocks[0]!.label} chart`
                    : 'Open the full demo chart',
                }}
                palette={preference.heatmapPalette}
                dark={theme.colorScheme === 'dark'}
              />
            )}
            {state.status === 'loading' && (
              <GlassPanel
                className="state-panel"
                role="status"
                aria-busy="true"
              >
                {state.stock ? (
                  <>
                    <h2>Charting {state.stock.symbol}…</h2>
                    <p>
                      {hostedPreview
                        ? `Generating ${historyName(state.stock.window)} of sample daily prices for this preview.`
                        : `Loading ${historyName(state.stock.window)} of daily prices from Yahoo Finance.`}
                    </p>
                  </>
                ) : (
                  <>
                    <h2>Preparing the demo…</h2>
                    <p>Loading bundled synthetic price and volume data.</p>
                  </>
                )}
                <div className="skeleton" />
              </GlassPanel>
            )}
            {state.status === 'error' && (
              <GlassPanel className="state-panel" role="alert">
                <h2>Could not load the demo</h2>
                <p>
                  An unexpected error interrupted loading. Please try again.
                </p>
                <button className="primary" onClick={() => void tryDemo()}>
                  Try again
                </button>
              </GlassPanel>
            )}
            {dataset && yahooStocks.length > 0 && (
              <StockStrip
                stocks={yahooStocks}
                quotes={quotes}
                current={dataset.metadata.listing.id}
                onChart={(listing) => void chartStock(listing)}
                onAll={home}
              />
            )}
            {dataset && (
              <DatasetWorkspace
                inYourStocks={watchlist.has(dataset.metadata.listing.id)}
                onToggleSaved={
                  dataset.metadata.mode === 'live' &&
                  (!watchlist.full ||
                    watchlist.has(dataset.metadata.listing.id))
                    ? () => toggleSaved(dataset)
                    : undefined
                }
                dataset={dataset}
                theme={theme}
                onChangeData={home}
                onHistoryRequirement={historyRequirement}
                palette={preference.heatmapPalette}
                onOpenPage={(next, section) => {
                  // Drawn at once, so the part asked for can be scrolled to.
                  flushSync(() => {
                    if (next === 'monthly') setMonthlyDataset(dataset);
                    else setQuantDataset(dataset);
                    enterPage(next, stockView(next, dataset));
                  });
                  if (section) showSection(section);
                }}
              />
            )}
            {library.datasets.length > 0 && (
              <GlassPanel
                className="recent-panel"
                aria-label="Recent datasets and listings"
              >
                <div className="panel-heading">
                  <div>
                    <h2>Recent datasets & listings</h2>
                    <p className="small">
                      {library.persistent
                        ? 'Saved in this browser'
                        : 'Session only'}{' '}
                      · newest selected first · at most 10 datasets, 100,000
                      bars and 20 MiB · oldest datasets evicted at limits
                    </p>
                  </div>
                  <button onClick={openImport}>Import another CSV</button>
                </div>
                <div className="recent-list">
                  {library.datasets.map((item) => (
                    <div className="recent-item" key={item.metadata.id}>
                      <div>
                        <span className="badge">
                          {item.metadata.mode.toUpperCase()}
                        </span>
                        <strong>{item.metadata.listing.symbol}</strong>
                        <span className="small">
                          {item.metadata.listing.exchange ??
                            'Exchange unavailable'}{' '}
                          ·{' '}
                          {item.metadata.listing.currency ??
                            'Currency unavailable'}{' '}
                          · {item.candles.length.toLocaleString('en-US')} bars
                          {' · '}
                          {item.metadata.importConventions?.filename ??
                            'Synthetic demo'}
                          {' · '}
                          {item.metadata.latestCandleTime ?? 'Date unavailable'}
                        </span>
                      </div>
                      <div className="recent-actions">
                        <button
                          disabled={working}
                          aria-label={
                            'Open dataset ' +
                            item.metadata.listing.symbol +
                            ' ' +
                            item.metadata.mode
                          }
                          onClick={() => openKept(item)}
                        >
                          {dataset?.metadata.id === item.metadata.id
                            ? 'Selected'
                            : 'Open'}
                        </button>
                        <button
                          disabled={working}
                          aria-label={
                            'Delete dataset ' +
                            item.metadata.listing.symbol +
                            ' ' +
                            item.metadata.mode
                          }
                          onClick={() =>
                            void libraryAction(
                              () => store.delete(item.metadata.id),
                              () => {
                                if (dataset?.metadata.id === item.metadata.id)
                                  settle({ status: 'initial' });
                                setNotice(
                                  'Deleted only this dataset from the local library.',
                                );
                              },
                            )
                          }
                        >
                          Delete Dataset
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            )}
          </div>
        </main>
        <footer className="app-footer">
          <div>
            <strong>FlipChart</strong>
            <p>For informational purposes only. Not financial advice.</p>
          </div>
          <div className="source-note">
            <span>
              {dataset
                ? dataset.metadata.source
                : 'Start locally with the synthetic demo or a CSV import.'}
            </span>
            {dataset && (
              <>
                <span>
                  {dataset.metadata.mode === 'live'
                    ? 'Fetched from provider:'
                    : 'Loaded locally:'}{' '}
                  {new Date(dataset.metadata.retrievedAt).toISOString()} · Data
                  date: {dataset.metadata.latestCandleTime ?? 'Unavailable'}
                </span>
                <span>
                  Currency: {dataset.metadata.listing.currency ?? 'unavailable'}{' '}
                  · Timezone:{' '}
                  {dataset.metadata.listing.timezone ?? 'unavailable'} ·
                  Adjustment: {dataset.metadata.adjustment} · Delay:{' '}
                  {dataset.metadata.delay}
                </span>
              </>
            )}
            {dataset?.metadata.mode === 'live' && (
              <a
                href={
                  dataset.metadata.provider === 'yahoo-finance'
                    ? 'https://finance.yahoo.com/'
                    : dataset.metadata.provider === 'alpha-vantage'
                      ? 'https://www.alphavantage.co/'
                      : 'https://twelvedata.com/'
                }
                target="_blank"
                rel="noreferrer"
              >
                {dataset.metadata.source}
              </a>
            )}
            <a
              href="https://www.tradingview.com/"
              target="_blank"
              rel="noreferrer"
            >
              Charts powered by TradingView Lightweight Charts™
            </a>
          </div>
          <div className="footer-attribution">
            <a href={`${import.meta.env.BASE_URL}license.txt`}>MIT license</a>
            <a href={`${import.meta.env.BASE_URL}third-party-notices.txt`}>
              Dependency notices
            </a>
          </div>
          <div id="offline-readiness" />
          <p className="footer-disclaimer">
            <strong>Disclaimer:</strong> FlipChart is for informational and
            educational purposes only and is not financial advice. Data and
            indicator calculations may be delayed, incomplete, or inaccurate.
            Independently verify prices and results with reliable sources before
            making any investment decision. You are responsible for your
            decisions; FlipChart and its contributors accept no responsibility
            for losses arising from use of this app.
          </p>
        </footer>
      </div>
    </TypographyContext>
  );
}
