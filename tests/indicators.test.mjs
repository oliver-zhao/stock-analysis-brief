import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as stock from '../skills/stock-analysis-brief/scripts/stock.mjs';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const { bars } = stock.parseChart(load('synthetic-chart.json'));
const reference = load('synthetic-reference.json');

const high = bars.map((b) => b.high), low = bars.map((b) => b.low);
const close = bars.map((b) => b.close), volume = bars.map((b) => b.volume);

/** Same nulls in the same places, and numbers equal to within floating-point noise. */
function assertSeries(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label}: length`);
  let compared = 0;
  for (let i = 0; i < expected.length; i++) {
    if (expected[i] === null) {
      assert.equal(actual[i], null, `${label}[${i}] should be null`);
      continue;
    }
    assert.notEqual(actual[i], null, `${label}[${i}] should be a number`);
    const tolerance = 1e-9 * Math.max(1, Math.abs(expected[i]));
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `${label}[${i}]: got ${actual[i]}, reference ${expected[i]}`);
    compared++;
  }
  assert.ok(compared > 100, `${label}: only ${compared} values were compared`);
}

test('the fixture is the 600-bar synthetic series', () => {
  assert.equal(bars.length, 600);
});

// Every series below is checked over the whole history against values that
// tests/tools/reference.py computed with pandas.
const macd = stock.macd(close);
const bands = stock.bollinger(close);
const adx = stock.adx(high, low, close);
const stochastic = stock.stochastic(high, low, close);
const channel = stock.donchian(high, low);
const cloud = stock.ichimoku(high, low);
const weekly = stock.weeklyCloses(bars);

const cases = {
  sma20: stock.sma(close, 20),
  ema20: stock.ema(close, 20),
  ema50: stock.ema(close, 50),
  ema200: stock.ema(close, 200),
  rsi14: stock.rsi(close, 14),
  macd: macd.line,
  macd_signal: macd.signal,
  macd_histogram: macd.histogram,
  bollinger_upper: bands.upper,
  bollinger_lower: bands.lower,
  atr14: stock.atr(high, low, close, 14),
  plus_di: adx.plusDI,
  minus_di: adx.minusDI,
  adx14: adx.adx,
  stochastic_k: stochastic.k,
  stochastic_d: stochastic.d,
  donchian_upper_20: channel.upper,
  donchian_lower_20: channel.lower,
  ichimoku_conversion: cloud.conversion,
  ichimoku_base: cloud.base,
  cmf20: stock.cmf(high, low, close, volume, 20),
  weekly_close: weekly,
};

test('the pandas reference covers exactly the series under test', () => {
  assert.deepEqual(Object.keys(reference).sort(), [...Object.keys(cases), 'rsi14_weekly'].sort());
});

for (const [name, actual] of Object.entries(cases)) {
  test(`${name} matches the pandas reference`, () => assertSeries(actual, reference[name], name));
}

test('weekly RSI matches the pandas reference', () => {
  const actual = stock.rsi(weekly, 14);
  assert.equal(actual.length, reference.rsi14_weekly.length);
  let compared = 0;
  reference.rsi14_weekly.forEach((expected, i) => {
    if (expected === null) return assert.equal(actual[i], null);
    assert.ok(Math.abs(actual[i] - expected) < 1e-9, `week ${i}: got ${actual[i]}, reference ${expected}`);
    compared++;
  });
  assert.ok(compared > 50);
});

test('RSI reproduces the widely published 14-period worked example', () => {
  // Closes and RSI values as commonly published for this example. The published
  // RSI column was computed from closes with more decimals than the two shown
  // here, hence the 0.1 tolerance.
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28,
    46.28, 46.00, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18, 44.22, 44.57,
    43.42, 42.66, 43.13];
  const published = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99,
    41.46, 41.87, 45.46, 37.30, 33.08, 37.77];
  const actual = stock.rsi(closes, 14);
  assert.ok(actual.slice(0, 14).every((v) => v === null));
  assert.equal(actual.length - 14, published.length);
  published.forEach((expected, i) => {
    assert.ok(Math.abs(actual[14 + i] - expected) < 0.1, `RSI #${i}: got ${actual[14 + i]}, published ${expected}`);
  });
});

test('sma: hand-checked values and warm-up', () => {
  assert.deepEqual(stock.sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(stock.sma([null, null, 2, 4, 6], 2), [null, null, null, 3, 5]);
  assert.deepEqual(stock.sma([1, 2], 3), [null, null]);
});

test('ema and rma: seeded with the simple average, then recursive', () => {
  // n = 3: seed = mean(1, 2, 3) = 2 at index 2.
  // ema alpha = 0.5: 0.5*4 + 0.5*2 = 3, then 0.5*5 + 0.5*3 = 4.
  assert.deepEqual(stock.ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  // rma alpha = 1/3: (2*2 + 4)/3 = 8/3, then (2*8/3 + 5)/3 = 31/9.
  const wilder = stock.rma([1, 2, 3, 4, 5], 3);
  assert.deepEqual(wilder.slice(0, 3), [null, null, 2]);
  assert.ok(Math.abs(wilder[3] - 8 / 3) < 1e-12);
  assert.ok(Math.abs(wilder[4] - 31 / 9) < 1e-12);
  assert.deepEqual(stock.ema([1, 2], 3), [null, null]);
  assert.deepEqual(stock.ema([], 3), []);
});

test('rolling max and min include the current bar', () => {
  assert.deepEqual(stock.rollingMax([3, 1, 4, 1, 5], 2), [null, 3, 4, 4, 5]);
  assert.deepEqual(stock.rollingMin([3, 1, 4, 1, 5], 2), [null, 1, 1, 1, 1]);
});

test('true range uses the previous close for gaps', () => {
  // Bar 1 gaps up: range 1, but distance from the previous close (10) to the high (15) is 5.
  assert.deepEqual(stock.trueRange([11, 15], [9, 14], [10, 14.5]), [2, 5]);
  // Bar 1 gaps down: distance from the previous close (10) to the low (6) is 4.
  assert.deepEqual(stock.trueRange([11, 7], [9, 6], [10, 6.5]), [2, 4]);
});

test('RSI edge cases: only gains, only losses, no movement', () => {
  const rising = Array.from({ length: 20 }, (_, i) => 10 + i);
  const falling = Array.from({ length: 20 }, (_, i) => 30 - i);
  const flat = new Array(20).fill(10);
  assert.equal(stock.rsi(rising, 14).at(-1), 100);
  assert.equal(stock.rsi(falling, 14).at(-1), 0);
  assert.equal(stock.rsi(flat, 14).at(-1), 50);
});

test('zero-range windows do not produce NaN', () => {
  const flat = new Array(40).fill(10);
  const zeroVolume = new Array(40).fill(0);
  assert.equal(stock.stochastic(flat, flat, flat).k.at(-1), 50);
  assert.equal(stock.cmf(flat, flat, flat, zeroVolume).at(-1), 0);
  const flatAdx = stock.adx(flat, flat, flat);
  assert.equal(flatAdx.adx.at(-1), 0);
  assert.equal(flatAdx.plusDI.at(-1), 0);
});

test('weekly closes take the last close of each Monday-to-Sunday week', () => {
  const week = [
    { date: '2024-01-01', close: 1 }, // Monday
    { date: '2024-01-05', close: 2 }, // Friday, same week
    { date: '2024-01-08', close: 3 }, // next Monday
    { date: '2024-01-14', close: 4 }, // Sunday, still that week
    { date: '2024-01-15', close: 5 },
  ];
  assert.deepEqual(stock.weeklyCloses(week), [2, 4, 5]);
});
