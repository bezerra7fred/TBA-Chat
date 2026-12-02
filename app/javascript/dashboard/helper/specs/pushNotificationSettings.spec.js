import {
  MESSAGE_PUSH_FLAGS,
  hasMessagePushEnabled,
  shouldUseNativePush,
  withMessagePushWhenEmpty,
} from '../pushNotificationSettings';

describe('pushNotificationSettings', () => {
  it('recognises the flags that deliver a new message push', () => {
    expect(hasMessagePushEnabled([])).toBe(false);
    expect(hasMessagePushEnabled(['push_conversation_assignment'])).toBe(
      false
    );
    expect(hasMessagePushEnabled(['push_assigned_conversation_new_message'])).toBe(
      true
    );
    expect(
      hasMessagePushEnabled(['push_participating_conversation_new_message'])
    ).toBe(true);
  });

  it('uses native push only with a subscription and a message flag', () => {
    const subscription = { endpoint: 'https://push.example.com' };

    expect(shouldUseNativePush(subscription, [])).toBe(false);
    expect(shouldUseNativePush(null, MESSAGE_PUSH_FLAGS)).toBe(false);
    expect(shouldUseNativePush(subscription, MESSAGE_PUSH_FLAGS)).toBe(true);
  });

  it('enables both message flags only when nothing is selected', () => {
    expect(withMessagePushWhenEmpty([])).toEqual(MESSAGE_PUSH_FLAGS);
    expect(withMessagePushWhenEmpty(undefined)).toEqual(MESSAGE_PUSH_FLAGS);

    const selected = ['push_conversation_mention'];
    expect(withMessagePushWhenEmpty(selected)).toBe(selected);
  });
});
