const fs = require('fs');
const nspell = require('nspell');
const base = 'C:/Users/user/tba-chat-group-rules-work/app/javascript/dashboard/helper/spellcheck/dictionaries/';
const aff = fs.readFileSync(base + 'pt_BR.aff', 'utf8');
const dic = fs.readFileSync(base + 'pt_BR.dic', 'utf8');
const s = nspell(aff, dic);
for (const w of ['voce', 'nao', 'esta', 'tba', 'whatsapp', 'pix', 'joao', 'Joao', 'TBA', 'voce2']) {
  console.log(w, 'correct=' + s.correct(w), 'suggest=' + JSON.stringify((s.suggest(w) || []).slice(0, 6)));
}
console.log('crlf_aff=' + (aff.match(/\r\n/g) || []).length, 'crlf_dic=' + (dic.match(/\r\n/g) || []).length);
