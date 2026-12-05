// market-close-brief: end-to-end runs of the script against scripted answers
// from the data source. The answers are synthetic.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as market from '../skills/market-close-brief/scripts/market.mjs';
import { EMPTY_FEED, fixture, lastBar, NOW, replay, respond, usPack } from './tools/market-fixture.mjs';

const busy = respond(503, 'busy');
const limited = respond(429, 'Too Many Requests');
const sortedRoutes = (calls) => calls.map((c) => c.route).sort();

// What one healthy run asks for, market by market.
const EXPECTED = {
  us: {
    charts: ['^GSPC', '^IXIC', '^DJI', '^RUT'],
    batch: 'XLK,XLF,XLE,XLV,XLY,XLP,XLI,XLB,XLU,XLRE,XLC,^VIX,^TNX,DX-Y.NYB,CL=F,GC=F,HG=F,BTC-USD',
    lists: ['day_gainers', 'day_losers', 'most_actives'],
    count: 50,
    news: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC&region=US&lang=en-US',
  },
  au: {
    charts: ['^AXJO', '^AORD', '^AXSO'],
    batch: '^AXFJ,^AXMJ,^AXEJ,^AXHJ,^AXIJ,^AXDJ,^AXSJ,^AXNJ,^AXUJ,^AXTJ,^AXPJ,^GSPC,^VIX,^TNX,DX-Y.NYB,AUDUSD=X,CL=F,GC=F,HG=F',
    lists: ['day_gainers_au', 'day_losers_au', 'most_actives_au'],
    count: 250,
    news: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EAXJO&region=AU&lang=en-AU',
  },
  hk: {
    charts: ['^HSI', '^HSCE', 'HSTECH.HK'],
    batch: '^HSNF,^HSNP,^HSNU,^HSNC,^GSPC,^VIX,^TNX,DX-Y.NYB,USDHKD=X,USDCNY=X,CL=F,GC=F',
    lists: ['day_gainers_hk', 'day_losers_hk', 'most_actives_hk'],
    count: 50,
    news: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EHSI&region=HK&lang=en-HK',
  },
  cn: {
    charts: ['000001.SS', '399001.SZ', '000300.SS', '399006.SZ', '000688.SS'],
    batch: '512880.SS,512800.SS,512480.SS,512170.SS,512690.SS,159928.SZ,515030.SS,515790.SS,512400.SS,515220.SS,512660.SS,512200.SS,^GSPC,^VIX,^TNX,DX-Y.NYB,USDCNY=X,CL=F,GC=F,HG=F',
    lists: ['most_actives_cn'],
    count: 50,
    news: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=000001.SS&region=US&lang=en-US',
  },
};
const NORMAL_REQUESTS = { us: 9, au: 8, hk: 8, cn: 8 };

// ── 1. Everything answers ────────────────────────────────────────────────────

