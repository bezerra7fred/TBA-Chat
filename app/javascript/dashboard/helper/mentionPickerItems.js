// The mention picker lists agents and group contacts. Saved contacts carry an
// id; an unsaved participant is found by its phone and marked as such, so the
// user knows the mention will be sent by phone.
export const normalizeMentionSearch = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const matchesMentionSearch = (term, ...values) => {
  const needle = normalizeMentionSearch(term).trim();
  if (!needle) return true;

  return values.some(value => normalizeMentionSearch(value).includes(needle));
};

export const buildContactMentionItems = (contacts = [], searchTerm = '') =>
  contacts
    .filter(contact =>
      matchesMentionSearch(searchTerm, contact.name, contact.phone_number)
    )
    .map(contact => ({
      id: `contact-${contact.id ?? contact.phone_number}`,
      record: {
        ...contact,
        type: 'contact',
        displayName: contact.name || contact.phone_number,
      },
      label: contact.name || contact.phone_number,
      title: contact.name || contact.phone_number,
      subtitle: contact.phone_number,
      saved: contact.saved !== false,
    }));
