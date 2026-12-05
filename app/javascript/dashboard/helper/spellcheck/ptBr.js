// Offline pt-BR spell checker.
//
// The Hunspell dictionary and nspell are imported dynamically, so Vite keeps
// them in a separate chunk: the first render never downloads the dictionary,
// and nothing leaves the browser. Follows the VERO dictionary, shipped under
// the LGPLv3/MPL terms in `dictionaries/pt_BR.LICENSE.txt`.
let spellcheckerPromise = null;

export const loadPtBrSpellchecker = () => {
  if (!spellcheckerPromise) {
    spellcheckerPromise = Promise.all([
      import('./dictionaries/pt_BR.aff?raw'),
      import('./dictionaries/pt_BR.dic?raw'),
      import('nspell'),
    ])
      .then(([aff, dic, nspellModule]) => {
        const nspell = nspellModule.default || nspellModule;
        return nspell(aff.default, dic.default);
      })
      .catch(error => {
        // Let a later attempt retry instead of caching the failure.
        spellcheckerPromise = null;
        throw error;
      });
  }
  return spellcheckerPromise;
};
