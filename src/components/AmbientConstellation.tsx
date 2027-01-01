import { useEffect, useRef } from "react";
import type { CoverSectionId } from "../data/sirenStages";

export interface AmbientConstellationProps {
  paused?: boolean;
  section?: CoverSectionId;
  className?: string;
}

interface SectionProfile {
  vxBias: number;
  vyBias: number;
  twinkleRate: number;
  alphaScale: number;
}

const SECTION_PROFILES: Record<CoverSectionId, SectionProfile> = {
  spatial: { vxBias: 0.0042, vyBias: -0.0028, twinkleRate: 1.0, alphaScale: 1.0 },
  devices: { vxBias: 0.0068, vyBias: -0.0008, twinkleRate: 0.85, alphaScale: 0.94 },
  dsp: { vxBias: 0.0012, vyBias: -0.0056, twinkleRate: 1.18, alphaScale: 0.96 },
  about: { vxBias: -0.0036, vyBias: -0.0016, twinkleRate: 0.72, alphaScale: 0.9 },
};

const STAR_COUNT = 144;
const MAX_PARALLAX_X = 14;
const MAX_PARALLAX_Y = 12;
const WRAP_PAD = 0.025;
const WRAP_SPAN = 1 + WRAP_PAD * 2;
const IDLE_RETURN_MS = 1800;

interface StarField {
  x: Float32Array;
  y: Float32Array;
  depth: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  radius: Float32Array;
  alpha: Float32Array;
  twinkleSpeed: Float32Array;
  twinklePhase: Float32Array;
  accent: Uint8Array;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pre-allocates flat typed arrays once on mount so animation ticks mutate
 * coordinates strictly in place with zero per-frame allocations.
 */
function allocateStarField(count: number): StarField {
  const rand = mulberry32(521);
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const depth = new Float32Array(count);
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const radius = new Float32Array(count);
  const alpha = new Float32Array(count);
  const twinkleSpeed = new Float32Array(count);
  const twinklePhase = new Float32Array(count);
  const accent = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    // Spread across the entire field so wrapping never causes seam clumping;
    // central bust/CTA visibility is handled smoothly by spatial attenuation.
    x[i] = rand();
    y[i] = rand();

    // Depth tier in [0.25, 1.0]: deeper dots are smaller, dimmer, and slower.
    const d = 0.25 + Math.pow(rand(), 1.35) * 0.75;
    depth[i] = d;

    const angle = rand() * Math.PI * 2;
    const baseSpeed = 0.0016 + d * 0.0044;
    vx[i] = Math.cos(angle) * baseSpeed * (0.45 + rand() * 0.55);
    vy[i] = Math.sin(angle) * baseSpeed * (0.45 + rand() * 0.55);

    const isAccent = d > 0.64 && rand() < 0.38;
    accent[i] = isAccent ? 1 : 0;
    radius[i] = isAccent ? 0.8 + d * 0.36 : 0.42 + d * 0.52;
    alpha[i] = isAccent ? 0.58 + d * 0.34 : 0.22 + d * 0.52;
    twinkleSpeed[i] = 0.28 + rand() * 0.72;
    twinklePhase[i] = rand() * Math.PI * 2;
  }

  return { x, y, depth, vx, vy, radius, alpha, twinkleSpeed, twinklePhase, accent };
}

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** Keeps the central wordmark/bust and bottom CTA cluster legible. */
function fieldAttenuation(nx: number, ny: number): number {
  // Soft fade at viewport borders so wrapping dots dissolve cleanly.
  const edgeX = smoothstep01(nx / 0.05) * smoothstep01((1 - nx) / 0.05);
  const edgeY = smoothstep01(ny / 0.05) * smoothstep01((1 - ny) / 0.05);

  const dx = (nx - 0.5) / 0.23;
  const dy = (ny - 0.46) / 0.44;
  const centerDist = Math.hypot(dx, dy);
  const centerKeep = 0.12 + 0.88 * smoothstep01((centerDist - 0.42) / 0.75);

  const bx = (nx - 0.5) / 0.24;
  const by = (ny - 0.84) / 0.18;
  const bottomDist = Math.hypot(bx, by);
  const bottomKeep = 0.2 + 0.8 * smoothstep01((bottomDist - 0.36) / 0.68);

  return edgeX * edgeY * centerKeep * bottomKeep;
}

/**
 * Lightweight 2D Canvas starfield with depth-layered drift, independent
 * sine/cosine twinkle, damped pointer parallax, and cover-section coupling.
 * Pre-allocated flat arrays, zero shadowBlur, zero React re-renders.
 */
