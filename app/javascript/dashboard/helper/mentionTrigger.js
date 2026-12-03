// A mention starts with one "@". If the caret already has an "@" before it, a
// second one would leave "@@" in the document; the suggestion matcher rejects a
// doubled trigger, so the picker never opens. Swallow that second insertion.
export const isDuplicateMentionTrigger = (event, editorView) => {
  if (!event || event.key !== '@') return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;

  const state = editorView?.state;
  const from = state?.selection?.from;
  if (!Number.isInteger(from) || from <= 0) return false;

  return state.doc.textBetween(from - 1, from) === '@';
};
