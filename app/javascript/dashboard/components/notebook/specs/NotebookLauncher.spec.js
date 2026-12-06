import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import NotebookAPI from 'dashboard/api/notebook';
import { __setUserId } from 'dashboard/composables/store';
import NotebookLauncher from '../NotebookLauncher.vue';

vi.mock('dashboard/composables/store', async () => {
  const { ref } = await import('vue');
  const userId = ref(1);
  return {
    useMapGetter: () => userId,
    __setUserId: value => {
      userId.value = value;
    },
  };
});

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ fullPath: '/' }),
}));

vi.mock('dashboard/api/notebook', () => ({
  default: {
    getState: vi.fn(),
    updateActiveTab: vi.fn(),
    createTab: vi.fn(),
    updateTab: vi.fn(),
    deleteTab: vi.fn(),
  },
}));

const tab = (id, overrides = {}) => ({
  id,
  title: `Nota ${id}`,
  content: `Conteudo ${id}`,
  position: id - 1,
  updated_at: '2026-12-06T12:00:00.000Z',
  ...overrides,
});

let wrapper;

const mountLauncher = () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  wrapper = mount(NotebookLauncher, {
    global: { plugins: [pinia] },
  });
  return wrapper;
};

const openNotebook = async () => {
  await wrapper.find('[data-testid="notebook-launcher"]').trigger('click');
  await flushPromises();
};

const textarea = () => wrapper.find('[data-testid="notebook-textarea"]');
const notebookWindow = () => wrapper.find('[data-testid="notebook-window"]');
const buttonByText = text =>
  wrapper.findAll('button').find(button => button.text() === text);

