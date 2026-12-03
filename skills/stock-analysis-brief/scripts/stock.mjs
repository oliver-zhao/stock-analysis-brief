#!/usr/bin/env node
// stock-analysis-brief: data script.
//
// Fetches daily bars, fundamentals and news headlines for one stock and prints
// a JSON data pack with locally computed technical indicators. No
// dependencies; needs Node.js 18 or newer.
//
// Network: query1.finance.yahoo.com, query2.finance.yahoo.com, fc.yahoo.com
// and feeds.finance.yahoo.com only. The script reads no environment variables,
// writes no files and starts no child processes.
//
// Usage: node stock.mjs <symbol> [--market us|au|hk|cn] [--no-fundamentals] [--no-news] [--compact]

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SCHEMA_VERSION = 1;

export const EXIT_CODES = {
  usage: 2,
  unsupported: 2,
  not_found: 3,
  network: 4,
  rate_limited: 4,
  auth: 4,
  insufficient_data: 5,
};

export class BriefError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BriefError';
    this.code = code;
  }
}

// ── Symbol resolution ────────────────────────────────────────────────────────

const MARKETS = ['us', 'au', 'hk', 'cn'];

// Exchange prefix (as in "NASDAQ:AAPL") → market. 'bj' is recognised only so
// it can be rejected with a clear message.
const PREFIX_MARKET = {
  NASDAQ: 'us', NYSE: 'us', AMEX: 'us', NYSEARCA: 'us', ARCA: 'us', BATS: 'us', US: 'us',
  ASX: 'au', AU: 'au',
  HKEX: 'hk', SEHK: 'hk', HKG: 'hk', HK: 'hk',
  SSE: 'cn', SHA: 'cn', SH: 'cn',
  SZSE: 'cn', SHE: 'cn', SZ: 'cn',
  BSE: 'bj', BJSE: 'bj', BJ: 'bj',
};
const PREFIX_CN_BOARD = { SSE: 'SS', SHA: 'SS', SH: 'SS', SZSE: 'SZ', SHE: 'SZ', SZ: 'SZ' };

// Symbol suffix (as in "BHP.AX") → market.
const SUFFIX_MARKET = {
  AX: { market: 'au' },
  HK: { market: 'hk' },
  SS: { market: 'cn', board: 'SS' },
  SH: { market: 'cn', board: 'SS' },
  SZ: { market: 'cn', board: 'SZ' },
  BJ: { market: 'bj' },
};

const BJ_MESSAGE = 'Beijing Stock Exchange listings are not supported (the data source does not carry them).';

/** Board of a six-digit mainland China code: 'SS', 'SZ', 'bj', or null if unknown. */
export function cnBoard(code) {
  if (/^92/.test(code) || /^[48]/.test(code)) return 'bj';
  if (/^(60|68|90|5)/.test(code)) return 'SS';
  if (/^(00|30|20|1)/.test(code)) return 'SZ';
  return null;
}

/**
 * Turn what a user typed into a Yahoo symbol.
 *
 * Returns { input, symbol, market, market_source } where market_source says how
 * the market was decided: 'option', 'prefix', 'suffix', 'digits' or
 * 'default_us'. 'default_us' means a bare alphabetic code was assumed to be a
 * US listing; the same letters can be a different company on another exchange,
 * so callers should show the resolved company name to the user.
 */
