import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RemindersAPI from 'dashboard/api/reminders';
import { playReminderChime } from 'dashboard/helper/reminders';
import { useRemindersStore } from 'dashboard/stores/reminders';
import RemindersLauncher from '../RemindersLauncher.vue';

vi.mock('dashboard/composables/store', async () => {
  const { ref } = await import('vue');
  return { useMapGetter: () => ref(1) };
});

vi.mock('vue-i18n', async () => {
  const { ref } = await import('vue');
  return {
    useI18n: () => ({
      t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
      locale: ref('pt_BR'),
    }),
  };
});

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

vi.mock('dashboard/helper/reminders', async importOriginal => ({
  ...(await importOriginal()),
  resolveTimeZone: () => 'America/Sao_Paulo',
  playReminderChime: vi.fn(() => true),
}));

const reminder = (id, overrides = {}) => ({
  id,
  message: `Lembrete ${id}`,
  remind_at: '2099-01-01T12:00:00Z',
  remind_enabled: true,
  status: 'pending',
  ...overrides,
});

const due = (id, overrides = {}) =>
  reminder(id, { remind_at: `2020-01-0${id}T12:00:00Z`, ...overrides });

let wrapper;

const mountLauncher = async (reminders = []) => {
  RemindersAPI.get.mockResolvedValue({
    data: { reminders, max_message_length: 500 },
  });
  const pinia = createPinia();
  setActivePinia(pinia);
  wrapper = mount(RemindersLauncher, {
    attachTo: document.body,
    global: { plugins: [pinia] },
  });
  await flushPromises();
  return useRemindersStore();
};

const popup = () => wrapper.find('[data-testid="reminder-popup"]');
const panel = () => wrapper.find('[data-testid="reminders-window"]');

