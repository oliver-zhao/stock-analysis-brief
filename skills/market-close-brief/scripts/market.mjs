#!/usr/bin/env node
// market-close-brief: data script.
//
// Fetches one market's index history, sector and cross-asset closes, top
// movers and headlines, and prints a JSON data pack with locally computed
// figures. No dependencies; needs Node.js 18 or newer.
//
// Network: requests go to query1.finance.yahoo.com, query2.finance.yahoo.com
// and feeds.finance.yahoo.com only (redirects are followed, as fetch does by
// default). The script reads no environment variables, writes no files and
// starts no child processes.
//
// Usage: node market.mjs <us|au|hk|cn> [--no-news] [--no-movers] [--compact]
//
// This file is self-contained on purpose: agents install a skill by copying
// its folder, so nothing here imports from another skill. The HTTP, chart,
// indicator and news functions are the same as in stock-analysis-brief's
// stock.mjs, and tests/shared.test.mjs checks that they stay the same.
// Exit code 6 (no fetch in this runtime) exists only here.

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SCHEMA_VERSION = 1;

export const EXIT_CODES = {
  usage: 2,
  not_found: 3,
  network: 4,
  rate_limited: 4,
  auth: 4,
  insufficient_data: 5,
  runtime: 6,
};

export class BriefError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BriefError';
    this.code = code;
  }
}

// ── Markets ──────────────────────────────────────────────────────────────────
// Names, kinds and time zones are kept here because the batch endpoint used
// for sectors and cross-asset items returns closes only.

/**
 * Cross-asset references. `timezone` is the one the source dates each daily
 * bar in. `barMinutes` is how long after its opening timestamp a daily bar
 * runs, from the trading hours the source reports for the instrument: the
 * futures, currencies and crypto have day-long bars.
 */
export const CROSS_ASSETS = {
  '^GSPC': { name: 'S&P 500', kind: 'equity_index', timezone: 'America/New_York', barMinutes: 390 },
  '^VIX': { name: 'CBOE Volatility Index (VIX)', kind: 'volatility_index', timezone: 'America/Chicago', barMinutes: 795 },
  '^TNX': { name: 'US 10-year Treasury yield', kind: 'yield', timezone: 'America/Chicago', barMinutes: 400 },
  'DX-Y.NYB': { name: 'US Dollar Index', kind: 'currency_index', timezone: 'America/New_York', barMinutes: 1440 },
  'CL=F': { name: 'WTI crude oil, front-month future', kind: 'commodity_future', timezone: 'America/New_York', barMinutes: 1440 },
  'GC=F': { name: 'Gold, front-month future', kind: 'commodity_future', timezone: 'America/New_York', barMinutes: 1440 },
  'HG=F': { name: 'Copper, front-month future', kind: 'commodity_future', timezone: 'America/New_York', barMinutes: 1440 },
  'AUDUSD=X': { name: 'AUD/USD', kind: 'fx', timezone: 'Europe/London', barMinutes: 1440 },
  'USDCNY=X': { name: 'USD/CNY', kind: 'fx', timezone: 'Europe/London', barMinutes: 1440 },
  'USDHKD=X': { name: 'USD/HKD', kind: 'fx', timezone: 'Europe/London', barMinutes: 1440 },
  'BTC-USD': { name: 'Bitcoin in US dollars', kind: 'crypto', timezone: 'UTC', barMinutes: 1440 },
};

const sector = (kind) => (symbol, name) => ({ symbol, name, kind });
const etf = sector('etf_proxy'), index = sector('index');

export const MARKETS = {
  us: {
    name: 'United States',
    timezone: 'America/New_York',
    currency: 'USD',
    news: 'region=US&lang=en-US',
    indices: [
      { symbol: '^GSPC', name: 'S&P 500', benchmark: true },
      { symbol: '^IXIC', name: 'Nasdaq Composite' },
      { symbol: '^DJI', name: 'Dow Jones Industrial Average' },
      { symbol: '^RUT', name: 'Russell 2000' },
    ],
    sectors: [
      etf('XLK', 'Technology'), etf('XLF', 'Financials'), etf('XLE', 'Energy'), etf('XLV', 'Health Care'),
      etf('XLY', 'Consumer Discretionary'), etf('XLP', 'Consumer Staples'), etf('XLI', 'Industrials'),
      etf('XLB', 'Materials'), etf('XLU', 'Utilities'), etf('XLRE', 'Real Estate'), etf('XLC', 'Communication Services'),
    ],
    sectorNote: 'Sector figures are Select Sector SPDR exchange-traded funds used as proxies, not official sector indices.',
    crossAssets: ['^VIX', '^TNX', 'DX-Y.NYB', 'CL=F', 'GC=F', 'HG=F', 'BTC-USD'],
    maxGapDays: 4,
    movers: {
      lists: { gainers: 'day_gainers', losers: 'day_losers', actives: 'most_actives' },
      count: 50,
      listing: /^[A-Z][A-Z0-9-]*$/,
      listingRule: 'a US ticker with no exchange suffix',
      minMarketCap: 2e9,
      minTradedValue: 1e7,
    },
  },
  au: {
    name: 'Australia',
    timezone: 'Australia/Sydney',
    currency: 'AUD',
    news: 'region=AU&lang=en-AU',
    indices: [
      { symbol: '^AXJO', name: 'S&P/ASX 200', benchmark: true },
      { symbol: '^AORD', name: 'All Ordinaries' },
      { symbol: '^AXSO', name: 'S&P/ASX Small Ordinaries' },
    ],
    sectors: [
      index('^AXFJ', 'Financials'), index('^AXMJ', 'Materials'), index('^AXEJ', 'Energy'), index('^AXHJ', 'Health Care'),
      index('^AXIJ', 'Information Technology'), index('^AXDJ', 'Consumer Discretionary'), index('^AXSJ', 'Consumer Staples'),
      index('^AXNJ', 'Industrials'), index('^AXUJ', 'Utilities'), index('^AXTJ', 'Communication Services'), index('^AXPJ', 'A-REIT'),
    ],
    sectorNote: null,
    crossAssets: ['^GSPC', '^VIX', '^TNX', 'DX-Y.NYB', 'AUDUSD=X', 'CL=F', 'GC=F', 'HG=F'],
    maxGapDays: 5,
    movers: {
      lists: { gainers: 'day_gainers_au', losers: 'day_losers_au', actives: 'most_actives_au' },
      count: 250, // the lists are dominated by penny stocks, so many more are fetched than kept
      listing: /^[A-Z0-9]+\.AX$/,
      listingRule: 'the ASX listing (.AX); the same stock on another venue (.XA) is dropped',
      minMarketCap: 2e8,
      minTradedValue: 1e6,
    },
    missing: [{ field: 'cross_asset.iron_ore', reason: "left out: the source's iron ore series was unreliable when this tool was built" }],
  },
  hk: {
    name: 'Hong Kong',
    timezone: 'Asia/Hong_Kong',
    currency: 'HKD',
    news: 'region=HK&lang=en-HK',
    indices: [
      { symbol: '^HSI', name: 'Hang Seng Index', benchmark: true },
      { symbol: '^HSCE', name: 'Hang Seng China Enterprises Index' },
      { symbol: 'HSTECH.HK', name: 'Hang Seng TECH Index' },
    ],
    sectors: [
      index('^HSNF', 'Finance'), index('^HSNP', 'Properties'), index('^HSNU', 'Utilities'), index('^HSNC', 'Commerce and Industry'),
    ],
    sectorNote: 'Only the four Hang Seng sub-indices are available, so the sector picture is coarse: Commerce and Industry covers most technology, consumer and industrial companies.',
    crossAssets: ['^GSPC', '^VIX', '^TNX', 'DX-Y.NYB', 'USDHKD=X', 'USDCNY=X', 'CL=F', 'GC=F'],
    maxGapDays: 6,
    movers: {
      lists: { gainers: 'day_gainers_hk', losers: 'day_losers_hk', actives: 'most_actives_hk' },
      count: 50,
      // Five-digit codes starting with 8 are the renminbi counters of stocks
      // that also trade in Hong Kong dollars under their main code.
      listing: /^(?!8\d{4}\.HK$)\d{4,5}\.HK$/,
      listingRule: 'a Hong Kong listing (.HK); renminbi counters (five-digit codes starting with 8) are dropped',
      minMarketCap: 2e9,
      minTradedValue: 1e7,
    },
  },
  cn: {
    name: 'Mainland China (Shanghai and Shenzhen)',
    timezone: 'Asia/Shanghai',
    currency: 'CNY',
    news: 'region=US&lang=en-US',
    indices: [
      { symbol: '000001.SS', name: 'SSE Composite Index', benchmark: true },
      { symbol: '399001.SZ', name: 'Shenzhen Component Index' },
      { symbol: '000300.SS', name: 'CSI 300 Index' },
      { symbol: '399006.SZ', name: 'ChiNext Index' },
      { symbol: '000688.SS', name: 'STAR 50 Index' },
    ],
    sectors: [
      etf('512880.SS', 'Securities brokers'), etf('512800.SS', 'Banks'), etf('512480.SS', 'Semiconductors'),
      etf('512170.SS', 'Medical'), etf('512690.SS', 'Liquor'), etf('159928.SZ', 'Consumer staples'),
      etf('515030.SS', 'New-energy vehicles'), etf('515790.SS', 'Photovoltaics'), etf('512400.SS', 'Non-ferrous metals'),
      etf('515220.SS', 'Coal'), etf('512660.SS', 'Defence'), etf('512200.SS', 'Real estate'),
    ],
    sectorNote: 'Sector figures are twelve industry exchange-traded funds used as proxies, not official sector indices; they do not cover every industry.',
    crossAssets: ['^GSPC', '^VIX', '^TNX', 'DX-Y.NYB', 'USDCNY=X', 'CL=F', 'GC=F', 'HG=F'],
    maxGapDays: 11,
    movers: {
      // The source has no gainers or losers list for this market.
      lists: { gainers: null, losers: null, actives: 'most_actives_cn' },
      count: 50,
      listing: /^\d{6}\.(SS|SZ)$/,
      listingRule: 'a Shanghai (.SS) or Shenzhen (.SZ) listing',
      minMarketCap: 2e9,
      minTradedValue: 1e7,
    },
  },
};

