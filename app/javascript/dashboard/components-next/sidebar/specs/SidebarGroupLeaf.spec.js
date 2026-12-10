import { mount } from '@vue/test-utils';
import { h } from 'vue';
import { withFullI18n } from 'test-i18n';
import SidebarGroupLeaf from '../SidebarGroupLeaf.vue';

withFullI18n('pt_BR');

vi.mock('../provider', () => ({
  useSidebarContext: () => ({
    resolvePermissions: () => [],
    resolveFeatureFlag: () => '',
  }),
}));

const PolicyStub = {
  props: ['as', 'permissions', 'featureFlag'],
  template: '<li><slot /></li>',
};

const RouterLinkStub = {
  props: ['to'],
  template: '<a><slot /></a>',
};

const mountLeaf = props =>
  mount(SidebarGroupLeaf, {
    props: {
      label: 'Support',
      to: '/support',
      ...props,
    },
    global: {
      stubs: {
        Icon: true,
        Policy: PolicyStub,
        RouterLink: RouterLinkStub,
      },
    },
  });

describe('SidebarGroupLeaf', () => {
  it('renders unread badge when count is present', () => {
    const wrapper = mountLeaf({ badgeCount: 7 });
    const badge = wrapper.find('[data-test-id="sidebar-unread-badge"]');

    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe('7');
  });

  it('does not render unread badge when count is zero', () => {
    const wrapper = mountLeaf({ badgeCount: 0 });

    expect(wrapper.find('[data-test-id="sidebar-unread-badge"]').exists()).toBe(
      false
    );
  });

  it('caps large unread counts', () => {
    const wrapper = mountLeaf({ badgeCount: 120 });

    expect(wrapper.find('[data-test-id="sidebar-unread-badge"]').text()).toBe(
      '99+'
    );
  });

  it('announces the real message number inside the row when the badge is capped', () => {
    const wrapper = mountLeaf({ badgeCount: 128, badgeUnit: 'messages' });

    const badge = wrapper.find('[data-test-id="sidebar-unread-badge"]');
    const label = wrapper.find('[data-test-id="sidebar-unread-badge-label"]');

    expect(badge.text()).toBe('99+');
    expect(badge.attributes('aria-hidden')).toBe('true');
    expect(label.text()).toBe('128 mensagens não lidas');
    // The label lives inside the link, so it becomes part of the row's name.
    expect(wrapper.find('a').text()).toContain('128 mensagens não lidas');
  });

  it('passes unread count to custom leaf components', () => {
    const wrapper = mountLeaf({
      badgeCount: 4,
      component: leafProps =>
        h(
          'span',
          { 'data-test-id': 'custom-leaf-count' },
          leafProps.badgeCount
        ),
    });

    expect(wrapper.find('[data-test-id="custom-leaf-count"]').text()).toBe('4');
  });
});