describe('NotebookLauncher', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.innerWidth = 1024;
    __setUserId(1);
    vi.clearAllMocks();
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], active_tab_id: 2, max_tabs: 20 },
    });
    NotebookAPI.updateActiveTab.mockImplementation(id =>
      Promise.resolve({ data: { active_tab_id: id } })
    );
    NotebookAPI.updateTab.mockImplementation((id, payload) =>
      Promise.resolve({ data: { ...tab(id), ...payload } })
    );
    NotebookAPI.createTab.mockResolvedValue({ data: tab(3) });
    NotebookAPI.deleteTab.mockResolvedValue({
      data: { tabs: [tab(2)], active_tab_id: 2 },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    window.innerWidth = 1024;
    vi.useRealTimers();
  });

  it('keeps the notebook icon available on any authenticated route', () => {
    mountLauncher();

    expect(wrapper.find('[data-testid="notebook-launcher"]').exists()).toBe(
      true
    );
    expect(notebookWindow().exists()).toBe(false);
  });

  it('opens the floating window and restores the saved tabs', async () => {
    mountLauncher();
    await openNotebook();

    expect(notebookWindow().exists()).toBe(true);
    expect(wrapper.find('[data-testid="notebook-tab-1"]').text()).toBe(
      'Nota 1'
    );
    expect(textarea().element.value).toBe('Conteudo 2');
  });

  it('clears local drafts when the signed-in user changes', async () => {
    NotebookAPI.getState
      .mockResolvedValueOnce({
        data: { tabs: [tab(1), tab(2)], active_tab_id: 2, max_tabs: 20 },
      })
      .mockResolvedValueOnce({
        data: { tabs: [tab(3)], active_tab_id: 3, max_tabs: 20 },
      });
    mountLauncher();
    await openNotebook();
    window.localStorage.setItem(
      'tba-notebook-drafts',
      JSON.stringify({ 1: { content: 'Rascunho do usuário anterior' } })
    );

    __setUserId(3);
    await flushPromises();

    expect(window.localStorage.getItem('tba-notebook-drafts')).toBeNull();
    expect(wrapper.find('[data-testid="notebook-tab-1"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="notebook-tab-3"]').exists()).toBe(true);
    expect(NotebookAPI.getState).toHaveBeenCalledTimes(2);
  });

  it('clamps the floating window inside a 375 px viewport', async () => {
    window.innerWidth = 375;
    mountLauncher();
    await openNotebook();

    const style = notebookWindow().element.style;
    expect(style.left).toBe('12px');
    expect(style.right).toBe('12px');
    expect(style.width).toBe('auto');
    expect(style.maxWidth).toBe('351px');
    expect(wrapper.find('[data-testid="notebook-launcher"]').exists()).toBe(
      true
    );
  });

  it('switches tabs without mixing their content', async () => {
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-tab-1"]').trigger('click');
    await flushPromises();

    expect(textarea().element.value).toBe('Conteudo 1');
    expect(NotebookAPI.updateActiveTab).toHaveBeenCalledWith(1);
  });

  it('minimizes and restores the window', async () => {
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-minimize"]').trigger('click');
    expect(textarea().exists()).toBe(false);

    await wrapper.find('[data-testid="notebook-minimize"]').trigger('click');
    expect(textarea().exists()).toBe(true);
  });

  it('creates a new tab and selects it', async () => {
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-new-tab"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.createTab).toHaveBeenCalledWith({
      title: 'NOTEBOOK.DEFAULT_TITLE',
    });
    expect(NotebookAPI.updateActiveTab).toHaveBeenCalledWith(3);
  });

  it('renames a tab on double click and Enter', async () => {
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-tab-1"]').trigger('dblclick');
    const input = wrapper.find('input[maxlength="80"]');
    await input.setValue('Renomeada');
    await input.trigger('keydown.enter');
    await flushPromises();

    expect(NotebookAPI.updateTab).toHaveBeenCalledWith(1, {
      title: 'Renomeada',
    });
  });

  it('closes a saved tab immediately', async () => {
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-tab-close-2"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.deleteTab).toHaveBeenCalledWith(2);
  });

  it('asks before closing a tab with an unsaved draft', async () => {
    mountLauncher();
    await openNotebook();

    await textarea().setValue('Texto ainda nÃ£o salvo');
    await wrapper.find('[data-testid="notebook-tab-close-2"]').trigger('click');

    expect(
      wrapper.find('[data-testid="notebook-confirm-close"]').exists()
    ).toBe(true);
    expect(NotebookAPI.deleteTab).not.toHaveBeenCalled();

    await buttonByText('NOTEBOOK.DISCARD').trigger('click');
    await flushPromises();

    expect(NotebookAPI.deleteTab).toHaveBeenCalledWith(2);
  });

  it('autosaves after the debounce and only once for a burst of typing', async () => {
    vi.useFakeTimers();
    mountLauncher();
    await wrapper.find('[data-testid="notebook-launcher"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);

    await textarea().setValue('a');
    await textarea().setValue('ab');
    await textarea().setValue('abc');

    expect(NotebookAPI.updateTab).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(599);
    expect(NotebookAPI.updateTab).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);
    expect(NotebookAPI.updateTab).toHaveBeenCalledWith(2, { content: 'abc' });
  });

  it('flushes the draft when the window closes', async () => {
    mountLauncher();
    await openNotebook();

    await textarea().setValue('Salvar ao fechar');
    await wrapper.find('[data-testid="notebook-close"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.updateTab).toHaveBeenCalledWith(2, {
      content: 'Salvar ao fechar',
    });
    expect(notebookWindow().exists()).toBe(false);
  });

  it('keeps a local draft after a network failure and retries it', async () => {
    NotebookAPI.updateTab
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: tab(2, { content: 'Sem rede' }) });
    mountLauncher();
    await openNotebook();

    await textarea().setValue('Sem rede');
    await wrapper.find('[data-testid="notebook-close"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(window.localStorage.getItem('tba-notebook-drafts'))['2']
        .content
    ).toBe('Sem rede');

    window.dispatchEvent(new Event('online'));
    await flushPromises();

    expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem('tba-notebook-drafts')).toBe('{}');
  });
});
