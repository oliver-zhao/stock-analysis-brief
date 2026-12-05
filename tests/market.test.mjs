// market-close-brief: parsing, calculations, filters, the data pack and the
// command line. Everything runs on the synthetic fixture.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as market from '../skills/market-close-brief/scripts/market.mjs';
import { BENCHMARK, benchmarkChart, fixture, lastBar, NOW, newsXml, ok, pubDate, usInputs, usPack } from './tools/market-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/market-close-brief/scripts/market.mjs', import.meta.url));
const STUB = fileURLToPath(new URL('./tools/stub-fetch.cjs', import.meta.url));
const DAY = 86400, HOUR = 3600;
const rounded = (x, digits = 4) => Number(x.toFixed(digits));
const pctChange = (now, before) => (now / before - 1) * 100;
const pack = usPack();
const chart = benchmarkChart();
const CONFIG = market.MARKETS.us.indices[0];
const entryOf = (change) => {
  const copy = benchmarkChart();
  const missing = [], notes = [];
  const changed = change(copy) ?? copy;
  return { entry: market.indexEntry(CONFIG, changed, { missing, notes }), missing, notes };
};

function assertBriefError(fn, code, text) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof market.BriefError, `expected BriefError, got ${error}`);
    assert.equal(error.code, code);
    if (text) assert.ok(error.message.includes(text), `message "${error.message}" should mention "${text}"`);
    return true;
  });
}

// ── Market tables ────────────────────────────────────────────────────────────

test('every market has one benchmark, and its batch request fits the endpoint', () => {
  assert.deepEqual(market.MARKET_CODES, ['us', 'au', 'hk', 'cn']);
  for (const [code, config] of Object.entries(market.MARKETS)) {
    assert.equal(config.indices.filter((entry) => entry.benchmark).length, 1, code);
    assert.equal(config.indices[0].benchmark, true, `${code}: the benchmark is listed first`);
    const batch = [...config.sectors.map((entry) => entry.symbol), ...config.crossAssets];
    assert.ok(batch.length <= market.SPARK_LIMIT, `${code} asks for ${batch.length} series in one request`);
    assert.equal(new Set(batch).size, batch.length, `${code}: no symbol twice`);
    for (const symbol of config.crossAssets) assert.ok(market.CROSS_ASSETS[symbol], `${code}: ${symbol} has no entry in CROSS_ASSETS`);
    for (const entry of config.sectors) assert.ok(['index', 'etf_proxy'].includes(entry.kind));
    assert.doesNotThrow(() => market.dateInZone(0, config.timezone));
  }
  for (const entry of Object.values(market.CROSS_ASSETS)) assert.doesNotThrow(() => market.dateInZone(0, entry.timezone));
});

// ── Dates ────────────────────────────────────────────────────────────────────

test('dateInZone gives the calendar date where the instrument trades', () => {
  const at = (iso) => Date.parse(iso) / 1000;
  assert.equal(market.dateInZone(at('2024-01-02T04:59:00Z'), 'America/New_York'), '2024-01-01'); // UTC-5 in winter
  assert.equal(market.dateInZone(at('2024-01-02T05:00:00Z'), 'America/New_York'), '2024-01-02');
  assert.equal(market.dateInZone(at('2024-07-02T04:00:00Z'), 'America/New_York'), '2024-07-02'); // UTC-4 in summer
  assert.equal(market.dateInZone(at('2024-07-02T03:59:00Z'), 'America/New_York'), '2024-07-01');
  assert.equal(market.dateInZone(at('2024-01-01T23:00:00Z'), 'Australia/Sydney'), '2024-01-02');
  assert.equal(market.dateInZone(at('2024-01-01T23:00:00Z'), 'UTC'), '2024-01-01');
  assert.equal(market.dateInZone(at('2024-01-01T16:00:00Z'), 'Asia/Hong_Kong'), '2024-01-02');
});

test('onePerDate keeps the later of two entries for one day', () => {
  const points = [{ date: '2024-01-01', v: 1 }, { date: '2024-01-02', v: 2 }, { date: '2024-01-02', v: 3 }, { date: '2024-01-03', v: 4 }];
  assert.deepEqual(market.onePerDate(points).map((p) => p.v), [1, 3, 4]);
  assert.deepEqual(market.onePerDate([]), []);
});

// ── Batch answer ─────────────────────────────────────────────────────────────

test('parseSpark pairs timestamps with closes and drops empty closes', () => {
  const parsed = market.parseSpark({
    A: { symbol: 'A', timestamp: [10, 20, 30], close: [1.5, null, 2.5] },
    B: { symbol: 'B', timestamp: [10], close: [7] },
    C: { symbol: 'C', timestamp: null, close: null },
    D: { symbol: 'D' },
  });
  assert.deepEqual(parsed, { A: [{ t: 10, close: 1.5 }, { t: 30, close: 2.5 }], B: [{ t: 10, close: 7 }] });
  assert.equal(market.parseSpark(fixture.spark)['GC=F'].length, 62, 'the fixture has one empty close for gold');
});

test('parseSpark reports the source\'s error and rejects other shapes', () => {
  assertBriefError(() => market.parseSpark({ spark: { result: null, error: { code: 'Bad Request', description: 'Number of symbols needs to be less than or equal to 20' } } }), 'network', 'less than or equal to 20');
  for (const junk of [null, 'text', [], 5]) assertBriefError(() => market.parseSpark(junk), 'network', 'unexpected');
});

test('seriesReading: change from the last two closes, five bars back, and thirty days back', () => {
  const points = market.parseSpark(fixture.spark).XLK;
  const reading = market.seriesReading(points, 'America/New_York');
  const closes = points.map((p) => p.close), n = closes.length;
  const monthAgo = points.filter((p) => p.t <= points[n - 1].t - 30 * DAY).at(-1).close;
  assert.deepEqual(reading, {
    last_bar_date: '2025-04-18',
    previous_bar_date: '2025-04-17',
    close: closes[n - 1],
    change_abs: rounded(closes[n - 1] - closes[n - 2]),
    change_pct: rounded(pctChange(closes[n - 1], closes[n - 2]), 2),
    performance_pct: { '5d': rounded(pctChange(closes[n - 1], closes[n - 6]), 2), '1m': rounded(pctChange(closes[n - 1], monthAgo), 2) },
  });
});

test('seriesReading: a cut-off time leaves later bars out, and short series give nulls', () => {
  const points = [10, 11, 12].map((close, i) => ({ t: 1700000000 + i * DAY, close }));
  assert.equal(market.seriesReading(points, 'UTC').close, 12);
  const cut = market.seriesReading(points, 'UTC', { notAfter: points[1].t });
  assert.equal(cut.close, 11);
  assert.equal(cut.change_pct, 10);
  assert.equal(cut.last_bar_date, market.dateInZone(points[1].t, 'UTC'));
  assert.equal(market.seriesReading(points, 'UTC', { notAfter: points[1].t - 1 }).close, 10);
  const single = market.seriesReading(points.slice(0, 1), 'UTC');
  assert.deepEqual([single.close, single.previous_bar_date, single.change_abs, single.change_pct, single.performance_pct['5d'], single.performance_pct['1m']], [10, null, null, null, null, null]);
  assert.equal(cut.previous_bar_date, market.dateInZone(points[0].t, 'UTC'));
  assert.equal(market.seriesReading([], 'UTC'), null);
  assert.equal(market.seriesReading(points, 'UTC', { notAfter: points[0].t - 1 }), null);
  // Two rows for one day count as one bar: the change is against the day before.
  const doubled = [...points, { t: points[2].t + 3600, close: 15 }];
  assert.equal(market.seriesReading(doubled, 'UTC').change_pct, rounded(pctChange(15, 11), 2));
});

// ── Stock lists ──────────────────────────────────────────────────────────────

const US_RULES = market.MARKETS.us.movers;
const quotesOf = (list) => market.parseScreener(structuredClone(fixture.screeners[list]));
const quote = (over = {}) => ({ symbol: 'FAKEZ', longName: 'Made-up Omega Corp.', quoteType: 'EQUITY', regularMarketPrice: 50, regularMarketChangePercent: 5, regularMarketVolume: 1e6, marketCap: 5e9, regularMarketTime: NOW, ...over });
const keeps = (over, list = 'gainers', rules = US_RULES) => market.filterMovers([quote(over)], list, rules, 'America/New_York', 'USD');

test('parseScreener returns the quotes, and tells a missing list from a broken answer', () => {
  assert.equal(quotesOf('gainers').length, 14);
  assertBriefError(() => market.parseScreener({ finance: { result: null, error: { code: 'Not Found', description: 'No screener records found.' } } }), 'not_found');
  assertBriefError(() => market.parseScreener({ finance: { result: null, error: { code: 'Internal', description: 'boom' } } }), 'network', 'boom');
  for (const junk of [null, {}, { finance: { result: [] } }, { finance: { result: [{ quotes: 'x' }] } }]) assertBriefError(() => market.parseScreener(junk), 'network', 'unexpected');
});

