import { ref, unref } from 'vue';
import { useStore } from 'vuex';
import { useAlert, useTrack } from 'dashboard/composables';
import { useI18n } from 'vue-i18n';
import { useMapGetter } from 'dashboard/composables/store.js';
import { useConversationRequiredAttributes } from 'dashboard/composables/useConversationRequiredAttributes';
import { useTicketRequirement } from 'dashboard/composables/useTicketRequirement';
import { resolvesConversation } from 'dashboard/composables/useMacroExecution';
import { CONVERSATION_EVENTS } from 'dashboard/helper/AnalyticsHelper/events';
import wootConstants from 'dashboard/constants/globals';
import { hasWhatsAppGroupSelection } from 'dashboard/helper/groupConversation';

export function useBulkActions() {
  const store = useStore();
  const { t } = useI18n();
  const { checkMissingAttributes } = useConversationRequiredAttributes();
  const { isTicketRequired } = useTicketRequirement();

  const selectedConversations = useMapGetter(
    'bulkActions/getSelectedConversationIds'
  );
  const selectedInboxes = ref([]);
  const containsGroup = ids =>
    hasWhatsAppGroupSelection(ids, store.getters.getConversationById);

  function selectConversation(conversationId, inboxId) {
    store.dispatch('bulkActions/setSelectedConversationIds', conversationId);
    selectedInboxes.value = [...selectedInboxes.value, inboxId];
  }

  function deSelectConversation(conversationId, inboxId) {
    store.dispatch('bulkActions/removeSelectedConversationIds', conversationId);
    // Only remove one instance of the inboxId, not all
    // This handles the case where multiple conversations from the same inbox are selected
    const index = selectedInboxes.value.indexOf(inboxId);
    if (index > -1) {
      selectedInboxes.value = [
        ...selectedInboxes.value.slice(0, index),
        ...selectedInboxes.value.slice(index + 1),
      ];
    }
  }

  function resetBulkActions() {
    store.dispatch('bulkActions/clearSelectedConversationIds');
    selectedInboxes.value = [];
  }

  function selectAllConversations(check, conversationList) {
    const availableConversations = unref(conversationList);
    if (check) {
      store.dispatch(
        'bulkActions/setSelectedConversationIds',
        availableConversations.map(item => item.id)
      );
      selectedInboxes.value = availableConversations.map(item => item.inbox_id);
    } else {
      resetBulkActions();
    }
  }

  function isConversationSelected(id) {
    return selectedConversations.value.includes(id);
  }

  // Same method used in context menu, conversationId being passed from there.
  async function onAssignAgent(agent, conversationId = null) {
    const ids = conversationId || selectedConversations.value;
    if (containsGroup([ids].flat())) return;

    try {
      await store.dispatch('bulkActions/process', {
        type: 'Conversation',
        ids,
        fields: {
          assignee_id: agent.id,
        },
      });
      store.dispatch('bulkActions/clearSelectedConversationIds');
      if (conversationId) {
        useAlert(
          t('CONVERSATION.CARD_CONTEXT_MENU.API.AGENT_ASSIGNMENT.SUCCESFUL', {
            agentName: agent.name,
            conversationId,
          })
        );
      } else {
        useAlert(t('BULK_ACTION.ASSIGN_SUCCESFUL'));
      }
    } catch (err) {
      useAlert(t('BULK_ACTION.ASSIGN_FAILED'));
    }
  }

  // Same method used in context menu, conversationId being passed from there.
  async function onAssignLabels(newLabels, conversationId = null) {
    try {
      await store.dispatch('bulkActions/process', {
        type: 'Conversation',
        ids: conversationId || selectedConversations.value,
        labels: {
          add: newLabels,
        },
      });
      store.dispatch('bulkActions/clearSelectedConversationIds');
      if (conversationId) {
        useAlert(
          t('CONVERSATION.CARD_CONTEXT_MENU.API.LABEL_ASSIGNMENT.SUCCESFUL', {
            labelName: newLabels[0],
            conversationId,
          })
        );
      } else {
        useAlert(t('BULK_ACTION.LABELS.ASSIGN_SUCCESFUL'));
      }
    } catch (err) {
      useAlert(t('BULK_ACTION.LABELS.ASSIGN_FAILED'));
    }
  }

  // Used by both context menu and bulk action bar.
  async function onRemoveLabels(labelsToRemove, conversationId = null) {
    try {
      await store.dispatch('bulkActions/process', {
        type: 'Conversation',
        ids: conversationId || selectedConversations.value,
        labels: {
          remove: labelsToRemove,
        },
      });

      // Context-menu remove should not disturb an existing bulk selection.
      if (conversationId) {
        useAlert(
          t('CONVERSATION.CARD_CONTEXT_MENU.API.LABEL_REMOVAL.SUCCESFUL', {
            labelName: labelsToRemove[0],
            conversationId,
          })
        );
      } else {
        store.dispatch('bulkActions/clearSelectedConversationIds');
        useAlert(t('BULK_ACTION.LABELS.REMOVE_SUCCESFUL'));
      }
    } catch (err) {
      useAlert(
        conversationId
          ? t('CONVERSATION.CARD_CONTEXT_MENU.API.LABEL_REMOVAL.FAILED')
          : t('BULK_ACTION.LABELS.REMOVE_FAILED')
      );
    }
  }

  async function onAssignTeamsForBulk(team) {
    if (containsGroup(selectedConversations.value)) return;

    try {
      await store.dispatch('bulkActions/process', {
        type: 'Conversation',
        ids: selectedConversations.value,
        fields: {
          team_id: team.id,
        },
      });
      store.dispatch('bulkActions/clearSelectedConversationIds');
      useAlert(t('BULK_ACTION.TEAMS.ASSIGN_SUCCESFUL'));
    } catch (err) {
      useAlert(t('BULK_ACTION.TEAMS.ASSIGN_FAILED'));
    }
  }

  async function onUpdateConversations(status, snoozedUntil) {
    if (
      selectedConversations.value.length === 0 ||
      containsGroup(selectedConversations.value)
    )
      return;

    let conversationIds = selectedConversations.value;
    let skippedCount = 0;
    let ticketSkippedCount = 0;

    // If resolving, check the account rules that block a resolution
    if (status === wootConstants.STATUS_TYPE.RESOLVED) {
      const { validIds, skippedIds, ticketSkippedIds } =
        selectedConversations.value.reduce(
          (acc, id) => {
            const conversation = store.getters.getConversationById(id);
            const currentCustomAttributes =
              conversation?.custom_attributes || {};
            const { hasMissing } = checkMissingAttributes(
              currentCustomAttributes
            );
            const ticketRequired = isTicketRequired(conversation);

            if (!hasMissing && !ticketRequired) {
              acc.validIds.push(id);
            } else {
              if (ticketRequired) acc.ticketSkippedIds.push(id);
              acc.skippedIds.push(id);
            }
            return acc;
          },
          { validIds: [], skippedIds: [], ticketSkippedIds: [] }
        );

      conversationIds = validIds;
      skippedCount = skippedIds.length;
      ticketSkippedCount = ticketSkippedIds.length;

      if (skippedCount > 0 && validIds.length === 0) {
        // All conversations are blocked by attributes, ticket or both
        useAlert(
          ticketSkippedCount > 0
            ? t('BULK_ACTION.RESOLVE.ALL_TICKET_REQUIRED')
            : t('BULK_ACTION.RESOLVE.ALL_MISSING_ATTRIBUTES') ||
                'Cannot resolve conversations due to missing required attributes'
        );
        return;
      }
    }

    try {
      if (conversationIds.length > 0) {
        await store.dispatch('bulkActions/process', {
          type: 'Conversation',
          ids: conversationIds,
          fields: {
            status,
          },
          snoozed_until: snoozedUntil,
        });
      }

      store.dispatch('bulkActions/clearSelectedConversationIds');

      if (skippedCount > 0) {
        useAlert(
          ticketSkippedCount > 0
            ? t('BULK_ACTION.RESOLVE.PARTIAL_TICKET_REQUIRED')
            : t('BULK_ACTION.RESOLVE.PARTIAL_SUCCESS')
        );
      } else {
        useAlert(t('BULK_ACTION.UPDATE.UPDATE_SUCCESFUL'));
      }
    } catch (err) {
      useAlert(t('BULK_ACTION.UPDATE.UPDATE_FAILED'));
    }
  }

  async function onExecuteMacro(macro) {
    const conversationIds = selectedConversations.value;
    const count = conversationIds.length;
    const hasMissingRequiredAttributes =
      resolvesConversation(macro) &&
      conversationIds.some(id => {
        const conversation = store.getters.getConversationById(id);
        return conversation
          ? checkMissingAttributes(conversation.custom_attributes || {})
              .hasMissing
          : false;
      });

    try {
      await store.dispatch('macros/execute', {
        macroId: macro.id,
        conversationIds,
      });
      useTrack(CONVERSATION_EVENTS.EXECUTED_A_MACRO);
      store.dispatch('bulkActions/clearSelectedConversationIds');
      useAlert(
        hasMissingRequiredAttributes
          ? t(
              'BULK_ACTION.MACROS.QUEUED_WITH_MISSING_ATTRIBUTES',
              { count },
              count
            )
          : t('BULK_ACTION.MACROS.QUEUED', { count }, count)
      );
    } catch (err) {
      useAlert(t('MACROS.ERROR'));
    }
  }

  return {
    selectedConversations,
    selectedInboxes,
    selectConversation,
    deSelectConversation,
    selectAllConversations,
    resetBulkActions,
    isConversationSelected,
    onAssignAgent,
    onAssignLabels,
    onRemoveLabels,
    onAssignTeamsForBulk,
    onUpdateConversations,
    onExecuteMacro,
  };
}
