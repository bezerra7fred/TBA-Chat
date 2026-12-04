<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from 'vue-i18n';
import { useAlert } from 'dashboard/composables';
import Avatar from 'next/avatar/Avatar.vue';

const props = defineProps({
  messageId: { type: Number, required: true },
  conversationId: { type: Number, required: true },
  reactions: { type: Array, default: () => [] },
  anchor: {
    type: Object,
    default: null,
    validator: value =>
      value === null || (Number.isFinite(value.x) && Number.isFinite(value.y)),
  },
});

const quickEmojis = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '🤝'];
const store = useStore();
const { t } = useI18n();
const isPickerOpen = ref(false);
let pickerOpenedAt = 0;
const reactionContainer = ref(null);
const picker = ref(null);
const pickerPosition = ref(null);
const currentUserId = store.getters.getCurrentUserID;

const groupedReactions = computed(() => {
  const groups = new Map();
  (Array.isArray(props.reactions) ? props.reactions : [])
    .filter(reaction => reaction && typeof reaction.emoji === 'string')
    .forEach(reaction => {
      if (!groups.has(reaction.emoji)) {
        groups.set(reaction.emoji, { emoji: reaction.emoji, users: [] });
      }
      groups.get(reaction.emoji).users.push(reaction);
    });
  return [...groups.values()];
});

const reactionNames = group => {
  const names = group.users
    .map(reaction => reaction.userName ?? reaction.user_name)
    .filter(Boolean)
    .join(', ');

  return names || t('CONVERSATION.REACTIONS.UNKNOWN_USER');
};

// The API stores reactions as user_id/user_name (snake_case); the dashboard may
// hand them over camelCased. Both shapes must resolve, or the same emoji looks
// unreacted and choosing it again never removes the reaction.
const reactionUserId = reaction => reaction?.userId ?? reaction?.user_id;
const reactionUserName = reaction => reaction?.userName ?? reaction?.user_name;
const reactionAvatarUrl = reaction =>
  reaction?.userAvatarUrl ?? reaction?.user_avatar_url ?? '';

const hasReacted = emoji =>
  (Array.isArray(props.reactions) ? props.reactions : []).some(
    reaction =>
      reaction?.emoji === emoji &&
      Number(reactionUserId(reaction)) === Number(currentUserId)
  );

const closePickerWhenClickedOutside = event => {
  // The click that ends the opening press lands on the message row and must
  // not close the picker; a click anywhere else closes it normally.
  const row = reactionContainer.value?.closest('[data-message-id]');
  if (row && row.contains(event.target) && Date.now() - pickerOpenedAt < 400)
    return;
  if (picker.value?.contains(event.target)) return;
  if (!reactionContainer.value?.contains(event.target)) {
    isPickerOpen.value = false;
  }
};

const updatePickerPosition = async anchor => {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) {
    pickerPosition.value = null;
    return;
  }

  await nextTick();
  const bounds = picker.value?.getBoundingClientRect();
  if (!bounds) return;

  const gutter = 8;
  const left = Math.min(
    Math.max(anchor.x, gutter + bounds.width / 2),
    window.innerWidth - gutter - bounds.width / 2
  );
  const preferredTop = anchor.y - bounds.height - gutter;
  const maxTop = Math.max(gutter, window.innerHeight - bounds.height - gutter);
  const top = Math.min(
    Math.max(preferredTop >= gutter ? preferredTop : anchor.y + gutter, gutter),
    maxTop
  );
  pickerPosition.value = { left: `${left}px`, top: `${top}px` };
};

const openPicker = anchor => {
  pickerOpenedAt = Date.now();
  isPickerOpen.value = true;
  updatePickerPosition(anchor || props.anchor);
};

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 8;
let longPressTimer = null;
let longPressOrigin = null;

const blockContextMenu = event => event.preventDefault();

const clearLongPress = () => {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
  longPressOrigin = null;
  window.removeEventListener('contextmenu', blockContextMenu, true);
  window.removeEventListener('scroll', clearLongPress, true);
  window.removeEventListener('blur', clearLongPress);
};

const isInteractiveTarget = target =>
  Boolean(
    target?.closest?.(
      'a, button, input, textarea, select, [contenteditable="true"], [data-test-id="reaction-chip"]'
    )
  );

const hasTextSelection = () =>
  Boolean(window.getSelection?.()?.toString().trim());

