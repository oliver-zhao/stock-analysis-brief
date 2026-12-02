// Checks that the skill's instructions and reference documents agree with the
// script they describe.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as stock from '../skills/stock-analysis-brief/scripts/stock.mjs';

const SKILL_DIR = fileURLToPath(new URL('../skills/stock-analysis-brief/', import.meta.url));
const read = (relative) => readFileSync(join(SKILL_DIR, relative), 'utf8');
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const skill = read('SKILL.md');
const documents = ['SKILL.md', ...readdirSync(join(SKILL_DIR, 'references')).map((name) => `references/${name}`)];

function frontmatter(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, 'SKILL.md must start with a frontmatter block');
  const fields = {};
  for (const line of match[1].split('\n')) {
    const top = line.match(/^([a-z-]+):\s*(.*)$/);
    if (top) fields[top[1]] = top[2];
  }
  return { fields, raw: match[1], body: text.slice(match[0].length) };
}

/** A complete data pack built from the synthetic fixtures. */
function fullPack() {
  const chart = stock.parseChart(JSON.parse(fixture('synthetic-chart.json')));
  const now = chart.bars.at(-1).t + 30000;
  const summary = JSON.parse(fixture('synthetic-summary.json')).quoteSummary.result[0];
  const stamp = new Date((now - 3600) * 1000).toUTCString();
  const news = stock.parseNews(fixture('synthetic-news.xml').replace(/__D\d__/g, stamp), { now });
  return stock.buildBrief({ input: 'SYNTH', symbol: 'SYNTH', market: 'us', market_source: 'option' }, chart, {
    now, fundamentals: { ok: true, data: stock.parseFundamentals(summary) }, news: { ok: true, data: news },
  });
}

