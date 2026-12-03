import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as stock from '../skills/stock-analysis-brief/scripts/stock.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/stock-analysis-brief/scripts/stock.mjs', import.meta.url));
const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const chartJson = load('synthetic-chart.json');
const reference = load('synthetic-reference.json');
const chart = stock.parseChart(chartJson);
const RESOLVED = { input: 'SYNTH', symbol: 'SYNTH', market: 'us', market_source: 'option' };
const lastBar = chart.bars.at(-1);
const AFTER_CLOSE = lastBar.t + 30000;

const brief = stock.buildBrief(RESOLVED, chart, { now: AFTER_CLOSE });
const shortChart = (n) => ({ meta: chart.meta, bars: chart.bars.slice(-n) });
const rounded = (x, digits = 4) => Number(x.toFixed(digits));

function assertBriefError(fn, code, text) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof stock.BriefError, `expected BriefError, got ${error}`);
    assert.equal(error.code, code);
    if (text) assert.ok(error.message.includes(text), `message "${error.message}" should mention "${text}"`);
    return true;
  });
}

// ── buildBrief ───────────────────────────────────────────────────────────────

test('the data pack has the documented top-level sections', () => {
  assert.deepEqual(Object.keys(brief), [
    'schema_version', 'resolved', 'quote', 'indicators', 'signals', 'levels', 'technical_score',
    'profile', 'fundamentals', 'analyst', 'news', 'data_quality',
  ]);
  assert.equal(brief.schema_version, stock.SCHEMA_VERSION);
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
  walk(brief, 'brief');
  assert.ok(numbers > 50, `only ${numbers} numbers found`);
});

test('with full history nothing is missing', () => {
  assert.deepEqual(brief.data_quality.missing, []);
  assert.equal(brief.data_quality.bars, 600);
  assert.equal(brief.data_quality.first_bar_date, chart.bars[0].date);
  for (const [name, value] of Object.entries(brief.indicators)) assert.notEqual(value, null, `indicators.${name}`);
  for (const [name, value] of Object.entries(brief.quote.performance_pct)) assert.notEqual(value, null, `performance ${name}`);
});

test('indicator values in the data pack are the latest values of the reference series', () => {
  const digits = { rsi14: 2, rsi14_weekly: 2, adx14: 2, plus_di: 2, minus_di: 2, stochastic_k: 2, stochastic_d: 2 };
  let checked = 0;
  for (const [name, series] of Object.entries(reference)) {
    if (name === 'sma20' || name === 'weekly_close') continue;
    assert.equal(brief.indicators[name], rounded(series.at(-1), digits[name] ?? 4), `indicators.${name}`);
    checked++;
  }
  assert.equal(checked, 21);
  assert.equal(brief.indicators.bollinger_middle, rounded(reference.sma20.at(-1)));
  assert.equal(brief.indicators.atr_pct, rounded((reference.atr14.at(-1) / lastBar.close) * 100, 2));
});

test('quote fields come from the last two bars', () => {
  const previous = chart.bars.at(-2);
  assert.equal(brief.quote.price, lastBar.close);
  assert.equal(brief.quote.previous_close, previous.close);
  assert.equal(brief.quote.change_abs, rounded(lastBar.close - previous.close));
  assert.equal(brief.quote.change_pct, rounded((lastBar.close / previous.close - 1) * 100, 2));
  assert.equal(brief.quote.gap_pct, rounded((lastBar.open / previous.close - 1) * 100, 2));
  assert.equal(brief.quote.volume, lastBar.volume);
});

test('an open outside the day\'s range is withheld, along with the gap computed from it', () => {
  const bars = chart.bars.map((b) => ({ ...b }));
  bars[bars.length - 1].open = bars.at(-1).low - 5;
  const pack = stock.buildBrief(RESOLVED, { ...chart, bars }, { now: AFTER_CLOSE });
  assert.equal(pack.quote.open, null);
  assert.equal(pack.quote.gap_pct, null);
  assert.deepEqual(pack.data_quality.missing.map((m) => m.field), ['quote.open', 'quote.gap_pct']);
  // Nothing else depends on the open.
  assert.deepEqual(pack.indicators, brief.indicators);
  assert.deepEqual(pack.technical_score, brief.technical_score);
  bars[bars.length - 1].open = bars.at(-1).high + 0.01;
  assert.equal(stock.buildBrief(RESOLVED, { ...chart, bars }, { now: AFTER_CLOSE }).quote.open, null);
  bars[bars.length - 1].open = bars.at(-1).high;
  assert.equal(stock.buildBrief(RESOLVED, { ...chart, bars }, { now: AFTER_CLOSE }).quote.open, bars.at(-1).high);
  assert.notEqual(brief.quote.open, null);
});

