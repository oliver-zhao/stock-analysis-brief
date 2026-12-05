// Each skill is installed by copying its own folder, so market.mjs carries its
// own copy of the fetching, parsing and indicator functions of stock.mjs.
// These tests run both copies on the same inputs and require the same results.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as market from '../skills/market-close-brief/scripts/market.mjs';
import * as stock from '../skills/stock-analysis-brief/scripts/stock.mjs';

const text = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const chartJson = JSON.parse(text('synthetic-chart.json'));
const marketJson = JSON.parse(text('synthetic-market.json'));
const australianJson = JSON.parse(text('synthetic-market-au.json'));
const bars = stock.parseChart(chartJson).bars;
const lastTimestamp = chartJson.chart.result[0].timestamp.at(-1);
const close = bars.map((b) => b.close), high = bars.map((b) => b.high), low = bars.map((b) => b.low);

// Functions that must behave the same in both scripts, each with the inputs
// they are compared on.
const SAME = {
  sma: [[close, 20], [close, 1], [[1, 2], 3], [[null, null, 2, 4, 6], 2], [[], 5]],
  ema: [[close, 20], [close, 50], [close, 200], [close.slice(0, 19), 20], [[null, 1, 2, 3, 4], 3], [[], 3]],
  rma: [[close, 14], [high, 3], [[1, 2], 3]],
  rollingMax: [[high, 20], [high, 1], [[3, 1, 4, 1, 5], 2], [[1], 5]],
  rollingMin: [[low, 20], [[3, 1, 4, 1, 5], 2]],
  rsi: [[close, 14], [close, 5], [close.slice(0, 14), 14], [new Array(20).fill(10), 14], [Array.from({ length: 20 }, (_, i) => i), 14], [Array.from({ length: 20 }, (_, i) => -i), 14]],
  emaTrend: [[4, 3, 2, 1], [1, 2, 3, 4], [4, 2, 3, 1], [1, 3, 2, 4], [2, 1, 3, 2.5], [2, 2, 2, 2], [1, null, 2, 3], [1, 2, 3, null]],
  rsiZone: [...[0, 29.99, 30, 39.99, 40, 59.99, 60, 69.99, 70, 100].map((x) => [x]), [null]],
  volumeSignal: [...[0, 0.79, 0.8, 1.49, 1.5, 1.99, 2, 9].map((x) => [x]), [null]],
  buildLevels: [
    [100, [{ value: 95, source: 'a' }, { value: 95.001, source: 'b' }, { value: 90, source: 'c' }, { value: 105, source: 'd' }, { value: null, source: 'e' }, { value: 100, source: 'f' }], 'support'],
    [100, [{ value: 95, source: 'a' }, { value: 110, source: 'b' }, { value: 105, source: 'c' }, { value: 105.004, source: 'd' }, { value: NaN, source: 'e' }, { value: 100, source: 'f' }], 'resistance'],
    [close.at(-1), [20, 50, 200].map((n) => ({ value: stock.ema(close, n).at(-1), source: `ema${n}` })), 'support'],
  ],
  parseChart: [
    [chartJson],
    ...Object.values(marketJson.charts).map((json) => [json]),
    // Bars stamped on the previous UTC day, the latest day as an empty row and a row at the quote's time.
    ...Object.values(australianJson.charts).map((json) => [json]),
    [withLastClose(null, { regularMarketPrice: 123.45 })], // empty close filled from the same day's quote
    [withLastClose(null, { regularMarketPrice: 123.45, regularMarketTime: 1 })], // quote from another day: not used
    [withLastClose(null, { regularMarketPrice: 123.45, regularMarketTime: lastTimestamp + 86400 })], // quote from the day after: not used
    [withLastClose(null, { regularMarketPrice: 123.45, regularMarketTime: lastTimestamp - 60 })], // same day, but older than the bar: not used
    [withLastClose(null, { regularMarketPrice: 123.45, regularMarketTime: lastTimestamp + 60 })],
    [withLastClose(null, { regularMarketPrice: null })],
    [{ chart: { result: [{ meta: { symbol: 'X' } }], error: null } }],
  ],
};

