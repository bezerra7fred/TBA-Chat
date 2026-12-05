// Conservative one-edit suggestion engine.
//
// `known` is every valid stem (so a real word is never touched). `suggestions`
// is the frequent-word list, used only to offer a correction for an unknown
// word. The correction is accepted only for a missing/extra/swapped letter and
// only when there is exactly one candidate; a single wrong letter is left as
// typed because it can point to another valid word.

const editKind = (first, second) => {
  if (first === second) return 'none';

  const [short, long] =
    first.length <= second.length ? [first, second] : [second, first];

  if (long.length - short.length === 1) {
    let shortIndex = 0;
    let longIndex = 0;

    while (shortIndex < short.length && short[shortIndex] === long[longIndex]) {
      shortIndex += 1;
      longIndex += 1;
    }
    longIndex += 1;
    while (shortIndex < short.length && short[shortIndex] === long[longIndex]) {
      shortIndex += 1;
      longIndex += 1;
    }

    return shortIndex === short.length && longIndex === long.length
      ? 'insertion'
      : 'other';
  }

  if (first.length !== second.length) return 'other';

  const differences = [];
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) differences.push(index);
  }

  if (differences.length === 1) return 'substitution';

  const [left, right] = differences;
  if (
    differences.length === 2 &&
    right === left + 1 &&
    first[left] === second[right] &&
    first[right] === second[left]
  ) {
    return 'transposition';
  }

  return 'other';
};

export const createTypoEngine = ({ known, suggestions }) => {
  const knownWords = known instanceof Set ? known : new Set(known);
  const byLength = new Map();

  suggestions.forEach(word => {
    if (!word) return;
    if (!byLength.has(word.length)) byLength.set(word.length, []);
    byLength.get(word.length).push(word);
  });

  const correct = word => {
    if (!word || word.length < 3 || knownWords.has(word)) return null;

    const candidates = [];
    const lengths = [word.length - 1, word.length, word.length + 1];

    for (let lengthIndex = 0; lengthIndex < lengths.length; lengthIndex += 1) {
      const bucket = byLength.get(lengths[lengthIndex]);

      if (bucket) {
        for (let index = 0; index < bucket.length; index += 1) {
          const candidate = bucket[index];
          if (candidate !== word) {
            const kind = editKind(word, candidate);
            if (kind === 'insertion' || kind === 'transposition') {
              candidates.push(candidate);
              // More than one plausible correction: leave the word as typed.
              if (candidates.length > 1) return null;
            }
          }
        }
      }
    }

    return candidates.length === 1 ? candidates[0] : null;
  };

  return { correct };
};