test('volume averages exclude the latest bar', () => {
  const volumes = chart.bars.map((b) => b.volume);
  const mean = (n) => volumes.slice(-n - 1, -1).reduce((a, b) => a + b, 0) / n;
  assert.equal(brief.quote.average_volume_10d, Math.round(mean(10)));
  assert.equal(brief.quote.average_volume_30d, Math.round(mean(30)));
  assert.equal(brief.quote.relative_volume, rounded(lastBar.volume / mean(10), 2));
});

test('52-week and 3-month ranges use calendar windows ending at the latest bar', () => {
  const within = (days) => chart.bars.filter((b) => b.t > lastBar.t - days * 86400);
  const year = within(365), quarter = within(91);
  assert.ok(year.length > 240 && year.length < 270, `${year.length} bars in the last year`);
  assert.equal(brief.quote.high_52w, Math.max(...year.map((b) => b.high)));
  assert.equal(brief.quote.low_52w, Math.min(...year.map((b) => b.low)));
  assert.equal(brief.quote.high_3m, Math.max(...quarter.map((b) => b.high)));
  assert.equal(brief.quote.low_3m, Math.min(...quarter.map((b) => b.low)));
  assert.ok(brief.quote.pct_from_high_52w <= 0);
  assert.ok(brief.quote.pct_from_low_52w >= 0);
});

test('performance compares with the last close on or before the window start', () => {
  for (const [label, days] of [['1m', 30], ['3m', 91], ['6m', 182], ['1y', 365]]) {
    const base = chart.bars.filter((b) => b.t <= lastBar.t - days * 86400).at(-1);
    assert.equal(brief.quote.performance_pct[label], rounded((lastBar.close / base.close - 1) * 100, 2), label);
  }
});

test('resolved block carries the name, exchange and currency from the data source', () => {
  assert.equal(brief.resolved.name, 'Synthetic Test Company');
  assert.equal(brief.resolved.exchange, 'Test Exchange');
  assert.equal(brief.resolved.currency, 'USD');
  assert.equal(brief.resolved.symbol, 'SYNTH');
  assert.equal(brief.resolved.last_bar_date, lastBar.date);
  assert.equal(brief.resolved.data_as_of, new Date((lastBar.t + 23400) * 1000).toISOString());
});

test('the latest bar is flagged as in progress only while its session is open', () => {
  const note = 'still in progress';
  assert.equal(brief.resolved.last_bar_in_progress, false);
  assert.ok(!brief.data_quality.notes.some((n) => n.includes(note)));

  const during = stock.buildBrief(RESOLVED, chart, { now: lastBar.t + 3600 });
  assert.equal(during.resolved.last_bar_in_progress, true);
  assert.ok(during.data_quality.notes.some((n) => n.includes(note)));

  const atClose = stock.buildBrief(RESOLVED, chart, { now: lastBar.t + 23400 });
  assert.equal(atClose.resolved.last_bar_in_progress, false);

  // The session has opened but the data source has no bar for it yet.
  const stale = { meta: chart.meta, bars: chart.bars.slice(0, -1) };
  assert.equal(stock.buildBrief(RESOLVED, stale, { now: lastBar.t + 3600 }).resolved.last_bar_in_progress, false);
});

test('a bare code assumed to be a US listing is called out', () => {
  const assumed = stock.buildBrief({ ...RESOLVED, market_source: 'default_us' }, chart, { now: AFTER_CLOSE });
  assert.ok(assumed.data_quality.notes.some((n) => n.includes('treated as a US listing')));
  assert.ok(!brief.data_quality.notes.some((n) => n.includes('treated as a US listing')));
});

test('a non-equity instrument is called out', () => {
  const etf = { meta: { ...chart.meta, instrumentType: 'ETF' }, bars: chart.bars };
  assert.ok(stock.buildBrief(RESOLVED, etf, { now: AFTER_CLOSE }).data_quality.notes.some((n) => n.includes('ETF')));
});

test('fewer than 60 bars is an insufficient_data error', () => {
  assertBriefError(() => stock.buildBrief(RESOLVED, shortChart(59), { now: AFTER_CLOSE }), 'insufficient_data', '59');
  assert.equal(stock.buildBrief(RESOLVED, shortChart(60), { now: AFTER_CLOSE }).data_quality.bars, 60);
});

