import { createPinia, setActivePinia } from 'pinia';
import RemindersAPI from 'dashboard/api/reminders';
import { useRemindersStore } from '../reminders';

vi.mock('dashboard/api/reminders', () => ({
  default: {
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    complete: vi.fn(),
    reopen: vi.fn(),
  },
}));

const PAST = '2020-01-01T12:00:00Z';
const reminder = (id, overrides = {}) => ({
  id,
  message: `Lembrete ${id}`,
  remind_at: PAST,
  remind_enabled: true,
  status: 'pending',
  ...overrides,
});

const freshStore = () => {
  setActivePinia(createPinia());
  return useRemindersStore();
};

describe('reminders store', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('loads and splits upcoming (soonest first) from done (latest first)', async () => {
    RemindersAPI.get.mockResolvedValue({
      data: {
        reminders: [
          reminder(1, { remind_at: '2099-01-02T10:00:00Z' }),
          reminder(2, { remind_at: '2099-01-01T10:00:00Z' }),
          reminder(3, { status: 'done', remind_at: '2026-01-01T10:00:00Z' }),
          reminder(4, { status: 'done', remind_at: '2026-02-01T10:00:00Z' }),
        ],
        max_message_length: 500,
      },
    });
    const store = freshStore();

    await store.load();

    expect(store.upcoming.map(item => item.id)).toEqual([2, 1]);
    expect(store.completed.map(item => item.id)).toEqual([4, 3]);
    expect(store.isLoaded).toBe(true);
  });

  it('queues every due reminder once, oldest first, and skips the rest', () => {
    const store = freshStore();
    store.reminders = [
      reminder(1, { remind_at: '2020-01-02T00:00:00Z' }),
      reminder(2, { remind_at: '2020-01-01T00:00:00Z' }),
      reminder(3, { status: 'done' }),
      reminder(4, { remind_enabled: false }),
      reminder(5, { remind_at: '2099-01-01T00:00:00Z' }),
    ];

    expect(store.collectDue().map(item => item.id)).toEqual([2, 1]);
    expect(store.collectDue()).toEqual([]);
    expect(store.queue).toEqual([2, 1]);
    expect(store.currentAlert.id).toBe(2);
  });

  it('does not show the same reminder again after the app is reopened in the tab', () => {
    const first = freshStore();
    first.reminders = [reminder(1)];
    first.collectDue();
    first.markShown(first.currentAlert);
    first.dismissCurrent();

    const reopened = freshStore();
    reopened.reminders = [reminder(1)];

    expect(reopened.collectDue()).toEqual([]);
    expect(reopened.currentAlert).toBeNull();
  });

  it('shows a reminder again when it is moved to another time', () => {
    const store = freshStore();
    store.reminders = [reminder(1)];
    store.collectDue();
    store.markShown(store.currentAlert);
    store.dismissCurrent();

    store.upsert(reminder(1, { remind_at: '2020-06-01T00:00:00Z' }));

    expect(store.collectDue().map(item => item.id)).toEqual([1]);
  });

  it('drops a queued reminder once it is resolved, deleted or moved later', async () => {
    const store = freshStore();
    store.reminders = [reminder(1), reminder(2), reminder(3)];
    store.collectDue();

    RemindersAPI.complete.mockResolvedValue({
      data: reminder(1, { status: 'done' }),
    });
    await store.complete(1);
    expect(store.queue).toEqual([2, 3]);

    RemindersAPI.delete.mockResolvedValue({});
    await store.remove(2);
    expect(store.queue).toEqual([3]);

    RemindersAPI.update.mockResolvedValue({
      data: reminder(3, { remind_at: '2099-01-01T00:00:00Z' }),
    });
    await store.update(3, { remind_at: '2099-01-01T00:00:00Z' });
    expect(store.queue).toEqual([]);
  });

  it('creates and reopens through the API', async () => {
    const store = freshStore();
    RemindersAPI.create.mockResolvedValue({
      data: reminder(9, { status: 'done' }),
    });
    RemindersAPI.reopen.mockResolvedValue({ data: reminder(9) });

    await store.create({ message: 'Lembrete 9', remind_at: PAST });
    expect(store.completed.map(item => item.id)).toEqual([9]);

    await store.reopen(9);
    expect(RemindersAPI.reopen).toHaveBeenCalledWith(9);
    expect(store.upcoming.map(item => item.id)).toEqual([9]);
  });

  it('opens the panel without ever closing it from the sidebar', () => {
    const store = freshStore();

    store.show();
    store.show();

    expect(store.isOpen).toBe(true);
    expect(store.showRequest).toBe(2);
  });

  it('keeps the mute choice', () => {
    freshStore().setMuted(true);

    expect(freshStore().muted).toBe(true);
  });

  it('forgets everything of the previous user and drops late answers', async () => {
    let resolveLoad;
    RemindersAPI.get.mockReturnValue(
      new Promise(resolve => {
        resolveLoad = resolve;
      })
    );
    const store = freshStore();
    store.reminders = [reminder(1)];
    store.collectDue();
    store.markShown(store.currentAlert);
    const pending = store.load();

    store.resetForUserChange();
    resolveLoad({ data: { reminders: [reminder(7)] } });
    await pending;

    expect(store.reminders).toEqual([]);
    expect(store.queue).toEqual([]);
    expect(window.sessionStorage.getItem('tba-reminders-shown')).toBe('[]');
  });
});
