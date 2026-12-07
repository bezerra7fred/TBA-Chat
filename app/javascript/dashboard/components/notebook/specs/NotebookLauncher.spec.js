import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import NotebookAPI from 'dashboard/api/notebook';
import { __setUserId } from 'dashboard/composables/store';
import { useNotebookStore } from 'dashboard/stores/notebook';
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
    unlock: vi.fn(),
    setPassword: vi.fn(),
    removePassword: vi.fn(),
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

// The sidebar entry calls the store; the launcher only renders the window.
const openNotebook = async () => {
  useNotebookStore().show();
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
    vi.useRealTimers();
  });

  const pressShortcut = () =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, altKey: true })
    );

  describe('window opened from the sidebar', () => {
    it('has no floating launcher button on any screen', async () => {
      mountLauncher();
      expect(wrapper.find('[data-testid="notebook-launcher"]').exists()).toBe(
        false
      );
      expect(wrapper.findAll('button')).toHaveLength(0);
      expect(notebookWindow().exists()).toBe(false);

      window.innerWidth = 375;
      window.dispatchEvent(new Event('resize'));
      await flushPromises();
      expect(wrapper.findAll('button')).toHaveLength(0);
    });

    it('opens through the store in the bottom-right corner on desktop', async () => {
      mountLauncher();
      await openNotebook();

      const style = notebookWindow().element.style;
      expect(style.bottom).toBe('24px');
      expect(style.right).toBe('24px');
      expect(style.width).toBe('26rem');
      expect(style.maxHeight).toBe('calc(100vh - 48px)');
    });

    it('stays open and restores a minimized window when shown again', async () => {
      mountLauncher();
      await openNotebook();
      await wrapper.find('[data-testid="notebook-minimize"]').trigger('click');
      expect(textarea().exists()).toBe(false);

      await openNotebook();

      expect(notebookWindow().exists()).toBe(true);
      expect(textarea().exists()).toBe(true);
      expect(wrapper.findAll('[data-testid="notebook-window"]')).toHaveLength(
        1
      );
      expect(NotebookAPI.getState).toHaveBeenCalledTimes(1);
    });

    it('keeps the Ctrl/Cmd+Alt+N shortcut as a toggle', async () => {
      mountLauncher();

      pressShortcut();
      await flushPromises();
      expect(notebookWindow().exists()).toBe(true);

      pressShortcut();
      await flushPromises();
      expect(notebookWindow().exists()).toBe(false);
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

  it('does not show the previous user notes when an archive answers after the user changed', async () => {
    let resolveArchive;
    NotebookAPI.archiveTab.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveArchive = resolve;
        })
    );
    NotebookAPI.getState
      .mockResolvedValueOnce({
        data: { tabs: [tab(1), tab(2)], active_tab_id: 2, max_tabs: 20 },
      })
      .mockResolvedValueOnce({
        data: { tabs: [tab(3)], active_tab_id: 3, max_tabs: 20 },
      });
    mountLauncher();
    await openNotebook();
    await wrapper.find('[data-testid="notebook-tab-close-2"]').trigger('click');
    await flushPromises();

    __setUserId(3);
    await flushPromises();
    resolveArchive({
      data: { tabs: [tab(1)], archived_tabs: [archived(2)], active_tab_id: 1 },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="notebook-tab-1"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="notebook-tab-3"]').exists()).toBe(true);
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
    expect(style.bottom).toBe('12px');
    expect(style.maxHeight).toBe('calc(100vh - 24px)');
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

  describe('when a draft recovery and new edits write the same note', () => {
    const DRAFTS = 'tba-notebook-drafts';
    let server;
    let held;
    let requests;
    let inFlight;
    let maxInFlight;

    // What the backend holds for note 2, in the shape of its answers.
    const note2 = () => ({
      ...tab(2),
      content: server.content,
      updated_at: server.updatedAt,
    });
    const notebookState = () =>
      server.archived
        ? {
            tabs: [tab(1)],
            archived_tabs: [
              archived(2, {
                updated_at: server.updatedAt,
                excerpt: server.content,
              }),
            ],
            active_tab_id: 1,
          }
        : { tabs: [tab(1), note2()], archived_tabs: [], active_tab_id: 2 };

    // Every request for note 2 waits until the test answers it, and the server
    // applies it only then. The answer order is the order the server applies
    // the writes, so two writes in flight at once could land out of order.
    const hold = (kind, apply) => (id, payload) => {
      requests.push(payload ? [kind, payload] : [kind]);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise((resolve, reject) => {
        held.push({
          kind,
          answer: () => {
            inFlight -= 1;
            resolve({ data: apply(payload) });
          },
          fail: () => {
            inFlight -= 1;
            reject(new Error('offline'));
          },
        });
      });
    };

    const answer = async (kind, { fail = false } = {}) => {
      const index = held.findIndex(request => request.kind === kind);
      expect(index).not.toBe(-1);
      const [request] = held.splice(index, 1);
      if (fail) request.fail();
      else request.answer();
      await flushPromises();
    };

    const drafts = () => JSON.parse(window.localStorage.getItem(DRAFTS));

    // Draft A was left by an archive whose last edit could not be saved.
    const mountWithDraftA = async () => {
      window.localStorage.setItem(
        DRAFTS,
        JSON.stringify({ 2: { content: 'Texto A' } })
      );
      mountLauncher();
      await openNotebook();
    };

    const openArchivedNote = async () => {
      await wrapper
        .find('[data-testid="notebook-toggle-list"]')
        .trigger('click');
      await wrapper.find('[data-testid="notebook-note-2"]').trigger('click');
      await flushPromises();
    };

    const typeAndClose = async text => {
      await textarea().setValue(text);
      await wrapper
        .find('[data-testid="notebook-tab-close-2"]')
        .trigger('click');
      await flushPromises();
    };

    beforeEach(() => {
      server = {
        content: 'Texto antigo',
        updatedAt: '2026-12-06T12:00:00.000Z',
        archived: true,
        writes: 0,
      };
      held = [];
      requests = [];
      inFlight = 0;
      maxInFlight = 0;
      NotebookAPI.getState.mockImplementation(() =>
        Promise.resolve({ data: notebookState() })
      );
      NotebookAPI.updateTab.mockImplementation(
        hold('updateTab', payload => {
          server.writes += 1;
          server.content = payload.content;
          server.updatedAt = `2026-12-06T13:00:0${server.writes}.000Z`;
          return note2();
        })
      );
      NotebookAPI.reopenTab.mockImplementation(
        hold('reopenTab', () => {
          server.archived = false;
          return notebookState();
        })
      );
      NotebookAPI.archiveTab.mockImplementation(
        hold('archiveTab', () => {
          server.archived = true;
          return notebookState();
        })
      );
      NotebookAPI.deleteTab.mockImplementation(
        hold('deleteTab', () => ({
          tabs: [tab(1)],
          archived_tabs: [],
          active_tab_id: 1,
        }))
      );
    });

    it.each([
      ['before the note is reopened', true],
      ['while the reopen waits for it', false],
    ])(
      'lands a late recovery answered %s before the new text, so B wins',
      async (_, answeredBeforeOpening) => {
        await mountWithDraftA();
        expect(requests).toEqual([['updateTab', { content: 'Texto A' }]]);
        if (answeredBeforeOpening) await answer('updateTab');

        await openArchivedNote();
        if (!answeredBeforeOpening) {
          // The reopen waits for the recovery, so B cannot be typed yet.
          expect(NotebookAPI.reopenTab).not.toHaveBeenCalled();
          expect(wrapper.find('[data-testid="notebook-tab-2"]').exists()).toBe(
            false
          );
          await answer('updateTab');
        }
        await answer('reopenTab');
        expect(textarea().element.value).toBe('Texto A');

        await typeAndClose('Texto B');
        await answer('updateTab');
        await answer('archiveTab');

        expect(requests).toEqual([
          ['updateTab', { content: 'Texto A' }],
          ['reopenTab'],
          ['updateTab', { content: 'Texto B' }],
          ['archiveTab'],
        ]);
        expect(maxInFlight).toBe(1);
        expect(server.content).toBe('Texto B');
        expect(window.localStorage.getItem(DRAFTS)).toBe('{}');
        await wrapper
          .find('[data-testid="notebook-toggle-list"]')
          .trigger('click');
        const archivedList = wrapper.find(
          '[data-testid="notebook-list-archived"]'
        );
        expect(archivedList.text()).toContain('Texto B');
        expect(archivedList.text()).not.toContain('Texto A');
      }
    );

    it('reopens with the draft a failed recovery kept, and the new text still wins', async () => {
      await mountWithDraftA();
      await openArchivedNote();
      expect(NotebookAPI.reopenTab).not.toHaveBeenCalled();

      await answer('updateTab', { fail: true });
      await answer('reopenTab');
      // The undelivered draft is back in the editor, still unsaved.
      expect(textarea().element.value).toBe('Texto A');
      expect(drafts()['2'].content).toBe('Texto A');

      await typeAndClose('Texto A e B');
      await answer('updateTab');
      await answer('archiveTab');

      expect(requests).toEqual([
        ['updateTab', { content: 'Texto A' }],
        ['reopenTab'],
        ['updateTab', { content: 'Texto A e B' }],
        ['archiveTab'],
      ]);
      expect(maxInFlight).toBe(1);
      expect(server.content).toBe('Texto A e B');
      expect(window.localStorage.getItem(DRAFTS)).toBe('{}');
    });

    it('deletes the note only after its recovery answered', async () => {
      await mountWithDraftA();
      await wrapper
        .find('[data-testid="notebook-toggle-list"]')
        .trigger('click');
      await wrapper
        .find('[data-testid="notebook-note-delete-2"]')
        .trigger('click');
      await wrapper
        .find('[data-testid="notebook-confirm-delete-button"]')
        .trigger('click');
      await flushPromises();
      expect(NotebookAPI.deleteTab).not.toHaveBeenCalled();

      await answer('updateTab');
      await answer('deleteTab');

      expect(requests.map(([kind]) => kind)).toEqual([
        'updateTab',
        'deleteTab',
      ]);
      expect(maxInFlight).toBe(1);
      expect(window.localStorage.getItem(DRAFTS)).toBe('{}');
      expect(wrapper.find('[data-testid="notebook-note-2"]').exists()).toBe(
        false
      );
    });

    it('keeps a draft that changed while its recovery was in flight', async () => {
      await mountWithDraftA();
      // Another window of the app wrote a newer draft meanwhile.
      window.localStorage.setItem(
        DRAFTS,
        JSON.stringify({ 2: { content: 'Texto C' } })
      );
      await answer('updateTab');

      expect(drafts()['2'].content).toBe('Texto C');
    });

    it.each(['confirmed', 'lost'])(
      'keeps the newest draft when an older save is %s',
      async outcome => {
        server.archived = false;
        mountLauncher();
        await openNotebook();
        await textarea().setValue('Texto A');
        window.dispatchEvent(new Event('online'));
        await flushPromises();
        await textarea().setValue('Texto B');

        await answer('updateTab', { fail: outcome === 'lost' });

        expect(drafts()['2'].content).toBe('Texto B');
      }
    );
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
    useNotebookStore().show();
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

  describe('screen lock', () => {
    const lockError = () => ({
      response: { status: 401, data: { notebook_lock: true, locked: true } },
    });
    const lockScreen = () => wrapper.find('[data-testid="notebook-lock"]');
    const passwordInput = () =>
      wrapper.find('[data-testid="notebook-unlock-password"]');

    const mountAttached = () => {
      const pinia = createPinia();
      setActivePinia(pinia);
      wrapper = mount(NotebookLauncher, {
        global: { plugins: [pinia] },
        attachTo: document.body,
      });
      return wrapper;
    };

    beforeEach(() => {
      NotebookAPI.getState.mockResolvedValue({
        data: { locked: true, password_protected: true, max_tabs: 20 },
      });
    });

    it('opens on the lock screen with the password field focused and no note', async () => {
      mountAttached();
      await openNotebook();

      expect(lockScreen().exists()).toBe(true);
      expect(document.activeElement).toBe(passwordInput().element);
      expect(passwordInput().attributes('type')).toBe('password');
      expect(textarea().exists()).toBe(false);
      expect(wrapper.find('[role="tablist"]').exists()).toBe(false);
      expect(
        wrapper.find('[data-testid="notebook-toggle-list"]').exists()
      ).toBe(false);
    });

    it('shows an alert for a wrong password and opens the notes with the right one', async () => {
      NotebookAPI.unlock
        .mockRejectedValueOnce(lockError())
        .mockResolvedValueOnce({ data: { unlock_token: 'tok' } });
      mountAttached();
      await openNotebook();

      await passwordInput().setValue('errada');
      await lockScreen().trigger('submit');
      await flushPromises();

      expect(wrapper.find('[data-testid="notebook-unlock-error"]').text()).toBe(
        'NOTEBOOK.LOCK.WRONG_PASSWORD'
      );
      expect(
        wrapper.find('[data-testid="notebook-unlock-error"]').attributes('role')
      ).toBe('alert');
      expect(passwordInput().element.value).toBe('');

      NotebookAPI.getState.mockResolvedValue({
        data: {
          locked: false,
          password_protected: true,
          tabs: [tab(1)],
          active_tab_id: 1,
        },
      });
      await passwordInput().setValue('segredo1');
      await lockScreen().trigger('submit');
      await flushPromises();

      expect(NotebookAPI.unlock).toHaveBeenLastCalledWith('segredo1');
      expect(NotebookAPI.getState).toHaveBeenLastCalledWith('tok');
      expect(lockScreen().exists()).toBe(false);
      expect(textarea().element.value).toBe('Conteudo 1');
    });

    it('explains the wait after too many attempts', async () => {
      NotebookAPI.unlock.mockRejectedValue({ response: { status: 429 } });
      mountAttached();
      await openNotebook();

      await passwordInput().setValue('errada');
      await lockScreen().trigger('submit');
      await flushPromises();

      expect(wrapper.find('[data-testid="notebook-unlock-error"]').text()).toBe(
        'NOTEBOOK.LOCK.TOO_MANY_ATTEMPTS'
      );
    });

    it('goes back to the lock screen when a save is refused, keeping the text as a draft', async () => {
      vi.useFakeTimers();
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1), tab(2)], active_tab_id: 2, max_tabs: 20 },
      });
      NotebookAPI.updateTab.mockRejectedValue(lockError());
      mountLauncher();
      await openNotebook();

      await textarea().setValue('Texto ainda nao salvo');
      await vi.advanceTimersByTimeAsync(700);
      await flushPromises();

      expect(lockScreen().exists()).toBe(true);
      expect(textarea().exists()).toBe(false);
      expect(
        JSON.parse(window.localStorage.getItem('tba-notebook-drafts'))['2']
          .content
      ).toBe('Texto ainda nao salvo');

      await vi.advanceTimersByTimeAsync(10000);
      expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);
    });

    it('protects the notebook with a confirmed password', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1)], active_tab_id: 1, password_protected: false },
      });
      NotebookAPI.setPassword.mockResolvedValue({
        data: { unlock_token: 'tok', password_protected: true },
      });
      mountLauncher();
      await openNotebook();

      await wrapper.find('[data-testid="notebook-lock-menu"]').trigger('click');
      await wrapper
        .find('[data-testid="notebook-lock-protect"]')
        .trigger('click');
      const dialog = () =>
        wrapper.find('[data-testid="notebook-password-dialog"]');
      expect(dialog().text()).toContain('NOTEBOOK.LOCK.WARNING');
      expect(
        wrapper.find('[data-testid="notebook-password-current"]').exists()
      ).toBe(false);

      await wrapper
        .find('[data-testid="notebook-password-new"]')
        .setValue('segredo1');
      await wrapper
        .find('[data-testid="notebook-password-confirm"]')
        .setValue('outra');
      await dialog().trigger('submit');
      expect(
        wrapper.find('[data-testid="notebook-password-error"]').text()
      ).toBe('NOTEBOOK.LOCK.PASSWORD_MISMATCH');
      expect(NotebookAPI.setPassword).not.toHaveBeenCalled();

      await wrapper
        .find('[data-testid="notebook-password-confirm"]')
        .setValue('segredo1');
      await dialog().trigger('submit');
      await flushPromises();

      expect(NotebookAPI.setPassword).toHaveBeenCalledWith(
        'segredo1',
        undefined
      );
      expect(dialog().exists()).toBe(false);
      expect(wrapper.find('[data-testid="notebook-lock-notice"]').text()).toBe(
        'NOTEBOOK.LOCK.SAVED'
      );
      expect(textarea().exists()).toBe(true);
    });

    it('removes the password only with the right current password', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1)], active_tab_id: 1, password_protected: true },
      });
      NotebookAPI.removePassword
        .mockRejectedValueOnce(lockError())
        .mockResolvedValueOnce({ data: { password_protected: false } });
      mountLauncher();
      await openNotebook();

      await wrapper.find('[data-testid="notebook-lock-menu"]').trigger('click');
      await wrapper
        .find('[data-testid="notebook-lock-remove"]')
        .trigger('click');
      const dialog = () =>
        wrapper.find('[data-testid="notebook-password-dialog"]');

      await wrapper
        .find('[data-testid="notebook-password-current"]')
        .setValue('errada');
      await dialog().trigger('submit');
      await flushPromises();
      expect(
        wrapper.find('[data-testid="notebook-password-error"]').text()
      ).toBe('NOTEBOOK.LOCK.WRONG_CURRENT_PASSWORD');
      expect(lockScreen().exists()).toBe(false);

      await wrapper
        .find('[data-testid="notebook-password-current"]')
        .setValue('segredo1');
      await dialog().trigger('submit');
      await flushPromises();

      expect(NotebookAPI.removePassword).toHaveBeenLastCalledWith('segredo1');
      expect(wrapper.find('[data-testid="notebook-lock-notice"]').text()).toBe(
        'NOTEBOOK.LOCK.REMOVED'
      );
    });

    it('locks again on close and asks for the password on reopen, keeping unsaved text', async () => {
      vi.useFakeTimers();
      // A fresh answer per call, like the server: the store edits the tabs it
      // receives, and a reused object would already carry the draft.
      const unlocked = () => ({
        data: {
          locked: false,
          password_protected: true,
          tabs: [tab(1), tab(2)],
          active_tab_id: 2,
          max_tabs: 20,
        },
      });
      const locked = {
        data: { locked: true, password_protected: true, max_tabs: 20 },
      };
      NotebookAPI.getState
        .mockResolvedValueOnce(locked)
        .mockResolvedValueOnce(unlocked())
        .mockResolvedValueOnce(locked)
        .mockResolvedValueOnce(unlocked());
      NotebookAPI.unlock
        .mockResolvedValueOnce({ data: { unlock_token: 'tok' } })
        .mockResolvedValueOnce({ data: { unlock_token: 'novo' } });
      NotebookAPI.updateTab
        .mockRejectedValueOnce(new Error('offline'))
        .mockImplementation((id, payload) =>
          Promise.resolve({ data: { ...tab(id), ...payload } })
        );
      const drafts = () =>
        JSON.parse(window.localStorage.getItem('tba-notebook-drafts'));
      mountAttached();
      await openNotebook();
      await passwordInput().setValue('segredo1');
      await lockScreen().trigger('submit');
      await flushPromises();
      expect(textarea().exists()).toBe(true);

      await textarea().setValue('Texto sem rede');
      await wrapper.find('[data-testid="notebook-close"]').trigger('click');
      await flushPromises();

      const store = useNotebookStore();
      expect(notebookWindow().exists()).toBe(false);
      expect(store.locked).toBe(true);
      expect(store.unlockToken).toBeNull();
      expect(store.tabs).toEqual([]);
      expect(drafts()['2'].content).toBe('Texto sem rede');
      await vi.advanceTimersByTimeAsync(10000);
      expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);

      await openNotebook();
      expect(lockScreen().exists()).toBe(true);
      expect(textarea().exists()).toBe(false);
      expect(document.activeElement).toBe(passwordInput().element);
      expect(NotebookAPI.getState).toHaveBeenLastCalledWith();

      await passwordInput().setValue('segredo1');
      await lockScreen().trigger('submit');
      await flushPromises();
      expect(NotebookAPI.getState).toHaveBeenLastCalledWith('novo');
      expect(textarea().element.value).toBe('Texto sem rede');

      await vi.advanceTimersByTimeAsync(700);
      await flushPromises();
      expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(2);
      expect(NotebookAPI.updateTab).toHaveBeenLastCalledWith(
        2,
        { content: 'Texto sem rede' },
        'novo'
      );
      expect(drafts()).toEqual({});
    });

    it('reopens without a password prompt when no password is set', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1)], active_tab_id: 1, password_protected: false },
      });
      mountLauncher();
      await openNotebook();

      await wrapper.find('[data-testid="notebook-close"]').trigger('click');
      await flushPromises();
      await openNotebook();

      expect(lockScreen().exists()).toBe(false);
      expect(textarea().exists()).toBe(true);
      expect(NotebookAPI.getState).toHaveBeenCalledTimes(1);
    });
  });
});