export const MARKET_CODES = Object.keys(MARKETS);

// `maxGapDays` above and this figure are the longest runs of calendar days
// between two consecutive daily bars that count as an ordinary closure: the
// longest found in ten years of each benchmark's history when this was
// written (a long weekend in the US, Easter in Australia, Lunar New Year in
// Hong Kong and mainland China). Cross-asset items follow the US calendar or
// trade on more days than it.
export const CROSS_ASSET_MAX_GAP_DAYS = 4;

// ── HTTP ─────────────────────────────────────────────────────────────────────

const HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
// The short form is what the service answers reliably; the second is a fallback.
const USER_AGENTS = ['Mozilla/5.0', 'Mozilla/5.0 (compatible; market-close-brief)'];
const ATTEMPTS = 3;
const TIMEOUT_MS = 15000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET with retries. `urlFor(attempt)` gives the URL of each try and
 * `read(response)` turns an answer into the result; if `read` throws, the
 * try counts as failed. A "not found" answer is final and is not retried.
 * With `anyStatus`, answers other than "too many requests" go to `read`
 * whatever their status.
 */
export async function request(urlFor, { attempts = ATTEMPTS, headers = {}, anyStatus = false, read, fetchImpl = globalThis.fetch, sleep = defaultSleep } = {}) {
  let lastError = new BriefError('network', 'Request failed.');
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await sleep(500 * 3 ** (attempt - 1));
    const url = urlFor(attempt);
    const host = new URL(url).host;
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { 'User-Agent': USER_AGENTS[attempt < 2 ? 0 : 1], ...headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      lastError = new BriefError('network', `Could not reach ${host}: ${cause?.message ?? cause}`);
      continue;
    }
    if (response.status === 429) {
      lastError = new BriefError('rate_limited', 'The data source is rate limiting requests. Try again in a minute.');
      continue;
    }
    if (!anyStatus) {
      if (response.status === 404) throw new BriefError('not_found', 'The data source has no such symbol.');
      if (response.status === 401 || response.status === 403) {
        lastError = new BriefError('auth', `The data source refused the request (HTTP ${response.status}).`);
        continue;
      }
      if (!response.ok) {
        lastError = new BriefError('network', `The data source answered HTTP ${response.status}.`);
        continue;
      }
    }
    try {
      return await read(response);
    } catch (cause) {
      lastError = cause instanceof BriefError ? cause : new BriefError('network', `${host} returned something unexpected: ${cause?.message ?? cause}`);
    }
  }
  throw lastError;
}

const readJson = async (response) => {
  try {
    return await response.json();
  } catch {
    throw new BriefError('network', 'The data source returned something that is not JSON.');
  }
};

/** GET a JSON document from the quote hosts, rotating host across up to three tries. */
export async function getJson(path, options = {}) {
  return request((attempt) => `https://${HOSTS[attempt % HOSTS.length]}${path}`, {
    ...options, headers: { Accept: 'application/json', ...options.headers }, read: readJson,
  });
}

/** The most requests one run may make. Retries stop being sent once it is reached. */
export const MAX_REQUESTS = 15;
/** The most requests in flight at once. */
export const MAX_CONCURRENT = 4;

/** Wrap a fetch so that it refuses to send more than `limit` requests. */
export function budgeted(fetchImpl, limit = MAX_REQUESTS) {
  let used = 0;
  return async (url, init) => {
    if (used >= limit) throw new Error(`the limit of ${limit} requests per run is used up`);
    used++;
    return fetchImpl(url, init);
  };
}

