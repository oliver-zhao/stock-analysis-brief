// Generates tests/fixtures/synthetic-market-au.json: made-up answers in the
// shape of the data source's for one run of market.mjs on the Australian
// market, shortly after a close. The index, sector and currency symbols are
// the real ones the script asks for; every level, volume, company and price
// is invented. Deterministic, so re-running it reproduces the committed file
// byte for byte. No real market data is involved.
//
// What it has that the US fixture has not:
//   - daily bars stamped at the opening time, which is 23:00 UTC of the day
//     before (10:00 in Sydney at UTC+11; summer time is not modelled, every
//     bar is stamped the same way);
//   - the latest day as two rows, one at the opening time with no prices yet
//     and one at the time of the last quote, after the scheduled end;
//   - no index volume;
//   - a currency series with day-long bars starting at 00:00 UTC, one of
//     which is still trading at the time of the last quote;
//   - stocks whose last trade is before 00:00 UTC, so on the previous UTC day.
//
//   node tests/tools/make-synthetic-market-au.mjs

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

const DAY = 86400, HOUR = 3600;
const BARS = 300;
const OFFSET = 39600; // UTC+11
const cents = (x) => Math.round(x * 100) / 100;

// 300 Sydney weekdays ending on Friday 2025-02-14, each stamped at 23:00 UTC
// of the day before.
const opens = [];
for (let day = Date.UTC(2025, 1, 13, 23, 0) / 1000; opens.length < BARS; day -= DAY) {
  if (![0, 6].includes(new Date((day + OFFSET) * 1000).getUTCDay())) opens.unshift(day);
}
const lastOpen = opens[BARS - 1];
const SESSION_END = lastOpen + 6 * HOUR + 12 * 60; // 05:12 UTC, 16:12 in Sydney
const QUOTE_TIME = SESSION_END + 85 * 60 + 45; // the final value is stamped well after the scheduled end

function chart(symbol, name, seed, start, phase) {
  const random = mulberry32(seed);
  const open = [], high = [], low = [], close = [], volume = [];
  let previousClose = start;
  for (let i = 0; i < BARS; i++) {
    const drift = Math.sin(i / 50 + phase) * 0.001;
    const o = cents(previousClose * (1 + (random() - 0.5) * 0.004));
    const c = cents(o * (1 + drift + (random() - 0.5) * 0.016));
    open.push(o); close.push(c);
    high.push(cents(Math.max(o, c) * (1 + random() * 0.005)));
    low.push(cents(Math.min(o, c) * (1 - random() * 0.005)));
    volume.push(0);
    previousClose = c;
  }
  // The latest day twice: an empty row at the opening time, then the prices
  // in a row stamped with the time of the last quote.
  const timestamp = [...opens, QUOTE_TIME];
  for (const series of [open, high, low, close]) series.push(series[BARS - 1]), series[BARS - 1] = null;
  volume.push(0);
  return {
    chart: {
      result: [{
        meta: {
          currency: 'AUD',
          symbol,
          exchangeName: 'TST',
          fullExchangeName: 'Test Exchange',
          instrumentType: 'INDEX',
          gmtoffset: OFFSET,
          exchangeTimezoneName: 'Australia/Sydney',
          longName: name,
          regularMarketTime: QUOTE_TIME,
          regularMarketPrice: close[BARS],
          currentTradingPeriod: { regular: { start: lastOpen, end: SESSION_END, gmtoffset: OFFSET } },
        },
        timestamp,
        indicators: { quote: [{ open, high, low, close, volume }] },
      }],
      error: null,
    },
  };
}

const charts = {
  '^AXJO': chart('^AXJO', 'Synthetic 200', 31, 6000, 0.4),
  '^AORD': chart('^AORD', 'Synthetic All Ordinaries', 32, 6200, 0.9),
  '^AXSO': chart('^AXSO', 'Synthetic Small Ordinaries', 33, 2500, 2.2),
};

// Closes-only series for the batch endpoint: 63 points each.
const POINTS = 63;
function closes(seed, start, drift, digits = 2) {
  const random = mulberry32(seed);
  const out = [];
  let value = start;
  for (let i = 0; i < POINTS; i++) {
    value = Number((value * (1 + drift + (random() - 0.5) * 0.03)).toFixed(digits));
    out.push(value);
  }
  return out;
}
const sessionOpens = opens.slice(-POINTS);
const spark = {};
const SECTORS = ['^AXFJ', '^AXMJ', '^AXEJ', '^AXHJ', '^AXIJ', '^AXDJ', '^AXSJ', '^AXNJ', '^AXUJ', '^AXTJ', '^AXPJ'];
SECTORS.forEach((symbol, i) => {
  spark[symbol] = { symbol, timestamp: sessionOpens, close: closes(300 + i, 1500 + 900 * i, (5 - i) * 0.0004) };
});

