// Applies a message push forwarded by the service worker (public/sw.js).
// The store upserts by id, so a message that also arrived through ActionCable
// or the catch-up on focus does not get a second bubble.
export const applyPushMessage = (store, payload) => {
  const data = payload?.data;
  if (!store || !data?.conversation_id) return false;

  if (data.message) {
    store.dispatch('addMessage', data.message);
  } else if (data.needs_fetch) {
    // The push was too big for the Web Push limit; fetch the conversation.
    store.dispatch('fetchMessagesFromPush', data.conversation_id);
  }

  store.dispatch('updateConversationLastActivity', {
    lastActivityAt: data.last_activity_at,
    conversationId: data.conversation_id,
  });
  return true;
};