/** Run async tasks with at most `limit` in flight; results keep the tasks' order. */
export async function pooled(tasks, limit = MAX_CONCURRENT) {
  const results = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/** Five years of daily bars for one index. Five years so the 200-day EMA is fully warmed up. */
export async function fetchDailyChart(symbol, options) {
  return getJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1d`, options);
}

/** The most symbols the batch endpoint takes in one request. */
export const SPARK_LIMIT = 20;

/** Three months of daily closes for up to twenty symbols in one request. */
export async function fetchSpark(symbols, options) {
  return getJson(`/v8/finance/spark?symbols=${symbols.map(encodeURIComponent).join(',')}&range=3mo&interval=1d`, options);
}

/** One of the source's ready-made stock lists. No session is needed. */
export async function fetchScreener(id, count, options) {
  return getJson(`/v1/finance/screener/predefined/saved?scrIds=${encodeURIComponent(id)}&count=${count}`, options);
}

// ── Chart parsing ────────────────────────────────────────────────────────────

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/** Local calendar date (YYYY-MM-DD) of a Unix timestamp at a given UTC offset. */
function localDate(unixSeconds, gmtOffsetSeconds) {
  return new Date((unixSeconds + gmtOffsetSeconds) * 1000).toISOString().slice(0, 10);
}

/**
 * Yahoo chart JSON → { meta, bars, lastCloseFromQuote, quoteDate }. Bars with
 * a missing price are dropped.
 * Closes are split-adjusted but not dividend-adjusted (the endpoint's `close`
 * series, not `adjclose`).
 */
export function parseChart(json) {
  const error = json?.chart?.error;
  if (error) {
    if (/not found/i.test(`${error.code} ${error.description}`)) {
      throw new BriefError('not_found', 'The data source has no such symbol.');
    }
    throw new BriefError('network', `The data source reported an error: ${error.description ?? error.code}`);
  }
  const result = json?.chart?.result?.[0];
  if (!result?.meta) throw new BriefError('network', 'The data source returned an unexpected response.');
  const meta = result.meta;
  const timestamps = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const offset = isNum(meta.gmtoffset) ? meta.gmtoffset : 0;
  const bars = [];
  let lastCloseFromQuote = false;
  for (let i = 0; i < timestamps.length; i++) {
    const open = q.open?.[i], high = q.high?.[i], low = q.low?.[i];
    let close = q.close?.[i];
    // The newest bar can arrive with its close still empty while the quote in
    // `meta` already has the price. Use that quote if it is from the same day.
    if (!isNum(close) && i === timestamps.length - 1 && isNum(meta.regularMarketPrice) && isNum(meta.regularMarketTime)
      && meta.regularMarketTime >= timestamps[i]
      && localDate(meta.regularMarketTime, offset) === localDate(timestamps[i], offset)) {
      close = meta.regularMarketPrice;
      lastCloseFromQuote = true;
    }
    if (!isNum(open) || !isNum(high) || !isNum(low) || !isNum(close)) {
      lastCloseFromQuote = false;
      continue;
    }
    const volume = isNum(q.volume?.[i]) ? q.volume[i] : 0;
    bars.push({ t: timestamps[i], date: localDate(timestamps[i], offset), open, high, low, close, volume });
  }
  if (lastCloseFromQuote) {
    const filled = bars[bars.length - 1];
    filled.high = Math.max(filled.high, filled.close);
    filled.low = Math.min(filled.low, filled.close);
  }
  const quoteDate = isNum(meta.regularMarketTime) ? localDate(meta.regularMarketTime, offset) : null;
  return { meta, bars, lastCloseFromQuote, quoteDate };
}

/**
 * One entry per date, keeping the later one. Just after a close the source
 * can list the day twice: a row at the opening time and a row at the time of
 * the last quote.
 */
export function onePerDate(points) {
  const out = [];
  for (const point of points) {
    if (out.length > 0 && out[out.length - 1].date === point.date) out[out.length - 1] = point;
    else out.push(point);
  }
  return out;
}

const zoneFormats = new Map();

/** Calendar date (YYYY-MM-DD) of a Unix timestamp in a named time zone. */
export function dateInZone(unixSeconds, timeZone) {
  if (!zoneFormats.has(timeZone)) {
    zoneFormats.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  }
  const parts = Object.fromEntries(zoneFormats.get(timeZone).formatToParts(new Date(unixSeconds * 1000)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Batch-endpoint JSON → { symbol: [{ t, close }] }, oldest first. Entries
 * without a close are dropped; a symbol the source did not answer for is
 * absent.
 */
export function parseSpark(json) {
  const error = json?.spark?.error;
  if (error) throw new BriefError('network', `The data source reported an error: ${error.description ?? error.code}`);
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new BriefError('network', 'The data source returned an unexpected response.');
  const out = {};
  for (const [symbol, entry] of Object.entries(json)) {
    if (!Array.isArray(entry?.timestamp) || !Array.isArray(entry?.close)) continue;
    const points = [];
    for (let i = 0; i < entry.timestamp.length; i++) {
      if (isNum(entry.timestamp[i]) && isNum(entry.close[i])) points.push({ t: entry.timestamp[i], close: entry.close[i] });
    }
    out[symbol] = points;
  }
  return out;
}

/** Stock-list JSON → the list's quotes as the source gives them. */
export function parseScreener(json) {
  const error = json?.finance?.error;
  if (error) {
    if (/not found/i.test(`${error.code} ${error.description}`)) throw new BriefError('not_found', 'The data source has no such list.');
    throw new BriefError('network', `The data source reported an error: ${error.description ?? error.code}`);
  }
  const quotes = json?.finance?.result?.[0]?.quotes;
  if (!Array.isArray(quotes)) throw new BriefError('network', 'The data source returned an unexpected response.');
  return quotes;
}

// ── Indicators ───────────────────────────────────────────────────────────────
// Each function takes plain arrays and returns an array of the same length,
// with null where the indicator is not yet defined. Inputs may start with
// nulls (a series derived from another indicator); they must not contain
// nulls after the first number.

const firstNumber = (values) => values.findIndex(isNum);

/** Simple moving average. */
export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  const start = firstNumber(values);
  if (start < 0) return out;
  let sum = 0;
  for (let i = start; i < values.length; i++) {
    sum += values[i];
    if (i - start >= n) sum -= values[i - n];
    if (i - start >= n - 1) out[i] = sum / n;
  }
  return out;
}

function smoothed(values, n, alpha) {
  const out = new Array(values.length).fill(null);
  const start = firstNumber(values);
  if (start < 0 || values.length - start < n) return out;
  let seed = 0;
  for (let i = start; i < start + n; i++) seed += values[i];
  let prev = seed / n;
  out[start + n - 1] = prev;
  for (let i = start + n; i < values.length; i++) {
    prev = alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

/** Exponential moving average, seeded with the simple average of the first n values. */
export const ema = (values, n) => smoothed(values, n, 2 / (n + 1));

/** Wilder's moving average (RMA), seeded with the simple average of the first n values. */
export const rma = (values, n) => smoothed(values, n, 1 / n);

function rolling(values, n, pick) {
  const out = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    let best = values[i];
    for (let j = i - n + 1; j < i; j++) best = pick(best, values[j]);
    out[i] = best;
  }
  return out;
}
export const rollingMax = (values, n) => rolling(values, n, Math.max);
export const rollingMin = (values, n) => rolling(values, n, Math.min);

/** Relative Strength Index with Wilder smoothing. */
export function rsi(close, n = 14) {
  const gains = [null], losses = [null];
  for (let i = 1; i < close.length; i++) {
    const change = close[i] - close[i - 1];
    gains.push(Math.max(change, 0));
    losses.push(Math.max(-change, 0));
  }
  const avgGain = rma(gains, n), avgLoss = rma(losses, n);
  return close.map((_, i) => {
    if (avgGain[i] == null) return null;
    if (avgLoss[i] === 0) return avgGain[i] === 0 ? 50 : 100;
    return 100 - 100 / (1 + avgGain[i] / avgLoss[i]);
  });
}

// ── Signals and levels ───────────────────────────────────────────────────────

const round = (x, digits = 4) => (isNum(x) ? Number(x.toFixed(digits)) : null);

export function emaTrend(close, ema20, ema50, ema200) {
  if ([close, ema20, ema50, ema200].some((v) => v == null)) return null;
  if (close > ema20 && ema20 > ema50 && ema50 > ema200) return 'strong_bullish';
  if (close < ema20 && ema20 < ema50 && ema50 < ema200) return 'strong_bearish';
  const above = [ema20, ema50, ema200].filter((e) => close > e).length;
  if (above === 3) return 'bullish';
  if (above === 0) return 'bearish';
  return 'neutral';
}

export function rsiZone(value) {
  if (value == null) return null;
  if (value >= 70) return 'overbought';
  if (value >= 60) return 'strong';
  if (value >= 40) return 'neutral';
  if (value >= 30) return 'weak';
  return 'oversold';
}

export function volumeSignal(relativeVolume) {
  if (relativeVolume == null) return null;
  if (relativeVolume >= 2) return 'heavy';
  if (relativeVolume >= 1.5) return 'elevated';
  if (relativeVolume >= 0.8) return 'normal';
  return 'light';
}

/**
 * Candidate price levels on one side of the current price, nearest first.
 * Candidates that round to the same price are merged and keep every source.
 */
export function buildLevels(price, candidates, side) {
  const merged = new Map();
  for (const { value, source } of candidates) {
    if (!isNum(value)) continue;
    if (side === 'support' ? value > price : value < price) continue;
    const key = value.toFixed(2);
    if (merged.has(key)) merged.get(key).sources.push(source);
    else merged.set(key, { level: round(value), sources: [source], distance_pct: round((value / price - 1) * 100, 2) });
  }
  return [...merged.values()].sort((a, b) => (side === 'support' ? b.level - a.level : a.level - b.level));
}

// ── News ─────────────────────────────────────────────────────────────────────

const NEWS_LIMIT = 10;

/** The headline feed for one symbol, as XML text. One request. */
export async function fetchNews(symbol, region, options = {}) {
  const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&${region}`;
  return request(() => url, {
    ...options,
    attempts: 2,
    headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    read: async (response) => {
      const text = await response.text();
      if (!/<rss[\s>]/i.test(text)) throw new BriefError('network', 'The news feed returned something that is not a feed.');
      return text;
    },
  });
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeXml(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return XML_ENTITIES[name.toLowerCase()] ?? whole;
  });
}
/**
 * Text of the first <tag> in a fragment, with CDATA unwrapped or entities
 * decoded. With `html`, the text is treated as HTML and its markup removed.
 */
