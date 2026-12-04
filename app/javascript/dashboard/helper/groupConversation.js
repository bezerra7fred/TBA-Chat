// WhatsApp groups are identified by the group JID on the contact. A private
// 1:1 chat uses a phone JID, so it never matches this suffix. The JID may be
// exposed on the contact, the contact inbox or the conversation depending on
// the channel payload, so every source is checked.
export const isWhatsAppGroupConversation = conversation => {
  const identifier =
    conversation?.meta?.sender?.identifier ||
    conversation?.contact?.identifier ||
    conversation?.contact_inbox?.source_id ||
    conversation?.contactInbox?.sourceId ||
    conversation?.source_id ||
    '';

  return String(identifier || '')
    .toLowerCase()
    .endsWith('@g.us');
};

export const hasWhatsAppGroupSelection = (ids, getConversation) =>
  ids.some(id => isWhatsAppGroupConversation(getConversation?.(id)));

// Groups have their own tab and also show up under Unassigned, because they can
// never belong to an agent. Mine and All stay direct-only.
export const GROUP_CONVERSATION_TABS = ['groups', 'unassigned'];

export const includesGroupConversations = tab =>
  GROUP_CONVERSATION_TABS.includes(tab);

export const conversationTypeForTab = (tab, pageType) => {
  if (tab === 'groups') return 'group';
  // No conversation_type filter keeps unassigned groups next to direct chats.
  if (tab === 'unassigned') return pageType || undefined;
  return pageType || 'direct';
};
