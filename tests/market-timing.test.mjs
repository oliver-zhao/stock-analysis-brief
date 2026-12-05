// market-close-brief: what moment each figure belongs to. Time zones of the
// markets other than the US, the state of the session (open, just closed,
// closed, not known), and cross-asset bars that go on trading after the
// market has closed. Runs on the synthetic fixtures; the Australian-shaped
// one is described in tests/tools/make-synthetic-market-au.mjs.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as market from '../skills/market-close-brief/scripts/market.mjs';
import { AU, AU_NOW, auChart, auFixture, auInputs, auPack, fixture, lastBar, NOW, ok, usInputs, usPack } from './tools/market-fixture.mjs';

const DAY = 86400, HOUR = 3600, MINUTE = 60;
const iso = (t) => new Date(t * 1000).toISOString();
const rounded = (x, digits = 4) => Number(x.toFixed(digits));
const pctChange = (now, before) => (now / before - 1) * 100;
const itemsBySymbol = (items) => Object.fromEntries(items.map((item) => [item.symbol, item]));
const notesWith = (pack, text) => pack.data_quality.notes.filter((note) => note.includes(text));

// ── The Australian shape ─────────────────────────────────────────────────────

test('au fixture: bars stamped late on the previous UTC day belong to the Sydney day, and the empty opening row is dropped', () => {
  const raw = auFixture.charts['^AXJO'].chart.result[0];
  assert.deepEqual(raw.timestamp.slice(-3).map(iso), ['2025-02-12T23:00:00.000Z', '2025-02-13T23:00:00.000Z', '2025-02-14T06:37:45.000Z']);
  assert.equal(raw.indicators.quote[0].close.at(-2), null);
  const chart = auChart();
  assert.equal(chart.bars.length, 300);
  assert.deepEqual(chart.bars.slice(-2).map((bar) => [iso(bar.t), bar.date]), [['2025-02-12T23:00:00.000Z', '2025-02-13'], ['2025-02-14T06:37:45.000Z', '2025-02-14']]);
  assert.equal(chart.bars[0].date, market.dateInZone(chart.bars[0].t, 'Australia/Sydney'));
  assert.deepEqual([chart.lastCloseFromQuote, chart.quoteDate], [false, '2025-02-14']);
});

test('au pack: the trading date is the Sydney date, and the change is from the bar of the day before', () => {
  const pack = auPack();
  const bars = auChart().bars;
  assert.deepEqual(pack.market, {
    code: 'au', name: 'Australia', timezone: 'Australia/Sydney', currency: 'AUD', benchmark: '^AXJO',
    trading_date: '2025-02-14', session_closed: true, provisional_close: false,
    data_as_of: '2025-02-14T06:37:45.000Z', generated_at: '2025-02-14T08:12:00.000Z',
  });
  const [benchmark] = pack.indices;
  assert.deepEqual([benchmark.last_bar_date, benchmark.previous_bar_date, benchmark.bars], ['2025-02-14', '2025-02-13', 300]);
  assert.deepEqual([benchmark.close, benchmark.previous_close], [bars.at(-1).close, bars.at(-2).close]);
  assert.equal(benchmark.change_pct, rounded(pctChange(bars.at(-1).close, bars.at(-2).close), 2));
  assert.deepEqual(pack.indices.map((entry) => [entry.symbol, entry.last_bar_date, entry.relative_volume]), [['^AXJO', '2025-02-14', null], ['^AORD', '2025-02-14', null], ['^AXSO', '2025-02-14', null]]);
  assert.deepEqual(pack.data_quality.missing.filter((entry) => entry.field.endsWith('relative_volume')).map((entry) => entry.reason), new Array(3).fill('the source gives no volume for this index'));
  assert.deepEqual(notesWith(pack, 'dated differently from the trading date (2025-02-14): ^'), []);
  assert.deepEqual(Object.values(pack.data_quality.sections).map((section) => section.status), ['ok', 'ok', 'ok', 'ok', 'ok']);
});

