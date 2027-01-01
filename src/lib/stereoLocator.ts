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
    options.tone === "high" ? 0.65 : 0.42,
    ctx.currentTime + (options.tone === "high" ? 0.9 : 1.1),
  );
  panner.connect(masterGain);
  masterGain.connect(ctx.destination);

  let step = 0;
  const emitPulse = () => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    if (options.tone === "high") {
      // 3.4–4.2 kHz sits right at peak human ear sensitivity for finding lost buds.
      osc.type = "triangle";
      osc.frequency.setValueAtTime(step % 2 === 0 ? 3400 : 4200, now);

      const overtone = ctx.createOscillator();
      const overGain = ctx.createGain();
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(step % 2 === 0 ? 6800 : 5200, now);
      overGain.gain.setValueAtTime(0.28, now);
      overtone.connect(overGain);
      overGain.connect(env);
      overtone.start(now);
      overtone.stop(now + 0.24);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.95, now + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      osc.connect(env);
      env.connect(panner);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(step % 2 === 0 ? 1480 : 1975.53, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.92, now + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      osc.connect(env);
      env.connect(panner);
      osc.start(now);
      osc.stop(now + 0.32);
    }
    step += 1;
  };

  emitPulse();
  const pulseTimer = window.setInterval(
    emitPulse,
    options.tone === "high" ? 320 : 500,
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