test('a short history reports what could not be computed instead of guessing', () => {
  const short = stock.buildBrief(RESOLVED, shortChart(100), { now: AFTER_CLOSE });
  assert.equal(short.indicators.ema200, null);
  assert.notEqual(short.indicators.ema50, null);
  assert.notEqual(short.indicators.rsi14_weekly, null);
  assert.deepEqual(short.data_quality.missing, [{ field: 'indicators.ema200', reason: 'needs 200 daily bars, 100 available' }]);
  // 60 daily bars span fewer than the 15 weeks the weekly RSI needs.
  const shortest = stock.buildBrief(RESOLVED, shortChart(60), { now: AFTER_CLOSE });
  assert.equal(shortest.indicators.rsi14_weekly, null);
  assert.deepEqual(shortest.data_quality.missing.map((m) => m.field).sort(), ['indicators.ema200', 'indicators.rsi14_weekly']);
  assert.equal(short.signals.ema_trend, null);
  assert.equal(short.quote.performance_pct['1y'], null);
  assert.equal(short.quote.performance_pct['6m'], null);
  assert.notEqual(short.quote.performance_pct['3m'], null);
  assert.ok(short.data_quality.notes.some((n) => n.includes('since listing')));
  assert.ok(!('ema_trend' in short.technical_score.components));
  assert.equal(Object.keys(short.technical_score.components).length, 5);
  assert.ok(!short.levels.supports.concat(short.levels.resistances).some((l) => l.sources.includes('ema200')));
});

test('supports sit at or below the price and resistances at or above, nearest first', () => {
  const { supports, resistances } = brief.levels;
  assert.ok(supports.length > 0 && resistances.length > 0);
  supports.forEach((s, i) => {
    assert.ok(s.level <= brief.quote.price && s.distance_pct <= 0);
    if (i > 0) assert.ok(s.level < supports[i - 1].level);
  });
  resistances.forEach((r, i) => {
    assert.ok(r.level >= brief.quote.price && r.distance_pct >= 0);
    if (i > 0) assert.ok(r.level > resistances[i - 1].level);
  });
  assert.ok(supports.some((s) => s.sources.includes('low_52w')));
  assert.ok(resistances.some((r) => r.sources.includes('high_52w')));
});

test('signals in the data pack are derived from its own indicator values', () => {
  const i = brief.indicators, s = brief.signals;
  assert.equal(s.ema_trend, stock.emaTrend(brief.quote.price, i.ema20, i.ema50, i.ema200));
  assert.equal(s.rsi_zone, stock.rsiZone(i.rsi14));
  assert.equal(s.macd_state, i.macd > i.macd_signal ? 'bullish' : 'bearish');
  assert.equal(s.trend_direction, i.plus_di > i.minus_di ? 'up' : 'down');
  assert.equal(s.trend_strength, stock.trendStrength(i.adx14));
  assert.equal(s.stochastic_zone, stock.stochasticZone(i.stochastic_k));
  assert.equal(s.volume_signal, stock.volumeSignal(brief.quote.relative_volume));
  const expectedScore = stock.technicalScore({
    trend: s.ema_trend, macdHistogram: reference.macd_histogram.at(-1), rsiValue: reference.rsi14.at(-1),
    adxValue: reference.adx14.at(-1), plusDI: reference.plus_di.at(-1), minusDI: reference.minus_di.at(-1),
    stochK: reference.stochastic_k.at(-1), stochD: reference.stochastic_d.at(-1), cmfValue: reference.cmf20.at(-1),
  });
  assert.deepEqual(brief.technical_score, expectedScore);
  assert.equal(Object.keys(brief.technical_score.components).length, 6);
});

// ── Signal rules ─────────────────────────────────────────────────────────────

test('emaTrend', () => {
  assert.equal(stock.emaTrend(110, 105, 100, 95), 'strong_bullish');
  assert.equal(stock.emaTrend(90, 95, 100, 105), 'strong_bearish');
  assert.equal(stock.emaTrend(110, 100, 105, 95), 'bullish'); // above all three, averages not in order
  assert.equal(stock.emaTrend(90, 100, 95, 105), 'bearish'); // below all three, averages not in order
  assert.equal(stock.emaTrend(100, 95, 105, 98), 'neutral');
  assert.equal(stock.emaTrend(100, 95, 90, null), null);
});

test('rsiZone boundaries', () => {
  const zones = [[70, 'overbought'], [69.99, 'strong'], [60, 'strong'], [59.99, 'neutral'], [40, 'neutral'],
    [39.99, 'weak'], [30, 'weak'], [29.99, 'oversold'], [0, 'oversold']];
  for (const [value, zone] of zones) assert.equal(stock.rsiZone(value), zone, `RSI ${value}`);
  assert.equal(stock.rsiZone(null), null);
});

