import { mount } from '@vue/test-utils';
import LoginBackground from './LoginBackground.vue';

const createWebglStub = () => ({
  VERTEX_SHADER: 1,
  FRAGMENT_SHADER: 2,
  COMPILE_STATUS: 3,
  LINK_STATUS: 4,
  ARRAY_BUFFER: 5,
  STATIC_DRAW: 6,
  TRIANGLES: 7,
  FLOAT: 8,
  createShader: vi.fn(() => ({})),
  shaderSource: vi.fn(),
  compileShader: vi.fn(),
  getShaderParameter: vi.fn(() => true),
  getShaderInfoLog: vi.fn(() => ''),
  deleteShader: vi.fn(),
  createProgram: vi.fn(() => ({})),
  attachShader: vi.fn(),
  linkProgram: vi.fn(),
  getProgramParameter: vi.fn(() => true),
  getProgramInfoLog: vi.fn(() => ''),
  useProgram: vi.fn(),
  createBuffer: vi.fn(() => ({})),
  bindBuffer: vi.fn(),
  bufferData: vi.fn(),
  getAttribLocation: vi.fn(() => 0),
  enableVertexAttribArray: vi.fn(),
  vertexAttribPointer: vi.fn(),
  getUniformLocation: vi.fn(() => ({})),
  uniform1f: vi.fn(),
  uniform2f: vi.fn(),
  uniform3f: vi.fn(),
  viewport: vi.fn(),
  drawArrays: vi.fn(),
  deleteBuffer: vi.fn(),
  deleteProgram: vi.fn(),
});

const stubContext = webgl => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    type => (type === 'webgl' ? webgl : null)
  );
};

const stubReducedMotion = matches => {
  window.matchMedia = vi.fn(query => ({
    matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
};

describe('LoginBackground', () => {
  let rafSpy;
  let cafSpy;

  beforeEach(() => {
    rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(7);
    cafSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the canvas used by the WebGL background', () => {
    stubReducedMotion(true);
    stubContext(createWebglStub());

    const wrapper = mount(LoginBackground);

    expect(wrapper.find('canvas').exists()).toBe(true);
    wrapper.unmount();
  });

  it('animates the arc and releases the frame loop on unmount', () => {
    stubReducedMotion(false);
    const webgl = createWebglStub();
    stubContext(webgl);

    const wrapper = mount(LoginBackground);

    expect(rafSpy).toHaveBeenCalled();

    wrapper.unmount();

    expect(cafSpy).toHaveBeenCalledWith(7);
    expect(window.removeEventListener).toBeDefined();
    expect(webgl.deleteProgram).toHaveBeenCalled();
  });

  it('draws a single static frame when reduced motion is requested', () => {
    stubReducedMotion(true);
    const webgl = createWebglStub();
    stubContext(webgl);

    const wrapper = mount(LoginBackground);

    expect(webgl.drawArrays).toHaveBeenCalledTimes(1);
    expect(rafSpy).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('keeps the wallpaper fallback when WebGL is unavailable', () => {
    stubReducedMotion(false);
    stubContext(null);

    const wrapper = mount(LoginBackground);

    expect(wrapper.find('canvas').exists()).toBe(true);
    expect(rafSpy).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
