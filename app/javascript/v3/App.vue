<script>
import SnackbarContainer from './components/SnackBar/Container.vue';
import { ensureLocale } from 'dashboard/i18n/lazy';
import {
  THEME_CHANGE_EVENT,
  initTheme,
  isDarkMode,
} from 'dashboard/helper/themeHelper';

export default {
  components: { SnackbarContainer },
  data() {
    return { theme: isDarkMode.value ? 'dark' : 'light' };
  },
  mounted() {
    // The inline bootstrap in the layout already painted the right theme;
    // this keeps the app state and the OS listener in sync after mount.
    initTheme();
    this.setColorTheme();
    window.addEventListener(THEME_CHANGE_EVENT, this.setColorTheme);
    this.setLocale(window.chatwootConfig.selectedLocale);
  },
  beforeUnmount() {
    window.removeEventListener(THEME_CHANGE_EVENT, this.setColorTheme);
  },
  methods: {
    setColorTheme() {
      this.theme = isDarkMode.value ? 'dark' : 'light';
    },
    async setLocale(locale) {
      if (locale) {
        this.$root.$i18n.locale = await ensureLocale(locale);
      }
    },
  },
};
</script>

<template>
  <div class="h-full min-h-screen w-full antialiased" :class="theme">
    <router-view />
    <SnackbarContainer />
  </div>
</template>

<style lang="scss">
@tailwind base;
@tailwind components;
@tailwind utilities;

@import '../dashboard/assets/scss/next-colors';

html,
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
    Oxygen-Sans, Ubuntu, Cantarell, 'Helvetica Neue', sans-serif;
  @apply h-full w-full;

  input,
  select {
    outline: none;
  }
}

.text-link {
  @apply text-n-brand font-medium hover:text-n-blue-10;
}

.v-popper--theme-tooltip .v-popper__inner {
  background: black !important;
  font-size: 0.75rem;
  padding: 4px 8px !important;
  border-radius: 6px;
  font-weight: 400;
}

.v-popper--theme-tooltip .v-popper__arrow-container {
  display: none;
}
</style>
