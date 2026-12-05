#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const [dictionaryPath, frequencyPath] = process.argv.slice(2);
if (!dictionaryPath || !frequencyPath) {
  console.error(
    'usage: node bin/generate-spellcheck.mjs <pt_BR.dic> <pt_br_50k.txt>'
  );
  process.exit(1);
}

const WORD = /^[a-zà-öø-ÿ]{2,40}$/i;
const normalize = word => word.toLocaleLowerCase('pt-BR');
const stripAccents = word =>
  word.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const dictionaryLines = fs
  .readFileSync(dictionaryPath, 'utf8')
  .split('\n')
  .slice(1);
const frequencyLines = fs
  .readFileSync(frequencyPath, 'utf8')
  .split('\n');

const stems = new Set();
for (const line of dictionaryLines) {
  const raw = line.split('/')[0].replace(/\\\//g, '/').trim();
  if (WORD.test(raw)) stems.add(normalize(raw));
}

const suggestions = [];
const seen = new Set();
const accentedKeys = new Set();
for (const line of frequencyLines) {
  const raw = line.trim().split(/\s+/)[0];
  if (!raw || !WORD.test(raw)) continue;
  const word = normalize(raw);
  if (seen.has(word)) continue;
  seen.add(word);
  suggestions.push(word);
  if (word !== stripAccents(word)) accentedKeys.add(stripAccents(word));
  if (suggestions.length >= 50000) break;
}

// A misspelled accentless twin from the subtitle list must not win over the
// accented form: keep the accented word and drop the duplicate key.
const suggestionList = suggestions.filter(word => {
  const key = stripAccents(word);
  return word !== key || !accentedKeys.has(key);
});

const known = new Set([...stems, ...suggestionList]);
const knownText = `${[...known].sort().join('\n')}\n`;
const suggestionText = `${suggestionList.join('\n')}\n`;

const outputDir = path.resolve(
  fileURLToPath(
    new URL(
      '../app/javascript/dashboard/helper/spellcheck/generated/',
      import.meta.url
    )
  )
);
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(
  path.join(outputDir, 'known.txt.gz'),
  zlib.gzipSync(knownText, { level: 9 })
);
fs.writeFileSync(
  path.join(outputDir, 'suggestions.txt.gz'),
  zlib.gzipSync(suggestionText, { level: 9 })
);

console.log(
  JSON.stringify({
    stems: stems.size,
    suggestions: suggestionList.length,
    known: known.size,
    knownGzip: fs.statSync(path.join(outputDir, 'known.txt.gz')).size,
    suggestionsGzip: fs.statSync(path.join(outputDir, 'suggestions.txt.gz'))
      .size,
  })
);
