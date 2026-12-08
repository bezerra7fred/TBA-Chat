import { mount } from '@vue/test-utils';
import { inject, nextTick } from 'vue';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import ReplyTopPanel from '../ReplyTopPanel.vue';
import ResizableEditorWrapper from '../../conversation/ResizableEditorWrapper.vue';

vi.mock('dashboard/composables/useKeyboardEvents', () => ({
  useKeyboardEvents: () => {},
}));
vi.mock('dashboard/composables/useUISettings', async () => {
  const { ref } = await import('vue');
  return {
    useUISettings: () => ({ uiSettings: ref({}), updateUISettings: vi.fn() }),
  };
});

const HeightRequester = {
  setup: () => ({ requestHeight: inject('requestEditorHeight') }),
  template: '<div class="resizable-editor-body" />',
};
const Host = {
  components: { ReplyTopPanel, ResizableEditorWrapper, HeightRequester },
  template:
    '<ResizableEditorWrapper ref="wrapper" :container-height="800"><ReplyTopPanel @toggle-editor-size="$refs.wrapper.toggleEditorExpand()" /><HeightRequester /></ResizableEditorWrapper>',
};
const NextButton = {
  props: ['icon'],
  template: '<button type="button"><span :data-icon="icon" /></button>',
};

describe('ReplyTopPanel expansion state', () => {
  let wrapper;
  beforeEach(() => {
    vi.useFakeTimers();
    wrapper = mount(Host, {
      global: { stubs: { NextButton, EditorModeToggle: true } },
    });
  });
  afterEach(() => {
    wrapper.unmount();
    vi.useRealTimers();
  });

  it('keeps the accessible name, state and icon in sync with both toggle directions', async () => {
    const button = wrapper.get('[aria-pressed]');
    expect(button.attributes('aria-label')).toBe(
      'CONVERSATION.REPLYBOX.EXPAND'
    );
    expect(button.attributes('title')).toBe('CONVERSATION.REPLYBOX.EXPAND');
    expect(button.attributes('aria-pressed')).toBe('false');
    await button.trigger('click');
    expect(button.attributes('aria-label')).toBe(
      'CONVERSATION.REPLYBOX.COLLAPSE'
    );
    expect(button.attributes('aria-pressed')).toBe('true');
    expect(button.get('span').attributes('data-icon')).toBe(
      'i-lucide-minimize-2'
    );
    await button.trigger('click');
    expect(button.attributes('aria-pressed')).toBe('false');
    expect(button.get('span').attributes('data-icon')).toBe(
      'i-lucide-maximize-2'
    );
  });

  it('collapses content-requested growth as well as manually expanded height', async () => {
    const button = wrapper.get('[aria-pressed]');
    wrapper.findComponent(HeightRequester).vm.requestHeight(280);
    await nextTick();
    expect(button.attributes('aria-pressed')).toBe('true');
    await button.trigger('click');
    expect(button.attributes('aria-pressed')).toBe('false');
  });

  it('reflects reset after a sent message', async () => {
    const button = wrapper.get('[aria-pressed]');
    await button.trigger('click');
    emitter.emit(BUS_EVENTS.MESSAGE_SENT);
    await vi.advanceTimersByTimeAsync(120);
    await nextTick();
    expect(button.attributes('aria-pressed')).toBe('false');
    expect(button.attributes('aria-label')).toBe(
      'CONVERSATION.REPLYBOX.EXPAND'
    );
  });

  it('reflects double click and keyboard resizing of the shared wrapper', async () => {
    const button = wrapper.get('[aria-pressed]');
    const handle = wrapper.get('[role="separator"]');
    await handle.trigger('keydown', { key: 'ArrowUp' });
    expect(button.attributes('aria-pressed')).toBe('true');
    await handle.trigger('dblclick');
    expect(button.attributes('aria-pressed')).toBe('false');
  });
});
