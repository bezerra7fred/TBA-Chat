import fs from 'fs';
import path from 'path';

// Loads the real public/sw.js file with a fake service worker global, so the
// push handler is exercised without a browser.
const swPath = path.resolve(__dirname, '../../../../../public/sw.js');
const swSource = fs.readFileSync(swPath, 'utf8');

const loadServiceWorker = ({ windowClients = [], showNotification } = {}) => {
  const listeners = {};
  const fakeSelf = {
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
    registration: {
      showNotification: showNotification || vi.fn().mockResolvedValue(),
    },
    location: { origin: 'https://app.tba.test' },
  };
  const fakeClients = {
    matchAll: vi.fn().mockResolvedValue(windowClients),
    openWindow: vi.fn(),
  };

  // eslint-disable-next-line no-new-func
  new Function('self', 'clients', swSource)(fakeSelf, fakeClients);

  return {
    listeners,
    clients: fakeClients,
    registration: fakeSelf.registration,
  };
};

const pushEvent = payload => ({
  data: { json: () => payload, text: () => JSON.stringify(payload) },
  waitUntil: promise => promise,
});

const payload = () => ({
  type: 'message_sync',
  title: 'Maria',
  body: 'Ola',
  tag: 'tba-message-7',
  url: 'https://app.tba.test/app/accounts/1/conversations/12',
  conversation_id: 12,
  message_id: 7,
  data: { conversation_id: 12, message: { id: 7 } },
});

const client = ({ url, visible = true, focused = true } = {}) => ({
  url: url || 'https://app.tba.test/app/accounts/1/conversations/12',
  visibilityState: visible ? 'visible' : 'hidden',
  focused,
  postMessage: vi.fn(),
});

describe('public/sw.js push handling', () => {
  it('forwards the payload to every open page', async () => {
    const appClient = client({ visible: false, focused: false });
    const { listeners } = loadServiceWorker({ windowClients: [appClient] });

    await listeners.push(pushEvent(payload()));

    expect(appClient.postMessage).toHaveBeenCalledWith({
      type: 'MESSAGE_SYNC',
      payload: payload(),
    });
  });

  it('shows the native notification while the tab is hidden', async () => {
    const showNotification = vi.fn().mockResolvedValue();
    const hiddenClient = client({ visible: false, focused: false });
    const { listeners } = loadServiceWorker({
      windowClients: [hiddenClient],
      showNotification,
    });

    await listeners.push(pushEvent(payload()));

    expect(showNotification).toHaveBeenCalledWith(
      'Maria',
      expect.objectContaining({
        body: 'Ola',
        tag: 'tba-message-7',
        data: expect.objectContaining({ conversationId: 12, messageId: 7 }),
      })
    );
  });

  it('does not repeat the banner when the conversation is open and visible', async () => {
    const showNotification = vi.fn().mockResolvedValue();
    const visibleClient = client();
    const { listeners } = loadServiceWorker({
      windowClients: [visibleClient],
      showNotification,
    });

    await listeners.push(pushEvent(payload()));

    expect(visibleClient.postMessage).toHaveBeenCalled();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('still shows the banner when another conversation is open', async () => {
    const showNotification = vi.fn().mockResolvedValue();
    const otherConversation = client({
      url: 'https://app.tba.test/app/accounts/1/conversations/99',
    });
    const { listeners } = loadServiceWorker({
      windowClients: [otherConversation],
      showNotification,
    });

    await listeners.push(pushEvent(payload()));

    expect(showNotification).toHaveBeenCalled();
  });

  it('ignores an empty push', async () => {
    const showNotification = vi.fn().mockResolvedValue();
    const { listeners } = loadServiceWorker({ showNotification });

    await listeners.push({ data: null, waitUntil: promise => promise });

    expect(showNotification).not.toHaveBeenCalled();
  });
});
