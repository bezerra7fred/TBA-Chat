// Mentions are rendered from what the message stored: user ids and contact ids
// live in different keys, and a contact keeps its display name so the highlight
// survives a reload.
export const GROUP_SENDER_PREFIX =
  /^\*{0,2}\s*(\+?[\d\s().-]{7,32}?)\s+-\s+([^:\r\n*]+):\*{0,2}\s*/;

export const parseGroupSender = content => {
  const match = String(content || '').match(GROUP_SENDER_PREFIX);
  if (!match) return null;

  return { phone: match[1].trim(), name: match[2].trim() };
};

export const stripGroupSender = content =>
  String(content || '').replace(GROUP_SENDER_PREFIX, '');

export const buildMentionTargets = ({
  attributes = {},
  resolveUserName = () => null,
  resolveContactName = () => null,
} = {}) => {
  const userIds =
    attributes.mentionedUserIds || attributes.mentioned_user_ids || [];
  const users = userIds
    .map(userId => ({
      id: userId,
      name: resolveUserName(userId),
      type: 'user',
    }))
    .filter(target => target.name);

  const storedContacts =
    attributes.mentionedContacts || attributes.mentioned_contacts || [];
  const contacts = storedContacts
    .map(contact => ({ id: contact.id, name: contact.name, type: 'contact' }))
    .filter(target => target.name);

  if (!contacts.length) {
    const contactIds =
      attributes.mentionedContactIds || attributes.mentioned_contact_ids || [];
    contactIds.forEach(contactId => {
      const name = resolveContactName(contactId);
      if (name) contacts.push({ id: contactId, name, type: 'contact' });
    });
  }

  // A participant without a saved contact is mentioned by phone; the name is
  // enough for the highlight, and there is no contact page to open.
  const storedPhones =
    attributes.mentionedContactPhones ||
    attributes.mentioned_contact_phones ||
    [];
  storedPhones.forEach(mention => {
    if (mention?.name) {
      contacts.push({
        id: null,
        name: mention.name,
        type: 'contact',
        phone: mention.phone,
      });
    }
  });

  return [...users, ...contacts];
};
