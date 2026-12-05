import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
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

const mountNotification = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'home', component: { template: '<div />' } }],
  });
  await router.push('/');
  await router.isReady();

  return mount(NetworkNotification, {
    global: {
      plugins: [router],
      stubs: { transition: true, 'fluent-icon': true },
    },
  });
};

const emit = async (event, payload) => {
  emitter.emit(event, payload);
  await nextTick();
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

  const flushTransition = async () => {
    await nextTick();
  };

  it('shows the full banner cycle for a drop the user saw', async () => {
    wrapper = await mountNotification();

    await emit(BUS_EVENTS.WEBSOCKET_DISCONNECT);
    expect(bannerIsVisible()).toBe(true);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: false });
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECTING');

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');

    vi.advanceTimersByTime(2001);
    await flushTransition();
    expect(bannerIsVisible()).toBe(false);
  });

  it('keeps the screen silent for a reconnect the user did not see', async () => {
    wrapper = await mountNotification();

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: true });
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);

    expect(bannerIsVisible()).toBe(false);
  });

  it('clears a leftover banner when a silent reconnect completes', async () => {
    wrapper = await mountNotification();

    // Defence: even if a stale disconnect reached the UI while hidden, the
    // silent repair must not keep the banner around.
    await emit(BUS_EVENTS.WEBSOCKET_DISCONNECT);
    expect(bannerIsVisible()).toBe(true);

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: true });
    await flushTransition();
    expect(bannerIsVisible()).toBe(false);

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(bannerIsVisible()).toBe(false);
    expect(wrapper.text()).not.toContain(
      'NETWORK.NOTIFICATION.RECONNECT_SUCCESS'
    );
  });

  it('does not queue a banner for offline/online events while hidden', async () => {
    wrapper = await mountNotification();

    setHidden(true);
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    await nextTick();

    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();

    expect(bannerIsVisible()).toBe(false);
  });

  it('keeps Disconnected with the refresh action while the socket stays down', async () => {
    wrapper = await mountNotification();

    await emit(BUS_EVENTS.WEBSOCKET_DISCONNECT);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    expect(wrapper.findAll('button')).toHaveLength(2);

    // A visibility catch-up finishing while still disconnected must not fake
    // a recovery.
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    expect(wrapper.text()).not.toContain(
      'NETWORK.NOTIFICATION.RECONNECT_SUCCESS'
    );

    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: false });
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');
    expect(wrapper.findAll('button')).toHaveLength(1);
  });

  it('ignores an online event when no outage was shown', async () => {
    wrapper = await mountNotification();

    window.dispatchEvent(new Event('online'));
    await nextTick();

    expect(bannerIsVisible()).toBe(false);
    expect(wrapper.text()).not.toContain(
      'NETWORK.NOTIFICATION.RECONNECT_SUCCESS'
    );
  });

  it('shows the success banner when a visible offline state recovers', async () => {
    wrapper = await mountNotification();

    window.dispatchEvent(new Event('offline'));
    await nextTick();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    window.dispatchEvent(new Event('online'));
    await nextTick();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');
  });

  it('shows Disconnected when the window returns with the socket down', async () => {
    wrapper = await mountNotification();

    setHidden(true);
    // The socket died while hidden; its `disconnected` was swallowed.
    BaseActionCableConnector.isDisconnected = true;
    document.dispatchEvent(new Event('visibilitychange'));

    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(501);
    await nextTick();

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    expect(wrapper.findAll('button')).toHaveLength(2);
  });

  it('shows Disconnected at once when the window returns offline', async () => {
    wrapper = await mountNotification();

    setHidden(true);
    setOnline(false);
    window.dispatchEvent(new Event('offline'));

    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(0);
    await nextTick();

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');
    expect(wrapper.findAll('button')).toHaveLength(2);
  });

  it('stays silent when the repair finishes before the return check', async () => {
    wrapper = await mountNotification();

    setHidden(true);
    BaseActionCableConnector.isDisconnected = true;
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));

    BaseActionCableConnector.isDisconnected = false;
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: true });
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);

    vi.advanceTimersByTime(501);
    await nextTick();

    expect(bannerIsVisible()).toBe(false);
  });

  it('shows the success banner when the returned outage repairs later', async () => {
    wrapper = await mountNotification();

    setHidden(true);
    BaseActionCableConnector.isDisconnected = true;
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(501);
    await nextTick();
    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.OFFLINE');

    BaseActionCableConnector.isDisconnected = false;
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT, { silent: true });
    await emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);

    expect(wrapper.text()).toContain('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');
  });
});