test('volumeSignal, trendStrength and stochasticZone boundaries', () => {
  for (const [value, signal] of [[2, 'heavy'], [1.99, 'elevated'], [1.5, 'elevated'], [1.49, 'normal'], [0.8, 'normal'], [0.79, 'light'], [0, 'light']]) {
    assert.equal(stock.volumeSignal(value), signal, `relative volume ${value}`);
  }
  for (const [value, strength] of [[25, 'strong'], [24.99, 'moderate'], [20, 'moderate'], [19.99, 'weak']]) {
    assert.equal(stock.trendStrength(value), strength, `ADX ${value}`);
  }
  for (const [value, zone] of [[80, 'overbought'], [79.99, 'neutral'], [20.01, 'neutral'], [20, 'oversold']]) {
    assert.equal(stock.stochasticZone(value), zone, `%K ${value}`);
  }
  assert.equal(stock.volumeSignal(null), null);
  assert.equal(stock.trendStrength(null), null);
  assert.equal(stock.stochasticZone(null), null);
});

test('macdState', () => {
  assert.equal(stock.macdState(1, 0.5), 'bullish');
  assert.equal(stock.macdState(-1, 0.5), 'bearish');
  assert.equal(stock.macdState(1, 1), 'neutral');
  assert.equal(stock.macdState(null, 1), null);
});

test('macdRecentCross finds the latest sign change of the histogram within the lookback', () => {
  assert.deepEqual(stock.macdRecentCross([-1, -1, -1, -1, -1, -1, 1]), { type: 'bullish_cross', bars_ago: 0 });
  assert.deepEqual(stock.macdRecentCross([1, 1, 1, 1, -1, -2, -3]), { type: 'bearish_cross', bars_ago: 2 });
  assert.deepEqual(stock.macdRecentCross([-1, 1, -1, 1, 1, 1, 1]), { type: 'bullish_cross', bars_ago: 3 });
  assert.deepEqual(stock.macdRecentCross([-1, 1, 1, 1, 1, 1, 1]), null); // six bars ago: outside the window of five
  assert.deepEqual(stock.macdRecentCross([-1, 1, 1, 1, 1, 1]), { type: 'bullish_cross', bars_ago: 4 });
  assert.deepEqual(stock.macdRecentCross([1, 1, 1, 1, 1, 1, 1]), null);
  assert.deepEqual(stock.macdRecentCross([null, null, 1, 1]), null);
  // Touching zero is not a cross; leaving zero is.
  assert.deepEqual(stock.macdRecentCross([-1, -1, -1, -1, -1, -1, 0]), null);
  assert.deepEqual(stock.macdRecentCross([-1, -1, -1, -1, -1, 0, 1]), { type: 'bullish_cross', bars_ago: 0 });
  assert.deepEqual(stock.macdRecentCross([1, 1, 1, 1, 1, 0, -1]), { type: 'bearish_cross', bars_ago: 0 });
  assert.deepEqual(stock.macdRecentCross([-1, 1, 1], 2), { type: 'bullish_cross', bars_ago: 1 });
});

test('buildLevels keeps one side, merges equal prices and sorts nearest first', () => {
  const candidates = [
    { value: 95, source: 'a' }, { value: 98.001, source: 'b' }, { value: 98.004, source: 'c' },
    { value: 104, source: 'd' }, { value: 101, source: 'e' }, { value: null, source: 'f' }, { value: 100, source: 'g' },
  ];
  assert.deepEqual(stock.buildLevels(100, candidates, 'support'), [
    { level: 100, sources: ['g'], distance_pct: 0 },
    { level: 98.001, sources: ['b', 'c'], distance_pct: -2 },
    { level: 95, sources: ['a'], distance_pct: -5 },
  ]);
  assert.deepEqual(stock.buildLevels(100, candidates, 'resistance'), [
    { level: 100, sources: ['g'], distance_pct: 0 },
    { level: 101, sources: ['e'], distance_pct: 1 },
    { level: 104, sources: ['d'], distance_pct: 4 },
  ]);
});

test('technicalScore is the plain average of its components', () => {
  // 1 (trend) + 1 (MACD) + 0.5 (RSI 60) + 1 (ADX 30, +DI ahead) + 0.5 (%K above %D) + 0.5 (CMF 0.1) = 4.5; / 6 = 0.75
  const bullish = stock.technicalScore({
    trend: 'strong_bullish', macdHistogram: 0.4, rsiValue: 60, adxValue: 30, plusDI: 25, minusDI: 10, stochK: 60, stochD: 50, cmfValue: 0.1,
  });
  assert.deepEqual(bullish, {
    score: 0.75, label: 'bullish', method: 'equal_weight_average',
    components: { ema_trend: 1, macd: 1, rsi: 0.5, adx: 1, stochastic: 0.5, cmf: 0.5 },
  });
  // -1 - 1 - 1 (RSI 20, clamped) - 1 - 0.5 - 1 (CMF -0.5, clamped) = -5.5; / 6 = -0.917
  const bearish = stock.technicalScore({
    trend: 'strong_bearish', macdHistogram: -0.4, rsiValue: 20, adxValue: 30, plusDI: 10, minusDI: 25, stochK: 40, stochD: 50, cmfValue: -0.5,
  });
  assert.equal(bearish.score, -0.917);
  assert.equal(bearish.label, 'bearish');
});

