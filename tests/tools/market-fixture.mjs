// Shared by the market-close-brief tests: the synthetic fixture, and a stand-in
// for fetch that answers the script's requests from it. Nothing here touches
// the network.

import { readFileSync } from 'node:fs';

import * as market from '../../skills/market-close-brief/scripts/market.mjs';

const text = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

export const fixture = JSON.parse(text('synthetic-market.json'));
export const BENCHMARK = '^GSPC';
export const benchmarkChart = () => market.parseChart(structuredClone(fixture.charts[BENCHMARK]));
export const lastBar = benchmarkChart().bars.at(-1);
/** Three and a half hours after the fixture's last session closed: the close is settled by then. */
export const NOW = lastBar.t + 23400 + 12600;

const HOUR = 3600;
export const pubDate = (hoursAgo, now = NOW) => new Date((now - hoursAgo * HOUR) * 1000).toUTCString();
export const newsXml = (now = NOW) => text('synthetic-market-news.xml')
  .replaceAll('__D1__', pubDate(1, now)).replaceAll('__D2__', pubDate(20, now)).replaceAll('__D3__', pubDate(5, now))
  .replaceAll('__D4__', pubDate(3, now)).replaceAll('__D5__', pubDate(190, now));
export const EMPTY_FEED = '<?xml version="1.0"?><rss version="2.0"><channel><title>Test feed</title></channel></rss>';

export const ok = (data) => ({ ok: true, data });

/** Every input of buildPack for the US market, from the fixture. */
export function usInputs() {
  return {
    charts: Object.fromEntries(Object.entries(fixture.charts).map(([symbol, json]) => [symbol, ok(market.parseChart(structuredClone(json)))])),
    spark: ok(market.parseSpark(structuredClone(fixture.spark))),
    movers: Object.fromEntries(Object.entries(fixture.screeners).map(([list, json]) => [list, ok(market.parseScreener(structuredClone(json)))])),
    news: ok(market.parseNews(newsXml(), { now: NOW, gmtOffsetSeconds: -14400 })),
  };
}

export const usPack = (change = (inputs) => inputs, options = {}) => {
  const inputs = usInputs();
  return market.buildPack('us', change(inputs) ?? inputs, { now: NOW, ...options });
};

// The Australian-shaped fixture: see tests/tools/make-synthetic-market-au.mjs.
export const auFixture = JSON.parse(text('synthetic-market-au.json'));
export const auChart = () => market.parseChart(structuredClone(auFixture.charts['^AXJO']));
/** The scheduled start and end of the Australian fixture's last session, and the time of its last quote. */
export const AU = (() => {
  const { meta } = auChart();
  return { start: meta.currentTradingPeriod.regular.start, end: meta.currentTradingPeriod.regular.end, quoteTime: meta.regularMarketTime };
})();
/** Three hours after the Australian fixture's session ended. */
export const AU_NOW = AU.end + 3 * HOUR;

export function auInputs() {
  return {
    charts: Object.fromEntries(Object.entries(auFixture.charts).map(([symbol, json]) => [symbol, ok(market.parseChart(structuredClone(json)))])),
    spark: ok(market.parseSpark(structuredClone(auFixture.spark))),
    movers: Object.fromEntries(Object.entries(auFixture.screeners).map(([list, json]) => [list, ok(market.parseScreener(structuredClone(json)))])),
    news: ok(market.parseNews(newsXml(AU_NOW), { now: AU_NOW, gmtOffsetSeconds: 39600 })),
  };
}

export const auPack = (change = (inputs) => inputs, options = {}) => {
  const inputs = auInputs();
  return market.buildPack('au', change(inputs) ?? inputs, { now: AU_NOW, ...options });
};