for (const [code, expected] of Object.entries(EXPECTED)) {
  test(`replay ${code}: a normal run asks for exactly its indices, one batch, its lists and the news`, async () => {
    const { pack, error, calls, mostInFlight } = await replay([code]);
    assert.equal(error, null);
    const urls = calls.map((c) => c.url).sort();
    const wanted = [
      ...expected.charts.map((symbol) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1d`),
      `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${expected.batch.split(',').map(encodeURIComponent).join(',')}&range=3mo&interval=1d`,
      ...expected.lists.map((id) => `https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=${id}&count=${expected.count}`),
      expected.news,
    ].sort();
    assert.deepEqual(urls, wanted);
    assert.equal(calls.length, NORMAL_REQUESTS[code]);
    assert.ok(calls.length <= market.MAX_REQUESTS);
    assert.equal(calls[0].route, `chart:${expected.charts[0]}`, 'the benchmark is fetched first');
    assert.ok(mostInFlight() <= market.MAX_CONCURRENT, `${mostInFlight()} requests were in flight at once`);
    assert.ok(mostInFlight() >= 2, 'the requests after the benchmark run side by side');

    assert.equal(pack.market.code, code);
    assert.equal(pack.market.benchmark, expected.charts[0]);
    assert.deepEqual(pack.indices.map((i) => i.symbol), expected.charts);
    assert.equal(pack.sectors.items.length, market.MARKETS[code].sectors.length);
    assert.deepEqual(pack.cross_asset.items.map((i) => i.symbol), market.MARKETS[code].crossAssets);
    assert.deepEqual(Object.values(pack.data_quality.sections).map((s) => s.status), ['ok', 'ok', 'ok', 'ok', 'ok']);
    assert.equal(pack.news.count, 5);
  });
}

test('replay: the request counts written in the READMEs are the measured ones', async () => {
  const counts = {};
  for (const code of market.MARKET_CODES) counts[code] = (await replay([code])).calls.length;
  assert.deepEqual(counts, NORMAL_REQUESTS);
});

test('replay us: the data pack is the one built from the same answers', async () => {
  const { pack, compact } = await replay(['us']);
  assert.deepEqual(pack, usPack());
  assert.equal(compact, false);
  assert.equal((await replay(['US', '--compact'])).compact, true);
});

test('replay: requests carry no cookie and nothing beyond a user agent and an accept header', async () => {
  const { calls } = await replay(['us']);
  for (const call of calls) {
    assert.deepEqual(Object.keys(call.headers).sort(), ['Accept', 'User-Agent'], call.route);
    assert.equal(call.headers['User-Agent'], 'Mozilla/5.0');
  }
});

test('replay cn: the lists the source does not offer are not asked for', async () => {
  const { pack, count } = await replay(['cn']);
  assert.equal(count('list:'), 1);
  assert.equal(pack.movers.gainers.reason_code, 'not_offered');
  assert.equal(pack.movers.losers.reason_code, 'not_offered');
  assert.equal(pack.movers.actives.status, 'ok');
  assert.deepEqual(pack.movers.actives.items.map((i) => i.symbol), ['600002.SS', '600003.SS', '600005.SS', '600004.SS', '600006.SS']);
  assert.equal(pack.movers.filters.currency, 'CNY');
});

test('replay au: only ASX listings pass, and the iron ore gap is declared', async () => {
  const quotes = structuredClone(fixture.screeners.actives);
  for (const q of quotes.finance.result[0].quotes) {
    q.symbol = q.symbol === 'FAKES' ? 'FAKES.XA' : `${q.symbol}.AX`;
    q.currency = 'AUD';
  }
  const { pack } = await replay(['au'], { 'list:most_actives_au': respond(200, quotes) });
  assert.deepEqual(pack.movers.actives.items.map((i) => i.symbol), ['FAKET.AX', 'FAKEQ.AX', 'FAKEJ.AX', 'FAKEO.AX', 'FAKEA.AX']);
  assert.equal(pack.movers.actives.dropped.other_listing, 1);
  assert.equal(pack.movers.filters.currency, 'AUD');
  assert.ok(pack.data_quality.missing.some((m) => m.field === 'cross_asset.iron_ore'));
});

test('replay: a section that was switched off is not fetched', async () => {
  const noNews = await replay(['us', '--no-news']);
  assert.equal(noNews.count('news'), 0);
  assert.equal(noNews.calls.length, 8);
  assert.equal(noNews.pack.news, null);
  assert.deepEqual(noNews.pack.data_quality.sections.news, { status: 'not_requested' });
  assert.equal(noNews.pack.data_quality.sections.movers.status, 'ok');

  const noMovers = await replay(['us', '--no-movers']);
  assert.equal(noMovers.count('list:'), 0);
  assert.equal(noMovers.calls.length, 6);
  assert.equal(noMovers.pack.movers, null);
  assert.deepEqual(noMovers.pack.data_quality.sections.movers, { status: 'not_requested' });
  assert.equal(noMovers.pack.news.count, 5);

  const neither = await replay(['cn', '--no-movers', '--no-news']);
  assert.deepEqual(sortedRoutes(neither.calls), ['chart:000001.SS', 'chart:000300.SS', 'chart:000688.SS', 'chart:399001.SZ', 'chart:399006.SZ', 'spark']);
});

// ── 2. One part unavailable ──────────────────────────────────────────────────

const intact = usPack();
/** What does not depend on the failed part must be exactly what a healthy run gives. */
function assertRestIntact(pack, except) {
  for (const key of ['market', 'indices', 'benchmark_levels', 'sectors', 'movers', 'cross_asset', 'news']) {
    if (!except.includes(key)) assert.deepEqual(pack[key], intact[key], key);
  }
}

const otherIndexFailures = [
  ['has a server error', busy, 'The data source answered HTTP 503.', 2],
  ['is unreachable', new Error('connect ETIMEDOUT'), 'Could not reach query2.finance.yahoo.com: connect ETIMEDOUT', 2],
  ['is rate limited', limited, 'The data source is rate limiting requests. Try again in a minute.', 2],
  ['is not known to the source', respond(404, { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }), 'The data source has no such symbol.', 1],
  ['comes back as a web page', respond(200, '<html>'), 'The data source returned something that is not JSON.', 2],
];
for (const [label, answer, reason, requests] of otherIndexFailures) {
  test(`replay: an index other than the benchmark that ${label} is left out and reported`, async () => {
    const { pack, error, count } = await replay(['us'], { 'chart:^DJI': answer });
    assert.equal(error, null, 'the run must still succeed');
    assert.equal(count('chart:^DJI'), requests);
    assert.deepEqual(pack.indices.map((i) => i.symbol), ['^GSPC', '^IXIC', '^RUT']);
    assert.deepEqual(pack.data_quality.missing.filter((m) => m.field.startsWith('indices')), [{ field: 'indices[^DJI]', reason: `could not be fetched: ${reason}` }]);
    assert.equal(pack.data_quality.sections.indices.status, 'ok');
    assertRestIntact(pack, ['indices']);
  });
}

const batchFailures = [
  ['has a server error', busy, 'network', 2],
  ['is rate limited', limited, 'rate_limited', 2],
  ['is unreachable', new Error('socket hang up'), 'network', 2],
  ['is refused for asking too much', respond(400, { spark: { result: null, error: { code: 'Bad Request', description: 'Number of symbols needs to be less than or equal to 20' } } }), 'network', 2],
  ['reports an error in an otherwise good answer', respond(200, { spark: { result: null, error: { code: 'Internal', description: 'boom' } } }), 'network', 1],
];
for (const [label, answer, code, requests] of batchFailures) {
  test(`replay: sectors and cross-asset are unavailable when the batch request ${label}`, async () => {
    const { pack, error, count } = await replay(['us'], { spark: answer });
    assert.equal(error, null);
    assert.equal(count('spark'), requests);
    assert.deepEqual([pack.sectors, pack.cross_asset], [null, null]);
    for (const name of ['sectors', 'cross_asset']) {
      assert.equal(pack.data_quality.sections[name].status, 'unavailable');
      assert.equal(pack.data_quality.sections[name].reason_code, code);
      assert.ok(pack.data_quality.sections[name].reason.length > 10);
    }
    assertRestIntact(pack, ['sectors', 'cross_asset']);
  });
}

test('replay: the batch request recovers on its second try', async () => {
  const { pack, count } = await replay(['us'], { spark: [busy, 'healthy'] });
  assert.equal(count('spark'), 2);
  assert.deepEqual(pack, intact);
});

const listFailures = [
  ['is rate limited', limited, 'rate_limited', 2],
  ['has a server error', busy, 'network', 2],
  ['is gone', respond(404, { finance: { result: null, error: { code: 'Not Found', description: 'No screener records found.' } } }), 'not_found', 1],
  ['reports an error in an otherwise good answer', respond(200, { finance: { result: null, error: { code: 'Not Found', description: 'No screener records found.' } } }), 'not_found', 1],
  ['has no quotes', respond(200, { finance: { result: [], error: null } }), 'network', 1],
];
for (const [label, answer, code, requests] of listFailures) {
  test(`replay: one mover list that ${label} is unavailable; the others stand`, async () => {
    const { pack, error, count } = await replay(['us'], { 'list:day_losers': answer });
    assert.equal(error, null);
    assert.equal(count('list:day_losers'), requests);
    assert.equal(pack.movers.losers.status, 'unavailable');
    assert.equal(pack.movers.losers.reason_code, code);
    assert.deepEqual(pack.movers.gainers, intact.movers.gainers);
    assert.deepEqual(pack.movers.actives, intact.movers.actives);
    assert.equal(pack.data_quality.sections.movers.status, 'ok');
    assertRestIntact(pack, ['movers']);
  });
}

test('replay: every mover list failing makes the section unavailable, nothing else', async () => {
  const { pack, error } = await replay(['us'], { 'list:': limited });
  assert.equal(error, null);
  assert.equal(pack.data_quality.sections.movers.status, 'unavailable');
  assert.equal(pack.data_quality.sections.movers.reason_code, 'rate_limited');
  for (const list of ['gainers', 'losers', 'actives']) assert.equal(pack.movers[list].status, 'unavailable');
  assertRestIntact(pack, ['movers']);
});

const newsFailures = [
  ['the feed has a server error', busy, 'network', 2],
  ['the feed host is unreachable', new Error('getaddrinfo ENOTFOUND'), 'network', 2],
  ['the feed is rate limited', limited, 'rate_limited', 2],
  ['the feed answers with a web page', respond(200, '<html><body>Sorry</body></html>'), 'network', 2],
  ['the feed is gone', respond(404, 'gone'), 'not_found', 1],
];
for (const [label, answer, code, requests] of newsFailures) {
  test(`replay: news missing because ${label}`, async () => {
    const { pack, error, count } = await replay(['us'], { news: answer });
    assert.equal(error, null, 'the run must still succeed');
    assert.equal(pack.news, null);
    assert.equal(pack.data_quality.sections.news.status, 'unavailable');
    assert.equal(pack.data_quality.sections.news.reason_code, code);
    assert.equal(count('news'), requests);
    assertRestIntact(pack, ['news']);
  });
}

test('replay: a feed without headlines is "empty", not a failure', async () => {
  const { pack, count } = await replay(['us'], { news: respond(200, EMPTY_FEED) });
  assert.equal(count('news'), 1);
  assert.equal(pack.news.count, 0);
  assert.equal(pack.data_quality.sections.news.status, 'empty');
});

test('replay: an unexpected error inside one part is reported, not fatal', async () => {
  // The pause before a retry blows up with something that is not one of the script's own errors.
  let pauses = 0;
  const sleep = async () => { pauses++; throw new TypeError('boom'); };
  const { pack, error } = await replay(['us'], { news: busy }, { sleep });
  assert.equal(error, null);
  assert.equal(pauses, 1);
  assert.deepEqual(pack.data_quality.sections.news, { status: 'unavailable', reason_code: 'internal', reason: 'Unexpected error: boom' });
  assertRestIntact(pack, ['news']);
});

test('replay hk: an index the source gives a single bar for is reported from its quote', async () => {
  const single = structuredClone(fixture.charts['^RUT']);
  const result = single.chart.result[0];
  result.timestamp = result.timestamp.slice(-1);
  for (const key of Object.keys(result.indicators.quote[0])) result.indicators.quote[0][key] = result.indicators.quote[0][key].slice(-1);
  result.meta.regularMarketChangePercent = -1.384;
  result.meta.currency = null;
  const { pack } = await replay(['hk'], { 'chart:HSTECH.HK': respond(200, single) });
  const tech = pack.indices.find((i) => i.symbol === 'HSTECH.HK');
  assert.deepEqual([tech.close, tech.change_pct, tech.change_basis, tech.currency, tech.bars, tech.previous_close], [458.26, -1.38, 'source_quote', null, 1, null]);
  assert.ok(pack.data_quality.notes.some((n) => n.startsWith('For HSTECH.HK the daily change is the source\'s own quote figure')));
  assert.ok(pack.data_quality.notes.includes(market.MARKETS.hk.sectorNote));
});

// ── 3. The benchmark ─────────────────────────────────────────────────────────

test('replay: a rate-limited benchmark fails the run after three tries and asks for nothing else', async () => {
  const waits = [];
  const { pack, error, calls } = await replay(['us'], { 'chart:^GSPC': limited }, { sleep: async (ms) => { waits.push(ms); } });
  assert.equal(pack, null);
  assert.ok(error instanceof market.BriefError);
  assert.equal(error.code, 'rate_limited');
  assert.equal(market.EXIT_CODES[error.code], 4);
  assert.deepEqual(calls.map((c) => c.route), ['chart:^GSPC', 'chart:^GSPC', 'chart:^GSPC']);
  assert.deepEqual(calls.map((c) => new URL(c.url).host), ['query1.finance.yahoo.com', 'query2.finance.yahoo.com', 'query1.finance.yahoo.com']);
  assert.deepEqual(waits, [500, 1500]);
});

test('replay: a benchmark that is rate limited once recovers', async () => {
  const { pack, count } = await replay(['us'], { 'chart:^GSPC': [limited, 'healthy'] });
  assert.equal(count('chart:^GSPC'), 2);
  assert.deepEqual(pack, intact);
});

test('replay: an unreachable source fails the run with a network error', async () => {
  const { error, calls } = await replay(['hk'], { 'chart:^HSI': new Error('getaddrinfo ENOTFOUND') });
  assert.equal(error.code, 'network');
  assert.equal(market.EXIT_CODES[error.code], 4);
  assert.equal(calls.length, 3);
});

test('replay: a benchmark the source no longer knows fails after one request', async () => {
  const notFound = { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } };
  for (const answer of [respond(404, notFound), respond(200, notFound)]) {
    const { pack, error, calls } = await replay(['au'], { 'chart:^AXJO': answer });
    assert.equal(pack, null);
    assert.equal(error.code, 'not_found');
    assert.ok(error.message.includes('^AXJO'));
    assert.equal(market.EXIT_CODES[error.code], 3);
    assert.deepEqual(calls.map((c) => c.route), ['chart:^AXJO']);
  }
});

test('replay: a benchmark with one daily bar fails before anything else is fetched', async () => {
  const short = structuredClone(fixture.charts['^GSPC']);
  const result = short.chart.result[0];
  result.timestamp = result.timestamp.slice(-1);
  for (const key of Object.keys(result.indicators.quote[0])) result.indicators.quote[0][key] = result.indicators.quote[0][key].slice(-1);
  const { error, calls } = await replay(['us'], { 'chart:^GSPC': respond(200, short) });
  assert.equal(error.code, 'insufficient_data');
  assert.equal(market.EXIT_CODES[error.code], 5);
  assert.deepEqual(calls.map((c) => c.route), ['chart:^GSPC']);
});

test('replay: bad input fails before any request is made', async () => {
  for (const argv of [[], ['jp'], ['us', '--market', 'au'], ['us', 'hk'], ['']]) {
    const { error, calls } = await replay(argv);
    assert.equal(error?.code, 'usage', JSON.stringify(argv));
    assert.equal(market.EXIT_CODES[error.code], 2);
    assert.equal(calls.length, 0);
  }
  const help = await market.run(['--help'], { fetchImpl: async () => { throw new Error('no request expected'); } });
  assert.deepEqual(help, { help: true });
});

// ── 4. The request limit ─────────────────────────────────────────────────────

test('replay: when every request needs all its tries, the run stops at fifteen requests', async () => {
  // Unlimited, this run would make 19: the benchmark 3, and 2 each for three
  // indices, the batch, three lists and the news.
  const { pack, error, calls, count } = await replay(['us'], {
    'chart:^GSPC': [busy, busy, 'healthy'],
    'chart:': busy,
    spark: busy,
    'list:': busy,
    news: busy,
  });
  assert.equal(error, null);
  assert.equal(calls.length, 15);
  assert.equal(calls.length, market.MAX_REQUESTS);
  assert.equal(count('chart:^GSPC'), 3);
  assert.deepEqual(pack.indices.map((i) => i.symbol), ['^GSPC']);
  assert.deepEqual(pack.indices[0], intact.indices[0]);
  const statuses = Object.fromEntries(Object.entries(pack.data_quality.sections).map(([name, s]) => [name, s.status]));
  assert.deepEqual(statuses, { indices: 'ok', sectors: 'unavailable', cross_asset: 'unavailable', movers: 'unavailable', news: 'unavailable' });
  // Whatever was cut off says that the limit was the reason.
  assert.ok(JSON.stringify(pack.data_quality).includes('the limit of 15 requests per run is used up'));
});

test('replay: a run that stays under the limit never mentions it', async () => {
  const { pack } = await replay(['us'], { news: busy, 'chart:^DJI': busy });
  assert.ok(!JSON.stringify(pack.data_quality).includes('requests per run'));
});

test('replay: no run goes over the limit of concurrent requests, even while retrying', async () => {
  const { mostInFlight, calls } = await replay(['cn'], { 'chart:': [busy, 'healthy'], spark: [busy, 'healthy'], 'list:': [busy, 'healthy'], news: [busy, 'healthy'] });
  assert.ok(calls.length > 8);
  assert.ok(calls.length <= market.MAX_REQUESTS);
  assert.ok(mostInFlight() <= market.MAX_CONCURRENT, `${mostInFlight()} in flight`);
});

test('replay: the session is reported as open while it is, with the same figures otherwise', async () => {
  const during = await replay(['us'], {}, { now: lastBar.t + 3600 });
  assert.equal(during.pack.market.session_closed, false);
  assert.ok(during.pack.data_quality.notes.some((n) => n.includes('not a closing brief yet')));
  assert.deepEqual(during.pack.indices, intact.indices);
});