test('filterMovers keeps the first five that pass and counts what it dropped, by reason', () => {
  const gainers = market.filterMovers(quotesOf('gainers'), 'gainers', US_RULES, 'America/New_York');
  assert.equal(gainers.date, '2025-04-18');
  assert.equal(gainers.fetched, 14);
  assert.equal(gainers.passed_filters, 7);
  assert.deepEqual(gainers.dropped, { not_a_stock: 1, other_listing: 1, duplicate: 0, incomplete: 1, other_currency: 0, wrong_direction: 1, small_company: 1, thin_trading: 1, stale: 1 });
  assert.deepEqual(gainers.items.map((item) => item.symbol), ['FAKEA', 'FAKEE', 'FAKEI', 'FAKEJ', 'FAKEK']);
  assert.deepEqual(gainers.items[0], { symbol: 'FAKEA', name: 'Made-up Alpha Inc.', price: 42.5, change_pct: 31.23, volume: 12000000, market_cap: 9100000000 });
});

test('filterMovers orders gainers down, losers up and actives by volume, whatever order they arrive in', () => {
  const reversed = (list) => market.filterMovers(quotesOf(list).reverse(), list, US_RULES, 'America/New_York').items;
  assert.deepEqual(reversed('gainers').map((i) => i.change_pct), [31.23, 18.4, 12.1, 9.87, 8.05]);
  assert.deepEqual(reversed('losers').map((i) => i.symbol), ['FAKEO', 'FAKEP', 'FAKEQ', 'FAKER']);
  assert.deepEqual(reversed('actives').map((i) => i.symbol), ['FAKES', 'FAKET', 'FAKEQ', 'FAKEJ', 'FAKEO']);
});

test('filterMovers: each rule on its own, at its boundary', () => {
  assert.equal(keeps({}).items.length, 1);
  assert.equal(keeps({ quoteType: 'ETF' }).dropped.not_a_stock, 1);
  assert.equal(keeps({ symbol: 'FAKEZ.XA' }).dropped.other_listing, 1);
  assert.equal(keeps({ symbol: undefined }).dropped.other_listing, 1);
  for (const field of ['regularMarketPrice', 'regularMarketChangePercent', 'regularMarketVolume', 'marketCap', 'regularMarketTime']) {
    assert.equal(keeps({ [field]: undefined }).dropped.incomplete, 1, field);
    assert.equal(keeps({ [field]: 'n/a' }).dropped.incomplete, 1, field);
  }
  assert.equal(keeps({ regularMarketPrice: 0 }).dropped.incomplete, 1);
  assert.equal(keeps({ marketCap: US_RULES.minMarketCap }).items.length, 1);
  assert.equal(keeps({ marketCap: US_RULES.minMarketCap - 1 }).dropped.small_company, 1);
  assert.equal(keeps({ regularMarketPrice: 10, regularMarketVolume: 1e6 }).items.length, 1); // traded value exactly at the floor
  assert.equal(keeps({ regularMarketPrice: 10, regularMarketVolume: 1e6 - 1 }).dropped.thin_trading, 1);
  assert.equal(keeps({ regularMarketChangePercent: 0 }).dropped.wrong_direction, 1);
  assert.equal(keeps({ regularMarketChangePercent: -3 }).dropped.wrong_direction, 1);
  assert.equal(keeps({ regularMarketChangePercent: 3 }, 'losers').dropped.wrong_direction, 1);
  assert.equal(keeps({ regularMarketChangePercent: -3 }, 'losers').items.length, 1);
  assert.equal(keeps({ regularMarketChangePercent: 0 }, 'losers').dropped.wrong_direction, 1, 'an unchanged stock is not a loser');
  assert.equal(keeps({ regularMarketChangePercent: 0 }, 'actives').items.length, 1, 'direction does not matter for the most active list');
});

test('filterMovers: an entry last traded on an earlier day is dropped as stale', () => {
  const quotes = [quote({ symbol: 'FAKEX', regularMarketTime: NOW - 3 * DAY }), quote({ symbol: 'FAKEY' }), quote({ symbol: 'FAKEZ' })];
  const result = market.filterMovers(quotes, 'gainers', US_RULES, 'America/New_York');
  assert.deepEqual(result.items.map((i) => i.symbol), ['FAKEY', 'FAKEZ']);
  assert.equal(result.dropped.stale, 1);
  assert.equal(result.date, market.dateInZone(NOW, 'America/New_York'));
  const none = market.filterMovers([], 'gainers', US_RULES, 'America/New_York');
  assert.deepEqual([none.date, none.fetched, none.passed_filters, none.items], [null, 0, 0, []]);
});

test('filterMovers: a stock listed twice is kept once, the first time it appears', () => {
  const quotes = [quote({ symbol: 'FAKEX', regularMarketChangePercent: 9 }), quote({ symbol: 'FAKEY', regularMarketChangePercent: 7 }), quote({ symbol: 'FAKEX', regularMarketChangePercent: 8 })];
  const result = market.filterMovers(quotes, 'gainers', US_RULES, 'America/New_York', 'USD');
  assert.deepEqual(result.items.map((i) => [i.symbol, i.change_pct]), [['FAKEX', 9], ['FAKEY', 7]]);
  assert.deepEqual([result.fetched, result.passed_filters, result.dropped.duplicate], [3, 2, 1]);
  // A repeat is a repeat even when the first appearance was dropped for another reason.
  const small = market.filterMovers([quote({ marketCap: 1 }), quote()], 'gainers', US_RULES, 'America/New_York', 'USD');
  assert.deepEqual([small.items.length, small.dropped.small_company, small.dropped.duplicate], [0, 1, 1]);
});

test('filterMovers: an entry quoted in another currency is not held against the market\'s minimums', () => {
  assert.equal(keeps({ currency: 'USD' }).items.length, 1);
  const foreign = keeps({ currency: 'JPY', regularMarketPrice: 3000, marketCap: 3e11 });
  assert.deepEqual([foreign.items.length, foreign.dropped.other_currency], [0, 1]);
  assert.equal(keeps({}).items.length, 1, 'an entry that names no currency is kept');
  // Without a market currency to compare with, nothing is dropped for it.
  assert.equal(market.filterMovers([quote({ currency: 'JPY' })], 'gainers', US_RULES, 'America/New_York').items.length, 1);
  // The data pack applies the market's own currency.
  const pack = usPack((inputs) => { inputs.movers.gainers.data[0].currency = 'CAD'; });
  assert.equal(pack.movers.gainers.dropped.other_currency, 1);
  assert.ok(!pack.movers.gainers.items.some((item) => item.symbol === 'FAKEA'));
  assert.equal(usPack().movers.gainers.dropped.other_currency, 0);
});

test('filterMovers: a Hong Kong renminbi counter is dropped, so a stock does not appear under two codes', () => {
  const rules = market.MARKETS.hk.movers;
  const hk = (symbol, currency) => quote({ symbol, currency, marketCap: 1e12, regularMarketVolume: 1e9 });
  const both = market.filterMovers([hk('80700.HK', 'CNY'), hk('0700.HK', 'HKD')], 'actives', rules, 'Asia/Hong_Kong', 'HKD');
  assert.deepEqual(both.items.map((i) => i.symbol), ['0700.HK']);
  assert.deepEqual([both.dropped.other_listing, both.dropped.other_currency], [1, 0]);
  // By its code alone, whatever currency the source names for it.
  assert.equal(market.filterMovers([hk('80700.HK', 'HKD')], 'actives', rules, 'Asia/Hong_Kong', 'HKD').dropped.other_listing, 1);
  // A four-digit code starting with 8 is an ordinary listing, and so is a five-digit code starting with another digit.
  assert.deepEqual(market.filterMovers([hk('8083.HK', 'HKD'), hk('09988.HK', 'HKD')], 'actives', rules, 'Asia/Hong_Kong', 'HKD').items.map((i) => i.symbol), ['8083.HK', '09988.HK']);
});

test('filterMovers: each market keeps only its own exchange\'s listings', () => {
  const kept = (code, symbol) => keeps({ symbol, marketCap: 1e12, regularMarketVolume: 1e9 }, 'actives', market.MARKETS[code].movers).items.length === 1;
  assert.deepEqual(['BHP.AX', 'BHP.XA', 'BHP', '1TT.AX'].map((s) => kept('au', s)), [true, false, false, true]);
  assert.deepEqual(['0700.HK', '09988.HK', '700', '0700.SS'].map((s) => kept('hk', s)), [true, true, false, false]);
  assert.deepEqual(['600519.SS', '000333.SZ', '430047.BJ', '0700.HK'].map((s) => kept('cn', s)), [true, true, false, false]);
  assert.deepEqual(['AAPL', 'BRK-B', 'BHP.AX', '0700.HK'].map((s) => kept('us', s)), [true, true, false, false]);
});

// ── Volume ───────────────────────────────────────────────────────────────────

const volumeBars = (history, latest) => [...history, latest].map((volume) => ({ volume }));

test('volumeReading compares the latest volume with the 20 bars before it', () => {
  const history = Array.from({ length: 30 }, (_, i) => 1000 + i * 10);
  const average = history.slice(-20).reduce((a, b) => a + b, 0) / 20;
  assert.deepEqual(market.volumeReading(volumeBars(history, 2000)), { volume: 2000, average_volume_20d: Math.round(average), relative_volume: rounded(2000 / average, 2) });
  // The latest bar is not part of its own average.
  assert.equal(market.volumeReading(volumeBars(new Array(20).fill(100), 300)).relative_volume, 3);
});

