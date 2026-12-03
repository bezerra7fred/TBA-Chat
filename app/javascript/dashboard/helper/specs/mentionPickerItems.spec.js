import {
  buildContactMentionItems,
  matchesMentionSearch,
  normalizeMentionSearch,
} from '../mentionPickerItems';

const contacts = [
  {
    id: 9,
    name: 'Contato Teste Mencao',
    phone_number: '+556381129099',
    saved: true,
  },
  {
    id: null,
    name: 'Participante Nao Salvo QA',
    phone_number: '+5511944443333',
    saved: false,
  },
];

describe('mentionPickerItems', () => {
  it('finds a group participant by phone digits', () => {
    const items = buildContactMentionItems(contacts, '44443333');

    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Participante Nao Salvo QA');
    expect(items[0].subtitle).toBe('+5511944443333');
    expect(items[0].record.type).toBe('contact');
    expect(items[0].record.id).toBeNull();
    expect(items[0].record.saved).toBe(false);
  });

  it('finds a saved contact by name, ignoring accents and case', () => {
    const items = buildContactMentionItems(contacts, 'MENCAO');

    expect(items.map(item => item.label)).toEqual(['Contato Teste Mencao']);
  });

  it('lists both when the term is empty, unsaved included', () => {
    expect(
      buildContactMentionItems(contacts, '').map(item => item.saved)
    ).toEqual([true, false]);
  });

  it('returns nothing when neither name nor phone matches', () => {
    expect(buildContactMentionItems(contacts, '99997777')).toEqual([]);
  });

  it('normalizes the search term the same way for every field', () => {
    expect(normalizeMentionSearch('  MENÇÃO ')).toBe('  mencao ');
    expect(matchesMentionSearch('menção', 'Contato Teste Mencao')).toBe(true);
    expect(matchesMentionSearch('44443333', '+5511944443333')).toBe(true);
  });
});
