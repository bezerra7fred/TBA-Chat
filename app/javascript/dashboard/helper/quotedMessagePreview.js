// Shared rendering rules for the quoted message: the composer preview and the
// quote inside the sent bubble must show the same thing.
const GROUP_PREFIX =
  /^\*{0,2}\s*(\+?[\d\s().-]{7,32}?)\s+-\s+([^:\r\n*]+):\*{0,2}\s*/;

// The "phone - Name:" prefix lives inside the stored content; it is only hidden
// from the quote, never rewritten.
export const stripGroupPrefix = content =>
  String(content || '').replace(GROUP_PREFIX, '');

// The editor mention markup becomes plain "@Name"; every line break collapses
// into a space so the snippet keeps a single, predictable block.
export const plainSnippet = content =>
  stripGroupPrefix(content)
    .replace(/\[@?([^\]]+)\]\(mention:\/\/[^)]+\)/g, '@$1')
    .replace(/\(mention:\/\/[^)]+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const mediaType = message => {
  if (
    message?.content_type === 'sticker' ||
    message?.contentType === 'sticker'
  ) {
    return 'image';
  }
  const attachment = (message?.attachments || [])[0];
  return attachment?.file_type || attachment?.fileType || null;
};

// Long messages keep the quote light: the card clamps to two lines anyway, and
// the DOM never carries the whole message twice.
export const SNIPPET_MAX_LENGTH = 240;

const withEllipsis = text =>
  text.length > SNIPPET_MAX_LENGTH
    ? `${text.slice(0, SNIPPET_MAX_LENGTH - 1)}…`
    : text;

export const quotedMessageSnippet = (message, t) => {
  const text = plainSnippet(message?.content);
  if (text) return withEllipsis(text);

  const type = mediaType(message);
  if (type) {
    const key = `CHAT_LIST.ATTACHMENTS.${type}.CONTENT`;
    const label = t(key);
    // A type without its own translation still gets a readable label instead
    // of the raw key or an empty block.
    return label === key ? t('CONVERSATION.REPLYBOX.MEDIA') : label;
  }

  return t('CONVERSATION.REPLY_MESSAGE_NOT_FOUND');
};

export const quotedMessageSender = message => {
  const sender = message?.sender;
  if (!sender) return '';
  return sender.name || sender.phone_number || '';
};
