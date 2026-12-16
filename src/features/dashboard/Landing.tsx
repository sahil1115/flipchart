import { useState } from 'react';
import type { ComponentProps } from 'react';
import { GlassPanel } from '../../components/GlassPanel';
import { SymbolSearch } from '../../components/SymbolSearch';
import type { HeatmapPalette } from '../../correlation/heatmap';
import type { Dataset, Listing } from '../../data/types';
import { hostedPreview } from '../../sample/preview';
import { HeroChart } from './HeroChart';
import { StockBoard } from './StockBoard';
import type { RemovedStock } from './StockBoard';
import { ToolGallery } from './ToolGallery';
import type { ToolPage } from './ToolGallery';
export function Landing({
  onDemo,
  onImport,
  onProvider,
  onOpen,
  search,
  cancelSearch,
  onChoose,
  board,
  preview,
  palette = 'blue-orange',
  dark = false,
}: {
  onDemo: () => void;
  onImport: () => void;
  onProvider: () => void;
  onOpen: (page: ToolPage) => void;
  search: (query: string) => Promise<Listing[]>;
  cancelSearch: () => void;
  onChoose: (listing: Listing) => void;
  board: Omit<
    ComponentProps<typeof StockBoard>,
    'search' | 'cancelSearch' | 'onChart' | 'removed' | 'onRemoved'
  >;
  /** The live chart beside the search: data needing no request, and its opener. */
  preview?: {
    load: () => Promise<Dataset>;
    onOpen: () => void;
    openLabel: string;
  };
  palette?: HeatmapPalette;
  dark?: boolean;
}) {
  // Kept here: the board moves on the page when its last stock is removed.
  const [removed, setRemoved] = useState<RemovedStock | null>(null);
  const stocks = (
    <StockBoard
      {...board}
      removed={removed}
      onRemoved={setRemoved}
      search={search}
      cancelSearch={cancelSearch}
      onChart={onChoose}
    />
  );
  // Someone with saved stocks came for them; a first visit starts by charting.
  const returning = board.watchlist.entries.length > 0;
  return (
    <>
      {returning && stocks}
      <GlassPanel
        className={`welcome-panel hero-panel${preview ? ' has-preview' : ''}`}
      >
        <div className="welcome-copy">
          <span className="badge">
            {hostedPreview ? 'SAMPLE PRICES · NO KEY' : 'NO KEY NEEDED'}
          </span>
          {/* A first visit has no page title above, so this is the title. */}
          {returning ? (
            <h2>Chart any stock in seconds.</h2>
          ) : (
            <h1>Chart any stock in seconds.</h1>
          )}
          <p>
            Search the US, India, the UK, Hong Kong and Japan, then explore a
            year of daily candles, volume and 15 indicators.
          </p>
          <SymbolSearch
            variant="hero"
            search={search}
            cancelSearch={cancelSearch}
            onChoose={onChoose}
          />
          <p className="small">
            {hostedPreview
              ? 'This preview charts generated sample prices. Run FlipChart locally for real Yahoo Finance prices.'
              : 'Daily prices from Yahoo Finance (unofficial) · fetched only when you choose a stock'}
          </p>
          <div
            className="hero-ways"
            role="group"
            aria-label="Other ways to start"
          >
            <span className="small">Or start another way:</span>
            <button
              type="button"
              onClick={onDemo}
              title="780 days of an imaginary stock, made in your browser"
            >
              <span aria-hidden="true">↗</span> Try Demo
            </button>
            <button
              type="button"
              onClick={onImport}
              title="Explore a local OHLCV file"
            >
              <span aria-hidden="true">↥</span> Import CSV
            </button>
            <button
              type="button"
              onClick={onProvider}
              title="Use your own Twelve Data or Alpha Vantage key"
            >
              <span aria-hidden="true">⌁</span> Connect Provider
            </button>
          </div>
        </div>
        {preview && (
          <HeroChart
            load={preview.load}
            onOpen={preview.onOpen}
            openLabel={preview.openLabel}
          />
        )}
      </GlassPanel>
      {!returning && stocks}
      <ToolGallery palette={palette} dark={dark} onOpen={onOpen} />
    </>
  );
}