test('volumeReading withholds a reading the source\'s figures cannot support, and says why', () => {
  const steady = new Array(25).fill(1000);
  const withheld = (bars, text) => {
    const reading = market.volumeReading(bars);
    assert.equal(reading.relative_volume, null);
    assert.equal(reading.volume, null);
    assert.ok(reading.reason.includes(text), reading.reason);
    return reading;
  };
  withheld(volumeBars(new Array(25).fill(0), 0), 'no volume for this index');
  withheld(volumeBars(new Array(19).fill(1000), 1000), 'needs 21 daily bars, 20 available');
  assert.equal(withheld(volumeBars(steady, 0), 'not published').average_volume_20d, 1000);
  withheld(volumeBars([...new Array(5).fill(1000), ...new Array(20).fill(0)], 500), 'last 20 sessions');
  assert.equal(withheld(volumeBars(steady, 50001), 'different scale').average_volume_20d, null);
  withheld(volumeBars(steady, 19), 'different scale');
  assert.equal(market.volumeReading(volumeBars(steady, 50000)).relative_volume, 50);
  assert.equal(market.volumeReading(volumeBars(steady, 20)).relative_volume, 0.02);
});

// ── One index ────────────────────────────────────────────────────────────────

test('an index entry takes the day\'s change from the last two daily bars', () => {
  const { entry, missing, notes } = entryOf((c) => {
    // What the source calls the previous close is the close before the requested range, not yesterday's.
    c.meta.chartPreviousClose = 1;
    c.meta.regularMarketChangePercent = 99;
  });
  const bars = chart.bars, last = bars.at(-1), previous = bars.at(-2);
  assert.equal(entry.close, last.close);
  assert.equal(entry.previous_close, previous.close);
  assert.equal(entry.change_abs, rounded(last.close - previous.close));
  assert.equal(entry.change_pct, rounded(pctChange(last.close, previous.close), 2));
  assert.equal(entry.change_basis, 'daily_bars');
  assert.deepEqual([entry.high, entry.low, entry.last_bar_date, entry.previous_bar_date, entry.bars], [last.high, last.low, '2025-04-18', '2025-04-17', 600]);
  assert.deepEqual([entry.symbol, entry.name, entry.source_name, entry.is_benchmark, entry.currency], ['^GSPC', 'S&P 500', 'Synthetic 500', true, 'USD']);
  assert.deepEqual(missing, []);
  assert.deepEqual(notes, []);
});

test('an index entry measures performance over 5 bars, 30, 91 and 365 days, and since the previous year\'s last close', () => {
  const { entry } = entryOf((c) => c);
  const bars = chart.bars, last = bars.at(-1);
  const back = (days) => bars.filter((b) => b.t <= last.t - days * DAY).at(-1).close;
  const lastYear = bars.filter((b) => b.date < '2025-01-01').at(-1);
  assert.equal(lastYear.date, '2024-12-31');
  assert.deepEqual(entry.performance_pct, {
    '5d': rounded(pctChange(last.close, bars.at(-6).close), 2),
    '1m': rounded(pctChange(last.close, back(30)), 2),
    '3m': rounded(pctChange(last.close, back(91)), 2),
    ytd: rounded(pctChange(last.close, lastYear.close), 2),
    '1y': rounded(pctChange(last.close, back(365)), 2),
  });
});

test('an index entry gives the 52-week range, the averages and RSI as of the latest bar', () => {
  const { entry } = entryOf((c) => c);
  const bars = chart.bars, last = bars.at(-1), close = bars.map((b) => b.close);
  const year = bars.filter((b) => b.t > last.t - 365 * DAY);
  assert.ok(year.length > 240 && year.length < 270);
  const high = Math.max(...year.map((b) => b.high)), low = Math.min(...year.map((b) => b.low));
  assert.deepEqual([entry.high_52w, entry.low_52w], [high, low]);
  assert.deepEqual([entry.pct_from_high_52w, entry.pct_from_low_52w], [rounded(pctChange(last.close, high), 2), rounded(pctChange(last.close, low), 2)]);
  const averages = [20, 50, 200].map((n) => market.ema(close, n).at(-1));
  assert.deepEqual([entry.ema20, entry.ema50, entry.ema200], averages.map((v) => rounded(v)));
  assert.deepEqual([entry.vs_ema20_pct, entry.vs_ema50_pct, entry.vs_ema200_pct], averages.map((v) => rounded(pctChange(last.close, v), 2)));
  assert.equal(entry.ema_trend, market.emaTrend(last.close, ...averages));
  const rsi = market.rsi(close, 14).at(-1);
  assert.equal(entry.rsi14, rounded(rsi, 2));
  assert.equal(entry.rsi_zone, market.rsiZone(rsi));
  const average = bars.slice(-21, -1).reduce((sum, b) => sum + b.volume, 0) / 20;
  assert.deepEqual([entry.volume, entry.average_volume_20d, entry.relative_volume], [last.volume, Math.round(average), rounded(last.volume / average, 2)]);
  assert.equal(entry.volume_signal, market.volumeSignal(last.volume / average));
});

test('an index with a single daily bar gets its close and the source\'s own change, labelled as such', () => {
  const { entry, missing } = entryOf((c) => {
    c.bars = c.bars.slice(-1);
    c.meta.regularMarketChangePercent = -1.3335;
    c.meta.chartPreviousClose = 4059.9324;
  });
  assert.equal(entry.close, lastBar.close);
  assert.equal(entry.change_pct, -1.33);
  assert.equal(entry.change_basis, 'source_quote');
  assert.equal(entry.previous_bar_date, null);
  assert.deepEqual([entry.previous_close, entry.change_abs, entry.ema20, entry.rsi14, entry.high_52w, entry.relative_volume, entry.ema_trend], [null, null, null, null, null, null, null]);
  assert.deepEqual(entry.performance_pct, { '5d': null, '1m': null, '3m': null, ytd: null, '1y': null });
  assert.equal(entry.bars, 1);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].field, 'indices[^GSPC]');
  assert.ok(missing[0].reason.includes('only one daily bar') && missing[0].reason.includes("source's own daily change"));

  const unquoted = entryOf((c) => { c.bars = c.bars.slice(-1); delete c.meta.regularMarketChangePercent; });
  assert.deepEqual([unquoted.entry.change_pct, unquoted.entry.change_basis], [null, null]);
  assert.ok(!unquoted.missing[0].reason.includes("source's own"));
});

test('an index with no usable bar is listed with nulls and a reason', () => {
  const { entry, missing } = entryOf((c) => { c.bars = []; });
  assert.deepEqual([entry.symbol, entry.close, entry.change_pct, entry.last_bar_date, entry.bars], ['^GSPC', null, null, null, 0]);
  assert.deepEqual(missing, [{ field: 'indices[^GSPC]', reason: 'the source returned no usable daily bar for this index' }]);
  // The same fields, whatever the history: the shape of an entry does not depend on the data.
  const full = entryOf((c) => c).entry, single = entryOf((c) => { c.bars = c.bars.slice(-1); }).entry;
  assert.deepEqual(Object.keys(entry).sort(), Object.keys(full).sort());
  assert.deepEqual(Object.keys(single).sort(), Object.keys(full).sort());
});

test('an index with a short history gets what can be computed, and each gap is explained', () => {
  const { entry, missing, notes } = entryOf((c) => { c.bars = c.bars.slice(-30); });
  assert.notEqual(entry.change_pct, null);
  assert.notEqual(entry.ema20, null);
  assert.notEqual(entry.rsi14, null);
  assert.notEqual(entry.performance_pct['5d'], null);
  assert.notEqual(entry.performance_pct['1m'], null);
  assert.deepEqual([entry.ema50, entry.ema200, entry.vs_ema200_pct, entry.ema_trend, entry.performance_pct['3m'], entry.performance_pct.ytd, entry.performance_pct['1y']], [null, null, null, null, null, null, null]);
  assert.deepEqual(missing.map((m) => m.field), ['indices[^GSPC].ema50', 'indices[^GSPC].ema200', 'indices[^GSPC].performance_pct.3m', 'indices[^GSPC].performance_pct.ytd', 'indices[^GSPC].performance_pct.1y']);
  assert.equal(missing[0].reason, 'needs 50 daily bars, 30 available');
  assert.ok(notes.some((n) => n.startsWith('^GSPC: price history covers only') && n.includes('52-week range')));
  const medium = entryOf((c) => { c.bars = c.bars.slice(-400); });
  assert.ok(medium.notes.some((n) => n.includes('EMA200 is computed from 400 bars')));
  assert.ok(!entryOf((c) => c).notes.some((n) => n.includes('EMA200')));
});

test('an index whose latest day arrives as two rows is measured against the day before', () => {
  const { entry } = entryOf((c) => {
    const last = c.bars.at(-1);
    c.bars.push({ ...last, t: last.t + 6 * HOUR, close: last.close + 10, high: last.high + 10 });
  });
  const previous = chart.bars.at(-2);
  assert.equal(entry.bars, 600);
  assert.equal(entry.close, rounded(lastBar.close + 10));
  assert.equal(entry.previous_close, previous.close);
  assert.equal(entry.change_pct, rounded(pctChange(lastBar.close + 10, previous.close), 2));
});