test('technicalScore: a weak trend scores no direction, and labels switch at ±0.25', () => {
  assert.equal(stock.technicalScore({ adxValue: 19.9, plusDI: 30, minusDI: 5 }).components.adx, 0);
  assert.equal(stock.technicalScore({ adxValue: 20, plusDI: 30, minusDI: 5 }).components.adx, 1);
  assert.equal(stock.technicalScore({ rsiValue: 55 }).label, 'bullish'); // (55 - 50) / 20 = 0.25
  assert.equal(stock.technicalScore({ rsiValue: 54.9 }).label, 'neutral');
  assert.equal(stock.technicalScore({ rsiValue: 45 }).label, 'bearish');
  assert.equal(stock.technicalScore({ rsiValue: 45.1 }).label, 'neutral');
  // Only the components that could be computed are averaged: (0.5 + 0) / 2.
  assert.equal(stock.technicalScore({ trend: 'bullish', rsiValue: 50 }).score, 0.25);
  assert.deepEqual(stock.technicalScore({}), { score: null, label: null, components: {}, method: 'equal_weight_average' });
});

// ── parseChart ───────────────────────────────────────────────────────────────

test('parseChart drops bars with a missing price and treats missing volume as zero', () => {
  const json = {
    chart: {
      result: [{
        meta: { gmtoffset: 28800 },
        timestamp: [1700000000, 1700086400, 1700172800],
        indicators: { quote: [{ open: [1, null, 3], high: [2, null, 4], low: [0.5, null, 2.5], close: [1.5, null, 3.5], volume: [100, null, null] }] },
      }],
      error: null,
    },
  };
  const parsed = stock.parseChart(json);
  assert.deepEqual(parsed.bars.map((b) => [b.t, b.close, b.volume]), [[1700000000, 1.5, 100], [1700172800, 3.5, 0]]);
});

// The shape seen live after a US close: the newest bar has open, high, low and
// volume but no close, while meta carries the closing price.
function chartWithOpenLastBar(metaOverrides = {}) {
  const day = 86400, first = Date.UTC(2024, 0, 2, 14, 30) / 1000;
  return {
    chart: {
      result: [{
        meta: { gmtoffset: -18000, regularMarketPrice: 12.5, regularMarketTime: first + 2 * day + 23400, ...metaOverrides },
        timestamp: [first, first + day, first + 2 * day],
        indicators: { quote: [{ open: [10, 11, 12], high: [10.5, 11.5, 12.2], low: [9.5, 10.5, 11.8], close: [10.2, 11.2, null], volume: [5, 6, 7] }] },
      }],
      error: null,
    },
  };
}

test('parseChart fills an empty close on the newest bar from the same-day quote', () => {
  const parsed = stock.parseChart(chartWithOpenLastBar());
  assert.equal(parsed.lastCloseFromQuote, true);
  assert.equal(parsed.bars.length, 3);
  // The quote (12.5) is above the bar's recorded high (12.2), so the high is lifted to it.
  assert.deepEqual(parsed.bars[2], { t: parsed.bars[2].t, date: '2024-01-04', open: 12, high: 12.5, low: 11.8, close: 12.5, volume: 7 });
  assert.equal(parsed.quoteDate, '2024-01-04');
});

test('parseChart does not fill a close from a quote of another day, or anywhere but the newest bar', () => {
  const first = Date.UTC(2024, 0, 2, 14, 30) / 1000;
  const staleQuote = stock.parseChart(chartWithOpenLastBar({ regularMarketTime: first + 86400 + 23400 }));
  assert.equal(staleQuote.lastCloseFromQuote, false);
  assert.deepEqual(staleQuote.bars.map((b) => b.close), [10.2, 11.2]);

  const nextDayQuote = stock.parseChart(chartWithOpenLastBar({ regularMarketTime: first + 3 * 86400 + 60 }));
  assert.equal(nextDayQuote.lastCloseFromQuote, false);
  assert.equal(nextDayQuote.bars.length, 2);
  assert.equal(nextDayQuote.quoteDate, '2024-01-05');

  const noQuote = stock.parseChart(chartWithOpenLastBar({ regularMarketPrice: undefined }));
  assert.equal(noQuote.bars.length, 2);

  const middle = chartWithOpenLastBar();
  middle.chart.result[0].indicators.quote[0].close = [10.2, null, 12.1];
  const parsed = stock.parseChart(middle);
  assert.equal(parsed.lastCloseFromQuote, false);
  assert.deepEqual(parsed.bars.map((b) => b.close), [10.2, 12.1]);

  assert.equal(stock.parseChart(chartJson).lastCloseFromQuote, false);
});

