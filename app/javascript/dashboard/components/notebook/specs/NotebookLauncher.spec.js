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
    archiveTab: vi.fn(),
    reopenTab: vi.fn(),
    deleteTab: vi.fn(),
  },
}));

const archived = (id, overrides = {}) => ({
  id,
  title: `Nota ${id}`,
  updated_at: '2026-12-05T09:30:00.000Z',
  closed_at: '2026-12-06T10:00:00.000Z',
  excerpt: `Trecho ${id}`,
  ...overrides,
});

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
    NotebookAPI.archiveTab.mockResolvedValue({
      data: {
        tabs: [tab(1)],
        archived_tabs: [archived(2)],
        active_tab_id: 1,
      },
    });
    NotebookAPI.reopenTab.mockResolvedValue({
      data: {
        tabs: [tab(1), tab(2), tab(9, { content: 'Texto guardado' })],
        archived_tabs: [],
        active_tab_id: 9,
      },
    });
    NotebookAPI.deleteTab.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], archived_tabs: [], active_tab_id: 2 },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    window.innerWidth = 1024;
    window.innerHeight = 768;
    document
      .querySelectorAll('[data-notebook-avoid]')
      .forEach(element => element.remove());
    vi.useRealTimers();
  });

  // jsdom has no layout, so the composer box is described by its rectangle.
  const addComposer = rect => {
    const composer = document.createElement('div');
    composer.setAttribute('data-notebook-avoid', '');
    composer.getBoundingClientRect = () => ({
      ...rect,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
    });
    document.body.appendChild(composer);
    return composer;
  };

  const launcherStyle = () =>
    wrapper.find('[data-testid="notebook-launcher"]').element.style;

  describe('launcher placement', () => {
    it('stays in the bottom corner when no composer is on screen', () => {
      mountLauncher();

      expect(launcherStyle().bottom).toBe('24px');
      expect(launcherStyle().right).toBe('24px');
    });

    it('floats above the composer at 375 px and opens the window above it', async () => {
      window.innerWidth = 375;
      window.innerHeight = 667;
      addComposer({ top: 520, bottom: 667, left: 0, right: 375 });
      mountLauncher();
      await openNotebook();

      // 667 - 520 + 12 px gap: the launcher clears Send, attachments and emoji.
      expect(launcherStyle().bottom).toBe('159px');
      expect(launcherStyle().right).toBe('12px');
      expect(notebookWindow().element.style.bottom).toBe('211px');
      expect(notebookWindow().element.style.maxHeight).toBe(
        'calc(100vh - 223px)'
      );
    });

    it('keeps to the conversation column on a wide screen with the contact panel open', async () => {
      window.innerWidth = 1280;
      window.innerHeight = 800;
      addComposer({ top: 640, bottom: 800, left: 320, right: 900 });
      mountLauncher();
      await flushPromises();

      expect(launcherStyle().bottom).toBe('172px');
      expect(launcherStyle().right).toBe('392px');
    });

    it('follows the composer when it appears after navigation', async () => {
      vi.useFakeTimers();
      window.innerHeight = 800;
      mountLauncher();
      expect(launcherStyle().bottom).toBe('24px');

      addComposer({ top: 700, bottom: 800, left: 0, right: 1024 });
      await vi.advanceTimersByTimeAsync(1000);

      expect(launcherStyle().bottom).toBe('112px');
    });

    it('keeps the launcher and a usable window when the composer fills the viewport', async () => {
      window.innerHeight = 600;
      addComposer({ top: 0, bottom: 600, left: 0, right: 1024 });
      mountLauncher();
      await openNotebook();

      expect(launcherStyle().bottom).toBe('548px');
      // 600 - 280 px minimum - 12 px margin: the window overlaps the top of
      // the composer instead of collapsing to no height.
      expect(notebookWindow().element.style.bottom).toBe('308px');
      expect(notebookWindow().element.style.maxHeight).toBe(
        'calc(100vh - 320px)'
      );
    });
  });

  describe('save ordering', () => {
    it('never lets an older save land after a newer one, even when closing the tab', async () => {
      let resolveFirstSave;
      NotebookAPI.updateTab.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirstSave = resolve;
          })
      );
      mountLauncher();
      await openNotebook();

      await textarea().setValue('Texto A');
      window.dispatchEvent(new Event('online'));
      await flushPromises();
      expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);

      // B is typed and its autosave is requested while the PATCH of A waits.
      await textarea().setValue('Texto B');
      window.dispatchEvent(new Event('online'));
      await flushPromises();
      expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);

      await wrapper
        .find('[data-testid="notebook-tab-close-2"]')
        .trigger('click');
      await flushPromises();
      expect(NotebookAPI.archiveTab).not.toHaveBeenCalled();

      // The old reply arrives last; it must not roll the note back to A.
      resolveFirstSave({ data: tab(2, { content: 'Texto A' }) });
      await flushPromises();

      expect(NotebookAPI.updateTab.mock.calls.map(call => call[1])).toEqual([
        { content: 'Texto A' },
        { content: 'Texto B' },
      ]);
      expect(
        NotebookAPI.updateTab.mock.invocationCallOrder.at(-1)
      ).toBeLessThan(NotebookAPI.archiveTab.mock.invocationCallOrder[0]);
      expect(window.localStorage.getItem('tba-notebook-drafts')).toBe('{}');

      await wrapper
        .find('[data-testid="notebook-toggle-list"]')
        .trigger('click');
      const archivedList = wrapper.find(
        '[data-testid="notebook-list-archived"]'
      );
      expect(archivedList.text()).toContain('Texto B');
      expect(archivedList.text()).not.toContain('Texto A');
    });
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

  it('closing a tab archives the note into the list and moves the active tab', async () => {
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-tab-close-2"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.archiveTab).toHaveBeenCalledWith(2);
    expect(NotebookAPI.deleteTab).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="notebook-tab-2"]').exists()).toBe(false);
    expect(textarea().element.value).toBe('Conteudo 1');
    expect(
      wrapper.find('[data-testid="notebook-confirm-delete"]').exists()
    ).toBe(false);

    await wrapper.find('[data-testid="notebook-toggle-list"]').trigger('click');
    const archivedList = wrapper.find('[data-testid="notebook-list-archived"]');
    expect(archivedList.text()).toContain('Nota 2');
    // The excerpt follows the last saved revision of the closed tab.
    expect(archivedList.text()).toContain('Conteudo 2');
  });

  describe('when text arrives while the archive request is in flight', () => {
    let resolveArchive;

    const delayArchive = () => {
      NotebookAPI.archiveTab.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveArchive = resolve;
          })
      );
    };

    const archivedState = {
      data: {
        tabs: [tab(1)],
        archived_tabs: [archived(2, { excerpt: 'Conteudo 2' })],
        active_tab_id: 1,
      },
    };

    it('locks the editor and saves the late text before the tab leaves', async () => {
      delayArchive();
      mountLauncher();
      await openNotebook();

      await wrapper
        .find('[data-testid="notebook-tab-close-2"]')
        .trigger('click');
      await flushPromises();
      expect(textarea().attributes('readonly')).toBeDefined();

      // A keystroke that still lands (setValue bypasses readonly) must survive.
      await textarea().setValue('Texto B');
      resolveArchive(archivedState);
      await flushPromises();

      expect(NotebookAPI.updateTab).toHaveBeenCalledWith(2, {
        content: 'Texto B',
      });
      expect(
        NotebookAPI.updateTab.mock.invocationCallOrder.at(-1)
      ).toBeGreaterThan(NotebookAPI.archiveTab.mock.invocationCallOrder[0]);
      expect(wrapper.find('[data-testid="notebook-tab-2"]').exists()).toBe(
        false
      );
      expect(window.localStorage.getItem('tba-notebook-drafts')).toBe('{}');

      await wrapper
        .find('[data-testid="notebook-toggle-list"]')
        .trigger('click');
      expect(
        wrapper.find('[data-testid="notebook-list-archived"]').text()
      ).toContain('Texto B');
    });

    it('reopens the note and keeps the draft when the late text cannot be saved', async () => {
      delayArchive();
      NotebookAPI.updateTab.mockRejectedValueOnce(new Error('offline'));
      NotebookAPI.reopenTab.mockResolvedValueOnce({
        data: { tabs: [tab(1), tab(2)], archived_tabs: [], active_tab_id: 2 },
      });
      mountLauncher();
      await openNotebook();

      await wrapper
        .find('[data-testid="notebook-tab-close-2"]')
        .trigger('click');
      await flushPromises();
      await textarea().setValue('Texto B');
      resolveArchive(archivedState);
      await flushPromises();

      expect(NotebookAPI.reopenTab).toHaveBeenCalledWith(2);
      expect(wrapper.find('[data-testid="notebook-tab-2"]').exists()).toBe(
        true
      );
      expect(textarea().element.value).toBe('Texto B');
      expect(textarea().attributes('readonly')).toBeUndefined();
      expect(
        JSON.parse(window.localStorage.getItem('tba-notebook-drafts'))['2']
          .content
      ).toBe('Texto B');
      expect(wrapper.find('[data-testid="notebook-notice"]').text()).toBe(
        'NOTEBOOK.ARCHIVE_ERROR'
      );
    });

    it('sends a leftover draft of an archived note on the next load', async () => {
      window.localStorage.setItem(
        'tba-notebook-drafts',
        JSON.stringify({ 2: { content: 'Texto B' } })
      );
      NotebookAPI.getState.mockResolvedValue(archivedState);
      mountLauncher();
      await openNotebook();

      expect(NotebookAPI.updateTab).toHaveBeenCalledWith(2, {
        content: 'Texto B',
      });
      expect(window.localStorage.getItem('tba-notebook-drafts')).toBe('{}');
    });
  });

  it('saves pending text before archiving, without asking', async () => {
    mountLauncher();
    await openNotebook();

    await textarea().setValue('Texto ainda não salvo');
    await wrapper.find('[data-testid="notebook-tab-close-2"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.updateTab).toHaveBeenCalledWith(2, {
      content: 'Texto ainda não salvo',
    });
    expect(NotebookAPI.updateTab.mock.invocationCallOrder[0]).toBeLessThan(
      NotebookAPI.archiveTab.mock.invocationCallOrder[0]
    );
    expect(NotebookAPI.archiveTab).toHaveBeenCalledWith(2);
    expect(window.localStorage.getItem('tba-notebook-drafts')).toBe('{}');
  });

  it('keeps the tab open with its draft when the save before archiving fails', async () => {
    NotebookAPI.updateTab.mockRejectedValueOnce(new Error('offline'));
    mountLauncher();
    await openNotebook();

    await textarea().setValue('Sem rede');
    await wrapper.find('[data-testid="notebook-tab-close-2"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.archiveTab).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="notebook-tab-2"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="notebook-notice"]').text()).toBe(
      'NOTEBOOK.ARCHIVE_ERROR'
    );
    expect(
      JSON.parse(window.localStorage.getItem('tba-notebook-drafts'))['2']
        .content
    ).toBe('Sem rede');
  });

  it('lists open and archived notes like files with title, date and excerpt', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1), tab(2)],
        archived_tabs: [archived(7), archived(8)],
        active_tab_id: 2,
      },
    });
    mountLauncher();
    await openNotebook();

    await wrapper.find('[data-testid="notebook-toggle-list"]').trigger('click');

    const openList = wrapper.find('[data-testid="notebook-list-open"]');
    const archivedList = wrapper.find('[data-testid="notebook-list-archived"]');
    expect(openList.findAll('li')).toHaveLength(2);
    expect(openList.text()).toContain('Conteudo 1');
    expect(archivedList.findAll('li')).toHaveLength(2);
    expect(archivedList.text()).toContain('Nota 7');
    expect(archivedList.text()).toContain('Trecho 8');
    expect(archivedList.text()).toMatch(/2026/);
    expect(textarea().exists()).toBe(false);
  });

  it('reopens an archived note from the list with one click', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1), tab(2)],
        archived_tabs: [archived(9)],
        active_tab_id: 2,
      },
    });
    mountLauncher();
    await openNotebook();
    await wrapper.find('[data-testid="notebook-toggle-list"]').trigger('click');

    await wrapper.find('[data-testid="notebook-note-9"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.reopenTab).toHaveBeenCalledWith(9);
    expect(wrapper.find('[data-testid="notebook-list"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="notebook-tab-9"]').exists()).toBe(true);
    expect(textarea().element.value).toBe('Texto guardado');
  });

  it('does not reopen past the open tab limit', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1), tab(2)],
        archived_tabs: [archived(9)],
        active_tab_id: 2,
        max_tabs: 2,
      },
    });
    mountLauncher();
    await openNotebook();
    await wrapper.find('[data-testid="notebook-toggle-list"]').trigger('click');

    await wrapper.find('[data-testid="notebook-note-9"]').trigger('click');
    await flushPromises();

    expect(NotebookAPI.reopenTab).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="notebook-notice"]').text()).toBe(
      'NOTEBOOK.TAB_LIMIT'
    );
  });

  it('deletes a note for good only after confirmation', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1), tab(2)],
        archived_tabs: [archived(9)],
        active_tab_id: 2,
      },
    });
    mountLauncher();
    await openNotebook();
    await wrapper.find('[data-testid="notebook-toggle-list"]').trigger('click');

    await wrapper
      .find('[data-testid="notebook-note-delete-9"]')
      .trigger('click');
    expect(NotebookAPI.deleteTab).not.toHaveBeenCalled();
    expect(
      wrapper.find('[data-testid="notebook-confirm-delete"]').exists()
    ).toBe(true);

    await buttonByText('NOTEBOOK.CANCEL').trigger('click');
    expect(NotebookAPI.deleteTab).not.toHaveBeenCalled();

    await wrapper
      .find('[data-testid="notebook-note-delete-9"]')
      .trigger('click');
    await wrapper
      .find('[data-testid="notebook-confirm-delete-button"]')
      .trigger('click');
    await flushPromises();

    expect(NotebookAPI.deleteTab).toHaveBeenCalledWith(9);
    expect(wrapper.find('[data-testid="notebook-note-9"]').exists()).toBe(
      false
    );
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