export function resolveSymbol(rawInput, marketOption) {
  const input = String(rawInput ?? '').trim().toUpperCase();
  if (!input) throw new BriefError('usage', 'No symbol given.');

  let optionMarket = null;
  if (marketOption != null && marketOption !== '') {
    optionMarket = String(marketOption).trim().toLowerCase();
    if (!MARKETS.includes(optionMarket)) {
      throw new BriefError('usage', `Unknown market "${marketOption}". Use one of: ${MARKETS.join(', ')}.`);
    }
  }

  let body = input;
  let hinted = null;
  let hintSource = null;
  let board = null;

  const colon = body.indexOf(':');
  if (colon >= 0) {
    const prefix = body.slice(0, colon);
    hinted = PREFIX_MARKET[prefix];
    if (!hinted) throw new BriefError('unsupported', `Unknown exchange prefix "${prefix}".`);
    hintSource = 'prefix';
    board = PREFIX_CN_BOARD[prefix] ?? null;
    body = body.slice(colon + 1);
  }

  const dot = body.lastIndexOf('.');
  if (dot > 0) {
    const suffix = body.slice(dot + 1);
    const known = SUFFIX_MARKET[suffix];
    if (known) {
      if (hinted && hinted !== known.market) {
        throw new BriefError('usage', `"${input}" names two different markets.`);
      }
      hinted = known.market;
      hintSource = hintSource ?? 'suffix';
      board = known.board ?? board;
      body = body.slice(0, dot);
    } else if (!/^[A-Z]$/.test(suffix) || 'LTVF'.includes(suffix) || /^\d+$/.test(body.slice(0, dot))) {
      // A one-letter suffix on a lettered code is a US share class (BRK.B),
      // except the letters the data source uses for London, Tokyo, TSX Venture
      // and Frankfurt. Anything else is an exchange this tool does not cover.
      throw new BriefError('unsupported', `Unsupported exchange suffix ".${suffix}". Supported markets: US, Australia (.AX), Hong Kong (.HK), Shanghai (.SS), Shenzhen (.SZ).`);
    }
  }

  if (hinted === 'bj') throw new BriefError('unsupported', BJ_MESSAGE);
  if (optionMarket && hinted && optionMarket !== hinted) {
    throw new BriefError('usage', `"${input}" looks like a ${hinted.toUpperCase()} symbol but --market says ${optionMarket.toUpperCase()}.`);
  }
  if (!/^[A-Z0-9][A-Z0-9.\-/]*$/.test(body)) {
    throw new BriefError('usage', `"${rawInput}" is not a valid symbol.`);
  }

  const allDigits = /^\d+$/.test(body);
  let market = optionMarket ?? hinted;
  let marketSource = optionMarket ? 'option' : hintSource;
  if (!market) {
    if (allDigits) {
      if (body.length === 6) market = 'cn';
      else if (body.length <= 5) market = 'hk';
      else throw new BriefError('usage', `"${rawInput}" is not a valid stock code.`);
      marketSource = 'digits';
    } else {
      market = 'us';
      marketSource = 'default_us';
    }
  }

  let symbol;
  if (market === 'us') {
    if (allDigits) throw new BriefError('usage', `"${rawInput}" is numeric, which is not a US ticker.`);
    symbol = body.replace(/[./]/g, '-');
  } else if (market === 'au') {
    if (!/^[A-Z0-9]{2,6}$/.test(body)) throw new BriefError('usage', `"${rawInput}" is not a valid ASX code.`);
    symbol = `${body}.AX`;
  } else if (market === 'hk') {
    if (!allDigits || body.length > 5) throw new BriefError('usage', `"${rawInput}" is not a valid Hong Kong stock code (expected up to 5 digits).`);
    symbol = `${body.replace(/^0+/, '').padStart(4, '0')}.HK`;
  } else {
    if (!/^\d{6}$/.test(body)) throw new BriefError('usage', `"${rawInput}" is not a valid mainland China stock code (expected 6 digits).`);
    const inferred = cnBoard(body);
    if (inferred === 'bj') throw new BriefError('unsupported', BJ_MESSAGE);
    if (board && inferred && board !== inferred) {
      throw new BriefError('usage', `Code ${body} belongs to the ${inferred === 'SS' ? 'Shanghai' : 'Shenzhen'} exchange, which does not match "${input}".`);
    }
    const finalBoard = board ?? inferred;
    if (!finalBoard) throw new BriefError('unsupported', `Cannot tell which exchange code ${body} belongs to. Add a suffix: ${body}.SS (Shanghai) or ${body}.SZ (Shenzhen).`);
    symbol = `${body}.${finalBoard}`;
  }

  return { input: String(rawInput).trim(), symbol, market, market_source: marketSource };
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

const HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
// The short form is what the service answers reliably; the second is a fallback.
const USER_AGENTS = ['Mozilla/5.0', 'Mozilla/5.0 (compatible; stock-analysis-brief)'];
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

/** Five years of daily bars. Five years so the 200-day EMA is fully warmed up. */
export async function fetchDailyChart(symbol, options) {
  return getJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1d`, options);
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

/** MACD line, signal line and histogram. */
export function macd(close, fast = 12, slow = 26, signalLength = 9) {
  const fastLine = ema(close, fast), slowLine = ema(close, slow);
  const line = close.map((_, i) => (slowLine[i] == null ? null : fastLine[i] - slowLine[i]));
  const signal = ema(line, signalLength);
  const histogram = line.map((v, i) => (signal[i] == null ? null : v - signal[i]));
  return { line, signal, histogram };
}

/** Bollinger Bands on the population standard deviation. */
export function bollinger(close, n = 20, k = 2) {
  const middle = sma(close, n);
  const upper = new Array(close.length).fill(null), lower = new Array(close.length).fill(null);
  for (let i = n - 1; i < close.length; i++) {
    let sumSq = 0;
    for (let j = i - n + 1; j <= i; j++) sumSq += (close[j] - middle[i]) ** 2;
    const sd = Math.sqrt(sumSq / n);
    upper[i] = middle[i] + k * sd;
    lower[i] = middle[i] - k * sd;
  }
  return { upper, middle, lower };
}

/** True range. The first bar has no previous close, so it is high minus low. */
export function trueRange(high, low, close) {
  return high.map((h, i) => (i === 0
    ? h - low[i]
    : Math.max(h - low[i], Math.abs(h - close[i - 1]), Math.abs(low[i] - close[i - 1]))));
}

/** Average True Range with Wilder smoothing. */
export const atr = (high, low, close, n = 14) => rma(trueRange(high, low, close), n);

/** Average Directional Index with +DI and -DI. */
export function adx(high, low, close, n = 14) {
  const tr = trueRange(high, low, close);
  tr[0] = null;
  const plusDM = [null], minusDM = [null];
  for (let i = 1; i < high.length; i++) {
    const up = high[i] - high[i - 1], down = low[i - 1] - low[i];
    plusDM.push(up > down && up > 0 ? up : 0);
    minusDM.push(down > up && down > 0 ? down : 0);
  }
  const trS = rma(tr, n), plusS = rma(plusDM, n), minusS = rma(minusDM, n);
  const plusDI = trS.map((t, i) => (t == null ? null : t === 0 ? 0 : (100 * plusS[i]) / t));
  const minusDI = trS.map((t, i) => (t == null ? null : t === 0 ? 0 : (100 * minusS[i]) / t));
  const dx = plusDI.map((p, i) => {
    if (p == null) return null;
    const sum = p + minusDI[i];
    return sum === 0 ? 0 : (100 * Math.abs(p - minusDI[i])) / sum;
  });
  return { adx: rma(dx, n), plusDI, minusDI };
}

/** Slow stochastic: %K smoothed over smoothK bars, %D over smoothD bars. */
export function stochastic(high, low, close, n = 14, smoothK = 3, smoothD = 3) {
  const hh = rollingMax(high, n), ll = rollingMin(low, n);
  const raw = close.map((c, i) => {
    if (hh[i] == null) return null;
    return hh[i] === ll[i] ? 50 : (100 * (c - ll[i])) / (hh[i] - ll[i]);
  });
  const k = sma(raw, smoothK);
  return { k, d: sma(k, smoothD) };
}

/** Donchian channel: highest high and lowest low of the last n bars, current bar included. */
export const donchian = (high, low, n = 20) => ({ upper: rollingMax(high, n), lower: rollingMin(low, n) });

/** Ichimoku conversion line (9) and base line (26). */
export function ichimoku(high, low, conversionLength = 9, baseLength = 26) {
  const mid = (n) => {
    const hh = rollingMax(high, n), ll = rollingMin(low, n);
    return hh.map((h, i) => (h == null ? null : (h + ll[i]) / 2));
  };
  return { conversion: mid(conversionLength), base: mid(baseLength) };
}

/** Chaikin Money Flow. */
export function cmf(high, low, close, volume, n = 20) {
  const flow = close.map((c, i) => (high[i] === low[i] ? 0 : (((c - low[i]) - (high[i] - c)) / (high[i] - low[i])) * volume[i]));
  const out = new Array(close.length).fill(null);
  for (let i = n - 1; i < close.length; i++) {
    let flowSum = 0, volumeSum = 0;
    for (let j = i - n + 1; j <= i; j++) { flowSum += flow[j]; volumeSum += volume[j]; }
    out[i] = volumeSum === 0 ? 0 : flowSum / volumeSum;
  }
  return out;
}

/** Last close of each calendar week (weeks start on Monday). */
export function weeklyCloses(bars) {
  const out = [];
  let currentWeek = null;
  for (const bar of bars) {
    const day = new Date(`${bar.date}T00:00:00Z`);
    const monday = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    if (monday === currentWeek) out[out.length - 1] = bar.close;
    else { out.push(bar.close); currentWeek = monday; }
  }
  return out;
}

// ── Signals, levels, score ───────────────────────────────────────────────────

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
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

export function macdState(line, signal) {
  if (line == null || signal == null) return null;
  if (line > signal) return 'bullish';
  if (line < signal) return 'bearish';
  return 'neutral';
}

/** The most recent MACD/signal crossover within `lookback` bars, or null. */
export function macdRecentCross(histogram, lookback = 5) {
  const last = histogram.length - 1;
  for (let ago = 0; ago < lookback; ago++) {
    const now = histogram[last - ago], before = histogram[last - ago - 1];
    if (now == null || before == null) return null;
    if (before <= 0 && now > 0) return { type: 'bullish_cross', bars_ago: ago };
    if (before >= 0 && now < 0) return { type: 'bearish_cross', bars_ago: ago };
  }
  return null;
}

export function volumeSignal(relativeVolume) {
  if (relativeVolume == null) return null;
  if (relativeVolume >= 2) return 'heavy';
  if (relativeVolume >= 1.5) return 'elevated';
  if (relativeVolume >= 0.8) return 'normal';
  return 'light';
}

export function trendStrength(adxValue) {
  if (adxValue == null) return null;
  if (adxValue >= 25) return 'strong';
  if (adxValue >= 20) return 'moderate';
  return 'weak';
}

export function stochasticZone(k) {
  if (k == null) return null;
  if (k >= 80) return 'overbought';
  if (k <= 20) return 'oversold';
  return 'neutral';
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

/**
 * A transparent technical score in [-1, 1]: the plain average of the
 * components that could be computed. Each component is itself in [-1, 1].
 * This is this tool's own arithmetic, not a third-party rating.
 */
export function technicalScore({ trend, macdHistogram, rsiValue, adxValue, plusDI, minusDI, stochK, stochD, cmfValue }) {
  const components = {};
  const trendPoints = { strong_bullish: 1, bullish: 0.5, neutral: 0, bearish: -0.5, strong_bearish: -1 };
  if (trend != null) components.ema_trend = trendPoints[trend];
  if (macdHistogram != null) components.macd = Math.sign(macdHistogram);
  if (rsiValue != null) components.rsi = clamp((rsiValue - 50) / 20, -1, 1);
  if (adxValue != null && plusDI != null && minusDI != null) components.adx = adxValue >= 20 ? Math.sign(plusDI - minusDI) : 0;
  if (stochK != null && stochD != null) components.stochastic = 0.5 * Math.sign(stochK - stochD);
  if (cmfValue != null) components.cmf = clamp(cmfValue / 0.2, -1, 1);

  const values = Object.values(components);
  if (values.length === 0) return { score: null, label: null, components: {}, method: 'equal_weight_average' };
  const score = values.reduce((a, b) => a + b, 0) / values.length;
  const label = score >= 0.25 ? 'bullish' : score <= -0.25 ? 'bearish' : 'neutral';
  for (const key of Object.keys(components)) components[key] = round(components[key], 3);
  return { score: round(score, 3), label, components, method: 'equal_weight_average' };
}

// ── Fundamentals ─────────────────────────────────────────────────────────────

const SUMMARY_MODULES = 'price,summaryDetail,defaultKeyStatistics,financialData,assetProfile';

/** Cookie pairs ("name=value") from a response's Set-Cookie headers. */
export function cookiePairs(headers) {
  let lines = typeof headers?.getSetCookie === 'function' ? headers.getSetCookie() : null;
  if (!lines || lines.length === 0) {
    // Older runtimes only expose the headers joined by commas; split where a
    // new "name=" starts, which leaves the commas inside dates alone.
    const joined = headers?.get?.('set-cookie');
    lines = joined ? joined.split(/,\s*(?=[^;,=\s]+=)/) : [];
  }
  return lines.map((line) => line.split(';')[0].trim()).filter((pair) => pair.includes('='));
}

/**
 * Fundamentals need a session: a cookie, then a "crumb" token issued for that
 * cookie. Three requests when all goes well. Returns the raw summary object.
 */
export async function fetchFundamentals(symbol, options = {}) {
  const cookie = await request(() => 'https://fc.yahoo.com/', {
    ...options,
    attempts: 2,
    anyStatus: true, // this page answers "not found" yet still sets the cookie
    read: async (response) => {
      const pairs = cookiePairs(response.headers);
      if (pairs.length === 0) throw new BriefError('auth', 'The data source did not issue a session cookie.');
      return pairs.join('; ');
    },
  });
  const crumb = await request(() => 'https://query2.finance.yahoo.com/v1/test/getcrumb', {
    ...options,
    attempts: 2,
    headers: { Cookie: cookie },
    read: async (response) => {
      const text = (await response.text()).trim();
      if (!text || text.length > 64 || /[\s<{]/.test(text)) throw new BriefError('auth', 'The data source did not issue a session token.');
      return text;
    },
  });
  const path = `/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${SUMMARY_MODULES}&crumb=${encodeURIComponent(crumb)}`;
  const json = await request(() => `https://query2.finance.yahoo.com${path}`, {
    ...options,
    attempts: 2,
    headers: { Accept: 'application/json', Cookie: cookie },
    read: readJson,
  });
  const result = json?.quoteSummary?.result?.[0];
  if (!result || typeof result !== 'object') {
    const description = json?.quoteSummary?.error?.description;
    throw new BriefError('network', description ? `The data source reported an error: ${description}` : 'The data source returned an unexpected response.');
  }
  return result;
}

