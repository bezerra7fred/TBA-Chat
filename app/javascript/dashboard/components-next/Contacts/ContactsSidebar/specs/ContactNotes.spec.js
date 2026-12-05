import { defineComponent, h } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import ContactNotes from '../ContactNotes.vue';

const store = vi.hoisted(() => ({ dispatch: vi.fn() }));
const getters = vi.hoisted(() => ({}));

vi.mock('dashboard/composables/store', async () => {
  const { computed } = await import('vue');
  return {
    useStore: () => store,
    useMapGetter: key => computed(() => getters[key]),
  };
});
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { contactId: '1' } }),
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));
vi.mock('dashboard/composables/useKeyboardEvents', () => ({
  useKeyboardEvents: () => {},
}));

const EditorStub = defineComponent({
  name: 'NoteEditorStub',
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  setup(props, { emit, slots }) {
    return () =>
      h('div', { 'data-current': props.modelValue }, [
        h('button', {
          'data-testid': 'set-empty',
          onClick: () => emit('update:modelValue', '<p></p>'),
        }),
        h('button', {
          'data-testid': 'set-spaces',
          onClick: () => emit('update:modelValue', '<p>   </p>'),
        }),
        h('button', {
          'data-testid': 'set-text',
          onClick: () => emit('update:modelValue', '<p>Nota real</p>'),
        }),
        slots.actions ? slots.actions() : null,
      ]);
  },
});

const SaveButtonStub = defineComponent({
  name: 'NoteSaveButtonStub',
  props: {
    disabled: { type: Boolean, default: false },
    label: { type: String, default: '' },
  },
  emits: ['click'],
  setup(props, { emit }) {
    return () =>
      h(
        'button',
        {
          'data-testid': 'save',
          disabled: props.disabled,
          onClick: () => emit('click'),
        },
        props.label
      );
  },
});

const mountNotes = (dispatchImpl = () => Promise.resolve()) => {
  store.dispatch.mockReset();
  store.dispatch.mockImplementation(dispatchImpl);
  getters.getCurrentUser = { id: 1 };
  getters['contactNotes/getAllNotesByContactId'] = () => [];
  getters['contactNotes/getUIFlags'] = { isCreating: false, isFetching: false };

  return mount(ContactNotes, {
    global: {
      stubs: {
        Editor: EditorStub,
        Button: SaveButtonStub,
        Spinner: true,
      },
    },
  });
};

describe('ContactNotes', () => {
  it('keeps Save disabled and sends nothing for an empty document', async () => {
    const wrapper = mountNotes();

    await wrapper.get('[data-testid="set-empty"]').trigger('click');
    expect(
      wrapper.get('[data-testid="save"]').attributes('disabled')
    ).toBeDefined();

    await wrapper.get('[data-testid="set-spaces"]').trigger('click');
    expect(
      wrapper.get('[data-testid="save"]').attributes('disabled')
    ).toBeDefined();

    await wrapper.get('[data-testid="save"]').trigger('click');
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('saves the trimmed content and clears the editor', async () => {
    const wrapper = mountNotes();

    await wrapper.get('[data-testid="set-text"]').trigger('click');
    const save = wrapper.get('[data-testid="save"]');
    expect(save.attributes('disabled')).toBeUndefined();

    await save.trigger('click');
    await flushPromises();

    expect(store.dispatch).toHaveBeenCalledWith('contactNotes/create', {
      content: '<p>Nota real</p>',
      contactId: '1',
    });
    expect(
      wrapper.get('[data-testid="save"]').attributes('disabled')
    ).toBeDefined();
  });

  it('keeps the content and shows an error when the API fails', async () => {
    const wrapper = mountNotes(() => Promise.reject(new Error('boom')));

    await wrapper.get('[data-testid="set-text"]').trigger('click');
    await wrapper.get('[data-testid="save"]').trigger('click');
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONTACTS_LAYOUT.SIDEBAR.NOTES.SAVE_ERROR'
    );
    expect(
      wrapper.get('[data-testid="save"]').attributes('disabled')
    ).toBeUndefined();
  });
});
