<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps({
  count: { type: [Number, String], default: null },
  // 'messages' badges get the volume label the QA matrix asks for; other
  // counters keep the link name only, as before.
  unit: { type: String, default: 'conversations' },
});

const { t } = useI18n();

const MAX_DISPLAY_COUNT = 99;
const PULSE_DURATION_MS = 520;

const normalizedCount = computed(() => {
  const count = Number(props.count);
  return Number.isFinite(count) && count > 0 ? count : 0;
});

const displayCount = computed(() =>
  normalizedCount.value > MAX_DISPLAY_COUNT
    ? `${MAX_DISPLAY_COUNT}+`
    : String(normalizedCount.value)
);

const ariaLabel = computed(() => {
  if (normalizedCount.value === 0 || props.unit !== 'messages')
    return undefined;

  if (normalizedCount.value === 1) {
    return t('SIDEBAR.UNREAD_MESSAGE', { count: normalizedCount.value });
  }

  return t('SIDEBAR.UNREAD_MESSAGES', { count: normalizedCount.value });
});

const isPulsing = ref(false);
const isMounted = ref(false);
// The first value that arrives after mount is the page load (or the first API
// snapshot), not a new message: it becomes the baseline instead of animating.
const lastCount = ref(null);
let pulseTimer = null;

const prefersReducedMotion = () => {
  if (typeof window === 'undefined' || !window.matchMedia) return false;

  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

const canAnimate = () => {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    return false;

  return !prefersReducedMotion();
};

const stopPulse = () => {
  if (!pulseTimer) return;

  clearTimeout(pulseTimer);
  pulseTimer = null;
};

onMounted(() => {
  // The first paint is not an increase: never animate on mount.
  isMounted.value = true;
});

onBeforeUnmount(stopPulse);

watch(normalizedCount, next => {
  if (!isMounted.value) return;

  if (lastCount.value === null) {
    lastCount.value = next;
    return;
  }

  if (next <= lastCount.value) {
    lastCount.value = next;
    return;
  }

  lastCount.value = next;
  if (!canAnimate()) return;

  stopPulse();
  isPulsing.value = false;
  isPulsing.value = true;
  pulseTimer = setTimeout(() => {
    isPulsing.value = false;
    pulseTimer = null;
  }, PULSE_DURATION_MS);
});
</script>

<template>
  <span
    v-if="normalizedCount > 0"
    data-test-id="sidebar-unread-badge"
    class="inline-grid h-5 min-w-5 place-items-center rounded-full bg-[#DC2626] px-1 text-xxs font-medium leading-3 text-white flex-shrink-0"
    :class="{ 'unread-badge-pulse': isPulsing }"
    :aria-hidden="ariaLabel ? 'true' : undefined"
  >
    {{ displayCount }}
  </span>
  <!-- A generic span ignores aria-label in some screen readers, so the label
       travels as real text and the capped number stays out of the announcement. -->
  <span
    v-if="ariaLabel"
    data-test-id="sidebar-unread-badge-label"
    class="sr-only"
  >
    {{ ariaLabel }}
  </span>
</template>

<style scoped>
@keyframes unread-badge-pulse {
  0%,
  100% {
    transform: scale(1);
  }

  50% {
    transform: scale(1.12);
  }
}

.unread-badge-pulse {
  animation: unread-badge-pulse 240ms ease-out 2;
  transform-origin: center;
}

@media (prefers-reduced-motion: reduce) {
  .unread-badge-pulse {
    animation: none;
  }
}
</style>
