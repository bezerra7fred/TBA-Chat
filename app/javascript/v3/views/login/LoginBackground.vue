<script setup>
/* eslint-disable no-plusplus, no-continue -- faithful port of the Originkit loop */
/**
 * Liquid Grid background for the login screen.
 *
 * Faithful port of the Originkit "Liquid Grid" canvas (2D, lines mode) to a
 * Vue single file component: same constants, formulas and preset. On top of
 * the original it follows the app rules: prefers-reduced-motion draws a single
 * static frame, a hidden tab pauses the loop, the loop sleeps when the wave has
 * no energy, and everything is released on unmount.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { THEME, THEME_CHANGE_EVENT } from 'dashboard/helper/themeHelper';

const PRESETS = {
  [THEME.DARK]: {
    background: '#050810',
    lineColor: '#2634494D',
    glowColor: '#205493',
    cellSize: 8,
    radius: 20,
    intensity: 31,
  },
  [THEME.LIGHT]: {
    background: '#F0F3F8',
    lineColor: '#D0D9E5CC',
    glowColor: '#205FA8',
    cellSize: 8,
    radius: 20,
    intensity: 18,
  },
};

const MODE = 'lines';
const LINE_WIDTH = 1;
const DAMPING = 0.97;
const WAVE_HEIGHT = 14;
const STEP = 8;
const MAX_CELLS = 150;
const PAD = 20;
const WAVE_C = Math.SQRT1_2;
const MUR_K = (WAVE_C - 1) / (WAVE_C + 1);
const ABSORB_MAX = 0.6;
const BUCKETS = 4;
const GLOW_FULL = 4;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const parseColor = color => {
  const value = String(color || '').trim();
  const rgba = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgba) return [+rgba[1], +rgba[2], +rgba[3]];

  const hex = value.replace('#', '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map(char => char + char)
          .join('')
      : hex;
  const channel = index => parseInt(full.slice(index, index + 2), 16) || 0;
  return [channel(0), channel(2), channel(4)];
};

const currentTheme = () =>
  document.documentElement.classList.contains(THEME.DARK)
    ? THEME.DARK
    : THEME.LIGHT;

const settingsFor = () => {
  const preset = PRESETS[currentTheme()] || PRESETS[THEME.DARK];
  return {
    mode: MODE,
    background: preset.background,
    lineColor: preset.lineColor,
    glowColor: preset.glowColor,
    cellSize: preset.cellSize,
    lineWidth: LINE_WIDTH / 2,
    radius: preset.radius,
    hoverStrength: (preset.intensity / 100) * 0.6,
    collide: true,
    click: true,
  };
};

const canvasRef = ref(null);

let teardown = () => {};

onMounted(() => {
  const canvas = canvasRef.value;
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rip = {
    cur: new Float32Array(0),
    prev: new Float32Array(0),
    W: 0,
    H: 0,
    rW: 0,
    rH: 0,
    gW: 0,
    gH: 0,
    live: false,
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (rip.W === width && rip.H === height) return;
    rip.W = width;
    rip.H = height;
    const scale = Math.min(1 / 3, MAX_CELLS / Math.max(width, height));
    rip.rW = Math.max(4, Math.floor(width * scale));
    rip.rH = Math.max(4, Math.floor(height * scale));
    rip.gW = rip.rW + PAD * 2;
    rip.gH = rip.rH + PAD * 2;
    rip.cur = new Float32Array(rip.gW * rip.gH);
    rip.prev = new Float32Array(rip.gW * rip.gH);
    rip.live = true;
  };

  const addDrop = (cx, cy, radius, strength, collide) => {
    const { W, H, rW, rH, gW, gH, cur } = rip;
    if (!W || !gW) return;
    const gx = (cx / W) * rW + PAD;
    const gy = (cy / H) * rH + PAD;
    const gr = Math.max(1, radius * (rW / W));
    const loX = collide ? PAD + 1 : 1;
    const loY = collide ? PAD + 1 : 1;
    const hiX = collide ? PAD + rW - 2 : gW - 2;
    const hiY = collide ? PAD + rH - 2 : gH - 2;
    for (
      let y = Math.max(loY, Math.floor(gy - gr));
      y <= Math.min(hiY, Math.ceil(gy + gr));
      y++
    ) {
      for (
        let x = Math.max(loX, Math.floor(gx - gr));
        x <= Math.min(hiX, Math.ceil(gx + gr));
        x++
      ) {
        const d = Math.sqrt((x - gx) ** 2 + (y - gy) ** 2);
        if (d < gr) cur[y * gW + x] += (1 - d / gr) ** 2 * strength;
      }
    }
    rip.live = true;
  };

  const openEdges = () => {
    const { gW, gH, cur, prev } = rip;
    const last = gH - 1;
    const right = gW - 1;

    for (let x = 0; x < gW; x++) {
      const top = x;
      const bottom = last * gW + x;
      cur[top] = prev[gW + x] + MUR_K * (cur[gW + x] - prev[top]);
      cur[bottom] =
        prev[(last - 1) * gW + x] +
        MUR_K * (cur[(last - 1) * gW + x] - prev[bottom]);
    }
    for (let y = 0; y < gH; y++) {
      const left = y * gW;
      const rightIndex = left + right;
      cur[left] = prev[left + 1] + MUR_K * (cur[left + 1] - prev[left]);
      cur[rightIndex] =
        prev[rightIndex - 1] + MUR_K * (cur[rightIndex - 1] - prev[rightIndex]);
    }

    for (let y = 0; y < gH; y++) {
      const dy = Math.min(y, last - y);
      for (let x = 0; x < gW; x++) {
        const d = Math.min(dy, x, right - x);
        if (d >= PAD) {
          if (right - PAD <= x) break;
          x = right - PAD;
          continue;
        }
        const t = 1 - d / PAD;
        const f = 1 - ABSORB_MAX * t * t;
        const i = y * gW + x;
        cur[i] *= f;
        prev[i] *= f;
      }
    }
  };

  const updateRipple = collide => {
    const { gW, rW, rH, cur, prev } = rip;
    const x0 = collide ? PAD + 1 : 1;
    const y0 = collide ? PAD + 1 : 1;
    const x1 = collide ? PAD + rW - 1 : gW - 1;
    const y1 = collide ? PAD + rH - 1 : rip.gH - 1;
    let energy = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * gW + x;
        const v =
          ((cur[(y - 1) * gW + x] +
            cur[(y + 1) * gW + x] +
            cur[y * gW + x - 1] +
            cur[y * gW + x + 1]) *
            0.5 -
            prev[i]) *
          DAMPING;
        prev[i] = v;
        energy += v * v;
        n++;
      }
    }
    rip.cur = prev;
    rip.prev = cur;
    if (!collide) openEdges();
    if (energy < n * 2e-6) {
      rip.live = false;
      rip.cur.fill(0);
      rip.prev.fill(0);
    }
  };

  const sample = (cx, cy) => {
    const { W, rW, gW, gH, cur, H } = rip;
    if (!rW || !W) return 0;
    const gx = (cx / W) * rW + PAD;
    const gy = (cy / H) * rip.rH + PAD;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    if (ix < 0 || ix >= gW - 1 || iy < 0 || iy >= gH - 1) return 0;
    const fx = gx - ix;
    const fy = gy - iy;
    return (
      cur[iy * gW + ix] * (1 - fx) * (1 - fy) +
      cur[iy * gW + ix + 1] * fx * (1 - fy) +
      cur[(iy + 1) * gW + ix] * (1 - fx) * fy +
      cur[(iy + 1) * gW + ix + 1] * fx * fy
    );
  };

  let px = new Float32Array(0);
  let py = new Float32Array(0);
  let pk = new Float32Array(0);
  const fitScratch = n => {
    if (px.length >= n) return;
    px = new Float32Array(n);
    py = new Float32Array(n);
    pk = new Float32Array(n);
  };

  const drawFrame = settings => {
    const { W, H } = rip;
    if (!W || !H) return;

    ctx.clearRect(0, 0, W, H);
    if (settings.background && settings.background !== 'rgba(0,0,0,0)') {
      ctx.fillStyle = settings.background;
      ctx.fillRect(0, 0, W, H);
    }

    const cell = settings.cellSize;
    const base = new Path2D();
    const glow = [];
    for (let bucket = 0; bucket < BUCKETS; bucket++) glow.push(new Path2D());
    const [gr, gg, gb] = parseColor(settings.glowColor);

    fitScratch(Math.floor(Math.max(W, H) / STEP) + 2);

    const emit = n => {
      base.moveTo(px[0], py[0]);
      for (let i = 1; i < n; i++) base.lineTo(px[i], py[i]);
      for (let i = 1; i < n; i++) {
        const k = pk[i] > pk[i - 1] ? pk[i] : pk[i - 1];
        if (k < 0.06) continue;
        const bucket = Math.min(BUCKETS - 1, Math.floor(k * BUCKETS));
        glow[bucket].moveTo(px[i - 1], py[i - 1]);
        glow[bucket].lineTo(px[i], py[i]);
      }
    };

    const linesH = Math.ceil(H / cell);
    const offY = (H - linesH * cell) / 2;
    for (let li = 0; li <= linesH; li++) {
      const baseY = offY + li * cell;
      let n = 0;
      for (let x = 0; x <= W; x += STEP) {
        const cx = x > W ? W : x;
        const d = sample(cx, baseY) * WAVE_HEIGHT;
        px[n] = cx;
        py[n] = baseY + d;
        pk[n] = Math.min(1, Math.abs(d) / GLOW_FULL);
        n++;
      }
      emit(n);
    }

    const linesV = Math.ceil(W / cell);
    const offX = (W - linesV * cell) / 2;
    for (let li = 0; li <= linesV; li++) {
      const baseX = offX + li * cell;
      let n = 0;
      for (let y = 0; y <= H; y += STEP) {
        const cy = y > H ? H : y;
        const d = sample(baseX, cy) * WAVE_HEIGHT;
        px[n] = baseX + d;
        py[n] = cy;
        pk[n] = Math.min(1, Math.abs(d) / GLOW_FULL);
        n++;
      }
      emit(n);
    }

    ctx.lineWidth = settings.lineWidth;
    ctx.strokeStyle = settings.lineColor;
    ctx.stroke(base);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let bucket = 0; bucket < BUCKETS; bucket++) {
      const t = (bucket + 1) / BUCKETS;
      ctx.strokeStyle =
        t >= 1
          ? `rgb(${gr},${gg},${gb})`
          : `rgba(${gr},${gg},${gb},${t.toFixed(2)})`;
      ctx.lineWidth = settings.lineWidth * (1 + t * 0.9);
      ctx.stroke(glow[bucket]);
    }
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
  };

  const paint = () => {
    resize();
    drawFrame(settingsFor());
  };

  const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  let reducedMotion = motionQuery.matches;

  // Pointer input: the canvas itself does not receive events.
  let rect = canvas.getBoundingClientRect();
  let queued = null;

  const toLocal = (clientX, clientY) => {
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  let raf = 0;
  let running = false;

  const loop = () => {
    rect = canvas.getBoundingClientRect();
    const settings = settingsFor();
    if (rip.W > 0 && rip.H > 0) {
      if (queued) {
        addDrop(
          queued.x,
          queued.y,
          settings.radius,
          settings.hoverStrength,
          settings.collide
        );
        queued = null;
      }
      if (rip.live) {
        updateRipple(settings.collide);
        drawFrame(settings);
      }
    }

    if (rip.live || queued) {
      raf = requestAnimationFrame(loop);
    } else {
      running = false;
    }
  };

  const start = () => {
    if (reducedMotion || running) return;
    running = true;
    raf = requestAnimationFrame(loop);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const onMove = event => {
    if (reducedMotion) return;
    const local = toLocal(event.clientX, event.clientY);
    queued = local;
    if (local) start();
  };

  const onClick = event => {
    if (reducedMotion) return;
    const settings = settingsFor();
    if (!settings.click) return;
    const local = toLocal(event.clientX, event.clientY);
    if (!local) return;
    addDrop(local.x, local.y, settings.radius * 1.6, 2.5, settings.collide);
    start();
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      stop();
      return;
    }
    paint();
    if (rip.live) start();
  };

  const onThemeChange = () => {
    paint();
    if (rip.live) start();
  };

  const onMotionChange = () => {
    reducedMotion = motionQuery.matches;
    if (reducedMotion) {
      stop();
      queued = null;
      paint();
    } else if (rip.live) {
      start();
    }
  };

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (!running) paint();
        })
      : null;
  if (resizeObserver) resizeObserver.observe(canvas);

  // The first frame is painted immediately, so the login never shows a blank
  // area while the grid is being prepared.
  paint();

  if (!reducedMotion) {
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', onMotionChange);
    } else if (motionQuery.addListener) {
      motionQuery.addListener(onMotionChange);
    }
  }

  teardown = () => {
    stop();
    if (resizeObserver) resizeObserver.disconnect();
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('click', onClick);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
    if (motionQuery.removeEventListener) {
      motionQuery.removeEventListener('change', onMotionChange);
    } else if (motionQuery.removeListener) {
      motionQuery.removeListener(onMotionChange);
    }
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
}

.dark .login-background {
  background-color: #050810;
}

.login-background__canvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
