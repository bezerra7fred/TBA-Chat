#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, no-continue */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PT_BR_ACCENT_FORMS } from '../app/javascript/dashboard/helper/spellcheck/ptBr.js';

const [dictionaryPath, frequencyPath] = process.argv.slice(2);
if (!dictionaryPath || !frequencyPath) {
  console.error(
    'usage: node bin/generate-spellcheck.mjs <pt_BR.dic> <pt_br_50k.txt>'
  );
  process.exit(1);
}

const WORD = /^[a-zà-öø-ÿ]{2,40}$/i;
const normalize = word => word.toLocaleLowerCase('pt-BR');

const dictionaryLines = fs
  .readFileSync(dictionaryPath, 'utf8')
  .split('\n')
  .slice(1);
const frequencyLines = fs.readFileSync(frequencyPath, 'utf8').split('\n');

const stems = new Set();
for (const line of dictionaryLines) {
  const raw = line.split('/')[0].replace(/\\\//g, '/').trim();
  if (WORD.test(raw)) stems.add(normalize(raw));
}

// Keep the accentless forms on purpose: the composer chains the typo result
// through the accent list, so "vocee" -> "voce" -> "você".
// Suggestions come from the frequency list but must be valid stems: a
// misspelled subtitle form or a rare name must never win over a real word.
// The top 20k valid stems plus the accentless forms are enough for everyday
// typos and keep the candidate set unambiguous.
const suggestionSet = new Set(PT_BR_ACCENT_FORMS);
for (const line of frequencyLines) {
  const [raw, countText] = line.trim().split(/\s+/);
  const count = Number(countText);
  if (!raw || !WORD.test(raw) || !Number.isFinite(count) || count < 200) {
    continue;
  }
  const word = normalize(raw);
  if (!stems.has(word)) continue;
  suggestionSet.add(word);
  if (suggestionSet.size >= 20000) break;
}
const suggestions = [...suggestionSet];

const knownText = `${[...stems].sort().join('\n')}\n`;
const suggestionText = `${suggestions.join('\n')}\n`;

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
    suggestions: suggestions.length,
    known: stems.size,
    knownGzip: fs.statSync(path.join(outputDir, 'known.txt.gz')).size,
    suggestionsGzip: fs.statSync(path.join(outputDir, 'suggestions.txt.gz'))
      .size,
  })
);
