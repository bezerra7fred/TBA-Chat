import { setActivePinia, createPinia } from 'pinia';
import NotebookAPI from 'dashboard/api/notebook';
import { useNotebookStore } from '../notebook';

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

  it('deletes a tab using the returned notebook state', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { tabs: [tab(1), tab(2)], active_tab_id: 2 },
    });
    const store = useNotebookStore();
    await store.load();
    NotebookAPI.deleteTab.mockResolvedValue({
      data: { tabs: [tab(1)], active_tab_id: 1 },
    });

    await store.closeTab(2);

    expect(store.tabs).toHaveLength(1);
    expect(store.activeTabId).toBe(1);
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