function withLastClose(value, meta) {
  const json = structuredClone(chartJson);
  const result = json.chart.result[0];
  result.indicators.quote[0].close[result.timestamp.length - 1] = value;
  Object.assign(result.meta, meta);
  return json;
}

// Present in both scripts under one name, but not meant to match: each has
// its own command line, its own run, and fetchNews takes a market code in
// one and a region string in the other.
const DIFFERENT_BY_DESIGN = ['parseArgs', 'run', 'fetchNews'];
// Compared by their own tests below, because they need a scripted fetch.
const COMPARED_BELOW = ['request', 'getJson', 'fetchDailyChart', 'parseNews'];

test('every function the two scripts share by name is accounted for', () => {
  const functions = (module) => Object.keys(module).filter((name) => typeof module[name] === 'function' && name !== 'BriefError');
  const shared = functions(market).filter((name) => functions(stock).includes(name)).sort();
  assert.deepEqual(shared, [...Object.keys(SAME), ...COMPARED_BELOW, ...DIFFERENT_BY_DESIGN].sort());
});

for (const [name, cases] of Object.entries(SAME)) {
  test(`${name} gives the same result in both scripts`, () => {
    assert.ok(cases.length >= 2);
    let informative = 0;
    for (const args of cases) {
      const expected = stock[name](...structuredClone(args));
      const actual = market[name](...structuredClone(args));
      assert.deepEqual(actual, expected, `${name}(${JSON.stringify(args).slice(0, 80)})`);
      if (JSON.stringify(expected).replace(/null|[\[\]{},]/g, '').length > 0) informative++;
    }
    assert.ok(informative >= 2, `${name}: at least two cases must give a result that is not empty`);
  });
}

test('parseChart rejects the same malformed answers in both scripts', () => {
  const bad = [
    { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } },
    { chart: { result: null, error: { code: 'Internal', description: 'boom' } } },
    { chart: { result: [] } },
    {},
    null,
  ];
  for (const json of bad) {
    const outcome = (module) => { try { module.parseChart(json); return 'no error'; } catch (e) { return `${e.name}:${e.code}:${e.message}`; } };
    assert.notEqual(outcome(stock), 'no error');
    assert.equal(outcome(market), outcome(stock));
  }
});

test('parseNews gives the same headlines in both scripts', () => {
  const now = 1745040000;
  const stamp = (hoursAgo) => new Date((now - hoursAgo * 3600) * 1000).toUTCString();
  const fill = (xml) => xml.replace(/__D(\d)__/g, (_, n) => stamp(Number(n) * 17));
  for (const xml of [fill(text('synthetic-news.xml')), fill(text('synthetic-market-news.xml')), '<rss></rss>', '', '<html></html>']) {
    for (const gmtOffsetSeconds of [0, 28800, -18000]) {
      const { caveat: a, ...fromMarket } = market.parseNews(xml, { now, gmtOffsetSeconds });
      const { caveat: b, ...fromStock } = stock.parseNews(xml, { now, gmtOffsetSeconds });
      assert.deepEqual(fromMarket, fromStock);
      assert.equal(typeof a, 'string');
      assert.notEqual(a, b, 'only the caveat differs: one feed is a stock\'s, the other an index\'s');
    }
  }
  assert.equal(market.parseNews(fill(text('synthetic-news.xml')), { now }).count, 4);
});

// One scripted conversation with the data source, played to both scripts.
function scripted(steps) {
  const calls = [], waits = [];
  let i = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers, hasTimeout: init.signal instanceof AbortSignal });
    const step = steps[Math.min(i++, steps.length - 1)];
    if (step instanceof Error) throw step;
    return { status: step.status, ok: step.status >= 200 && step.status < 300, json: async () => step.body, text: async () => JSON.stringify(step.body) };
  };
  return { fetchImpl, sleep: async (ms) => { waits.push(ms); }, calls, waits };
}
const answer = (status, body = { fine: true }) => ({ status, body });
const CONVERSATIONS = {
  'first try answers': [answer(200)],
  'two failures then an answer': [answer(503), new Error('socket hang up'), answer(200)],
  'rate limited throughout': [answer(429)],
  'refused throughout': [answer(403)],
  'not found': [answer(404)],
  'unreachable throughout': [new Error('getaddrinfo ENOTFOUND')],
  'rate limited then not found': [answer(429), answer(404)],
};