function xmlText(fragment, tag, { html = false } = {}) {
  const match = fragment.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!match) return null;
  const inner = match[1].trim();
  const cdata = inner.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  let text = cdata ? cdata[1] : decodeXml(inner);
  if (html) text = decodeXml(text.replace(/<[^>]*>/g, ' '));
  return text.replace(/\s+/g, ' ').trim() || null;
}

export const NEWS_CAVEAT = "Headlines come from the feed for the market's benchmark index; many are about single companies, other markets or general investing.";

/**
 * Feed XML → headlines, newest first, at most ten. Items without a title or a
 * readable date are skipped, and repeated titles are kept once. Times are
 * given in UTC and in the exchange's local time.
 */
export function parseNews(xml, { now = Math.floor(Date.now() / 1000), gmtOffsetSeconds = 0 } = {}) {
  const seen = new Set();
  const items = [];
  for (const [, fragment] of String(xml).matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const title = xmlText(fragment, 'title');
    const published = Date.parse(xmlText(fragment, 'pubDate') ?? '');
    if (!title || Number.isNaN(published)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let url = null, publisher = null;
    try {
      const parsed = new URL(xmlText(fragment, 'link') ?? '');
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        parsed.searchParams.delete('.tsrc');
        url = parsed.toString();
        publisher = parsed.hostname.replace(/^www\./, '');
      }
    } catch { /* no usable link */ }
    const seconds = Math.floor(published / 1000);
    const summary = xmlText(fragment, 'description', { html: true });
    items.push({
      title,
      publisher,
      published_at: new Date(published).toISOString(),
      published_local: new Date((seconds + gmtOffsetSeconds) * 1000).toISOString().slice(0, 16).replace('T', ' '),
      age_hours: round((now - seconds) / 3600, 1),
      url,
      summary: summary && summary !== title ? clip(summary, 300) : null,
    });
  }
  items.sort((a, b) => (a.published_at < b.published_at ? 1 : a.published_at > b.published_at ? -1 : 0));
  const kept = items.slice(0, NEWS_LIMIT);
  return {
    count: kept.length,
    count_last_72h: kept.filter((item) => item.age_hours <= 72).length,
    caveat: NEWS_CAVEAT,
    items: kept,
  };
}

// ── Indices ──────────────────────────────────────────────────────────────────

const DAY = 86400;
const HOUR = 3600;
const pct = (now, before) => (isNum(now) && isNum(before) && before !== 0 ? (now / before - 1) * 100 : null);

// A latest volume this many times above or below the 20-day average is not a
// busy or a quiet day: the source has put the two on different scales.
const VOLUME_SCALE_LIMIT = 50;

/**
 * Latest volume against the average of the 20 bars before it. A reading is
 * withheld, with the reason, when the source's figures cannot support it.
 */
export function volumeReading(bars) {
  const none = { volume: null, average_volume_20d: null, relative_volume: null };
  if (bars.every((bar) => bar.volume === 0)) return { ...none, reason: 'the source gives no volume for this index' };
  if (bars.length < 21) return { ...none, reason: `needs 21 daily bars, ${bars.length} available` };
  const last = bars[bars.length - 1];
  const average = bars.slice(-21, -1).reduce((sum, bar) => sum + bar.volume, 0) / 20;
  if (average === 0) return { ...none, reason: 'the source gives no volume for the last 20 sessions' };
  if (last.volume === 0) return { ...none, average_volume_20d: round(average, 0), reason: "the source has not published the latest session's volume yet" };
  const relative = last.volume / average;
  if (relative > VOLUME_SCALE_LIMIT || relative < 1 / VOLUME_SCALE_LIMIT) {
    return { ...none, reason: `the source's latest volume (${last.volume}) is on a different scale from its 20-day average (${Math.round(average)}), so the two cannot be compared` };
  }
  return { volume: last.volume, average_volume_20d: round(average, 0), relative_volume: round(relative, 2) };
}

/**
 * One index's entry in the data pack, from its parsed chart. Fields that
 * need more history than the source gave are null; `missing` and `notes`
 * collect the reasons.
 */
