import { ref } from 'vue';
import { LocalStorage } from 'shared/helpers/localStorage';
import { LOCAL_STORAGE_KEYS } from 'dashboard/constants/localStorage';

// Single source of truth for the color theme.
//
// Every component reads and writes the theme through this module: the login
// app, the dashboard, the user menu and the command bar. Keeping the storage
// key, the DOM class and the `color-scheme` property here means the profile
// preference can later be plugged in by setting `profileThemePreference`,
// without touching any component.

export const COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)';
export const THEME_CHANGE_EVENT = 'tba:theme-changed';

export const THEME = {
  LIGHT: 'light',
  DARK: 'dark',
  SYSTEM: 'auto',
};

// Kept in sync with the inline bootstrap in `layouts/vueapp.html.erb`, because
// that script has to run before the first paint and cannot import this module.
export const COLOR_SCHEME_STORAGE_KEY = LOCAL_STORAGE_KEYS.COLOR_SCHEME;

// Browser chrome colour per theme. The web app manifest is a single static
// document, so the running window follows the theme through the meta tag.
export const THEME_COLORS = {
  [THEME.LIGHT]: '#F0F3F8',
  [THEME.DARK]: '#050810',
};

export const isDarkMode = ref(false);
export const themePreference = ref(THEME.SYSTEM);

// Filled in later by the profile settings endpoint, when it exists. While it is
// null, the browser storage is the source of truth.
export const profileThemePreference = ref(null);

const mediaQuery = () =>
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia(COLOR_SCHEME_QUERY)
    : null;

export const systemPrefersDark = () => Boolean(mediaQuery()?.matches);

const normalizePreference = value => {
  if (value === THEME.LIGHT || value === THEME.DARK) return value;
  return THEME.SYSTEM;
};

export const getThemePreference = () => {
  if (profileThemePreference.value) {
    return normalizePreference(profileThemePreference.value);
  }
  return normalizePreference(
    LocalStorage.get(COLOR_SCHEME_STORAGE_KEY) || THEME.SYSTEM
  );
};

export const resolveTheme = (preference = getThemePreference()) => {
  if (preference === THEME.SYSTEM) {
    return systemPrefersDark() ? THEME.DARK : THEME.LIGHT;
  }
  return normalizePreference(preference);
};

export const isDarkModeActive = () => {
  if (
    typeof document !== 'undefined' &&
    document.body?.classList?.contains(THEME.DARK)
  ) {
    return true;
  }
  return resolveTheme() === THEME.DARK;
};

const syncThemeColorMeta = resolvedTheme => {
  if (typeof document === 'undefined') return;

  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head?.appendChild(meta);
  }
  meta.setAttribute('content', THEME_COLORS[resolvedTheme]);
};

const applyResolvedTheme = resolvedTheme => {
  if (typeof document === 'undefined') return resolvedTheme;

  const isDark = resolvedTheme === THEME.DARK;
  const root = document.documentElement;
  const body = document.body;

  // `documentElement` is what Tailwind's `darkMode: 'class'` and the inline
  // bootstrap look at. `body` keeps the older selectors (and the previous
  // helper) working while both are migrated.
  root.classList.toggle(THEME.DARK, isDark);
  root.classList.toggle(THEME.LIGHT, !isDark);
  if (body) body.classList.toggle(THEME.DARK, isDark);
  root.style.setProperty('color-scheme', resolvedTheme);
  syncThemeColorMeta(resolvedTheme);

  isDarkMode.value = isDark;
  themePreference.value = getThemePreference();

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(THEME_CHANGE_EVENT, {
        detail: { theme: resolvedTheme, preference: themePreference.value },
      })
    );
  }

  return resolvedTheme;
};

// Applies the stored (or profile) preference. `isOSOnDarkMode` is accepted for
// backwards compatibility with callers that resolved the media query
// themselves; an explicit light/dark preference still wins.
export const setColorTheme = isOSOnDarkMode => {
  const preference = getThemePreference();
  let resolvedTheme = preference;
  if (preference === THEME.SYSTEM) {
    resolvedTheme = isOSOnDarkMode ? THEME.DARK : THEME.LIGHT;
  }
  return applyResolvedTheme(resolvedTheme);
};

export const setThemePreference = preference => {
  const normalized = normalizePreference(preference);
  LocalStorage.set(COLOR_SCHEME_STORAGE_KEY, normalized);
  themePreference.value = normalized;
  return applyResolvedTheme(resolveTheme(normalized));
};

export const syncThemeState = () => {
  isDarkMode.value = isDarkModeActive();
  return isDarkMode.value;
};

export const toggleColorTheme = () => {
  const next = isDarkModeActive() ? THEME.LIGHT : THEME.DARK;
  setThemePreference(next);
  return isDarkMode.value;
};

let listening = false;

// Applies the current preference and keeps it in sync with the OS while the
// user follows the system setting. Safe to call more than once.
export const initTheme = () => {
  setColorTheme(systemPrefersDark());

  if (listening || typeof window === 'undefined') return;

  const mql = mediaQuery();
  if (mql) {
    const onSystemChange = () => {
      if (getThemePreference() === THEME.SYSTEM) setColorTheme(mql.matches);
    };
    if (mql.addEventListener) mql.addEventListener('change', onSystemChange);
    else if (mql.addListener) mql.addListener(onSystemChange);
  }

  // Another tab changed the theme: adopt it without reloading.
  window.addEventListener('storage', event => {
    if (event.key !== COLOR_SCHEME_STORAGE_KEY) return;
    const preference = getThemePreference();
    themePreference.value = preference;
    applyResolvedTheme(resolveTheme(preference));
  });

  listening = true;
};

export const useTheme = () => ({
  isDarkMode,
  themePreference,
  getThemePreference,
  setThemePreference,
  toggleColorTheme,
  initTheme,
});
