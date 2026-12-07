import { formatInTimeZone, zonedTimeToUtc } from 'date-fns-tz';

// Reminders are stored in UTC and shown in the user's time zone. The app has
// no per-user zone, so the browser zone is the user's; São Paulo is the
// fallback when the browser does not tell.
export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';

export const resolveTimeZone = () => {
  try {
    return (
      Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIME_ZONE
    );
  } catch {
    return DEFAULT_TIME_ZONE;
  }
};

// Date (yyyy-MM-dd) and time (HH:mm) typed in the user's zone, as UTC ISO.
export const toUtcIso = (date, time, timeZone) =>
  zonedTimeToUtc(`${date}T${time}:00`, timeZone).toISOString();

// UTC ISO back to the values of the date and time inputs.
export const toZonedInputs = (iso, timeZone) => ({
  date: formatInTimeZone(new Date(iso), timeZone, 'yyyy-MM-dd'),
  time: formatInTimeZone(new Date(iso), timeZone, 'HH:mm'),
});

// Default for a new reminder: the next full hour.
export const nextFullHour = (now = new Date()) => {
  const next = new Date(now.getTime());
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  return next.toISOString();
};

const toLocaleTag = locale => String(locale || 'pt-BR').replace('_', '-');

export const formatReminderDate = (iso, timeZone, locale) =>
  new Intl.DateTimeFormat(toLocaleTag(locale), {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));

export const formatReminderTime = (iso, timeZone, locale) =>
  new Intl.DateTimeFormat(toLocaleTag(locale), {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));

// A reminder is shown once per remind_at: moving it to another time makes it
// due again, while a reload of the same page does not repeat it.
export const reminderKey = reminder => `${reminder.id}@${reminder.remind_at}`;

export const isDue = (reminder, now = Date.now()) =>
  reminder.status === 'pending' &&
  reminder.remind_enabled !== false &&
  Date.parse(reminder.remind_at) <= now;

let audioContext = null;

// Short two-note chime made with Web Audio, so no sound file is shipped.
// Browsers block audio before the first user gesture; that is not an error.
export const playReminderChime = () => {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return false;
  try {
    audioContext = audioContext || new AudioContextClass();
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
    const start = audioContext.currentTime;
    [880, 1318.5].forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const at = start + index * 0.18;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.4);
    });
    return true;
  } catch {
    return false;
  }
};
