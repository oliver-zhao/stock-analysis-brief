// Checks that the market-close-brief instructions and reference documents
// agree with the script they describe.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as market from '../skills/market-close-brief/scripts/market.mjs';
import { auPack, NOW, ok, replay, usInputs, usPack } from './tools/market-fixture.mjs';

const SKILL_DIR = fileURLToPath(new URL('../skills/market-close-brief/', import.meta.url));
const read = (relative) => readFileSync(join(SKILL_DIR, relative), 'utf8');
const stockSkill = readFileSync(new URL('../skills/stock-analysis-brief/SKILL.md', import.meta.url), 'utf8');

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

/** Data packs that between them show every field the script can emit. */
function packs() {
  const inputs = usInputs();
  return [
    usPack(),
    usPack((i) => {
      i.movers.gainers = { ok: false, code: 'network', message: 'x' };
      i.news = { ok: false, code: 'network', message: 'x' };
      i.charts['^RUT'].data.bars.splice(0, 599);
    }),
    usPack((i) => { i.spark = { ok: false, code: 'network', message: 'x' }; delete i.movers; }),
    market.buildPack('cn', { charts: { '000001.SS': inputs.charts['^GSPC'] }, spark: inputs.spark, movers: { actives: ok([]) } }, { now: NOW }),
    auPack(),
  ];
}
function keysOf(values) {
  const keys = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { keys.add(key); walk(child); }
  };
  values.forEach(walk);
  return keys;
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
  // The same fields, in the same order, as the other skill in this repository.
  const keysIn = (text) => frontmatter(text).raw.split('\n').map((line) => line.replace(/:.*$/, ':'));
  assert.deepEqual(keysIn(skill), keysIn(stockSkill));
});