test('a latest bar whose close came from the quote is used, and noted', () => {
  const json = structuredClone(fixture.charts[BENCHMARK]);
  const result = json.chart.result[0];
  result.indicators.quote[0].close[599] = null;
  result.meta.regularMarketPrice = 1234.5;
  const missing = [], notes = [];
  const entry = market.indexEntry(CONFIG, market.parseChart(json), { missing, notes });
  assert.equal(entry.close, 1234.5);
  assert.equal(entry.change_pct, rounded(pctChange(1234.5, chart.bars.at(-2).close), 2));
  assert.deepEqual(notes, ['^GSPC: the latest bar had no close yet, so its close is the latest quote from the same day.']);
});

// The empty latest close may be filled only from a quote of the same local
// day that is not older than the bar. Each condition is checked on its own.
test('an empty latest close is filled from the quote only when the quote is from that day and not older than the bar', () => {
  const withQuote = (quoteTime) => {
    const json = structuredClone(fixture.charts[BENCHMARK]);
    const result = json.chart.result[0];
    result.indicators.quote[0].close[599] = null;
    Object.assign(result.meta, { regularMarketPrice: 1234.5, regularMarketTime: quoteTime });
    return market.parseChart(json);
  };
  const opened = lastBar.t; // 10:30 local time on the last day
  const sameDay = withQuote(opened + HOUR);
  assert.deepEqual([sameDay.bars.length, sameDay.bars.at(-1).close, sameDay.lastCloseFromQuote], [600, 1234.5, true]);
  assert.equal(withQuote(opened).bars.at(-1).close, 1234.5, 'a quote at the opening time counts');
  // Later, but already the next local day: 04:00 UTC is midnight where this index trades.
  const nextDay = withQuote(opened + 13.5 * HOUR);
  assert.deepEqual([nextDay.bars.length, nextDay.bars.at(-1).date, nextDay.lastCloseFromQuote, nextDay.quoteDate], [599, '2025-04-17', false, '2025-04-19']);
  assert.equal(withQuote(opened + 13.5 * HOUR - 1).bars.length, 600, 'one second before midnight is still that day');
  // The same local day, but from before the bar opened.
  const earlier = withQuote(opened - HOUR);
  assert.deepEqual([earlier.bars.length, earlier.lastCloseFromQuote, earlier.quoteDate], [599, false, '2025-04-18']);
  assert.equal(withQuote(opened - 1).bars.length, 599);
});

test('the 52-week range covers the bars of the last 365 days and no older one', () => {
  const last = chart.bars.at(-1);
  const at = (days) => chart.bars.findIndex((bar) => bar.t === last.t - days * DAY);
  assert.ok(at(364) > 0 && at(365) > 0 && at(330) > 0, 'the fixture has bars 330, 364 and 365 days before the last');
  const spike = (index, field, value) => entryOf((c) => { c.bars[index][field] = value; }).entry;
  // A high 330 days back is the 52-week high; so is one 364 days back.
  assert.equal(spike(at(330), 'high', 5000).high_52w, 5000);
  assert.equal(spike(at(364), 'high', 5000).high_52w, 5000);
  assert.equal(spike(at(364), 'low', 1).low_52w, 1);
  // Exactly 365 days back is outside.
  const plain = entryOf((c) => c).entry;
  assert.equal(spike(at(365), 'high', 5000).high_52w, plain.high_52w);
  assert.equal(spike(at(365), 'low', 1).low_52w, plain.low_52w);
  assert.deepEqual([plain.high_52w, plain.low_52w], [1233.33, 1034.32]);
  assert.equal(spike(at(330), 'high', 5000).pct_from_high_52w, rounded(pctChange(last.close, 5000), 2));
  // The benchmark's levels use the same window.
  const levelsWith = (index) => {
    const copy = benchmarkChart();
    copy.bars[index].high = 5000;
    return market.benchmarkLevels(BENCHMARK, copy).resistances.at(-1);
  };
  assert.deepEqual([levelsWith(at(364)).level, levelsWith(at(364)).sources], [5000, ['high_52w']]);
  assert.notEqual(levelsWith(at(365)).level, 5000);
});

test('a history shorter than 360 days is said to limit the 52-week range, a longer one is not', () => {
  const bars = chart.bars, last = bars.at(-1);
  const spanOf = (count) => (last.t - bars[bars.length - count].t) / DAY;
  let count = 2;
  while (count < bars.length && spanOf(count + 1) < 360) count++; // at most 600 steps
  assert.ok(spanOf(count) < 360 && spanOf(count + 1) >= 360, `spans ${spanOf(count)} and ${spanOf(count + 1)}`);
  const noted = (n) => entryOf((c) => { c.bars = c.bars.slice(-n); }).notes.filter((note) => note.includes('52-week range'));
  assert.deepEqual(noted(count), [`^GSPC: price history covers only ${Math.round(spanOf(count))} days, so its 52-week range is the range since ${bars[bars.length - count].date}.`]);
  assert.deepEqual(noted(count + 1), []);
  assert.equal(noted(150).length, 1);
});

test('benchmark levels sit on the right side of the close, nearest first, and merge coincident ones', () => {
  const levels = market.benchmarkLevels(BENCHMARK, chart);
  assert.equal(levels.symbol, BENCHMARK);
  const bars = chart.bars, close = lastBar.close;
  assert.ok(levels.supports.length >= 3 && levels.resistances.length >= 1);
  assert.ok(levels.supports.every((l) => l.level <= close && l.distance_pct <= 0));
  assert.ok(levels.resistances.every((l) => l.level >= close && l.distance_pct >= 0));
  assert.deepEqual(levels.supports.map((l) => l.level), levels.supports.map((l) => l.level).sort((a, b) => b - a));
  assert.deepEqual(levels.resistances.map((l) => l.level), levels.resistances.map((l) => l.level).sort((a, b) => a - b));
  const sources = [...levels.supports, ...levels.resistances].flatMap((l) => l.sources).sort();
  assert.deepEqual(sources, ['ema20', 'ema200', 'ema50', 'high_20d', 'high_3m', 'high_52w', 'low_20d', 'low_3m', 'low_52w']);
  const level = (source) => [...levels.supports, ...levels.resistances].find((l) => l.sources.includes(source)).level;
  assert.equal(level('low_20d'), Math.min(...bars.slice(-20).map((b) => b.low)));
  assert.equal(level('high_20d'), Math.max(...bars.slice(-20).map((b) => b.high)));
  assert.equal(level('low_52w'), Math.min(...bars.filter((b) => b.t > lastBar.t - 365 * DAY).map((b) => b.low)));
  assert.equal(level('high_3m'), Math.max(...bars.filter((b) => b.t > lastBar.t - 91 * DAY).map((b) => b.high)));
  assert.equal(level('ema50'), rounded(market.ema(bars.map((b) => b.close), 50).at(-1)));
  assert.deepEqual(levels.resistances.at(-1).sources, ['high_3m', 'high_52w'], 'the 3-month high is also the 52-week high in the fixture');
});

test('benchmark levels count a day that arrives as two rows once', () => {
  const twoRows = benchmarkChart(), oneRow = benchmarkChart();
  const last = twoRows.bars.at(-1);
  const later = { ...last, t: last.t + 6 * HOUR, close: last.close + 3, high: last.high + 3 };
  twoRows.bars.push(later);
  oneRow.bars[oneRow.bars.length - 1] = later;
  assert.deepEqual(market.benchmarkLevels(BENCHMARK, twoRows), market.benchmarkLevels(BENCHMARK, oneRow));
  assert.notDeepEqual(market.benchmarkLevels(BENCHMARK, twoRows), market.benchmarkLevels(BENCHMARK, chart));
});

test('sessionClose finds the end of the session the latest bar belongs to', () => {
  const start = 1700000000, end = start + 6.5 * HOUR;
  const meta = (shiftDays) => ({ currentTradingPeriod: { regular: { start: start + shiftDays * DAY, end: end + shiftDays * DAY } } });
  const far = end + 30 * DAY;
  assert.equal(market.sessionClose(meta(0), { t: start }, far), end);
  // The source describes a later session (the script ran the next morning, or after a weekend).
  assert.equal(market.sessionClose(meta(1), { t: start }, far), end);
  assert.equal(market.sessionClose(meta(3), { t: start }, far), end);
  // Just after a close the latest bar can be stamped with the time of the last quote.
  assert.equal(market.sessionClose(meta(0), { t: end + HOUR }, far), end);
  assert.equal(market.sessionClose(meta(1), { t: end + HOUR }, far), end);
  // Still open: the present moment.
  assert.equal(market.sessionClose(meta(0), { t: start }, start + HOUR), start + HOUR);
  // No session information: six hours after the bar opened.
  assert.equal(market.sessionClose({}, { t: start }, far), start + 6 * HOUR);
});

// ── The data pack ────────────────────────────────────────────────────────────

test('the data pack has the documented top-level sections', () => {
  assert.deepEqual(Object.keys(pack), ['schema_version', 'market', 'indices', 'benchmark_levels', 'sectors', 'movers', 'breadth', 'cross_asset', 'news', 'data_quality']);
  assert.equal(pack.schema_version, market.SCHEMA_VERSION);
  assert.deepEqual(pack.market, {
    code: 'us', name: 'United States', timezone: 'America/New_York', currency: 'USD', benchmark: '^GSPC',
    trading_date: '2025-04-18', session_closed: true, provisional_close: false,
    data_as_of: new Date((lastBar.t + 23400) * 1000).toISOString(), generated_at: '2025-04-19T00:30:00.000Z',
  });
  assert.equal(usPack(undefined, { now: NOW + 86400 }).market.generated_at, '2025-04-20T00:30:00.000Z');
  assert.deepEqual(pack.data_quality.sections, { indices: { status: 'ok' }, sectors: { status: 'ok' }, cross_asset: { status: 'ok' }, movers: { status: 'ok' }, news: { status: 'ok' } });
  assert.equal(pack.data_quality.source, 'Yahoo Finance');
});

