import {
  THEME,
  getThemePreference,
  initTheme,
  profileThemePreference,
  resolveTheme,
  setColorTheme,
  setThemePreference,
  syncThemeState,
  toggleColorTheme,
} from 'dashboard/helper/themeHelper.js';
import { LocalStorage } from 'shared/helpers/localStorage';
import { LOCAL_STORAGE_KEYS } from 'dashboard/constants/localStorage';

vi.mock('shared/helpers/localStorage');

const mockSystemPreference = isDark => {
  window.matchMedia = vi.fn().mockImplementation(query => ({
    matches: isDark && query === '(prefers-color-scheme: dark)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
};

describe('themeHelper', () => {
  beforeEach(() => {
    LocalStorage.get.mockReturnValue(undefined);
    LocalStorage.set.mockReset();
    profileThemePreference.value = null;
    document.documentElement.className = '';
    document.body.className = '';
    document.documentElement.removeAttribute('style');
    mockSystemPreference(false);
  });

  describe('getThemePreference', () => {
    it('defaults to the system preference when nothing is stored', () => {
      expect(getThemePreference()).toBe(THEME.SYSTEM);
    });

    it('reads an explicit preference from storage', () => {
      LocalStorage.get.mockReturnValue('light');
      expect(getThemePreference()).toBe(THEME.LIGHT);
    });

    it('prefers the profile preference when it is available', () => {
      LocalStorage.get.mockReturnValue('light');
      profileThemePreference.value = 'dark';
      expect(getThemePreference()).toBe(THEME.DARK);
    });

    it('falls back to the system preference for unknown values', () => {
      LocalStorage.get.mockReturnValue('sepia');
      expect(getThemePreference()).toBe(THEME.SYSTEM);
    });
  });

  describe('resolveTheme', () => {
    it('follows the OS when the preference is system', () => {
      mockSystemPreference(true);
      expect(resolveTheme(THEME.SYSTEM)).toBe(THEME.DARK);
      mockSystemPreference(false);
      expect(resolveTheme(THEME.SYSTEM)).toBe(THEME.LIGHT);
    });

    it('keeps an explicit preference regardless of the OS', () => {
      mockSystemPreference(true);
      expect(resolveTheme(THEME.LIGHT)).toBe(THEME.LIGHT);
    });
  });

  describe('setColorTheme', () => {
    it('applies the light theme on the first visit when the OS is light', () => {
      setColorTheme(false);
      expect(document.documentElement.classList.contains('dark')).toBe(false);
      expect(document.documentElement.classList.contains('light')).toBe(true);
      expect(document.documentElement.getAttribute('style')).toBe(
        'color-scheme: light;'
      );
    });

    it('applies the dark theme on the first visit when the OS is dark', () => {
      setColorTheme(true);
      expect(document.documentElement.classList.contains('dark')).toBe(true);
      expect(document.documentElement.getAttribute('style')).toBe(
        'color-scheme: dark;'
      );
    });

    it('keeps the body class in sync for legacy selectors', () => {
      setColorTheme(true);
      expect(document.body.classList.contains('dark')).toBe(true);
      setColorTheme(false);
      expect(document.body.classList.contains('dark')).toBe(false);
    });

    it('ignores the OS once the user picked light', () => {
      LocalStorage.get.mockReturnValue('light');
      setColorTheme(true);
      expect(document.documentElement.classList.contains('dark')).toBe(false);
    });

    it('ignores the OS once the user picked dark', () => {
      LocalStorage.get.mockReturnValue('dark');
      setColorTheme(false);
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    });
  });

  describe('setThemePreference', () => {
    it('persists the preference and applies it', () => {
      mockSystemPreference(true);
      setThemePreference(THEME.LIGHT);
      expect(LocalStorage.set).toHaveBeenCalledWith(
        LOCAL_STORAGE_KEYS.COLOR_SCHEME,
        THEME.LIGHT
      );
      expect(document.documentElement.classList.contains('dark')).toBe(false);
    });

    it('normalizes unknown values to the system preference', () => {
      setThemePreference('sepia');
      expect(LocalStorage.set).toHaveBeenCalledWith(
        LOCAL_STORAGE_KEYS.COLOR_SCHEME,
        THEME.SYSTEM
      );
    });
  });

  describe('toggleColorTheme', () => {
    it('switches between light and dark and remembers the choice', () => {
      LocalStorage.get.mockReturnValue('light');
      expect(toggleColorTheme()).toBe(true);
      expect(LocalStorage.set).toHaveBeenCalledWith(
        LOCAL_STORAGE_KEYS.COLOR_SCHEME,
        THEME.DARK
      );

      LocalStorage.get.mockReturnValue('dark');
      expect(toggleColorTheme()).toBe(false);
      expect(LocalStorage.set).toHaveBeenCalledWith(
        LOCAL_STORAGE_KEYS.COLOR_SCHEME,
        THEME.LIGHT
      );
    });
  });

  describe('syncThemeState', () => {
    it('reports dark when the document already has the dark class', () => {
      document.body.className = 'dark';
      LocalStorage.get.mockReturnValue('light');
      expect(syncThemeState()).toBe(true);
    });
  });

  describe('theme color meta', () => {
    it('keeps the browser chrome color in sync with the active theme', () => {
      document
        .querySelectorAll('meta[name="theme-color"]')
        .forEach(existing => existing.remove());

      const meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);

      setColorTheme(true);
      expect(meta.getAttribute('content')).toBe('#050810');

      setColorTheme(false);
      expect(meta.getAttribute('content')).toBe('#F0F3F8');

      meta.remove();
    });
  });

  describe('initTheme', () => {
    it('applies the stored theme without throwing', () => {
      LocalStorage.get.mockReturnValue('dark');
      expect(() => initTheme()).not.toThrow();
      expect(document.documentElement.classList.contains('dark')).toBe(true);
    });
  });
});