export function AmbientConstellation({
  paused = false,
  section = "spatial",
  className = "pointer-events-none absolute inset-0 z-[1]",
}: AmbientConstellationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  const sectionRef = useRef<CoverSectionId>(section);
  const controlRef = useRef<{ resume: () => void; pause: () => void } | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) controlRef.current?.pause();
    else controlRef.current?.resume();
  }, [paused]);

  useEffect(() => {
    sectionRef.current = section;
  }, [section]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const field = allocateStarField(STAR_COUNT);
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motionQuery.matches;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let elapsed = 0;
    let last = 0;

    // Damped pointer parallax state (normalized -1..1).
    let pointerGoalX = 0;
    let pointerGoalY = 0;
    let pointerX = 0;
    let pointerY = 0;
    let lastPointerMove = 0;

    // Smoothly coupled section motion modifiers.
    const initialProfile = SECTION_PROFILES[sectionRef.current];
    let curVxBias = initialProfile.vxBias;
    let curVyBias = initialProfile.vyBias;
    let curTwinkleRate = initialProfile.twinkleRate;
    let curAlphaScale = initialProfile.alphaScale;

    const render = (t: number) => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      const { x, y, depth, radius, alpha, twinkleSpeed, twinklePhase, accent } = field;
      const offsetX = reduced ? 0 : pointerX * MAX_PARALLAX_X;
      const offsetY = reduced ? 0 : pointerY * MAX_PARALLAX_Y;

      for (let i = 0; i < STAR_COUNT; i++) {
        const d = depth[i];
        const drawX = x[i] * width - offsetX * d;
        const drawY = y[i] * height - offsetY * d;

        if (drawX < -8 || drawX > width + 8 || drawY < -8 || drawY > height + 8) {
          continue;
        }

        const att = fieldAttenuation(drawX / width, drawY / height);
        if (att < 0.02) continue;

        let pulse: number;
        if (reduced) {
          pulse = accent[i] ? 0.86 : 0.78;
        } else {
          const phase = t * twinkleSpeed[i] * curTwinkleRate + twinklePhase[i];
          const wave = (i & 1) === 0 ? Math.sin(phase) : Math.cos(phase);
          pulse = 0.34 + 0.66 * (0.5 + 0.5 * wave);
        }

        const a = Math.min(0.95, alpha[i] * pulse * att * curAlphaScale);
        if (a < 0.025) continue;

        const r = radius[i];

        // Subtle halo without expensive shadowBlur.
        if (accent[i]) {
          ctx.fillStyle = `rgba(255,255,255,${(a * 0.14).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(drawX, drawY, r * 2.7, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(drawX, drawY, r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const advance = (dt: number, now: number) => {
      const target = SECTION_PROFILES[sectionRef.current];
      const modDamp = 1 - Math.exp(-2.4 * dt);
      curVxBias += (target.vxBias - curVxBias) * modDamp;
      curVyBias += (target.vyBias - curVyBias) * modDamp;
      curTwinkleRate += (target.twinkleRate - curTwinkleRate) * modDamp;
      curAlphaScale += (target.alphaScale - curAlphaScale) * modDamp;

      // Ease pointer parallax back to center when idle.
      const idle = now - lastPointerMove > IDLE_RETURN_MS;
      const gx = idle ? 0 : pointerGoalX;
      const gy = idle ? 0 : pointerGoalY;
      const pDamp = 1 - Math.exp(-3.2 * dt);
      pointerX += (gx - pointerX) * pDamp;
      pointerY += (gy - pointerY) * pDamp;

      const { x, y, depth, vx, vy } = field;
      for (let i = 0; i < STAR_COUNT; i++) {
        const d = depth[i];
        let nx = x[i] + (vx[i] + curVxBias * d) * dt;
        let ny = y[i] + (vy[i] + curVyBias * d) * dt;

        if (nx < -WRAP_PAD) nx += WRAP_SPAN;
        else if (nx > 1 + WRAP_PAD) nx -= WRAP_SPAN;

        if (ny < -WRAP_PAD) ny += WRAP_SPAN;
        else if (ny > 1 + WRAP_PAD) ny -= WRAP_SPAN;

        x[i] = nx;
        y[i] = ny;
      }
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      width = rect.width;
      height = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render(elapsed);
    };

    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const tick = (now: number) => {
      if (reduced || pausedRef.current || document.hidden) {
        raf = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      elapsed += dt;
      advance(dt, now);
      render(elapsed);
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (raf || reduced || pausedRef.current || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reduced || pausedRef.current || document.hidden) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerGoalX = Math.max(-1, Math.min(1, (e.clientX / w - 0.5) * 2));
      pointerGoalY = Math.max(-1, Math.min(1, (e.clientY / h - 0.5) * 2));
      lastPointerMove = performance.now();
    };

    const resetPointer = () => {
      pointerGoalX = 0;
      pointerGoalY = 0;
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const onMotion = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        stop();
        resetPointer();
        pointerX = 0;
        pointerY = 0;
        render(elapsed);
      } else {
        start();
      }
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", resetPointer, { passive: true });
    window.addEventListener("blur", resetPointer);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotion);
    controlRef.current = { resume: start, pause: stop };
    resize();
    start();

    return () => {
      controlRef.current = null;
      stop();
      observer.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", resetPointer);
      window.removeEventListener("blur", resetPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotion);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{ width: "100%", height: "100%" }}
    />
  );
}