test('the data pack says so when the close came from the quote, or when the quote is newer than the bars', () => {
  const filledNote = 'had no close yet', staleNote = 'last usable daily bar';
  const has = (pack, text) => pack.data_quality.notes.some((n) => n.includes(text));
  assert.ok(!has(brief, filledNote) && !has(brief, staleNote));

  assert.ok(has(stock.buildBrief(RESOLVED, { ...chart, lastCloseFromQuote: true }, { now: AFTER_CLOSE }), filledNote));

  const stale = stock.buildBrief(RESOLVED, { ...chart, quoteDate: '2099-01-01' }, { now: AFTER_CLOSE });
  assert.ok(has(stale, staleNote) && has(stale, '2099-01-01') && has(stale, lastBar.date));
  assert.ok(!has(stock.buildBrief(RESOLVED, { ...chart, quoteDate: lastBar.date }, { now: AFTER_CLOSE }), staleNote));
});

test('parseChart dates are local to the exchange', () => {
  // 2024-01-01 16:30 UTC is already 2 January in Hong Kong (UTC+8) and still 1 January in New York (UTC-5).
  const at = Date.UTC(2024, 0, 1, 16, 30) / 1000;
  const json = (gmtoffset) => ({
    chart: { result: [{ meta: { gmtoffset }, timestamp: [at], indicators: { quote: [{ open: [1], high: [1], low: [1], close: [1], volume: [1] }] } }] },
  });
  assert.equal(stock.parseChart(json(28800)).bars[0].date, '2024-01-02');
  assert.equal(stock.parseChart(json(-18000)).bars[0].date, '2024-01-01');
});

test('parseChart turns error payloads into BriefErrors', () => {
  assertBriefError(() => stock.parseChart({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }), 'not_found');
  assertBriefError(() => stock.parseChart({ chart: { result: null, error: { code: 'Bad Request', description: 'Invalid input' } } }), 'network', 'Invalid input');
  assertBriefError(() => stock.parseChart({}), 'network', 'unexpected');
  assertBriefError(() => stock.parseChart({ chart: { result: [], error: null } }), 'network', 'unexpected');
});

// ── HTTP ─────────────────────────────────────────────────────────────────────

const okResponse = (body) => ({ status: 200, ok: true, json: async () => body });
const statusResponse = (status) => ({ status, ok: false, json: async () => ({}) });

/** A fetch stand-in that plays back `steps` in order and records every call. */
function fakeFetch(steps) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, userAgent: init.headers['User-Agent'], hasTimeout: init.signal instanceof AbortSignal });
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step;
  };
  return { fetchImpl, calls };
}
function recordingSleep() {
  const waits = [];
  return { waits, sleep: async (ms) => { waits.push(ms); } };
}

test('getJson returns the body of a successful first answer without waiting', async () => {
  const { fetchImpl, calls } = fakeFetch([okResponse({ hello: 1 })]);
  const { sleep, waits } = recordingSleep();
  assert.deepEqual(await stock.getJson('/x?y=1', { fetchImpl, sleep }), { hello: 1 });
  assert.deepEqual(calls, [{ url: 'https://query1.finance.yahoo.com/x?y=1', userAgent: 'Mozilla/5.0', hasTimeout: true }]);
  assert.deepEqual(waits, []);
});

test('getJson retries on failure, rotating host and user agent with a growing pause', async () => {
  const { fetchImpl, calls } = fakeFetch([new Error('socket hang up'), statusResponse(429), okResponse({ ok: true })]);
  const { sleep, waits } = recordingSleep();
  assert.deepEqual(await stock.getJson('/p', { fetchImpl, sleep }), { ok: true });
  assert.deepEqual(calls.map((c) => c.url), [
    'https://query1.finance.yahoo.com/p', 'https://query2.finance.yahoo.com/p', 'https://query1.finance.yahoo.com/p',
  ]);
  assert.deepEqual(calls.map((c) => c.userAgent), ['Mozilla/5.0', 'Mozilla/5.0', 'Mozilla/5.0 (compatible; stock-analysis-brief)']);
  assert.deepEqual(waits, [500, 1500]);
});

