<script>
export const FOLDER_LABELS = {
  inbox: 'EMAIL.FOLDERS.INBOX',
  sentitems: 'EMAIL.FOLDERS.SENT',
  drafts: 'EMAIL.FOLDERS.DRAFTS',
  deleteditems: 'EMAIL.FOLDERS.DELETED',
};
</script>

<script setup>
const props = defineProps({
  folders: { type: Array, default: () => [] },
  activeFolder: { type: String, default: 'inbox' },
});

const emit = defineEmits(['select']);

const ICONS = {
  inbox: 'i-lucide-inbox',
  sentitems: 'i-lucide-send',
  drafts: 'i-lucide-file-pen',
  deleteditems: 'i-lucide-trash-2',
};

const countFor = folder =>
  folder.unread_count > 99 ? '99+' : folder.unread_count;
const isActive = folder => folder.key === props.activeFolder;
</script>

<template>
  <nav class="flex flex-col gap-1 p-2" :aria-label="$t('EMAIL.FOLDERS.TITLE')">
    <button
      v-for="folder in folders"
      :key="folder.key"
      type="button"
      class="flex h-8 items-center gap-2 rounded-lg px-2 text-sm"
      :class="
        isActive(folder)
          ? 'bg-n-alpha-2 font-medium text-n-slate-12'
          : 'text-n-slate-11 hover:bg-n-alpha-2'
      "
      :aria-current="isActive(folder) ? 'page' : undefined"
      :data-test-id="`email-folder-${folder.key}`"
      @click="emit('select', folder.key)"
    >
      <span :class="ICONS[folder.key]" class="size-4 flex-shrink-0" />
      <span class="flex-1 truncate text-start">{{
        $t(FOLDER_LABELS[folder.key])
      }}</span>
      <span
        v-if="folder.unread_count > 0 && folder.key !== 'sentitems'"
        class="inline-grid h-5 min-w-5 place-items-center rounded-full bg-n-slate-4 px-1 text-xxs font-medium text-n-slate-12"
      >
        {{ countFor(folder) }}
      </span>
    </button>
  </nav>
</template>
