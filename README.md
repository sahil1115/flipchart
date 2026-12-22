# FlipChart

**Version: [v0.1.26](https://github.com/sahil1115/flipchart/releases/tag/v0.1.26)**

FlipChart is a stock-chart dashboard that runs in your browser. Type a company or ticker to chart any US, Indian, UK, Hong Kong or Japanese stock, then explore prices, volume, and 15 technical indicators. Save the stocks you follow and it opens on them, each with its latest change and past year. Demo data, your own CSV files and market-data APIs work too. It also includes a correlation heatmap, a pair check and a performance comparison for US, Indian, UK, Hong Kong and Japanese stocks, and a sector-rotation chart for the US and India.

**Try it online:** [sahil1115.github.io/flipchart](https://sahil1115.github.io/flipchart/) is a preview where every page works. The pages that use Yahoo Finance (Correlation, Pair check, Sector rotation, Performance, Monthly returns, Quant analysis, and Yahoo on the Chart tab) run there on generated sample prices, not real market data. The quick search and your saved stocks use sample prices there too. The home page shows a card for each of those pages with the question it answers, and each page opens with a worked example already loaded; the Monthly returns and Quant pages also have one-click sample stocks. Demo data, CSV imports, and Twelve Data or Alpha Vantage with your own key work as usual. Run FlipChart locally for real Yahoo prices.

## Run locally

Install [Node.js](https://nodejs.org/) 22.12 or newer, then run:

```sh
git clone https://github.com/sahil1115/flipchart.git
cd flipchart
npm ci
npm run dev
```

Open [http://127.0.0.1:4179](http://127.0.0.1:4179).

No backend, database server, or API key is needed for demo data or CSV imports.

## Use the dashboard

### Your stocks

Save the stocks you follow and the home page opens on them. The heading sums up how they did ("3 of your 4 stocks are down"), and each card shows the price, the latest change, a line of the past year, the 1-week, 1-month and 1-year returns, and how far the price is below its 52-week high. The top of the Chart page then lists them too, so you can step from one to the next.

- Choose **Add to your stocks** on the Chart page, use **Add a stock** on the home page, or choose **Start with four examples** to see how it looks. The list holds up to 30 stocks and stays in this browser; the star on a card removes it, with an **Undo**.
- Choose a card to open its chart. The prices are already loaded, so it does not ask Yahoo again. Cards are links: Ctrl+click (⌘+click on a Mac) opens several stocks side by side in new tabs.
- Prices for saved stocks load when the home page opens, through the local Yahoo relay, and are kept for the session only. Turn off **Get prices when this page opens** to load them only when you choose **Get prices**.
- Choose **Compare performance** to line them up on the Performance page: up to eight at a time, from the same starting point, next to an index you pick. It uses the prices the home page already loaded, so nothing is asked for twice, and it works across markets. See [Performance comparison](#performance-comparison).
- Stocks saved from Twelve Data or Alpha Vantage get a card without a price, because those services limit requests. Choose the card to load them there.

![The home page with nine saved stocks from five markets under the heading "7 of your 9 stocks are down", each card showing a price, its change, a one-year line and returns, and a Compare performance button below them](assets/screenshots/your-stocks.png)

_Screenshot from live Yahoo Finance data on 15 December 2026. Values change with the market._

### Every stock has its own address

The address bar always names what you are looking at, so a reload keeps your chart, Back and Forward move between the stocks you opened, and a bookmark opens straight on one.

| Address                    | Opens                                                              |
| -------------------------- | ------------------------------------------------------------------ |
| `#chart/AAPL`              | The Chart page with a year of history; add `/3y` or `/5y` for more |
| `#monthly/RELIANCE.NS/10y` | Monthly returns over 3, 5, 10 or 15 years                          |
| `#quant/HSBA.L/5y`         | Quant analysis over 3, 5, 10 or 15 years                           |
| `#pairs/KO/PEP/2y`         | The Pair check of two stocks from one market over 1, 2 or 3 years  |

- You can type one yourself after `http://127.0.0.1:4179/`. Symbols are Yahoo's: a bare ticker for the US, and `.NS`, `.L`, `.HK` or `.T` for India, the UK, Hong Kong and Japan.
- To share a stock, copy the address from the [online preview](https://sahil1115.github.io/flipchart/#quant/AAPL/5y), which shows sample prices. An address on `127.0.0.1` only works on your own computer.
- The part after `#` stays in your browser and is not sent to the site. Opening it asks Yahoo for that stock's history, as choosing it would.
- Imported files, the demo, and stocks from Twelve Data or Alpha Vantage have no address of their own. Back still returns to an import or the demo.

### Charts

- Type a company or ticker into **Chart any stock** on the home page, or into the search at the top of every page (press `/` to jump to it), and choose a match. The Chart page opens with a year of daily Yahoo Finance prices, plus the extra history the indicators need. One search covers the US, India, the UK, Hong Kong and Japan, and the home page has one-click popular stocks. No key or provider setup is needed; see [Connect market data](#connect-market-data) for how Yahoo is reached.

- The home page opens on a live chart beside the search, so you see what FlipChart draws before choosing anything: six months of daily candles with volume and a 20-day average. Hover or tap to read any day's open, high, low, close and volume, switch between 3M, 6M and 1Y, and choose **Open the full demo chart** to go straight to the Chart page. Run locally it shows the bundled demo stock, so nothing is fetched; the online preview shows Apple on sample prices. **Try Demo**, **Import CSV** and **Connect Provider** sit under the search.

![The FlipChart home page: a search for HSBC lists its New York, Hong Kong and London listings, beside a live chart of the demo stock with candles, volume and a 20-day average](assets/screenshots/quick-chart.png)

- The Chart page opens with the stock at a glance: the price and its change, where it sits in its 52-week range, and its return over 1 week to 1 year. Below the chart, a short reading says in plain English how the price compares with its averages, its recent gains and falls, its 52-week high and its usual volatility.
- Two cards beside that reading preview the same stock on other pages: its months as a heatmap, and how bad its worst days were. Choose **Open Monthly returns** or **Open Quant analysis** to see the full page with the stock already loaded; a longer history is one more click there.
- Below them, **Do its chart signals mean anything?** lists the signals that fired in the last five sessions, such as RSI dropping below 30 or a MACD cross, each with what followed the earlier ones on this stock and how often luck does as well. **Test all 22 signals** opens the full test on the Quant page.
- Choose **About this data** above the chart for the data's source, its dates and any skipped sessions.

![The Chart page for Reliance Industries: price, 52-week range and returns at the top, the candlestick chart with indicators, and a plain-English reading beside previews of its monthly returns and worst days](assets/screenshots/stock-page.png)

_Screenshot from live Yahoo Finance data on 17 December 2026. Values change with the market._

- Choose **Try Demo** to explore the charts immediately.
- Choose **Import CSV** to load daily price data from a file.
- Choose **Connect Provider** (or the data-source button at the top right) to load history from Twelve Data, Alpha Vantage, or Yahoo Finance. See [Connect market data](#connect-market-data).
- Choose a category below the price and volume charts, then choose an indicator. Select readout checkboxes in the dock to choose which values to display.
- Chart overlays and tabs work independently from the readout checkboxes. Use **Expand** at the top of the readout to toggle details for all cards.
- Use the **Momentum** dropdown beside Overlays to draw RSI, MACD, Stoch, CCI, %R, or ROC over the main price chart on an independent scale. Choose **None** to remove it. Lower chart tabs and readout selections remain independent.
- Hover to inspect, click or tap to pin a bar, and use the arrow buttons to step through history.
- Pan and zoom the chart, change the date range, and adjust calculation parameters below the workspace.
- Export chart data as CSV.
- Choose **Volatility**, then **Drawdown**, below the charts to see how far the price is below its highest close so far (0 at a new high), with the worst fall reached up to each bar. It is measured from the start of the loaded history, so load more history to include older peaks.
- Choose **Correlation**, **Sector rotation** or **Performance** at the top for market-wide views; **Correlation** also holds the **Pair check** for two stocks. See [Market analysis](#market-analysis).
- Choose **Monthly returns** at the top for a year-by-month grid of how a stock changed in each calendar month, with an average and an up-month share for every month of the year. It has its own stock search, separate from the chart. See [Monthly returns](#monthly-returns).
- Choose **Quant analysis** at the top to work thirteen formulas out on one stock's returns: expected value, variance, a confidence interval for the average, volatility drag (Itô's lemma), Value at Risk, whether one day predicts the next (AR(1)), calm and wild spells (GARCH), a stop and target tester (gambler's ruin and optional stopping), a test of the chart's own signals (an event study), the normal curve, and correlation and beta against an index. It also has its own stock search. See [Quant analysis](#quant-analysis).
- Open **Settings** (the gear at the top right) to choose a theme: Glass Light, Soft Clay, Midnight Clay, Frosted Mono, Ocean Blue, Plum Noir, Notebook (ruled paper, handwriting and highlighter), or Terminal. The same menu changes the font and text size, picks the heatmap colors (blue and orange, or green and red), reduces visual effects, and resets preferences or clears the cache.
- The Terminal theme offers Dark/White backgrounds and Solar Yellow, Heritage Gold, Electric Blue, Emerald Green, Rose Pink, Royal Purple, or Pure Contrast accents. Pure Contrast uses white on black or black on white.
- Your theme, text, and heatmap color settings stay saved in this browser.

Imported datasets and dashboard preferences stay in this browser when storage is available.

## Market analysis

Open them from the tabs at the top, or from the home page, which has a card for each one with the question it answers and a small drawing of what it shows. These pages load daily history through the local Yahoo relay, so they need `npm run dev` or `npm run preview`. Data is fetched only when you choose **Load** or open an address that names a stock, is kept for the session, and comes from an unofficial Yahoo Finance connection. Each result is a self-contained card: use **Copy image** to paste it into a document or chat, or download it as JPG or CSV.

### Correlation heatmap

See how closely the largest stocks in an industry moved together. Pick a market (Dow Jones, S&P 500, Nasdaq-100, NSE India, FTSE 100, Hang Seng Index or Nikkei 225), an industry, the top 5 or 10 stocks, a 15- or 30-trading-day period, and whether to correlate daily returns or prices, then choose **Load correlation**. You can edit the ticker list. Colors can be switched between blue and orange and green and red in **Settings**.

![Correlation heatmap of ten NSE India banking stocks, with blue for positive and orange for negative correlation](assets/screenshots/correlation.png)

_Screenshot from live Yahoo Finance data on 21 October 2026. Values change with the market._

### Pair check

Correlation says whether two stocks move together from day to day. The **Pair check** asks a different question: does the gap between their prices keep coming back, or can they drift apart and stay apart? Open **Correlation** and choose **Pair check** at the top of the page. Pick a country, type two tickers from the same market (one-click same-industry ideas are listed, and so are pairs from your saved stocks), choose one, two or three years of history and choose **Check the pair**.

- **Are they tied together?** An Engle–Granger test on the gap, judged at the 1%, 5% and 10% levels. A pair is called tied when it passes at 5%. Many pairs whose daily returns correlate at 0.8 or 0.9 still fail it, and the page says so.
- **The gap, today and before:** the gap in standard deviations over the whole period, with today's value, which stock is high against the other, and how often the gap has been at least this wide.
- **How fast the gap closes:** its half-life in trading days, from treating the gap as an Ornstein–Uhlenbeck process.
- **Did it hold all along?** The same test on each half of the period, because ties break.
- **Hedge ratio:** how much a 1% move in the second stock went with in the first. A Kalman filter lets the ratio drift session by session, so you can see whether one ratio described the whole period.

**Download pair CSV** saves both closes, the gap and the hedge ratio for every session.

![Pair check of Mitsubishi UFJ (8306) against Sumitomo Mitsui (8316) over a year: tied together at the 5% level, the gap closing halfway in about 7 trading days and now +0.7 standard deviations, with a chart of the gap and cards for the test, the half-life and each half of the year](assets/screenshots/pair-check.png)

_Screenshot from live Yahoo Finance data on 15 December 2026. Values change with the market._

How it is calculated:

- The hedge ratio comes from least squares of ln(first) on ln(second) over the sessions both stocks traded; the gap is what is left over.
- The test is an augmented Dickey–Fuller test on the gap, with no constant and its lags chosen by AIC, against MacKinnon's 2010 critical values for two series. It gives the same statistic as Python's statsmodels `coint`.
- The half-life is −ln 2 / ln(1 + b), where b is the slope of the gap's daily change on its previous level. For a pair that is not tied it is shown with a warning, because it is not reliable then.
- The order of the two stocks matters a little, since the first is fitted against the second; **⇄** swaps them.
- It describes the past only. It is not a trade signal and not financial advice.

### Sector rotation

See which sectors are beating the market, and whether that is getting stronger or weaker. Pick US sectors against the S&P 500 (the SPDR sector ETFs against SPY) or India sectors against the Nifty 50 (NSE-listed sector ETFs against NIFTYBEES), then choose **Load rotation**.

Each dot is a sector on weekly bars. Right of the centre line it is outperforming the benchmark; above the centre line that outperformance is improving. The tail shows the last five weeks, and sectors often move clockwise from Improving to Leading to Weakening to Lagging, though that is a tendency, not a rule.

![Sector rotation chart of US sector ETFs against the S&P 500, with quadrants named Improving, Leading, Lagging and Weakening](assets/screenshots/sector-rotation.png)

_Screenshot from live Yahoo Finance data on 21 October 2026. Values change with the market._

How it is calculated:

- RS-Ratio is the sector-to-benchmark price ratio divided by its own 10-week average. RS-Momentum is how much RS-Ratio changed over 4 weeks. Both are centred on 100.
- Only completed weeks are used, so the newest reading is the last full week.
- India uses NSE-listed sector ETFs because Yahoo's history for most NSE sector indices is incomplete.
- Sector rotation covers the US and India only. The UK, Hong Kong and Japan are available on the other pages but have no sector set here yet.
- This is an openly described measure, not the proprietary Relative Rotation Graph calculation, so values will not match other tools. It describes recent relative performance; it does not predict.

### Performance comparison

Compare how up to eight stocks did from the same starting point, next to their index fund (DIA, SPY, QQQ, NIFTYBEES, ISF for the FTSE 100, 2800 for the Hang Seng or 1321 for the Nikkei 225, drawn as a dashed line). Pick a market, an industry, the top 5 or 8 stocks, and a period of 1, 3 or 6 months or 1 year, then choose **Load performance**. Switching the period or hiding the index does not fetch again. Hover over the chart, or use the arrow keys, to read every line on one date; hover over a table row to bring its line forward. The table lists each stock's return, its difference from the index in percentage points, and its largest fall from a peak in the period. Returns use closing prices on days every stock traded and are not adjusted for dividends.

With two or more saved stocks, the page opens on **Your stocks** instead. Pick which of them to compare (up to eight), the period, and the index line, or none. Stocks from different markets are lined up by date; on a day one market was shut, its stocks keep their last close, and each is measured in its own currency. **A market** switches back to the market lists.

![Eight saved stocks from five markets compared over three months against the S&P 500, with HDFC Bank up 23.5% and NVIDIA down 41.4%](assets/screenshots/compare-your-stocks.png)

_Screenshot from live Yahoo Finance data on 15 December 2026. Values change with the market._

![Performance comparison of five large S&P 500 stocks against SPY over three months](assets/screenshots/performance.png)

_Screenshot from live Yahoo Finance data on 29 October 2026. Values change with the market._

### Monthly returns

The **Monthly returns** tab, after Performance, shows a year-by-month grid of how much a stock rose or fell in each calendar month, newest year first, with the year's change in the last column. The **Average** row and **Up months** row (the share of years that month closed higher) show which months have tended to be strong or weak. Colors follow your heatmap setting in **Settings**, and every cell prints its value. Choose a country (India, the US, the UK, Hong Kong or Japan), search by company name or symbol, pick 3, 5, 10 or 15 years of history and choose **Load monthly returns**. It has its own stock and its own Yahoo request, so it never changes the chart and the chart never changes it; if the Chart tab has a daily stock, one button copies it across once. **Copy image**, **Download JPG** and **Download monthly CSV** work as on the other pages.

![Monthly returns grid for HDFC Bank, with a row for each year, a column for each month, and average and up-month rows below](assets/screenshots/monthly-returns.png)

_Screenshot from live Yahoo Finance data on 6 November 2026. Values change with the market._

How it is calculated:

- A month's return is its last close divided by the previous month's last close, minus one. The first month of the data has no previous close, so it is blank, and a month whose previous month is missing is never bridged.
- The month still in progress is shown with a dashed outline, from the previous close to the latest completed day, and is left out of the average and up-month share. Those need at least three complete months.
- It measures price changes, not dividends, from daily history through the same local Yahoo relay as the market pages, so it needs `npm run dev` or `npm run preview`. Averages from a few years are noisy, so a longer history is steadier. Past months do not predict future ones.

### Quant analysis

The **Quant analysis** tab, after Monthly returns, works thirteen standard formulas out on one stock's returns, each with the formula, the numbers that go into it and a plain-English line. Choose a country, search by company name or symbol, pick 3, 5, 10 or 15 years of history (5 by default) and choose **Load analysis**. Like Monthly returns, it has its own stock, separate from the chart, and one button copies the Chart tab's daily stock across once. **Return period** switches every figure between daily, weekly and monthly returns without loading anything again.

| Formula                                                                                            | What the page shows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Expected value, E[X] = Σ x·p(x)                                                                    | The average return per period, split into the share and average size of up and down periods, and scaled to a year.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Variance, Var(X) = E[X²] − E[X]²                                                                   | Both terms, their difference, σ, and annualised volatility (σ × √252 for daily returns).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Confidence interval, x̄ ± t·s/√n                                                                    | The 95% range for the true average return, drawn against zero, with a plain verdict: if the range includes zero, the past average may be luck.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Itô's lemma, d ln S = dS/S − ½σ² dt                                                                | Volatility drag: what the stock compounded to in a year against a year of average periods, with the average, σ²/2 and their difference next to the actual compound rate, and a chart of 100 growing at the actual returns against every period earning the average.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Value at Risk, P(loss > VaR99) = 1%                                                                | The return one day in 100 was worse than, read off the history and from a normal curve, with the expected shortfall (the average of that return and every worse one), how often the normal figure was beaten, the loss on a round sum in the stock's currency (₹1,00,000, $10,000, £10,000, HK$100,000 or ¥1,000,000), and a dot plot of the worst 5% of returns.                                                                                                                                                                                                                                                                                                                                |
| AR(1), rₜ = c + φ·rₜ₋₁ + εₜ                                                                        | Whether one day, week or month predicts the next: φ, the share of one return that shows up in the next, with its 95% range and a plain verdict, how much of the next return it explains, the average after up and after down periods, and a scatter of each return against the one after it.                                                                                                                                                                                                                                                                                                                                                                                                     |
| GARCH(1,1), σ²ₜ = ω + α·ε²ₜ₋₁ + β·σ²ₜ₋₁                                                            | Volatility that comes in spells: volatility now against the whole history, a chart of rolling volatility (21 days, 13 weeks or 12 months), the calmest and wildest runs, and whether a big move tends to be followed by another.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Gambler's ruin, P(target first) = B/(A + B); optional stopping, E[result] = 0                      | A stop and target tester. Enter a target A% above and a stop B% below, and hold until one is reached or for at most a month, 3 months or a year. From every close, it buys and walks forward on the daily highs and lows to see which came first: the hit rate against the break-even rate B/(A + B), the odds for a random walk with the stock's own drift and volatility, the average result per trade against what the drift alone gives over the same time, trades taken one at a time, stops gapped through at the open, and a chart of the closes with a strip that colours each entry by its outcome. Hover a day to draw its target and stop. **Download trades CSV** saves every trade. |
| Event study, edge = E[r \| signal] − E[r]; randomization test, luck = P(max \|z shifted\| ≥ \|z\|) | Whether the chart's own signals have worked on this stock. For 22 textbook buy and sell signals from ten indicators, with the periods set on the Chart tab: how many times each fired, the average return over the next week, 2 weeks or month against the same trade on any day, and how often luck does as well, for that signal alone and counting every signal tried. Choose a signal to see its average path against the range luck gives, its result in each half of the history, and the smallest edge the test could have seen. **Download signals CSV** saves every entry.                                                                                                              |
| Normal distribution                                                                                | A histogram of the returns with the normal curve of the same average and σ, and how many returns fell beyond 2σ and 3σ against how many the curve expects. Skewness and excess kurtosis measure the lean and the fat tails. Switching to **Monthly** shows the central limit theorem: sums of about 21 daily returns usually sit closer to the bell curve.                                                                                                                                                                                                                                                                                                                                       |
| Correlation, ρ = Cov(X, Y)/(σX σY)                                                                 | How closely the stock moves with an index fund: Nifty 50 (NIFTYBEES) for NSE stocks; S&P 500 (SPY), Nasdaq-100 (QQQ) or Dow Jones (DIA) for US stocks; FTSE 100 (ISF) for London; Hang Seng (2800) for Hong Kong; TOPIX (1306) or Nikkei 225 (1321) for Tokyo.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Least squares, y = α + βx                                                                          | The best-fit line through a scatter of stock returns against index returns: beta, alpha and R².                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

![Quant analysis for HDFC Bank: expected value, variance and confidence interval cards, volatility drag with a growth chart, Value at Risk with a dot plot of the worst days, each day against the next with the AR(1) line, rolling volatility against its long-run level, a stop and target tester with each entry coloured by which level came first, a histogram with the normal curve, and a scatter against Nifty 50 with the least-squares line](assets/screenshots/quant-analysis.png)

_Screenshot from live Yahoo Finance data on 12 December 2026. Values change with the market._

![The signal test for Coca-Cola over 15 years: a table of 22 chart signals with how often each fired, the return after it against any day, and how often luck does as well, beside the average path after a MACD cross and the range luck gives. No signal stands out](assets/screenshots/signal-test.png)

_Screenshot from live Yahoo Finance data on 22 December 2026. MACD crossing below its signal line looks good on its own, but among 22 signals luck does as well about one time in six._

How it is calculated:

- Returns are simple percent changes between the last close of each day, week or month. Weeks and months are never bridged across a gap, and the unfinished current day, week or month is left out.
- The variance card divides by n, as in its formula. The confidence interval uses the sample standard deviation (dividing by n − 1) and Student's t, so short histories get a wider range.
- Yearly figures multiply by 252, 52 or 12 periods (the square root of that for volatility). They are a simple scaling, not compounded. The Itô's lemma card is the exception: it compounds, (1 + rate)^252 − 1, to show what the swings cost.
- The signal test buys at the open after a signal, never at the close that produced it, and compares with buying at every open. Returns are divided by the volatility known on the signal day (EWMA, λ = 0.94). Signals bunch together and holding periods overlap, so instead of a t-test, each signal's dates are slid through the history one session at a time, which keeps the bunching and breaks the link with what followed. All signals slide together and each is compared with the best of them at every shift (Westfall–Young), so trying 22 signals over three holding times is allowed for. A signal stands out below 5%. It needs 10 entries and at least 291 sessions.
- On 840 simulated stocks where no signal could work, 79% had at least one signal that passed the usual 5% test on its own; 3.5% had one that passed this one. The price of that is power: over about ten years of simulated prices it found a planted edge of about 2% per two weeks in 78% of stocks, and one of about 1% in 13%. A signal that does not stand out is unproven, not disproven. Trading costs are not included.
- Value at Risk reads the 1-in-20 and 1-in-100 returns off the history, interpolating between neighbouring returns as Excel's PERCENTILE.INC does. The normal-curve figure is the average minus 1.645σ or 2.326σ. A 1-in-100 figure needs at least 100 returns, so with fewer (five years of monthly returns, say) the card uses 1 in 20.
- AR(1) is a least-squares fit of each return on the one before it. Calm and wild spells make the textbook standard error too small, so the 95% range uses White's robust one (HC1). Weeks or months on either side of a gap are not paired.
- The GARCH card uses the simplest member of the family, the exponentially weighted average, with ω = 0, α = 0.06 and β = 0.94 set rather than fitted, starting from the variance of the whole history. ε is a return's distance from the average. The rolling chart divides by n − 1. Moves count as coming in spells when the correlation of each squared ε with the next is above 1.96/√n.
- The stop and target tester always uses daily sessions, whatever the return period. Each close is an entry; a session that opens beyond a level exits at its open (so a stop can lose more than B%), otherwise a high at or above the target or a low at or below the stop exits at that level. When one session reaches both, the order within the day is unknown, so the stop is assumed first. With a holding limit (1 month, 3 months or 1 year: 21, 63 or 252 sessions), a trade that reaches neither level is sold at that session's close. Trades too recent to finish are left out as still open. The drift odds treat the log price as a random walk with the history's average daily log return and variance; with no drift in the price itself they reduce to B/(A + B). "Drift alone" is the average daily return times the average sessions held (Wald's identity). Trades from every close overlap, so small differences from break-even are noise.
- Correlation and beta match the stock's and the index's closes on shared dates first, then build the days, weeks or months from those, so each pair of returns covers the same days even when one history is missing a session.
- A short run of closes that jumps 3× or more and comes back within five sessions is a data error, not a price, and is left out, with a note naming the dates. Yahoo's NIFTYBEES history has one on 19–20 December 2019. A 3× move that does not come back is kept but flagged, because it may be a split the prices were not adjusted for.
- **Download returns CSV** saves each period's return, with the index return beside it where both cover the same dates. These are price changes without dividends, and past statistics are not forecasts.

## Theme previews

Screenshots use the built-in synthetic demo data.

**Terminal · black background with Solar Yellow**

![FlipChart Terminal theme with a black background and Solar Yellow accent](assets/screenshots/terminal-yellow.png)

**Glass Light**

![FlipChart Glass Light theme](assets/screenshots/glass-light.png)

**Ocean Blue**

![FlipChart Ocean Blue theme](assets/screenshots/ocean-blue.png)

## Connect market data

1. Get your own API key from [Twelve Data](https://twelvedata.com/) or [Alpha Vantage](https://www.alphavantage.co/support/#api-key).
2. Select the data-source button at the top right (it reads **Connect data**) to open **Data source**, then choose your provider.
3. Enter the key and select **Use key**.
4. Optionally test the connection, then search for a listing and load its history.

For **Yahoo Finance**, the quickest way is the stock search on the home page or at the top of any page: pick a match and its chart loads, switching **Data source** to Yahoo. To choose the history length yourself, choose Yahoo in **Data source**, pick a country, then search by company name or ticker:

| Country                       | Search for                     | Yahoo symbol | Prices in                                     |
| ----------------------------- | ------------------------------ | ------------ | --------------------------------------------- |
| India (NSE)                   | `Reliance` or `TCS`            | `TCS.NS`     | Rupees                                        |
| United States (NASDAQ · NYSE) | `Apple` or `AAPL`              | `AAPL`       | Dollars                                       |
| United Kingdom (LSE)          | `HSBC` or `HSBA`               | `HSBA.L`     | Pence (GBX); a few lines in pounds or dollars |
| Hong Kong (HKEX)              | `Tencent` or `0700` (or `700`) | `0700.HK`    | Hong Kong dollars                             |
| Japan (Tokyo)                 | `Toyota` or `7203`             | `7203.T`     | Yen                                           |

Select the match and choose **Load history**. No API key is needed. Daily history is loaded; weekly/monthly views are calculated locally. Index symbols such as `^GSPC` are not supported.

Yahoo uses an unofficial personal-use endpoint through a local relay included in `npm run dev` and `npm run preview`. It may be unavailable or rate limited. Pure static hosting does not include this relay; use CSV imports or another provider there. Yahoo OHLC is used as supplied, with corporate-action adjustment marked unverified. Sessions Yahoo leaves empty, or whose open or close lies outside the day's own high–low range (Yahoo's London history has one on 1 May 2024 for almost every stock), are skipped and counted, never filled in or corrected; a history with such sessions on more than 1% of days is refused. Independently verify data and calculations before making decisions.

Key-based providers use your account and its limits. A connection test can use API credits. Available markets and history depend on your subscription; data refreshes when you request it.

Keys stay in memory unless you select **Remember on this device**. Remembered keys use browser storage. Disconnect removes the saved key. Never commit API keys to Git.

## Build and preview

```sh
npm run build
npm run preview
```

Open [http://127.0.0.1:4179](http://127.0.0.1:4179). Deploy the complete `dist/` folder to static hosting over HTTPS. For hosting under a repository path, set `FLIPCHART_BASE` to that path (for example, `/flipchart/`) before building.

Each push to `main` runs the unit tests, builds with the repository path, and deploys to [GitHub Pages](https://sahil1115.github.io/flipchart/) through `.github/workflows/pages.yml`. Pages is static hosting, so it has no Yahoo relay; that build sets `VITE_HOSTED_PREVIEW=true`. In that build the relay's requests are answered in the browser by `src/sample/relay.ts` with generated prices from a small factor model (market, sector and stock moves, so correlations, sector rotation and fat tails look realistic), and every page that credits its data says the prices are samples. Because those prices need no network, each of those pages loads its default example as soon as it opens (`usePreviewStart` in `src/sample/preview.ts`); regular builds still wait for Load. A notice on every page says the site is a preview and real prices need a local run. Regular builds never include the sample relay.

The production app supports offline reopening of demo and imported data after an initial online visit. Provider requests require internet access, and live provider data is kept only for the current session. Installation is optional and depends on browser support.

## Development checks

```sh
npm run check
```

For browser tests:

```sh
npx playwright install chromium firefox webkit
npm run test:e2e
npm run test:subpath
```

## More information

- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Versions and release notes](https://github.com/sahil1115/flipchart/releases)

## Contributor

Created and maintained by [Sahil (@sahil1115)](https://github.com/sahil1115).

## License

FlipChart is [MIT licensed](LICENSE). Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts); third-party notices are included in the app. Market data remains subject to the provider's terms.
