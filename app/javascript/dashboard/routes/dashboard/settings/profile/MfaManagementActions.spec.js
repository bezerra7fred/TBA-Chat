import { shallowMount } from '@vue/test-utils';
import MfaManagementActions from './MfaManagementActions.vue';

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));

const ButtonStub = {
  name: 'Button',
  props: ['label'],
  emits: ['click'],
  template: '<button @click="$emit(\'click\')">{{ label }}</button>',
};

const DialogStub = {
  name: 'Dialog',
  methods: { open() {}, close() {} },
  template: '<div><slot /></div>',
};

const mountActions = backupCodes =>
  shallowMount(MfaManagementActions, {
    props: { mfaEnabled: true, backupCodes },
    global: {
      mocks: { $t: key => key },
      stubs: { Button: ButtonStub, Dialog: DialogStub },
    },
  });

describe('MfaManagementActions', () => {
  let capturedAnchor;

  beforeEach(() => {
    capturedAnchor = null;
    global.URL.createObjectURL = vi.fn(() => 'blob:tba-chat');
    global.URL.revokeObjectURL = vi.fn();
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(tag => {
      const element = realCreateElement(tag);
      if (tag === 'a') {
        element.click = vi.fn();
        capturedAnchor = element;
      }
      return element;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('downloads backup codes with a TBA file name', async () => {
    const wrapper = mountActions(['AAAA1111', 'BBBB2222']);

    const downloadButton = wrapper
      .findAllComponents(ButtonStub)
      .find(button => button.props('label') === 'MFA_SETTINGS.BACKUP.DOWNLOAD');

    expect(downloadButton).toBeTruthy();
    await downloadButton.trigger('click');

    expect(capturedAnchor).not.toBeNull();
    expect(capturedAnchor.download).toBe('tba-chat-backup-codes.txt');
    expect(capturedAnchor.download).not.toMatch(/chatwoot/i);
  });
});
