import { yahooMarkets } from '../providers/yahoo-finance';
import type {
  YahooMarket,
  YahooMarketConfig,
} from '../providers/yahoo-finance';

/**
 * Curated index members by industry, largest (approximate market cap) first.
 * There is no reliable free source for live constituents or market caps, so
 * these lists are static and dated; users can edit the tickers before loading.
 */
export const constituentsAsOf = 'June 2026';

export type MarketId =
  'dow' | 'sp500' | 'nasdaq100' | 'nse' | 'ftse100' | 'hangseng' | 'nikkei225';
export interface Industry {
  id: string;
  name: string;
  symbols: string[];
}
export interface Market {
  id: MarketId;
  name: string;
  /** The Yahoo market its tickers are fetched from and checked against. */
  yahoo: YahooMarket;
  /** Currencies Yahoo may quote its tickers in. */
  currencies: readonly string[];
  timezone: string;
  /** Yahoo suffix appended to each ticker when fetching. */
  suffix: YahooMarketConfig['suffix'];
  tickerPattern: RegExp;
  /** An edited ticker, upper-cased, in Yahoo's form without the suffix. */
  normalizeTicker: (ticker: string) => string;
  /** What its tickers are called, e.g. "London tickers". */
  tickerNoun: string;
  industries: Industry[];
}

/** Currency, timezone and ticker rules come from the Yahoo market. */
function fromYahoo(yahoo: YahooMarket) {
  const config = yahooMarkets[yahoo];
  return {
    yahoo,
    currencies: Object.keys(config.currencies),
    timezone: config.timezone,
    suffix: config.suffix,
    tickerPattern: config.pattern,
    normalizeTicker: config.normalize,
    tickerNoun: config.tickerNoun,
  };
}
const us = fromYahoo('us');