test('every number in the data pack is finite', () => {
  let numbers = 0;
  const walk = (value, path) => {
    if (typeof value === 'number') {
      assert.ok(Number.isFinite(value), `${path} is ${value}`);
      numbers++;
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
    }
  };
  walk(pack, 'pack');
  assert.ok(numbers > 300, `only ${numbers} numbers found`);
});

test('the data pack lists every index, benchmark first, each from its own chart', () => {
  assert.deepEqual(pack.indices.map((i) => i.symbol), ['^GSPC', '^IXIC', '^DJI', '^RUT']);
  assert.deepEqual(pack.indices.map((i) => i.is_benchmark), [true, false, false, false]);
  for (const entry of pack.indices) {
    const bars = market.parseChart(fixture.charts[entry.symbol]).bars;
    assert.equal(entry.close, bars.at(-1).close, entry.symbol);
    assert.equal(entry.change_pct, rounded(pctChange(bars.at(-1).close, bars.at(-2).close), 2), entry.symbol);
  }
  assert.deepEqual(pack.benchmark_levels, market.benchmarkLevels('^GSPC', chart));
});

test('market breadth is never given: the pack says the source has none', () => {
  assert.equal(pack.breadth, null);
  assert.deepEqual(pack.data_quality.missing.filter((m) => m.field === 'breadth'), [{ field: 'breadth', reason: 'the data source has no count of advancing and declining stocks; the mover lists are not a measure of breadth' }]);
});

test('sectors are sorted by the day\'s change and counted as advancing, declining or unchanged', () => {
  const series = market.parseSpark(fixture.spark);
  const expected = market.MARKETS.us.sectors.map(({ symbol }) => {
    const closes = series[symbol].map((p) => p.close);
    return { symbol, change: rounded(pctChange(closes.at(-1), closes.at(-2)), 2) };
  }).sort((a, b) => b.change - a.change);
  assert.deepEqual(pack.sectors.items.map((s) => [s.symbol, s.change_pct]), expected.map((s) => [s.symbol, s.change]));
  assert.equal(pack.sectors.items.length, 11);
  assert.equal(pack.sectors.advancing, expected.filter((s) => s.change > 0).length);
  assert.equal(pack.sectors.declining, expected.filter((s) => s.change < 0).length);
  assert.equal(pack.sectors.unchanged, 1);
  assert.equal(pack.sectors.advancing + pack.sectors.declining + pack.sectors.unchanged, 11);
  assert.ok(pack.sectors.advancing >= 2 && pack.sectors.declining >= 2, 'the fixture has sectors on both sides');
  assert.ok(pack.sectors.items.every((s) => s.kind === 'etf_proxy' && s.on_trading_date && s.last_bar_date === '2025-04-18'));
  assert.equal(pack.sectors.items.find((s) => s.symbol === 'XLK').name, 'Technology');
  assert.ok(pack.data_quality.notes.includes(market.MARKETS.us.sectorNote));
});

test('a sector dated another day is flagged and left out of the counts; one without closes is reported missing', () => {
  const changed = usPack((inputs) => {
    const series = inputs.spark.data;
    series.XLK = series.XLK.slice(0, -1); // stops a day early
    series.XLF = series.XLF.slice(0, 1); // a single close
    delete series.XLE;
  });
  const by = Object.fromEntries(changed.sectors.items.map((s) => [s.symbol, s]));
  assert.equal(changed.sectors.items.length, 9);
  assert.deepEqual([by.XLK.on_trading_date, by.XLK.last_bar_date], [false, '2025-04-17']);
  assert.equal(changed.sectors.advancing + changed.sectors.declining + changed.sectors.unchanged, 8);
  assert.ok(changed.data_quality.notes.some((n) => n.includes('left out of the advancing and declining counts') && n.includes('XLK 2025-04-17')));
  assert.deepEqual(changed.data_quality.missing.filter((m) => m.field.startsWith('sectors')), [
    { field: 'sectors[XLF]', reason: 'the source returned a single close, so no change can be computed' },
    { field: 'sectors[XLE]', reason: 'the source returned no closes for it' },
  ]);
  assert.ok(!pack.data_quality.notes.some((n) => n.includes('left out of the advancing')));
});

test('each cross-asset item carries its own date, and a bar that opened after the close is not used', () => {
  const series = market.parseSpark(fixture.spark);
  const by = Object.fromEntries(pack.cross_asset.items.map((item) => [item.symbol, item]));
  assert.deepEqual(pack.cross_asset.items.map((i) => i.symbol), market.MARKETS.us.crossAssets);
  // The crypto series already has a bar for the next day; the figures are those of the session's day.
  const crypto = series['BTC-USD'];
  assert.equal(market.dateInZone(crypto.at(-1).t, 'UTC'), '2025-04-19');
  assert.deepEqual([by['BTC-USD'].last_bar_date, by['BTC-USD'].close, by['BTC-USD'].on_trading_date], ['2025-04-18', crypto.at(-2).close, true]);
  assert.equal(by['BTC-USD'].change_pct, rounded(pctChange(crypto.at(-2).close, crypto.at(-3).close), 2));
  // The yield series stops a day early: reported with its own date and named in a note.
  assert.deepEqual([by['^TNX'].last_bar_date, by['^TNX'].on_trading_date, by['^TNX'].close], ['2025-04-17', false, series['^TNX'].at(-1).close]);
  const note = pack.data_quality.notes.filter((n) => n.includes('cross-asset items are dated differently'));
  assert.equal(note.length, 1);
  assert.ok(note[0].includes('(2025-04-18)') && note[0].includes('^TNX 2025-04-17') && !note[0].includes('BTC-USD'));
  assert.deepEqual([by['^VIX'].name, by['^VIX'].kind, by['^TNX'].kind, by['GC=F'].kind, by['BTC-USD'].kind], ['CBOE Volatility Index (VIX)', 'volatility_index', 'yield', 'commodity_future', 'crypto']);
  assert.ok(pack.cross_asset.selection.includes(`${market.CROSS_ASSET_LEAD_HOURS} hours`));
});

test('the cross-asset cut-off is four hours before the session ends', () => {
  const close = lastBar.t + 23400;
  const withCryptoBarAt = (t) => usPack((inputs) => {
    const crypto = inputs.spark.data['BTC-USD'];
    crypto[crypto.length - 1] = { t, close: 31415 };
  }).cross_asset.items.find((i) => i.symbol === 'BTC-USD').close;
  assert.equal(withCryptoBarAt(close - 4 * HOUR), 31415);
  assert.notEqual(withCryptoBarAt(close - 4 * HOUR + 1), 31415);
});

test('while the session is open the pack says it is not a closing brief', () => {
  const open = usPack(undefined, { now: lastBar.t + HOUR });
  assert.equal(open.market.session_closed, false);
  assert.ok(open.data_quality.notes[0].startsWith('The trading session is still in progress: this is not a closing brief yet.'));
  assert.equal(pack.market.session_closed, true);
  assert.ok(!pack.data_quality.notes.some((n) => n.includes('still in progress')));
});

test('an index dated another day, or reported from the source\'s quote, is named in the notes', () => {
  const changed = usPack((inputs) => {
    inputs.charts['^DJI'].data.bars.pop();
    inputs.charts['^RUT'].data.bars.splice(0, 599);
    inputs.charts['^RUT'].data.meta.regularMarketChangePercent = 0.5;
    inputs.charts['^IXIC'] = { ok: false, code: 'network', message: 'The data source answered HTTP 500.' };
  });
  assert.deepEqual(changed.indices.map((i) => i.symbol), ['^GSPC', '^DJI', '^RUT']);
  assert.ok(changed.data_quality.notes.some((n) => n.includes('indices are dated differently') && n.includes('^DJI 2025-04-17') && !n.includes('^RUT')));
  assert.ok(changed.data_quality.notes.some((n) => n.startsWith('For ^RUT the daily change is the source\'s own quote figure')));
  assert.deepEqual(changed.data_quality.missing.find((m) => m.field === 'indices[^IXIC]'), { field: 'indices[^IXIC]', reason: 'could not be fetched: The data source answered HTTP 500.' });
  assert.equal(changed.data_quality.sections.indices.status, 'ok');
  assert.ok(!pack.data_quality.notes.some((n) => n.includes('dated differently from the trading date (2025-04-18): ^')));
});

test('movers: three filtered lists with the rules that were applied', () => {
  assert.deepEqual(Object.keys(pack.movers), ['filters', 'gainers', 'losers', 'actives']);
  assert.deepEqual(pack.movers.gainers, { status: 'ok', ...market.filterMovers(market.parseScreener(fixture.screeners.gainers), 'gainers', market.MARKETS.us.movers, 'America/New_York') });
  assert.deepEqual(pack.movers.losers.items.map((i) => i.symbol), ['FAKEO', 'FAKEP', 'FAKEQ', 'FAKER']);
  assert.deepEqual(pack.movers.actives.items.map((i) => i.symbol), ['FAKES', 'FAKET', 'FAKEQ', 'FAKEJ', 'FAKEO']);
  const { filters } = pack.movers;
  assert.deepEqual([filters.min_market_cap, filters.min_traded_value, filters.currency, filters.kept_per_list], [2e9, 1e7, 'USD', 5]);
  assert.ok(filters.description.includes('2000000000 USD') && filters.description.includes('10000000 USD') && filters.description.includes('no exchange suffix'));
  assert.ok(filters.description.includes('each stock once') && filters.description.includes('quoted in USD'));
});