export function indexEntry(config, chart, { missing = [], notes = [] } = {}) {
  const { meta } = chart;
  const bars = onePerDate(chart.bars);
  const at = `indices[${config.symbol}]`;
  const base = {
    symbol: config.symbol,
    name: config.name,
    source_name: meta.longName ?? meta.shortName ?? null,
    is_benchmark: Boolean(config.benchmark),
    currency: meta.currency ?? null,
    bars: bars.length,
  };
  const empty = {
    last_bar_date: null, previous_bar_date: null, close: null, previous_close: null, change_abs: null, change_pct: null, change_basis: null,
    high: null, low: null,
    performance_pct: { '5d': null, '1m': null, '3m': null, ytd: null, '1y': null },
    high_52w: null, low_52w: null, pct_from_high_52w: null, pct_from_low_52w: null,
    ema20: null, ema50: null, ema200: null, vs_ema20_pct: null, vs_ema50_pct: null, vs_ema200_pct: null,
    ema_trend: null, rsi14: null, rsi_zone: null,
    volume: null, average_volume_20d: null, relative_volume: null, volume_signal: null,
  };
  if (bars.length === 0) {
    missing.push({ field: at, reason: 'the source returned no usable daily bar for this index' });
    return { ...base, ...empty };
  }

  const lastIndex = bars.length - 1;
  const last = bars[lastIndex];
  if (chart.lastCloseFromQuote) notes.push(`${config.symbol}: the latest bar had no close yet, so its close is the latest quote from the same day.`);

  if (bars.length === 1) {
    // No previous bar to measure the day's change from. The quote carries the
    // source's own figure for it; pass that on, labelled as such.
    const quoted = isNum(meta.regularMarketChangePercent) ? meta.regularMarketChangePercent : null;
    missing.push({ field: at, reason: `the source returns only one daily bar for this index, so only the close${quoted == null ? ' is' : " and the source's own daily change are"} given` });
    return {
      ...base, ...empty,
      last_bar_date: last.date,
      close: round(last.close),
      change_pct: round(quoted, 2),
      change_basis: quoted == null ? null : 'source_quote',
      high: round(last.high),
      low: round(last.low),
    };
  }

  const previous = bars[lastIndex - 1];
  const close = bars.map((bar) => bar.close);
  const latest = (field, series, barsNeeded) => {
    const value = series[lastIndex];
    if (value == null) missing.push({ field: `${at}.${field}`, reason: `needs ${barsNeeded} daily bars, ${bars.length} available` });
    return value ?? null;
  };
  const ema20 = latest('ema20', ema(close, 20), 20);
  const ema50 = latest('ema50', ema(close, 50), 50);
  const ema200 = latest('ema200', ema(close, 200), 200);
  if (ema200 != null && bars.length < 600) {
    notes.push(`${config.symbol}: EMA200 is computed from ${bars.length} bars; with fewer than 600 it can differ slightly from charting software.`);
  }
  const rsi14 = latest('rsi14', rsi(close, 14), 15);

  // Performance over calendar windows ending at the latest bar.
  const before = (days) => {
    for (let i = lastIndex; i >= 0; i--) {
      if (bars[i].t <= last.t - days * DAY) return bars[i].close;
    }
    return null;
  };
  const lastOfPreviousYear = (() => {
    const year = last.date.slice(0, 4);
    for (let i = lastIndex; i >= 0; i--) {
      if (bars[i].date.slice(0, 4) < year) return bars[i].close;
    }
    return null;
  })();
  const performance = {
    '5d': lastIndex >= 5 ? pct(last.close, bars[lastIndex - 5].close) : null,
    '1m': pct(last.close, before(30)),
    '3m': pct(last.close, before(91)),
    ytd: pct(last.close, lastOfPreviousYear),
    '1y': pct(last.close, before(365)),
  };
  for (const [window, value] of Object.entries(performance)) {
    if (value == null) missing.push({ field: `${at}.performance_pct.${window}`, reason: `the price history starts on ${bars[0].date}, which is not far enough back` });
  }

  const year = bars.filter((bar) => bar.t > last.t - 365 * DAY);
  const high52 = Math.max(...year.map((bar) => bar.high)), low52 = Math.min(...year.map((bar) => bar.low));
  const spanDays = (last.t - bars[0].t) / DAY;
  if (spanDays < 360) notes.push(`${config.symbol}: price history covers only ${Math.round(spanDays)} days, so its 52-week range is the range since ${bars[0].date}.`);

  const volume = volumeReading(bars);
  if (volume.reason) missing.push({ field: `${at}.relative_volume`, reason: volume.reason });

  return {
    ...base,
    last_bar_date: last.date,
    previous_bar_date: previous.date,
    close: round(last.close),
    previous_close: round(previous.close),
    change_abs: round(last.close - previous.close),
    change_pct: round(pct(last.close, previous.close), 2),
    change_basis: 'daily_bars',
    high: round(last.high),
    low: round(last.low),
    performance_pct: Object.fromEntries(Object.entries(performance).map(([window, value]) => [window, round(value, 2)])),
    high_52w: round(high52),
    low_52w: round(low52),
    pct_from_high_52w: round(pct(last.close, high52), 2),
    pct_from_low_52w: round(pct(last.close, low52), 2),
    ema20: round(ema20), ema50: round(ema50), ema200: round(ema200),
    vs_ema20_pct: round(pct(last.close, ema20), 2),
    vs_ema50_pct: round(pct(last.close, ema50), 2),
    vs_ema200_pct: round(pct(last.close, ema200), 2),
    ema_trend: emaTrend(last.close, ema20, ema50, ema200),
    rsi14: round(rsi14, 2),
    rsi_zone: rsiZone(rsi14),
    volume: volume.volume,
    average_volume_20d: volume.average_volume_20d,
    relative_volume: volume.relative_volume,
    volume_signal: volumeSignal(volume.relative_volume),
  };
}

/** Reference price levels around the benchmark's close, nearest first on each side. */
export function benchmarkLevels(symbol, chart) {
  const bars = onePerDate(chart.bars);
  const last = bars[bars.length - 1];
  const close = bars.map((bar) => bar.close);
  const high = bars.map((bar) => bar.high), low = bars.map((bar) => bar.low);
  const since = (days) => bars.filter((bar) => bar.t > last.t - days * DAY);
  const extremes = (window) => ({ high: Math.max(...window.map((bar) => bar.high)), low: Math.min(...window.map((bar) => bar.low)) });
  const year = extremes(since(365)), quarter = extremes(since(91));
  const lastOf = (series) => series[series.length - 1] ?? null;
  const averages = [20, 50, 200].map((n) => ({ value: lastOf(ema(close, n)), source: `ema${n}` }));
  return {
    symbol,
    supports: buildLevels(last.close, [
      { value: lastOf(rollingMin(low, 20)), source: 'low_20d' },
      { value: quarter.low, source: 'low_3m' },
      { value: year.low, source: 'low_52w' },
      ...averages,
    ], 'support'),
    resistances: buildLevels(last.close, [
      { value: lastOf(rollingMax(high, 20)), source: 'high_20d' },
      { value: quarter.high, source: 'high_3m' },
      { value: year.high, source: 'high_52w' },
      ...averages,
    ], 'resistance'),
  };
}

/**
 * When the session of the benchmark's latest bar ends (Unix seconds), or the
 * present moment if it is still open. The source describes the current
 * session only, so the same hours are assumed for the day of the latest bar.
 */
export function sessionClose(meta, last, now) {
  const session = regularSession(meta);
  if (!session) return Math.min(last.t + 6 * HOUR, now);
  const middle = (session.start + session.end) / 2;
  const daysBack = Math.round((middle - last.t) / DAY);
  return Math.min(session.end - daysBack * DAY, now);
}

/** The regular trading period the source describes, or null when it gives none that makes sense. */
function regularSession(meta) {
  const session = meta.currentTradingPeriod?.regular;
  return session && isNum(session.start) && isNum(session.end) && session.end > session.start ? session : null;
}

// For this long after the scheduled end of a session the close is reported
// as provisional. The source has been seen to stamp an index's final value
// as late as 85 minutes after the scheduled end (the S&P/ASX 200; about 40
// minutes for the S&P 500), so two hours covers that with some margin.
export const PROVISIONAL_CLOSE_MINUTES = 120;
// A final quote can be stamped a little before the scheduled end (the Hang
// Seng's is, by a minute or two). Only a quote earlier than this is taken to
// be a delayed one.
export const EARLY_QUOTE_TOLERANCE_MINUTES = 5;

/**
 * Whether the session of the benchmark's latest bar has closed, and whether
 * its closing figures can be relied on yet.
 *   closed       true, false, or null when the source gives no trading hours
 *   provisional  true when closed but the figures may not be final: the
 *                session ended less than two hours ago, or the latest quote
 *                is stamped clearly before the session's end
 *   notes        what to tell the reader
 */
export function sessionState(meta, last, now) {
  const session = regularSession(meta);
  if (!session) {
    return {
      closed: null, provisional: null,
      notes: [`The source did not give this market's trading hours, so it is not known whether the session of ${last.date} has closed. Do not present the figures as closing figures: say that it is not known whether the session has closed, and give the time of the data.`],
    };
  }
  if (last.t >= session.start && now < session.end) {
    return {
      closed: false, provisional: false,
      notes: ['The trading session is still in progress: this is not a closing brief yet. Index, sector and mover figures are as of the latest quote and will change before the close; volumes are partial.'],
    };
  }
  const notes = [];
  const sinceEnd = now - sessionClose(meta, last, Infinity);
  if (sinceEnd >= 0 && sinceEnd < PROVISIONAL_CLOSE_MINUTES * 60) {
    notes.push(`The session's scheduled end was ${Math.floor(sinceEnd / 60)} minutes before the data was fetched. Just after a close the source may still be showing a delayed quote and may not have published the day's volume, so index, sector and mover figures may not be the final closing values. Say in the brief that the market has just closed and the figures may not be final.`);
  }
  // Only while the source still describes the latest bar's own session.
  const quoteTime = meta.regularMarketTime;
  if (last.t >= session.start && isNum(quoteTime) && quoteTime < session.end - EARLY_QUOTE_TOLERANCE_MINUTES * 60) {
    notes.push(`The benchmark's latest quote is stamped ${Math.round((session.end - quoteTime) / 60)} minutes before the session's scheduled end, so it may be a delayed quote rather than the closing value. Say in the brief that the figures may not be the final closing values.`);
  }
  return { closed: true, provisional: notes.length > 0, notes };
}

// ── Sectors and cross-asset ──────────────────────────────────────────────────

/**
 * Figures for one closes-only series as of its latest point, or as of the
 * latest point at or before `notAfter`. Null when there is no such point.
 */
