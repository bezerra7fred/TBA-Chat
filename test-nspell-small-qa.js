const fs = require('fs');
const nspell = require('nspell');
const base = 'C:/Users/user/tba-chat-group-rules-work/app/javascript/dashboard/helper/spellcheck/dictionaries/';
const aff = fs.readFileSync(base + 'pt_BR.aff', 'utf8');
const full = fs.readFileSync(base + 'pt_BR.dic', 'utf8');
const lines = full.split(/\r?\n/).slice(0, 5000);
const dic = lines.join('\n');
const t0 = Date.now();
const s = nspell(aff, dic);
console.log('load_ms=' + (Date.now() - t0), 'lines=' + lines.length, 'crlf=' + ((full.match(/\r\n/g) || []).length));
for (const w of ['voce', 'nao', 'você', 'não', 'tba', 'pix']) {
  console.log(w, 'correct=' + s.correct(w), 'suggest=' + JSON.stringify((s.suggest(w) || []).slice(0, 6)));
}
