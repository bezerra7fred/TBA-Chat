// The deep link may arrive as messageId (older links) or message_id (the
// documented push link); both must point at the same message.
export const deepLinkMessageId = query =>
  query?.messageId || query?.message_id || '';

export const withoutDeepLink = query => {
  const cleaned = { ...(query || {}) };
  delete cleaned.messageId;
  delete cleaned.message_id;
  return cleaned;
};