export function seriesReading(points, timeZone, { notAfter = Infinity } = {}) {
  return readingOf(datedSeries(points, timeZone, notAfter));
}

function datedSeries(points, timeZone, notAfter) {
  return onePerDate(points.filter((point) => point.t <= notAfter).map((point) => ({ ...point, date: dateInZone(point.t, timeZone) })));
}

function readingOf(dated) {
  if (dated.length === 0) return null;
  const lastIndex = dated.length - 1;
  const last = dated[lastIndex];
  const previous = dated[lastIndex - 1] ?? null;
  let monthAgo = null;
  for (let i = lastIndex; i >= 0; i--) {
    if (dated[i].t <= last.t - 30 * DAY) { monthAgo = dated[i].close; break; }
  }
  return {
    last_bar_date: last.date,
    previous_bar_date: previous ? previous.date : null,
    close: round(last.close),
    change_abs: previous ? round(last.close - previous.close) : null,
    change_pct: round(pct(last.close, previous?.close), 2),
    performance_pct: {
      '5d': lastIndex >= 5 ? round(pct(last.close, dated[lastIndex - 5].close), 2) : null,
      '1m': round(pct(last.close, monthAgo), 2),
    },
  };
}

// A cross-asset bar counts for the market's day only if it had been trading
// this long when the market closed. Without this, a bar that opened minutes
// before the close would be reported as that day's move.
export const CROSS_ASSET_LEAD_HOURS = 4;
// A bar that ends within this long after the market's close is treated as
// closing with it: the VIX's day ends 15 minutes after US stocks stop.
export const CLOSE_TOLERANCE_MINUTES = 30;

/** Calendar days from one YYYY-MM-DD date to a later one. */
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / (DAY * 1000));

// ── Movers ───────────────────────────────────────────────────────────────────

const MOVERS_KEPT = 5;

/**
 * Filter one of the source's stock lists down to entries worth reporting.
 * Returns the newest trading date in the list, how many entries were
 * dropped for each reason, and the first five that remain. `currency` is the
 * market's: an entry quoted in another one cannot be held against the
 * minimums, which are in the market's currency, and is dropped.
 */
export function filterMovers(quotes, list, rules, timeZone, currency = null) {
  const dropped = { not_a_stock: 0, other_listing: 0, duplicate: 0, incomplete: 0, other_currency: 0, wrong_direction: 0, small_company: 0, thin_trading: 0, stale: 0 };
  const candidates = [];
  const seen = new Set();
  for (const quote of quotes) {
    const { symbol, regularMarketPrice: price, regularMarketChangePercent: change, regularMarketVolume: volume, marketCap, regularMarketTime: time } = quote ?? {};
    if (quote?.quoteType !== 'EQUITY') { dropped.not_a_stock++; continue; }
    if (typeof symbol !== 'string' || !rules.listing.test(symbol)) { dropped.other_listing++; continue; }
    if (seen.has(symbol)) { dropped.duplicate++; continue; }
    seen.add(symbol);
    if (![price, change, volume, marketCap, time].every(isNum) || price <= 0) { dropped.incomplete++; continue; }
    if (currency != null && typeof quote.currency === 'string' && quote.currency !== currency) { dropped.other_currency++; continue; }
    if ((list === 'gainers' && change <= 0) || (list === 'losers' && change >= 0)) { dropped.wrong_direction++; continue; }
    if (marketCap < rules.minMarketCap) { dropped.small_company++; continue; }
    if (price * volume < rules.minTradedValue) { dropped.thin_trading++; continue; }
    candidates.push({
      date: dateInZone(time, timeZone),
      item: {
        symbol,
        name: quote.longName ?? quote.shortName ?? null,
        price: round(price),
        change_pct: round(change, 2),
        volume,
        market_cap: marketCap,
      },
    });
  }
  const date = candidates.reduce((newest, c) => (newest == null || c.date > newest ? c.date : newest), null);
  const current = candidates.filter((c) => c.date === date).map((c) => c.item);
  dropped.stale = candidates.length - current.length;
  const order = { gainers: (a, b) => b.change_pct - a.change_pct, losers: (a, b) => a.change_pct - b.change_pct, actives: (a, b) => b.volume - a.volume }[list];
  current.sort(order);
  return { date, fetched: quotes.length, passed_filters: current.length, dropped, items: current.slice(0, MOVERS_KEPT) };
}

// ── Data pack ────────────────────────────────────────────────────────────────

/**
 * Build the JSON data pack for one market. `now` (Unix seconds) is a
 * parameter so tests are deterministic.
 *
 * `inputs` holds the outcome of every fetch as { ok: true, data } or
 * { ok: false, code, message }:
 *   charts   { [index symbol]: outcome of a parsed chart }; the benchmark's must be ok
 *   spark    outcome of the parsed batch answer
 *   movers   { gainers, losers, actives }, each an outcome of a quotes list;
 *            leave `movers` out when the section was not asked for
 *   news     outcome of parsed news; leave out when not asked for
 * A failed fetch never fails the data pack, the benchmark's chart excepted.
 */
