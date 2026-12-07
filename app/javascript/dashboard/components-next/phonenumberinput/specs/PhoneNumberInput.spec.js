import { mount, flushPromises } from '@vue/test-utils';
import PhoneNumberInput from '../PhoneNumberInput.vue';

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

vi.mock('shared/components/PhoneInput/helper', () => ({
  getActiveCountryCode: () => 'BR',
  getActiveDialCode: () => '+55',
}));

const mountInput = (modelValue = '') => {
  const updates = [];
  const wrapper = mount(PhoneNumberInput, {
    props: {
      modelValue,
      'onUpdate:modelValue': value => {
        updates.push(value);
        wrapper.setProps({ modelValue: value });
      },
    },
    global: {
      directives: { onClickaway: {} },
      stubs: { DropdownMenu: true },
    },
  });
  return { wrapper, updates };
};

const type = async (wrapper, value) => {
  await wrapper.find('input').setValue(value);
  await flushPromises();
};

describe('PhoneNumberInput', () => {
  it.each([
    ['11 98765-4321', '+5511987654321'],
    ['(11) 98765-4321', '+5511987654321'],
    ['11987654321', '+5511987654321'],
    ['5511987654321', '+5511987654321'],
  ])('accepts %s and sends E.164', async (typed, expected) => {
    const { wrapper, updates } = mountInput();

    await type(wrapper, typed);

    expect(updates.at(-1)).toBe(expected);
    expect(wrapper.text()).not.toContain('PHONE_INPUT.ERROR');
  });

  it('keeps what was typed on screen instead of reformatting it', async () => {
    const { wrapper } = mountInput();

    await type(wrapper, '11 98765-4321');

    expect(wrapper.find('input').element.value).toBe('11 98765-4321');
  });

  it('sends a number without area code as typed for the server to complete', async () => {
    const { wrapper, updates } = mountInput();

    await type(wrapper, '98765-4321');

    expect(updates.at(-1)).toBe('98765-4321');
  });

  it('refuses letters', async () => {
    const { wrapper, updates } = mountInput();

    await type(wrapper, '11 9876a-4321');

    expect(updates).toEqual([]);
    expect(wrapper.text()).toContain('PHONE_INPUT.ERROR');
  });

  it('shows a stored number without the dial code and keeps it unchanged', async () => {
    const { wrapper, updates } = mountInput('+5511987654321');
    await flushPromises();

    expect(wrapper.find('input').element.value).toBe('11987654321');
    expect(updates.every(value => value === '+5511987654321')).toBe(true);
  });
});

describe('PhoneNumberInput server error', () => {
  it('shows the message from the server under the field', () => {
    const wrapper = mount(PhoneNumberInput, {
      props: { modelValue: '98765-4321', serverError: 'Falta o DDD.' },
      global: {
        directives: { onClickaway: {} },
        stubs: { DropdownMenu: true },
      },
    });

    expect(wrapper.find('[role="alert"]').text()).toBe('Falta o DDD.');
  });
});