test('movers: a list that failed, came back empty or is not offered is reported one by one', () => {
  const changed = usPack((inputs) => {
    inputs.movers.gainers = { ok: false, code: 'rate_limited', message: 'The data source is rate limiting requests. Try again in a minute.' };
    inputs.movers.losers = ok([]);
  });
  assert.deepEqual(changed.movers.gainers, { status: 'unavailable', reason_code: 'rate_limited', reason: 'The data source is rate limiting requests. Try again in a minute.' });
  assert.equal(changed.movers.losers.status, 'empty');
  assert.deepEqual(changed.movers.losers.items, []);
  assert.equal(changed.movers.actives.status, 'ok');
  assert.equal(changed.data_quality.sections.movers.status, 'ok');

  const noneOk = usPack((inputs) => { inputs.movers = { gainers: ok([]), losers: { ok: false, code: 'network', message: 'x' }, actives: ok([]) }; });
  assert.equal(noneOk.data_quality.sections.movers.status, 'empty');
  const allFailed = usPack((inputs) => { for (const list of Object.keys(inputs.movers)) inputs.movers[list] = { ok: false, code: 'network', message: 'Could not reach the host.' }; });
  assert.deepEqual(allFailed.data_quality.sections.movers, { status: 'unavailable', reason_code: 'network', reason: 'None of the lists could be fetched. Could not reach the host.' });

  const inputs = usInputs();
  const cn = market.buildPack('cn', { charts: { '000001.SS': inputs.charts['^GSPC'] }, spark: inputs.spark, movers: { actives: ok([]) } }, { now: NOW });
  const notOffered = { status: 'unavailable', reason_code: 'not_offered', reason: 'The data source has no such list for this market.' };
  assert.deepEqual([cn.movers.gainers, cn.movers.losers], [notOffered, notOffered]);
  assert.equal(cn.movers.actives.status, 'empty');
});

test('movers dated another day are named in the notes', () => {
  const changed = usPack((inputs) => { for (const q of inputs.movers.losers.data) q.regularMarketTime += DAY; });
  assert.equal(changed.movers.losers.date, '2025-04-19');
  assert.ok(changed.data_quality.notes.some((n) => n.includes('mover lists are dated differently') && n.includes('losers 2025-04-19') && !n.includes('gainers 2025')));
  assert.ok(!pack.data_quality.notes.some((n) => n.includes('mover lists are dated differently')));
});

test('sections that were not asked for, failed or came back empty are marked as such', () => {
  const bare = usPack((inputs) => { delete inputs.movers; delete inputs.news; });
  assert.deepEqual([bare.movers, bare.news], [null, null]);
  assert.deepEqual([bare.data_quality.sections.movers, bare.data_quality.sections.news], [{ status: 'not_requested' }, { status: 'not_requested' }]);

  const failed = usPack((inputs) => {
    inputs.spark = { ok: false, code: 'network', message: 'The data source answered HTTP 400.' };
    inputs.news = { ok: false, code: 'rate_limited', message: 'slow down' };
  });
  const unavailable = { status: 'unavailable', reason_code: 'network', reason: 'The data source answered HTTP 400.' };
  assert.deepEqual([failed.sectors, failed.cross_asset, failed.news], [null, null, null]);
  assert.deepEqual([failed.data_quality.sections.sectors, failed.data_quality.sections.cross_asset], [unavailable, unavailable]);
  assert.deepEqual(failed.data_quality.sections.news, { status: 'unavailable', reason_code: 'rate_limited', reason: 'slow down' });
  assert.deepEqual(failed.indices, pack.indices, 'the indices do not depend on the other sections');

  const empty = usPack((inputs) => { inputs.spark = ok({}); inputs.news = ok(market.parseNews('<rss></rss>', { now: NOW })); });
  assert.deepEqual([empty.data_quality.sections.sectors.status, empty.data_quality.sections.cross_asset.status, empty.data_quality.sections.news.status], ['empty', 'empty', 'empty']);
  assert.equal(empty.data_quality.missing.filter((m) => /^(sectors|cross_asset)\[/.test(m.field)).length, 18);
});

test('news: at most ten headlines, a 72-hour count, and a note when all are old', () => {
  assert.equal(pack.news.count, 5);
  assert.equal(pack.news.count_last_72h, 4);
  assert.equal(pack.news.caveat, market.NEWS_CAVEAT);
  assert.deepEqual(pack.news.items.map((i) => [i.title, i.publisher, i.age_hours]), [
    ['Made-up stocks close lower as invented tech shares slide', 'news.example', 1],
    ['Made-up Alpha jumps after raising its invented outlook', 'news.example', 3],
    ['3 made-up funds to consider this month', 'picks.example', 5],
    ['Made-up central bank holds rates & signals patience', 'wire.example', 20],
    ['Made-up stocks rose last week in thin invented trading', 'news.example', 190],
  ]);
  assert.equal(pack.news.items[0].published_local, new Date((NOW - HOUR - 14400) * 1000).toISOString().slice(0, 16).replace('T', ' '));
  assert.equal(pack.news.items[0].url, 'https://www.news.example/articles/market-wrap.html');
  const stale = usPack((inputs) => {
    inputs.news = ok(market.parseNews(`<rss><channel><item><title>Old one</title><pubDate>${pubDate(24 * 9)}</pubDate></item></channel></rss>`, { now: NOW }));
  });
  assert.ok(stale.data_quality.notes.some((n) => n.includes('No headline is from the last 72 hours') && n.includes('9 days')));
  assert.ok(!pack.data_quality.notes.some((n) => n.includes('72 hours')));
  const many = Array.from({ length: 14 }, (_, i) => `<item><title>Headline ${i}</title><pubDate>${pubDate(i + 1)}</pubDate></item>`).join('');
  assert.equal(market.parseNews(`<rss><channel>${many}</channel></rss>`, { now: NOW }).count, 10);
  assert.equal(market.parseNews(newsXml(), { now: NOW }).count, 5);
});

test('a benchmark with fewer than two daily bars cannot be briefed', () => {
  assertBriefError(() => usPack((inputs) => { inputs.charts['^GSPC'].data.bars.splice(0, 599); }), 'insufficient_data', 'Only 1 daily bar is available for the benchmark index ^GSPC');
  assertBriefError(() => usPack((inputs) => { inputs.charts['^GSPC'].data.bars.length = 0; }), 'insufficient_data', 'Only 0 daily bars are available');
  assert.doesNotThrow(() => usPack((inputs) => { inputs.charts['^GSPC'].data.bars.splice(0, 598); }));
});

test('a benchmark whose only two rows are the same day has one daily bar, which is too few', () => {
  const sameDay = (inputs) => {
    const bars = inputs.charts['^GSPC'].data.bars;
    const last = bars.at(-1);
    inputs.charts['^GSPC'].data.bars = [last, { ...last, t: last.t + 6 * HOUR }];
  };
  assertBriefError(() => usPack(sameDay), 'insufficient_data', 'Only 1 daily bar is available');
});

test('a quote dated after the last usable daily bar is pointed out', () => {
  const noteOf = (quoteDate) => usPack((inputs) => { inputs.charts['^GSPC'].data.quoteDate = quoteDate; }).data_quality.notes.filter((n) => n.startsWith('The latest quote is dated'));
  assert.deepEqual(noteOf('2025-04-21'), ['The latest quote is dated 2025-04-21 but the last usable daily bar is 2025-04-18; the figures here are as of 2025-04-18.']);
  assert.deepEqual(noteOf('2025-04-18'), []);
  assert.deepEqual(noteOf('2025-04-17'), []);
  assert.deepEqual(noteOf(null), []);
  // From the source's answer: the newest row has no prices and the quote is from the day after it.
  const json = structuredClone(fixture.charts[BENCHMARK]);
  const result = json.chart.result[0];
  result.timestamp.push(lastBar.t + 3 * DAY);
  for (const key of Object.keys(result.indicators.quote[0])) result.indicators.quote[0][key].push(null);
  result.meta.regularMarketTime = lastBar.t + 4 * DAY;
  const pack = usPack((inputs) => { inputs.charts['^GSPC'] = ok(market.parseChart(json)); });
  assert.equal(pack.market.trading_date, '2025-04-18');
  assert.ok(pack.data_quality.notes.some((n) => n.startsWith('The latest quote is dated 2025-04-22 but the last usable daily bar is 2025-04-18')));
});

// ── The gap behind the day's change ──────────────────────────────────────────

const ALLOWED_GAP_DAYS = { us: 4, au: 5, hk: 6, cn: 11 };
const longGapNotes = (pack) => pack.data_quality.notes.filter((n) => n.includes('unusually long gap between daily bars'));
const otherDayNotes = (pack) => pack.data_quality.notes.filter((n) => n.includes('measured from another day'));

test('a change measured across more days than the market\'s longest ordinary closure is pointed out', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(market.MARKETS).map(([code, config]) => [code, config.maxGapDays])), ALLOWED_GAP_DAYS);
  assert.deepEqual([longGapNotes(pack), otherDayNotes(pack)], [[], []]);
  for (const [code, config] of Object.entries(market.MARKETS)) {
    const limit = ALLOWED_GAP_DAYS[code];
    const sectorSymbol = config.sectors[0].symbol;
    // One sector whose last two closes are `days` apart; midday UTC is the same date in every market's zone.
    const packWith = (days) => {
      const inputs = usInputs();
      const end = Date.UTC(2025, 3, 18, 3, 0) / 1000;
      const series = { [sectorSymbol]: [{ t: end - 40 * DAY, close: 9 }, { t: end - days * DAY, close: 10 }, { t: end, close: 11 }] };
      return market.buildPack(code, { charts: { [config.indices[0].symbol]: inputs.charts['^GSPC'] }, spark: ok(series) }, { now: NOW });
    };
    assert.deepEqual(longGapNotes(packWith(limit)), [], `${code}: ${limit} days is an ordinary closure`);
    const notes = longGapNotes(packWith(limit + 1));
    assert.equal(notes.length, 1, `${code}: ${limit + 1} days is not`);
    assert.ok(notes[0].includes(`${sectorSymbol} `) && notes[0].includes(`(${limit + 1} days)`) && notes[0].includes('do not call it a one-day move'), notes[0]);
  }
});

