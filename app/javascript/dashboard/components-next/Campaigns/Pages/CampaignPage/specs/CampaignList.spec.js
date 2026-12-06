import { shallowMount } from '@vue/test-utils';
import CampaignList from '../CampaignList.vue';
import CampaignCard from 'dashboard/components-next/Campaigns/CampaignCard/CampaignCard.vue';

vi.mock(
  'dashboard/components-next/Campaigns/CampaignCard/CampaignCard.vue',
  () => ({ default: { props: ['showAnalytics'], template: '<div />' } })
);

describe('campaign analytics action', () => {
  it('does not expose the paid analytics action', () => {
    const wrapper = shallowMount(CampaignList, {
      props: {
        campaigns: [
          {
            id: 1,
            campaign_status: 'completed',
            inbox: { channel_type: 'Channel::Whatsapp' },
          },
        ],
      },
    });
    expect(wrapper.findComponent(CampaignCard).props('showAnalytics')).toBe(
      false
    );
  });
});
