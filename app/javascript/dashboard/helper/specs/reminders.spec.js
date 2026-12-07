import {
  formatReminderDate,
  formatReminderTime,
  isDue,
  nextFullHour,
  reminderKey,
  toUtcIso,
  toZonedInputs,
} from '../reminders';

const SP = 'America/Sao_Paulo';

describe('reminders helper', () => {
  it('turns the date and time typed in São Paulo into UTC', () => {
    expect(toUtcIso('2026-12-08', '09:00', SP)).toBe(
      '2026-12-08T12:00:00.000Z'
    );
    expect(toUtcIso('2026-12-08', '23:30', SP)).toBe(
      '2026-12-09T02:30:00.000Z'
    );
  });

  it('shows a UTC time back in the user zone', () => {
    expect(toZonedInputs('2026-12-09T02:30:00Z', SP)).toEqual({
      date: '2026-12-08',
      time: '23:30',
    });
    expect(toZonedInputs('2026-12-09T02:30:00Z', 'Europe/Lisbon')).toEqual({
      date: '2026-12-09',
      time: '02:30',
    });
  });

  it('formats date and time for the locale in the user zone', () => {
    expect(formatReminderDate('2026-12-09T02:30:00Z', SP, 'pt_BR')).toBe(
      '08/12/2026'
    );
    expect(formatReminderTime('2026-12-09T02:30:00Z', SP, 'pt_BR')).toBe(
      '23:30'
    );
  });

  it('suggests the next full hour for a new reminder', () => {
    const next = new Date(nextFullHour(new Date('2026-12-08T12:34:56Z')));

    expect(next.getMinutes()).toBe(0);
    expect(next.getSeconds()).toBe(0);
    expect(next.getTime()).toBeGreaterThan(Date.parse('2026-12-08T12:34:56Z'));
    expect(next.getTime() - Date.parse('2026-12-08T12:34:56Z')).toBeLessThan(
      60 * 60 * 1000
    );
  });

  it('is due only when pending, with the alert on and the time reached', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const base = {
      id: 1,
      status: 'pending',
      remind_enabled: true,
      remind_at: '2026-12-08T12:00:00Z',
    };

    expect(isDue(base, now)).toBe(true);
    expect(isDue({ ...base, status: 'done' }, now)).toBe(false);
    expect(isDue({ ...base, remind_enabled: false }, now)).toBe(false);
    expect(isDue({ ...base, remind_at: '2026-12-08T12:01:00Z' }, now)).toBe(
      false
    );
  });

  it('keys a reminder by id and time, so a new time counts as new', () => {
    expect(reminderKey({ id: 4, remind_at: '2026-12-08T12:00:00Z' })).toBe(
      '4@2026-12-08T12:00:00Z'
    );
  });
});
