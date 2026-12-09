import { GlassPanel } from '../../components/GlassPanel';
import type { HeatmapPalette } from '../../correlation/heatmap';
import { ToolGallery } from './ToolGallery';
import type { ToolPage } from './ToolGallery';
export function Landing({
  onDemo,
  onImport,
  onProvider,
  onOpen,
  palette = 'blue-orange',
  dark = false,
}: {
  onDemo: () => void;
  onImport: () => void;
  onProvider: () => void;
  onOpen: (page: ToolPage) => void;
  palette?: HeatmapPalette;
  dark?: boolean;
}) {
  return (
    <>
      <GlassPanel className="welcome-panel">
        <div className="welcome-copy">
          <span className="badge">NO KEY NEEDED</span>
          <h2>Meet your chart workspace.</h2>
          <p>
            Start with a synthetic dataset, import your own daily CSV or connect
            a market-data provider.
          </p>
          <button className="primary" onClick={onDemo}>
            Try Demo <span aria-hidden="true">↗</span>
          </button>
          <p className="small">
            780 daily bars · generated locally · no market-data requests
          </p>
        </div>
        <div className="entry-grid">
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
              <p>Connect live daily market data.</p>
            </div>
            <div className="entry-action">
              <button onClick={onProvider}>
                Connect Provider <span aria-hidden="true">→</span>
              </button>
              <p className="small">
                Twelve Data · free Yahoo Finance for US, India, UK, Hong Kong
                and Japan stocks
              </p>
            </div>
          </div>
        </div>
      </GlassPanel>
      <ToolGallery palette={palette} dark={dark} onOpen={onOpen} />
    </>
  );
}