const startLongPress = event => {
  if (event.button !== 0) return;
  if (isInteractiveTarget(event.target) || hasTextSelection()) return;

  clearLongPress();
  longPressOrigin = { x: event.clientX, y: event.clientY };
  // Only touch/pen opens the browser menu on a long press; blocking it for the
  // mouse would sit in the way of a normal text selection drag.
  if (event.pointerType && event.pointerType !== 'mouse') {
    window.addEventListener('contextmenu', blockContextMenu, true);
  }
  window.addEventListener('scroll', clearLongPress, true);
  window.addEventListener('blur', clearLongPress);

  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    longPressOrigin = null;
    openPicker({ x: event.clientX, y: event.clientY });
    setTimeout(() => {
      window.removeEventListener('contextmenu', blockContextMenu, true);
    }, 1000);
  }, LONG_PRESS_MS);
};

const moveLongPress = event => {
  if (!longPressOrigin) return;
  const movedX = Math.abs(event.clientX - longPressOrigin.x);
  const movedY = Math.abs(event.clientY - longPressOrigin.y);
  if (movedX > MOVE_TOLERANCE_PX || movedY > MOVE_TOLERANCE_PX) {
    clearLongPress();
  }
};

watch(() => props.conversationId, clearLongPress);
onUnmounted(clearLongPress);

watch(
  () => props.anchor,
  anchor => {
    if (isPickerOpen.value) updatePickerPosition(anchor);
  }
);

onMounted(() =>
  document.addEventListener('click', closePickerWhenClickedOutside, true)
);
onUnmounted(() =>
  document.removeEventListener('click', closePickerWhenClickedOutside, true)
);

defineExpose({
  openPicker,
  isPickerOpen,
  startLongPress,
  moveLongPress,
  cancelLongPress: clearLongPress,
});

const toggleReaction = async emoji => {
  try {
    const payload = {
      conversationId: props.conversationId,
      messageId: props.messageId,
    };

    if (hasReacted(emoji)) {
      await store.dispatch('unreactMessage', { ...payload, emoji });
    } else {
      const currentReaction = Array.isArray(props.reactions)
        ? props.reactions.find(
            reaction =>
              Number(reactionUserId(reaction)) === Number(currentUserId)
          )
        : null;
      if (currentReaction) {
        await store.dispatch('unreactMessage', {
          ...payload,
          emoji: currentReaction.emoji,
        });
      }
      await store.dispatch('reactMessage', { ...payload, emoji });
    }
    isPickerOpen.value = false;
  } catch {
    useAlert(t('CONVERSATION.REACTIONS.ERROR'));
  }
};
</script>

<template>
  <div
    v-show="groupedReactions.length || isPickerOpen"
    ref="reactionContainer"
    class="relative flex min-h-6 flex-wrap items-center gap-1"
  >
    <button
      v-for="group in groupedReactions"
      :key="group.emoji"
      type="button"
      class="flex flex-wrap items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs transition-colors"
      :class="
        hasReacted(group.emoji)
          ? 'border-n-brand bg-n-brand/10'
          : 'border-n-strong bg-n-alpha-1 hover:bg-n-alpha-2'
      "
      :title="reactionNames(group)"
      :aria-pressed="hasReacted(group.emoji)"
      :aria-label="`${group.emoji}: ${reactionNames(group)}`"
      @click.stop="toggleReaction(group.emoji)"
    >
      <span>{{ group.emoji }}</span>
      <Avatar
        v-for="reaction in group.users.slice(0, 2)"
        :key="reactionUserId(reaction)"
        :name="
          reactionUserName(reaction) || t('CONVERSATION.REACTIONS.UNKNOWN_USER')
        "
        :src="reactionAvatarUrl(reaction)"
        :size="16"
      />
      <span
        class="max-w-64 whitespace-normal break-words font-medium text-n-slate-11"
      >
        {{ reactionNames(group) }}
      </span>
    </button>

    <div
      v-if="isPickerOpen"
      ref="picker"
      data-reaction-picker
      class="fixed z-50 flex -translate-x-1/2 items-center gap-1 rounded-full border border-n-strong bg-white px-2 py-1 shadow-xl dark:bg-n-solid-1"
      :style="pickerPosition"
      @pointerdown.stop
      @mousedown.stop
      @click.stop
    >
      <button
        v-for="emoji in quickEmojis"
        :key="emoji"
        type="button"
        class="rounded-full p-1 text-lg transition-transform hover:scale-125 hover:bg-n-alpha-1"
        :aria-label="`${t('CONVERSATION.REACTIONS.ADD')} ${emoji}`"
        @click.stop="toggleReaction(emoji)"
      >
        {{ emoji }}
      </button>
    </div>
  </div>
</template>
