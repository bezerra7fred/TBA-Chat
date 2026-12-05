import { mount, flushPromises } from '@vue/test-utils';
import AgentNotepad from '../AgentNotepad.vue';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  update: vi.fn(),
}));

vi.mock('dashboard/api/agentNotepad', () => ({ default: api }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

const mountNotepad = () =>
  mount(AgentNotepad, {
    props: { open: false },
    global: { stubs: { Button: true, Spinner: true } },
  });

const openNotepad = async wrapper => {
  await wrapper.setProps({ open: true });
  await flushPromises();
};

describe('AgentNotepad', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.get.mockReset();
    api.update.mockReset();
    api.get.mockResolvedValue({ data: { content: '' } });
    api.update.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads the signed-in agent notepad when opened', async () => {
    api.get.mockResolvedValue({ data: { content: 'Lembretes do dia' } });
    const wrapper = mountNotepad();

    await openNotepad(wrapper);

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(wrapper.get('textarea').element.value).toBe('Lembretes do dia');
    wrapper.unmount();
  });

  it('autosaves after the typing pause', async () => {
    const wrapper = mountNotepad();
    await openNotepad(wrapper);

    await wrapper.get('textarea').setValue('Cliente pediu retorno');
    expect(api.update).not.toHaveBeenCalled();

    vi.advanceTimersByTime(600);
    await flushPromises();

    expect(api.update).toHaveBeenCalledWith('Cliente pediu retorno');
    expect(wrapper.text()).toContain('CONVERSATION.NOTEPAD.SAVED');
    wrapper.unmount();
  });

  it('keeps the text and shows an error when the save fails', async () => {
    api.update.mockRejectedValue(new Error('boom'));
    const wrapper = mountNotepad();
    await openNotepad(wrapper);

    await wrapper.get('textarea').setValue('Não perder isto');
    vi.advanceTimersByTime(600);
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONVERSATION.NOTEPAD.ERROR'
    );
    expect(wrapper.get('textarea').element.value).toBe('Não perder isto');
    wrapper.unmount();
  });

  it('closes on Escape', async () => {
    const wrapper = mountNotepad();
    await openNotepad(wrapper);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
  });
});