test('a long gap is pointed out for an index and for a cross-asset item too, each with its two dates', () => {
  const changed = usPack((inputs) => {
    inputs.charts['^DJI'].data.bars.splice(-5, 4); // the last bar now follows the one of seven days before
    const crypto = inputs.spark.data['BTC-USD']; // trades every day
    crypto.splice(-6, 4);
  });
  const dow = changed.indices.find((i) => i.symbol === '^DJI');
  assert.deepEqual([dow.last_bar_date, dow.previous_bar_date], ['2025-04-18', '2025-04-11']);
  const crypto = changed.cross_asset.items.find((i) => i.symbol === 'BTC-USD');
  assert.deepEqual([crypto.last_bar_date, crypto.previous_bar_date], ['2025-04-18', '2025-04-13']);
  const notes = longGapNotes(changed);
  assert.equal(notes.length, 1);
  assert.ok(notes[0].includes('^DJI 2025-04-11 to 2025-04-18 (7 days), BTC-USD 2025-04-13 to 2025-04-18 (5 days)'), notes[0]);
  // Four days is still ordinary for a cross-asset item.
  assert.equal(market.CROSS_ASSET_MAX_GAP_DAYS, 4);
  const fourDays = usPack((inputs) => { inputs.spark.data['BTC-USD'].splice(-5, 3); });
  assert.equal(fourDays.cross_asset.items.find((i) => i.symbol === 'BTC-USD').previous_bar_date, '2025-04-14');
  assert.deepEqual(longGapNotes(fourDays), []);
});

test('an index or sector measured from another day than the benchmark is pointed out', () => {
  const changed = usPack((inputs) => {
    inputs.charts['^IXIC'].data.bars.splice(-2, 1); // the source lacks the day before for this index
    inputs.spark.data.XLK.splice(-2, 1);
    inputs.spark.data['BTC-USD'].splice(-3, 1); // not on this market's calendar: not compared
  });
  assert.equal(changed.indices[1].previous_bar_date, '2025-04-16');
  assert.equal(changed.sectors.items.find((s) => s.symbol === 'XLK').previous_bar_date, '2025-04-16');
  assert.deepEqual(otherDayNotes(changed), ["The benchmark's change on 2025-04-18 is measured from 2025-04-17, but these items are measured from another day, so the source is probably missing a daily bar for one side: ^IXIC 2025-04-16, XLK 2025-04-16. Say so where their changes are compared with the benchmark's."]);
  assert.deepEqual(longGapNotes(changed), []);
  // When it is the benchmark that lacks the day, every other item is named.
  const benchmark = usPack((inputs) => { inputs.charts['^GSPC'].data.bars.splice(-2, 1); });
  assert.equal(benchmark.indices[0].previous_bar_date, '2025-04-16');
  const [note] = otherDayNotes(benchmark);
  assert.ok(note.includes('is measured from 2025-04-16') && note.includes('^IXIC 2025-04-17, ^DJI 2025-04-17, ^RUT 2025-04-17') && note.includes('XLE 2025-04-17'), note);
  // An item dated another day altogether has its own note and is not repeated here.
  const stale = usPack((inputs) => { inputs.charts['^DJI'].data.bars.pop(); });
  assert.deepEqual(otherDayNotes(stale), []);
});

// ── Names ────────────────────────────────────────────────────────────────────

// Written out a second time on purpose: a name moved to the wrong symbol in
// the script's tables would otherwise go unnoticed.
test('every symbol is given the name it stands for', () => {
  const names = (entries) => Object.fromEntries(entries.map((entry) => [entry.symbol, entry.name]));
  assert.deepEqual(names(market.MARKETS.us.indices), { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq Composite', '^DJI': 'Dow Jones Industrial Average', '^RUT': 'Russell 2000' });
  assert.deepEqual(names(market.MARKETS.au.indices), { '^AXJO': 'S&P/ASX 200', '^AORD': 'All Ordinaries', '^AXSO': 'S&P/ASX Small Ordinaries' });
  assert.deepEqual(names(market.MARKETS.hk.indices), { '^HSI': 'Hang Seng Index', '^HSCE': 'Hang Seng China Enterprises Index', 'HSTECH.HK': 'Hang Seng TECH Index' });
  assert.deepEqual(names(market.MARKETS.cn.indices), { '000001.SS': 'SSE Composite Index', '399001.SZ': 'Shenzhen Component Index', '000300.SS': 'CSI 300 Index', '399006.SZ': 'ChiNext Index', '000688.SS': 'STAR 50 Index' });
  assert.deepEqual(names(market.MARKETS.us.sectors), {
    XLK: 'Technology', XLF: 'Financials', XLE: 'Energy', XLV: 'Health Care', XLY: 'Consumer Discretionary', XLP: 'Consumer Staples',
    XLI: 'Industrials', XLB: 'Materials', XLU: 'Utilities', XLRE: 'Real Estate', XLC: 'Communication Services',
  });
  assert.deepEqual(names(market.MARKETS.au.sectors), {
    '^AXFJ': 'Financials', '^AXMJ': 'Materials', '^AXEJ': 'Energy', '^AXHJ': 'Health Care', '^AXIJ': 'Information Technology', '^AXDJ': 'Consumer Discretionary',
    '^AXSJ': 'Consumer Staples', '^AXNJ': 'Industrials', '^AXUJ': 'Utilities', '^AXTJ': 'Communication Services', '^AXPJ': 'A-REIT',
  });
  assert.deepEqual(names(market.MARKETS.hk.sectors), { '^HSNF': 'Finance', '^HSNP': 'Properties', '^HSNU': 'Utilities', '^HSNC': 'Commerce and Industry' });
  assert.deepEqual(names(market.MARKETS.cn.sectors), {
    '512880.SS': 'Securities brokers', '512800.SS': 'Banks', '512480.SS': 'Semiconductors', '512170.SS': 'Medical', '512690.SS': 'Liquor', '159928.SZ': 'Consumer staples',
    '515030.SS': 'New-energy vehicles', '515790.SS': 'Photovoltaics', '512400.SS': 'Non-ferrous metals', '515220.SS': 'Coal', '512660.SS': 'Defence', '512200.SS': 'Real estate',
  });
  assert.deepEqual(Object.fromEntries(Object.entries(market.CROSS_ASSETS).map(([symbol, entry]) => [symbol, entry.name])), {
    '^GSPC': 'S&P 500', '^VIX': 'CBOE Volatility Index (VIX)', '^TNX': 'US 10-year Treasury yield', 'DX-Y.NYB': 'US Dollar Index',
    'CL=F': 'WTI crude oil, front-month future', 'GC=F': 'Gold, front-month future', 'HG=F': 'Copper, front-month future',
    'AUDUSD=X': 'AUD/USD', 'USDCNY=X': 'USD/CNY', 'USDHKD=X': 'USD/HKD', 'BTC-USD': 'Bitcoin in US dollars',
  });
});

test('what a market cannot offer is listed as missing from the start', () => {
  const inputs = usInputs();
  const au = market.buildPack('au', { charts: { '^AXJO': inputs.charts['^GSPC'] }, spark: ok({}) }, { now: NOW });
  assert.equal(au.data_quality.missing[0].field, 'cross_asset.iron_ore');
  assert.ok(!pack.data_quality.missing.some((m) => m.field === 'cross_asset.iron_ore'));
  assert.deepEqual(au.data_quality.missing.filter((m) => m.field.startsWith('indices[')).map((m) => m.field), ['indices[^AORD]', 'indices[^AXSO]']);
});

// ── Request limits ───────────────────────────────────────────────────────────

test('budgeted lets the limit through and refuses the next request without sending it', async () => {
  let sent = 0;
  const fetchImpl = budgeted(3, () => { sent++; });
  for (let i = 0; i < 3; i++) await fetchImpl('https://example.invalid/');
  await assert.rejects(fetchImpl('https://example.invalid/'), /limit of 3 requests per run/);
  await assert.rejects(fetchImpl('https://example.invalid/'), /limit of 3/);
  assert.equal(sent, 3);
  function budgeted(limit, onSend) {
    return market.budgeted(async () => { onSend(); return 'answer'; }, limit);
  }
});

test('pooled keeps results in order and never runs more than the limit at once', async () => {
  let running = 0, most = 0;
  const task = (value, ticks) => async () => {
    running++;
    most = Math.max(most, running);
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setImmediate(resolve));
    running--;
    return value;
  };
  const results = await market.pooled(Array.from({ length: 11 }, (_, i) => task(i, (i * 7) % 5)), 4);
  assert.deepEqual(results, Array.from({ length: 11 }, (_, i) => i));
  assert.equal(most, 4);
  assert.deepEqual(await market.pooled([], 4), []);
  assert.equal(market.MAX_CONCURRENT, 4);
  assert.equal(market.MAX_REQUESTS, 15);
});

// ── The command line ─────────────────────────────────────────────────────────

test('parseArgs', () => {
  const defaults = { compact: false, help: false, movers: true, news: true };
  assert.deepEqual(market.parseArgs(['us']), { ...defaults, market: 'us' });
  assert.deepEqual(market.parseArgs(['--compact', 'hk']), { ...defaults, market: 'hk', compact: true });
  assert.deepEqual(market.parseArgs(['au', '--no-news']), { ...defaults, market: 'au', news: false });
  assert.deepEqual(market.parseArgs(['cn', '--no-movers']), { ...defaults, market: 'cn', movers: false });
  assert.equal(market.parseArgs(['--help']).help, true);
  assert.equal(market.parseArgs(['-h']).help, true);
  assert.deepEqual(market.parseArgs([]), { ...defaults, market: null });
  assertBriefError(() => market.parseArgs(['us', '--market', 'au']), 'usage', 'Unknown option "--market"');
  assertBriefError(() => market.parseArgs(['us', 'au']), 'usage', 'exactly one market');
});

const cli = (...args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 30000 });