test('au pack: every sector is dated the trading date and counted', () => {
  const pack = auPack();
  const series = market.parseSpark(auFixture.spark);
  assert.equal(pack.sectors.items.length, 11);
  for (const item of pack.sectors.items) {
    assert.deepEqual([item.last_bar_date, item.previous_bar_date, item.on_trading_date, item.kind], ['2025-02-14', '2025-02-13', true, 'index'], item.symbol);
    const closes = series[item.symbol].map((point) => point.close);
    assert.equal(item.change_pct, rounded(pctChange(closes.at(-1), closes.at(-2)), 2), item.symbol);
  }
  assert.deepEqual([pack.sectors.advancing, pack.sectors.declining, pack.sectors.unchanged], [4, 7, 0]);
  assert.deepEqual(pack.sectors.items.slice(0, 2).map((item) => [item.symbol, item.name]), [['^AXFJ', 'Financials'], ['^AXEJ', 'Energy']]);
  assert.deepEqual(notesWith(pack, 'left out of the advancing and declining counts'), []);
});

test('au pack: a stock last traded in the morning, on the previous UTC day, is a mover of the trading date', () => {
  const pack = auPack();
  const morning = auFixture.screeners.gainers.finance.result[0].quotes.find((quote) => quote.symbol === 'FAKC.AX');
  assert.equal(iso(morning.regularMarketTime), '2025-02-13T23:40:00.000Z');
  assert.deepEqual([pack.movers.gainers.date, pack.movers.losers.date, pack.movers.actives.date], ['2025-02-14', '2025-02-14', '2025-02-14']);
  assert.deepEqual(pack.movers.gainers.items.map((item) => item.symbol), ['FAKA.AX', 'FAKC.AX', 'FAKD.AX', 'FAKF.AX']);
  assert.deepEqual(pack.movers.gainers.dropped, { not_a_stock: 0, other_listing: 1, duplicate: 0, incomplete: 0, other_currency: 0, wrong_direction: 0, small_company: 1, thin_trading: 0, stale: 1 });
  assert.deepEqual(pack.movers.losers.items.map((item) => item.symbol), ['FAKG.AX', 'FAKH.AX', 'FAKI.AX']);
  assert.deepEqual(notesWith(pack, 'mover lists are dated differently'), []);
  assert.equal(pack.movers.filters.currency, 'AUD');
});

// ── Hong Kong and mainland China ─────────────────────────────────────────────

// The US fixture moved thirteen hours earlier: bars open at 01:30 UTC, which
// is 09:30 of the same day in Hong Kong and Shanghai, and the session ends at
// 08:00 UTC.
function asianInputs(code) {
  const config = market.MARKETS[code];
  const shift = -13 * HOUR;
  const json = structuredClone(fixture.charts['^GSPC']);
  const result = json.chart.result[0];
  result.timestamp = result.timestamp.map((t) => t + shift);
  Object.assign(result.meta, { gmtoffset: 28800, regularMarketTime: result.meta.regularMarketTime + shift });
  const period = result.meta.currentTradingPeriod.regular;
  Object.assign(period, { start: period.start + shift, end: period.end + shift, gmtoffset: 28800 });
  const us = market.parseSpark(structuredClone(fixture.spark));
  const series = Object.fromEntries(config.sectors.map((entry, i) => [entry.symbol, Object.values(us)[i % 11].map((point) => ({ ...point, t: point.t + shift }))]));
  const quotes = market.parseScreener(structuredClone(fixture.screeners.actives)).map((quote, i) => ({
    ...quote, symbol: code === 'hk' ? `${9001 + i}.HK` : `${600001 + i}.SS`, currency: config.currency, regularMarketTime: quote.regularMarketTime + shift,
  }));
  return { charts: { [config.indices[0].symbol]: ok(market.parseChart(json)) }, spark: ok(series), movers: { gainers: ok(quotes), losers: ok(quotes), actives: ok(quotes) } };
}

for (const code of ['hk', 'cn']) {
  test(`${code} pack: sectors and movers stamped in the early UTC hours are dated the local trading date`, () => {
    const pack = market.buildPack(code, asianInputs(code), { now: NOW - 13 * HOUR });
    assert.equal(pack.market.trading_date, '2025-04-18');
    assert.equal(pack.market.session_closed, true);
    assert.equal(pack.sectors.items.length, market.MARKETS[code].sectors.length);
    for (const item of pack.sectors.items) assert.deepEqual([item.last_bar_date, item.on_trading_date], ['2025-04-18', true], item.symbol);
    assert.equal(pack.sectors.advancing + pack.sectors.declining + pack.sectors.unchanged, pack.sectors.items.length);
    assert.equal(pack.movers.actives.date, '2025-04-18');
    assert.equal(pack.movers.actives.items.length, 5);
    assert.deepEqual(notesWith(pack, 'dated differently'), []);
  });
}

