import { useState } from 'react';
import type { ComponentProps } from 'react';
import { GlassPanel } from '../../components/GlassPanel';
import { SymbolSearch } from '../../components/SymbolSearch';
import type { HeatmapPalette } from '../../correlation/heatmap';
import type { Listing } from '../../data/types';
import { hostedPreview } from '../../sample/preview';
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
      <GlassPanel className="welcome-panel">
        <div className="welcome-copy">
          <span className="badge">
            {hostedPreview ? 'SAMPLE PRICES · NO KEY' : 'NO KEY NEEDED'}
          </span>
          <h2>Chart any stock in seconds.</h2>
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
        </div>
        <div className="entry-grid">
          <div className="entry-item">
            <span className="entry-icon" aria-hidden="true">
              ↗
            </span>
            <div className="entry-text">
              <h3>Explore the demo</h3>
              <p>780 days of an imaginary stock, made in your browser.</p>
            </div>
            <div className="entry-action">
              <button onClick={onDemo}>
                Try Demo <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
          <div className="entry-item">
            <span className="entry-icon" aria-hidden="true">
              ↥
            </span>
            <div className="entry-text">
              <h3>Bring your own data</h3>
              <p>Explore a local OHLCV file.</p>
            </div>
            <div className="entry-action">
              <button onClick={onImport}>
                Import CSV <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
          <div className="entry-item">
            <span className="entry-icon" aria-hidden="true">
              ⌁
            </span>
            <div className="entry-text">
              <h3>Connect a provider</h3>
              <p>Use your own Twelve Data or Alpha Vantage key.</p>
            </div>
            <div className="entry-action">
              <button onClick={onProvider}>
                Connect Provider <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </div>
      </GlassPanel>
      {!returning && stocks}
      <ToolGallery palette={palette} dark={dark} onOpen={onOpen} />
    </>
  );
}
