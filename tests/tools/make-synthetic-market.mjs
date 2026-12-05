// Generates tests/fixtures/synthetic-market.json: made-up answers in the shape
// of the data source's, for one run of market.mjs on the US market. The index
// and fund symbols are the real ones the script asks for; every price, volume,
// company and headline is invented. Deterministic, so re-running it reproduces
// the committed file byte for byte. No real market data is involved.
//
//   node tests/tools/make-synthetic-market.mjs

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86400;
const BARS = 600;
const cents = (x) => Math.round(x * 100) / 100;

// 600 weekdays starting on a Monday, each stamped 14:30 UTC.
const days = [];
for (let day = Date.UTC(2023, 0, 2, 14, 30) / 1000; days.length < BARS; day += DAY) {
  if (![0, 6].includes(new Date(day * 1000).getUTCDay())) days.push(day);
}
const lastDay = days[days.length - 1];
const SESSION_SECONDS = 23400;

function walk(seed, start, phase) {
  const random = mulberry32(seed);
  const open = [], high = [], low = [], close = [], volume = [];
  let previousClose = start;
  for (let i = 0; i < BARS; i++) {
    const drift = Math.sin(i / 70 + phase) * 0.0012;
    const o = cents(previousClose * (1 + (random() - 0.5) * 0.004));
    const c = cents(o * (1 + drift + (random() - 0.5) * 0.02));
    open.push(o); close.push(c);
    high.push(cents(Math.max(o, c) * (1 + random() * 0.006)));
    low.push(cents(Math.min(o, c) * (1 - random() * 0.006)));
    volume.push(Math.round(2e9 + random() * 2e9));
    previousClose = c;
  }
  return { open, high, low, close, volume };
}

function chart(symbol, name, seed, start, phase) {
  const quote = walk(seed, start, phase);
  return {
    chart: {
      result: [{
        meta: {
          currency: 'USD',
          symbol,
          exchangeName: 'TST',
          fullExchangeName: 'Test Exchange',
          instrumentType: 'INDEX',
          gmtoffset: -14400,
          exchangeTimezoneName: 'America/New_York',
          longName: name,
          regularMarketTime: lastDay + SESSION_SECONDS,
          regularMarketPrice: quote.close[BARS - 1],
          currentTradingPeriod: { regular: { start: lastDay, end: lastDay + SESSION_SECONDS, gmtoffset: -14400 } },
        },
        timestamp: days,
        indicators: { quote: [quote] },
      }],
      error: null,
    },
  };
}

const charts = {
  '^GSPC': chart('^GSPC', 'Synthetic 500', 11, 1000, 0),
  '^IXIC': chart('^IXIC', 'Synthetic Composite', 12, 3000, 0.6),
  '^DJI': chart('^DJI', 'Synthetic Industrial Average', 13, 8000, 1.9),
  '^RUT': chart('^RUT', 'Synthetic 2000', 14, 500, 3.1),
};

// Closes-only series for the batch endpoint: 63 points each.
const POINTS = 63;
function closes(seed, start, drift) {
  const random = mulberry32(seed);
  const out = [];
  let value = start;
  for (let i = 0; i < POINTS; i++) {
    value = cents(value * (1 + drift + (random() - 0.5) * 0.03));
    out.push(value);
  }
  return out;
}
const sessionDays = days.slice(-POINTS);
const spark = {};
const SECTORS = ['XLK', 'XLF', 'XLE', 'XLV', 'XLY', 'XLP', 'XLI', 'XLB', 'XLU', 'XLRE', 'XLC'];
SECTORS.forEach((symbol, i) => {
  spark[symbol] = { symbol, timestamp: sessionDays, close: closes(100 + i, 20 + 7 * i, (i - 5) * 0.0004) };
});
// One sector closed exactly unchanged on the last day.
spark.XLU.close[POINTS - 1] = spark.XLU.close[POINTS - 2];

const at = (offsetSeconds) => sessionDays.map((day) => day + offsetSeconds);
spark['^VIX'] = { symbol: '^VIX', timestamp: at(-6.5 * 3600), close: closes(201, 15, 0) };
// The yield series stops a day early, as happens when a series is updated late.
spark['^TNX'] = { symbol: '^TNX', timestamp: at(-70 * 60).slice(0, -1), close: closes(202, 3.2, 0).slice(0, -1) };
spark['DX-Y.NYB'] = { symbol: 'DX-Y.NYB', timestamp: at(-9.5 * 3600), close: closes(203, 90, 0) };
spark['CL=F'] = { symbol: 'CL=F', timestamp: at(-9.5 * 3600), close: closes(204, 55, 0.0005) };
spark['HG=F'] = { symbol: 'HG=F', timestamp: at(-9.5 * 3600), close: closes(206, 3, 0) };
// Gold has one empty close in the middle of the series.
spark['GC=F'] = { symbol: 'GC=F', timestamp: at(-9.5 * 3600), close: closes(205, 1500, 0.0003) };
spark['GC=F'].close[40] = null;
// The crypto series trades every day, and already has a bar for the day after
// the session, which opened after the stock market closed.
const everyDay = [];
for (let day = lastDay - 14.5 * 3600 - (POINTS - 1) * DAY; everyDay.length < POINTS + 1; day += DAY) everyDay.push(day);
spark['BTC-USD'] = { symbol: 'BTC-USD', timestamp: everyDay, close: [...closes(207, 20000, 0), 20000] };

