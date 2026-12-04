<script setup>
/**
 * Full-screen "Predictive Arc" background for the login screen.
 *
 * Shader and render loop adapted from Originkit "Predictive Arc 2"
 * (originkit-predictive-arc-02.source.tsx); the React/Framer wrapper was
 * dropped and only the WebGL part was ported to Vue.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { THEME_CHANGE_EVENT, THEME } from 'dashboard/helper/themeHelper';

const MAX_DPR = 2;
const PTR_RATE = 6;
const CLOCK_MOD = 6283;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// Both palettes come from the TBA tokens: the light one uses the page
// background, the border color and the link blue, dimmed so the card keeps its
// contrast.
const THEME_PALETTES = {
  [THEME.DARK]: {
    background: '#02040A',
    base: '#0B2A5E',
    accent: '#3FA9FF',
    highlight: '#E8F6FF',
    intensity: 1,
  },
  [THEME.LIGHT]: {
    background: '#F0F3F8',
    base: '#D0D9E5',
    accent: '#205FA8',
    highlight: '#8FB8E0',
    intensity: 0.55,
  },
};

const VERT_SRC = `
attribute vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAG_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2  uRes;
uniform float uTime, uDpr, uCell, uDot, uHover;
uniform vec2  uPtr;
uniform float uA, uB, uC, uD;
uniform vec3  uBg, uBase, uAccent, uHigh;

void main(){
  float cs = max(uCell, 2.0);
  vec2 ci = floor(gl_FragCoord.xy / cs);
  vec2 cc = (ci + 0.5) * cs;

  float x = cc.x / uDpr;
  float y = (uRes.y - cc.y) / uDpr;
  float w = uRes.x / uDpr;
  float h = uRes.y / uDpr;
  float t = uTime;

  float i = 0.0;
  float R = w * uB;
  float rot = -clamp((uPtr.x - w * 0.5) / w, -0.5, 0.5) * 0.9 * uHover;
  vec2 c = vec2(w * 0.5, h * (1.0 - uA) + R);
  vec2 q = vec2(x, y) - c;
  float cr = cos(rot);
  float sr = sin(rot);
  q = vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
  float r = length(q);
  float dist = r - R;
  float normX = q.x / (w * 0.75);
  float th = (140.0 + (1.0 - min(abs(normX), 1.0)) * 80.0) * uC;
  float thS = dist > 0.0 ? th : th * 0.45;
  float ad = abs(dist);
  if (ad < thS && q.y < 0.0) {
    i = 1.0 - ad / thS;
    float waveX = sin(x * 0.015 + t);
    float waveR = cos(r * 0.02 - t * 1.6);
    i = i * 0.7 + waveX * waveR * 0.3 * i;
    i *= max(0.0, 1.0 - pow(min(abs(normX), 1.0), uD));
  }

  vec3 col = uBg;
  if (i > 0.02) {
    float side = uDot * i * uDpr;
    vec2 d = abs(gl_FragCoord.xy - cc);
    float cov = 1.0 - smoothstep(side * 0.5 - 1.0, side * 0.5 + 1.0, max(d.x, d.y));

    vec3 ink = mix(uBase, uAccent, clamp(pow(i, 1.1), 0.0, 1.0));
    ink = mix(ink, uHigh, smoothstep(0.72, 1.0, i));
    col = mix(uBg, ink, cov * clamp(i * 1.6, 0.0, 1.0));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const canvasRef = ref(null);

let teardown = () => {};

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function hexToRgb(hex) {
  const red = parseInt(hex.slice(1, 3), 16) / 255;
  const green = parseInt(hex.slice(3, 5), 16) / 255;
  const blue = parseInt(hex.slice(5, 7), 16) / 255;
  return [red, green, blue];
}

onMounted(() => {
  const canvas = canvasRef.value;
  if (!canvas) return;

  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
  });
  // No WebGL: keep the CSS wallpaper fallback from the component styles.
  if (!gl) return;

  let vertexShader = null;
  let fragmentShader = null;
  let program = null;
  let buffer = null;

  // Release whatever was created so far. Used both by the normal teardown and
  // by init failures.
  const releaseGlResources = () => {
    if (buffer) {
      gl.deleteBuffer(buffer);
      buffer = null;
    }
    if (program) {
      gl.deleteProgram(program);
      program = null;
    }
    if (vertexShader) {
      gl.deleteShader(vertexShader);
      vertexShader = null;
    }
    if (fragmentShader) {
      gl.deleteShader(fragmentShader);
      fragmentShader = null;
    }
  };

  // Init failed after the context existed: a canvas with alpha:false would sit
  // black on top of the wallpaper. Hide it so the CSS fallback shows through.
  const abandon = () => {
    releaseGlResources();
    canvas.classList.add('login-background__canvas--hidden');
    teardown = () => {};
  };

  vertexShader = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
  if (!vertexShader) {
    abandon();
    return;
  }
  fragmentShader = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!fragmentShader) {
    abandon();
    return;
  }

  program = gl.createProgram();
  if (!program) {
    abandon();
    return;
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    abandon();
    return;
  }
  gl.useProgram(program);

  buffer = gl.createBuffer();
  if (!buffer) {
    abandon();
    return;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW
  );
  const position = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const locations = {};
  const uniform = name => {
    if (!(name in locations))
      locations[name] = gl.getUniformLocation(program, name);
    return locations[name];
  };

  // Resolved once per theme change instead of per frame.
  const currentTheme = () =>
    document.documentElement.classList.contains(THEME.DARK)
      ? THEME.DARK
      : THEME.LIGHT;

  let paletteTheme = null;
  let palette = null;
  const currentPalette = () => {
    const theme = currentTheme();
    if (theme !== paletteTheme) {
      paletteTheme = theme;
      const source = THEME_PALETTES[theme];
      palette = {
        bg: hexToRgb(source.background),
        base: hexToRgb(source.base),
        accent: hexToRgb(source.accent),
        high: hexToRgb(source.highlight),
        intensity: source.intensity,
      };
    }
    return palette;
  };

  const pointer = { tx: 0.5, ty: 0.5, x: 0.5, y: 0.5 };
  let clock = 0;
  let last = 0;
  let frameId = 0;
  let running = false;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    return { dpr, width, height };
  };

  const draw = () => {
    const { dpr, width, height } = resize();
    const cssWidth = width / dpr;
    const cssHeight = height / dpr;
    const pitch = Math.min(cssWidth, cssHeight) / 40;

    gl.uniform2f(uniform('uRes'), width, height);
    gl.uniform1f(uniform('uTime'), clock);
    gl.uniform1f(uniform('uDpr'), dpr);
    gl.uniform1f(uniform('uCell'), Math.max(2, pitch * dpr));
    gl.uniform1f(uniform('uDot'), pitch * 1.2);
    gl.uniform1f(uniform('uA'), 0.45);
    gl.uniform1f(uniform('uB'), 0.9);
    gl.uniform1f(uniform('uC'), 1);
    gl.uniform1f(uniform('uD'), 2.5);
    const activePalette = currentPalette();
    gl.uniform1f(uniform('uHover'), activePalette.intensity);
    gl.uniform2f(uniform('uPtr'), pointer.x * cssWidth, pointer.y * cssHeight);
    gl.uniform3f(
      uniform('uBg'),
      activePalette.bg[0],
      activePalette.bg[1],
      activePalette.bg[2]
    );
    gl.uniform3f(
      uniform('uBase'),
      activePalette.base[0],
      activePalette.base[1],
      activePalette.base[2]
    );
    gl.uniform3f(
      uniform('uAccent'),
      activePalette.accent[0],
      activePalette.accent[1],
      activePalette.accent[2]
    );
    gl.uniform3f(
      uniform('uHigh'),
      activePalette.high[0],
      activePalette.high[1],
      activePalette.high[2]
    );

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = now => {
    const delta = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    clock = (clock + delta * 0.9) % CLOCK_MOD;

    const easing = 1 - Math.exp(-delta * PTR_RATE);
    pointer.x += (pointer.tx - pointer.x) * easing;
    pointer.y += (pointer.ty - pointer.y) * easing;

    draw();
    frameId = requestAnimationFrame(tick);
  };

  const start = () => {
    if (running) return;
    running = true;
    last = 0;
    frameId = requestAnimationFrame(tick);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(frameId);
  };

  const trackPointer = event => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointer.tx = clamp01((event.clientX - rect.left) / rect.width);
    pointer.ty = clamp01((event.clientY - rect.top) / rect.height);
  };

  const resetPointer = () => {
    pointer.tx = 0.5;
    pointer.ty = 0.5;
  };

  let pointerTracking = false;

  const enablePointerTracking = () => {
    if (pointerTracking) return;
    pointerTracking = true;
    window.addEventListener('pointermove', trackPointer, { passive: true });
    document.documentElement.addEventListener('pointerleave', resetPointer);
  };

  const disablePointerTracking = () => {
    if (!pointerTracking) return;
    pointerTracking = false;
    window.removeEventListener('pointermove', trackPointer);
    document.documentElement.removeEventListener('pointerleave', resetPointer);
  };

  const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);

  const applyMotionPreference = () => {
    if (motionQuery.matches) {
      stop();
      disablePointerTracking();
      resetPointer();
      pointer.x = pointer.tx;
      pointer.y = pointer.ty;
      draw();
    } else {
      enablePointerTracking();
      start();
    }
  };

  const onResize = () => {
    if (!running) draw();
  };

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(canvas);
  } else {
    window.addEventListener('resize', onResize);
  }

  if (!motionQuery.matches) {
    enablePointerTracking();
    start();
  } else {
    draw();
  }

  if (motionQuery.addEventListener) {
    motionQuery.addEventListener('change', applyMotionPreference);
  } else if (motionQuery.addListener) {
    motionQuery.addListener(applyMotionPreference);
  }

  // Redraw the static frame when the theme changes; the running loop picks the
  // new palette up on its next frame by itself.
  const onThemeChange = () => {
    if (!running) draw();
  };
  window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);

  teardown = () => {
    stop();
    disablePointerTracking();
    window.removeEventListener('resize', onResize);
    window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
    if (resizeObserver) resizeObserver.disconnect();
    if (motionQuery.removeEventListener) {
      motionQuery.removeEventListener('change', applyMotionPreference);
    } else if (motionQuery.removeListener) {
      motionQuery.removeListener(applyMotionPreference);
    }
    releaseGlResources();
  };
});

onBeforeUnmount(() => teardown());
</script>

<template>
  <div class="login-background" aria-hidden="true">
    <canvas ref="canvasRef" class="login-background__canvas" />
  </div>
</template>

<style scoped>
.login-background {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
  background-color: #f0f3f8;
  background-image: linear-gradient(
    180deg,
    rgba(240, 243, 248, 0.82),
    rgba(240, 243, 248, 0.62)
  );
  background-position: center;
  background-repeat: no-repeat;
  background-size: cover;
}

/* The photographic wallpaper belongs to the dark identity; the light theme
   keeps the flat token background behind the canvas. */
.dark .login-background {
  background-color: #02040a;
  background-image: linear-gradient(
      180deg,
      rgba(2, 4, 10, 0.82),
      rgba(2, 4, 10, 0.62)
    ),
    url('/brand-assets/background-wallpaper.webp');
}

.login-background__canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* Init failed after the WebGL context existed: let the wallpaper fallback show. */
.login-background__canvas--hidden {
  display: none;
}
</style>
