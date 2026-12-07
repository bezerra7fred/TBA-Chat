import { defineComponent, h } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import { DuplicateContactException } from 'shared/helpers/CustomErrors';
import CreateNewContactDialog from '../CreateNewContactDialog.vue';
import ContactDetails from '../../Pages/ContactDetails.vue';

const store = vi.hoisted(() => ({ dispatch: vi.fn(), getters: {} }));
const useAlert = vi.hoisted(() => vi.fn());

vi.mock('dashboard/composables/store', async () => {
  const { computed } = await import('vue');
  return {
    useStore: () => store,
    useMapGetter: () => computed(() => ({})),
  };
});
vi.mock('dashboard/composables', () => ({ useAlert }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));
vi.mock('dashboard/composables/useAccount', async () => {
  const { ref } = await import('vue');
  return {
    useAccount: () => ({
      currentAccount: ref({ id: 1 }),
      isCloudFeatureEnabled: () => false,
    }),
  };
});
vi.mock('shared/components/PhoneInput/helper', () => ({
  getActiveCountryCode: () => 'BR',
  getActiveDialCode: () => '+55',
}));
vi.mock('shared/composables/useExactTimestamp', () => ({
  useExactTimestamp: () => () => '',
}));

const DialogStub = defineComponent({
  name: 'DialogStub',
  setup(_, { slots, expose }) {
    expose({ open: () => {}, close: () => {} });
    return () => h('div', [slots.default?.(), slots.footer?.()]);
  },
});

const SlotStub = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.());
  },
});

const global = {
  directives: { onClickaway: {} },
  mocks: { $t: key => key },
  stubs: {
    Dialog: DialogStub,
    ComboBox: true,
    DropdownMenu: true,
    Avatar: true,
    ContactLabels: true,
    ConfirmContactDeleteDialog: true,
    Policy: SlotStub,
  },
};

const phoneRejection = () => {
  const error = new DuplicateContactException(['phone_number']);
  error.message = 'Phone number is invalid. Type the area code and number';
  return error;
};

const typePhone = async (wrapper, value) => {
  await wrapper.find('input[type="tel"]').setValue(value);
  await flushPromises();
};

describe('phone number refused by the API', () => {
  beforeEach(() => {
    store.dispatch.mockReset();
    useAlert.mockReset();
  });

  it('shows the missing DDD message under the field when creating a contact', async () => {
    const wrapper = mount(CreateNewContactDialog, { global });
    await typePhone(wrapper, '98765-4321');

    wrapper.vm.onError(phoneRejection());
    await flushPromises();

    expect(wrapper.find('[role="alert"]').text()).toBe(
      'PHONE_INPUT.MISSING_AREA_CODE'
    );
    expect(wrapper.find('input[type="tel"]').element.value).toBe('98765-4321');
    expect(useAlert).not.toHaveBeenCalled();

    await typePhone(wrapper, '11 98765-4321');
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('keeps the email duplicate toast and the generic error for other failures', async () => {
    const wrapper = mount(CreateNewContactDialog, { global });

    wrapper.vm.onError(new DuplicateContactException(['email']));
    wrapper.vm.onError(new Error('boom'));
    await flushPromises();

    expect(useAlert.mock.calls.map(([message]) => message)).toEqual([
      'CONTACTS_LAYOUT.HEADER.ACTIONS.CONTACT_CREATION.EMAIL_ADDRESS_DUPLICATE',
      'CONTACTS_LAYOUT.HEADER.ACTIONS.CONTACT_CREATION.ERROR_MESSAGE',
    ]);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('shows the missing DDD message under the field when editing a contact', async () => {
    store.dispatch.mockImplementation(action =>
      action === 'contacts/update'
        ? Promise.reject(phoneRejection())
        : Promise.resolve()
    );
    const wrapper = mount(ContactDetails, {
      props: {
        selectedContact: {
          id: 7,
          name: 'Maria Silva',
          phoneNumber: '+5511987654321',
          additionalAttributes: {},
        },
      },
      global,
    });
    await flushPromises();
    await typePhone(wrapper, '98765-4321');

    const updateButton = wrapper
      .findAll('button')
      .find(button =>
        button
          .text()
          .includes('CONTACTS_LAYOUT.CARD.EDIT_DETAILS_FORM.UPDATE_BUTTON')
      );
    await updateButton.trigger('click');
    await flushPromises();

    expect(store.dispatch).toHaveBeenCalledWith(
      'contacts/update',
      expect.objectContaining({ phoneNumber: '98765-4321' })
    );
    expect(wrapper.find('[role="alert"]').text()).toBe(
      'PHONE_INPUT.MISSING_AREA_CODE'
    );
    expect(useAlert).toHaveBeenCalledWith('PHONE_INPUT.MISSING_AREA_CODE');
    expect(wrapper.find('input[type="tel"]').element.value).toBe('98765-4321');
  });
});
