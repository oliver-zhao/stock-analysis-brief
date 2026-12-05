// Preloaded by tests/market.test.mjs (node --require) to stand in for fetch
// when the script is run as a real command, so exit codes can be checked
// without the network. STUB_FETCH picks how every request is answered.

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const mode = process.env.STUB_FETCH;
const fixture = () => JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'synthetic-market.json'), 'utf8'));
const answer = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: () => null },
  json: async () => body,
  text: async () => JSON.stringify(body),
});

// 'broken': an answer whose content cannot even be looked at, which the script
// has no error of its own for.
const broken = () => ({ chart: { get result() { throw new TypeError('stub: unreadable answer'); } } });

globalThis.fetch = mode === 'no-fetch' ? undefined : async (url) => {
  if (mode === 'offline') throw new Error('getaddrinfo ENOTFOUND');
  if (mode === 'broken') return answer(200, broken());
  if (mode === 'rate-limited') return answer(429, {});
  if (mode === 'not-found') return answer(404, {});
  const { pathname, searchParams } = new URL(url);
  const data = fixture();
  if (pathname.startsWith('/v8/finance/chart/')) {
    const symbol = decodeURIComponent(pathname.slice('/v8/finance/chart/'.length));
    const chart = data.charts[symbol] ?? data.charts['^GSPC'];
    if (mode === 'one-bar') {
      const result = chart.chart.result[0];
      result.timestamp = result.timestamp.slice(-1);
      for (const key of Object.keys(result.indicators.quote[0])) result.indicators.quote[0][key] = result.indicators.quote[0][key].slice(-1);
    }
    return answer(200, chart);
  }
  if (pathname === '/v8/finance/spark') return answer(200, data.spark);
  const id = searchParams.get('scrIds') ?? '';
  return answer(200, data.screeners[id.includes('gainers') ? 'gainers' : id.includes('losers') ? 'losers' : 'actives']);
};