// ── Cross-asset: what moment a figure belongs to ─────────────────────────────

test('au pack: the US items are the previous US session; the currency is the trading date\'s bar, still trading when fetched', () => {
  const pack = auPack();
  const by = itemsBySymbol(pack.cross_asset.items);
  const series = market.parseSpark(auFixture.spark);
  assert.deepEqual(pack.cross_asset.items.map((item) => item.symbol), market.MARKETS.au.crossAssets);
  for (const symbol of ['^GSPC', '^VIX', '^TNX', 'DX-Y.NYB', 'CL=F', 'GC=F', 'HG=F']) {
    assert.deepEqual([by[symbol].last_bar_date, by[symbol].previous_bar_date, by[symbol].on_trading_date, by[symbol].trades_past_close, by[symbol].bar_complete],
      ['2025-02-13', '2025-02-12', false, false, true], symbol);
  }
  // The futures already have a bar for the trading date, opened twelve minutes before the close: not used.
  assert.equal(iso(series['CL=F'].at(-1).t), '2025-02-14T05:00:00.000Z');
  assert.equal(by['CL=F'].close, series['CL=F'].at(-2).close);
  const currency = by['AUDUSD=X'];
  assert.deepEqual([currency.last_bar_date, currency.previous_bar_date, currency.on_trading_date, currency.trades_past_close, currency.bar_complete],
    ['2025-02-14', '2025-02-13', true, true, false]);
  assert.equal(currency.close, series['AUDUSD=X'].at(-1).close);
  assert.deepEqual(notesWith(pack, "not readings at this market's close"), [
    "These cross-asset figures are not readings at this market's close: AUDUSD=X: the daily bar was still trading when the data was fetched, so the figure is the latest price at that time and will differ if fetched again. Present them as readings as of the time the data was fetched, not as moves \"at the close\" or \"on the day\", and do not use them to explain the day's move in stocks.",
  ]);
  assert.ok(pack.cross_asset.selection.includes('trades_past_close and bar_complete'));
});

test('a day-long bar is complete from the moment it ends, and still not a reading at the close', () => {
  const barEnd = Date.UTC(2025, 1, 15) / 1000; // the currency's bar of 2025-02-14 runs to midnight UTC
  const currency = (now) => itemsBySymbol(auPack(undefined, { now }).cross_asset.items)['AUDUSD=X'];
  assert.deepEqual([currency(barEnd - 1).bar_complete, currency(barEnd).bar_complete], [false, true]);
  const weekend = auPack(undefined, { now: barEnd + 11 * HOUR });
  const item = itemsBySymbol(weekend.cross_asset.items)['AUDUSD=X'];
  assert.deepEqual([item.last_bar_date, item.trades_past_close, item.bar_complete], ['2025-02-14', true, true]);
  const [note] = notesWith(weekend, "not readings at this market's close");
  assert.ok(note.includes('AUDUSD=X: the daily bar went on trading after this market closed, so the figure includes that later trading') && !note.includes('still trading when'), note);
  assert.ok(!note.includes('^GSPC') && !note.includes('CL=F'));
});

test('us pack: day-long bars are flagged, the volatility index and the yield are readings at the close', () => {
  const pack = usPack(); // fetched at 00:30 UTC, three and a half hours after the close
  const by = itemsBySymbol(pack.cross_asset.items);
  const flags = Object.fromEntries(pack.cross_asset.items.map((item) => [item.symbol, [item.last_bar_date, item.on_trading_date, item.trades_past_close, item.bar_complete]]));
  assert.deepEqual(flags, {
    '^VIX': ['2025-04-18', true, false, true], // ends fifteen minutes after stocks
    '^TNX': ['2025-04-17', false, false, true],
    'DX-Y.NYB': ['2025-04-18', true, true, false], // day-long bars from 05:00 UTC
    'CL=F': ['2025-04-18', true, true, false],
    'GC=F': ['2025-04-18', true, true, false],
    'HG=F': ['2025-04-18', true, true, false],
    'BTC-USD': ['2025-04-18', true, true, true], // its day ended at midnight UTC, half an hour before
  });
  assert.equal(by['^VIX'].previous_bar_date, '2025-04-17');
  assert.deepEqual(notesWith(pack, "not readings at this market's close"), [
    "These cross-asset figures are not readings at this market's close: DX-Y.NYB, CL=F, GC=F, HG=F: the daily bar was still trading when the data was fetched, so the figure is the latest price at that time and will differ if fetched again; BTC-USD: the daily bar went on trading after this market closed, so the figure includes that later trading. Present them as readings as of the time the data was fetched, not as moves \"at the close\" or \"on the day\", and do not use them to explain the day's move in stocks.",
  ]);
});