for (const [label, steps] of Object.entries(CONVERSATIONS)) {
  test(`getJson and fetchDailyChart behave the same in both scripts when ${label}`, async () => {
    const outcome = async (module, call) => {
      const { fetchImpl, sleep, calls, waits } = scripted(steps);
      let result;
      try {
        result = { value: await call(module, { fetchImpl, sleep }) };
      } catch (error) {
        result = { error: `${error.name}:${error.code}:${error.message}` };
      }
      return { result, calls, waits };
    };
    for (const call of [(m, options) => m.getJson('/v8/some/path?x=1', options), (m, options) => m.fetchDailyChart('^GSPC', options), (m, options) => m.fetchDailyChart('BHP.AX', { ...options, attempts: 2 })]) {
      const fromStock = await outcome(stock, call), fromMarket = await outcome(market, call);
      // The fall-back user agent of the third try names the skill, so that one header may differ.
      const comparable = ({ result, calls, waits }) => ({ result, waits, calls: calls.map((c, i) => ({ ...c, headers: i < 2 ? c.headers : { ...c.headers, 'User-Agent': null } })) });
      assert.deepEqual(comparable(fromMarket), comparable(fromStock));
      assert.ok(fromStock.calls.length >= 1 && fromStock.calls.every((c) => c.hasTimeout));
      assert.ok(fromStock.calls[0].url.startsWith('https://query1.finance.yahoo.com/v8/'));
    }
  });
}

test('request passes other statuses to the reader when asked to, in both scripts', async () => {
  for (const module of [stock, market]) {
    const { fetchImpl, sleep, calls } = scripted([answer(404, 'gone'), answer(200)]);
    const seen = await module.request(() => 'https://query1.finance.yahoo.com/x', { fetchImpl, sleep, anyStatus: true, read: async (response) => response.status });
    assert.equal(seen, 404);
    assert.equal(calls.length, 1);
    const failing = scripted([answer(200)]);
    await assert.rejects(module.request(() => 'https://query1.finance.yahoo.com/x', { ...failing, attempts: 2, read: async () => { throw new Error('unreadable'); } }),
      (e) => e.code === 'network' && e.message === 'query1.finance.yahoo.com returned something unexpected: unreadable');
    assert.equal(failing.calls.length, 2);
  }
});

test('both scripts fail with the same kind of error', () => {
  for (const module of [stock, market]) {
    const error = new module.BriefError('network', 'x');
    assert.ok(error instanceof Error);
    assert.deepEqual([error.name, error.code, error.message], ['BriefError', 'network', 'x']);
  }
  // The exit codes agree wherever both scripts have the failure. Two differences
  // are intended: only the stock script can be asked for an unsupported market,
  // and only the market script checks that the runtime has fetch (exit 6). The
  // stock script is a published skill and gets that check separately.
  const shared = Object.keys(market.EXIT_CODES).filter((code) => code in stock.EXIT_CODES);
  assert.deepEqual(shared, ['usage', 'not_found', 'network', 'rate_limited', 'auth', 'insufficient_data']);
  for (const code of shared) assert.equal(stock.EXIT_CODES[code], market.EXIT_CODES[code], code);
  assert.deepEqual(Object.keys(market.EXIT_CODES).filter((code) => !(code in stock.EXIT_CODES)), ['runtime']);
  assert.deepEqual(Object.keys(stock.EXIT_CODES).filter((code) => !(code in market.EXIT_CODES)), ['unsupported']);
  assert.ok(!Object.values(stock.EXIT_CODES).includes(market.EXIT_CODES.runtime));
});
