import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BriefError, cnBoard, resolveSymbol } from '../skills/stock-analysis-brief/scripts/stock.mjs';

const resolves = [
  // input, market option, expected symbol, expected market, expected source
  ['AAPL', null, 'AAPL', 'us', 'default_us'],
  ['aapl', null, 'AAPL', 'us', 'default_us'],
  ['  msft ', null, 'MSFT', 'us', 'default_us'],
  ['NASDAQ:AAPL', null, 'AAPL', 'us', 'prefix'],
  ['NYSE:BRK.B', null, 'BRK-B', 'us', 'prefix'],
  ['BRK.B', null, 'BRK-B', 'us', 'default_us'],
  ['BRK-B', null, 'BRK-B', 'us', 'default_us'],
  ['BRK/B', null, 'BRK-B', 'us', 'default_us'],
  ['AAPL', 'us', 'AAPL', 'us', 'option'],
  ['AAPL', 'US', 'AAPL', 'us', 'option'],

  ['BHP.AX', null, 'BHP.AX', 'au', 'suffix'],
  ['ASX:BHP', null, 'BHP.AX', 'au', 'prefix'],
  ['BHP', 'au', 'BHP.AX', 'au', 'option'],
  ['CBA', 'au', 'CBA.AX', 'au', 'option'],
  ['ASX:A2M', null, 'A2M.AX', 'au', 'prefix'],

  ['700', null, '0700.HK', 'hk', 'digits'],
  ['0700', null, '0700.HK', 'hk', 'digits'],
  ['00700', null, '0700.HK', 'hk', 'digits'],
  ['5', null, '0005.HK', 'hk', 'digits'],
  ['9988', null, '9988.HK', 'hk', 'digits'],
  ['09988', null, '9988.HK', 'hk', 'digits'],
  ['80700', null, '80700.HK', 'hk', 'digits'],
  ['0700.HK', null, '0700.HK', 'hk', 'suffix'],
  ['00700.HK', null, '0700.HK', 'hk', 'suffix'],
  ['HKEX:700', null, '0700.HK', 'hk', 'prefix'],
  ['700', 'hk', '0700.HK', 'hk', 'option'],

  ['600519', null, '600519.SS', 'cn', 'digits'],
  ['688981', null, '688981.SS', 'cn', 'digits'],
  ['510300', null, '510300.SS', 'cn', 'digits'],
  ['900901', null, '900901.SS', 'cn', 'digits'],
  ['000333', null, '000333.SZ', 'cn', 'digits'],
  ['300750', null, '300750.SZ', 'cn', 'digits'],
  ['159915', null, '159915.SZ', 'cn', 'digits'],
  ['200002', null, '200002.SZ', 'cn', 'digits'],
  ['600519.SS', null, '600519.SS', 'cn', 'suffix'],
  ['600519.SH', null, '600519.SS', 'cn', 'suffix'],
  ['000333.SZ', null, '000333.SZ', 'cn', 'suffix'],
  ['SSE:600519', null, '600519.SS', 'cn', 'prefix'],
  ['SZSE:000333', null, '000333.SZ', 'cn', 'prefix'],
  ['600519', 'cn', '600519.SS', 'cn', 'option'],
];

for (const [input, market, symbol, expectedMarket, source] of resolves) {
  test(`resolves "${input}"${market ? ` with --market ${market}` : ''} to ${symbol}`, () => {
    const resolved = resolveSymbol(input, market);
    assert.equal(resolved.symbol, symbol);
    assert.equal(resolved.market, expectedMarket);
    assert.equal(resolved.market_source, source);
    assert.equal(resolved.input, input.trim());
  });
}

const rejects = [
  // input, market option, expected error code, text the message must contain
  ['', null, 'usage', 'No symbol'],
  ['   ', null, 'usage', 'No symbol'],
  [null, null, 'usage', 'No symbol'],
  ['AAPL', 'jp', 'usage', 'Unknown market'],
  ['430047', null, 'unsupported', 'Beijing'],
  ['830799', null, 'unsupported', 'Beijing'],
  ['920047', null, 'unsupported', 'Beijing'],
  ['430047.BJ', null, 'unsupported', 'Beijing'],
  ['BSE:430047', null, 'unsupported', 'Beijing'],
  ['430047', 'cn', 'unsupported', 'Beijing'],
  ['7203.T', null, 'unsupported', 'Unsupported exchange suffix'],
  ['VOD.L', null, 'unsupported', 'Unsupported exchange suffix'],
  ['7203.B', null, 'unsupported', 'Unsupported exchange suffix'],
  ['SHOP.TO', null, 'unsupported', 'Unsupported exchange suffix'],
  ['TSE:7203', null, 'unsupported', 'Unknown exchange prefix'],
  ['ASX:BHP.HK', null, 'usage', 'two different markets'],
  ['BHP.AX', 'us', 'usage', '--market says US'],
  ['600519.SZ', null, 'usage', 'Shanghai'],
  ['SZSE:600519', null, 'usage', 'Shanghai'],
  ['000333.SS', null, 'usage', 'Shenzhen'],
  ['700000', null, 'unsupported', 'Cannot tell which exchange'],
  ['1234567', null, 'usage', 'not a valid stock code'],
  ['600519', 'us', 'usage', 'not a US ticker'],
  ['600519', 'hk', 'usage', 'Hong Kong'],
  ['AAPL', 'hk', 'usage', 'Hong Kong'],
  ['700', 'cn', 'usage', 'mainland China'],
  ['TOOLONGCODE', 'au', 'usage', 'ASX'],
  ['AA PL', null, 'usage', 'not a valid symbol'],
  ['$AAPL', null, 'usage', 'not a valid symbol'],
];

for (const [input, market, code, text] of rejects) {
  test(`rejects ${JSON.stringify(input)}${market ? ` with --market ${market}` : ''} as ${code}`, () => {
    assert.throws(() => resolveSymbol(input, market), (error) => {
      assert.ok(error instanceof BriefError, `expected BriefError, got ${error}`);
      assert.equal(error.code, code);
      assert.ok(error.message.includes(text), `message "${error.message}" should mention "${text}"`);
      return true;
    });
  });
}

test('cnBoard classifies mainland codes by their leading digits', () => {
  assert.equal(cnBoard('600519'), 'SS');
  assert.equal(cnBoard('688981'), 'SS');
  assert.equal(cnBoard('000333'), 'SZ');
  assert.equal(cnBoard('301236'), 'SZ');
  assert.equal(cnBoard('430047'), 'bj');
  assert.equal(cnBoard('830799'), 'bj');
  assert.equal(cnBoard('920047'), 'bj');
  assert.equal(cnBoard('700000'), null);
});
