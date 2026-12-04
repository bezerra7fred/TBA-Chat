import { mount } from '@vue/test-utils';
import MessageReactions from '../MessageReactions.vue';

const HANDSHAKE = '\u{1F91D}';

const store = vi.hoisted(() => ({
  dispatch: vi.fn(),
  getters: { getCurrentUserID: 9 },
}));

vi.mock('vuex', () => ({ useStore: () => store }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));
vi.mock('dashboard/composables', () => ({ useAlert: vi.fn() }));

const mountReactions = () => {
  const wrapper = mount(MessageReactions, {
    props: { messageId: 42, conversationId: 17, reactions: [], anchor: null },
    global: {
      stubs: {
        Avatar: { props: ['name', 'src', 'size'], template: '<span />' },
      },
    },
  });
  return wrapper;
};

const openPicker = async wrapper => {
  wrapper.vm.openPicker({ x: 320, y: 400 });
  await wrapper.vm.$nextTick();
  await wrapper.vm.$nextTick();
};

describe('MessageReactions handshake', () => {
  beforeEach(() => {
    store.dispatch.mockReset();
  });

  it('offers the handshake emoji among the quick reactions', async () => {
    const wrapper = mountReactions();
    await openPicker(wrapper);

    const labels = wrapper.findAll('button').map(button => button.text());
    expect(labels).toContain(HANDSHAKE);
    wrapper.unmount();
  });

  it('applies the handshake reaction and only then closes the picker', async () => {
    store.dispatch.mockResolvedValue({});
    const wrapper = mountReactions();
    await openPicker(wrapper);

    const button = wrapper
      .findAll('button')
      .find(candidate => candidate.text() === HANDSHAKE);

    await button.trigger('click');

    expect(store.dispatch).toHaveBeenCalledWith('reactMessage', {
      conversationId: 17,
      messageId: 42,
      emoji: HANDSHAKE,
    });
    expect(wrapper.vm.isPickerOpen).toBe(false);
    wrapper.unmount();
  });

  it('keeps the picker open for clicks inside it and closes on an outside click', async () => {
    const wrapper = mountReactions();
    await openPicker(wrapper);

    const picker = wrapper.get('[data-reaction-picker]');
    const inside = document.createElement('span');
    picker.element.appendChild(inside);
    inside.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.isPickerOpen).toBe(true);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.vm.isPickerOpen).toBe(false);
    wrapper.unmount();
  });
});