test('command line: no market prints usage to stderr and exits 2', () => {
  const result = cli(SCRIPT);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^error\[usage\]: No market given\./);
  assert.match(result.stderr, /Usage: node market\.mjs/);
});

test('command line: an unknown market or option exits 2 and names the choices', () => {
  const unknown = cli(SCRIPT, 'jp');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^error\[usage\]: Unknown market "jp"\. Use one of: us, au, hk, cn\./);
  assert.equal(cli(SCRIPT, 'us', '--fast').status, 2);
  assert.equal(cli(SCRIPT, 'us', 'au').status, 2);
});

test('command line: --help prints usage to stdout and exits 0', () => {
  const result = cli(SCRIPT, '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^Usage: node market\.mjs/);
  assert.equal(result.stderr, '');
});

// The script reads no environment variables; the variable below is read by the
// preloaded stand-in for fetch, which answers every request the same way.
const stubbed = (mode, ...args) => spawnSync(process.execPath, ['--require', STUB, SCRIPT, ...args], { encoding: 'utf8', timeout: 30000, env: { ...process.env, STUB_FETCH: mode } });

test('command line: a benchmark the source does not know exits 3', () => {
  const result = stubbed('not-found', 'us');
  assert.equal(result.status, 3);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^error\[not_found\]: The data source no longer has the benchmark index \^GSPC/);
  assert.doesNotMatch(result.stderr, /Usage:/);
});

test('command line: rate limiting exits 4 after the retries', () => {
  const result = stubbed('rate-limited', 'au');
  assert.equal(result.status, 4);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^error\[rate_limited\]: /);
});

test('command line: an unreachable source exits 4', () => {
  const result = stubbed('offline', 'hk');
  assert.equal(result.status, 4);
  assert.match(result.stderr, /^error\[network\]: Could not reach query[12]\.finance\.yahoo\.com/);
});

test('command line: a benchmark with one daily bar exits 5', () => {
  const result = stubbed('one-bar', 'cn');
  assert.equal(result.status, 5);
  assert.match(result.stderr, /^error\[insufficient_data\]: Only 1 daily bar is available for the benchmark index 000001\.SS/);
});

test('command line: an unexpected failure exits 1 with nothing on standard output', () => {
  const result = stubbed('broken', 'us');
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^error\[internal\]: /);
  assert.doesNotMatch(result.stderr, /Usage:/);
});

test('command line: a runtime without fetch exits 6 and says which Node.js is needed', () => {
  const result = stubbed('no-fetch', 'us');
  assert.equal(result.status, 6);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), `error[runtime]: This script needs Node.js 18 or newer. This is Node.js ${process.version}, which has no built-in fetch.`);
  // Bad input is still reported as bad input, and --help still works.
  assert.equal(stubbed('no-fetch', 'jp').status, 2);
  assert.equal(stubbed('no-fetch', '--help').status, 0);
});

test('run: without a fetch to use, it fails before anything else, with the runtime error', async () => {
  await assert.rejects(market.run(['us'], { fetchImpl: null }), (error) => error instanceof market.BriefError && error.code === 'runtime');
  await assert.rejects(market.run(['us'], { fetchImpl: 'fetch' }), (error) => error.code === 'runtime');
  assert.equal(market.EXIT_CODES.runtime, 6);
});

test('command line: a full run prints the data pack as JSON, on one line with --compact', () => {
  const pretty = stubbed('healthy', 'us', '--no-news');
  assert.equal(pretty.status, 0, pretty.stderr);
  assert.equal(pretty.stderr, '');
  const printed = JSON.parse(pretty.stdout);
  assert.equal(printed.market.code, 'us');
  assert.equal(printed.market.trading_date, '2025-04-18');
  assert.equal(printed.indices[0].close, lastBar.close);
  assert.ok(pretty.stdout.trim().split('\n').length > 100);
  const compact = stubbed('healthy', 'us', '--no-news', '--compact');
  assert.equal(compact.stdout.trim().split('\n').length, 1);
  assert.deepEqual(JSON.parse(compact.stdout).indices, printed.indices);
});

test('command line: works when the script is reached through a symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'market-close-brief-'));
  try {
    const link = join(dir, 'linked.mjs');
    symlinkSync(SCRIPT, link);
    const result = cli(link, '--help');
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^Usage: node market\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importing the module does not run the command line', () => {
  const result = cli('--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); console.log('imported');`);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'imported\n');
  assert.equal(result.stderr, '');
});

test('every failure code has an exit status, and none is 0 or 1', () => {
  assert.deepEqual(market.EXIT_CODES, { usage: 2, not_found: 3, network: 4, rate_limited: 4, auth: 4, insufficient_data: 5, runtime: 6 });
});

test('each market applies its own minimums to the mover lists', () => {
  const minimums = Object.fromEntries(Object.entries(market.MARKETS).map(([code, config]) => [code, [config.movers.minMarketCap, config.movers.minTradedValue]]));
  assert.deepEqual(minimums, { us: [2e9, 1e7], au: [2e8, 1e6], hk: [2e9, 1e7], cn: [2e9, 1e7] });
  // A company worth 300 million with 2 million traded is kept in Australia and nowhere else.
  const symbols = { us: 'MIDCO', au: 'MIDCO.AX', hk: '9001.HK', cn: '600001.SS' };
  for (const [code, config] of Object.entries(market.MARKETS)) {
    const quote = { symbol: symbols[code], quoteType: 'EQUITY', shortName: 'Made-up Midco', regularMarketPrice: 2, regularMarketChangePercent: 3, regularMarketVolume: 1e6, marketCap: 3e8, regularMarketTime: 1745000000 };
    const result = market.filterMovers([quote], 'gainers', config.movers, config.timezone);
    assert.equal(result.items.length, code === 'au' ? 1 : 0, code);
    if (code !== 'au') assert.equal(result.dropped.small_company, 1, code);
  }
});

test('an index that carries the volumes of another index gets no volume reading', () => {
  const plain = usPack();
  assert.equal(typeof plain.indices[3].relative_volume, 'number');
  const pack = usPack((inputs) => {
    const from = inputs.charts['^GSPC'].data.bars, to = inputs.charts['^RUT'].data.bars;
    to.forEach((bar, i) => { bar.volume = from[i].volume; });
  });
  const [benchmark, , , small] = pack.indices;
  assert.equal(benchmark.relative_volume, plain.indices[0].relative_volume);
  assert.equal(benchmark.volume_signal, plain.indices[0].volume_signal);
  assert.deepEqual([small.symbol, small.volume, small.average_volume_20d, small.relative_volume, small.volume_signal], ['^RUT', null, null, null, null]);
  assert.equal(small.close, plain.indices[3].close);
  assert.deepEqual(pack.data_quality.missing.filter((entry) => entry.field.startsWith('indices[')), [
    { field: 'indices[^RUT].relative_volume', reason: 'the source gives this index exactly the same daily volumes as ^GSPC, so they are not its own' },
  ]);
  // One differing day among the last 21 is enough to keep the reading.
  const nearly = usPack((inputs) => {
    const from = inputs.charts['^GSPC'].data.bars, to = inputs.charts['^RUT'].data.bars;
    to.forEach((bar, i) => { bar.volume = from[i].volume; });
    to.at(-21).volume += 1;
  });
  assert.equal(typeof nearly.indices[3].relative_volume, 'number');
  assert.deepEqual(nearly.data_quality.missing.filter((entry) => entry.field.startsWith('indices[')), []);
});
