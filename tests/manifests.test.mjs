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