export function respond(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

/** Which of the script's requests a URL is: 'chart:^GSPC', 'spark', 'list:day_gainers' or 'news'. */
export function routeOf(url) {
  const { host, pathname, searchParams } = new URL(url);
  if (host === 'feeds.finance.yahoo.com') return 'news';
  if (pathname.startsWith('/v8/finance/chart/')) return `chart:${decodeURIComponent(pathname.slice('/v8/finance/chart/'.length))}`;
  if (pathname === '/v8/finance/spark') return 'spark';
  if (pathname === '/v1/finance/screener/predefined/saved') return `list:${searchParams.get('scrIds')}`;
  throw new Error(`unexpected request to ${url}`);
}

const LIST_KIND = (id) => (id.includes('gainers') ? 'gainers' : id.includes('losers') ? 'losers' : 'actives');

/**
 * A healthy answer for any request of any market, made from the US fixture:
 * every index gets one of the four synthetic charts, and the batch answer
 * hands the synthetic series out to whichever symbols were asked for.
 */
export function healthyAnswer(url) {
  const route = routeOf(url);
  if (route === 'news') return respond(200, newsXml());
  if (route.startsWith('chart:')) {
    const symbol = route.slice(6);
    const names = Object.keys(fixture.charts);
    const all = Object.values(market.MARKETS).flatMap((m) => m.indices.map((entry) => entry.symbol));
    const json = structuredClone(fixture.charts[fixture.charts[symbol] ? symbol : names[all.indexOf(symbol) % names.length]]);
    json.chart.result[0].meta.symbol = symbol;
    return respond(200, json);
  }
  if (route === 'spark') {
    const asked = new URL(url).searchParams.get('symbols').split(',');
    const pool = Object.values(fixture.spark).filter((entry) => entry.timestamp.length === 63 && !entry.close.includes(null));
    const body = Object.fromEntries(asked.map((symbol, i) => [symbol, fixture.spark[symbol] ?? { ...pool[i % pool.length], symbol }]));
    return respond(200, body);
  }
  // The fixture's tickers are US-style; give them the form of the market asked for.
  const id = route.slice(5);
  const body = structuredClone(fixture.screeners[LIST_KIND(id)]);
  const code = id.split('_').at(-1);
  const local = { au: (q) => `${q.symbol}.AX`, hk: (q, i) => `${9001 + i}.HK`, cn: (q, i) => `${600001 + i}.SS` }[code];
  if (local) {
    body.finance.result[0].quotes.forEach((q, i) => {
      if (!q.symbol.includes('.')) q.symbol = local(q, i);
      q.currency = market.MARKETS[code].currency;
    });
  }
  return respond(200, body);
}

/**
 * Run the script with scripted answers. `overrides` maps a route (or a route
 * prefix ending in ':', such as 'chart:' or 'list:') to one answer repeated
 * for every try, a list of answers (the last one repeats), or an Error to
 * simulate a network failure.
 */
export async function replay(argv, overrides = {}, { sleep = async () => {}, now = NOW } = {}) {
  const calls = [];
  let inFlight = 0, mostInFlight = 0;
  const fetchImpl = async (url, init) => {
    const route = routeOf(url);
    const seen = calls.filter((c) => c.route === route).length;
    calls.push({ route, url, headers: init.headers });
    inFlight++;
    mostInFlight = Math.max(mostInFlight, inFlight);
    await new Promise((resolve) => setImmediate(resolve)); // let other requests start, as a real one would
    inFlight--;
    const key = Object.keys(overrides).find((k) => k === route || (k.endsWith(':') && route.startsWith(k)));
    if (key == null) return healthyAnswer(url);
    const steps = Array.isArray(overrides[key]) ? overrides[key] : [overrides[key]];
    const step = steps[Math.min(seen, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step === 'healthy' ? healthyAnswer(url) : step;
  };
  const count = (prefix) => calls.filter((c) => c.route === prefix || c.route.startsWith(prefix)).length;
  let result = null, error = null;
  try {
    result = await market.run(argv, { fetchImpl, sleep, now });
  } catch (caught) {
    error = caught;
  }
  return { pack: result?.pack ?? null, compact: result?.compact, error, calls, count, mostInFlight: () => mostInFlight };
}
