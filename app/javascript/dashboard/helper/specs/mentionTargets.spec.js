import {
  buildMentionTargets,
  parseGroupSender,
  stripGroupSender,
} from '../mentionTargets';

describe('mentionTargets', () => {
  it('keeps user and contact ids in separate targets', () => {
    const targets = buildMentionTargets({
      attributes: {
        mentionedUserIds: [7],
        mentionedContacts: [{ id: 7, name: 'Aliatar' }],
      },
      resolveUserName: () => 'Fulano',
    });

    expect(targets).toEqual([
      { id: 7, name: 'Fulano', type: 'user' },
      { id: 7, name: 'Aliatar', type: 'contact' },
    ]);
  });

  it('accepts the snake_case payload from the API', () => {
    const targets = buildMentionTargets({
      attributes: {
        mentioned_user_ids: ['3'],
        mentioned_contact_ids: [9],
      },
      resolveUserName: () => 'Ana',
      resolveContactName: () => 'Aliatar',
    });

    expect(targets).toEqual([
      { id: '3', name: 'Ana', type: 'user' },
      { id: 9, name: 'Aliatar', type: 'contact' },
    ]);
  });

  it('keeps an unsaved participant mention by phone', () => {
    const targets = buildMentionTargets({
      attributes: {
        mentioned_contact_phones: [{ phone: '5511944443333', name: 'Fulano' }],
      },
    });

    expect(targets).toEqual([
      {
        id: null,
        name: 'Fulano',
        type: 'contact',
        phone: '5511944443333',
      },
    ]);
  });

  it('drops a target whose name cannot be resolved, without failing', () => {
    expect(
      buildMentionTargets({ attributes: { mentionedContactIds: [9] } })
    ).toEqual([]);
  });

  it('reads the group sender prefix and hides it from the body', () => {
    const content = '**+55 47 9955-4804 - Aliatar:**\nBom dia';

    expect(parseGroupSender(content)).toEqual({
      phone: '+55 47 9955-4804',
      name: 'Aliatar',
    });
    expect(stripGroupSender(content)).toBe('Bom dia');
  });

  it('ignores a body that only looks like a prefix', () => {
    expect(parseGroupSender('11 - 12: reunião')).toBeNull();
  });
});
