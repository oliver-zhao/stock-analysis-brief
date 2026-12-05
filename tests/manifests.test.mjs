// Checks on the files around the skills: plugin manifests, version numbers,
// READMEs and the CI workflow.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (relative) => readFileSync(join(ROOT, relative), 'utf8');
const json = (relative) => JSON.parse(read(relative));

// The plugin is named after its first skill.
const SKILL = 'stock-analysis-brief';
const SKILLS = { 'market-close-brief': 'market.mjs', 'stock-analysis-brief': 'stock.mjs' };
const VERSIONED = ['package.json', 'plugin.json', '.claude-plugin/plugin.json'];
const READMES = ['README.md', 'README.zh-CN.md'];

test('the skills sit where plugin loaders look for them', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'skills')).sort(), Object.keys(SKILLS));
  for (const [name, script] of Object.entries(SKILLS)) {
    assert.ok(existsSync(join(ROOT, 'skills', name, 'SKILL.md')), name);
    assert.ok(existsSync(join(ROOT, 'skills', name, 'scripts', script)), name);
  }
});

test('neither script imports anything outside Node itself', async () => {
  for (const [name, script] of Object.entries(SKILLS)) {
    const source = read(`skills/${name}/scripts/${script}`);
    const imported = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    assert.ok(imported.length >= 1, name);
    assert.deepEqual(imported.filter((from) => !from.startsWith('node:')), [], name);
    assert.doesNotMatch(source, /\bimport\(|\brequire\(/, name);
  }
});

test('each skill works when its folder is copied somewhere alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stock-analysis-brief-alone-'));
  try {
    for (const [name, script] of Object.entries(SKILLS)) {
      cpSync(join(ROOT, 'skills', name), join(dir, name, name), { recursive: true });
      const run = spawnSync(process.execPath, [join(dir, name, name, 'scripts', script), '--help'], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      assert.ok(run.stdout.startsWith(`Usage: node ${script} `), name);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('both plugin manifests name the plugin after the skill and agree with each other', () => {
  const claude = json('.claude-plugin/plugin.json'), portable = json('plugin.json');
  for (const manifest of [claude, portable]) {
    assert.equal(manifest.name, SKILL);
    assert.equal(manifest.license, 'MIT');
    assert.equal(typeof manifest.author.name, 'string');
    assert.ok(manifest.description.length > 40);
    assert.equal(new URL(manifest.homepage).hostname, 'github.com');
    assert.ok(!('skills' in manifest), 'skills are found in the default skills/ directory');
    for (const name of Object.keys(SKILLS)) assert.ok(manifest.description.includes(name), `the description names ${name}`);
    assert.ok(manifest.keywords.includes('market-wrap') && manifest.keywords.includes('equity-research'));
  }
  const { $schema, ...rest } = portable;
  assert.match($schema, /^https:\/\/agent-plugins\.org\/schemas\//);
  assert.deepEqual(rest, claude);
});

test('every file that carries a version carries the same one', () => {
  const versions = VERSIONED.map((file) => json(file).version);
  assert.match(versions[0], /^\d+\.\d+\.\d+$/);
  assert.deepEqual(versions, VERSIONED.map(() => versions[0]));
});

test('tools/set-version.mjs rewrites every versioned file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stock-analysis-brief-version-'));
  try {
    for (const file of [...VERSIONED, 'tools/set-version.mjs']) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      cpSync(join(ROOT, file), join(dir, file));
    }
    const run = (...args) => spawnSync(process.execPath, [join(dir, 'tools/set-version.mjs'), ...args], { encoding: 'utf8' });
    const ok = run('9.8.7');
    assert.equal(ok.status, 0, ok.stderr);
    for (const file of VERSIONED) {
      const after = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      assert.equal(after.version, '9.8.7', file);
      assert.deepEqual({ ...after, version: null }, { ...json(file), version: null }, `${file}: nothing else may change`);
    }
    assert.equal(run('not-a-version').status, 2);
    assert.equal(run().status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the Claude Code marketplace lists the plugin at the repository root', () => {
  const marketplace = json('.claude-plugin/marketplace.json');
  assert.equal(marketplace.name, SKILL);
  assert.equal(typeof marketplace.owner.name, 'string');
  assert.equal(marketplace.plugins.length, 1);
  assert.equal(marketplace.plugins[0].name, SKILL);
  assert.equal(marketplace.plugins[0].source, './');
  assert.equal(marketplace.plugins[0].description, json('.claude-plugin/plugin.json').description);
});

test('the Codex marketplace lists the plugin with the fields Codex requires', () => {
  const marketplace = json('.agents/plugins/marketplace.json');
  assert.equal(marketplace.name, SKILL);
  assert.equal(marketplace.plugins.length, 1);
  const [entry] = marketplace.plugins;
  assert.equal(entry.name, SKILL);
  assert.deepEqual(entry.source, { source: 'local', path: './' });
  assert.equal(typeof entry.policy.installation, 'string');
  assert.equal(typeof entry.policy.authentication, 'string');
  assert.equal(typeof entry.category, 'string');
});

test('manifests carry no e-mail address', () => {
  for (const file of [...VERSIONED, '.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json']) {
    assert.doesNotMatch(read(file), /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, file);
  }
});

test('the READMEs list exactly the hosts each script contacts', () => {
  const expected = {
    'stock.mjs': ['fc.yahoo.com', 'feeds.finance.yahoo.com', 'query1.finance.yahoo.com', 'query2.finance.yahoo.com'],
    'market.mjs': ['feeds.finance.yahoo.com', 'query1.finance.yahoo.com', 'query2.finance.yahoo.com'],
  };
  for (const [name, file] of Object.entries(SKILLS)) {
    const script = read(`skills/${name}/scripts/${file}`);
    const hosts = [...new Set([...script.matchAll(/['"`](?:https:\/\/)?([a-z0-9.-]+\.yahoo\.com)/g)].map((m) => m[1]))].sort();
    assert.deepEqual(hosts, expected[file], file);
    assert.deepEqual([...script.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]).filter((host) => !hosts.includes(host)), [], `no other host appears in ${file}`);
    for (const readme of READMES) {
      // The one line of the README that says what this script contacts.
      const lines = read(readme).split('\n').filter((line) => line.startsWith(`- \`${file}\` `) && line.includes('.yahoo.com'));
      assert.equal(lines.length, 1, `${readme}: one line of hosts for ${file}`);
      const listed = [...lines[0].matchAll(/`([a-z0-9.-]+\.yahoo\.com)`/g)].map((m) => m[1]).sort();
      assert.deepEqual(listed, hosts, `${readme}: ${file}`);
    }
  }
  // The market script adds no host to the ones the stock script already uses.
  assert.deepEqual(expected['market.mjs'].filter((host) => !expected['stock.mjs'].includes(host)), []);
});

// A fetch that records the host of every request, for a whole run of the
// market script on each market.
test('a run of the market script contacts only the hosts the READMEs list for it', async () => {
  const { replay } = await import('./tools/market-fixture.mjs');
  const contacted = new Set();
  for (const code of ['us', 'au', 'hk', 'cn']) {
    const { calls, error } = await replay([code]);
    assert.equal(error, null);
    for (const call of calls) contacted.add(new URL(call.url).hostname);
  }
  const line = read('README.md').split('\n').find((text) => text.startsWith('- `market.mjs` '));
  const listed = [...line.matchAll(/`([a-z0-9.-]+\.yahoo\.com)`/g)].map((m) => m[1]);
  assert.ok(contacted.size >= 2);
  assert.deepEqual([...contacted].filter((host) => !listed.includes(host)), []);
});

test('the READMEs give the same commands in both languages', () => {
  const commands = (file) => [...read(file).matchAll(/```\n([\s\S]*?)```/g)].flatMap((m) => m[1].trim().split('\n'))
    .filter((line) => /^(claude|codex|openclaw|git|mkdir|cp|node --test) /.test(line));
  const english = commands('README.md');
  assert.ok(english.length >= 12, `${english.length} commands found`);
  for (const name of Object.keys(SKILLS)) {
    assert.ok(english.includes(`cp -R ${SKILL}/skills/${name} ~/.agents/skills/`), `a copy command for ${name}`);
    assert.ok(english.includes(`openclaw skills install ./${SKILL}/skills/${name}`), `an OpenClaw command for ${name}`);
  }
  assert.deepEqual(commands('README.zh-CN.md'), english);
  for (const line of english) {
    if (line.startsWith('claude plugin install')) assert.equal(line, `claude plugin install ${SKILL}@${json('.claude-plugin/marketplace.json').name}`);
  }
});

test('every relative link in the READMEs and the disclaimer resolves', () => {
  let links = 0;
  for (const file of [...READMES, 'DISCLAIMER.md']) {
    for (const [, target] of read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      assert.ok(existsSync(resolve(ROOT, target)), `${file}: ${target} does not exist`);
      links++;
    }
  }
  assert.ok(links >= 20, `only ${links} links were checked`);
});

test('both READMEs link both skills, both scripts and both samples', () => {
  const targets = (file) => new Set([...read(file).matchAll(/\]\(([^)#\s]+)\)/g)].map((m) => m[1]));
  for (const [readme, suffix] of [['README.md', '.md'], ['README.zh-CN.md', '.zh-CN.md']]) {
    const linked = targets(readme);
    for (const [name, script] of Object.entries(SKILLS)) {
      for (const target of [`skills/${name}`, `skills/${name}/scripts/${script}`, `skills/${name}/references/data-pack.md`]) {
        assert.ok(linked.has(target), `${readme} should link ${target}`);
      }
    }
    for (const sample of ['sample-brief', 'sample-market-brief']) assert.ok(linked.has(`examples/${sample}${suffix}`), `${readme} should link ${sample}`);
  }
});

// The two figures are what tests/replay.test.mjs measures: 5 requests for a
// normal run, 11 when every step uses all its tries.
test('the READMEs state the measured request counts', () => {
  assert.match(read('README.md'), /normally makes 5 requests .* the worst case is 11\./s);
  assert.match(read('README.zh-CN.md'), /正常发 5 个请求.*最坏情况 11 个/s);
});

// The market script's figures are measured here: a healthy run on each market,
// and a run in which every request fails.
test('the READMEs state the request counts the market script is measured to make', async () => {
  const market = await import('../skills/market-close-brief/scripts/market.mjs');
  const { replay } = await import('./tools/market-fixture.mjs');
  const kinds = (calls) => {
    const count = { history: 0, series: 0, lists: 0, news: 0 };
    for (const call of calls) {
      const { pathname } = new URL(call.url);
      if (pathname.includes('/chart/')) count.history++;
      else if (pathname.includes('/spark')) count.series++;
      else if (pathname.includes('/screener/')) count.lists++;
      else if (pathname.includes('/rss/')) count.news++;
      else assert.fail(`unexpected request ${call.url}`);
    }
    return count;
  };
  const totals = [], perKind = { history: [], series: [], lists: [], news: [] };
  let mostAtOnce = 0;
  for (const code of market.MARKET_CODES) {
    const run = await replay([code]);
    assert.equal(run.error, null);
    totals.push(run.calls.length);
    mostAtOnce = Math.max(mostAtOnce, run.mostInFlight());
    for (const [kind, n] of Object.entries(kinds(run.calls))) perKind[kind].push(n);
  }
  const range = (list) => [Math.min(...list), Math.max(...list)];
  assert.deepEqual(range(totals), [8, 9]);
  assert.deepEqual(range(perKind.history), [3, 5]);
  assert.deepEqual(range(perKind.series), [1, 1]);
  assert.deepEqual(range(perKind.lists), [1, 3]);
  assert.deepEqual(range(perKind.news), [1, 1]);
  assert.ok(mostAtOnce >= 2 && mostAtOnce <= market.MAX_CONCURRENT, `${mostAtOnce} at once`);
  assert.equal(market.MAX_CONCURRENT, 4);
  assert.equal(market.MAX_REQUESTS, 15);

  // Only the benchmark answers here, so the other steps use every try they have.
  const down = new TypeError('fetch failed');
  const failing = await replay(['us'], { 'chart:^IXIC': down, 'chart:^DJI': down, 'chart:^RUT': down, spark: down, 'list:': down, news: down });
  assert.equal(failing.error, null);
  assert.equal(failing.calls.length, market.MAX_REQUESTS);

  const english = read('README.md').replace(/\s+/g, ' ');
  assert.ok(english.includes('One market brief normally makes 8 or 9 requests (index history 3 to 5, sectors and cross-asset 1, mover lists 1 to 3, news 1), at most 4 at a time. Failed steps are retried, and a run never makes more than 15.'));
  assert.ok(read('README.zh-CN.md').includes('一次收盘简报正常发 8 到 9 个请求（指数日线 3 到 5 个、板块和跨资产 1 个、个股榜单 1 到 3 个、新闻 1 个），同时在途不超过 4 个；某一步失败会重试，一次运行最多 15 个。'));
});

test('the READMEs describe each market with what the market script is configured to fetch', async () => {
  const { MARKETS } = await import('../skills/market-close-brief/scripts/market.mjs');
  const rows = { us: ['| US |', '| 美股 |'], au: ['| Australia |', '| 澳股 |'], hk: ['| Hong Kong |', '| 港股 |'], cn: ['| Mainland China |', '| 沪深 |'] };
  for (const [code, config] of Object.entries(MARKETS)) {
    const offered = Object.values(config.movers.lists).filter(Boolean).length;
    READMES.forEach((readme, i) => {
      const row = read(readme).split('\n').find((line) => line.startsWith(rows[code][i]) && line.split('|').length === 6);
      assert.ok(row, `${readme}: a row for ${code}`);
      const [, , indices, sectors, lists] = row.split('|').map((cell) => cell.trim());
      assert.equal(indices.split(/[,、]/).length, config.indices.length, `${readme}: indices of ${code}`);
      assert.ok(sectors.startsWith(`${config.sectors.length} `), `${readme}: sectors of ${code}`);
      assert.equal(/proxies|代理/.test(sectors), config.sectors[0].kind === 'etf_proxy', `${readme}: sector kind of ${code}`);
      assert.equal(lists.split(/[,、]/).length, offered, `${readme}: lists of ${code}`);
    });
  }
});

test('the CI workflow runs every test file', () => {
  const workflow = read('.github/workflows/test.yml');
  const files = readdirSync(join(ROOT, 'tests')).filter((name) => name.endsWith('.test.mjs')).sort();
  assert.ok(files.length >= 10);
  const listed = [...workflow.matchAll(/tests\/([a-z-]+\.test\.mjs)/g)].map((m) => m[1]).sort();
  assert.deepEqual(listed, files);
  assert.match(workflow, /node: \[18, 20, 22, 24\]/);
});

// The sample briefs are written by hand from the data pack that the synthetic
// fixtures produce. This recomputes that pack and checks the figures quoted.
test('the sample briefs quote the figures the synthetic fixtures produce', async () => {
  const stock = await import('../skills/stock-analysis-brief/scripts/stock.mjs');
  const fixture = (name) => read(`tests/fixtures/${name}`);
  const chart = stock.parseChart(JSON.parse(fixture('synthetic-chart.json')));
  const now = chart.bars.at(-1).t + 30000;
  const pubDate = (hoursAgo) => new Date((now - hoursAgo * 3600) * 1000).toUTCString();
  const xml = fixture('synthetic-news.xml').replaceAll('__D1__', pubDate(2)).replaceAll('__D2__', pubDate(30))
    .replaceAll('__D3__', pubDate(1)).replaceAll('__D4__', pubDate(200)).replaceAll('__D5__', pubDate(50));
  const pack = stock.buildBrief({ input: 'SYNTH', symbol: 'SYNTH', market: 'us', market_source: 'option' }, chart, {
    now,
    fundamentals: { ok: true, data: stock.parseFundamentals(JSON.parse(fixture('synthetic-summary.json')).quoteSummary.result[0]) },
    news: { ok: true, data: stock.parseNews(xml, { now }) },
  });
  const two = (x) => String(Number(x.toFixed(2)));
  const { quote, indicators, levels, technical_score: score, fundamentals, analyst } = pack;
  const figures = [
    pack.resolved.last_bar_date, two(quote.price), two(quote.change_pct), two(quote.high_52w), two(quote.low_52w),
    two(Math.abs(quote.pct_from_high_52w)), two(quote.pct_from_low_52w), two(quote.relative_volume),
    two(indicators.ema20), two(indicators.ema50), two(indicators.ema200), two(indicators.rsi14), two(indicators.rsi14_weekly),
    two(indicators.adx14), two(indicators.stochastic_k), two(indicators.bollinger_lower), two(indicators.bollinger_upper),
    ...levels.supports.map((l) => two(l.level)), ...levels.supports.map((l) => two(l.distance_pct)),
    ...levels.resistances.slice(0, 4).map((l) => two(l.level)),
    String(score.score), ...Object.values(score.components).map(String),
    two(fundamentals.valuation.trailing_pe), two(fundamentals.valuation.forward_pe), two(fundamentals.valuation.ev_to_ebitda),
    two(fundamentals.profitability.return_on_equity_pct), two(fundamentals.financial_health.debt_to_equity_pct),
    two(analyst.target_mean), two(analyst.target_mean_vs_price_pct).replace('-', ''), String(analyst.recommendation_mean),
  ];
  assert.ok(figures.length >= 40, `${figures.length} figures`);
  for (const file of ['examples/sample-brief.md', 'examples/sample-brief.zh-CN.md']) {
    const text = read(file);
    for (const figure of figures) assert.ok(text.includes(figure), `${file} does not quote ${figure}`);
    assert.ok(existsSync(resolve(ROOT, 'examples', '../tests/fixtures')));
    assert.match(text, /\]\(\.\.\/tests\/fixtures\)/);
  }
});

// The same for the market close samples, with the fixture pack of
// tests/tools/market-fixture.mjs.
test('the sample market briefs quote the figures the synthetic fixtures produce', async () => {
  const { usPack } = await import('./tools/market-fixture.mjs');
  const pack = usPack();
  const two = (x) => String(Number(x.toFixed(2)));
  const signed = (x) => (x > 0 ? '+' : '') + two(x);
  const benchmark = pack.indices[0];
  const figures = [
    pack.market.trading_date,
    ...pack.indices.flatMap((entry) => [two(entry.close), two(entry.change_abs), `${two(entry.change_pct)}%`,
      ...Object.values(entry.performance_pct).map((x) => `${signed(x)}%`), `${two(entry.pct_from_high_52w)}%`]),
    two(benchmark.ema20), two(benchmark.ema50), two(benchmark.ema200),
    `${signed(benchmark.vs_ema20_pct)}%`, `${signed(benchmark.vs_ema50_pct)}%`, `${signed(benchmark.vs_ema200_pct)}%`,
    two(benchmark.rsi14), two(benchmark.high_52w), two(benchmark.low_52w), two(benchmark.pct_from_low_52w), two(benchmark.relative_volume),
    ...pack.benchmark_levels.supports.slice(0, 4).flatMap((level) => [two(level.level), `${signed(level.distance_pct)}%`]),
    ...pack.benchmark_levels.resistances.flatMap((level) => [two(level.level), `${signed(level.distance_pct)}%`]),
    ...pack.sectors.items.flatMap((item) => [`${signed(item.change_pct)}%`, `${signed(item.performance_pct['5d'])}%`, `${signed(item.performance_pct['1m'])}%`]),
    ...['gainers', 'losers', 'actives'].flatMap((list) => pack.movers[list].items.flatMap((item) => [item.symbol, item.name, two(item.price), `${signed(item.change_pct)}%`])),
    ...pack.cross_asset.items.flatMap((item) => [item.last_bar_date, two(item.close), item.kind === 'yield' ? `+${Math.round(item.change_abs * 100)} ` : `${signed(item.change_pct)}%`]),
  ];
  assert.ok(figures.length >= 150, `${figures.length} figures`);
  // The news items the samples use: the three recent ones about the market.
  const used = pack.news.items.filter((item) => item.age_hours <= 72 && item.publisher !== 'picks.example');
  assert.equal(used.length, 3);
  const counts = [pack.sectors.advancing, pack.sectors.declining, pack.sectors.unchanged];
  const sentences = {
    'examples/sample-market-brief.md': `${counts[0]} sectors advanced, ${counts[1]} declined, ${counts[2]} was unchanged`,
    'examples/sample-market-brief.zh-CN.md': `${counts[0]} 个板块上涨，${counts[1]} 个下跌，${counts[2]} 个持平`,
  };
  for (const [file, sentence] of Object.entries(sentences)) {
    const text = read(file);
    for (const figure of figures) assert.ok(text.includes(figure), `${file} does not quote ${figure}`);
    for (const item of used) {
      assert.ok(text.includes(`(${item.url})`), `${file} does not link ${item.url}`);
      assert.ok(text.includes(`${item.published_local}`), `${file} does not date ${item.url}`);
    }
    for (const item of pack.news.items.filter((entry) => !used.includes(entry))) assert.ok(!text.includes(item.url), `${file} should not use ${item.url}`);
    assert.ok(text.includes(sentence), `${file}: sector counts`);
    const chinese = file.endsWith('zh-CN.md');
    const amount = (x) => (!chinese ? `${(x / 1e6).toFixed(1)} m` : x >= 1e8 ? `${two(x / 1e8)} 亿` : `${two(x / 1e4)} 万`);
    for (const list of ['gainers', 'losers', 'actives']) {
      for (const item of pack.movers[list].items) assert.ok(text.includes(`| ${signed(item.change_pct)}% | ${amount(item.volume)} |`), `${file}: volume of ${item.symbol}`);
    }
    const { min_market_cap: cap, min_traded_value: traded } = pack.movers.filters;
    assert.ok(text.includes(chinese ? `USD ${cap / 1e8} 亿` : `USD ${cap / 1e9} bn`), `${file}: minimum market value`);
    assert.ok(text.includes(chinese ? `USD ${traded / 1e4} 万` : `USD ${traded / 1e6} m`), `${file}: minimum traded value`);
    // Every table row of a sector, in the order of the data pack.
    const order = pack.sectors.items.map((item) => text.indexOf(`| ${signed(item.change_pct)}% | ${signed(item.performance_pct['5d'])}% | ${signed(item.performance_pct['1m'])}% |`));
    assert.ok(order.every((at) => at > 0), `${file}: a row per sector`);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${file}: sectors in the order of the data pack`);
    // Each cross-asset row says what moment its figure belongs to, as the data pack flags it.
    for (const item of pack.cross_asset.items) {
      const rows = text.split('\n').filter((line) => line.startsWith('|') && line.includes(item.last_bar_date) && line.includes(`| ${two(item.close)}`));
      assert.equal(rows.length, 1, `${file}: one table row for ${item.symbol}`);
      const notAtClose = item.trades_past_close || !item.bar_complete;
      assert.equal(/As of the fetch|截至取数时/.test(rows[0]), notAtClose, `${file}: ${item.symbol} as of the fetch`);
      assert.equal(/still trading|仍在交易/.test(rows[0]), !item.bar_complete, `${file}: ${item.symbol} still trading`);
    }
    assert.ok(pack.cross_asset.items.some((item) => !item.bar_complete) && pack.cross_asset.items.some((item) => item.trades_past_close && item.bar_complete) && pack.cross_asset.items.some((item) => !item.trades_past_close));
    // The fetch time is the data pack's, and the fixture's close is a settled one.
    const fetched = `${pack.market.generated_at.slice(0, 10)} ${pack.market.generated_at.slice(11, 16)} UTC`;
    assert.ok(text.includes(chinese ? `取数时间 ${fetched}` : `fetched ${fetched}`), `${file}: fetch time`);
    assert.deepEqual([pack.market.session_closed, pack.market.provisional_close], [true, false]);
    assert.match(text, /\]\(\.\.\/tests\/fixtures\)/);
    assert.deepEqual(text.match(/\$/g), null, `${file}: no dollar sign`);
    assert.ok(text.includes(file.endsWith('zh-CN.md') ? '不构成投资建议' : 'not investment advice'));
  }
  // The two languages are the same brief: every decimal figure and percentage
  // appears equally often in both.
  // Amounts written with a unit differ by language (millions; 万 and 亿) and are checked above.
  const numbers = (file) => (read(file).split('\n# ')[1].replace(/\d+(?:\.\d+)? ?(?:bn|m|万|亿)/g, '').match(/[+-]?\d+\.\d+%?|[+-]?\d+%/g) ?? []).sort();
  const english = numbers('examples/sample-market-brief.md'), chinese = numbers('examples/sample-market-brief.zh-CN.md');
  assert.ok(english.length >= 150, `${english.length} numbers`);
  const tally = (list) => { const seen = new Map(); for (const n of list) seen.set(n, (seen.get(n) ?? 0) + 1); return seen; };
  const [en, zh] = [tally(english), tally(chinese)];
  const differing = [...new Set([...en.keys(), ...zh.keys()])].filter((n) => en.get(n) !== zh.get(n));
  assert.deepEqual(differing, []);
});
