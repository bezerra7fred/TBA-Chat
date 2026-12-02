import {
  shouldShowPushPrompt,
  PUSH_PROMPT_DISMISSED_KEY,
} from '../pushPermissionBanner';

describe('shouldShowPushPrompt', () => {
  it('shows the prompt only while the permission is undecided', () => {
    expect(
      shouldShowPushPrompt({ permission: 'default', supported: true })
    ).toBe(true);
    expect(
      shouldShowPushPrompt({ permission: 'granted', supported: true })
    ).toBe(false);
    expect(
      shouldShowPushPrompt({ permission: 'denied', supported: true })
    ).toBe(false);
  });

  it('stays hidden when unsupported or dismissed', () => {
    expect(
      shouldShowPushPrompt({ permission: 'default', supported: false })
    ).toBe(false);
    expect(
      shouldShowPushPrompt({
        permission: 'default',
        supported: true,
        dismissed: true,
      })
    ).toBe(false);
    expect(PUSH_PROMPT_DISMISSED_KEY).toBe(
      'tba_push_permission_prompt_dismissed'
    );
  });
});
