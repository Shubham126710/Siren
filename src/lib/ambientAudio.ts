/**
 * Lightweight procedural Web Audio ambient texture + micro-click cue for Siren's
 * Cover stage. Lazily initializes and resumes AudioContext strictly inside user
 * gestures so macOS WKWebView and browser autoplay policies never block silently.
 */
class SirenAmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private enabled = false;
  private nodesBuilt = false;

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
    if (!this.nodesBuilt && this.ctx) {
      this.buildGraph(this.ctx);
      this.nodesBuilt = true;
    }
    return this.ctx;
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;

    // Gentle low-pass filter to keep the drone warm, quiet, and non-fatiguing.
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.setValueAtTime(195, ctx.currentTime);
    droneFilter.Q.setValueAtTime(0.7, ctx.currentTime);
    droneFilter.connect(master);

    // Subtle harmonic chord bed (A1 fundamental + E2 fifth + quiet A2 octave).
    const voices: readonly { freq: number; gain: number; type: OscillatorType }[] = [
      { freq: 55.0, gain: 0.52, type: "sine" },
      { freq: 55.18, gain: 0.25, type: "sine" }, // slow acoustic beating
      { freq: 82.41, gain: 0.22, type: "sine" },
      { freq: 110.0, gain: 0.08, type: "triangle" },
    ];

    for (const v of voices) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq, ctx.currentTime);
      g.gain.setValueAtTime(v.gain, ctx.currentTime);
      osc.connect(g);
      g.connect(droneFilter);
      osc.start();
    }

    // Ultra-subtle filtered brown-noise room air texture.
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 0.85;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "lowpass";
    noiseFilter.frequency.setValueAtTime(240, ctx.currentTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.14, ctx.currentTime);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noise.start();
  }

  /**
   * Toggle or set ambient sound synchronously inside a click handler.
   * Uses smooth exponential gain ramping so muting/unmuting never pops.
   */
  public setEnabled(next: boolean): boolean {
    this.enabled = next;
    if (!next) {
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(0, now, 0.12);
      }
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(0.048, now + 0.32);
    return true;
  }

  /** Crisp, understated hardware detent click when ambient audio is active. */
  public playUiTick(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.022);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.016, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  /** Smoothly fade out when leaving the Cover stage. */
  public fadeOut(): void {
    this.enabled = false;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.09);
    }
  }
}

export const ambientAudio = new SirenAmbientAudio();