test('a bar that ends within half an hour of the close counts as closing with the market', () => {
  const close = lastBar.t + 23400;
  const length = market.CROSS_ASSETS['^VIX'].barMinutes * MINUTE;
  assert.equal(market.CLOSE_TOLERANCE_MINUTES, 30);
  const flagged = (barEnd) => itemsBySymbol(usPack((inputs) => {
    const points = inputs.spark.data['^VIX'];
    points[points.length - 1] = { ...points.at(-1), t: barEnd - length };
  }).cross_asset.items)['^VIX'].trades_past_close;
  assert.deepEqual([flagged(close), flagged(close + 30 * MINUTE), flagged(close + 30 * MINUTE + 1)], [false, false, true]);
});

test('no item is flagged when every bar had ended by the close and the fetch', () => {
  const pack = auPack((inputs) => { inputs.spark.data['AUDUSD=X'].pop(); });
  assert.ok(pack.cross_asset.items.every((item) => !item.trades_past_close && item.bar_complete));
  assert.deepEqual(notesWith(pack, "not readings at this market's close"), []);
});

test('each cross-asset instrument has the length of its daily bar, and is dated in its own time zone', () => {
  const minutes = Object.fromEntries(Object.entries(market.CROSS_ASSETS).map(([symbol, entry]) => [symbol, entry.barMinutes]));
  assert.deepEqual(minutes, {
    '^GSPC': 390, '^VIX': 795, '^TNX': 400, 'DX-Y.NYB': 1440, 'CL=F': 1440, 'GC=F': 1440, 'HG=F': 1440,
    'AUDUSD=X': 1440, 'USDCNY=X': 1440, 'USDHKD=X': 1440, 'BTC-USD': 1440,
  });
  // Midnight in London is 23:00 UTC of the day before while summer time is on:
  // a currency bar stamped then belongs to the London day.
  const londonMidnightInSummer = Date.UTC(2024, 5, 30, 23, 0) / 1000;
  for (const symbol of ['AUDUSD=X', 'USDCNY=X', 'USDHKD=X']) {
    assert.equal(market.dateInZone(londonMidnightInSummer, market.CROSS_ASSETS[symbol].timezone), '2024-07-01', symbol);
    assert.equal(market.dateInZone(Date.UTC(2025, 0, 15) / 1000, market.CROSS_ASSETS[symbol].timezone), '2025-01-15', symbol);
  }
  const pack = auPack((inputs) => {
    inputs.spark.data['AUDUSD=X'] = [londonMidnightInSummer - DAY, londonMidnightInSummer].map((t, i) => ({ t, close: 0.7 + i / 100 }));
  });
  assert.deepEqual([itemsBySymbol(pack.cross_asset.items)['AUDUSD=X'].last_bar_date, itemsBySymbol(pack.cross_asset.items)['AUDUSD=X'].previous_bar_date], ['2024-07-01', '2024-06-30']);
});

// ── The state of the session ─────────────────────────────────────────────────

/** The Australian pack as the source would give it at `now`, with the session described `shiftDays` later. */
function auAt(now, { quoteTime = Math.min(now, AU.quoteTime), shiftDays = 0, period = (regular) => regular } = {}) {
  return auPack((inputs) => {
    for (const outcome of Object.values(inputs.charts)) {
      const { bars, meta } = outcome.data;
      bars[bars.length - 1] = { ...bars.at(-1), t: quoteTime }; // the latest row carries the time of the last quote
      meta.regularMarketTime = quoteTime;
      const regular = meta.currentTradingPeriod.regular;
      meta.currentTradingPeriod.regular = period({ ...regular, start: regular.start + shiftDays * DAY, end: regular.end + shiftDays * DAY });
      if (meta.currentTradingPeriod.regular === undefined) delete meta.currentTradingPeriod;
    }
  }, { now });
}
const stateOf = (pack) => [pack.market.session_closed, pack.market.provisional_close];
const IN_PROGRESS = 'The trading session is still in progress: this is not a closing brief yet.';
const JUST_CLOSED = "The session's scheduled end was";
const EARLY_QUOTE = "The benchmark's latest quote is stamped";
const NOT_KNOWN = "The source did not give this market's trading hours";

