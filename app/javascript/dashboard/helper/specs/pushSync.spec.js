import { applyPushMessage } from '../pushSync';

const store = () => ({ dispatch: vi.fn() });

const payload = (data = {}) => ({
  type: 'message_sync',
  data: { conversation_id: 12, last_activity_at: 1700000000, ...data },
});

describe('applyPushMessage', () => {
  it('adds the pushed message and updates the conversation activity', () => {
    const fakeStore = store();
    const message = { id: 48, conversation_id: 12, content: 'Oi' };

    expect(applyPushMessage(fakeStore, payload({ message }))).toBe(true);
    expect(fakeStore.dispatch).toHaveBeenCalledWith('addMessage', message);
    expect(fakeStore.dispatch).toHaveBeenCalledWith(
      'updateConversationLastActivity',
      { lastActivityAt: 1700000000, conversationId: 12 }
    );
  });

  it('fetches the conversation when the push carried no message', () => {
    const fakeStore = store();

    applyPushMessage(fakeStore, payload({ needs_fetch: true, message: null }));

    expect(fakeStore.dispatch).toHaveBeenCalledWith(
      'fetchMessagesFromPush',
      12
    );
    expect(fakeStore.dispatch).not.toHaveBeenCalledWith(
      'addMessage',
      expect.anything()
    );
  });

  it('ignores payloads without a conversation', () => {
    const fakeStore = store();

    expect(applyPushMessage(fakeStore, { type: 'message_sync' })).toBe(false);
    expect(fakeStore.dispatch).not.toHaveBeenCalled();
  });
});
