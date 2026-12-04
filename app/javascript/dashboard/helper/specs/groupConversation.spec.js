import {
  conversationTypeForTab,
  includesGroupConversations,
  isWhatsAppGroupConversation,
} from '../groupConversation';

describe('isWhatsAppGroupConversation', () => {
  it('accepts a WhatsApp group JID from the contact', () => {
    const conversation = {
      meta: { sender: { identifier: '120363012345678901@g.us' } },
    };

    expect(isWhatsAppGroupConversation(conversation)).toBe(true);
  });

  it('accepts a WhatsApp group JID from the contact inbox', () => {
    const conversation = {
      meta: { sender: { identifier: null } },
      contact_inbox: { source_id: '120363012345678901@g.us' },
    };

    expect(isWhatsAppGroupConversation(conversation)).toBe(true);
  });

  it('rejects a private 1:1 phone JID', () => {
    const conversation = {
      meta: { sender: { identifier: '5511999999999@s.whatsapp.net' } },
    };

    expect(isWhatsAppGroupConversation(conversation)).toBe(false);
  });

  it('rejects a conversation without an identifier', () => {
    expect(isWhatsAppGroupConversation({ meta: {} })).toBe(false);
    expect(isWhatsAppGroupConversation(null)).toBe(false);
  });
});

describe('group tabs', () => {
  it('includes groups on the group and unassigned tabs only', () => {
    expect(includesGroupConversations('groups')).toBe(true);
    expect(includesGroupConversations('unassigned')).toBe(true);
    expect(includesGroupConversations('me')).toBe(false);
    expect(includesGroupConversations('all')).toBe(false);
  });

  it('asks the API for groups, unassigned groups or direct chats', () => {
    expect(conversationTypeForTab('groups', 'mention')).toBe('group');
    expect(conversationTypeForTab('unassigned')).toBeUndefined();
    expect(conversationTypeForTab('unassigned', 'unattended')).toBe(
      'unattended'
    );
    expect(conversationTypeForTab('me')).toBe('direct');
    expect(conversationTypeForTab('all')).toBe('direct');
  });
});
