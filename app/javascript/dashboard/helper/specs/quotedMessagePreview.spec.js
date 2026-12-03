import {
  plainSnippet,
  quotedMessageSender,
  quotedMessageSnippet,
  SNIPPET_MAX_LENGTH,
  stripGroupPrefix,
  mediaType,
} from '../quotedMessagePreview';

const translations = {
  'CHAT_LIST.ATTACHMENTS.audio.CONTENT': 'Áudio',
  'CONVERSATION.REPLY_MESSAGE_NOT_FOUND':
    'CONVERSATION.REPLY_MESSAGE_NOT_FOUND',
};
const t = key => translations[key] ?? key;

describe('quotedMessagePreview', () => {
  it('removes the group sender prefix used as metadata', () => {
    expect(stripGroupPrefix('**+55 47 9955-4804 - Aliatar:**\nBom dia')).toBe(
      'Bom dia'
    );
  });

  it('collapses line breaks and the mention markup into plain text', () => {
    expect(
      plainSnippet(
        'Oi [@Ana](mention://user/3/ana),\n[@Aliatar](mention://contact/9/aliatar)'
      )
    ).toBe('Oi @Ana, @Aliatar');
  });

  it('uses the type label when there is no text', () => {
    const message = {
      content: '',
      attachments: [{ file_type: 'audio' }],
    };

    expect(mediaType(message)).toBe('audio');
    expect(quotedMessageSnippet(message, t)).toBe('Áudio');
  });

  it('labels a sticker as an image', () => {
    expect(mediaType({ content: '', content_type: 'sticker' })).toBe('image');
  });

  it('never returns an empty quote', () => {
    expect(quotedMessageSnippet({ content: '' }, t)).toBe(
      'CONVERSATION.REPLY_MESSAGE_NOT_FOUND'
    );
  });

  it('does not repeat the group prefix inside the snippet', () => {
    expect(
      quotedMessageSnippet(
        { content: '**+55 47 9955-4804 - Aliatar:**\nBom dia' },
        t
      )
    ).toBe('Bom dia');
  });

  it('resolves the sender name and falls back to the phone', () => {
    expect(quotedMessageSender({ sender: { name: 'Ana' } })).toBe('Ana');
    expect(
      quotedMessageSender({ sender: { phone_number: '+554799554804' } })
    ).toBe('+554799554804');
    expect(quotedMessageSender({})).toBe('');
  });

  it('clips a long snippet instead of loading it whole', () => {
    const text = quotedMessageSnippet({ content: 'a'.repeat(1000) }, t);

    expect(text.length).toBe(SNIPPET_MAX_LENGTH);
    expect(text.endsWith('…')).toBe(true);
  });

  it('falls back to the generic media label when the type has no translation', () => {
    expect(
      quotedMessageSnippet(
        { content: '', attachments: [{ file_type: 'share' }] },
        t
      )
    ).toBe('CONVERSATION.REPLYBOX.MEDIA');
  });

  it('keeps the text when a mention is quoted', () => {
    expect(
      quotedMessageSnippet({ content: 'Oi [@Ana](mention://user/3/ana)' }, t)
    ).toBe('Oi @Ana');
  });
});