// Values arrive either bare or wrapped as { raw, fmt }.
const rawOf = (x) => {
  const value = x != null && typeof x === 'object' ? x.raw : x;
  return isNum(value) ? value : null;
};
const textOf = (x) => (typeof x === 'string' && x.trim() ? x.trim() : null);
const pctOf = (x) => { const value = rawOf(x); return value == null ? null : round(value * 100, 2); };
const dateOf = (x) => { const value = rawOf(x); return value == null ? null : new Date(value * 1000).toISOString().slice(0, 10); };
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * Raw summary → { profile, fundamentals, analyst }. Anything the source does
 * not give is null; nothing is estimated. Fields ending in _pct are percent.
 * `analyst` is null when no analyst covers the stock.
 */
export function parseFundamentals(result) {
  const price = result?.price ?? {}, detail = result?.summaryDetail ?? {}, stats = result?.defaultKeyStatistics ?? {};
  const fin = result?.financialData ?? {}, asset = result?.assetProfile ?? {};
  const summary = textOf(asset.longBusinessSummary);

  const profile = {
    sector: textOf(asset.sector),
    industry: textOf(asset.industry),
    country: textOf(asset.country),
    employees: rawOf(asset.fullTimeEmployees),
    website: textOf(asset.website),
    summary: summary ? clip(summary, 600) : null,
  };
  const fundamentals = {
    currency: textOf(price.currency) ?? textOf(detail.currency),
    financial_currency: textOf(fin.financialCurrency),
    market_cap: rawOf(price.marketCap) ?? rawOf(detail.marketCap),
    enterprise_value: rawOf(stats.enterpriseValue),
    valuation: {
      trailing_pe: round(rawOf(detail.trailingPE), 2),
      forward_pe: round(rawOf(detail.forwardPE) ?? rawOf(stats.forwardPE), 2),
      peg_ratio: round(rawOf(stats.pegRatio), 2),
      price_to_book: round(rawOf(stats.priceToBook), 2),
      price_to_sales: round(rawOf(detail.priceToSalesTrailing12Months), 2),
      ev_to_ebitda: round(rawOf(stats.enterpriseToEbitda), 2),
      ev_to_revenue: round(rawOf(stats.enterpriseToRevenue), 2),
      trailing_eps: round(rawOf(stats.trailingEps), 4),
      forward_eps: round(rawOf(stats.forwardEps), 4),
      book_value_per_share: round(rawOf(stats.bookValue), 4),
    },
    profitability: {
      gross_margin_pct: pctOf(fin.grossMargins),
      operating_margin_pct: pctOf(fin.operatingMargins),
      profit_margin_pct: pctOf(fin.profitMargins),
      return_on_equity_pct: pctOf(fin.returnOnEquity),
      return_on_assets_pct: pctOf(fin.returnOnAssets),
    },
    growth: {
      revenue_growth_yoy_pct: pctOf(fin.revenueGrowth),
      earnings_growth_yoy_pct: pctOf(fin.earningsGrowth),
    },
    financial_health: {
      total_revenue: rawOf(fin.totalRevenue),
      ebitda: rawOf(fin.ebitda),
      free_cash_flow: rawOf(fin.freeCashflow),
      operating_cash_flow: rawOf(fin.operatingCashflow),
      total_cash: rawOf(fin.totalCash),
      total_debt: rawOf(fin.totalDebt),
      debt_to_equity_pct: round(rawOf(fin.debtToEquity), 2), // the source already gives percent
      current_ratio: round(rawOf(fin.currentRatio), 2),
      quick_ratio: round(rawOf(fin.quickRatio), 2),
    },
    dividend: {
      rate: round(rawOf(detail.dividendRate), 4),
      yield_pct: pctOf(detail.dividendYield),
      payout_ratio_pct: pctOf(detail.payoutRatio),
      ex_dividend_date: dateOf(detail.exDividendDate),
    },
    ownership: {
      shares_outstanding: rawOf(stats.sharesOutstanding),
      float_shares: rawOf(stats.floatShares),
      held_by_insiders_pct: pctOf(stats.heldPercentInsiders),
      held_by_institutions_pct: pctOf(stats.heldPercentInstitutions),
      short_pct_of_float: pctOf(stats.shortPercentOfFloat),
      beta: round(rawOf(detail.beta) ?? rawOf(stats.beta), 2),
    },
    reporting: {
      most_recent_quarter: dateOf(stats.mostRecentQuarter),
      last_fiscal_year_end: dateOf(stats.lastFiscalYearEnd),
    },
  };

  const analystCount = rawOf(fin.numberOfAnalystOpinions);
  const recommendation = textOf(fin.recommendationKey);
  const hasAnalysts = (analystCount != null && analystCount > 0) || rawOf(fin.targetMeanPrice) != null;
  const analyst = hasAnalysts ? {
    analyst_count: analystCount,
    recommendation: recommendation && recommendation !== 'none' ? recommendation : null,
    recommendation_mean: round(rawOf(fin.recommendationMean), 2), // 1 = strong buy … 5 = strong sell
    target_mean: round(rawOf(fin.targetMeanPrice), 4),
    target_median: round(rawOf(fin.targetMedianPrice), 4),
    target_high: round(rawOf(fin.targetHighPrice), 4),
    target_low: round(rawOf(fin.targetLowPrice), 4),
  } : null;

  return { profile, fundamentals, analyst };
}

