import { shallowMount } from '@vue/test-utils';
import CampaignMessage from '../CampaignMessage.vue';

vi.mock('shared/composables/useExactTimestamp', () => ({
  useExactTimestamp: () => () => 'timestamp',
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

describe('campaign title', () => {
  it('shows the campaign title without the paid analytics link', () => {
    const wrapper = shallowMount(CampaignMessage, {
      props: {
        recipient: {
          id: 1,
          campaign: { id: 1, title: 'Member offer' },
          sent_at: 100,
          status: 'sent',
          message_content: 'Hello',
        },
      },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    expect(wrapper.find('a').exists()).toBe(false);
    expect(wrapper.text()).toContain('Member offer');
  });
});
