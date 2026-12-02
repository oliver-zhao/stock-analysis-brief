// Generates tests/fixtures/synthetic-chart.json: a made-up price history in the
// shape of a Yahoo chart response. Deterministic, so re-running it reproduces
// the committed file byte for byte. No real market data is involved.
//
//   node tests/tools/make-synthetic.mjs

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

const BARS = 600;
const FLAT_BARS = new Set([150, 151, 402]); // open = high = low = close, zero-range edge case
const random = mulberry32(20261202);
const cents = (x) => Math.round(x * 100) / 100;

const timestamp = [], open = [], high = [], low = [], close = [], volume = [];
let day = Date.UTC(2023, 0, 2, 14, 30) / 1000; // a Monday
let previousClose = 100;
for (let i = 0; i < BARS; i++) {
  while ([0, 6].includes(new Date(day * 1000).getUTCDay())) day += 86400;
  // A slow regime switch gives the series trends as well as noise.
  const drift = Math.sin(i / 70) * 0.0015;
  let o = cents(previousClose * (1 + (random() - 0.5) * 0.01));
  let c = cents(o * (1 + drift + (random() - 0.5) * 0.04));
  let h = cents(Math.max(o, c) * (1 + random() * 0.012));
  let l = cents(Math.min(o, c) * (1 - random() * 0.012));
  if (FLAT_BARS.has(i)) { o = h = l = c = cents(previousClose); }
  timestamp.push(day);
  open.push(o); high.push(h); low.push(l); close.push(c);
  volume.push(FLAT_BARS.has(i) ? 0 : Math.round(500000 + random() * 2500000));
  previousClose = c;
  day += 86400;
}

const lastTimestamp = timestamp[timestamp.length - 1];
const chart = {
  chart: {
    result: [{
      meta: {
        currency: 'USD',
        symbol: 'SYNTH',
        exchangeName: 'TST',
        fullExchangeName: 'Test Exchange',
        instrumentType: 'EQUITY',
        gmtoffset: 0,
        exchangeTimezoneName: 'UTC',
        longName: 'Synthetic Test Company',
        regularMarketTime: lastTimestamp + 23400,
        regularMarketPrice: close[close.length - 1],
        currentTradingPeriod: {
          regular: { start: lastTimestamp, end: lastTimestamp + 23400, gmtoffset: 0 },
        },
      },
      timestamp,
      indicators: { quote: [{ open, high, low, close, volume }] },
    }],
    error: null,
  },
};

const target = fileURLToPath(new URL('../fixtures/synthetic-chart.json', import.meta.url));
writeFileSync(target, `${JSON.stringify(chart)}\n`);
console.log(`wrote ${BARS} bars to ${target}`);