test('the description says when to use the skill, names every market and hands single stocks to the other skill', () => {
  const { description } = frontmatter(skill).fields;
  for (const word of ['Use when', 'US', 'Australian', 'ASX', 'Hong Kong', 'Shanghai', 'Shenzhen', 'market wrap', '收盘简报', 'A 股', 'Not for', 'single stock', 'stock-analysis-brief', 'screening', 'intraday', 'trading instructions']) {
    assert.ok(description.includes(word), `description should mention "${word}"`);
  }
  // A colon followed by a space would end the value in YAML.
  assert.ok(!description.includes(': '), 'the description must stay a plain one-line YAML value');
  const other = frontmatter(stockSkill).fields.description;
  assert.ok(other.includes('one listed stock'));
  for (const phrase of ['market wrap', 'market close', '收盘']) assert.ok(!other.includes(phrase), `the single-stock skill should not claim "${phrase}"`);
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

test('the skill folder is exactly the documented set of files', () => {
  const list = (dir) => readdirSync(join(SKILL_DIR, dir)).sort();
  assert.deepEqual(list('.'), ['SKILL.md', 'references', 'scripts']);
  assert.deepEqual(list('references'), ['data-pack.md', 'glossary.md', 'report-template.md']);
  assert.deepEqual(list('scripts'), ['market.mjs']);
});

test('SKILL.md links to every reference document and to the script', () => {
  for (const name of readdirSync(join(SKILL_DIR, 'references'))) {
    assert.ok(skill.includes(`(references/${name})`), `SKILL.md should link references/${name}`);
  }
  assert.ok(skill.includes('node scripts/market.mjs <us|au|hk|cn>'));
  assert.ok(existsSync(join(SKILL_DIR, 'scripts/market.mjs')));
});

test('SKILL.md says where the script is in the same words as the other skill', () => {
  const paragraph = stockSkill.match(/`scripts\/stock\.mjs` is relative to[\s\S]*?\n\n/);
  assert.ok(paragraph, 'the other skill explains where its script is');
  assert.ok(skill.includes(paragraph[0].replaceAll('stock.mjs', 'market.mjs')));
  assert.ok(skill.includes('Paths in this file are relative to the directory this file is in.'));
});

test('SKILL.md documents exactly the options and markets the script accepts', () => {
  const options = (text) => [...new Set(text.match(/--[a-z][a-z-]*/g))].sort();
  const usage = options(market.USAGE);
  assert.deepEqual(usage, ['--compact', '--no-movers', '--no-news']);
  assert.deepEqual(options(skill), usage);
  for (const option of usage) assert.doesNotThrow(() => market.parseArgs(['us', option]));
  const codes = [...skill.matchAll(/^\| [^|]+ \| `([a-z]{2})` \|$/gm)].map((m) => m[1]);
  assert.deepEqual(codes, market.MARKET_CODES);
  for (const code of market.MARKET_CODES) assert.ok(market.USAGE.includes(`\n  ${code}  `), `the usage text lists ${code}`);
});

test('SKILL.md lists the exit codes the script uses', () => {
  const documented = [...skill.matchAll(/^\| (\d) \|/gm)].map((m) => Number(m[1])).sort();
  // 1 is what the script exits with on an error it has no code for; a test
  // in market.test.mjs runs the command line into one.
  const used = [1, ...new Set(Object.values(market.EXIT_CODES))].sort();
  assert.deepEqual(documented, used);
  const row = (code) => skill.split('\n').find((line) => line.startsWith(`| ${code} |`));
  assert.ok(row(market.EXIT_CODES.runtime).includes('Node.js 18 or newer'));
  assert.ok(row(market.EXIT_CODES.auth).includes('refusing the request'), 'exit 4 also covers a refused request');
  assert.ok(row(1).includes('Do not retry'));
});

test('SKILL.md and the template say what to do for each state of the session, and for a close that is provisional', () => {
  const template = read('references/report-template.md');
  const states = new Set();
  const provisional = new Set();
  const inputs = () => usInputs();
  const close = inputs().charts['^GSPC'].data.meta.currentTradingPeriod.regular.end;
  const cases = [
    usPack(),
    usPack(undefined, { now: close - 600 }),
    usPack(undefined, { now: close + 600 }),
    usPack((i) => { delete i.charts['^GSPC'].data.meta.currentTradingPeriod; }),
  ];
  for (const pack of cases) { states.add(pack.market.session_closed); provisional.add(pack.market.provisional_close); }
  assert.deepEqual([...states], [true, false, null]);
  assert.deepEqual([...provisional], [false, true, null]);
  for (const [name, text] of [['SKILL.md', skill], ['report-template.md', template]]) {
    for (const value of states) assert.ok(text.includes(`\`${value}\``), `${name} should say what to do when session_closed is ${value}`);
    for (const field of ['market.session_closed', 'market.provisional_close', 'market.generated_at', 'market.data_as_of', 'trades_past_close', 'bar_complete']) {
      assert.ok(text.includes(field), `${name} should mention ${field}`);
    }
  }
  assert.ok(skill.replace(/\s+/g, ' ').includes('Treat anything other than `true` as not closed.'));
  assert.ok(template.replace(/\s+/g, ' ').includes('Write "closed" only when it is `true`.'));
  // Each state has its own instruction in the template, not just a mention.
  const flat = template.replace(/\s+/g, ' ');
  assert.ok(flat.includes('- `false`: say the session is still open, that this is not a closing brief yet'));
  assert.ok(flat.includes('- `null`: the source did not say whether the session has closed. Say that it is not known'));
  assert.ok(flat.includes('If `market.provisional_close` is true, add a line directly under the header'));
  // And the rule for cross-asset figures that are not readings at the close names the two fields that decide it.
  const rule = 'whose `trades_past_close` is true or whose `bar_complete` is false';
  assert.ok(flat.includes(`Items ${rule} are not readings at this market's close`));
  assert.ok(flat.includes(`A cross-asset item ${rule} does not belong in this paragraph`));
  assert.ok(skill.replace(/\s+/g, ' ').includes(`A cross-asset item ${rule} is not a reading at this market's close`));
  for (const phrase of ['刚收盘，数字可能还不是最终收盘值', '尚不能确认该交易日是否已收盘', '截至取数时', 'as of the fetch', 'may not be the final closing values']) {
    assert.ok(template.replace(/\s+/g, ' ').includes(phrase), `the template should give the wording "${phrase}"`);
  }
  // The fetch time comes from the data pack, not from the writer's idea of today.
  for (const placeholder of ['<today>', '<今天>']) assert.ok(!template.includes(placeholder), placeholder);
  assert.ok(read('references/data-pack.md').includes('`generated_at`'));
});

test('SKILL.md states the request counts that the script is measured to make', async () => {
  const words = { 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 15: 'fifteen' };
  const counts = [];
  for (const code of market.MARKET_CODES) counts.push((await replay([code])).calls.length);
  const least = Math.min(...counts), most = Math.max(...counts);
  const sentence = skill.replace(/\s+/g, ' ');
  assert.ok(sentence.includes(`It makes ${words[least]} or ${words[most]} web requests, never more than ${words[market.MAX_REQUESTS]},`), `expected ${least} or ${most}, at most ${market.MAX_REQUESTS}`);
});

test('data-pack.md mentions every field of the data pack', () => {
  const reference = read('references/data-pack.md');
  const mentioned = new Set(reference.match(/`[^`]+`/g).flatMap((span) => span.match(/[A-Za-z0-9_]+/g) ?? []));
  const keys = keysOf(packs());
  // Index symbols are keys of nothing; the performance windows are.
  assert.ok(keys.size > 90, `only ${keys.size} distinct keys found`);
  assert.deepEqual([...keys].filter((key) => !mentioned.has(key)), []);
});

test('data-pack.md does not describe fields the data pack does not have', () => {
  const keys = keysOf(packs());
  const reference = read('references/data-pack.md');
  const firstColumn = [...reference.matchAll(/^\| ([^|]+) \|/gm)].flatMap((m) => m[1].match(/`([a-z0-9_]+)`/g) ?? []).map((s) => s.slice(1, -1));
  assert.ok(firstColumn.length > 60, `${firstColumn.length} fields in the tables`);
  assert.deepEqual(firstColumn.filter((name) => !keys.has(name)), []);
});

test('data-pack.md gives the thresholds the script applies', () => {
  const reference = read('references/data-pack.md').replace(/\s+/g, ' ');
  const pack = usPack();
  assert.ok(reference.includes(`at least ${{ 4: 'four' }[market.CROSS_ASSET_LEAD_HOURS]} hours`));
  assert.ok(pack.cross_asset.selection.includes(`at least ${market.CROSS_ASSET_LEAD_HOURS} hours`));
  // The volume guard: 50 times is still a reading, a little more is withheld.
  const bars = (latest) => [...new Array(25).fill(1000), latest].map((volume) => ({ volume }));
  assert.equal(market.volumeReading(bars(50000)).relative_volume, 50);
  assert.equal(market.volumeReading(bars(50001)).relative_volume, null);
  assert.ok(reference.includes('more than 50 times the 20-day average or less than a fiftieth of it'));
  assert.ok(reference.includes('exactly the same daily volumes as an index listed before it'));
  assert.ok(reference.includes(`The first ${{ 5: 'five' }[pack.movers.filters.kept_per_list]} that passed`));
  // The session and the cross-asset timing rules.
  assert.ok(reference.includes(`is true for ${{ 120: 'two hours' }[market.PROVISIONAL_CLOSE_MINUTES]} after the scheduled end`));
  assert.ok(reference.includes(`stamped more than ${{ 5: 'five' }[market.EARLY_QUOTE_TOLERANCE_MINUTES]} minutes before the scheduled end`));
  assert.ok(reference.includes(`goes on trading more than ${market.CLOSE_TOLERANCE_MINUTES} minutes after this market's session ended`));
  const gaps = market.MARKET_CODES.map((code) => market.MARKETS[code].maxGapDays);
  assert.ok(reference.includes(`more than ${gaps[0]} calendar days for the US, ${gaps[1]} for Australia, ${gaps[2]} for Hong Kong, ${gaps[3]} for mainland China, and ${market.CROSS_ASSET_MAX_GAP_DAYS} for cross-asset items`));
  const counts = Object.values(market.MARKETS).map((m) => m.sectors.length);
  assert.deepEqual(counts, [11, 11, 4, 12]);
  assert.ok(reference.includes('eleven sector funds for the US, eleven S&P/ASX 200 sector indices for Australia, four Hang Seng sub-indices for Hong Kong, twelve industry funds for mainland China'));
});

test('glossary.md has wording for every value and every name the script can emit', () => {
  const glossary = read('references/glossary.md');
  const values = new Set();
  for (let x = 0; x <= 100; x += 0.5) values.add(market.rsiZone(x)).add(market.volumeSignal(x / 20));
  for (const [close, a, b, c] of [[4, 3, 2, 1], [1, 2, 3, 4], [4, 2, 3, 1], [1, 3, 2, 4], [2, 1, 3, 2.5]]) values.add(market.emaTrend(close, a, b, c));
  const all = packs();
  for (const pack of all) {
    for (const entry of pack.indices) values.add(entry.change_basis);
    for (const level of [...pack.benchmark_levels.supports, ...pack.benchmark_levels.resistances]) level.sources.forEach((source) => values.add(source));
    for (const section of Object.values(pack.data_quality.sections)) values.add(section.status);
    for (const item of pack.sectors?.items ?? []) values.add(item.kind);
    for (const item of pack.cross_asset?.items ?? []) values.add(item.kind);
    for (const list of ['gainers', 'losers', 'actives']) {
      const entry = pack.movers?.[list];
      if (!entry) continue;
      values.add(list).add(entry.status);
      if (entry.reason_code === 'not_offered') values.add(entry.reason_code);
      Object.keys(entry.dropped ?? {}).forEach((reason) => values.add(reason));
    }
  }
  for (const config of Object.values(market.MARKETS)) config.sectors.forEach((entry) => values.add(entry.kind));
  Object.values(market.CROSS_ASSETS).forEach((entry) => values.add(entry.kind));
  market.MARKET_CODES.forEach((code) => values.add(code));
  values.delete(null);
  assert.ok(values.size >= 45, `only ${values.size} values collected`);
  assert.deepEqual([...values].filter((value) => !glossary.includes(`\`${value}\``)), []);

  const names = new Set();
  for (const config of Object.values(market.MARKETS)) {
    names.add(config.name);
    for (const entry of [...config.indices, ...config.sectors]) names.add(entry.name);
  }
  Object.values(market.CROSS_ASSETS).forEach((entry) => names.add(entry.name));
  assert.ok(names.size >= 55, `only ${names.size} names collected`);
  assert.deepEqual([...names].filter((name) => !glossary.includes(`| ${name} |`)), []);
});

test('the report template covers every section of the data pack and keeps the disclaimer', () => {
  const template = read('references/report-template.md');
  for (const section of Object.keys(usPack())) {
    if (section === 'schema_version') continue;
    assert.ok(template.includes(`\`${section}`), `the template should say where ${section} is used`);
  }
  assert.ok(template.includes('not investment advice'));
  assert.ok(template.includes('不构成投资建议'));
  assert.ok(template.includes('Do not put a dollar sign in front of amounts'));
  const titles = [...template.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(titles, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('no document of the skill puts a dollar sign in front of an amount', () => {
  for (const document of documents) {
    const amounts = read(document).match(/\$\s?\d[\d,.]*/g) ?? [];
    // The template shows one such amount as the thing not to write.
    assert.deepEqual(amounts, document === 'references/report-template.md' ? ['$37.03'] : [], document);
  }
});
