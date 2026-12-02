export const PUSH_PROMPT_DISMISSED_KEY = 'tba_push_permission_prompt_dismissed';

// The prompt only makes sense while the browser still asks: granted and denied
// are final, and a dismissed prompt must not come back on every reload.
export const shouldShowPushPrompt = ({ permission, supported, dismissed }) =>
  Boolean(supported) && permission === 'default' && !dismissed;
