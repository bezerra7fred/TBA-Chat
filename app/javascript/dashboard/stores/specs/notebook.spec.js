import { setActivePinia, createPinia } from 'pinia';
import NotebookAPI from 'dashboard/api/notebook';
import { useNotebookStore } from '../notebook';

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

const tab = (id, overrides = {}) => ({
  id,
  title: `Nota ${id}`,
  content: `Conteúdo ${id}`,
  position: id - 1,
  updated_at: '2026-12-06T12:00:00.000Z',
  ...overrides,
});

describe('useNotebookStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it('loads the persisted tabs and active tab', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1), tab(2)],
        active_tab_id: 2,
        max_tabs: 20,
        max_title_length: 80,
        max_content_length: 100000,
      },
    });
    const store = useNotebookStore();

    await store.load();

    expect(store.tabs).toHaveLength(2);
    expect(store.activeTabId).toBe(2);
    expect(store.activeTab.title).toBe('Nota 2');
    expect(store.isLoaded).toBe(true);
    expect(store.isLoading).toBe(false);
  });

  it('opens and closes the global window', () => {
    const store = useNotebookStore();

    store.open();
    expect(store.isOpen).toBe(true);

    store.close();
    expect(store.isOpen).toBe(false);
  });

  it('creates a tab and makes it active', async () => {
    NotebookAPI.createTab.mockResolvedValue({ data: tab(3) });
    NotebookAPI.updateActiveTab.mockResolvedValue({
      data: { active_tab_id: 3 },
    });
    const store = useNotebookStore();

    await store.createTab('Nova nota');

    expect(NotebookAPI.createTab).toHaveBeenCalledWith({ title: 'Nova nota' });
    expect(store.tabs).toHaveLength(1);
    expect(store.activeTabId).toBe(3);
  });

  it('renames a tab without touching the other tabs', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], active_tab_id: 1 },
    });
    const store = useNotebookStore();
    await store.load();
    NotebookAPI.updateTab.mockResolvedValue({
      data: tab(1, { title: 'Renomeada' }),
    });

    await store.renameTab(1, 'Renomeada');

    expect(store.tabs[0].title).toBe('Renomeada');
    expect(store.tabs[1].title).toBe('Nota 2');
  });

  it('autosaves content and records the last saved time', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1)], active_tab_id: 1 },
    });
    const store = useNotebookStore();
    await store.load();
    NotebookAPI.updateTab.mockResolvedValue({
      data: tab(1, {
        content: 'Texto novo',
        updated_at: '2026-12-06T13:00:00.000Z',
      }),
    });

    await store.saveContent(1, 'Texto novo');

    expect(store.tabs[0].content).toBe('Texto novo');
    expect(store.lastSavedAt).toBe('2026-12-06T13:00:00.000Z');
    expect(store.isSaving).toBe(false);
    expect(store.saveError).toBe(false);
  });

  describe('save replies out of order', () => {
    const deferred = () => {
      let resolve;
      const promise = new Promise(done => {
        resolve = done;
      });
      return { promise, resolve };
    };

    const loadOneTab = async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1)], active_tab_id: 1 },
      });
      const store = useNotebookStore();
      await store.load();
      return store;
    };

    it('ignores an older reply that arrives after a newer one', async () => {
      const store = await loadOneTab();
      const first = deferred();
      const second = deferred();
      NotebookAPI.updateTab
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);

      store.applyContent(1, 'A');
      const saveA = store.saveContent(1, 'A');
      store.applyContent(1, 'B');
      const saveB = store.saveContent(1, 'B');

      second.resolve({
        data: tab(1, { content: 'B', updated_at: '2026-12-06T13:00:02.000Z' }),
      });
      await saveB;
      first.resolve({
        data: tab(1, { content: 'A', updated_at: '2026-12-06T13:00:01.000Z' }),
      });
      await saveA;

      expect(store.tabs[0].content).toBe('B');
      expect(store.tabs[0].updated_at).toBe('2026-12-06T13:00:02.000Z');
      expect(store.lastSavedAt).toBe('2026-12-06T13:00:02.000Z');
    });

    it('keeps text typed after the save was sent', async () => {
      const store = await loadOneTab();
      const pending = deferred();
      NotebookAPI.updateTab.mockReturnValueOnce(pending.promise);

      store.applyContent(1, 'A');
      const save = store.saveContent(1, 'A');
      store.applyContent(1, 'AB');
      pending.resolve({ data: tab(1, { content: 'A' }) });
      await save;

      expect(store.tabs[0].content).toBe('AB');
    });

    it('does not roll the body back when a rename reply carries older text', async () => {
      const store = await loadOneTab();
      store.applyContent(1, 'Texto novo');
      NotebookAPI.updateTab.mockResolvedValueOnce({
        data: tab(1, { title: 'Renomeada', content: 'Texto velho' }),
      });

      await store.renameTab(1, 'Renomeada');

      expect(store.tabs[0].title).toBe('Renomeada');
      expect(store.tabs[0].content).toBe('Texto novo');
    });
  });

  it('keeps the local text when the save fails', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1)], active_tab_id: 1 },
    });
    const store = useNotebookStore();
    await store.load();
    store.applyContent(1, 'Texto local');
    NotebookAPI.updateTab.mockRejectedValue(new Error('offline'));

    await expect(store.saveContent(1, 'Texto local')).rejects.toThrow(
      'offline'
    );

    expect(store.tabs[0].content).toBe('Texto local');
    expect(store.saveError).toBe(true);
    expect(store.isSaving).toBe(false);
  });

  it('closing a tab archives it and keeps it in the archived list', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], archived_tabs: [], active_tab_id: 2 },
    });
    const store = useNotebookStore();
    await store.load();
    store.applyContent(1, 'Texto local ainda não salvo');
    NotebookAPI.archiveTab.mockResolvedValue({
      data: {
        tabs: [tab(1)],
        archived_tabs: [{ id: 2, title: 'Nota 2', excerpt: 'Conteúdo 2' }],
        active_tab_id: 1,
      },
    });

    await store.closeTab(2);

    expect(NotebookAPI.archiveTab).toHaveBeenCalledWith(2);
    expect(NotebookAPI.deleteTab).not.toHaveBeenCalled();
    expect(store.tabs.map(item => item.id)).toEqual([1]);
    expect(store.tabs[0].content).toBe('Texto local ainda não salvo');
    expect(store.archivedTabs.map(item => item.id)).toEqual([2]);
    expect(store.activeTabId).toBe(1);
  });

  it('reopens an archived note as the active tab', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1)],
        archived_tabs: [{ id: 2, title: 'Nota 2' }],
        active_tab_id: 1,
      },
    });
    const store = useNotebookStore();
    await store.load();
    NotebookAPI.reopenTab.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], archived_tabs: [], active_tab_id: 2 },
    });

    await store.reopenTab(2);

    expect(store.activeTab.content).toBe('Conteúdo 2');
    expect(store.archivedTabs).toEqual([]);
  });

  it('deletes a note for good using the returned notebook state', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1)],
        archived_tabs: [{ id: 2, title: 'Nota 2' }],
        active_tab_id: 1,
      },
    });
    const store = useNotebookStore();
    await store.load();
    NotebookAPI.deleteTab.mockResolvedValue({
      data: { tabs: [tab(1)], archived_tabs: [], active_tab_id: 1 },
    });

    await store.deleteNote(2);

    expect(NotebookAPI.deleteTab).toHaveBeenCalledWith(2);
    expect(store.archivedTabs).toEqual([]);
  });

  it('stops adding notes at the total note limit', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: {
        tabs: [tab(1)],
        archived_tabs: [{ id: 2, title: 'Nota 2' }],
        active_tab_id: 1,
        max_notes: 2,
      },
    });
    const store = useNotebookStore();
    await store.load();

    expect(store.hasNoteRoom).toBe(false);
    expect(store.canAddTab).toBe(false);
  });

  it('keeps the local active tab when the server update fails', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], active_tab_id: 1 },
    });
    const store = useNotebookStore();
    await store.load();
    NotebookAPI.updateActiveTab.mockRejectedValue(new Error('offline'));

    await store.setActiveTab(2);

    expect(store.activeTabId).toBe(2);
  });

  it('stops adding tabs at the server limit', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1)], active_tab_id: 1, max_tabs: 1 },
    });
    const store = useNotebookStore();
    await store.load();

    expect(store.canAddTab).toBe(false);
  });

  it('ignores a load that finishes after the user changed', async () => {
    let resolveOldLoad;
    NotebookAPI.getState
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveOldLoad = resolve;
          })
      )
      .mockResolvedValueOnce({
        data: { tabs: [tab(3)], active_tab_id: 3 },
      });
    const store = useNotebookStore();

    const oldLoad = store.load();
    store.resetForUserChange();
    await store.load();

    expect(store.tabs.map(item => item.id)).toEqual([3]);

    resolveOldLoad({ data: { tabs: [tab(1)], active_tab_id: 1 } });
    await oldLoad;

    expect(store.tabs.map(item => item.id)).toEqual([3]);
  });
});
