export type LocatorChannel = "left" | "right" | "both";
export type LocatorToneProfile = "standard" | "high";

export const LOCATOR_MAX_SECONDS = 30;

interface ActiveSession {
  ctx: AudioContext;
  pulseTimer: number;
  stopTimer: number;
  tickTimer: number;
  onStop?: () => void;
}

let activeSession: ActiveSession | null = null;

function stopActiveInternal(invokeCallback = true) {
  if (!activeSession) return;
  const s = activeSession;
  activeSession = null;
  window.clearInterval(s.pulseTimer);
  window.clearTimeout(s.stopTimer);
  window.clearInterval(s.tickTimer);
  try {
    void s.ctx.close();
  } catch {
    // Ignore already-closed AudioContext
  }
  if (invokeCallback) {
    s.onStop?.();
  }
}

export function stopStereoLocator(): void {
  stopActiveInternal(true);
}

/**
 * Plays a stereo-isolated locator chime (`StereoPannerNode`) with gentle fade-in
 * and a hard 30-second auto-stop so misplaced earbuds can be heard safely.
 */
export function startStereoLocator(options: {
  channel: LocatorChannel;
  tone: LocatorToneProfile;
  onTick?: (secondsLeft: number) => void;
  onAutoStop?: () => void;
}): boolean {
  stopActiveInternal(false);

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  const ctx = new AudioCtx();
  void ctx.resume().catch(() => {});

  const panner = ctx.createStereoPanner();
  panner.pan.value =
    options.channel === "left" ? -1 : options.channel === "right" ? 1 : 0;

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  masterGain.gain.linearRampToValueAtTime(
    options.tone === "high" ? 0.22 : 0.18,
    ctx.currentTime + 1.2,
  );
  panner.connect(masterGain);
  masterGain.connect(ctx.destination);

  let step = 0;
  const emitPulse = () => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = options.tone === "high" ? "triangle" : "sine";

    if (options.tone === "high") {
      osc.frequency.setValueAtTime(step % 2 === 0 ? 2480 : 3120, now);
    } else {
      osc.frequency.setValueAtTime(step % 2 === 0 ? 880 : 1174.66, now);
    }
    step += 1;

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.9, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(env);
    env.connect(panner);
    osc.start(now);
    osc.stop(now + 0.32);
  };

  emitPulse();
  const pulseTimer = window.setInterval(
    emitPulse,
    options.tone === "high" ? 420 : 620,
  );

  let remaining = LOCATOR_MAX_SECONDS;
  options.onTick?.(remaining);
  const tickTimer = window.setInterval(() => {
    remaining = Math.max(0, remaining - 1);
    options.onTick?.(remaining);
  }, 1000);

  const stopTimer = window.setTimeout(() => {
    stopActiveInternal(true);
  }, LOCATOR_MAX_SECONDS * 1000);

  activeSession = {
    ctx,
    pulseTimer,
    stopTimer,
    tickTimer,
    onStop: options.onAutoStop,
  };
  return true;
}