test('getJson gives up after three tries and reports the last failure', async () => {
  const limited = fakeFetch([statusResponse(429)]);
  await assert.rejects(stock.getJson('/p', { fetchImpl: limited.fetchImpl, sleep: recordingSleep().sleep }), (e) => e instanceof stock.BriefError && e.code === 'rate_limited');
  assert.equal(limited.calls.length, 3);

  const broken = fakeFetch([statusResponse(503)]);
  await assert.rejects(stock.getJson('/p', { fetchImpl: broken.fetchImpl, sleep: recordingSleep().sleep }), (e) => e.code === 'network' && e.message.includes('503'));
  assert.equal(broken.calls.length, 3);

  const offline = fakeFetch([new Error('getaddrinfo ENOTFOUND')]);
  await assert.rejects(stock.getJson('/p', { fetchImpl: offline.fetchImpl, sleep: recordingSleep().sleep }), (e) => e.code === 'network' && e.message.includes('ENOTFOUND'));
  assert.equal(offline.calls.length, 3);

  const garbage = fakeFetch([{ status: 200, ok: true, json: async () => { throw new SyntaxError('Unexpected token <'); } }]);
  await assert.rejects(stock.getJson('/p', { fetchImpl: garbage.fetchImpl, sleep: recordingSleep().sleep }), (e) => e.code === 'network' && e.message.includes('not JSON'));
  assert.equal(garbage.calls.length, 3);
});

test('getJson does not retry a "not found" answer', async () => {
  const { fetchImpl, calls } = fakeFetch([statusResponse(404)]);
  const { sleep, waits } = recordingSleep();
  await assert.rejects(stock.getJson('/p', { fetchImpl, sleep }), (e) => e instanceof stock.BriefError && e.code === 'not_found');
  assert.equal(calls.length, 1);
  assert.deepEqual(waits, []);
});

// ── run and the command line ─────────────────────────────────────────────────

test('parseArgs', () => {
  const defaults = { compact: false, help: false, fundamentals: true, news: true };
  assert.deepEqual(stock.parseArgs(['AAPL']), { ...defaults, symbol: 'AAPL', market: null });
  assert.deepEqual(stock.parseArgs(['700', '--market', 'hk', '--compact']), { ...defaults, symbol: '700', market: 'hk', compact: true });
  assert.deepEqual(stock.parseArgs(['-m', 'au', 'BHP']), { ...defaults, symbol: 'BHP', market: 'au' });
  assert.deepEqual(stock.parseArgs(['BHP', '--no-news']), { ...defaults, symbol: 'BHP', market: null, news: false });
  assert.deepEqual(stock.parseArgs(['--no-fundamentals', 'BHP']), { ...defaults, symbol: 'BHP', market: null, fundamentals: false });
  assert.equal(stock.parseArgs(['BHP', '--market=au']).market, 'au');
  assert.equal(stock.parseArgs(['--help']).help, true);
  assert.equal(stock.parseArgs(['-h']).help, true);
  assertBriefError(() => stock.parseArgs(['AAPL', '--market']), 'usage', '--market needs a value');
  assertBriefError(() => stock.parseArgs(['AAPL', '--lang', 'zh']), 'usage', 'Unknown option');
  assertBriefError(() => stock.parseArgs(['AAPL', 'MSFT']), 'usage', 'exactly one symbol');
});

const TECHNICAL_ONLY = ['--no-fundamentals', '--no-news'];

test('run fetches five years of daily bars for the resolved symbol and builds the data pack', async () => {
  const { fetchImpl, calls } = fakeFetch([okResponse(chartJson)]);
  const result = await stock.run(['700', '--compact', ...TECHNICAL_ONLY], { fetchImpl, sleep: recordingSleep().sleep, now: AFTER_CLOSE });
  assert.deepEqual(calls.map((c) => c.url), ['https://query1.finance.yahoo.com/v8/finance/chart/0700.HK?range=5y&interval=1d']);
  assert.equal(result.compact, true);
  assert.deepEqual(result.brief, stock.buildBrief({ input: '700', symbol: '0700.HK', market: 'hk', market_source: 'digits' }, chart, { now: AFTER_CLOSE }));
});

test('run makes exactly one request for a technical-only analysis when the data source answers', async () => {
  const { fetchImpl, calls } = fakeFetch([okResponse(chartJson)]);
  await stock.run(['AAPL', ...TECHNICAL_ONLY], { fetchImpl, sleep: recordingSleep().sleep, now: AFTER_CLOSE });
  assert.equal(calls.length, 1);
});

test('run: an unknown symbol names what was looked up', async () => {
  const byStatus = fakeFetch([statusResponse(404)]);
  await assert.rejects(stock.run(['ZZZZ', '-m', 'au'], { fetchImpl: byStatus.fetchImpl, sleep: recordingSleep().sleep }),
    (e) => e.code === 'not_found' && e.message.includes('ZZZZ.AX') && e.message.includes('"ZZZZ"'));
  const byPayload = fakeFetch([okResponse({ chart: { result: null, error: { code: 'Not Found', description: 'No data found' } } })]);
  await assert.rejects(stock.run(['ZZZZ'], { fetchImpl: byPayload.fetchImpl, sleep: recordingSleep().sleep }), (e) => e.code === 'not_found');
});

