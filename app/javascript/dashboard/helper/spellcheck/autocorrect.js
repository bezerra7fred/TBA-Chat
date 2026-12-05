import { Plugin, TextSelection } from 'prosemirror-state';
import { closeHistory } from 'prosemirror-history';

// Characters that close a word. The correction only runs on one of these, so
// the word is never touched in the middle of typing.
const WORD_END_CHARS = new Set([
  ' ',
  '\n',
  '\t',
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  '…',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '"',
  "'",
  '“',
  '”',
  '’',
]);

const WORD_AT_END = /[\p{L}]+$/u;
const LAST_TOKEN = /\S*$/;
const URL_LIKE = /[:/\\@]/;
const DOMAIN_LIKE = /\.\p{L}{2,}/u;
// Mention, hashtag and command triggers mark words the user picked, not typed.
const TRIGGER_PREFIXES = new Set(['@', '#', '/', '{{']);
// Marks and blocks whose text is intentional: links and code must never be
// corrected, including a fenced code block.
const PROTECTED_MARKS = new Set(['code', 'link']);
const PROTECTED_NODES = new Set(['code_block']);

const startsWithUppercase = word => {
  const [first] = word;
  return first === first.toUpperCase() && first !== first.toLowerCase();
};

export const isCorrectableWord = (word, before = '') => {
  if (!word || word.length < 3) return false;
  // Names and acronyms are left alone: capitalization is the user's signal.
  if (startsWithUppercase(word)) return false;
  if (/\d/.test(word)) return false;
  if (TRIGGER_PREFIXES.has(before.slice(-1))) return false;

  const tokenBefore = before.match(LAST_TOKEN)?.[0] || '';
  const token = `${tokenBefore}${word}`;
  if (
    URL_LIKE.test(token) ||
    token.startsWith('www.') ||
    DOMAIN_LIKE.test(token)
  )
    return false;

  return true;
};

// Returns the word that ends at `pos`, or null when it is not safe to change.
export const getWordToCorrect = (state, pos) => {
  const $pos = state.doc.resolve(pos);
  const { parent } = $pos;
  if (!parent.isTextblock) return null;
  if ($pos.marks().some(mark => PROTECTED_MARKS.has(mark.type.name)))
    return null;

  let depth = $pos.depth;
  while (depth > 0) {
    if (PROTECTED_NODES.has($pos.node(depth).type.name)) return null;
    depth -= 1;
  }

  const textBefore = parent.textBetween(0, $pos.parentOffset, '\n', '\ufffc');
  const match = textBefore.match(WORD_AT_END);
  if (!match) return null;

  const word = match[0];
  const before = textBefore.slice(0, textBefore.length - word.length);
  if (!isCorrectableWord(word, before)) return null;

  return { from: pos - word.length, to: pos, text: word };
};

// The first suggestion is only accepted when it keeps the typed first letter;
// this blocks wild replacements for slang and half-typed words.
export const suggestCorrection = (spell, word) => {
  if (!spell || typeof spell.suggest !== 'function') return null;
  if (typeof spell.correct === 'function' && spell.correct(word)) return null;
  const suggestions = spell.suggest(word) || [];
  return suggestions.find(item => item?.[0] === word[0]) || null;
};

// Auto-correct runs when the user closes the word. A silent failure leaves the
// editor untouched: the fallback is the native underline, never a broken doc.
export const createAutocorrectPlugin = ({
  isEnabled,
  getSpellchecker,
  getAsyncCorrector,
  onCorrect,
} = {}) => {
  // Words the user restored by hand (Ctrl+Z or retyping) are left alone for the
  // rest of the session.
  const skippedWords = new Set();
  const corrections = new Map();

  // The dictionary lives in a worker. Its answer can arrive after the boundary
  // was inserted, so it is applied only when the cursor is still right after
  // the same word and nothing was edited in between.
  const applyAsyncCorrection = (view, target, word, correction) => {
    if (!correction || correction === word || !view.docView) return;

    const { state } = view;
    if (state.selection.from !== target.to + 1) return;

    const current = getWordToCorrect(state, target.to);
    if (!current || current.text !== word) return;

    // The dictionary works on accentless forms (voce, nao); run the accent
    // list on its result so "vocee" -> "voce" -> "você" in one undo step.
    let finalWord = correction;
    const spell = getSpellchecker?.();
    if (spell) {
      const accented = suggestCorrection(spell, finalWord);
      if (accented) finalWord = accented;
    }
    if (finalWord === word) return;

    try {
      const { tr } = state;
      closeHistory(tr);
      tr.insertText(finalWord, target.from, target.to);
      view.dispatch(tr);
    } catch {
      return;
    }

    corrections.set(word, finalWord);
    onCorrect?.({ original: word, corrected: finalWord });
  };

  const correctAt = (view, pos, boundaryText) => {
    if (!isEnabled?.() || !getSpellchecker) return false;
    const spell = getSpellchecker();
    if (!spell) return false;

    const target = getWordToCorrect(view.state, pos);
    if (!target || skippedWords.has(target.text)) return false;

    const corrected = suggestCorrection(spell, target.text);
    if (!corrected) {
      const asyncCorrector = getAsyncCorrector?.();
      if (!asyncCorrector || !boundaryText) return false;

      try {
        asyncCorrector(target.text)
          .then(correction =>
            applyAsyncCorrection(view, target, target.text, correction)
          )
          .catch(() => {});
      } catch {
        // A failed request leaves the text as typed.
      }
      return false;
    }

    try {
      const { tr } = view.state;
      // The correction must be its own undo step. Without closing the current
      // history group, one Ctrl+Z removes the correction and the word the user
      // was typing, instead of restoring the typed word.
      closeHistory(tr);
      tr.insertText(corrected, target.from, target.to);
      const caret = target.from + corrected.length;
      if (boundaryText) tr.insertText(boundaryText, caret);
      tr.setSelection(
        TextSelection.create(tr.doc, caret + (boundaryText?.length || 0))
      );
      view.dispatch(tr);
    } catch (error) {
      // A rejected transaction must never break typing.
      return false;
    }

    corrections.set(target.text, corrected);
    onCorrect?.({ original: target.text, corrected });
    return true;
  };

  const plugin = new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        if (from !== to || !WORD_END_CHARS.has(text)) return false;
        return correctAt(view, from, text);
      },
      handleKeyDown(view, event) {
        // Enter closes the word too; the editor keeps handling the key.
        if (event.key !== 'Enter' || event.isComposing) return false;
        correctAt(view, view.state.selection.from, null);
        return false;
      },
    },
    // A step that inserts an original word again means the user undid or typed
    // it back on purpose; stop correcting that word.
    appendTransaction(transactions) {
      if (corrections.size === 0) return null;
      transactions.forEach(transaction => {
        transaction.steps.forEach(step => {
          if (!step.slice) return;
          const inserted = step.slice.content.textBetween(
            0,
            step.slice.content.size,
            ' '
          );
          corrections.forEach((corrected, original) => {
            if (inserted.includes(original)) skippedWords.add(original);
          });
        });
      });
      return null;
    },
  });

  // Enter-to-send prevents the default keydown before ProseMirror asks the
  // plugins, so the composer calls this directly to close the last word.
  plugin.correctAtCaret = view =>
    correctAt(view, view.state.selection.from, null);

  return plugin;
};
