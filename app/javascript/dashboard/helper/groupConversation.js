// WhatsApp groups are identified by the group JID on the contact. A private
// 1:1 chat uses a phone JID, so it never matches this suffix.
export const isWhatsAppGroupConversation = conversation => {
  const identifier =
    conversation?.meta?.sender?.identifier ||
    conversation?.contact?.identifier ||
    conversation?.source_id ||
    '';

  return String(identifier).toLowerCase().endsWith('@g.us');
};
