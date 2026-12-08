import { mount } from '@vue/test-utils';
import SidePanel from '../SidePanel.vue';

vi.mock('dashboard/composables/store', async () => {
  const { ref } = await import('vue');
  return { useMapGetter: () => ref(false) };
});

describe('SidePanel transition lifecycle', () => {
  let wrapper;
  let trigger;
  beforeEach(() => {
    trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    wrapper = mount(SidePanel, {
      props: { title: 'Contact' },
      attachTo: document.body,
      global: { stubs: { transition: false } },
    });
  });
  afterEach(() => {
    wrapper.unmount();
    trigger.remove();
  });

  it('preserves focus, scroll lock and afterLeave when CSS has zero duration', async () => {
    wrapper.vm.open();
    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute('role')).toBe('dialog');
      expect(document.body.style.overflow).toBe('hidden');
    });
    wrapper.vm.close();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).not.toBe('hidden');
    await vi.waitFor(() =>
      expect(wrapper.emitted('afterLeave')).toHaveLength(1)
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    wrapper.vm.open();
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('role')).toBe('dialog')
    );
  });
});
