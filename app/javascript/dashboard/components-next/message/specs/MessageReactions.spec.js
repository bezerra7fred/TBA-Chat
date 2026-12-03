import { mount } from '@vue/test-utils';
import MessageReactions from '../MessageReactions.vue';

const store = vi.hoisted(() => ({
  dispatch: vi.fn(),
  getters: { getCurrentUserID: 9 },
}));

vi.mock('vuex', () => ({ useStore: () => store }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));
vi.mock('dashboard/composables', () => ({ useAlert: vi.fn() }));

const mountedWrappers = [];
const mountReactions = (reactions = []) => {
  const wrapper = mount(MessageReactions, {
    props: { messageId: 42, conversationId: 17, reactions, anchor: null },
    global: {
      stubs: {
        Avatar: {
          props: ['name', 'src', 'size'],
          template: '<span class="avatar" />',
        },
      },
    },
  });
  mountedWrappers.push(wrapper);
  return wrapper;
};

const openPicker = async (wrapper, anchor = { x: 320, y: 400 }) => {
  wrapper.vm.openPicker(anchor);
  await wrapper.vm.$nextTick();
  await wrapper.vm.$nextTick();
};

describe('MessageReactions', () => {
  beforeEach(() => {
    store.dispatch.mockReset();
  });

  afterEach(() => {
    mountedWrappers.splice(0).forEach(wrapper => wrapper.unmount());
  });

  it('shows who reacted beside the emoji', () => {
    const wrapper = mountReactions([
      { emoji: '👍', userId: 4, userName: 'Ana' },
      { emoji: '👍', userId: 5, userName: 'Bruno' },
    ]);

    expect(wrapper.text()).toContain('Ana, Bruno');
  });

  it('renders the reaction chip with its emoji and author', () => {
    const wrapper = mountReactions([
      { emoji: '👍', user_id: 9, user_name: 'Alex' },
    ]);
    const chip = wrapper.get('button[title="Alex"]');

    expect(chip.text()).toContain('👍');
    expect(chip.text()).toContain('Alex');
    expect(chip.attributes('aria-pressed')).toBe('true');
  });

  it('positions the emoji picker above the click anchor', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 280,
      height: 48,
    });
    const wrapper = mountReactions();

    await openPicker(wrapper, { x: 320, y: 400 });

    const picker = wrapper.get('.fixed.z-50');
    expect(picker.element.style.left).toBe('320px');
    expect(picker.element.style.top).toBe('344px');
  });

  it('adds the selected emoji to the message', async () => {
    const wrapper = mountReactions([]);

    await openPicker(wrapper);
    const emojiButton = wrapper
      .findAll('button')
      .find(button => button.text() === '👍');

    expect(emojiButton).toBeDefined();
    await emojiButton.trigger('click');

    expect(store.dispatch).toHaveBeenCalledWith('reactMessage', {
      conversationId: 17,
      messageId: 42,
      emoji: '👍',
    });
  });

  it('closes the emoji picker when clicking outside the reaction controls', async () => {
    const wrapper = mountReactions([]);
    await openPicker(wrapper);

    expect(wrapper.find('.fixed.z-50').exists()).toBe(true);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.fixed.z-50').exists()).toBe(false);
  });

  it('replaces the current agent reaction when selecting another emoji', async () => {
    const currentEmoji = '👍';
    const wrapper = mountReactions([
      { emoji: currentEmoji, userId: 9, userName: 'Alex' },
    ]);
    await openPicker(wrapper);
    const replacementButton = wrapper.findAll('.fixed.z-50 button')[2];
    const replacementEmoji = replacementButton.text();

    await replacementButton.trigger('click');

    expect(store.dispatch).toHaveBeenNthCalledWith(1, 'unreactMessage', {
      conversationId: 17,
      messageId: 42,
      emoji: currentEmoji,
    });
    expect(store.dispatch).toHaveBeenNthCalledWith(2, 'reactMessage', {
      conversationId: 17,
      messageId: 42,
      emoji: replacementEmoji,
    });
  });

  it('removes the current agent reaction stored as user_id by the API', async () => {
    const wrapper = mountReactions([
      { emoji: '👍', user_id: 9, user_name: 'Alex' },
    ]);

    expect(wrapper.text()).toContain('Alex');
    await wrapper.get('button[title="Alex"]').trigger('click');

    expect(store.dispatch).toHaveBeenCalledWith('unreactMessage', {
      conversationId: 17,
      messageId: 42,
      emoji: '👍',
    });
  });

  it('removes the reaction when the same emoji is chosen again', async () => {
    const wrapper = mountReactions([
      { emoji: '👍', user_id: 9, user_name: 'Alex' },
    ]);
    await openPicker(wrapper);

    const pickerEmoji = wrapper
      .findAll('.fixed.z-50 button')
      .find(button => button.text() === '👍');
    await pickerEmoji.trigger('click');

    expect(store.dispatch).toHaveBeenCalledWith('unreactMessage', {
      conversationId: 17,
      messageId: 42,
      emoji: '👍',
    });
    expect(wrapper.find('.fixed.z-50').exists()).toBe(false);
  });

  describe('long press', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const startPress = (wrapper, overrides = {}) =>
      wrapper.vm.startLongPress({
        button: 0,
        target: document.createElement('div'),
        clientX: 10,
        clientY: 10,
        ...overrides,
      });

    it('opens the picker only after 0.5s', () => {
      const wrapper = mountReactions();

      startPress(wrapper);
      vi.advanceTimersByTime(499);
      expect(wrapper.vm.isPickerOpen).toBe(false);

      vi.advanceTimersByTime(1);
      expect(wrapper.vm.isPickerOpen).toBe(true);
    });

    it('keeps the picker open when the opening press is released', () => {
      const wrapper = mountReactions();

      startPress(wrapper);
      vi.advanceTimersByTime(500);
      expect(wrapper.vm.isPickerOpen).toBe(true);

      wrapper.vm.cancelLongPress();
      vi.advanceTimersByTime(600);
      expect(wrapper.vm.isPickerOpen).toBe(true);
    });

    it('does not open on a short click', () => {
      const wrapper = mountReactions();

      startPress(wrapper);
      wrapper.vm.cancelLongPress();
      vi.advanceTimersByTime(2000);

      expect(wrapper.vm.isPickerOpen).toBe(false);
    });

    it('cancels when the pointer moves more than 8px', () => {
      const wrapper = mountReactions();

      startPress(wrapper);
      wrapper.vm.moveLongPress({ clientX: 19, clientY: 10 });
      vi.advanceTimersByTime(2000);

      expect(wrapper.vm.isPickerOpen).toBe(false);
    });

    it('ignores right clicks and interactive targets', () => {
      const wrapper = mountReactions();
      const button = document.createElement('button');

      startPress(wrapper, { button: 2 });
      startPress(wrapper, { target: button });
      vi.advanceTimersByTime(2000);

      expect(wrapper.vm.isPickerOpen).toBe(false);
    });
  });
});
