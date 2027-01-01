import type { AncMode } from "../types/audio";

/**
 * Global Web Audio API singleton providing:
 * 1. Crisp, warm tactile UI micro-sounds across every screen in Siren
 *    (zero harsh loops, zero latency, comfortable audible volume).
 * 2. A soothing, seam-free Cover Page harmonic pad (warm Fmaj9 chord through
 *    a slow 15s breathing low-pass filter, no buzzing sub-bass beating).
 */
class SirenUiAudio {
  private ctx: AudioContext | null = null;
  private sfxEnabled = true;
  private sfxVolume = 0.55; // 0..1 user preference
  private noiseBuffer: AudioBuffer | null = null;

  // Ambient Cover Page pad nodes
  private padGain: GainNode | null = null;
  private padBuilt = false;
  private padEnabled = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    return this.ctx;
  }

  /** Must be called synchronously inside a pointerdown/click/keydown gesture. */
  public unlock(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    return ctx;
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.04);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      // Smooth exponential envelope baked into a short transient buffer.
      const env = Math.pow(1 - i / len, 3.0);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private buildAmbientPad(ctx: AudioContext): void {
    if (this.padBuilt) return;
    this.padBuilt = true;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.connect(ctx.destination);
    this.padGain = master;

    // Gentle low-pass filter with slow breathing LFO (~15.4s cycle, 220–440 Hz).
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320, ctx.currentTime);
    filter.Q.setValueAtTime(0.55, ctx.currentTime);
    filter.connect(master);

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(0.065, ctx.currentTime); // ~15.4s breath cycle
    lfoGain.gain.setValueAtTime(110, ctx.currentTime); // 210 Hz ↔ 430 Hz
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    // Secondary very slow volume swell (~18s cycle) for organic living feel.
    const swell = ctx.createOscillator();
    const swellGain = ctx.createGain();
    const swellBus = ctx.createGain();
    swellBus.gain.setValueAtTime(0.88, ctx.currentTime);
    swell.type = "sine";
    swell.frequency.setValueAtTime(0.055, ctx.currentTime);
    swellGain.gain.setValueAtTime(0.12, ctx.currentTime);
    swell.connect(swellGain);
    swellGain.connect(swellBus.gain);
    swellBus.connect(filter);
    swell.start();

    // Warm, calm Fmaj9 harmonic voicing (no harsh 55Hz beating or loop seam).
    const voices: readonly { freq: number; gain: number; type: OscillatorType }[] = [
      { freq: 87.31, gain: 0.34, type: "sine" },     // F2 warm root
      { freq: 130.81, gain: 0.24, type: "sine" },    // C3 fifth
      { freq: 164.81, gain: 0.14, type: "triangle" },// E3 maj7
      { freq: 164.89, gain: 0.09, type: "sine" },    // whisper stereo warmth
      { freq: 196.0, gain: 0.11, type: "sine" },     // G3 soft ninth
      { freq: 261.63, gain: 0.045, type: "sine" },   // C4 airy halo
    ];

    for (const v of voices) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq, ctx.currentTime);
      g.gain.setValueAtTime(v.gain, ctx.currentTime);
      osc.connect(g);
      g.connect(swellBus);
      osc.start();
    }
  }

  /** Enable or mute the soothing Cover Page pad with smooth 1.2s in / 0.8s out ramps. */
  public setAmbientEnabled(next: boolean): boolean {
    this.padEnabled = next;
    if (!next) {
      if (this.ctx && this.padGain) {
        const now = this.ctx.currentTime;
        this.padGain.gain.cancelScheduledValues(now);
        this.padGain.gain.setValueAtTime(Math.max(this.padGain.gain.value, 0.0001), now);
        this.padGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
      }
      return false;
    }

    const ctx = this.unlock();
    if (!ctx) return false;
    this.buildAmbientPad(ctx);
    if (!this.padGain) return false;

    const now = ctx.currentTime;
    const targetLevel = 0.24; // Comfortable, clearly audible, non-fatiguing warmth
    this.padGain.gain.cancelScheduledValues(now);
    this.padGain.gain.setValueAtTime(Math.max(this.padGain.gain.value, 0.0001), now);
    this.padGain.gain.exponentialRampToValueAtTime(targetLevel, now + 1.2);
    return true;
  }

  /** Smooth 0.8s fade-out when transitioning from Cover into the main app. */
  public fadeOutAmbient(): void {
    this.setAmbientEnabled(false);
  }

  public isAmbientEnabled(): boolean {
    return this.padEnabled;
  }

  // ── Tactile UI Micro-Synthesizer (active globally on every screen) ──

  /** Soft, muted mechanical detent (~28ms) for buttons, tabs, and cards. */
  public playClick(): void {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.sfxVolume;

    // 1. Short filtered click transient (crisp tactile edge).
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1650, now);
    bp.Q.setValueAtTime(1.8, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.065 * vol, now);
    src.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    src.start(now);

    // 2. Warm low body thud (gives physical switch weight).
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(250, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.026);
    oGain.gain.setValueAtTime(0.0001, now);
    oGain.gain.linearRampToValueAtTime(0.095 * vol, now + 0.0025);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.036);
  }

  /** Two-stage precision switch cue (ascending ON, descending OFF). */
  public playToggle(on: boolean): void {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.sfxVolume;

    const f1 = on ? 290 : 390;
    const f2 = on ? 435 : 255;

    const playTone = (freq: number, offset: number, amp: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(amp * vol, now + offset + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.048);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.052);
    };

    playTone(f1, 0, 0.065);
    playTone(f2, 0.036, 0.08);
  }

  /** Distinct harmonic ping for ANC / Transparency / Normal mode switches. */
  public playAncMode(mode: AncMode): void {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.sfxVolume;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1200, now);
    lp.connect(ctx.destination);

    const tone = (freq: number, offset: number, dur: number, amp: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(amp * vol, now + offset + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
      osc.connect(g);
      g.connect(lp);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.01);
    };

    if (mode === "noiseCanceling") {
      tone(220.0, 0, 0.085, 0.075);
      tone(164.81, 0.045, 0.11, 0.085); // calm grounding drop
    } else if (mode === "transparency") {
      tone(293.66, 0, 0.075, 0.065);
      tone(392.0, 0.042, 0.1, 0.075); // open airy lift
    } else {
      tone(261.63, 0, 0.085, 0.075); // neutral center detent
    }
  }

  /** Very soft tick for discrete sliders. */
  public playTick(): void {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.sfxVolume;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.014);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.045 * vol, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.022);
  }

  /** Soft center-alignment detent for EQ 0 dB snap or min/max bounds. */
  public playSnap(): void {
    if (!this.sfxEnabled || this.sfxVolume <= 0.005) return;
    const ctx = this.unlock();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.sfxVolume;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.028);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.068 * vol, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }
}

export const uiAudio = new SirenUiAudio();
