import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import ResizableEditorWrapper from '../ResizableEditorWrapper.vue';

vi.mock('@vueuse/core', () => ({
  useEventListener: (target, event, handler, options) =>
    target.addEventListener(event, handler, options),
}));

const CONTAINER_HEIGHT = 800;
const DEFAULT_HEIGHT = 120;
const MIN_HEIGHT = 80;
const COLLAPSE_DISTANCE = 48;
const START_Y = 500;

const mountWrapper = () =>
  mount(ResizableEditorWrapper, {
    props: { containerHeight: CONTAINER_HEIGHT },
    slots: { default: '<div class="resizable-editor-body" />' },
    attachTo: document.body,
  });

const editorHeight = wrapper =>
  parseInt(wrapper.element.style.getPropertyValue('--editor-height'), 10);
const collapseProgress = wrapper =>
  Number(wrapper.element.style.getPropertyValue('--editor-collapse-progress'));
const isFading = wrapper =>
  wrapper
    .find('.resizable-editor-body')
    .element.parentElement.className.includes('--editor-collapse-progress');

// Positive distance drags the handle down, shrinking the editor.
const dragBy = async (wrapper, distance) => {
  document.dispatchEvent(
    new MouseEvent('mousemove', { clientY: START_Y + distance })
  );
  await nextTick();
};

const releaseDrag = async () => {
  document.dispatchEvent(new MouseEvent('mouseup'));
  await nextTick();
};

describe('ResizableEditorWrapper', () => {
  let wrapper;

  beforeEach(async () => {
    wrapper = mountWrapper();
    await wrapper
      .find('.cursor-row-resize')
      .trigger('mousedown', { clientY: START_Y });
  });

  afterEach(() => {
    wrapper.unmount();
  });

  it('stops shrinking at the minimum height', async () => {
    await dragBy(wrapper, DEFAULT_HEIGHT - MIN_HEIGHT + 10);

    expect(editorHeight(wrapper)).toBe(MIN_HEIGHT);
    expect(wrapper.emitted('collapse')).toBeUndefined();
  });

  it('fades the editor as the handle is pulled past the minimum', async () => {
    await dragBy(wrapper, DEFAULT_HEIGHT - MIN_HEIGHT + COLLAPSE_DISTANCE / 2);

    expect(collapseProgress(wrapper)).toBe(0.5);
    expect(isFading(wrapper)).toBe(true);
    expect(wrapper.emitted('collapse')).toBeUndefined();
  });

  it('springs back when released before the collapse distance', async () => {
    await dragBy(wrapper, DEFAULT_HEIGHT - MIN_HEIGHT + COLLAPSE_DISTANCE / 2);
    await releaseDrag();

    expect(collapseProgress(wrapper)).toBe(0);
    expect(isFading(wrapper)).toBe(false);
    expect(editorHeight(wrapper)).toBe(MIN_HEIGHT);
    expect(wrapper.emitted('collapse')).toBeUndefined();
    expect(document.body.style.cursor).toBe('');
  });

  it('collapses once the handle travels the full collapse distance', async () => {
    await dragBy(wrapper, DEFAULT_HEIGHT - MIN_HEIGHT + COLLAPSE_DISTANCE);

    expect(wrapper.emitted('collapse')).toHaveLength(1);
    expect(collapseProgress(wrapper)).toBe(0);
    expect(isFading(wrapper)).toBe(false);
    expect(editorHeight(wrapper)).toBe(DEFAULT_HEIGHT);
    expect(document.body.style.cursor).toBe('');
  });

  it('collapses from a touch drag as well', async () => {
    await releaseDrag();
    await wrapper
      .find('.cursor-row-resize')
      .trigger('touchstart', { touches: [{ clientY: START_Y }] });
    const touchMove = Object.assign(
      new Event('touchmove', { cancelable: true }),
      {
        touches: [
          {
            clientY: START_Y + DEFAULT_HEIGHT - MIN_HEIGHT + COLLAPSE_DISTANCE,
          },
        ],
      }
    );
    document.dispatchEvent(touchMove);
    await nextTick();

    expect(wrapper.emitted('collapse')).toHaveLength(1);
    expect(touchMove.defaultPrevented).toBe(true);
  });

  it('ignores further movement after collapsing', async () => {
    await dragBy(wrapper, DEFAULT_HEIGHT - MIN_HEIGHT + COLLAPSE_DISTANCE);
    await dragBy(wrapper, DEFAULT_HEIGHT - MIN_HEIGHT + COLLAPSE_DISTANCE * 2);

    expect(wrapper.emitted('collapse')).toHaveLength(1);
    expect(editorHeight(wrapper)).toBe(DEFAULT_HEIGHT);
  });
});