/**
 * Notes for source figures that cannot all be right. Each check is something
 * impossible on its face, not a judgement that a figure looks unusual.
 */
export function consistencyNotes(fundamentals, analyst) {
  const notes = [];
  const { shares_outstanding: shares, float_shares: float, held_by_insiders_pct: insiders,
    held_by_institutions_pct: institutions, short_pct_of_float: short } = fundamentals?.ownership ?? {};
  if (shares > 0 && float > shares) {
    notes.push(`Inconsistent source data: float_shares (${float}) is larger than shares_outstanding (${shares}), which cannot be true of one share class. Either a figure is wrong or the two cover different share classes. Do not work out a free-float proportion from them.`);
  }
  for (const [field, value] of [['held_by_insiders_pct', insiders], ['held_by_institutions_pct', institutions], ['short_pct_of_float', short]]) {
    if (value != null && (value < 0 || value > 100)) {
      notes.push(`Inconsistent source data: ownership.${field} is ${value}, outside the range 0 to 100. Do not rely on it.`);
    }
  }
  if (analyst) {
    const { target_low: low, target_mean: mean, target_median: median, target_high: high } = analyst;
    const outside = (value) => value != null && ((low != null && value < low) || (high != null && value > high));
    if ((low != null && high != null && low > high) || outside(mean) || outside(median)) {
      notes.push(`Inconsistent source data: the analyst targets are out of order (low ${low}, mean ${mean}, median ${median}, high ${high}). Report them as given and do not draw conclusions from the range.`);
    }
  }
  return notes;
}