describe('RemindersLauncher', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.clearAllMocks();
    RemindersAPI.complete.mockImplementation(id =>
      Promise.resolve({ data: due(id, { status: 'done' }) })
    );
    RemindersAPI.delete.mockResolvedValue({});
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  describe('panel', () => {
    it('opens from the store and lists upcoming first with done folded', async () => {
      const store = await mountLauncher([
        reminder(1, { remind_at: '2099-02-01T12:00:00Z' }),
        reminder(2, { remind_at: '2099-01-01T12:00:00Z' }),
        reminder(3, { status: 'done' }),
      ]);
      expect(panel().exists()).toBe(false);

      store.show();
      await flushPromises();

      const upcoming = wrapper.find('[data-testid="reminders-upcoming"]');
      expect(
        upcoming.findAll('li').map(li => li.attributes('data-testid'))
      ).toEqual(['reminder-item-2', 'reminder-item-1']);
      expect(wrapper.find('[data-testid="reminder-item-3"]').exists()).toBe(
        false
      );
      expect(document.activeElement).toBe(
        wrapper.find('[data-testid="reminders-new"]').element
      );

      await wrapper
        .find('[data-testid="reminders-toggle-completed"]')
        .trigger('click');
      expect(wrapper.find('[data-testid="reminder-item-3"]').exists()).toBe(
        true
      );
    });

    it('creates a reminder with the time in UTC and the alert on by default', async () => {
      const store = await mountLauncher();
      RemindersAPI.create.mockImplementation(payload =>
        Promise.resolve({ data: { id: 10, ...payload } })
      );
      store.show();
      await flushPromises();

      await wrapper.find('[data-testid="reminders-new"]').trigger('click');
      await wrapper
        .find('[data-testid="reminder-message"]')
        .setValue('  Ligar para o cliente  ');
      await wrapper
        .find('[data-testid="reminder-date"]')
        .setValue('2099-03-10');
      await wrapper.find('[data-testid="reminder-time"]').setValue('09:30');
      await wrapper.find('[data-testid="reminder-form"]').trigger('submit');
      await flushPromises();

      expect(RemindersAPI.create).toHaveBeenCalledWith({
        message: 'Ligar para o cliente',
        remind_at: '2099-03-10T12:30:00.000Z',
        remind_enabled: true,
        status: 'pending',
      });
      expect(wrapper.find('[data-testid="reminder-form"]').exists()).toBe(
        false
      );
      expect(wrapper.find('[data-testid="reminder-item-10"]').exists()).toBe(
        true
      );
    });

    it('refuses an empty message without calling the server', async () => {
      const store = await mountLauncher();
      store.show();
      await flushPromises();

      await wrapper.find('[data-testid="reminders-new"]').trigger('click');
      await wrapper.find('[data-testid="reminder-message"]').setValue('   ');
      await wrapper.find('[data-testid="reminder-form"]').trigger('submit');

      expect(
        wrapper.find('[data-testid="reminder-form-error"]').text()
      ).toContain('REMINDERS.FORM.MESSAGE_REQUIRED');
      expect(RemindersAPI.create).not.toHaveBeenCalled();
    });

    it('deletes from the list only after confirming', async () => {
      const store = await mountLauncher([reminder(1)]);
      store.show();
      await flushPromises();

      await wrapper.find('[data-testid="reminder-delete-1"]').trigger('click');
      expect(RemindersAPI.delete).not.toHaveBeenCalled();

      await wrapper
        .find('[data-testid="reminder-confirm-delete-1"]')
        .trigger('click');
      await flushPromises();

      expect(RemindersAPI.delete).toHaveBeenCalledWith(1);
      expect(wrapper.find('[data-testid="reminder-item-1"]').exists()).toBe(
        false
      );
    });
  });

  describe('popup', () => {
    it('shows a due reminder with its date, time and message and plays the chime', async () => {
      await mountLauncher([due(1, { message: 'Pagar fornecedor' })]);

      expect(popup().exists()).toBe(true);
      expect(popup().attributes('role')).toBe('alertdialog');
      expect(
        wrapper.find('[data-testid="reminder-popup-message"]').text()
      ).toBe('Pagar fornecedor');
      expect(
        wrapper.find('[data-testid="reminder-popup-when"]').text()
      ).toContain('"date":"01/01/2020","time":"09:00"');
      expect(playReminderChime).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(
        wrapper.find('[data-testid="reminder-popup-resolve"]').element
      );
    });

    it('does not play the chime when muted', async () => {
      window.localStorage.setItem('tba-reminders-muted', '1');
      await mountLauncher([due(1)]);

      expect(popup().exists()).toBe(true);
      expect(playReminderChime).not.toHaveBeenCalled();
    });

    it('shows queued reminders one at a time and resolves them', async () => {
      await mountLauncher([due(1), due(2)]);

      expect(
        wrapper.find('[data-testid="reminder-popup-message"]').text()
      ).toBe('Lembrete 1');
      expect(
        wrapper.find('[data-testid="reminder-popup-queue"]').exists()
      ).toBe(true);

      await wrapper
        .find('[data-testid="reminder-popup-resolve"]')
        .trigger('click');
      await flushPromises();

      expect(RemindersAPI.complete).toHaveBeenCalledWith(1);
      expect(
        wrapper.find('[data-testid="reminder-popup-message"]').text()
      ).toBe('Lembrete 2');
      expect(
        wrapper.find('[data-testid="reminder-popup-queue"]').exists()
      ).toBe(false);

      await wrapper
        .find('[data-testid="reminder-popup-resolve"]')
        .trigger('click');
      await flushPromises();
      expect(popup().exists()).toBe(false);
    });

    it('closes with X (or Esc) and keeps the reminder pending without showing it again', async () => {
      const store = await mountLauncher([due(1), due(2)]);

      await wrapper
        .find('[data-testid="reminder-popup-close"]')
        .trigger('click');
      expect(
        wrapper.find('[data-testid="reminder-popup-message"]').text()
      ).toBe('Lembrete 2');

      await popup().trigger('keydown', { key: 'Escape' });
      expect(popup().exists()).toBe(false);
      expect(RemindersAPI.complete).not.toHaveBeenCalled();
      expect(store.upcoming.map(item => item.id)).toEqual([1, 2]);

      store.collectDue();
      await flushPromises();
      expect(popup().exists()).toBe(false);
    });

    it('opens the form of the reminder on Alterar', async () => {
      const store = await mountLauncher([
        due(1, { message: 'Revisar contrato' }),
      ]);

      await wrapper
        .find('[data-testid="reminder-popup-edit"]')
        .trigger('click');
      await flushPromises();

      expect(popup().exists()).toBe(false);
      expect(store.isOpen).toBe(true);
      expect(
        wrapper.find('[data-testid="reminder-message"]').element.value
      ).toBe('Revisar contrato');
      expect(wrapper.find('[data-testid="reminder-date"]').element.value).toBe(
        '2020-01-01'
      );
      expect(wrapper.find('[data-testid="reminder-time"]').element.value).toBe(
        '09:00'
      );
    });

    it('deletes only after confirming in the popup', async () => {
      await mountLauncher([due(1)]);

      await wrapper
        .find('[data-testid="reminder-popup-delete"]')
        .trigger('click');
      expect(RemindersAPI.delete).not.toHaveBeenCalled();

      await wrapper
        .find('[data-testid="reminder-popup-confirm-delete"]')
        .trigger('click');
      await flushPromises();

      expect(RemindersAPI.delete).toHaveBeenCalledWith(1);
      expect(popup().exists()).toBe(false);
    });

    it('keeps the popup and shows the error when resolving fails', async () => {
      RemindersAPI.complete.mockRejectedValueOnce(new Error('offline'));
      await mountLauncher([due(1)]);

      await wrapper
        .find('[data-testid="reminder-popup-resolve"]')
        .trigger('click');
      await flushPromises();

      expect(popup().exists()).toBe(true);
      expect(wrapper.find('[data-testid="reminder-popup-error"]').text()).toBe(
        'REMINDERS.ACTION_ERROR'
      );
    });

    it('does not show the same reminder again when the app is reopened', async () => {
      await mountLauncher([due(1)]);
      expect(popup().exists()).toBe(true);
      wrapper.unmount();

      await mountLauncher([due(1)]);

      expect(popup().exists()).toBe(false);
      expect(playReminderChime).toHaveBeenCalledTimes(1);
    });

    it('also sends a system notification when the tab is hidden and allowed', async () => {
      const Notification = vi.fn();
      Notification.permission = 'granted';
      vi.stubGlobal('Notification', Notification);
      const visibility = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('hidden');

      await mountLauncher([due(1, { message: 'Reunião às 10h' })]);

      expect(Notification).toHaveBeenCalledWith(
        'REMINDERS.POPUP.TITLE',
        expect.objectContaining({
          body: expect.stringContaining('Reunião às 10h'),
          tag: 'tba-reminder-1@2020-01-01T12:00:00Z',
        })
      );
      expect(popup().exists()).toBe(true);

      visibility.mockRestore();
      vi.unstubAllGlobals();
    });
  });
});