test('run: bad input fails before any request is made', async () => {
  const { fetchImpl, calls } = fakeFetch([okResponse(chartJson)]);
  const options = { fetchImpl, sleep: recordingSleep().sleep };
  await assert.rejects(stock.run([], options), (e) => e.code === 'usage');
  await assert.rejects(stock.run(['430047'], options), (e) => e.code === 'unsupported');
  await assert.rejects(stock.run(['AAPL', '--market', 'jp'], options), (e) => e.code === 'usage');
  assert.deepEqual(await stock.run(['--help'], options), { help: true });
  assert.equal(calls.length, 0);
});

const cli = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 20000 });

test('command line: no symbol prints usage to stderr and exits 2', () => {
  const result = cli(SCRIPT);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^error\[usage\]: No symbol given\./);
  assert.match(result.stderr, /Usage: node stock\.mjs/);
});

test('command line: an unsupported exchange exits 2 without usage text', () => {
  const result = cli(SCRIPT, '430047');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^error\[unsupported\]: Beijing/);
  assert.doesNotMatch(result.stderr, /Usage:/);
});

test('command line: --help prints usage to stdout and exits 0', () => {
  const result = cli(SCRIPT, '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^Usage: node stock\.mjs/);
  assert.equal(result.stderr, '');
});

test('command line: works when the script is reached through a symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stock-analysis-brief-'));
  try {
    const link = join(dir, 'linked.mjs');
    symlinkSync(SCRIPT, link);
    const result = cli(link, '--help');
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^Usage: node stock\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importing the module does not run the command line', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); console.log('imported');`], { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'imported\n');
  assert.equal(result.stderr, '');
});

test('the data pack flags source figures that cannot all be right', () => {
  const summaryWith = (change) => {
    const result = structuredClone(load('synthetic-summary.json').quoteSummary.result[0]);
    change(result);
    return stock.buildBrief(RESOLVED, chart, { now: AFTER_CLOSE, fundamentals: { ok: true, data: stock.parseFundamentals(result) } });
  };
  const flagged = (pack) => pack.data_quality.notes.filter((n) => n.startsWith('Inconsistent source data'));

  assert.deepEqual(flagged(summaryWith(() => {})), []);

  const float = flagged(summaryWith((r) => {
    r.defaultKeyStatistics.sharesOutstanding = { raw: 672747233 };
    r.defaultKeyStatistics.floatShares = { raw: 1207877292 };
  }));
  assert.equal(float.length, 1);
  assert.ok(float[0].includes('float_shares (1207877292)') && float[0].includes('shares_outstanding (672747233)'));
  assert.deepEqual(flagged(summaryWith((r) => {
    r.defaultKeyStatistics.sharesOutstanding = { raw: 1000 };
    r.defaultKeyStatistics.floatShares = { raw: 1000 };
  })), []);
  assert.deepEqual(flagged(summaryWith((r) => { delete r.defaultKeyStatistics.sharesOutstanding; })), []);

  const percent = flagged(summaryWith((r) => { r.defaultKeyStatistics.heldPercentInstitutions = { raw: 1.2345 }; }));
  assert.equal(percent.length, 1);
  assert.ok(percent[0].includes('held_by_institutions_pct is 123.45'));
  assert.deepEqual(flagged(summaryWith((r) => { r.defaultKeyStatistics.heldPercentInstitutions = { raw: 1 }; })), []);

  const targets = flagged(summaryWith((r) => { r.financialData.targetLowPrice = { raw: 999 }; }));
  assert.equal(targets.length, 1);
  assert.ok(targets[0].includes('analyst targets are out of order') && targets[0].includes('low 999'));
  assert.equal(flagged(summaryWith((r) => { r.financialData.targetMeanPrice = { raw: 99999 }; })).length, 1);
  assert.equal(flagged(summaryWith((r) => { r.financialData.targetMedianPrice = { raw: 0.01 }; })).length, 1);
  assert.equal(flagged(summaryWith((r) => {
    delete r.financialData.targetMeanPrice; delete r.financialData.targetMedianPrice;
    r.financialData.targetLowPrice = { raw: 999 };
  })).length, 1);
  // One analyst: every target is the same figure, which is in order.
  assert.deepEqual(flagged(summaryWith((r) => {
    for (const key of ['targetLowPrice', 'targetMeanPrice', 'targetMedianPrice', 'targetHighPrice']) r.financialData[key] = { raw: 33 };
  })), []);
});