export function buildPack(code, inputs, { now = Math.floor(Date.now() / 1000) } = {}) {
  const market = MARKETS[code];
  const benchmarkConfig = market.indices.find((entry) => entry.benchmark);
  const benchmarkChart = inputs.charts?.[benchmarkConfig.symbol]?.data;
  const benchmarkBars = benchmarkChart ? onePerDate(benchmarkChart.bars) : [];
  assertBenchmarkBars(benchmarkConfig, benchmarkBars);

  const missing = [...(market.missing ?? [])];
  const notes = [];
  const sections = {};
  const last = benchmarkBars[benchmarkBars.length - 1];
  const tradingDate = last.date;
  const state = sessionState(benchmarkChart.meta, last, now);
  notes.push(...state.notes);
  if (benchmarkChart.quoteDate && benchmarkChart.quoteDate > tradingDate) {
    notes.push(`The latest quote is dated ${benchmarkChart.quoteDate} but the last usable daily bar is ${tradingDate}; the figures here are as of ${tradingDate}.`);
  }

  // Indices.
  const indices = [];
  const otherDates = [], quoted = [], volumesSeen = [];
  // Items whose day's change runs over more days than a usual closure, and
  // items of this market that measure it from another day than the benchmark.
  const longGaps = [], otherPrevious = [];
  const previousDate = benchmarkBars[benchmarkBars.length - 2].date;
  const checkPrevious = (item, limit, sameCalendar) => {
    if (item.previous_bar_date == null) return;
    const days = daysBetween(item.previous_bar_date, item.last_bar_date);
    if (days > limit) longGaps.push(`${item.symbol} ${item.previous_bar_date} to ${item.last_bar_date} (${days} days)`);
    if (sameCalendar && item.last_bar_date === tradingDate && item.previous_bar_date !== previousDate) otherPrevious.push(`${item.symbol} ${item.previous_bar_date}`);
  };
  for (const config of market.indices) {
    const outcome = inputs.charts?.[config.symbol];
    if (!outcome?.ok) {
      missing.push({ field: `indices[${config.symbol}]`, reason: outcome ? `could not be fetched: ${outcome.message}` : 'was not fetched' });
      continue;
    }
    const entry = indexEntry(config, outcome.data, { missing, notes });
    // The source gives some indices the volume of another index; such
    // figures say nothing about this one.
    const recent = onePerDate(outcome.data.bars).slice(-21).map((bar) => bar.volume);
    const twin = entry.relative_volume == null ? null : volumesSeen.find((seen) => seen.volumes.length === recent.length && seen.volumes.every((value, i) => value === recent[i]));
    if (twin) {
      Object.assign(entry, { volume: null, average_volume_20d: null, relative_volume: null, volume_signal: null });
      missing.push({ field: `indices[${config.symbol}].relative_volume`, reason: `the source gives this index exactly the same daily volumes as ${twin.symbol}, so they are not its own` });
    } else if (entry.relative_volume != null) {
      volumesSeen.push({ symbol: config.symbol, volumes: recent });
    }
    if (entry.last_bar_date && entry.last_bar_date !== tradingDate) otherDates.push(`${config.symbol} ${entry.last_bar_date}`);
    if (entry.change_basis === 'source_quote') quoted.push(config.symbol);
    checkPrevious(entry, market.maxGapDays, true);
    indices.push(entry);
  }
  if (otherDates.length > 0) notes.push(`These indices are dated differently from the trading date (${tradingDate}): ${otherDates.join(', ')}. Give each with its own date.`);
  if (quoted.length > 0) {
    notes.push(`For ${quoted.join(', ')} the daily change is the source's own quote figure (change_basis "source_quote"): the source returns a single daily bar for ${quoted.length === 1 ? 'this index' : 'these indices'}, so the change could not be computed from two closes and nothing else is available for ${quoted.length === 1 ? 'it' : 'them'}.`);
  }
  sections.indices = { status: 'ok' };

  // Sectors and cross-asset items share one batch request.
  const sparkFailure = inputs.spark?.ok ? null : { status: 'unavailable', reason_code: inputs.spark?.code ?? 'internal', reason: inputs.spark?.message ?? 'The batch request was not made.' };
  const series = inputs.spark?.ok ? inputs.spark.data : {};

  let sectors = null;
  if (sparkFailure) sections.sectors = sparkFailure;
  else {
    const items = [];
    for (const config of market.sectors) {
      const reading = seriesReading(series[config.symbol] ?? [], market.timezone);
      if (!reading || reading.change_pct == null) {
        missing.push({ field: `sectors[${config.symbol}]`, reason: reading ? 'the source returned a single close, so no change can be computed' : 'the source returned no closes for it' });
        continue;
      }
      const item = { symbol: config.symbol, name: config.name, kind: config.kind, ...reading, on_trading_date: reading.last_bar_date === tradingDate };
      checkPrevious(item, market.maxGapDays, true);
      items.push(item);
    }
    items.sort((a, b) => b.change_pct - a.change_pct);
    const current = items.filter((item) => item.on_trading_date);
    const stale = items.filter((item) => !item.on_trading_date);
    if (stale.length > 0) {
      notes.push(`These sectors are dated differently from the trading date (${tradingDate}) and are left out of the advancing and declining counts: ${stale.map((item) => `${item.symbol} ${item.last_bar_date}`).join(', ')}.`);
    }
    if (market.sectorNote && items.length > 0) notes.push(market.sectorNote);
    sectors = {
      advancing: current.filter((item) => item.change_pct > 0).length,
      declining: current.filter((item) => item.change_pct < 0).length,
      unchanged: current.filter((item) => item.change_pct === 0).length,
      items,
    };
    sections.sectors = items.length > 0 ? { status: 'ok' } : { status: 'empty', reason: 'The source returned no sector closes.' };
  }

  let crossAsset = null;
  if (sparkFailure) sections.cross_asset = sparkFailure;
  else {
    const marketClose = sessionClose(benchmarkChart.meta, last, now);
    const notAfter = marketClose - CROSS_ASSET_LEAD_HOURS * HOUR;
    const items = [];
    for (const symbol of market.crossAssets) {
      const config = CROSS_ASSETS[symbol];
      const dated = datedSeries(series[symbol] ?? [], config.timezone, notAfter);
      const reading = readingOf(dated);
      if (!reading) {
        missing.push({ field: `cross_asset[${symbol}]`, reason: 'the source returned no closes for it' });
        continue;
      }
      // When the bar that was picked stops trading. Its close is a reading
      // at this market's close only if that is not after the close.
      const barEnd = dated[dated.length - 1].t + config.barMinutes * 60;
      const item = {
        symbol, name: config.name, kind: config.kind, ...reading,
        on_trading_date: reading.last_bar_date === tradingDate,
        trades_past_close: barEnd > marketClose + CLOSE_TOLERANCE_MINUTES * 60,
        bar_complete: now >= barEnd,
      };
      checkPrevious(item, CROSS_ASSET_MAX_GAP_DAYS, false);
      items.push(item);
    }
    const others = items.filter((item) => !item.on_trading_date);
    if (others.length > 0) {
      notes.push(`These cross-asset items are dated differently from the trading date (${tradingDate}) because they trade in other time zones or the source has not updated them yet: ${others.map((item) => `${item.symbol} ${item.last_bar_date}`).join(', ')}. Give each with its own date and do not describe it as a move of ${tradingDate}.`);
    }
    const notAtClose = items.filter((item) => item.trades_past_close || !item.bar_complete);
    if (notAtClose.length > 0) {
      const open = notAtClose.filter((item) => !item.bar_complete).map((item) => item.symbol);
      const finished = notAtClose.filter((item) => item.bar_complete).map((item) => item.symbol);
      notes.push(`These cross-asset figures are not readings at this market's close: ${[
        ...(open.length > 0 ? [`${open.join(', ')}: the daily bar was still trading when the data was fetched, so the figure is the latest price at that time and will differ if fetched again`] : []),
        ...(finished.length > 0 ? [`${finished.join(', ')}: the daily bar went on trading after this market closed, so the figure includes that later trading`] : []),
      ].join('; ')}. Present them as readings as of the time the data was fetched, not as moves "at the close" or "on the day", and do not use them to explain the day's move in stocks.`);
    }
    crossAsset = {
      selection: `For each item, the latest daily bar that had been trading for at least ${CROSS_ASSET_LEAD_HOURS} hours when this market's session ended. trades_past_close and bar_complete say whether that bar's figure is a reading at this market's close.`,
      items,
    };
    sections.cross_asset = items.length > 0 ? { status: 'ok' } : { status: 'empty', reason: 'The source returned no cross-asset closes.' };
  }

  // Movers.
  let movers = null;
  if (!inputs.movers) sections.movers = { status: 'not_requested' };
  else {
    const rules = market.movers;
    const lists = {};
    const otherDays = [];
    for (const list of ['gainers', 'losers', 'actives']) {
      const outcome = inputs.movers[list];
      if (rules.lists[list] == null) lists[list] = { status: 'unavailable', reason_code: 'not_offered', reason: 'The data source has no such list for this market.' };
      else if (!outcome?.ok) lists[list] = { status: 'unavailable', reason_code: outcome?.code ?? 'internal', reason: outcome?.message ?? 'The list was not fetched.' };
      else {
        const filtered = filterMovers(outcome.data, list, rules, market.timezone, market.currency);
        lists[list] = filtered.items.length > 0
          ? { status: 'ok', ...filtered }
          : { status: 'empty', reason: 'No entry in the list passed the filters.', ...filtered };
        if (filtered.date && filtered.date !== tradingDate) otherDays.push(`${list} ${filtered.date}`);
      }
    }
    if (otherDays.length > 0) notes.push(`These mover lists are dated differently from the trading date (${tradingDate}): ${otherDays.join(', ')}. Say so, and do not present them as movers of ${tradingDate}.`);
    const statuses = Object.values(lists).map((entry) => entry.status);
    if (statuses.includes('ok')) sections.movers = { status: 'ok' };
    else if (statuses.includes('empty')) sections.movers = { status: 'empty', reason: 'No entry in any list passed the filters.' };
    else {
      const failed = Object.values(lists).find((entry) => entry.reason_code !== 'not_offered') ?? Object.values(lists)[0];
      sections.movers = { status: 'unavailable', reason_code: failed.reason_code, reason: `None of the lists could be fetched. ${failed.reason}` };
    }
    movers = {
      filters: {
        description: `Kept: common stocks only; ${rules.listingRule}; each stock once; price, change, volume and market value all present; quoted in ${market.currency}; market value of at least ${rules.minMarketCap} ${market.currency}; price times volume of at least ${rules.minTradedValue} ${market.currency}; traded on the newest date in the list. The first ${MOVERS_KEPT} that remain are given.`,
        min_market_cap: rules.minMarketCap,
        min_traded_value: rules.minTradedValue,
        currency: market.currency,
        kept_per_list: MOVERS_KEPT,
      },
      ...lists,
    };
  }

  // News.
  let news = null;
  if (!inputs.news) sections.news = { status: 'not_requested' };
  else if (!inputs.news.ok) sections.news = { status: 'unavailable', reason_code: inputs.news.code, reason: inputs.news.message };
  else {
    news = inputs.news.data;
    sections.news = news.count === 0 ? { status: 'empty', reason: "The feed has no headlines for this market's benchmark index." } : { status: 'ok' };
    if (news.count > 0 && news.count_last_72h === 0) {
      notes.push(`No headline is from the last 72 hours; the newest is ${Math.round(news.items[0].age_hours / 24)} days old.`);
    }
  }

  if (longGaps.length > 0) {
    notes.push(`For these items the latest change is measured across an unusually long gap between daily bars, longer than the longest ordinary closure this tool allows for: ${longGaps.join(', ')}. Either trading was halted for an exceptional time or the source is missing days. Give the two dates and do not call it a one-day move.`);
  }
  if (otherPrevious.length > 0) {
    notes.push(`The benchmark's change on ${tradingDate} is measured from ${previousDate}, but these items are measured from another day, so the source is probably missing a daily bar for one side: ${otherPrevious.join(', ')}. Say so where their changes are compared with the benchmark's.`);
  }

  missing.push({ field: 'breadth', reason: 'the data source has no count of advancing and declining stocks; the mover lists are not a measure of breadth' });

  return {
    schema_version: SCHEMA_VERSION,
    market: {
      code,
      name: market.name,
      timezone: market.timezone,
      currency: market.currency,
      benchmark: benchmarkConfig.symbol,
      trading_date: tradingDate,
      session_closed: state.closed,
      provisional_close: state.provisional,
      data_as_of: isNum(benchmarkChart.meta.regularMarketTime) ? new Date(benchmarkChart.meta.regularMarketTime * 1000).toISOString() : null,
      generated_at: new Date(now * 1000).toISOString(),
    },
    indices,
    benchmark_levels: benchmarkLevels(benchmarkConfig.symbol, benchmarkChart),
    sectors,
    movers,
    breadth: null,
    cross_asset: crossAsset,
    news,
    data_quality: {
      source: 'Yahoo Finance',
      sections,
      price_adjustment: 'index levels as published; exchange-traded funds are split-adjusted, not dividend-adjusted',
      missing,
      notes,
    },
  };
}

