import { mount } from '@vue/test-utils';
import ReplyToMessage from '../ReplyToMessage.vue';

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

const mountQuote = message =>
  mount(ReplyToMessage, {
    props: { message },
    global: {
      stubs: {
        Button: { template: '<button class="dismiss" />' },
        'fluent-icon': { template: '<span class="icon" />' },
      },
    },
  });

describe('ReplyToMessage', () => {
  it('shows the sender and the text of a long message, clamped to two lines', () => {
    const wrapper = mountQuote({
      content: `${'texto '.repeat(300)}fim`,
      sender: { name: 'Aliatar' },
      attachments: [],
    });

    expect(wrapper.text()).toContain('Aliatar');
    expect(wrapper.text()).toContain('texto');
    expect(wrapper.text()).not.toContain('fim');
    expect(wrapper.find('.line-clamp-2').exists()).toBe(true);
  });

  it('shows the media label when the quoted message has no text', () => {
    const wrapper = mountQuote({
      content: '',
      sender: { name: 'Aliatar' },
      attachments: [{ file_type: 'image' }],
    });

    expect(wrapper.text()).toContain('CONVERSATION.REPLYBOX.MEDIA');
    expect(wrapper.find('.line-clamp-2').text()).not.toBe('');
  });

  it('keeps the text of a quoted mention readable', () => {
    const wrapper = mountQuote({
      content: 'Oi [@Ana](mention://user/3/ana)',
      sender: { name: 'Aliatar' },
      attachments: [],
    });

    expect(wrapper.text()).toContain('Oi @Ana');
  });

  it('falls back to the reply label when the sender has no name', () => {
    const wrapper = mountQuote({ content: 'Oi', sender: null });

    expect(wrapper.text()).toContain('CONVERSATION.REPLYBOX.REPLYING_TO');
  });
});