// The UTC midnights of the last 63 Sydney weekdays: the dates the sessions
// fall on. A US instrument's bar for a date opens after that day's Sydney
// session has ended.
const midnights = sessionOpens.map((open) => open + HOUR);
const usBars = (offsetSeconds) => midnights.map((day) => day + offsetSeconds);
// These three open after the time of the last quote on the session's date,
// so they have no bar for it yet.
const untilYesterday = (entry) => ({ ...entry, timestamp: entry.timestamp.slice(0, -1), close: entry.close.slice(0, -1) });
spark['^GSPC'] = untilYesterday({ symbol: '^GSPC', timestamp: usBars(14.5 * HOUR), close: closes(401, 1200, 0.0003) });
spark['^VIX'] = untilYesterday({ symbol: '^VIX', timestamp: usBars(8 * HOUR), close: closes(402, 16, 0) });
spark['^TNX'] = untilYesterday({ symbol: '^TNX', timestamp: usBars(13 * HOUR + 1200), close: closes(403, 3.4, 0, 3) });
// The dollar index and the futures have day-long bars from 05:00 UTC: the one
// of the session's date opened twelve minutes before the session ended.
spark['DX-Y.NYB'] = { symbol: 'DX-Y.NYB', timestamp: usBars(5 * HOUR), close: closes(404, 95, 0) };
spark['CL=F'] = { symbol: 'CL=F', timestamp: usBars(5 * HOUR), close: closes(405, 60, 0.0004) };
spark['GC=F'] = { symbol: 'GC=F', timestamp: usBars(5 * HOUR), close: closes(406, 1400, 0.0002) };
spark['HG=F'] = { symbol: 'HG=F', timestamp: usBars(5 * HOUR), close: closes(407, 3.2, 0, 3) };
// The currency's bars run from 00:00 UTC for a day. The one of the session's
// date opened five hours before the session ended and is still trading at
// the time of the last quote.
spark['AUDUSD=X'] = { symbol: 'AUDUSD=X', timestamp: midnights, close: closes(408, 0.7, 0, 4) };

// Stock lists. Companies and tickers are invented.
const stock = (symbol, name, price, change, volume, cap, extra = {}) => ({
  symbol, shortName: name.toUpperCase().slice(0, 14), longName: name, quoteType: 'EQUITY', currency: 'AUD',
  regularMarketPrice: price, regularMarketChangePercent: change, regularMarketVolume: volume, marketCap: cap,
  regularMarketTime: SESSION_END - 120, ...extra,
});
const screener = (title, quotes) => ({ finance: { result: [{ title, count: quotes.length, total: quotes.length, quotes }], error: null } });
const MORNING = lastOpen + 40 * 60; // 23:40 UTC of the day before: the same Sydney day

const screeners = {
  gainers: screener('Synthetic gainers', [
    stock('FAKA.AX', 'Made-up Acacia Ltd', 3.1, 14.5, 4000000, 9e8),
    stock('FAKA.XA', 'Made-up Acacia Ltd (second venue)', 3.1, 14.5, 300000, 9e8),
    stock('FAKB.AX', 'Made-up Banksia Ltd', 0.004, 100, 500000000, 4e6),
    // Last traded in the morning, before 00:00 UTC.
    stock('FAKC.AX', 'Made-up Correa Ltd', 12.4, 9.8, 900000, 2.5e9, { regularMarketTime: MORNING }),
    stock('FAKD.AX', 'Made-up Dampiera Ltd', 45.2, 6.1, 700000, 3e10),
    stock('FAKE.AX', 'Made-up Epacris Ltd', 7.7, 5.5, 1500000, 4e8, { regularMarketTime: SESSION_END - 3 * DAY }),
    stock('FAKF.AX', 'Made-up Flindersia Ltd', 1.95, 4.2, 6000000, 6e8),
  ]),
  losers: screener('Synthetic losers', [
    stock('FAKG.AX', 'Made-up Grevillea Ltd', 2.2, -11.3, 5000000, 7e8),
    stock('FAKH.AX', 'Made-up Hakea Ltd', 18.9, -7.4, 800000, 5e9, { regularMarketTime: MORNING }),
    stock('FAKI.AX', 'Made-up Isopogon Ltd', 0.6, -6.6, 9000000, 2.1e8),
  ]),
  actives: screener('Synthetic most active', [
    stock('FAKB.AX', 'Made-up Banksia Ltd', 0.004, 100, 500000000, 4e6),
    stock('FAKJ.AX', 'Made-up Jacksonia Ltd', 0.85, -2.3, 60000000, 1.2e9),
    stock('FAKI.AX', 'Made-up Isopogon Ltd', 0.6, -6.6, 9000000, 2.1e8),
    stock('FAKF.AX', 'Made-up Flindersia Ltd', 1.95, 4.2, 6000000, 6e8),
    stock('FAKG.AX', 'Made-up Grevillea Ltd', 2.2, -11.3, 5000000, 7e8),
    stock('FAKA.AX', 'Made-up Acacia Ltd', 3.1, 14.5, 4000000, 9e8),
  ]),
};

const target = fileURLToPath(new URL('../fixtures/synthetic-market-au.json', import.meta.url));
writeFileSync(target, `${JSON.stringify({ charts, spark, screeners })}\n`);
console.log(`wrote ${Object.keys(charts).length} charts, ${Object.keys(spark).length} series and ${Object.keys(screeners).length} lists to ${target}`);
