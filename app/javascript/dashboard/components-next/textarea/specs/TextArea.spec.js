import { mount } from '@vue/test-utils';
import TextArea from '../TextArea.vue';

describe('TextArea disabled error border', () => {
  it('uses the disabled border until reenabled, then restores error and focus feedback', async () => {
    const wrapper = mount(TextArea, {
      props: { disabled: true, messageType: 'error', message: 'Invalid value' },
    });
    const textarea = wrapper.get('textarea');
    const field = textarea.element.parentElement;
    expect(textarea.element.disabled).toBe(true);
    expect(field.classList.contains('border-n-weak')).toBe(true);
    expect(field.classList.contains('border-n-ruby-8')).toBe(false);
    expect(field.classList.contains('dark:border-n-ruby-8')).toBe(false);
    expect(field.classList.contains('hover:border-n-ruby-9')).toBe(false);
    await wrapper.setProps({ disabled: false });
    expect(field.classList.contains('border-n-weak')).toBe(false);
    expect(field.classList.contains('border-n-ruby-8')).toBe(true);
    await textarea.trigger('focus');
    expect(field.classList.contains('border-n-brand')).toBe(true);
    expect(field.classList.contains('border-n-ruby-8')).toBe(false);
    wrapper.unmount();
  });
});
