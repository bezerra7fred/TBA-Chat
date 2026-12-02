// Notification settings that make the server deliver a push for a new message.
// A browser subscription alone is not enough: without one of these flags the
// server sends nothing, and the dashboard must keep the in-page notice.
export const MESSAGE_PUSH_FLAGS = [
  'push_assigned_conversation_new_message',
  'push_participating_conversation_new_message',
];

export const hasMessagePushEnabled = flags =>
  MESSAGE_PUSH_FLAGS.some(flag => (flags || []).includes(flag));

// The native push replaces the in-page notice only when the user will actually
// receive a push for a new message.
export const shouldUseNativePush = (subscription, flags) =>
  Boolean(subscription) && hasMessagePushEnabled(flags);

// Turning the browser permission on is the moment to subscribe the user to the
// two message pushes, but only when nothing is selected: a user who turned
// every push off must keep that choice.
export const withMessagePushWhenEmpty = flags =>
  (flags || []).length ? flags : [...MESSAGE_PUSH_FLAGS];