test('session: open until the scheduled end, to the second', () => {
  const early = auAt(AU.start + HOUR);
  assert.deepEqual(stateOf(early), [false, false]);
  assert.ok(early.data_quality.notes[0].startsWith(IN_PROGRESS));
  assert.equal(early.market.trading_date, '2025-02-14');
  const lastSecond = auAt(AU.end - 1);
  assert.deepEqual(stateOf(lastSecond), [false, false]);
  assert.equal(notesWith(lastSecond, IN_PROGRESS).length, 1);
  assert.deepEqual(notesWith(lastSecond, JUST_CLOSED), []);
  const atTheEnd = auAt(AU.end);
  assert.equal(atTheEnd.market.session_closed, true);
  assert.deepEqual(notesWith(atTheEnd, IN_PROGRESS), []);
});

test('session: for two hours after the scheduled end the close is provisional', () => {
  assert.equal(market.PROVISIONAL_CLOSE_MINUTES, 120);
  const atTheEnd = auAt(AU.end);
  assert.deepEqual(stateOf(atTheEnd), [true, true]);
  assert.deepEqual(notesWith(atTheEnd, JUST_CLOSED), [
    "The session's scheduled end was 0 minutes before the data was fetched. Just after a close the source may still be showing a delayed quote and may not have published the day's volume, so index, sector and mover figures may not be the final closing values. Say in the brief that the market has just closed and the figures may not be final.",
  ]);
  const tenMinutes = auAt(AU.end + 10 * MINUTE + 59);
  assert.deepEqual(stateOf(tenMinutes), [true, true]);
  assert.ok(notesWith(tenMinutes, JUST_CLOSED)[0].startsWith("The session's scheduled end was 10 minutes before"));
  // The final value is in (stamped 85 minutes after the end), and it is still inside the window.
  assert.deepEqual(stateOf(auAt(AU.end + 120 * MINUTE - 1)), [true, true]);
  const settled = auAt(AU.end + 120 * MINUTE);
  assert.deepEqual(stateOf(settled), [true, false]);
  assert.deepEqual(notesWith(settled, JUST_CLOSED), []);
  assert.deepEqual(stateOf(auPack()), [true, false]);
});

test('session: a quote stamped clearly before the scheduled end makes the close provisional, however late it is fetched', () => {
  // The reviewer's case: one minute after the close, with a quote from twenty minutes before it.
  const delayed = auAt(AU.end + MINUTE, { quoteTime: AU.end - 20 * MINUTE });
  assert.deepEqual(stateOf(delayed), [true, true]);
  assert.equal(notesWith(delayed, JUST_CLOSED).length, 1);
  assert.deepEqual(notesWith(delayed, EARLY_QUOTE), [
    "The benchmark's latest quote is stamped 20 minutes before the session's scheduled end, so it may be a delayed quote rather than the closing value. Say in the brief that the figures may not be the final closing values.",
  ]);
  // Hours later the same quote is still not a closing value.
  const stuck = auAt(AU.end + 6 * HOUR, { quoteTime: AU.end - 20 * MINUTE });
  assert.deepEqual(stateOf(stuck), [true, true]);
  assert.deepEqual([notesWith(stuck, JUST_CLOSED).length, notesWith(stuck, EARLY_QUOTE).length], [0, 1]);
  // A final quote stamped a little before the scheduled end is normal (Hong Kong's is): not provisional.
  assert.equal(market.EARLY_QUOTE_TOLERANCE_MINUTES, 5);
  assert.deepEqual(stateOf(auAt(AU.end + 6 * HOUR, { quoteTime: AU.end - 86 })), [true, false]);
  assert.deepEqual(stateOf(auAt(AU.end + 6 * HOUR, { quoteTime: AU.end - 5 * MINUTE })), [true, false]);
  assert.deepEqual(stateOf(auAt(AU.end + 6 * HOUR, { quoteTime: AU.end - 5 * MINUTE - 1 })), [true, true]);
  // While the session is open an early quote is just the latest quote.
  assert.deepEqual(notesWith(auAt(AU.end - 10 * MINUTE, { quoteTime: AU.end - 30 * MINUTE }), EARLY_QUOTE), []);
});