test('SKILL.md frontmatter follows the Agent Skills rules', () => {
  const { fields, raw, body } = frontmatter(skill);
  assert.equal(fields.name, basename(SKILL_DIR), 'name must match the directory name');
  assert.match(fields.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(fields.name.length <= 64);
  assert.ok(fields.description.length >= 1 && fields.description.length <= 1024, `description is ${fields.description.length} characters`);
  assert.ok(fields.compatibility.length >= 1 && fields.compatibility.length <= 500);
  assert.equal(fields.license, 'MIT');
  assert.match(raw, /\n {2}openclaw:\n {4}requires:\n {6}bins: \["node"\]/, 'declares that it needs node');
  assert.ok(body.split('\n').length < 500, 'the body should stay under 500 lines');
});

test('the description says when to use the skill and names every market', () => {
  const { description } = frontmatter(skill).fields;
  for (const word of ['Use when', 'US', 'Australian', 'Hong Kong', 'Shanghai', 'Shenzhen', 'Not for']) {
    assert.ok(description.includes(word), `description should mention "${word}"`);
  }
});

test('every relative link in the skill documents points to an existing file inside the skill', () => {
  let links = 0;
  for (const document of documents) {
    for (const [, target] of read(document).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      const path = resolve(SKILL_DIR, dirname(document), target);
      assert.ok(path.startsWith(SKILL_DIR), `${document}: ${target} leaves the skill directory`);
      assert.ok(existsSync(path), `${document}: ${target} does not exist`);
      links++;
    }
  }
  assert.ok(links >= 6, `only ${links} links were checked`);
});

test('SKILL.md links to every reference document and to the script', () => {
  for (const name of readdirSync(join(SKILL_DIR, 'references'))) {
    assert.ok(skill.includes(`(references/${name})`), `SKILL.md should link references/${name}`);
  }
  assert.ok(skill.includes('node scripts/stock.mjs'));
  assert.ok(existsSync(join(SKILL_DIR, 'scripts/stock.mjs')));
});

test('SKILL.md documents exactly the options the script accepts', () => {
  const options = (text) => [...new Set(text.match(/--[a-z][a-z-]*/g))].sort();
  const usage = options(stock.USAGE);
  assert.deepEqual(usage, ['--compact', '--market', '--no-fundamentals', '--no-news']);
  assert.deepEqual(options(skill), usage);
  for (const option of usage) assert.doesNotThrow(() => stock.parseArgs(['X', option, 'us'].slice(0, option === '--market' ? 3 : 2)));
});

test('SKILL.md lists the exit codes the script uses', () => {
  const documented = [...skill.matchAll(/^\| (\d) \|/gm)].map((m) => Number(m[1])).sort();
  const used = [...new Set(Object.values(stock.EXIT_CODES))].sort();
  assert.deepEqual(documented, used);
});

test('data-pack.md mentions every field of the data pack', () => {
  const reference = read('references/data-pack.md');
  const mentioned = new Set(reference.match(/`[^`]+`/g).flatMap((span) => span.match(/[A-Za-z0-9_]+/g) ?? []));
  const keys = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { keys.add(key); walk(child); }
  };
  const pack = fullPack();
  walk(pack);
  assert.ok(keys.size > 120, `only ${keys.size} distinct keys found`);
  const undocumented = [...keys].filter((key) => !mentioned.has(key));
  assert.deepEqual(undocumented, []);
});

test('data-pack.md does not describe fields the data pack does not have', () => {
  const pack = fullPack();
  const keys = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { keys.add(key); walk(child); }
  };
  walk(pack);
  // Section-status fields only appear when a section failed.
  for (const key of ['reason_code', 'reason']) keys.add(key);
  const reference = read('references/data-pack.md');
  const firstColumn = [...reference.matchAll(/^\| ([^|]+) \|/gm)].flatMap((m) => m[1].match(/`([a-z0-9_]+)`/g) ?? []).map((s) => s.slice(1, -1));
  assert.ok(firstColumn.length > 40);
  const unknown = firstColumn.filter((name) => !keys.has(name) && !['items'].includes(name));
  assert.deepEqual(unknown, []);
});

test('glossary.md has wording for every value the script can emit', () => {
  const glossary = read('references/glossary.md');
  const values = new Set();
  for (let x = 0; x <= 100; x += 0.5) {
    values.add(stock.rsiZone(x)).add(stock.trendStrength(x)).add(stock.stochasticZone(x)).add(stock.volumeSignal(x / 20));
  }
  for (const [close, a, b, c] of [[4, 3, 2, 1], [1, 2, 3, 4], [4, 2, 3, 1], [1, 3, 2, 4], [2, 1, 3, 2.5]]) values.add(stock.emaTrend(close, a, b, c));
  for (const [line, signal] of [[1, 0], [0, 1], [1, 1]]) values.add(stock.macdState(line, signal));
  values.add(stock.macdRecentCross([-1, 1]).type).add(stock.macdRecentCross([1, -1]).type);
  for (const input of [{ rsiValue: 90 }, { rsiValue: 50 }, { rsiValue: 10 }]) values.add(stock.technicalScore(input).label);
  for (const direction of ['up', 'down', 'flat']) values.add(direction);
  for (const rating of ['strong_buy', 'buy', 'hold', 'underperform', 'sell']) values.add(rating);
  for (const status of ['ok', 'empty', 'unavailable', 'not_requested']) values.add(status);
  const pack = fullPack();
  for (const level of [...pack.levels.supports, ...pack.levels.resistances]) level.sources.forEach((source) => values.add(source));
  for (const source of ['ema20', 'ema50', 'ema200', 'bollinger_upper', 'bollinger_lower', 'donchian_upper_20', 'donchian_lower_20', 'high_3m', 'low_3m', 'high_52w', 'low_52w']) values.add(source);
  values.delete(null);
  assert.ok(values.size >= 35, `only ${values.size} values collected`);
  const missing = [...values].filter((value) => !glossary.includes(`\`${value}\``));
  assert.deepEqual(missing, []);
});

test('indicators.md describes every indicator and every score component', () => {
  const reference = read('references/indicators.md');
  const pack = fullPack();
  const covered = (name) => reference.includes(`\`${name}\``) || reference.includes(`\`${name.replace(/^[a-z]+(?=_)/, '')}\``);
  const missing = [...Object.keys(pack.indicators), ...Object.keys(pack.signals), ...Object.keys(pack.technical_score.components)].filter((name) => !covered(name));
  assert.deepEqual(missing, []);
});

test('the report template covers every section of the data pack and keeps the disclaimer', () => {
  const template = read('references/report-template.md');
  for (const section of ['resolved', 'quote', 'profile', 'fundamentals', 'indicators', 'signals', 'levels', 'news', 'analyst', 'technical_score', 'data_quality']) {
    assert.ok(template.includes(`\`${section}`), `the template should say where ${section} is used`);
  }
  assert.ok(template.includes('not investment advice'));
  assert.ok(template.includes('不构成投资建议'));
});
