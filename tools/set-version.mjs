// Writes one version number to every file that carries it.
//
//   node tools/set-version.mjs 0.2.0

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const VERSIONED_FILES = ['package.json', 'plugin.json', '.claude-plugin/plugin.json'];

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
  console.error('Usage: node tools/set-version.mjs <major.minor.patch>');
  process.exit(2);
}
for (const file of VERSIONED_FILES) {
  const path = fileURLToPath(new URL(`../${file}`, import.meta.url));
  const text = readFileSync(path, 'utf8');
  const updated = text.replace(/("version":\s*")[^"]*(")/, `$1${version}$2`);
  if (updated === text && !text.includes(`"version": "${version}"`)) {
    console.error(`${file}: no "version" field found`);
    process.exit(1);
  }
  writeFileSync(path, updated);
  console.log(`${file}: ${version}`);
}