describe('ResizableEditorWrapper keyboard resizing', () => {
  let wrapper;
  let form;
  let submit;
  let bubbledKey;

  beforeEach(() => {
    form = document.createElement('form');
    submit = vi.fn(event => event.preventDefault());
    bubbledKey = vi.fn();
    form.addEventListener('submit', submit);
    form.addEventListener('keydown', bubbledKey);
    document.body.append(form);
    wrapper = mount(ResizableEditorWrapper, {
      props: { containerHeight: CONTAINER_HEIGHT },
      slots: { default: '<div class="resizable-editor-body" />' },
      attachTo: form,
      global: {
        mocks: {
          $t: (key, args) =>
            key === 'CONVERSATION.REPLYBOX.RESIZE_HEIGHT'
              ? args.height + ' pixels'
              : key,
        },
      },
    });
  });

  afterEach(() => {
    wrapper.unmount();
    form.remove();
  });

  it('names the separator and links it to the editor with live bounds', async () => {
    const handle = wrapper.get('[role="separator"]');
    expect(handle.attributes()).toMatchObject({
      tabindex: '0',
      'aria-orientation': 'horizontal',
      'aria-label': 'CONVERSATION.REPLYBOX.RESIZE',
      'aria-valuemin': '80',
      'aria-valuemax': '600',
      'aria-valuenow': '120',
      'aria-valuetext': '120 pixels',
    });
    expect(
      document
        .getElementById(handle.attributes('aria-controls'))
        .contains(wrapper.get('.resizable-editor-body').element)
    ).toBe(true);
    await wrapper.setProps({ containerHeight: 400 });
    expect(handle.attributes('aria-valuemax')).toBe('200');
  });

  it('moves by 16 pixels using the up and down arrows and keeps focus', async () => {
    const handle = wrapper.get('[role="separator"]');
    handle.element.focus();
    await handle.trigger('keydown', { key: 'ArrowUp' });
    expect(editorHeight(wrapper)).toBe(136);
    expect(handle.attributes('aria-valuenow')).toBe('136');
    expect(handle.attributes('aria-valuetext')).toBe('136 pixels');
    expect(document.activeElement).toBe(handle.element);
    await handle.trigger('keydown', { key: 'ArrowDown' });
    expect(editorHeight(wrapper)).toBe(120);
    expect(bubbledKey).not.toHaveBeenCalled();
  });

  it('uses Home and End for the bounds and clamps arrow steps there', async () => {
    const handle = wrapper.get('[role="separator"]');
    await handle.trigger('keydown', { key: 'Home' });
    expect(editorHeight(wrapper)).toBe(MIN_HEIGHT);
    await handle.trigger('keydown', { key: 'ArrowDown' });
    expect(editorHeight(wrapper)).toBe(MIN_HEIGHT);
    await handle.trigger('keydown', { key: 'End' });
    expect(editorHeight(wrapper)).toBe(600);
    await handle.trigger('keydown', { key: 'ArrowUp' });
    expect(editorHeight(wrapper)).toBe(600);
  });

  it('resets with Enter without bubbling to the composer or submitting', async () => {
    const handle = wrapper.get('[role="separator"]');
    await handle.trigger('keydown', { key: 'ArrowUp' });
    expect(editorHeight(wrapper)).toBe(DEFAULT_HEIGHT + 16);
    await handle.trigger('keydown', { key: 'End' });
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    handle.element.dispatchEvent(event);
    await nextTick();
    expect(editorHeight(wrapper)).toBe(DEFAULT_HEIGHT);
    expect(handle.attributes('aria-valuenow')).toBe('120');
    expect(event.defaultPrevented).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    expect(bubbledKey).not.toHaveBeenCalled();
  });

  it('leaves Tab and unrelated keys to normal keyboard navigation', async () => {
    const handle = wrapper.get('[role="separator"]');
    ['Tab', 'Escape', 'a'].forEach(key => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
      });
      handle.element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
    expect(bubbledKey).toHaveBeenCalledTimes(3);
    expect(editorHeight(wrapper)).toBe(DEFAULT_HEIGHT);
  });

  it('updates ARIA while dragging and after double click reset', async () => {
    const handle = wrapper.get('[role="separator"]');
    await handle.trigger('mousedown', { clientY: START_Y });
    await dragBy(wrapper, -100);
    expect(handle.attributes('aria-valuenow')).toBe('220');
    expect(handle.attributes('aria-valuetext')).toBe('220 pixels');
    await releaseDrag();
    await handle.trigger('dblclick');
    expect(handle.attributes('aria-valuenow')).toBe('120');
  });
});
