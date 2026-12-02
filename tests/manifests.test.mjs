// Checks on the files around the skill: plugin manifests, version numbers,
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

const SKILL = 'stock-analysis-brief';
const VERSIONED = ['package.json', 'plugin.json', '.claude-plugin/plugin.json'];
const READMES = ['README.md', 'README.zh-CN.md'];

test('the skill sits where plugin loaders look for it', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'skills')), [SKILL]);
  assert.ok(existsSync(join(ROOT, 'skills', SKILL, 'SKILL.md')));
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

test('the READMEs list exactly the hosts the script contacts', () => {
  const script = read(`skills/${SKILL}/scripts/stock.mjs`);
  const hosts = [...new Set([...script.matchAll(/['"`](?:https:\/\/)?([a-z0-9.-]+\.yahoo\.com)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(hosts, ['fc.yahoo.com', 'feeds.finance.yahoo.com', 'query1.finance.yahoo.com', 'query2.finance.yahoo.com']);
  assert.deepEqual([...script.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]).filter((host) => !hosts.includes(host)), [], 'no other host appears in the script');
  for (const readme of READMES) {
    const listed = [...new Set([...read(readme).matchAll(/`([a-z0-9.-]+\.yahoo\.com)`/g)].map((m) => m[1]))].sort();
    assert.deepEqual(listed, hosts, readme);
  }
});

test('the READMEs give the same commands in both languages', () => {
  const commands = (file) => [...read(file).matchAll(/```\n([\s\S]*?)```/g)].flatMap((m) => m[1].trim().split('\n'))
    .filter((line) => /^(claude|codex|openclaw|git|mkdir|cp|node --test) /.test(line));
  const english = commands('README.md');
  assert.ok(english.length >= 9, `${english.length} commands found`);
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
  assert.ok(links >= 12, `only ${links} links were checked`);
});

// The two figures are what tests/replay.test.mjs measures: 5 requests for a
// normal run, 11 when every step uses all its tries.
test('the READMEs state the measured request counts', () => {
  assert.match(read('README.md'), /normally makes 5 requests .* the worst case is 11\./s);
  assert.match(read('README.zh-CN.md'), /正常发 5 个请求.*最坏情况 11 个/s);
});

test('the CI workflow runs every test file', () => {
  const workflow = read('.github/workflows/test.yml');
  const files = readdirSync(join(ROOT, 'tests')).filter((name) => name.endsWith('.test.mjs')).sort();
  assert.ok(files.length >= 6);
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
