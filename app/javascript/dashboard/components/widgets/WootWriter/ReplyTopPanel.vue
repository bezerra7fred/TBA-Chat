<script>
import { computed, inject } from 'vue';
import { useKeyboardEvents } from 'dashboard/composables/useKeyboardEvents';
import { useUISettings } from 'dashboard/composables/useUISettings';
import { REPLY_EDITOR_MODES, CHAR_LENGTH_WARNING } from './constants';
import NextButton from 'dashboard/components-next/button/Button.vue';
import EditorModeToggle from './EditorModeToggle.vue';

export default {
  name: 'ReplyTopPanel',
  components: {
    NextButton,
    EditorModeToggle,
  },
  props: {
    mode: {
      type: String,
      default: REPLY_EDITOR_MODES.REPLY,
    },
    isReplyRestricted: {
      type: Boolean,
      default: false,
    },
    disabled: {
      type: Boolean,
      default: false,
    },
    isMessageLengthReachingThreshold: {
      type: Boolean,
      default: () => false,
    },
    charactersRemaining: {
      type: Number,
      default: () => 0,
    },
  },
  emits: ['setReplyMode', 'toggleEditorSize'],
  setup(props, { emit }) {
    const setReplyMode = mode => {
      emit('setReplyMode', mode);
    };
    const handleReplyClick = () => {
      if (props.isReplyRestricted) return;
      setReplyMode(REPLY_EDITOR_MODES.REPLY);
    };
    const handleNoteClick = () => {
      setReplyMode(REPLY_EDITOR_MODES.NOTE);
    };
    const handleModeToggle = () => {
      const newMode =
        props.mode === REPLY_EDITOR_MODES.REPLY
          ? REPLY_EDITOR_MODES.NOTE
          : REPLY_EDITOR_MODES.REPLY;
      setReplyMode(newMode);
    };

    const { uiSettings, updateUISettings } = useUISettings();
    const autocorrectEnabled = computed(
      () => uiSettings.value?.autocorrect_pt_br_enabled !== false
    );
    const toggleAutocorrect = () => {
      updateUISettings({
        autocorrect_pt_br_enabled: !autocorrectEnabled.value,
      });
    };

    const keyboardEvents = {
      'Alt+KeyP': {
        action: () => handleNoteClick(),
        allowOnFocusedInput: false,
      },
      'Alt+KeyL': {
        action: () => handleReplyClick(),
        allowOnFocusedInput: false,
      },
    };
    useKeyboardEvents(keyboardEvents);

    return {
      isEditorExpanded: inject(
        'isEditorExpanded',
        computed(() => false)
      ),
      editorBodyId: inject('editorBodyId', undefined),
      handleModeToggle,
      handleReplyClick,
      handleNoteClick,
      REPLY_EDITOR_MODES,
      autocorrectEnabled,
      toggleAutocorrect,
    };
  },
  computed: {
    editorExpandLabel() {
      return this.isEditorExpanded
        ? this.$t('CONVERSATION.REPLYBOX.COLLAPSE')
        : this.$t('CONVERSATION.REPLYBOX.EXPAND');
    },
    replyButtonClass() {
      return {
        'is-active': this.mode === REPLY_EDITOR_MODES.REPLY,
      };
    },
    noteButtonClass() {
      return {
        'is-active': this.mode === REPLY_EDITOR_MODES.NOTE,
      };
    },
    charLengthClass() {
      return this.charactersRemaining < 0 ? 'text-n-ruby-9' : 'text-n-slate-11';
    },
    characterLengthWarning() {
      return this.charactersRemaining < 0
        ? `${-this.charactersRemaining} ${CHAR_LENGTH_WARNING.NEGATIVE}`
        : `${this.charactersRemaining} ${CHAR_LENGTH_WARNING.UNDER_50}`;
    },
  },
};
</script>

<template>
  <div
    class="flex justify-between gap-2 h-[3.25rem] items-center ltr:pl-3 ltr:pr-2 rtl:pr-3 rtl:pl-2"
  >
    <EditorModeToggle
      :mode="mode"
      :disabled="disabled"
      :is-reply-restricted="isReplyRestricted"
      @toggle-mode="handleModeToggle"
    />
    <div class="flex items-center mx-4 my-0">
      <div v-if="isMessageLengthReachingThreshold" class="text-xs">
        <span :class="charLengthClass">
          {{ characterLengthWarning }}
        </span>
      </div>
    </div>
    <div class="flex items-center gap-2">
      <NextButton
        ghost
        sm
        icon="i-lucide-spell-check"
        :class="
          autocorrectEnabled
            ? 'text-n-brand hover:enabled:!bg-n-alpha-2'
            : 'text-n-slate-9 hover:enabled:!bg-n-alpha-2'
        "
        :title="
          autocorrectEnabled
            ? $t('CONVERSATION.REPLYBOX.AUTOCORRECT_ON')
            : $t('CONVERSATION.REPLYBOX.AUTOCORRECT_OFF')
        "
        @click="toggleAutocorrect"
      />
      <NextButton
        ghost
        class="text-n-slate-11"
        sm
        :icon="isEditorExpanded ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
        :aria-label="$t('CONVERSATION.REPLYBOX.EXPAND')"
        :title="editorExpandLabel"
        :aria-expanded="isEditorExpanded"
        :aria-controls="editorBodyId"
        @click="$emit('toggleEditorSize')"
      />
    </div>
  </div>
</template>
