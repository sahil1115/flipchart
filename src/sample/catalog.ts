import type { YahooMarket } from '../providers/yahoo-finance';

export interface SampleStock {
  market: YahooMarket;
  /** Yahoo's ticker without the market suffix. */
  ticker: string;
  name: string;
  /** Yahoo `exchange` code, one the market accepts. */
  exchange: string;
  type: 'EQUITY' | 'ETF';
}

const stock =
  (market: YahooMarket, exchange: string) =>
  (ticker: string, name: string, type: SampleStock['type'] = 'EQUITY') => ({
    market,
    ticker,
    name,
    exchange,
    type,
  });
const us = stock('us', 'NMS');
const nyse = stock('us', 'NYQ');
const arca = stock('us', 'PCX');
const india = stock('india', 'NSI');
const uk = stock('uk', 'LSE');
const hk = stock('hk', 'HKG');
const japan = stock('japan', 'JPX');

/**
 * Well-known names the preview's sample search can find. Any other valid
 * ticker still loads: search falls back to the typed symbol.
 */
export const sampleStocks: SampleStock[] = [
  us('AAPL', 'Apple Inc.'),
  us('MSFT', 'Microsoft Corporation'),
  us('NVDA', 'NVIDIA Corporation'),
  us('AMZN', 'Amazon.com, Inc.'),
  us('GOOGL', 'Alphabet Inc.'),
  us('META', 'Meta Platforms, Inc.'),
  us('TSLA', 'Tesla, Inc.'),
  us('WMT', 'Walmart Inc.'),
  nyse('JPM', 'JPMorgan Chase & Co.'),
  nyse('V', 'Visa Inc.'),
  nyse('JNJ', 'Johnson & Johnson'),
  nyse('KO', 'The Coca-Cola Company'),
  arca('SPY', 'SPDR S&P 500 ETF Trust', 'ETF'),
  us('QQQ', 'Invesco QQQ Trust', 'ETF'),
  india('RELIANCE', 'Reliance Industries Limited'),
  india('TCS', 'Tata Consultancy Services Limited'),
  india('HDFCBANK', 'HDFC Bank Limited'),
  india('INFY', 'Infosys Limited'),
  india('ICICIBANK', 'ICICI Bank Limited'),
  india('SBIN', 'State Bank of India'),
  india('BHARTIARTL', 'Bharti Airtel Limited'),
  india('ITC', 'ITC Limited'),
  india('LT', 'Larsen & Toubro Limited'),
  india('HINDUNILVR', 'Hindustan Unilever Limited'),
  india('NIFTYBEES', 'Nippon India ETF Nifty 50 BeES', 'ETF'),
  uk('HSBA', 'HSBC Holdings plc'),
  uk('SHEL', 'Shell plc'),
  uk('AZN', 'AstraZeneca PLC'),
  uk('ULVR', 'Unilever PLC'),
  uk('BP', 'BP p.l.c.'),
  uk('GSK', 'GSK plc'),
  uk('BARC', 'Barclays PLC'),
  uk('RR', 'Rolls-Royce Holdings plc'),
  uk('ISF', 'iShares Core FTSE 100 UCITS ETF', 'ETF'),
  hk('0700', 'Tencent Holdings Limited'),
  hk('0005', 'HSBC Holdings plc'),
  hk('1299', 'AIA Group Limited'),
  hk('9988', 'Alibaba Group Holding Limited'),
  hk('3690', 'Meituan'),
  hk('0941', 'China Mobile Limited'),
  hk('1810', 'Xiaomi Corporation'),
  hk('2800', 'Tracker Fund of Hong Kong', 'ETF'),
  japan('7203', 'Toyota Motor Corporation'),
  japan('6758', 'Sony Group Corporation'),
  japan('8306', 'Mitsubishi UFJ Financial Group, Inc.'),
  japan('6861', 'Keyence Corporation'),
  japan('9984', 'SoftBank Group Corp.'),
  japan('8035', 'Tokyo Electron Limited'),
  japan('7974', 'Nintendo Co., Ltd.'),
  japan('6501', 'Hitachi, Ltd.'),
  japan('1306', 'NEXT FUNDS TOPIX ETF', 'ETF'),
  japan('1321', 'NEXT FUNDS Nikkei 225 ETF', 'ETF'),
];

/** One-click starting points on the preview's Monthly returns and Quant pages. */
export const samplePicks: { label: string; stock: SampleStock }[] = [
  ['Apple', 'AAPL'],
  ['Reliance', 'RELIANCE'],
  ['HSBC', 'HSBA'],
  ['Tencent', '0700'],
  ['Toyota', '7203'],
].map(([label, ticker]) => ({
  label: label!,
  stock: sampleStocks.find((item) => item.ticker === ticker)!,
}));

/** Added to every sample name, so generated prices are never mistaken for real ones. */
export const sampleNameNote = ' (sample prices)';
