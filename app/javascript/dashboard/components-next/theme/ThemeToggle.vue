<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import Icon from 'dashboard/components-next/icon/Icon.vue';
import { isDarkMode, toggleColorTheme } from 'dashboard/helper/themeHelper';

const props = defineProps({
  // `ghost` sits on top of content (login), `bordered` is used in dark panels.
  variant: {
    type: String,
    default: 'ghost',
    validator: value => ['ghost', 'bordered'].includes(value),
  },
  iconSize: { type: String, default: 'size-4' },
});

const { t } = useI18n();

// The button announces the theme it will switch to, which is what a screen
// reader user needs before activating it.
const label = computed(() =>
  isDarkMode.value
    ? t('COMMAND_BAR.COMMANDS.LIGHT_MODE')
    : t('COMMAND_BAR.COMMANDS.DARK_MODE')
);

const variantClass = computed(() =>
  props.variant === 'bordered'
    ? 'border border-n-weak bg-n-solid-1 hover:bg-n-alpha-1'
    : 'hover:bg-n-alpha-1'
);

const handleClick = () => toggleColorTheme();
</script>

<template>
  <button
    type="button"
    data-testid="theme-toggle"
    class="inline-flex items-center justify-center rounded-lg cursor-pointer transition-colors text-n-slate-11 hover:text-n-slate-12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-n-brand size-9"
    :class="variantClass"
    :aria-label="label"
    :title="label"
    :aria-pressed="isDarkMode ? 'true' : 'false'"
    @click="handleClick"
  >
    <Icon
      :icon="isDarkMode ? 'i-lucide-sun' : 'i-lucide-moon'"
      :class="iconSize"
    />
  </button>
</template>