export const markets: Market[] = [
  {
    id: 'dow',
    name: 'Dow Jones Industrial Average',
    ...us,
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest members)',
        symbols: [
          'NVDA',
          'MSFT',
          'AAPL',
          'AMZN',
          'JPM',
          'V',
          'WMT',
          'JNJ',
          'HD',
          'PG',
        ],
      },
      {
        id: 'technology',
        name: 'Technology',
        symbols: ['NVDA', 'MSFT', 'AAPL', 'CSCO', 'IBM', 'CRM'],
      },
      {
        id: 'financials',
        name: 'Financials',
        symbols: ['JPM', 'V', 'GS', 'AXP', 'TRV'],
      },
      {
        id: 'health-care',
        name: 'Health care',
        symbols: ['JNJ', 'UNH', 'MRK', 'AMGN'],
      },
      {
        id: 'consumer',
        name: 'Consumer',
        symbols: ['AMZN', 'WMT', 'HD', 'PG', 'KO', 'MCD', 'DIS', 'NKE'],
      },
      {
        id: 'industrials',
        name: 'Industrials & materials',
        symbols: ['CAT', 'HON', 'BA', 'SHW', 'MMM'],
      },
      {
        id: 'energy-telecom',
        name: 'Energy & telecom',
        symbols: ['CVX', 'VZ'],
      },
    ],
  },
  {
    id: 'sp500',
    name: 'S&P 500',
    ...us,
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest members)',
        symbols: [
          'NVDA',
          'MSFT',
          'AAPL',
          'AMZN',
          'GOOGL',
          'META',
          'AVGO',
          'BRK-B',
          'TSLA',
          'JPM',
        ],
      },
      {
        id: 'information-technology',
        name: 'Information technology',
        symbols: [
          'NVDA',
          'MSFT',
          'AAPL',
          'AVGO',
          'ORCL',
          'AMD',
          'CRM',
          'CSCO',
          'IBM',
          'ADBE',
        ],
      },
      {
        id: 'communication-services',
        name: 'Communication services',
        symbols: [
          'GOOGL',
          'META',
          'NFLX',
          'TMUS',
          'DIS',
          'T',
          'VZ',
          'CMCSA',
          'CHTR',
          'EA',
        ],
      },
      {
        id: 'consumer-discretionary',
        name: 'Consumer discretionary',
        symbols: [
          'AMZN',
          'TSLA',
          'HD',
          'MCD',
          'BKNG',
          'TJX',
          'LOW',
          'SBUX',
          'NKE',
          'ORLY',
        ],
      },
      {
        id: 'consumer-staples',
        name: 'Consumer staples',
        symbols: [
          'WMT',
          'COST',
          'PG',
          'KO',
          'PEP',
          'PM',
          'MO',
          'MDLZ',
          'CL',
          'KMB',
        ],
      },
      {
        id: 'financials',
        name: 'Financials',
        symbols: [
          'BRK-B',
          'JPM',
          'V',
          'MA',
          'BAC',
          'WFC',
          'GS',
          'MS',
          'AXP',
          'C',
        ],
      },
      {
        id: 'health-care',
        name: 'Health care',
        symbols: [
          'LLY',
          'JNJ',
          'UNH',
          'ABBV',
          'MRK',
          'TMO',
          'ABT',
          'ISRG',
          'AMGN',
          'PFE',
        ],
      },
      {
        id: 'industrials',
        name: 'Industrials',
        symbols: [
          'GE',
          'CAT',
          'RTX',
          'HON',
          'UNP',
          'BA',
          'DE',
          'LMT',
          'ETN',
          'UPS',
        ],
      },
      {
        id: 'energy',
        name: 'Energy',
        symbols: [
          'XOM',
          'CVX',
          'COP',
          'EOG',
          'WMB',
          'SLB',
          'MPC',
          'PSX',
          'OKE',
          'KMI',
        ],
      },
      {
        id: 'utilities',
        name: 'Utilities',
        symbols: [
          'NEE',
          'SO',
          'DUK',
          'CEG',
          'AEP',
          'SRE',
          'D',
          'EXC',
          'XEL',
          'PCG',
        ],
      },
      {
        id: 'real-estate',
        name: 'Real estate',
        symbols: [
          'PLD',
          'AMT',
          'EQIX',
          'WELL',
          'SPG',
          'PSA',
          'O',
          'DLR',
          'CCI',
          'CBRE',
        ],
      },
      {
        id: 'materials',
        name: 'Materials',
        symbols: [
          'LIN',
          'SHW',
          'APD',
          'ECL',
          'FCX',
          'NEM',
          'CTVA',
          'NUE',
          'DD',
          'DOW',
        ],
      },
    ],
  },
  {
    id: 'nasdaq100',
    name: 'Nasdaq-100',
    ...us,
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest members)',
        symbols: [
          'NVDA',
          'MSFT',
          'AAPL',
          'AMZN',
          'GOOGL',
          'META',
          'AVGO',
          'TSLA',
          'NFLX',
          'COST',
        ],
      },
      {
        id: 'semiconductors',
        name: 'Semiconductors',
        symbols: [
          'NVDA',
          'AVGO',
          'AMD',
          'QCOM',
          'TXN',
          'MU',
          'AMAT',
          'LRCX',
          'KLAC',
          'ADI',
        ],
      },
      {
        id: 'software-hardware',
        name: 'Software & hardware',
        symbols: [
          'MSFT',
          'AAPL',
          'PLTR',
          'CSCO',
          'INTU',
          'ADBE',
          'PANW',
          'CRWD',
          'SNPS',
          'CDNS',
        ],
      },
      {
        id: 'communication-services',
        name: 'Communication services',
        symbols: [
          'GOOGL',
          'META',
          'NFLX',
          'TMUS',
          'CMCSA',
          'EA',
          'TTWO',
          'CHTR',
          'WBD',
        ],
      },
      {
        id: 'consumer',
        name: 'Consumer',
        symbols: [
          'AMZN',
          'TSLA',
          'COST',
          'BKNG',
          'PEP',
          'SBUX',
          'MAR',
          'ORLY',
          'MDLZ',
          'ABNB',
        ],
      },
      {
        id: 'health-care',
        name: 'Health care',
        symbols: [
          'ISRG',
          'AMGN',
          'GILD',
          'VRTX',
          'REGN',
          'IDXX',
          'DXCM',
          'GEHC',
          'BIIB',
          'MRNA',
        ],
      },
      {
        id: 'industrials',
        name: 'Industrials',
        symbols: [
          'HON',
          'ADP',
          'PAYX',
          'CSX',
          'CTAS',
          'ODFL',
          'FAST',
          'PCAR',
          'CPRT',
          'VRSK',
        ],
      },
    ],
  },
  {
    id: 'nse',
    name: 'NSE India',
    ...fromYahoo('india'),
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest companies)',
        symbols: [
          'RELIANCE',
          'HDFCBANK',
          'BHARTIARTL',
          'TCS',
          'ICICIBANK',
          'SBIN',
          'INFY',
          'BAJFINANCE',
          'HINDUNILVR',
          'LICI',
        ],
      },
      {
        id: 'banking',
        name: 'Banking',
        symbols: [
          'HDFCBANK',
          'ICICIBANK',
          'SBIN',
          'KOTAKBANK',
          'AXISBANK',
          'BANKBARODA',
          'PNB',
          'CANBK',
          'INDUSINDBK',
          'FEDERALBNK',
        ],
      },
      {
        id: 'financial-services',
        name: 'Financial services',
        symbols: [
          'BAJFINANCE',
          'LICI',
          'BAJAJFINSV',
          'JIOFIN',
          'SBILIFE',
          'HDFCLIFE',
          'SHRIRAMFIN',
          'CHOLAFIN',
          'PFC',
          'RECLTD',
        ],
      },
      {
        id: 'it',
        name: 'Information technology',
        symbols: [
          'TCS',
          'INFY',
          'HCLTECH',
          'WIPRO',
          'TECHM',
          'LTIM',
          'PERSISTENT',
          'COFORGE',
          'MPHASIS',
          'OFSS',
        ],
      },
      {
        id: 'energy',
        name: 'Oil, gas & power',
        symbols: [
          'RELIANCE',
          'NTPC',
          'ONGC',
          'POWERGRID',
          'COALINDIA',
          'IOC',
          'BPCL',
          'ADANIGREEN',
          'TATAPOWER',
          'GAIL',
        ],
      },
      {
        id: 'fmcg',
        name: 'FMCG',
        symbols: [
          'HINDUNILVR',
          'ITC',
          'NESTLEIND',
          'BRITANNIA',
          'TATACONSUM',
          'GODREJCP',
          'VBL',
          'DABUR',
          'MARICO',
          'COLPAL',
        ],
      },
      {
        id: 'auto',
        name: 'Automobile',
        symbols: [
          'MARUTI',
          'M&M',
          'BAJAJ-AUTO',
          'EICHERMOT',
          'TVSMOTOR',
          'HYUNDAI',
          'HEROMOTOCO',
          'BOSCHLTD',
          'MOTHERSON',
          'ASHOKLEY',
        ],
      },
      {
        id: 'pharma',
        name: 'Pharma & healthcare',
        symbols: [
          'SUNPHARMA',
          'DIVISLAB',
          'CIPLA',
          'DRREDDY',
          'APOLLOHOSP',
          'TORNTPHARM',
          'MANKIND',
          'LUPIN',
          'ZYDUSLIFE',
          'AUROPHARMA',
        ],
      },
      {
        id: 'metals',
        name: 'Metals & mining',
        symbols: [
          'JSWSTEEL',
          'TATASTEEL',
          'HINDALCO',
          'VEDL',
          'HINDZINC',
          'JINDALSTEL',
          'NMDC',
          'SAIL',
          'NATIONALUM',
          'APLAPOLLO',
        ],
      },
      {
        id: 'capital-goods',
        name: 'Capital goods & infrastructure',
        symbols: [
          'LT',
          'ADANIPORTS',
          'ULTRACEMCO',
          'HAL',
          'BEL',
          'SIEMENS',
          'ABB',
          'GRASIM',
          'CGPOWER',
          'SHREECEM',
        ],
      },
    ],
  },
  {
    id: 'ftse100',
    name: 'FTSE 100',
    ...fromYahoo('uk'),
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest members)',
        symbols: [
          'HSBA',
          'AZN',
          'SHEL',
          'ULVR',
          'RR',
          'BATS',
          'RIO',
          'GSK',
          'BARC',
          'BP',
        ],
      },
      {
        id: 'financials',
        name: 'Banks & financials',
        symbols: [
          'HSBA',
          'BARC',
          'LLOY',
          'NWG',
          'LSEG',
          'STAN',
          'PRU',
          'III',
          'AV',
          'LGEN',
        ],
      },
      {
        id: 'energy-mining',
        name: 'Energy & mining',
        symbols: ['SHEL', 'BP', 'RIO', 'GLEN', 'AAL', 'ANTO', 'FRES'],
      },
      {
        id: 'consumer-staples',
        name: 'Consumer staples',
        symbols: [
          'ULVR',
          'BATS',
          'DGE',
          'TSCO',
          'IMB',
          'RKT',
          'ABF',
          'SBRY',
          'CCH',
        ],
      },
      {
        id: 'health-care',
        name: 'Health care',
        symbols: ['AZN', 'GSK', 'HLN', 'SN', 'CTEC'],
      },
      {
        id: 'industrials',
        name: 'Industrials & defence',
        symbols: ['RR', 'BA', 'BNZL', 'SMIN', 'WEIR', 'IMI', 'HLMA', 'ITRK'],
      },
      {
        id: 'services',
        name: 'Consumer & business services',
        symbols: ['REL', 'CPG', 'EXPN', 'NXT', 'IHG', 'AUTO', 'WTB', 'KGF'],
      },
      {
        id: 'utilities-telecom',
        name: 'Utilities & telecom',
        symbols: ['NG', 'SSE', 'UU', 'SVT', 'CNA', 'VOD', 'BT-A'],
      },
    ],
  },
  {
    id: 'hangseng',
    name: 'Hang Seng Index',
    ...fromYahoo('hk'),
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest members)',
        symbols: [
          '0700',
          '9988',
          '0005',
          '1810',
          '0939',
          '1398',
          '0941',
          '1299',
          '3690',
          '0883',
        ],
      },
      {
        id: 'financials',
        name: 'Banks & financials',
        symbols: [
          '0005',
          '0939',
          '1398',
          '3988',
          '1299',
          '2318',
          '0388',
          '3968',
          '2628',
          '2388',
        ],
      },
      {
        id: 'technology',
        name: 'Technology & internet',
        symbols: [
          '0700',
          '9988',
          '3690',
          '1810',
          '9618',
          '9999',
          '1024',
          '9888',
          '0981',
          '0992',
        ],
      },
      {
        id: 'autos',
        name: 'Autos & electric vehicles',
        symbols: ['1211', '0175', '2015', '9868', '0285'],
      },
      {
        id: 'consumer',
        name: 'Consumer & casinos',
        symbols: [
          '2020',
          '9633',
          '0291',
          '1929',
          '0027',
          '1928',
          '2319',
          '6862',
          '0322',
          '2331',
        ],
      },
      {
        id: 'energy-utilities',
        name: 'Energy, utilities & telecom',
        symbols: [
          '0941',
          '0883',
          '0857',
          '0386',
          '1088',
          '0762',
          '0728',
          '0002',
          '0003',
          '0006',
        ],
      },
      {
        id: 'property',
        name: 'Property & conglomerates',
        symbols: [
          '0016',
          '1113',
          '0001',
          '0823',
          '1109',
          '0688',
          '0012',
          '0019',
        ],
      },
    ],
  },
  {
    id: 'nikkei225',
    name: 'Nikkei 225',
    ...fromYahoo('japan'),
    industries: [
      {
        id: 'all',
        name: 'All sectors (largest members)',
        symbols: [
          '7203',
          '8306',
          '6758',
          '9984',
          '6501',
          '6857',
          '8035',
          '9983',
          '8316',
          '7974',
        ],
      },
      {
        id: 'semiconductors',
        name: 'Semiconductors & equipment',
        symbols: ['8035', '6857', '4063', '6146', '6723', '7735', '6920'],
      },
      {
        id: 'electronics',
        name: 'Electronics & IT',
        symbols: [
          '6758',
          '6501',
          '6702',
          '6503',
          '6981',
          '6701',
          '6954',
          '6762',
          '6594',
        ],
      },
      {
        id: 'autos-machinery',
        name: 'Autos & machinery',
        symbols: [
          '7203',
          '7267',
          '6902',
          '7269',
          '7011',
          '6367',
          '6301',
          '7012',
          '7270',
          '7201',
        ],
      },
      {
        id: 'financials',
        name: 'Banks & financials',
        symbols: [
          '8306',
          '8316',
          '8411',
          '8766',
          '8591',
          '8604',
          '8750',
          '8630',
          '8725',
          '8309',
        ],
      },
      {
        id: 'trading',
        name: 'Trading houses',
        symbols: ['8058', '8001', '8031', '8053', '8002', '8015', '2768'],
      },
      {
        id: 'consumer',
        name: 'Consumer & retail',
        symbols: [
          '9983',
          '7974',
          '3382',
          '2914',
          '4661',
          '4452',
          '2502',
          '2802',
          '8267',
          '9843',
        ],
      },
      {
        id: 'health-care',
        name: 'Pharma & health care',
        symbols: [
          '4502',
          '4568',
          '4519',
          '7741',
          '4578',
          '4543',
          '4503',
          '4507',
          '7733',
          '4523',
        ],
      },
      {
        id: 'telecom-services',
        name: 'Telecom & internet',
        symbols: [
          '9984',
          '9432',
          '9433',
          '9434',
          '6098',
          '4689',
          '4755',
          '9766',
        ],
      },
    ],
  },
];

export function findMarket(id: MarketId): Market {
  return markets.find((market) => market.id === id)!;
}

/**
 * Parses an edited ticker list: upper-cased, split on commas and spaces, put
 * in Yahoo's form (suffix removed, Hong Kong codes padded) and deduplicated.
 * Invalid entries are reported as typed.
 */
export function parseTickers(market: Market, text: string) {
  const tickers: string[] = [];
  const invalid: string[] = [];
  for (const typed of new Set(text.toUpperCase().split(/[\s,]+/))) {
    if (!typed) continue;
    const ticker = market.normalizeTicker(typed);
    if (!market.tickerPattern.test(ticker)) invalid.push(typed);
    else if (!tickers.includes(ticker)) tickers.push(ticker);
  }
  return { tickers, invalid };
}
