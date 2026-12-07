import { setActivePinia, createPinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import NotebookAPI from 'dashboard/api/notebook';
import { isNotebookLockError, useNotebookStore } from '../notebook';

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

const tab = (id, overrides = {}) => ({
  id,
  title: `Nota ${id}`,
  content: `Conteúdo ${id}`,
  position: id - 1,
  updated_at: '2026-12-06T12:00:00.000Z',
  ...overrides,
});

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
      // B waits in the note queue until A answers, so A cannot land after it.
      await flushPromises();
      expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);
      first.resolve({
        data: tab(1, { content: 'A', updated_at: '2026-12-06T13:00:01.000Z' }),
      });
      await saveA;
      await saveB;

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

  describe('one write at a time per note', () => {
    const T1 = '2026-12-06T13:00:01.000Z';
    const T2 = '2026-12-06T13:00:02.000Z';

    it('sends save, rename, archive, reopen and delete of a note one at a time, in call order', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1), tab(2)], active_tab_id: 2 },
      });
      const store = useNotebookStore();
      await store.load();
      const sent = [];
      const answers = [];
      let inFlight = 0;
      let maxInFlight = 0;
      // Requests for note 1 wait for the test to answer; note 2 answers at once.
      const hold = (name, data) => {
        sent.push(name);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const request = deferred();
        answers.push(() => {
          inFlight -= 1;
          request.resolve({ data });
        });
        return request.promise;
      };
      const withoutNote = {
        tabs: [tab(2)],
        archived_tabs: [],
        active_tab_id: 2,
      };
      NotebookAPI.updateTab.mockImplementation((id, payload) =>
        id === 2
          ? Promise.resolve({ data: tab(2, payload) })
          : hold(payload.title ? 'rename' : 'save', tab(1, payload))
      );
      NotebookAPI.archiveTab.mockImplementation(() =>
        hold('archive', {
          ...withoutNote,
          archived_tabs: [{ id: 1, title: 'Renomeada' }],
        })
      );
      NotebookAPI.reopenTab.mockImplementation(() =>
        hold('reopen', { ...withoutNote, tabs: [tab(1), tab(2)] })
      );
      NotebookAPI.deleteTab.mockImplementation(() =>
        hold('delete', withoutNote)
      );
      const answerNext = async () => {
        await flushPromises();
        answers.shift()();
      };

      const writes = [
        store.saveContent(1, 'A'),
        store.renameTab(1, 'Renomeada'),
        store.closeTab(1),
        store.reopenTab(1),
        store.deleteNote(1),
        store.saveContent(2, 'Outra nota'),
      ];
      await answerNext();
      // Another note has its own queue and is not held behind note 1.
      expect(NotebookAPI.updateTab).toHaveBeenCalledWith(2, {
        content: 'Outra nota',
      });
      await answerNext();
      await answerNext();
      await answerNext();
      await answerNext();
      await Promise.all(writes);

      expect(sent).toEqual(['save', 'rename', 'archive', 'reopen', 'delete']);
      expect(maxInFlight).toBe(1);
      expect(store.tabs.map(item => item.id)).toEqual([2]);
    });

    it('keeps newer titles, dates and excerpts when an answer was read before them', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: {
          tabs: [tab(1), tab(2)],
          archived_tabs: [
            { id: 3, title: 'Nota 3', updated_at: T1, excerpt: 'Trecho 3' },
          ],
          active_tab_id: 1,
        },
      });
      const store = useNotebookStore();
      await store.load();
      NotebookAPI.updateTab
        .mockResolvedValueOnce({
          data: tab(1, { title: 'Renomeada', updated_at: T2 }),
        })
        .mockResolvedValueOnce({
          data: tab(3, { content: 'Texto recuperado', updated_at: T2 }),
        })
        .mockResolvedValueOnce({
          data: tab(2, { content: 'Outro texto', updated_at: T1 }),
        });

      await store.renameTab(1, 'Renomeada');
      store.refreshArchivedNote(await store.saveContent(3, 'Texto recuperado'));
      // Note 2 was saved first on the server, but its answer came back last.
      await store.saveContent(2, 'Outro texto');
      expect(store.lastSavedAt).toBe(T2);

      // Archiving note 2 answers with a state read before the rename and the
      // recovery above.
      NotebookAPI.archiveTab.mockResolvedValueOnce({
        data: {
          tabs: [tab(1, { updated_at: T1 })],
          archived_tabs: [
            { id: 2, title: 'Nota 2', updated_at: T1, excerpt: 'Outro texto' },
            { id: 3, title: 'Nota 3', updated_at: T1, excerpt: 'Trecho 3' },
          ],
          active_tab_id: 1,
        },
      });
      await store.closeTab(2);

      expect(store.tabs[0]).toMatchObject({
        title: 'Renomeada',
        updated_at: T2,
      });
      expect(store.archivedTabs.find(note => note.id === 3)).toMatchObject({
        updated_at: T2,
        excerpt: 'Texto recuperado',
      });
    });

    it('sends tab selections in order and ignores the answer for a tab already left', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1), tab(2)], active_tab_id: 1 },
      });
      const store = useNotebookStore();
      await store.load();
      const first = deferred();
      NotebookAPI.updateActiveTab
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({ data: { active_tab_id: 1 } });

      const selectTwo = store.setActiveTab(2);
      const selectOne = store.setActiveTab(1);
      await flushPromises();
      expect(NotebookAPI.updateActiveTab).toHaveBeenCalledTimes(1);

      first.resolve({ data: { active_tab_id: 2 } });
      await selectTwo;
      await selectOne;

      expect(NotebookAPI.updateActiveTab.mock.calls).toEqual([[2], [1]]);
      expect(store.activeTabId).toBe(1);
    });

    it('keeps the selection when an archive answer names an older active tab', async () => {
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(1), tab(2), tab(3)], active_tab_id: 1 },
      });
      const store = useNotebookStore();
      await store.load();
      // The selection of tab 3 has not reached the server (offline).
      NotebookAPI.updateActiveTab.mockRejectedValue(new Error('offline'));
      await store.setActiveTab(3);
      NotebookAPI.archiveTab.mockResolvedValue({
        data: {
          tabs: [tab(1), tab(3)],
          archived_tabs: [{ id: 2, title: 'Nota 2' }],
          active_tab_id: 1,
        },
      });

      await store.closeTab(2);

      expect(store.activeTabId).toBe(3);
    });

    it('drops answers that arrive after the user changed', async () => {
      const store = await loadOneTab();
      const archive = deferred();
      NotebookAPI.archiveTab.mockReturnValueOnce(archive.promise);
      const closing = store.closeTab(1);

      store.resetForUserChange();
      NotebookAPI.getState.mockResolvedValue({
        data: { tabs: [tab(5)], active_tab_id: 5 },
      });
      await store.load();
      archive.resolve({
        data: {
          tabs: [],
          archived_tabs: [{ id: 1, title: 'Nota 1' }],
          active_tab_id: null,
        },
      });
      await closing;

      expect(store.tabs.map(item => item.id)).toEqual([5]);
      expect(store.archivedTabs).toEqual([]);
      expect(store.activeTabId).toBe(5);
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

const lockError = () => ({
  response: { status: 401, data: { notebook_lock: true, locked: true } },
});

describe('useNotebookStore screen lock', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it('keeps nothing of the notes while the server says it is locked', async () => {
    NotebookAPI.getState.mockResolvedValue({
      data: { locked: true, password_protected: true, max_tabs: 20 },
    });
    const store = useNotebookStore();
    await store.load();

    expect(store.locked).toBe(true);
    expect(store.passwordProtected).toBe(true);
    expect(store.tabs).toEqual([]);
    expect(store.activeTabId).toBeNull();
    expect(NotebookAPI.getState).toHaveBeenCalledWith();
  });

  it('unlocks with the password and sends the token on every later call', async () => {
    NotebookAPI.getState
      .mockResolvedValueOnce({
        data: { locked: true, password_protected: true },
      })
      .mockResolvedValueOnce({
        data: {
          locked: false,
          password_protected: true,
          tabs: [tab(1)],
          active_tab_id: 1,
        },
      });
    NotebookAPI.unlock.mockResolvedValue({ data: { unlock_token: 'tok' } });
    NotebookAPI.updateTab.mockResolvedValue({
      data: tab(1, { content: 'Novo' }),
    });
    const store = useNotebookStore();
    await store.load();

    expect(await store.unlock('segredo1')).toBe(true);
    expect(NotebookAPI.unlock).toHaveBeenCalledWith('segredo1');
    expect(NotebookAPI.getState).toHaveBeenLastCalledWith('tok');
    expect(store.tabs.map(item => item.id)).toEqual([1]);

    await store.saveContent(1, 'Novo');
    expect(NotebookAPI.updateTab).toHaveBeenCalledWith(
      1,
      { content: 'Novo' },
      'tok'
    );
  });

  it('goes back to locked and drops the notes and the token on a lock 401', async () => {
    const store = await loadOneTab();
    store.unlockToken = 'tok';
    const session = store.session;
    NotebookAPI.updateTab.mockRejectedValue(lockError());

    await expect(store.saveContent(1, 'Texto')).rejects.toBeTruthy();

    expect(store.locked).toBe(true);
    expect(store.unlockToken).toBeNull();
    expect(store.tabs).toEqual([]);
    expect(store.session).not.toBe(session);
  });

  it('does not lock out on an ordinary error', async () => {
    const store = await loadOneTab();
    NotebookAPI.updateTab.mockRejectedValue({ response: { status: 500 } });

    await expect(store.saveContent(1, 'Texto')).rejects.toBeTruthy();

    expect(store.locked).toBe(false);
    expect(store.tabs).toHaveLength(1);
  });

  it('keeps the session unlocked after setting a password and forgets the token on removal', async () => {
    const store = await loadOneTab();
    NotebookAPI.setPassword.mockResolvedValue({
      data: { unlock_token: 'novo' },
    });
    NotebookAPI.removePassword.mockResolvedValue({ data: {} });

    await store.setPassword('segredo1');
    expect(NotebookAPI.setPassword).toHaveBeenCalledWith('segredo1', undefined);
    expect(store.unlockToken).toBe('novo');
    expect(store.passwordProtected).toBe(true);

    await store.removePassword('segredo1');
    expect(NotebookAPI.removePassword).toHaveBeenCalledWith('segredo1', 'novo');
    expect(store.unlockToken).toBeNull();
    expect(store.passwordProtected).toBe(false);
  });

  it('locks again when the window of a protected notebook closes', async () => {
    const store = await loadOneTab();
    store.isOpen = true;
    store.passwordProtected = true;
    store.unlockToken = 'tok';
    store.archivedTabs = [tab(2)];
    const session = store.session;

    store.close();

    expect(store.isOpen).toBe(false);
    expect(store.locked).toBe(true);
    expect(store.unlockToken).toBeNull();
    expect(store.tabs).toEqual([]);
    expect(store.archivedTabs).toEqual([]);
    expect(store.activeTabId).toBeNull();
    expect(store.isLoaded).toBe(false);
    expect(store.session).not.toBe(session);
  });

  it('keeps the notes when the window closes without a password', async () => {
    const store = await loadOneTab();
    store.isOpen = true;

    store.close();

    expect(store.isOpen).toBe(false);
    expect(store.locked).toBe(false);
    expect(store.isLoaded).toBe(true);
    expect(store.tabs.map(item => item.id)).toEqual([1]);
  });

  it('drops a write still queued when the window closes locked', async () => {
    const store = await loadOneTab();
    store.passwordProtected = true;
    store.unlockToken = 'tok';
    const first = deferred();
    NotebookAPI.updateTab
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ data: tab(1, { content: 'Segundo' }) });

    const sending = store.saveContent(1, 'Primeiro');
    const queued = store.saveContent(1, 'Segundo');
    await flushPromises();
    store.close();
    first.resolve({ data: tab(1, { content: 'Primeiro' }) });

    expect(await sending).toBeNull();
    expect(await queued).toBeNull();
    expect(NotebookAPI.updateTab).toHaveBeenCalledTimes(1);
    expect(store.tabs).toEqual([]);
  });

  it('asks the server again on reopen and loads with the new token after unlock', async () => {
    const store = await loadOneTab();
    store.passwordProtected = true;
    store.unlockToken = 'tok';
    store.close();
    NotebookAPI.getState
      .mockResolvedValueOnce({
        data: { locked: true, password_protected: true },
      })
      .mockResolvedValueOnce({
        data: {
          locked: false,
          password_protected: true,
          tabs: [tab(1)],
          active_tab_id: 1,
        },
      });
    NotebookAPI.unlock.mockResolvedValue({ data: { unlock_token: 'novo' } });

    store.show();
    await store.load();
    expect(NotebookAPI.getState).toHaveBeenLastCalledWith();
    expect(store.locked).toBe(true);
    expect(store.tabs).toEqual([]);

    expect(await store.unlock('segredo1')).toBe(true);
    expect(NotebookAPI.getState).toHaveBeenLastCalledWith('novo');
    expect(store.tabs.map(item => item.id)).toEqual([1]);
  });

  it('does not bring the token back when the window closes during a password change', async () => {
    const store = await loadOneTab();
    store.isOpen = true;
    store.passwordProtected = true;
    store.unlockToken = 'tok';
    const answer = deferred();
    NotebookAPI.setPassword.mockReturnValue(answer.promise);

    const saving = store.setPassword('nova1234', 'segredo1');
    store.close();
    answer.resolve({ data: { unlock_token: 'novo' } });
    await saving;

    expect(store.locked).toBe(true);
    expect(store.unlockToken).toBeNull();
    expect(store.tabs).toEqual([]);

    NotebookAPI.getState.mockResolvedValue({
      data: { locked: true, password_protected: true },
    });
    store.show();
    await store.load();
    expect(NotebookAPI.getState).toHaveBeenLastCalledWith();
    expect(store.locked).toBe(true);
  });

  it('locks when a first password is answered after the window closed', async () => {
    const store = await loadOneTab();
    store.isOpen = true;
    const answer = deferred();
    NotebookAPI.setPassword.mockReturnValue(answer.promise);

    const saving = store.setPassword('segredo1');
    store.close();
    expect(store.locked).toBe(false);
    answer.resolve({ data: { unlock_token: 'novo' } });
    await saving;

    expect(store.passwordProtected).toBe(true);
    expect(store.locked).toBe(true);
    expect(store.unlockToken).toBeNull();
    expect(store.tabs).toEqual([]);
    expect(store.isLoaded).toBe(false);
  });

  it('forgets the token when the user changes', async () => {
    const store = await loadOneTab();
    store.unlockToken = 'tok';

    store.resetForUserChange();

    expect(store.unlockToken).toBeNull();
  });

  it('tells the lock 401 apart from an expired session', () => {
    expect(isNotebookLockError(lockError())).toBe(true);
    expect(isNotebookLockError({ response: { status: 401, data: {} } })).toBe(
      false
    );
  });
});
