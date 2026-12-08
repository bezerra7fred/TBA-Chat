<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { debounce } from '@chatwoot/utils';
import ConversationApi from 'dashboard/api/inbox/conversation';
import Button from 'dashboard/components-next/button/Button.vue';
import Icon from 'dashboard/components-next/icon/Icon.vue';
import Input from 'dashboard/components-next/input/Input.vue';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const accountId = computed(() => route.params.accountId);
const query = ref('');
const tickets = ref([]);
const isLoading = ref(false);
const error = ref('');

const fetchTickets = async () => {
  isLoading.value = true;
  error.value = '';
  try {
    const { data } = await ConversationApi.searchMovideskTickets({
      q: query.value.trim() || undefined,
    });
    tickets.value = data.payload || [];
  } catch {
    error.value = t('TICKETS.LOAD_ERROR');
  } finally {
    isLoading.value = false;
  }
};

const onSearch = debounce(fetchTickets, 300);

const openMovidesk = () => {
  window.open(
    `/app/accounts/${accountId.value}/movidesk/session`,
    '_blank',
    'noopener,noreferrer'
  );
};

const openTicket = ticket => {
  router.push(`/app/accounts/${accountId.value}/conversations/${ticket.id}`);
};

const contactName = ticket =>
  ticket.meta?.sender?.name || t('TICKETS.UNKNOWN_CONTACT');

onMounted(fetchTickets);
</script>

<template>
  <div class="h-full overflow-auto bg-n-surface-1">
    <div class="max-w-3xl px-6 py-8 mx-auto">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h1 class="text-xl font-semibold text-n-slate-12">
            {{ t('TICKETS.TITLE') }}
          </h1>
          <p class="mt-1 mb-0 text-sm text-n-slate-11">
            {{ t('TICKETS.DESCRIPTION') }}
          </p>
        </div>
        <Button
          :label="t('TICKETS.OPEN_MOVIDESK')"
          icon="i-lucide-external-link"
          @click="openMovidesk"
        />
      </div>

      <div class="mt-6">
        <Input
          v-model="query"
          :label="t('TICKETS.SEARCH_LABEL')"
          :placeholder="t('TICKETS.SEARCH_PLACEHOLDER')"
          @input="onSearch"
        />
      </div>

      <p v-if="error" role="alert" class="mt-4 mb-0 text-sm text-n-ruby-11">
        {{ error }}
      </p>

      <p v-if="isLoading" role="status" class="mt-6 text-sm text-n-slate-11">
        {{ t('TICKETS.LOADING') }}
      </p>

      <ul v-else-if="tickets.length" class="grid gap-2 p-0 mt-6 list-none">
        <li v-for="ticket in tickets" :key="ticket.id">
          <button
            type="button"
            class="flex w-full items-center gap-3 px-4 py-3 text-left rounded-xl border border-n-weak bg-n-alpha-black2 hover:bg-n-alpha-2"
            @click="openTicket(ticket)"
          >
            <Icon
              icon="i-lucide-ticket"
              class="size-4 shrink-0 text-n-slate-11"
            />
            <span class="font-medium text-n-slate-12">
              {{ ticket.movidesk_ticket_number }}
            </span>
            <span class="truncate text-sm text-n-slate-11">
              {{ contactName(ticket) }}
            </span>
          </button>
        </li>
      </ul>

      <p v-else class="mt-6 text-sm text-n-slate-11">
        {{ t('TICKETS.EMPTY') }}
      </p>
    </div>
  </div>
</template>
