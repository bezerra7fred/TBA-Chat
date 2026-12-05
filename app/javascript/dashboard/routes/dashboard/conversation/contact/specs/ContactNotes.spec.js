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
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));
vi.mock('dashboard/composables/useKeyboardEvents', () => ({
  useKeyboardEvents: () => {},
}));

const EditorStub = defineComponent({
  name: 'NoteEditorStub',
  props: { modelValue: { type: String, default: '' } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h('div', { 'data-testid': 'editor', 'data-current': props.modelValue }, [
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
          'data-testid':
            props.label === 'CONTACTS_LAYOUT.SIDEBAR.NOTES.ADD_NOTE'
              ? 'add-note'
              : 'save',
          disabled: props.disabled,
          onClick: () => emit('click'),
        },
        props.label
      );
  },
});

const ModalStub = defineComponent({
  name: 'WootModalStub',
  setup(_, { slots }) {
    return () => h('div', slots.default ? slots.default() : null);
  },
});

const mountNotes = (dispatchImpl = () => Promise.resolve()) => {
  store.dispatch.mockReset();
  store.dispatch.mockImplementation(dispatchImpl);
  getters.getCurrentUser = { id: 1 };
  getters['contactNotes/getAllNotesByContactId'] = () => [];
  getters['contactNotes/getUIFlags'] = { isCreating: false, isFetching: false };

  return mount(ContactNotes, {
    props: { contactId: 1 },
    global: {
      stubs: {
        'woot-modal': ModalStub,
        Editor: EditorStub,
        NextButton: SaveButtonStub,
        Spinner: true,
      },
    },
  });
};

describe('conversation ContactNotes', () => {
  it('keeps Save disabled and sends nothing for an empty document', async () => {
    const wrapper = mountNotes();
    await flushPromises();

    await wrapper.get('[data-testid="set-empty"]').trigger('click');
    expect(
      wrapper.get('[data-testid="save"]').attributes('disabled')
    ).toBeDefined();

    await wrapper.get('[data-testid="set-spaces"]').trigger('click');
    expect(
      wrapper.get('[data-testid="save"]').attributes('disabled')
    ).toBeDefined();

    await wrapper.get('[data-testid="save"]').trigger('click');
    expect(store.dispatch).not.toHaveBeenCalledWith(
      'contactNotes/create',
      expect.anything()
    );
  });

  it('saves the trimmed content and clears the editor', async () => {
    const wrapper = mountNotes();
    await flushPromises();

    await wrapper.get('[data-testid="set-text"]').trigger('click');
    const save = wrapper.get('[data-testid="save"]');
    expect(save.attributes('disabled')).toBeUndefined();

    await save.trigger('click');
    await flushPromises();

    expect(store.dispatch).toHaveBeenCalledWith('contactNotes/create', {
      content: '<p>Nota real</p>',
      contactId: 1,
    });
    expect(
      wrapper.get('[data-testid="editor"]').attributes('data-current')
    ).toBe('');
  });

  it('keeps the content and shows an error when the API fails', async () => {
    const wrapper = mountNotes(action =>
      action === 'contactNotes/get'
        ? Promise.resolve()
        : Promise.reject(new Error('boom'))
    );
    await flushPromises();

    await wrapper.get('[data-testid="set-text"]').trigger('click');
    await wrapper.get('[data-testid="save"]').trigger('click');
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONTACTS_LAYOUT.SIDEBAR.NOTES.SAVE_ERROR'
    );
    expect(
      wrapper.get('[data-testid="editor"]').attributes('data-current')
    ).toBe('<p>Nota real</p>');
  });
});
