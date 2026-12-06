import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import BaseActionCableConnector from 'shared/helpers/BaseActionCableConnector';
import NetworkNotification from '../NetworkNotification.vue';

const setHidden = hidden => {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
};

const setOnline = online => {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => online,
  });
};

const mountNotification = () =>
  mount(NetworkNotification, {
    global: {
      stubs: { transition: true, 'fluent-icon': true },
    },
  });

const emit = async (event, payload) => {
  emitter.emit(event, payload);
  await nextTick();
};

const dropCable = async () => {
  BaseActionCableConnector.isDisconnected = true;
  await emit(BUS_EVENTS.WEBSOCKET_DISCONNECT);
};

const raiseCable = async () => {
  BaseActionCableConnector.isDisconnected = false;
  await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: false });
};

describe('NetworkNotification', () => {
  let wrapper;

  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false);
    setOnline(true);
    BaseActionCableConnector.isDisconnected = false;
    BaseActionCableConnector.activeConnector = null;
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    BaseActionCableConnector.isDisconnected = false;
    BaseActionCableConnector.activeConnector = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const bannerIsVisible = () => {
    const banner = wrapper.find('.fixed');
    // v-show hides the banner with an inline display: none.
    return banner.exists() && banner.element.style.display !== 'none';
  };

  const waitForCheck = async () => {
    vi.advanceTimersByTime(500);
    await nextTick();
  };

  it('shows the full banner cycle for a drop the user saw', async () => {
    wrapper = mountNotification();

    await dropCable();
    // The banner waits for the repair window before reporting the drop.
    expect(bannerIsVisible()).toBe(false);
    await waitForCheck();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    await raiseCable();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECTING');

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');

    vi.advanceTimersByTime(2001);
    await nextTick();
    expect(bannerIsVisible()).toBe(false);
  });

  it('reports a visible offline state at once', async () => {
    wrapper = mountNotification();

    window.dispatchEvent(new Event('offline'));
    await nextTick();

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    expect(wrapper.findAll('button')).toHaveLength(2);
  });

  it('waits 500 ms before reporting an online return with a dead socket', async () => {
    BaseActionCableConnector.isDisconnected = true;
    wrapper = mountNotification();

    window.dispatchEvent(new Event('online'));
    await nextTick();
    expect(bannerIsVisible()).toBe(false);

    await waitForCheck();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
  });

  it('stays silent when the repair finishes before the check', async () => {
    BaseActionCableConnector.isDisconnected = true;
    wrapper = mountNotification();

    window.dispatchEvent(new Event('online'));
    await nextTick();

    BaseActionCableConnector.isDisconnected = false;
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: true });
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);

    await waitForCheck();
    expect(bannerIsVisible()).toBe(false);
  });

  it('checks the cable again when the window returns', async () => {
    wrapper = mountNotification();

    setHidden(true);
    BaseActionCableConnector.isDisconnected = true;
    document.dispatchEvent(new Event('visibilitychange'));

    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitForCheck();

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    expect(wrapper.findAll('button')).toHaveLength(2);
  });

  it('reports a window that returns offline at once', async () => {
    wrapper = mountNotification();

    setHidden(true);
    setOnline(false);
    window.dispatchEvent(new Event('offline'));

    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
  });

  it('turns a returned outage into the success banner when the cable reconnects', async () => {
    wrapper = mountNotification();

    setHidden(true);
    BaseActionCableConnector.isDisconnected = true;
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitForCheck();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    await raiseCable();
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');
  });

  it('keeps Disconnected while the socket stays down', async () => {
    wrapper = mountNotification();

    await dropCable();
    await waitForCheck();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    await raiseCable();
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');
  });

  it('does not queue a banner for offline/online events while hidden', async () => {
    wrapper = mountNotification();

    setHidden(true);
    BaseActionCableConnector.isDisconnected = true;
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    await nextTick();

    setHidden(false);
    BaseActionCableConnector.isDisconnected = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();

    expect(bannerIsVisible()).toBe(false);
  });

  it('does not stack timers or banners on repeated events', async () => {
    BaseActionCableConnector.isDisconnected = true;
    wrapper = mountNotification();

    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('focus'));
    BaseActionCableConnector.isDisconnected = false;
    BaseActionCableConnector.isDisconnected = true;
    await emit(BUS_EVENTS.WEBSOCKET_DISCONNECT);
    await waitForCheck();

    expect(wrapper.findAll('.fixed')).toHaveLength(1);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
  });

  it('does not paint a silent repair even after a visible outage', async () => {
    wrapper = mountNotification();

    await dropCable();
    await waitForCheck();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: true });
    expect(wrapper.text()).not.toContain('NETWORK.NOTIFICATION.RECONNECTING');

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).not.toContain(
      'NETWORK.NOTIFICATION.RECONNECT_SUCCESS'
    );
    expect(bannerIsVisible()).toBe(false);
  });

  it('ends the silent repair after one recheck and reports a real outage', async () => {
    BaseActionCableConnector.activeConnector = {
      silentRepair: true,
      consumer: { connection: { isOpen: () => false } },
      subscription: {},
    };
    BaseActionCableConnector.isDisconnected = true;
    wrapper = mountNotification();

    window.dispatchEvent(new Event('focus'));
    await nextTick();
    await waitForCheck();
    expect(bannerIsVisible()).toBe(false);

    vi.advanceTimersByTime(3000);
    await nextTick();

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    // Refresh + close: the user has a way out of the outage.
    expect(wrapper.findAll('button')).toHaveLength(2);
  });

  it('does not stack timers on repeated focus while a silent repair runs', async () => {
    BaseActionCableConnector.activeConnector = { silentRepair: true };
    wrapper = mountNotification();
    const timersAfterMount = vi.getTimerCount();

    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
    await nextTick();

    expect(vi.getTimerCount()).toBe(timersAfterMount);
  });
});
