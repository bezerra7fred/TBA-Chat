import { mount } from '@vue/test-utils';
import LoginBackground from './LoginBackground.vue';

const createPath2D = () => ({ moveTo() {}, lineTo() {}, arc() {} });

const createContextStub = () => ({
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
});

const stubContext = context => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    type => (type === '2d' ? context : null)
  );
};

const stubRect = () => {
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect'
  ).mockReturnValue({
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
  });
};

const stubMotion = matches => {
  const query = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  };
  window.matchMedia = vi.fn(() => query);
  return query;
};

const dispatchPointer = (type, x = 400, y = 300) => {
  window.dispatchEvent(
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true })
  );
};

describe('LoginBackground (Liquid Grid)', () => {
  let rafSpy;
  let cafSpy;

  beforeEach(() => {
    global.Path2D = function Path2D() {
      return createPath2D();
    };
    global.ResizeObserver = function ResizeObserver() {
      return { observe() {}, disconnect() {} };
    };
    rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(11);
    cafSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation(() => {});
    stubRect();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the aria-hidden canvas over the login', () => {
    stubMotion(true);
    stubContext(createContextStub());

    const wrapper = mount(LoginBackground);

    expect(wrapper.classes()).toContain('login-background');
    expect(wrapper.attributes('aria-hidden')).toBe('true');
    expect(wrapper.find('canvas').exists()).toBe(true);
    wrapper.unmount();
  });

  it('draws one static frame and keeps the loop off with reduced motion', () => {
    stubMotion(true);
    const context = createContextStub();
    stubContext(context);

    const wrapper = mount(LoginBackground);

    expect(context.fillRect).toHaveBeenCalled();
    dispatchPointer('mousemove');
    expect(rafSpy).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('starts the loop only on interaction and releases it on unmount', () => {
    stubMotion(false);
    stubContext(createContextStub());
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const wrapper = mount(LoginBackground);

    expect(rafSpy).not.toHaveBeenCalled();

    dispatchPointer('mousemove');
    expect(rafSpy).toHaveBeenCalled();

    wrapper.unmount();

    expect(cafSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('click', expect.any(Function));
  });

  it('pauses the loop while the tab is hidden', () => {
    stubMotion(false);
    stubContext(createContextStub());
    const wrapper = mount(LoginBackground);
    dispatchPointer('mousemove');
    cafSpy.mockClear();

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(cafSpy).toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: false,
    });
    wrapper.unmount();
  });

  it('renders without a 2D context and does not start the loop', () => {
    stubMotion(false);
    stubContext(null);

    const wrapper = mount(LoginBackground);

    expect(wrapper.find('canvas').exists()).toBe(true);
    expect(rafSpy).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
