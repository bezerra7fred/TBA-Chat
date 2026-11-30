import { describe, expect, it, vi } from 'vitest';
import {
  ensureLocale,
  loadI18nMessages,
  normalizeLocale,
  registerI18n,
} from '../lazy';

describe('lazy dashboard i18n', () => {
  it('normalizes locale codes to the on-disk names', () => {
    expect(normalizeLocale('pt-BR')).toBe('pt_BR');
    expect(normalizeLocale('zh-CN')).toBe('zh_CN');
    expect(normalizeLocale('EN')).toBe('en');
    expect(normalizeLocale()).toBe('en');
  });

  it('loads the selected locale together with the English fallback', async () => {
    const { locale, messages } = await loadI18nMessages('pt-BR');

    expect(locale).toBe('pt_BR');
    expect(messages.en).toBeTruthy();
    expect(messages.pt_BR).toBeTruthy();
  }, 30000);

  it('falls back to English for an unknown locale', async () => {
    const { locale, messages } = await loadI18nMessages('xx-YY');

    expect(locale).toBe('en');
    expect(messages.en).toBeTruthy();
    expect(messages.xx_YY).toBeUndefined();
  });

  it('registers a lazily loaded locale on the active i18n instance', async () => {
    const setLocaleMessage = vi.fn();
    registerI18n({ global: { setLocaleMessage } });

    await expect(ensureLocale('pt_BR')).resolves.toBe('pt_BR');
    expect(setLocaleMessage).toHaveBeenCalledWith('pt_BR', expect.any(Object));
  });
});
