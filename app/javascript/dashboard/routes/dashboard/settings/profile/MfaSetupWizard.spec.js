import { shallowMount } from '@vue/test-utils';
import MfaSetupWizard from './MfaSetupWizard.vue';

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));

const ButtonStub = {
  name: 'Button',
  props: ['label'],
  emits: ['click'],
  template: '<button @click="$emit(\'click\')">{{ label }}</button>',
};

const mountWizard = backupCodes =>
  shallowMount(MfaSetupWizard, {
    props: {
      showSetup: true,
      mfaEnabled: false,
      provisioningUri: '',
      secretKey: '',
      backupCodes,
    },
    global: {
      mocks: { $t: key => key },
      stubs: { Button: ButtonStub },
    },
  });

describe('MfaSetupWizard', () => {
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
    const wrapper = mountWizard([]);
    await wrapper.setProps({ backupCodes: ['AAAA1111', 'BBBB2222'] });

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
