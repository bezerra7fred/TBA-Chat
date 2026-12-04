import { inject, provide, ref, computed, watch } from 'vue';
import { usePolicy } from 'dashboard/composables/usePolicy';
import { useRouter } from 'vue-router';
import { useUISettings } from 'dashboard/composables/useUISettings';

const SidebarControl = Symbol('SidebarControl');

const DEFAULT_WIDTH = 200;
const MIN_WIDTH = 56;
const COLLAPSED_THRESHOLD = 160;
const MAX_WIDTH = 640;
const WIDTH_CACHE_KEY = 'tba_sidebar_width';

// Mirror of the stored width, so a reload keeps the user's choice even when the
// profile round trip has not answered yet.
const readCachedWidth = () => {
  try {
    return Number(window.localStorage.getItem(WIDTH_CACHE_KEY));
  } catch {
    return 0;
  }
};

const writeCachedWidth = width => {
  try {
    window.localStorage.setItem(WIDTH_CACHE_KEY, String(width));
  } catch {
    // Storage can be blocked; the server copy still applies.
  }
};

// Only a width the user chose after the migration is authoritative. Before the
// marker exists the stored 200 is the legacy default, so it must not win over
// the collapsed start; the local cache covers a reload that beats the profile.
export const resolveInitialSidebarWidth = ({
  serverWidth,
  savedWidth,
  cachedWidth,
  preferenceMigrated,
  minWidth = MIN_WIDTH,
}) => {
  const cached = Number(cachedWidth);
  if (cached > 0) return cached;

  const saved = Number(savedWidth);
  if (saved > 0) return preferenceMigrated ? saved : minWidth;

  const server = Number(serverWidth);
  if (server > 0) return server;
  return minWidth;
};

// Shared state for active popover (only one can be open at a time)
const activePopover = ref(null);
let globalCloseTimeout = null;

export function useSidebarResize() {
  const { uiSettings, updateUISettings } = useUISettings();

  const cachedAtStart = readCachedWidth();
  const migratedAtStart = Boolean(
    uiSettings.value.sidebar_default_collapsed_v1
  );
  const sidebarWidth = ref(
    resolveInitialSidebarWidth({
      serverWidth: window.chatwootConfig?.tbaSidebarWidth,
      savedWidth: uiSettings.value.sidebar_width,
      cachedWidth: cachedAtStart,
      preferenceMigrated: migratedAtStart,
    })
  );
  const isCollapsed = computed(() => sidebarWidth.value < COLLAPSED_THRESHOLD);

  // True once the user expanded, collapsed or dragged the panel; from then on
  // the stored value must not pull the width back on hydration.
  const manuallyResized = ref(false);

  watch(
    () => [
      uiSettings.value?.sidebar_width,
      uiSettings.value?.sidebar_default_collapsed_v1,
    ],
    ([width, migrated]) => {
      const saved = Number(width);
      if (manuallyResized.value || cachedAtStart || !migrated) return;
      if (saved > 0) sidebarWidth.value = saved;
    }
  );

  const setSidebarWidth = width => {
    manuallyResized.value = true;
    sidebarWidth.value = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width));
    writeCachedWidth(sidebarWidth.value);
  };

  const saveWidth = () => {
    writeCachedWidth(sidebarWidth.value);
    updateUISettings({ sidebar_width: sidebarWidth.value });
  };

  const snapToCollapsed = () => {
    manuallyResized.value = true;
    sidebarWidth.value = MIN_WIDTH;
    writeCachedWidth(MIN_WIDTH);
    updateUISettings({ sidebar_width: MIN_WIDTH });
  };

  const snapToExpanded = () => {
    manuallyResized.value = true;
    sidebarWidth.value = DEFAULT_WIDTH;
    writeCachedWidth(DEFAULT_WIDTH);
    updateUISettings({ sidebar_width: DEFAULT_WIDTH });
  };

  return {
    sidebarWidth,
    isCollapsed,
    setSidebarWidth,
    saveWidth,
    snapToCollapsed,
    snapToExpanded,
    MIN_WIDTH,
    MAX_WIDTH,
    COLLAPSED_THRESHOLD,
    DEFAULT_WIDTH,
  };
}

export function usePopoverState() {
  const setActivePopover = name => {
    clearTimeout(globalCloseTimeout);
    activePopover.value = name;
  };

  const closeActivePopover = () => {
    activePopover.value = null;
  };

  const scheduleClose = (delay = 150) => {
    clearTimeout(globalCloseTimeout);
    globalCloseTimeout = setTimeout(() => {
      closeActivePopover();
    }, delay);
  };

  const cancelClose = () => {
    clearTimeout(globalCloseTimeout);
  };

  return {
    activePopover,
    setActivePopover,
    closeActivePopover,
    scheduleClose,
    cancelClose,
  };
}

export function useSidebarContext() {
  const context = inject(SidebarControl, null);
  if (context === null) {
    throw new Error(`Component is missing a parent <Sidebar /> component.`);
  }

  const router = useRouter();
  const { shouldShow } = usePolicy();

  const resolvePath = to => {
    if (to) return router.resolve(to)?.path || '/';
    return '/';
  };

  // Helper to find route definition by name without resolving
  const findRouteByName = name => {
    const routes = router.getRoutes();
    return routes.find(route => route.name === name);
  };

  const resolvePermissions = to => {
    if (!to) return [];

    // If navigationPath param exists, get the target route definition
    if (to.params?.navigationPath) {
      const targetRoute = findRouteByName(to.params.navigationPath);
      return targetRoute?.meta?.permissions ?? [];
    }

    return router.resolve(to)?.meta?.permissions ?? [];
  };

  const resolveFeatureFlag = to => {
    if (!to) return '';

    // If navigationPath param exists, get the target route definition
    if (to.params?.navigationPath) {
      const targetRoute = findRouteByName(to.params.navigationPath);
      return targetRoute?.meta?.featureFlag || '';
    }

    return router.resolve(to)?.meta?.featureFlag || '';
  };

  const resolveInstallationType = to => {
    if (!to) return [];

    // If navigationPath param exists, get the target route definition
    if (to.params?.navigationPath) {
      const targetRoute = findRouteByName(to.params.navigationPath);
      return targetRoute?.meta?.installationTypes || [];
    }

    return router.resolve(to)?.meta?.installationTypes || [];
  };

  const isAllowed = to => {
    const permissions = resolvePermissions(to);
    const featureFlag = resolveFeatureFlag(to);
    const installationType = resolveInstallationType(to);

    return shouldShow(featureFlag, permissions, installationType);
  };

  return {
    ...context,
    resolvePath,
    resolvePermissions,
    resolveFeatureFlag,
    isAllowed,
  };
}

export function provideSidebarContext(context) {
  provide(SidebarControl, context);
}
