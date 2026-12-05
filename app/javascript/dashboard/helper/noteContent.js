// The contact note editor emits HTML, and ProseMirror represents an empty
// document as "<p></p>". A truthy check alone lets that through, so the note
// is validated by its visible text instead of the raw HTML.
const BR_TAG = /<br\s*\/?>/gi;
const BLOCK_CLOSING_TAG = /<\/(p|div|li|ul|ol|h[1-6]|blockquote|pre)>/gi;
const ANY_TAG = /<[^>]*>/g;
const HTML_ENTITY = /&(nbsp|amp|lt|gt|quot|#39);/gi;
const ENTITY_TEXT = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

export const noteTextContent = html =>
  String(html ?? '')
    .replace(BR_TAG, ' ')
    .replace(BLOCK_CLOSING_TAG, ' ')
    .replace(ANY_TAG, '')
    .replace(HTML_ENTITY, entity => ENTITY_TEXT[entity.toLowerCase()]);

export const isBlankNoteContent = html => {
  const raw = String(html ?? '');
  // An image-only note is not empty even though it has no text.
  if (/<img[\s>]/i.test(raw)) return false;

  return noteTextContent(raw).trim().length === 0;
};

export const normalizeNoteContent = html => String(html ?? '').trim();
