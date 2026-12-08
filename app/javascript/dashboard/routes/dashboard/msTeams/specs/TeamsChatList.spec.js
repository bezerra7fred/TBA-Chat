import { mount } from '@vue/test-utils';
import TeamsChatList from '../components/TeamsChatList.vue';

vi.mock('vue-i18n', async () => {
  const { ref } = await import('vue');
  return {
    useI18n: () => ({ t: key => key, locale: ref('pt_BR') }),
  };
});

describe('TeamsChatList', () => {
  it('shows an announced loading state instead of the empty state, then the empty state on completion', async () => {
    const wrapper = mount(TeamsChatList, { props: { isLoading: true } });

    expect(wrapper.get('[role="status"]').text()).toBe('MS_TEAMS.LIST.LOADING');
    expect(wrapper.text()).not.toContain('MS_TEAMS.LIST.EMPTY');

    await wrapper.setProps({ isLoading: false });

    expect(wrapper.find('[role="status"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('MS_TEAMS.LIST.EMPTY');
    wrapper.unmount();
  });

  it('keeps existing chats visible and usable during a refresh', async () => {
    const wrapper = mount(TeamsChatList, {
      props: { isLoading: true, chats: [{ id: 1, title: 'Pessoa' }] },
    });

    expect(wrapper.get('[role="status"]').exists()).toBe(true);
    await wrapper.get('[data-test-id="teams-chat-1"]').trigger('click');

    expect(wrapper.emitted('open')).toEqual([[1]]);
    expect(wrapper.text()).not.toContain('MS_TEAMS.LIST.EMPTY');
    wrapper.unmount();
  });
});
