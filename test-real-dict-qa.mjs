import fs from 'fs';
import zlib from 'zlib';
import { createTypoEngine } from 'file:///C:/Users/user/tba-chat-group-rules-work/app/javascript/dashboard/helper/spellcheck/typoEngine.js';

const base = 'C:/Users/user/tba-chat-group-rules-work/app/javascript/dashboard/helper/spellcheck/generated/';
const known = zlib.gunzipSync(fs.readFileSync(base + 'known.txt.gz')).toString('utf8').split('\n');
const suggestions = zlib.gunzipSync(fs.readFileSync(base + 'suggestions.txt.gz')).toString('utf8').split('\n').filter(Boolean);
const engine = createTypoEngine({ known, suggestions });
console.log('known=' + known.length + ' suggestions=' + suggestions.length);
for (const w of ['vocee', 'naoo', 'mensgaem', 'mensage', 'configuracaoo', 'reuniaoo', 'trabalhho', 'notificacaoo', 'autenticacaoo', 'casa', 'esta', 'porem', 'caza', 'cas', 'xyzabc', 'Joao', 'TBA', 'vocee2', 'naoto']) {
  console.log(w + ' -> ' + JSON.stringify(engine.correct(w)));
}