// ── News ─────────────────────────────────────────────────────────────────────

const NEWS_REGION = { us: 'region=US&lang=en-US', au: 'region=AU&lang=en-AU', hk: 'region=HK&lang=en-HK', cn: 'region=US&lang=en-US' };
const NEWS_LIMIT = 10;

/** The headline feed for one symbol, as XML text. One request. */
export async function fetchNews(symbol, market, options = {}) {
  const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&${NEWS_REGION[market] ?? NEWS_REGION.us}`;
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
    caveat: 'Headlines come from the feed for this symbol; some are about the wider market or other companies.',
    items: kept,
  };
}

// ── Data pack ────────────────────────────────────────────────────────────────

const MIN_BARS = 60;
const DAY = 86400;

function assertEnoughBars(resolved, bars) {
  if (bars.length < MIN_BARS) {
    throw new BriefError('insufficient_data', `Only ${bars.length} daily bars are available for ${resolved.symbol}; at least ${MIN_BARS} are needed.`);
  }
}

/**
 * Build the JSON data pack from a resolved symbol and a parsed chart.
 * `now` (Unix seconds) is a parameter so tests are deterministic.
 *
 * `fundamentals` and `news` are the outcomes of the optional fetches:
 * { ok: true, data } or { ok: false, code, message }; leave them out when the
 * section was not asked for. A failed section never fails the data pack; it
 * comes out as null with the reason in data_quality.sections.
 */
export function buildBrief(resolved, chart, { now = Math.floor(Date.now() / 1000), fundamentals, news } = {}) {
  const { meta, bars } = chart;
  assertEnoughBars(resolved, bars);
  const missing = [];
  const notes = [];
  const lastIndex = bars.length - 1;
  const last = bars[lastIndex], previous = bars[lastIndex - 1];
  const open = bars.map((b) => b.open), high = bars.map((b) => b.high), low = bars.map((b) => b.low);
  const close = bars.map((b) => b.close), volume = bars.map((b) => b.volume);

  // Value of an indicator on the latest bar; records why when it is missing.
  const latest = (field, series, barsNeeded) => {
    const value = series[lastIndex];
    if (value == null) missing.push({ field, reason: `needs ${barsNeeded} daily bars, ${bars.length} available` });
    return value ?? null;
  };

  const ema20 = latest('indicators.ema20', ema(close, 20), 20);
  const ema50 = latest('indicators.ema50', ema(close, 50), 50);
  const ema200 = latest('indicators.ema200', ema(close, 200), 200);
  if (ema200 != null && bars.length < 600) {
    notes.push(`EMA200 is computed from ${bars.length} bars; with fewer than 600 it can differ slightly from charting software.`);
  }
  const rsi14 = latest('indicators.rsi14', rsi(close, 14), 15);
  const weekly = weeklyCloses(bars);
  const rsiWeeklySeries = rsi(weekly, 14);
  const rsiWeekly = rsiWeeklySeries[rsiWeeklySeries.length - 1] ?? null;
  if (rsiWeekly == null) missing.push({ field: 'indicators.rsi14_weekly', reason: `needs 15 weeks of data, ${weekly.length} available` });
  const macdSeries = macd(close);
  const macdLine = latest('indicators.macd', macdSeries.line, 26);
  const macdSignal = latest('indicators.macd_signal', macdSeries.signal, 34);
  const macdHistogram = macdSeries.histogram[lastIndex] ?? null;
  const bands = bollinger(close, 20, 2);
  const bbUpper = latest('indicators.bollinger_upper', bands.upper, 20);
  const bbLower = bands.lower[lastIndex] ?? null;
  const bbMiddle = bands.middle[lastIndex] ?? null;
  const adxSeries = adx(high, low, close, 14);
  const adx14 = latest('indicators.adx14', adxSeries.adx, 28);
  const plusDI = adxSeries.plusDI[lastIndex] ?? null, minusDI = adxSeries.minusDI[lastIndex] ?? null;
  const atr14 = latest('indicators.atr14', atr(high, low, close, 14), 14);
  const stoch = stochastic(high, low, close, 14, 3, 3);
  const stochK = latest('indicators.stochastic_k', stoch.k, 16);
  const stochD = stoch.d[lastIndex] ?? null;
  const channel = donchian(high, low, 20);
  const donchianUpper = channel.upper[lastIndex] ?? null, donchianLower = channel.lower[lastIndex] ?? null;
  const cloud = ichimoku(high, low, 9, 26);
  const ichimokuConversion = cloud.conversion[lastIndex] ?? null, ichimokuBase = cloud.base[lastIndex] ?? null;
  const cmf20 = latest('indicators.cmf20', cmf(high, low, close, volume, 20), 20);

  // Extremes and performance over calendar windows ending at the latest bar.
  const since = (days) => bars.filter((b) => b.t > last.t - days * DAY);
  const extremes = (window) => ({
    high: Math.max(...window.map((b) => b.high)),
    low: Math.min(...window.map((b) => b.low)),
  });
  const year = extremes(since(365)), quarter = extremes(since(91));
  const spanDays = (last.t - bars[0].t) / DAY;
  if (spanDays < 360) notes.push(`Price history covers only ${Math.round(spanDays)} days, so the 52-week range is the range since listing.`);
  const performance = (days) => {
    let reference = null;
    for (let i = lastIndex; i >= 0; i--) {
      if (bars[i].t <= last.t - days * DAY) { reference = bars[i]; break; }
    }
    return reference ? (last.close / reference.close - 1) * 100 : null;
  };

  // Volume averages exclude the latest bar, so a partial session cannot drag them down.
  const meanVolume = (n) => {
    const window = volume.slice(Math.max(0, lastIndex - n), lastIndex);
    return window.length === n ? window.reduce((a, b) => a + b, 0) / n : null;
  };
  const averageVolume10 = meanVolume(10), averageVolume30 = meanVolume(30);
  const relativeVolume = averageVolume10 ? last.volume / averageVolume10 : null;

  const session = meta.currentTradingPeriod?.regular;
  const inProgress = Boolean(session && last.t >= session.start && now < session.end);
  if (inProgress) notes.push('The latest bar is a trading session still in progress: its close is the current price and its volume is partial.');
  if (chart.lastCloseFromQuote) notes.push('The latest bar had no close yet, so its close is the latest quote from the same day.');
  if (chart.quoteDate && chart.quoteDate > last.date) {
    notes.push(`The latest quote is dated ${chart.quoteDate} but the last usable daily bar is ${last.date}; the figures here are as of ${last.date}.`);
  }
  if (meta.instrumentType && meta.instrumentType !== 'EQUITY') notes.push(`This instrument is of type ${meta.instrumentType}, not a common stock.`);
  if (resolved.market_source === 'default_us') notes.push('No market was given, so the code was treated as a US listing. Check the company name before relying on this data.');

  // The source's open for a session in progress is sometimes a stale value
  // outside the day's own range; do not pass that on.
  const openUsable = last.open <= last.high && last.open >= last.low;
  if (!openUsable) {
    missing.push({ field: 'quote.open', reason: "the source's open lies outside the day's high-low range" });
    missing.push({ field: 'quote.gap_pct', reason: 'needs a usable open' });
  }

  const trend = emaTrend(last.close, ema20, ema50, ema200);
  const supports = buildLevels(last.close, [
    { value: bbLower, source: 'bollinger_lower' },
    { value: donchianLower, source: 'donchian_lower_20' },
    { value: quarter.low, source: 'low_3m' },
    { value: year.low, source: 'low_52w' },
    { value: ema200, source: 'ema200' },
    { value: ema50, source: 'ema50' },
    { value: ema20, source: 'ema20' },
  ], 'support');
  const resistances = buildLevels(last.close, [
    { value: bbUpper, source: 'bollinger_upper' },
    { value: donchianUpper, source: 'donchian_upper_20' },
    { value: quarter.high, source: 'high_3m' },
    { value: year.high, source: 'high_52w' },
    { value: ema200, source: 'ema200' },
    { value: ema50, source: 'ema50' },
    { value: ema20, source: 'ema20' },
  ], 'resistance');

  const sections = { technical: { status: 'ok' } };
  const section = (name, outcome) => {
    if (!outcome) { sections[name] = { status: 'not_requested' }; return null; }
    if (!outcome.ok) { sections[name] = { status: 'unavailable', reason_code: outcome.code, reason: outcome.message }; return null; }
    sections[name] = { status: 'ok' };
    return outcome.data;
  };
  const fundamentalData = section('fundamentals', fundamentals);
  const newsData = section('news', news);
  if (newsData && newsData.count === 0) sections.news = { status: 'empty', reason: 'The feed has no headlines for this symbol.' };
  if (newsData && newsData.count > 0 && newsData.count_last_72h === 0) {
    notes.push(`No headline is from the last 72 hours; the newest is ${Math.round(newsData.items[0].age_hours / 24)} days old.`);
  }

  let analyst = fundamentalData?.analyst ?? null;
  if (analyst) {
    const upside = (target) => (target == null ? null : round((target / last.close - 1) * 100, 2));
    analyst = { ...analyst, target_mean_vs_price_pct: upside(analyst.target_mean), target_high_vs_price_pct: upside(analyst.target_high), target_low_vs_price_pct: upside(analyst.target_low) };
  } else if (fundamentalData) {
    missing.push({ field: 'analyst', reason: 'the data source lists no analyst coverage for this symbol' });
  }
  if (fundamentalData) {
    const { currency, financial_currency: financialCurrency } = fundamentalData.fundamentals;
    if (currency && financialCurrency && currency !== financialCurrency) {
      notes.push(`The shares trade in ${currency} but the company reports in ${financialCurrency}: revenue, cash, debt and cash-flow totals are in ${financialCurrency}. Price and market value are in ${currency}; the source does not label the currency of analyst targets or per-share figures. price_to_sales, ev_to_revenue and ev_to_ebitda are given as the source computes them, which divides a ${currency} value by ${financialCurrency} totals, so they are not comparable with ordinary ratios.`);
    }
    const profitability = Object.values(fundamentalData.fundamentals.profitability), valuation = Object.values(fundamentalData.fundamentals.valuation);
    if ([...profitability, ...valuation].every((value) => value == null)) {
      notes.push('The data source returned no valuation or profitability figures for this symbol.');
    }
    notes.push(...consistencyNotes(fundamentalData.fundamentals, fundamentalData.analyst));
  }

  return {
    schema_version: SCHEMA_VERSION,
    resolved: {
      input: resolved.input,
      symbol: resolved.symbol,
      market: resolved.market,
      market_source: resolved.market_source,
      name: meta.longName ?? meta.shortName ?? null,
      exchange: meta.fullExchangeName ?? meta.exchangeName ?? null,
      currency: meta.currency ?? null,
      timezone: meta.exchangeTimezoneName ?? null,
      instrument_type: meta.instrumentType ?? null,
      last_bar_date: last.date,
      last_bar_in_progress: inProgress,
      data_as_of: isNum(meta.regularMarketTime) ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
    },
    quote: {
      price: round(last.close),
      previous_close: round(previous.close),
      change_abs: round(last.close - previous.close),
      change_pct: round((last.close / previous.close - 1) * 100, 2),
      open: openUsable ? round(last.open) : null,
      high: round(last.high),
      low: round(last.low),
      gap_pct: openUsable ? round((last.open / previous.close - 1) * 100, 2) : null,
      volume: last.volume,
      average_volume_10d: round(averageVolume10, 0),
      average_volume_30d: round(averageVolume30, 0),
      relative_volume: round(relativeVolume, 2),
      high_52w: round(year.high),
      low_52w: round(year.low),
      pct_from_high_52w: round((last.close / year.high - 1) * 100, 2),
      pct_from_low_52w: round((last.close / year.low - 1) * 100, 2),
      high_3m: round(quarter.high),
      low_3m: round(quarter.low),
      performance_pct: {
        '1m': round(performance(30), 2),
        '3m': round(performance(91), 2),
        '6m': round(performance(182), 2),
        '1y': round(performance(365), 2),
      },
    },
    indicators: {
      ema20: round(ema20), ema50: round(ema50), ema200: round(ema200),
      rsi14: round(rsi14, 2), rsi14_weekly: round(rsiWeekly, 2),
      macd: round(macdLine), macd_signal: round(macdSignal), macd_histogram: round(macdHistogram),
      bollinger_upper: round(bbUpper), bollinger_middle: round(bbMiddle), bollinger_lower: round(bbLower),
      adx14: round(adx14, 2), plus_di: round(plusDI, 2), minus_di: round(minusDI, 2),
      atr14: round(atr14), atr_pct: round(atr14 == null ? null : (atr14 / last.close) * 100, 2),
      stochastic_k: round(stochK, 2), stochastic_d: round(stochD, 2),
      donchian_upper_20: round(donchianUpper), donchian_lower_20: round(donchianLower),
      ichimoku_conversion: round(ichimokuConversion), ichimoku_base: round(ichimokuBase),
      cmf20: round(cmf20, 4),
    },
    signals: {
      ema_trend: trend,
      rsi_zone: rsiZone(rsi14),
      macd_state: macdState(macdLine, macdSignal),
      macd_recent_cross: macdRecentCross(macdSeries.histogram),
      trend_strength: trendStrength(adx14),
      trend_direction: plusDI == null || minusDI == null ? null : plusDI > minusDI ? 'up' : plusDI < minusDI ? 'down' : 'flat',
      stochastic_zone: stochasticZone(stochK),
      volume_signal: volumeSignal(relativeVolume),
    },
    levels: { supports, resistances },
    technical_score: technicalScore({
      trend, macdHistogram, rsiValue: rsi14, adxValue: adx14, plusDI, minusDI, stochK, stochD, cmfValue: cmf20,
    }),
    profile: fundamentalData?.profile ?? null,
    fundamentals: fundamentalData?.fundamentals ?? null,
    analyst,
    news: newsData,
    data_quality: {
      source: 'Yahoo Finance',
      sections,
      price_adjustment: 'split-adjusted, not dividend-adjusted',
      bars: bars.length,
      first_bar_date: bars[0].date,
      missing,
      notes,
    },
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────────

export const USAGE = `Usage: node stock.mjs <symbol> [--market us|au|hk|cn] [--no-fundamentals] [--no-news] [--compact]

Examples:
  node stock.mjs AAPL
  node stock.mjs BHP --market au        (or BHP.AX, ASX:BHP)
  node stock.mjs 700 --market hk        (or 0700.HK)
  node stock.mjs 600519                 (or 600519.SS, SSE:600519)`;

export function parseArgs(argv) {
  const options = { symbol: null, market: null, compact: false, help: false, fundamentals: true, news: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--compact') options.compact = true;
    else if (arg === '--no-fundamentals') options.fundamentals = false;
    else if (arg === '--no-news') options.news = false;
    else if (arg === '--market' || arg === '-m') {
      if (i + 1 >= argv.length) throw new BriefError('usage', '--market needs a value.');
      options.market = argv[++i];
    } else if (arg.startsWith('--market=')) options.market = arg.slice('--market='.length);
    else if (arg.startsWith('-')) throw new BriefError('usage', `Unknown option "${arg}".`);
    else if (options.symbol == null) options.symbol = arg;
    else throw new BriefError('usage', 'Give exactly one symbol.');
  }
  return options;
}

export async function run(argv, { fetchImpl, sleep, now } = {}) {
  const options = parseArgs(argv);
  if (options.help) return { help: true };
  if (!options.symbol) throw new BriefError('usage', 'No symbol given.');
  const resolved = resolveSymbol(options.symbol, options.market);
  let json;
  try {
    json = await fetchDailyChart(resolved.symbol, { fetchImpl, sleep });
  } catch (error) {
    if (error instanceof BriefError && error.code === 'not_found') {
      throw new BriefError('not_found', `No data found for ${resolved.symbol} (from "${resolved.input}"). Check the code and the market.`);
    }
    throw error;
  }
  const chart = parseChart(json);
  assertEnoughBars(resolved, chart.bars); // before spending requests on the optional sections

  // The optional sections: a failure in one is reported, never fatal.
  const attempt = async (wanted, work) => {
    if (!wanted) return undefined;
    try {
      return { ok: true, data: await work() };
    } catch (error) {
      if (error instanceof BriefError) return { ok: false, code: error.code, message: error.message };
      return { ok: false, code: 'internal', message: `Unexpected error: ${error?.message ?? error}` };
    }
  };
  const gmtOffsetSeconds = isNum(chart.meta.gmtoffset) ? chart.meta.gmtoffset : 0;
  const [fundamentals, news] = await Promise.all([
    attempt(options.fundamentals, async () => parseFundamentals(await fetchFundamentals(resolved.symbol, { fetchImpl, sleep }))),
    attempt(options.news, async () => parseNews(await fetchNews(resolved.symbol, resolved.market, { fetchImpl, sleep }), { now, gmtOffsetSeconds })),
  ]);
  const brief = buildBrief(resolved, chart, { now, fundamentals, news });
  return { brief, compact: options.compact };
}

async function main() {
  try {
    const result = await run(process.argv.slice(2));
    if (result.help) { console.log(USAGE); return; }
    console.log(JSON.stringify(result.brief, null, result.compact ? 0 : 2));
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
