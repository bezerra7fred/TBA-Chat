const fs = require('fs');
const p = 'C:/Users/user/tba-chat-group-rules-work/app/javascript/dashboard/helper/spellcheck/dictionaries/pt_BR.dic';
const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
console.log('lines=' + lines.length);
for (const w of ['voce', 'você', 'nao', 'não', 'tba', 'pix', 'whatsapp', 'joao', 'joão']) {
  const hits = [];
  for (let i = 0; i < lines.length && hits.length < 5; i++) {
    if (lines[i] === w || lines[i].startsWith(w + '/')) hits.push(i + 1 + ':' + lines[i]);
  }
  console.log(w + ' => ' + JSON.stringify(hits));
}