const MIN_BENCHMARK_BARS = 2;

function assertBenchmarkBars(config, bars) {
  if (bars.length < MIN_BENCHMARK_BARS) {
    throw new BriefError('insufficient_data', `Only ${bars.length} daily bar${bars.length === 1 ? ' is' : 's are'} available for the benchmark index ${config.symbol}; at least ${MIN_BENCHMARK_BARS} are needed to measure the day's change.`);
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────────

export const USAGE = `Usage: node market.mjs <us|au|hk|cn> [--no-news] [--no-movers] [--compact]

Markets:
  us    United States
  au    Australia (ASX)
  hk    Hong Kong
  cn    Mainland China (Shanghai and Shenzhen)

Examples:
  node market.mjs us
  node market.mjs hk --no-news`;

export function parseArgs(argv) {
  const options = { market: null, compact: false, help: false, movers: true, news: true };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--compact') options.compact = true;
    else if (arg === '--no-movers') options.movers = false;
    else if (arg === '--no-news') options.news = false;
    else if (arg.startsWith('-')) throw new BriefError('usage', `Unknown option "${arg}".`);
    else if (options.market == null) options.market = arg;
    else throw new BriefError('usage', 'Give exactly one market.');
  }
  return options;
}

export async function run(argv, { fetchImpl = globalThis.fetch, sleep, now = Math.floor(Date.now() / 1000) } = {}) {
  const options = parseArgs(argv);
  if (options.help) return { help: true };
  if (!options.market) throw new BriefError('usage', 'No market given.');
  const code = String(options.market).trim().toLowerCase();
  if (!MARKET_CODES.includes(code)) throw new BriefError('usage', `Unknown market "${options.market}". Use one of: ${MARKET_CODES.join(', ')}.`);
  if (typeof fetchImpl !== 'function') {
    throw new BriefError('runtime', `This script needs Node.js 18 or newer. This is Node.js ${process.version}, which has no built-in fetch.`);
  }
  const market = MARKETS[code];
  const http = { fetchImpl: budgeted(fetchImpl), sleep };

  // The benchmark comes first: without it there is no brief, and its time
  // zone offset is needed for the news.
  const benchmark = market.indices.find((entry) => entry.benchmark);
  let benchmarkChart;
  try {
    benchmarkChart = parseChart(await fetchDailyChart(benchmark.symbol, http));
  } catch (error) {
    if (error instanceof BriefError && error.code === 'not_found') {
      throw new BriefError('not_found', `The data source no longer has the benchmark index ${benchmark.symbol} for this market.`);
    }
    throw error;
  }
  assertBenchmarkBars(benchmark, onePerDate(benchmarkChart.bars)); // before spending requests on the rest
  const gmtOffsetSeconds = isNum(benchmarkChart.meta.gmtoffset) ? benchmarkChart.meta.gmtoffset : 0;

  // Everything else: a failure is reported in the data pack, never fatal.
  const attempt = (work) => async () => {
    try {
      return { ok: true, data: await work() };
    } catch (error) {
      if (error instanceof BriefError) return { ok: false, code: error.code, message: error.message };
      return { ok: false, code: 'internal', message: `Unexpected error: ${error?.message ?? error}` };
    }
  };
  const twoTries = { ...http, attempts: 2 };
  const others = market.indices.filter((entry) => !entry.benchmark);
  const listNames = options.movers ? Object.keys(market.movers.lists).filter((list) => market.movers.lists[list] != null) : [];
  const batch = [...market.sectors.map((entry) => entry.symbol), ...market.crossAssets];

  const results = await pooled([
    ...others.map((entry) => attempt(async () => parseChart(await fetchDailyChart(entry.symbol, twoTries)))),
    attempt(async () => parseSpark(await fetchSpark(batch, twoTries))),
    ...listNames.map((list) => attempt(async () => parseScreener(await fetchScreener(market.movers.lists[list], market.movers.count, twoTries)))),
    ...(options.news ? [attempt(async () => parseNews(await fetchNews(benchmark.symbol, market.news, http), { now, gmtOffsetSeconds }))] : []),
  ]);

  const charts = { [benchmark.symbol]: { ok: true, data: benchmarkChart } };
  others.forEach((entry, i) => { charts[entry.symbol] = results[i]; });
  const spark = results[others.length];
  const movers = options.movers ? Object.fromEntries(listNames.map((list, i) => [list, results[others.length + 1 + i]])) : undefined;
  const news = options.news ? results[results.length - 1] : undefined;

  const pack = buildPack(code, { charts, spark, movers, news }, { now });
  return { pack, compact: options.compact };
}

async function main() {
  try {
    const result = await run(process.argv.slice(2));
    if (result.help) { console.log(USAGE); return; }
    console.log(JSON.stringify(result.pack, null, result.compact ? 0 : 2));
  } catch (error) {
    if (error instanceof BriefError) {
      console.error(`error[${error.code}]: ${error.message}`);
      if (error.code === 'usage') console.error(`\n${USAGE}`);
      process.exitCode = EXIT_CODES[error.code] ?? 1;
    } else {
      console.error(`error[internal]: ${error?.stack ?? error}`);
      process.exitCode = 1;
    }
  }
}

const invokedDirectly = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (invokedDirectly) await main();
