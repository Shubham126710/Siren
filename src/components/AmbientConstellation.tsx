import { useEffect, useRef } from "react";

export interface AmbientConstellationProps {
  paused?: boolean;
  className?: string;
}

interface StarNode {
  /** Normalized base coordinates (0..1) */
  bx: number;
  by: number;
  /** Subtle drift phase and amplitude (in CSS px) */
  px: number;
  py: number;
  ax: number;
  ay: number;
  vx: number;
  vy: number;
  /** Core circle radius (0.5px..1.0px -> 1px..2px diameter) */
  radius: number;
  /** Base alpha (0.55..0.95 before twinkle & falloff) */
  alpha: number;
  /** Slow twinkle frequency and phase */
  twinkleSpeed: number;
  twinklePhase: number;
  /** Soft white halo blur radius for accent stars (0 = crisp dot only) */
  glowBlur: number;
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
 * Generates isolated distant stars weighted toward the left and right outer
 * flanks, staying sparser behind the central ParticleAgent bust and CTAs.
 */
function buildStars(count: number): StarNode[] {
  const rand = mulberry32(521);
  const stars: StarNode[] = [];

  for (let i = 0; i < count; i++) {
    let bx: number;
    const lane = rand();
    if (lane < 0.41) {
      bx = 0.015 + Math.pow(rand(), 1.15) * 0.34;
    } else if (lane < 0.82) {
      bx = 0.985 - Math.pow(rand(), 1.15) * 0.34;
    } else {
      bx = 0.32 + rand() * 0.36;
    }

    const by = 0.03 + rand() * 0.94;
    const isAccent = rand() < 0.28;
    const radius = isAccent
      ? 0.78 + rand() * 0.24 // ~1.56px..2.04px
      : 0.48 + rand() * 0.26; // ~0.96px..1.48px

    stars.push({
      bx,
      by,
      px: rand() * Math.PI * 2,
      py: rand() * Math.PI * 2,
      ax: 1.5 + rand() * 4.5,
      ay: 1.5 + rand() * 4.5,
      vx: 0.06 + rand() * 0.1,
      vy: 0.05 + rand() * 0.09,
      radius,
      alpha: isAccent ? 0.72 + rand() * 0.23 : 0.52 + rand() * 0.28,
      twinkleSpeed: 0.35 + rand() * 0.65,
      twinklePhase: rand() * Math.PI * 2,
      glowBlur: isAccent ? 4 + rand() * 6 : 0, // 4..10px soft white halo
    });
  }

  return stars;
}

const STARS = buildStars(78);

/** Smooth attenuation keeping central bust/wordmark and bottom CTAs clear. */
function centerAttenuation(nx: number, ny: number): number {
  const dx = (nx - 0.5) / 0.22;
  const dy = (ny - 0.46) / 0.44;
  const d = Math.hypot(dx, dy);
  const tCenter = Math.max(0, Math.min(1, (d - 0.42) / 0.75));
  const smoothCenter = tCenter * tCenter * (3 - 2 * tCenter);

  const bx = (nx - 0.5) / 0.22;
  const by = (ny - 0.84) / 0.18;
  const bd = Math.hypot(bx, by);
  const tBottom = Math.max(0, Math.min(1, (bd - 0.35) / 0.7));
  const smoothBottom = tBottom * tBottom * (3 - 2 * tBottom);

  return (0.14 + 0.86 * smoothCenter) * (0.22 + 0.78 * smoothBottom);
}

/**
 * Lightweight 2D Canvas starfield with isolated crisp white stars and subtle
 * monochrome glow on accent nodes. No connecting mesh/lines.
 * Pauses when hidden, when `paused` is true, or under `prefers-reduced-motion`.
 */
export function AmbientConstellation({
  paused = false,
  className = "pointer-events-none absolute inset-0 z-[1]",
}: AmbientConstellationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  const controlRef = useRef<{ resume: () => void; pause: () => void } | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) controlRef.current?.pause();
    else controlRef.current?.resume();
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motionQuery.matches;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let elapsed = 0;
    let last = 0;

    const render = (t: number) => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      // Non-glowing stars first (single pass, zero shadow cost)
      ctx.shadowBlur = 0;
      for (let i = 0; i < STARS.length; i++) {
        const s = STARS[i];
        if (s.glowBlur > 0) continue;
        const x = s.bx * width + Math.sin(t * s.vx + s.px) * s.ax;
        const y = s.by * height + Math.cos(t * s.vy + s.py) * s.ay;
        const pulse = reduced
          ? 0.82
          : 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * s.twinkleSpeed + s.twinklePhase));
        const a = Math.min(0.95, s.alpha * pulse * centerAttenuation(x / width, y / height));
        if (a < 0.03) continue;

        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Accent stars with subtle monochrome white halo
      ctx.shadowColor = "rgba(255, 255, 255, 0.45)";
      for (let i = 0; i < STARS.length; i++) {
        const s = STARS[i];
        if (s.glowBlur <= 0) continue;
        const x = s.bx * width + Math.sin(t * s.vx + s.px) * s.ax;
        const y = s.by * height + Math.cos(t * s.vy + s.py) * s.ay;
        const pulse = reduced
          ? 0.88
          : 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * s.twinkleSpeed + s.twinklePhase));
        const att = centerAttenuation(x / width, y / height);
        const a = Math.min(0.95, s.alpha * pulse * att);
        if (a < 0.04) continue;

        ctx.shadowBlur = s.glowBlur;
        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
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
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const tick = (now: number) => {
      if (reduced || pausedRef.current || document.hidden) {
        raf = 0;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      render(elapsed);
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (raf || reduced || pausedRef.current || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const onMotion = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        stop();
        render(elapsed);
      } else {
        start();
      }
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotion);
    controlRef.current = { resume: start, pause: stop };
    resize();
    start();

    return () => {
      controlRef.current = null;
      stop();
      observer.disconnect();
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