// Stock lists. Companies and tickers are invented.
const closeTime = lastDay + SESSION_SECONDS;
const stock = (symbol, name, price, change, volume, cap, extra = {}) => ({
  symbol, shortName: name.toUpperCase().slice(0, 14), longName: name, quoteType: 'EQUITY', currency: 'USD',
  regularMarketPrice: price, regularMarketChangePercent: change, regularMarketVolume: volume, marketCap: cap,
  regularMarketTime: closeTime, ...extra,
});
const withoutCap = (quote) => { const { marketCap, ...rest } = quote; return rest; };
const screener = (title, quotes) => ({ finance: { result: [{ title, count: quotes.length, total: quotes.length, quotes }], error: null } });

const screeners = {
  gainers: screener('Synthetic gainers', [
    stock('FAKEA', 'Made-up Alpha Inc.', 42.5, 31.2345, 12000000, 9.1e9),
    stock('FAKEB.XA', 'Made-up Beta Inc. (second venue)', 18.2, 28.01, 5000000, 4e9),
    stock('FAKEC', 'Made-up Gamma Inc.', 0.02, 25, 900000000, 5e7),
    stock('FAKED', 'Made-up Delta Fund', 55, 22.2, 3000000, 6e9, { quoteType: 'ETF' }),
    stock('FAKEE', 'Made-up Epsilon Corp.', 130.75, 18.4, 2500000, 2.2e10),
    stock('FAKEF', 'Made-up Zeta Corp.', 3, 15, 1000, 3e9),
    stock('FAKEG', 'Made-up Eta Corp.', 77, 14, 4000000, 8e9, { regularMarketTime: closeTime - 2 * DAY }),
    withoutCap(stock('FAKEH', 'Made-up Theta Corp.', 21, 13, 6000000, 0)),
    stock('FAKEI', 'Made-up Iota Corp.', 64.1, 12.1, 7200000, 5.5e9),
    stock('FAKEJ', 'Made-up Kappa Corp.', 9.99, 9.87, 30000000, 2.5e9),
    stock('FAKEK', 'Made-up Lambda Corp.', 250, 8.05, 1100000, 7.7e10),
    stock('FAKEL', 'Made-up Mu Corp.', 15.5, 7.5, 9000000, 3.3e9),
    stock('FAKEM', 'Made-up Nu Corp.', 88, 6.2, 2000000, 4.4e9),
    stock('FAKEN', 'Made-up Xi Corp.', 30, -1, 5000000, 4e9),
  ]),
  losers: screener('Synthetic losers', [
    stock('FAKEO', 'Made-up Omicron Corp.', 12.34, -22.5, 15000000, 3.1e9),
    stock('FAKEP', 'Made-up Pi Corp.', 71.2, -14.25, 8000000, 1.2e10),
    stock('FAKEQ', 'Made-up Rho Corp.', 5.05, -11, 40000000, 2.1e9),
    stock('FAKEC', 'Made-up Gamma Inc.', 0.02, -10, 900000000, 5e7),
    stock('FAKER', 'Made-up Sigma Corp.', 199, -9.4, 900000, 6.6e10),
  ]),
  actives: screener('Synthetic most active', [
    stock('FAKEC', 'Made-up Gamma Inc.', 0.02, 25, 900000000, 5e7),
    stock('FAKES', 'Made-up Tau Corp.', 14.9, -4.36, 271000000, 4.2e10),
    stock('FAKET', 'Made-up Upsilon Corp.', 150.5, -0.76, 262000000, 3.6e12),
    stock('FAKEJ', 'Made-up Kappa Corp.', 9.99, 9.87, 30000000, 2.5e9),
    stock('FAKEQ', 'Made-up Rho Corp.', 5.05, -11, 40000000, 2.1e9),
    stock('FAKEO', 'Made-up Omicron Corp.', 12.34, -22.5, 15000000, 3.1e9),
    stock('FAKEA', 'Made-up Alpha Inc.', 42.5, 31.2345, 12000000, 9.1e9),
    stock('FAKEU', 'Made-up Phi Corp.', 33, 1.5, 11000000, 5e9),
  ]),
};

const target = fileURLToPath(new URL('../fixtures/synthetic-market.json', import.meta.url));
writeFileSync(target, `${JSON.stringify({ charts, spark, screeners })}\n`);
console.log(`wrote ${Object.keys(charts).length} charts, ${Object.keys(spark).length} series and ${Object.keys(screeners).length} lists to ${target}`);
