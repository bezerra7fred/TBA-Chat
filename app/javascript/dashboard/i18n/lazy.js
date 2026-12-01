// Load dashboard translations on demand so an entrypoint never pulls every
// locale into its critical path. The static `dashboard/i18n` module stays for
// tests and Histoire, which need the full set in memory.
const DEFAULT_LOCALE = 'en';

// Keep this list in sync with the locales imported by `dashboard/i18n`. It is
// explicit on purpose: the locale folder also contains partial translations
// that the dashboard does not ship.
const localeLoaders = {
  ar: () => import('./locale/ar'),
  bg: () => import('./locale/bg'),
  ca: () => import('./locale/ca'),
  cs: () => import('./locale/cs'),
  da: () => import('./locale/da'),
  de: () => import('./locale/de'),
  el: () => import('./locale/el'),
  en: () => import('./locale/en'),
  es: () => import('./locale/es'),
  et: () => import('./locale/et'),
  fa: () => import('./locale/fa'),
  fi: () => import('./locale/fi'),
  fr: () => import('./locale/fr'),
  he: () => import('./locale/he'),
  hi: () => import('./locale/hi'),
  hu: () => import('./locale/hu'),
  id: () => import('./locale/id'),
  it: () => import('./locale/it'),
  ja: () => import('./locale/ja'),
  ko: () => import('./locale/ko'),
  lv: () => import('./locale/lv'),
  ml: () => import('./locale/ml'),
  nl: () => import('./locale/nl'),
  no: () => import('./locale/no'),
  pl: () => import('./locale/pl'),
  pt: () => import('./locale/pt'),
  pt_BR: () => import('./locale/pt_BR'),
  ro: () => import('./locale/ro'),
  ru: () => import('./locale/ru'),
  sk: () => import('./locale/sk'),
  sl: () => import('./locale/sl'),
  sr: () => import('./locale/sr'),
  sv: () => import('./locale/sv'),
  ta: () => import('./locale/ta'),
  th: () => import('./locale/th'),
  tr: () => import('./locale/tr'),
  uk: () => import('./locale/uk'),
  uz: () => import('./locale/uz'),
  vi: () => import('./locale/vi'),
  zh_CN: () => import('./locale/zh_CN'),
  zh_TW: () => import('./locale/zh_TW'),
  is: () => import('./locale/is'),
  lt: () => import('./locale/lt'),
};

export const normalizeLocale = locale => {
  const raw = String(locale || '')
    .trim()
    .replace('-', '_');

  if (!raw) return DEFAULT_LOCALE;

  const [language, region] = raw.split('_');
  return region
    ? `${language.toLowerCase()}_${region.toUpperCase()}`
    : language.toLowerCase();
};

const cache = new Map();

const loadLocale = locale => {
  const key = normalizeLocale(locale);

  if (!cache.has(key)) {
    const loader = localeLoaders[key];
    cache.set(
      key,
      loader ? loader().then(module => module.default) : Promise.resolve(null)
    );
  }

  return cache.get(key);
};

export const loadI18nMessages = async locale => {
  const requestedLocale = normalizeLocale(locale);
  const english = await loadLocale(DEFAULT_LOCALE);
  const messages = { [DEFAULT_LOCALE]: english };

  if (requestedLocale !== DEFAULT_LOCALE) {
    const selected = await loadLocale(requestedLocale);
    if (selected) messages[requestedLocale] = selected;
  }

  return {
    locale: messages[requestedLocale] ? requestedLocale : DEFAULT_LOCALE,
    messages,
  };
};

let i18nInstance = null;

export const registerI18n = instance => {
  i18nInstance = instance;
};

export const ensureLocale = async locale => {
  const key = normalizeLocale(locale);
  const messages = await loadLocale(key);

  if (!messages) return DEFAULT_LOCALE;

  if (i18nInstance) {
    i18nInstance.global.setLocaleMessage(key, messages);
  }

  return key;
};