test('session: before the next open and over a weekend, the latest session is closed and settled', () => {
  // The source already describes Monday's session; the latest bar is Friday's.
  for (const now of [AU.start + 3 * DAY - 10 * MINUTE, AU.start + 3 * DAY + 10 * MINUTE, AU.end + 3 * DAY - 1]) {
    const pack = auAt(now, { quoteTime: AU.quoteTime, shiftDays: 3 });
    assert.deepEqual(stateOf(pack), [true, false], iso(now));
    assert.equal(pack.market.trading_date, '2025-02-14');
    assert.deepEqual([notesWith(pack, IN_PROGRESS), notesWith(pack, JUST_CLOSED), notesWith(pack, EARLY_QUOTE)], [[], [], []]);
  }
  const saturday = auAt(AU.end + 30 * HOUR, { quoteTime: AU.quoteTime, shiftDays: 3 });
  assert.deepEqual(stateOf(saturday), [true, false]);
  // A quote stamped before Friday's end says nothing once the source has moved on to Monday's session.
  assert.deepEqual(stateOf(auAt(AU.end + 30 * HOUR, { quoteTime: AU.end - 20 * MINUTE, shiftDays: 3 })), [true, false]);
  // If the source moves on to the next session at once, the two hours still count from the latest bar's own session.
  const rolled = auAt(AU.end + 30 * MINUTE, { shiftDays: 1 });
  assert.deepEqual(stateOf(rolled), [true, true]);
  assert.ok(notesWith(rolled, JUST_CLOSED)[0].includes('was 30 minutes before'));
});

test('session: without trading hours from the source, whether it has closed is not known', () => {
  const periods = [() => undefined, (regular) => ({ ...regular, start: null }), (regular) => ({ ...regular, end: undefined }), (regular) => ({ ...regular, end: regular.start })];
  for (const period of periods) {
    // During what would be the session, and long after it.
    for (const now of [AU.start + HOUR, AU_NOW, AU.end + 5 * DAY]) {
      const pack = auAt(now, { period });
      assert.deepEqual(stateOf(pack), [null, null]);
      assert.deepEqual(notesWith(pack, NOT_KNOWN), [
        "The source did not give this market's trading hours, so it is not known whether the session of 2025-02-14 has closed. Do not present the figures as closing figures: say that it is not known whether the session has closed, and give the time of the data.",
      ]);
      assert.deepEqual([notesWith(pack, IN_PROGRESS), notesWith(pack, JUST_CLOSED)], [[], []]);
      assert.equal(pack.indices.length, 3);
      assert.equal(pack.data_quality.sections.cross_asset.status, 'ok');
    }
  }
  assert.deepEqual(notesWith(auPack(), NOT_KNOWN), []);
});

test('sessionState reports the same three states on its own', () => {
  const meta = { regularMarketTime: AU.quoteTime, currentTradingPeriod: { regular: { start: AU.start, end: AU.end } } };
  const last = { t: AU.quoteTime, date: '2025-02-14' };
  assert.deepEqual(market.sessionState(meta, last, AU_NOW), { closed: true, provisional: false, notes: [] });
  const open = market.sessionState(meta, { ...last, t: AU.start }, AU.start + 1);
  assert.deepEqual([open.closed, open.provisional, open.notes.length], [false, false, 1]);
  const unknown = market.sessionState({ regularMarketTime: AU.quoteTime }, last, AU_NOW);
  assert.deepEqual([unknown.closed, unknown.provisional, unknown.notes.length], [null, null, 1]);
});

test('us pack: a fetch soon after the close is provisional, and the sample fixture is not', () => {
  const close = lastBar.t + 23400;
  const soon = usPack(undefined, { now: close + 15 * MINUTE });
  assert.deepEqual(stateOf(soon), [true, true]);
  assert.ok(notesWith(soon, JUST_CLOSED)[0].includes('was 15 minutes before'));
  assert.deepEqual(stateOf(usPack()), [true, false]);
  // The figures themselves are the same: the flag is a warning, not a different calculation.
  assert.deepEqual(soon.indices, usPack().indices);
  const inputs = usInputs();
  assert.equal(inputs.charts['^GSPC'].data.meta.regularMarketTime, close);
});
