export const TRANSLATION_PROVIDERS = {
  GOOGLE: 'google_translate',
};

export const translationProvider = settings =>
  settings?.translation_provider || TRANSLATION_PROVIDERS.GOOGLE;
