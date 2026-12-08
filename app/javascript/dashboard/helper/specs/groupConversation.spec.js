import { isWhatsAppGroupConversation } from '../groupConversation';

describe('isWhatsAppGroupConversation', () => {
  it('accepts a WhatsApp group JID from the contact', () => {
    const conversation = {
      meta: { sender: { identifier: '120363012345678901@g.us' } },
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
