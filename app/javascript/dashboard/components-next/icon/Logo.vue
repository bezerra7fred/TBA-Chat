<script setup>
import { useAttrs } from 'vue';
import { useMapGetter } from 'dashboard/composables/store';

// Served from public/, outside the Vite root. A static `src` would make Vite
// try to import it at build time, so the path is bound as a plain string.
const FALLBACK_LOGO = '/brand-assets/tba-favicon-192x192.png';

const attrs = useAttrs();
const globalConfig = useMapGetter('globalConfig/get');
</script>

<template>
  <img
    v-if="globalConfig.logoThumbnail"
    v-bind="attrs"
    :src="globalConfig.logoThumbnail"
  />
  <img
    v-else
    v-bind="attrs"
    :src="FALLBACK_LOGO"
    alt="TBA Chat"
    width="16"
    height="16"
  />
</template>
