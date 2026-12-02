// End-to-end runs of the script against scripted answers from the data
// source. The answers are synthetic: they have the shape of the real ones but
// describe a made-up company.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import * as stock from '../skills/stock-analysis-brief/scripts/stock.mjs';

const text = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const chartJson = JSON.parse(text('synthetic-chart.json'));
const summaryJson = JSON.parse(text('synthetic-summary.json'));
const chart = stock.parseChart(chartJson);
const lastBar = chart.bars.at(-1);
const NOW = lastBar.t + 30000;

const HOUR = 3600;
const pubDate = (hoursAgo) => new Date((NOW - hoursAgo * HOUR) * 1000).toUTCString();
const newsXml = text('synthetic-news.xml')
  .replaceAll('__D1__', pubDate(2)).replaceAll('__D2__', pubDate(30)).replaceAll('__D3__', pubDate(1))
  .replaceAll('__D4__', pubDate(200)).replaceAll('__D5__', pubDate(50));
const EMPTY_FEED = '<?xml version="1.0"?><rss version="2.0"><channel><title>Test feed</title></channel></rss>';

function respond(status, body, { cookies = [] } = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { getSetCookie: () => cookies, get: (name) => (name.toLowerCase() === 'set-cookie' && cookies.length ? cookies.join(', ') : null) },
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

const COOKIE = 'A3=d=synthetic&S=cookie; Expires=Thu, 2 Dec 2027 07:08:30 GMT; Max-Age=31557600; Domain=.example; Path=/; Secure; HttpOnly';
const HEALTHY = {
  chart: respond(200, chartJson),
  cookie: respond(404, 'not found', { cookies: [COOKIE] }),
  crumb: respond(200, 'cr/umb+1'),
  summary: respond(200, summaryJson),
  news: respond(200, newsXml),
};

function routeOf(url) {
  const { host, pathname } = new URL(url);
  if (host === 'fc.yahoo.com') return 'cookie';
  if (host === 'feeds.finance.yahoo.com') return 'news';
  if (pathname.startsWith('/v8/finance/chart/')) return 'chart';
  if (pathname === '/v1/test/getcrumb') return 'crumb';
  if (pathname.startsWith('/v10/finance/quoteSummary/')) return 'summary';
  throw new Error(`unexpected request to ${url}`);
}

/**
 * Run the script with each endpoint answering as scripted. An override is one
 * answer (repeated for every try), a list of answers (the last one repeats),
 * or an Error to simulate a network failure.
 */
async function replay(argv, overrides = {}, { sleep = async () => {} } = {}) {
  const script = { ...HEALTHY, ...overrides };
  const calls = [];
  const fetchImpl = async (url, init) => {
    const route = routeOf(url);
    const seen = calls.filter((c) => c.route === route).length;
    calls.push({ route, url, cookie: init.headers.Cookie ?? null });
    const steps = Array.isArray(script[route]) ? script[route] : [script[route]];
    const step = steps[Math.min(seen, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step;
  };
  const count = (route) => calls.filter((c) => c.route === route).length;
  let result = null, error = null;
  try {
    result = await stock.run(argv, { fetchImpl, sleep, now: NOW });
  } catch (caught) {
    error = caught;
  }
  return { brief: result?.brief ?? null, error, calls, count };
}

const technicalOnly = stock.buildBrief({ input: 'SYNTH', symbol: 'SYNTH', market: 'us', market_source: 'default_us' }, chart, { now: NOW });
/** The technical part of a data pack must not depend on how the optional sections fared. */
function assertTechnicalIntact(brief) {
  for (const key of ['resolved', 'quote', 'indicators', 'signals', 'levels', 'technical_score']) {
    assert.deepEqual(brief[key], technicalOnly[key], key);
  }
  assert.deepEqual(brief.data_quality.sections.technical, { status: 'ok' });
}

// ── 1. Everything answers ────────────────────────────────────────────────────

test('replay: normal run fills every section in five requests', async () => {
  const { brief, error, calls, count } = await replay(['SYNTH']);
  assert.equal(error, null);
  assert.deepEqual(calls.map((c) => c.route).sort(), ['chart', 'cookie', 'crumb', 'news', 'summary']);
  assert.ok(calls.length <= 6, 'the request budget is six per analysis');
  assert.equal(count('chart'), 1);
  assertTechnicalIntact(brief);
  assert.deepEqual(brief.data_quality.sections, { technical: { status: 'ok' }, fundamentals: { status: 'ok' }, news: { status: 'ok' } });
  assert.deepEqual(brief.data_quality.missing, []);
  assert.equal(brief.profile.sector, 'Technology');
  assert.equal(brief.fundamentals.valuation.trailing_pe, 20.46);
  assert.equal(brief.analyst.recommendation, 'buy');
  assert.equal(brief.news.count, 4);
});

test('replay: the session cookie and token are passed on, and only where they belong', async () => {
  const { calls } = await replay(['SYNTH']);
  const by = Object.fromEntries(calls.map((c) => [c.route, c]));
  assert.equal(by.cookie.url, 'https://fc.yahoo.com/');
  assert.equal(by.cookie.cookie, null);
  assert.equal(by.crumb.cookie, 'A3=d=synthetic&S=cookie');
  assert.equal(by.summary.cookie, 'A3=d=synthetic&S=cookie');
  assert.equal(by.summary.url, 'https://query2.finance.yahoo.com/v10/finance/quoteSummary/SYNTH?modules=price,summaryDetail,defaultKeyStatistics,financialData,assetProfile&crumb=cr%2Fumb%2B1');
  assert.equal(by.chart.cookie, null);
  assert.equal(by.news.cookie, null);
  assert.equal(by.news.url, 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=SYNTH&region=US&lang=en-US');
});

test('replay: the news feed is asked for the resolved symbol in its market\'s region', async () => {
  const urlFor = async (argv) => (await replay(argv)).calls.find((c) => c.route === 'news').url;
  assert.equal(await urlFor(['BHP', '-m', 'au']), 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=BHP.AX&region=AU&lang=en-AU');
  assert.equal(await urlFor(['700']), 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=0700.HK&region=HK&lang=en-HK');
  assert.equal(await urlFor(['600519']), 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=600519.SS&region=US&lang=en-US');
});

test('replay: analyst targets are compared with the latest price', async () => {
  const { brief } = await replay(['SYNTH']);
  const versus = (target) => Number(((target / lastBar.close - 1) * 100).toFixed(2));
  assert.deepEqual(brief.analyst, {
    analyst_count: 12, recommendation: 'buy', recommendation_mean: 2.12,
    target_mean: 120.25, target_median: 118, target_high: 150, target_low: 80,
    target_mean_vs_price_pct: versus(120.25), target_high_vs_price_pct: versus(150), target_low_vs_price_pct: versus(80),
  });
});

test('replay: a section that was switched off is not fetched', async () => {
  const noNews = await replay(['SYNTH', '--no-news']);
  assert.equal(noNews.count('news'), 0);
  assert.equal(noNews.brief.news, null);
  assert.deepEqual(noNews.brief.data_quality.sections.news, { status: 'not_requested' });
  assert.equal(noNews.brief.data_quality.sections.fundamentals.status, 'ok');

  const noFundamentals = await replay(['SYNTH', '--no-fundamentals']);
  assert.deepEqual(noFundamentals.calls.map((c) => c.route).sort(), ['chart', 'news']);
  assert.equal(noFundamentals.brief.fundamentals, null);
  assert.deepEqual(noFundamentals.brief.data_quality.sections.fundamentals, { status: 'not_requested' });
  assert.deepEqual(noFundamentals.brief.data_quality.missing, []);
});

// ── 2. Fundamentals unavailable ──────────────────────────────────────────────

const fundamentalFailures = [
  ['no session cookie is issued', { cookie: respond(404, 'not found') }, 'auth', { cookie: 2, crumb: 0, summary: 0 }],
  ['the cookie host is unreachable', { cookie: new Error('connect ETIMEDOUT') }, 'network', { cookie: 2, crumb: 0, summary: 0 }],
  ['the session token is refused', { crumb: respond(401, { finance: { error: { code: 'Unauthorized', description: 'Invalid Cookie' } } }) }, 'auth', { cookie: 1, crumb: 2, summary: 0 }],
  ['the session token comes back as a web page', { crumb: respond(200, '<html><body>Consent</body></html>') }, 'auth', { cookie: 1, crumb: 2, summary: 0 }],
  ['the summary refuses the token', { summary: respond(401, { finance: { error: { code: 'Unauthorized', description: 'Invalid Crumb' } } }) }, 'auth', { cookie: 1, crumb: 1, summary: 2 }],
  ['the summary has a server error', { summary: respond(500, 'oops') }, 'network', { cookie: 1, crumb: 1, summary: 2 }],
  ['the summary does not know the symbol', { summary: respond(404, { quoteSummary: { result: null, error: { code: 'Not Found', description: 'Quote not found for symbol: SYNTH' } } }) }, 'not_found', { cookie: 1, crumb: 1, summary: 1 }],
  ['the summary is rate limited', { summary: respond(429, 'Too Many Requests') }, 'rate_limited', { cookie: 1, crumb: 1, summary: 2 }],
  ['the summary is not JSON', { summary: respond(200, '<html>') }, 'network', { cookie: 1, crumb: 1, summary: 2 }],
  ['the summary has no result', { summary: respond(200, { quoteSummary: { result: [], error: null } }) }, 'network', { cookie: 1, crumb: 1, summary: 1 }],
];

for (const [label, overrides, code, requests] of fundamentalFailures) {
  test(`replay: fundamentals missing because ${label}`, async () => {
    const { brief, error, count } = await replay(['SYNTH'], overrides);
    assert.equal(error, null, 'the run must still succeed');
    assertTechnicalIntact(brief);
    assert.equal(brief.profile, null);
    assert.equal(brief.fundamentals, null);
    assert.equal(brief.analyst, null);
    const section = brief.data_quality.sections.fundamentals;
    assert.equal(section.status, 'unavailable');
    assert.equal(section.reason_code, code);
    assert.ok(section.reason.length > 10);
    assert.equal(brief.data_quality.sections.news.status, 'ok');
    assert.equal(brief.news.count, 4);
    assert.deepEqual({ cookie: count('cookie'), crumb: count('crumb'), summary: count('summary') }, requests);
    assert.equal(count('chart'), 1);
    assert.equal(count('news'), 1);
  });
}

test('replay: fundamentals recover when a first try fails', async () => {
  const { brief, count } = await replay(['SYNTH'], {
    crumb: [new Error('socket hang up'), respond(200, 'crumb2')],
    summary: [respond(503, 'busy'), respond(200, summaryJson)],
  });
  assert.equal(brief.data_quality.sections.fundamentals.status, 'ok');
  assert.equal(brief.fundamentals.market_cap, 5000000000);
  assert.deepEqual([count('cookie'), count('crumb'), count('summary')], [1, 2, 2]);
});

// ── 3. News unavailable ──────────────────────────────────────────────────────

const newsFailures = [
  ['the feed has a server error', respond(503, 'busy'), 'network', 2],
  ['the feed host is unreachable', new Error('getaddrinfo ENOTFOUND'), 'network', 2],
  ['the feed is rate limited', respond(429, 'Too Many Requests'), 'rate_limited', 2],
  ['the feed answers with a web page', respond(200, '<html><body>Sorry</body></html>'), 'network', 2],
  ['the feed is gone', respond(404, 'gone'), 'not_found', 1],
];

for (const [label, answer, code, requests] of newsFailures) {
  test(`replay: news missing because ${label}`, async () => {
    const { brief, error, count } = await replay(['SYNTH'], { news: answer });
    assert.equal(error, null, 'the run must still succeed');
    assertTechnicalIntact(brief);
    assert.equal(brief.news, null);
    const section = brief.data_quality.sections.news;
    assert.equal(section.status, 'unavailable');
    assert.equal(section.reason_code, code);
    assert.equal(count('news'), requests);
    assert.equal(brief.data_quality.sections.fundamentals.status, 'ok');
    assert.equal(brief.fundamentals.valuation.trailing_pe, 20.46);
  });
}

test('replay: a feed without headlines is "empty", not a failure', async () => {
  const { brief, count } = await replay(['SYNTH'], { news: respond(200, EMPTY_FEED) });
  assert.equal(count('news'), 1);
  assert.equal(brief.news.count, 0);
  assert.deepEqual(brief.news.items, []);
  assert.equal(brief.data_quality.sections.news.status, 'empty');
});

test('replay: both optional sections failing still yields the technical data pack', async () => {
  const { brief, error } = await replay(['SYNTH'], { cookie: respond(429, ''), news: new Error('offline') });
  assert.equal(error, null);
  assertTechnicalIntact(brief);
  assert.equal(brief.data_quality.sections.fundamentals.reason_code, 'rate_limited');
  assert.equal(brief.data_quality.sections.news.reason_code, 'network');
  assert.deepEqual([brief.profile, brief.fundamentals, brief.analyst, brief.news], [null, null, null, null]);
});

test('replay: an unexpected error inside an optional section is reported, not fatal', async () => {
  // The pause before a retry blows up with something that is not one of the script's own errors.
  const sleep = async () => { throw new TypeError('boom'); };
  const { brief, error } = await replay(['SYNTH'], { crumb: respond(503, 'busy') }, { sleep });
  assert.equal(error, null);
  assertTechnicalIntact(brief);
  assert.deepEqual(brief.data_quality.sections.fundamentals, { status: 'unavailable', reason_code: 'internal', reason: 'Unexpected error: boom' });
  assert.equal(brief.data_quality.sections.news.status, 'ok');
});

test('replay: the most requests one analysis can make is eleven', async () => {
  // Every step fails until its last permitted try.
  const busy = respond(503, 'busy');
  const { brief, calls, count } = await replay(['SYNTH'], {
    chart: [busy, busy, HEALTHY.chart],
    cookie: [busy, HEALTHY.cookie],
    crumb: [busy, HEALTHY.crumb],
    summary: [busy, busy],
    news: [busy, busy],
  });
  assert.deepEqual({ chart: count('chart'), cookie: count('cookie'), crumb: count('crumb'), summary: count('summary'), news: count('news') },
    { chart: 3, cookie: 2, crumb: 2, summary: 2, news: 2 });
  assert.equal(calls.length, 11);
  assertTechnicalIntact(brief);
});

// ── 4. Rate limited on the price history ─────────────────────────────────────

test('replay: a rate-limited price history fails the run and asks for nothing else', async () => {
  const { brief, error, calls } = await replay(['SYNTH'], { chart: respond(429, 'Too Many Requests') });
  assert.equal(brief, null);
  assert.ok(error instanceof stock.BriefError);
  assert.equal(error.code, 'rate_limited');
  assert.deepEqual(calls.map((c) => c.route), ['chart', 'chart', 'chart']);
});

test('replay: a price history that is rate limited once recovers', async () => {
  const { brief, count } = await replay(['SYNTH'], { chart: [respond(429, ''), respond(200, chartJson)] });
  assert.equal(count('chart'), 2);
  assertTechnicalIntact(brief);
  assert.equal(brief.data_quality.sections.fundamentals.status, 'ok');
});

// ── 5. Unknown symbol ────────────────────────────────────────────────────────

test('replay: an unknown symbol fails after one request', async () => {
  const notFound = { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } };
  const { brief, error, calls } = await replay(['ZZZZ'], { chart: respond(404, notFound) });
  assert.equal(brief, null);
  assert.equal(error.code, 'not_found');
  assert.ok(error.message.includes('ZZZZ'));
  assert.deepEqual(calls.map((c) => c.route), ['chart']);
});

test('replay: too little price history fails before the optional sections are fetched', async () => {
  const short = structuredClone(chartJson);
  const result = short.chart.result[0];
  result.timestamp = result.timestamp.slice(-30);
  for (const key of Object.keys(result.indicators.quote[0])) result.indicators.quote[0][key] = result.indicators.quote[0][key].slice(-30);
  const { error, calls } = await replay(['SYNTH'], { chart: respond(200, short) });
  assert.equal(error.code, 'insufficient_data');
  assert.deepEqual(calls.map((c) => c.route), ['chart']);
});

// ── Fundamentals parsing ─────────────────────────────────────────────────────

test('parseFundamentals maps the summary to plain numbers with explicit units', () => {
  const parsed = stock.parseFundamentals(summaryJson.quoteSummary.result[0]);
  assert.deepEqual(parsed.profile, {
    sector: 'Technology', industry: 'Test Equipment', country: 'Testland', employees: 1234, website: 'https://synthetic.example',
    summary: 'Synthetic Test Company makes made-up products for unit tests. Nothing in this file describes a real company.',
  });
  assert.deepEqual(parsed.fundamentals, {
    currency: 'USD',
    financial_currency: 'USD',
    market_cap: 5000000000,
    enterprise_value: 5400000000,
    valuation: {
      trailing_pe: 20.46, forward_pe: 18.2, peg_ratio: null, price_to_book: 3.92, price_to_sales: 2.5,
      ev_to_ebitda: 12.35, ev_to_revenue: 2.7, trailing_eps: 4.89, forward_eps: 5.5, book_value_per_share: 25.5,
    },
    profitability: { gross_margin_pct: 45.67, operating_margin_pct: 20, profit_margin_pct: 12.26, return_on_equity_pct: 19.23, return_on_assets_pct: 8.1 },
    growth: { revenue_growth_yoy_pct: 11.7, earnings_growth_yoy_pct: -5.2 },
    financial_health: {
      total_revenue: 2000000000, ebitda: 437000000, free_cash_flow: 150000000, operating_cash_flow: 300000000,
      total_cash: 800000000, total_debt: 1200000000, debt_to_equity_pct: 94.12, current_ratio: 1.46, quick_ratio: 0.95,
    },
    dividend: { rate: 1.2, yield_pct: 1.25, payout_ratio_pct: 30, ex_dividend_date: '2024-06-01' },
    ownership: {
      shares_outstanding: 50000000, float_shares: 45000000, held_by_insiders_pct: 5, held_by_institutions_pct: 60,
      short_pct_of_float: 2.1, beta: 1.23,
    },
    reporting: { most_recent_quarter: '2024-03-31', last_fiscal_year_end: '2023-12-31' },
  });
  assert.deepEqual(parsed.analyst, {
    analyst_count: 12, recommendation: 'buy', recommendation_mean: 2.12, target_mean: 120.25, target_median: 118, target_high: 150, target_low: 80,
  });
});

test('parseFundamentals: what the source does not give is null, never a guess', () => {
  const walk = (value, path) => {
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
    else assert.equal(value, null, path);
  };
  for (const empty of [{}, { price: {}, summaryDetail: {}, defaultKeyStatistics: {}, financialData: {}, assetProfile: {} }, null]) {
    const parsed = stock.parseFundamentals(empty);
    walk(parsed.profile, 'profile');
    walk(parsed.fundamentals, 'fundamentals');
    assert.equal(parsed.analyst, null);
  }
});

test('parseFundamentals accepts bare values, and ignores empty or non-numeric ones', () => {
  const parsed = stock.parseFundamentals({
    summaryDetail: { trailingPE: 15.5, forwardPE: {}, beta: { raw: 'Infinity', fmt: '∞' }, dividendYield: { fmt: '1%' }, marketCap: { raw: 100 } },
    defaultKeyStatistics: { forwardPE: { raw: 14 }, beta: { raw: 0.9 } },
    assetProfile: { sector: '  ', industry: 42 },
  });
  assert.equal(parsed.fundamentals.valuation.trailing_pe, 15.5);
  assert.equal(parsed.fundamentals.valuation.forward_pe, 14); // falls back to the second place the source keeps it
  assert.equal(parsed.fundamentals.ownership.beta, 0.9);
  assert.equal(parsed.fundamentals.dividend.yield_pct, null);
  assert.equal(parsed.fundamentals.market_cap, 100);
  assert.equal(parsed.profile.sector, null);
  assert.equal(parsed.profile.industry, null);
});

test('parseFundamentals: analyst block only when someone covers the stock', () => {
  const analyst = (financialData) => stock.parseFundamentals({ financialData }).analyst;
  assert.equal(analyst({ recommendationKey: 'none', numberOfAnalystOpinions: { raw: 0 } }), null);
  assert.equal(analyst({ recommendationKey: 'none' }), null);
  assert.equal(analyst({ recommendationKey: 'none', numberOfAnalystOpinions: { raw: 3 } }).recommendation, null);
  assert.equal(analyst({ recommendationKey: 'hold', numberOfAnalystOpinions: { raw: 3 } }).recommendation, 'hold');
  assert.equal(analyst({ targetMeanPrice: { raw: 10 } }).analyst_count, null);
});

test('parseFundamentals shortens a long business summary', () => {
  const long = 'word '.repeat(400).trim();
  const { summary } = stock.parseFundamentals({ assetProfile: { longBusinessSummary: long } }).profile;
  assert.equal(summary.length <= 600, true);
  assert.ok(summary.endsWith('…'));
  assert.ok(long.startsWith(summary.slice(0, -1)));
});

test('the data pack notes missing analyst coverage and a reporting currency that differs from the trading one', async () => {
  const altered = structuredClone(summaryJson);
  const financialData = altered.quoteSummary.result[0].financialData;
  financialData.financialCurrency = 'CNY';
  for (const key of ['targetHighPrice', 'targetLowPrice', 'targetMeanPrice', 'targetMedianPrice', 'recommendationMean', 'numberOfAnalystOpinions']) delete financialData[key];
  financialData.recommendationKey = 'none';
  const { brief } = await replay(['SYNTH'], { summary: respond(200, altered) });
  assert.equal(brief.analyst, null);
  assert.deepEqual(brief.data_quality.missing, [{ field: 'analyst', reason: 'the data source lists no analyst coverage for this symbol' }]);
  assert.ok(brief.data_quality.notes.some((n) => n.includes('trade in USD') && n.includes('reports in CNY') && n.includes('price_to_sales')));

  const healthy = await replay(['SYNTH']);
  assert.ok(!healthy.brief.data_quality.notes.some((n) => n.includes('reports in')));
});

test('the data pack says so when the source has no valuation or profitability figures', async () => {
  const bare = { quoteSummary: { result: [{ price: { currency: 'USD' }, assetProfile: {} }], error: null } };
  const { brief } = await replay(['SYNTH'], { summary: respond(200, bare) });
  assert.equal(brief.data_quality.sections.fundamentals.status, 'ok');
  assert.ok(brief.data_quality.notes.some((n) => n.includes('no valuation or profitability figures')));
  assert.ok(!(await replay(['SYNTH'])).brief.data_quality.notes.some((n) => n.includes('no valuation or profitability figures')));
});

// ── Cookies ──────────────────────────────────────────────────────────────────

test('cookiePairs reads cookies from either form of the header', () => {
  const second = 'B=2; Path=/';
  assert.deepEqual(stock.cookiePairs({ getSetCookie: () => [COOKIE, second] }), ['A3=d=synthetic&S=cookie', 'B=2']);
  // Runtimes without getSetCookie join the headers with commas; dates contain commas too.
  assert.deepEqual(stock.cookiePairs({ get: () => `${COOKIE}, ${second}` }), ['A3=d=synthetic&S=cookie', 'B=2']);
  assert.deepEqual(stock.cookiePairs({ getSetCookie: () => [], get: () => null }), []);
  assert.deepEqual(stock.cookiePairs(undefined), []);
});

// ── News parsing ─────────────────────────────────────────────────────────────

test('parseNews: newest first, duplicates and unusable items dropped, text cleaned', () => {
  const news = stock.parseNews(newsXml, { now: NOW, gmtOffsetSeconds: 0 });
  assert.equal(news.count, 4);
  assert.equal(news.count_last_72h, 3);
  assert.equal(typeof news.caveat, 'string');
  assert.deepEqual(news.items.map((i) => [i.title, i.age_hours]), [
    ['Synthetic Test Company\'s quarter <beats> "nothing"', 2],
    ['Made-up target raised for SYNTH & friends', 30],
    ['Headline with a link that is not a web address', 50],
    ['An old made-up headline about test markets', 200],
  ]);
  assert.deepEqual(news.items[0], {
    title: 'Synthetic Test Company\'s quarter <beats> "nothing"',
    publisher: 'news.example',
    published_at: new Date((NOW - 2 * HOUR) * 1000).toISOString(),
    published_local: new Date((NOW - 2 * HOUR) * 1000).toISOString().slice(0, 16).replace('T', ' '),
    age_hours: 2,
    url: 'https://www.news.example/articles/synth-quarter.html?page=2',
    summary: 'Synthetic Test Company said its made-up quarter was fine & dandy.',
  });
  assert.equal(news.items[1].summary, 'Analysts at Nobody & Co raised their made-up target.');
  assert.equal(news.items[1].publisher, 'wire.example');
  // Not a web link: no URL is passed on. The description repeats the title: no summary.
  assert.deepEqual([news.items[2].url, news.items[2].publisher, news.items[2].summary], [null, null, null]);
});

test('parseNews gives local time at the exchange', () => {
  const item = `<rss><channel><item><title>T</title><pubDate>Tue, 02 Jan 2024 20:30:00 +0000</pubDate></item></channel></rss>`;
  const at = (gmtOffsetSeconds) => stock.parseNews(item, { now: 1704300000, gmtOffsetSeconds }).items[0];
  assert.equal(at(0).published_at, '2024-01-02T20:30:00.000Z');
  assert.equal(at(28800).published_local, '2024-01-03 04:30'); // UTC+8
  assert.equal(at(-18000).published_local, '2024-01-02 15:30'); // UTC-5
});

test('parseNews keeps at most ten headlines and cuts long summaries', () => {
  const items = Array.from({ length: 14 }, (_, i) => `<item><title>Headline ${i}</title><pubDate>${pubDate(i + 1)}</pubDate><description>${'long text '.repeat(60)}</description></item>`);
  const news = stock.parseNews(`<rss><channel>${items.join('')}</channel></rss>`, { now: NOW });
  assert.equal(news.count, 10);
  assert.deepEqual(news.items.map((i) => i.title), Array.from({ length: 10 }, (_, i) => `Headline ${i}`));
  assert.ok(news.items.every((i) => i.summary.length <= 300 && i.summary.endsWith('…')));
});

test('parseNews copes with input that is not a feed', () => {
  for (const input of ['', '<html></html>', EMPTY_FEED, null]) {
    assert.deepEqual(stock.parseNews(input, { now: NOW }).items, []);
  }
});

test('the data pack notes when every headline is older than 72 hours', async () => {
  const stale = `<rss version="2.0"><channel><item><title>Old one</title><pubDate>${pubDate(24 * 9)}</pubDate></item></channel></rss>`;
  const { brief } = await replay(['SYNTH'], { news: respond(200, stale) });
  assert.equal(brief.news.count_last_72h, 0);
  assert.ok(brief.data_quality.notes.some((n) => n.includes('No headline is from the last 72 hours') && n.includes('9 days')));
  assert.ok(!(await replay(['SYNTH'])).brief.data_quality.notes.some((n) => n.includes('72 hours')));
});
