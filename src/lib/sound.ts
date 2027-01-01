type SoundKind = 'move' | 'capture' | 'check' | 'error' | 'mastery' | 'hint';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  public setEnabled(v: boolean) {
    this.enabled = v;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public play(kind: SoundKind) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    if (kind === 'move') {
      this.tone(ctx, 210, 110, 0.065, 'triangle', 0.14, now);
      this.tone(ctx, 480, 260, 0.03, 'sine', 0.06, now);
      return;
    }

    if (kind === 'capture') {
      this.tone(ctx, 180, 75, 0.09, 'sawtooth', 0.12, now);
      this.tone(ctx, 640, 210, 0.055, 'triangle', 0.09, now);
      return;
    }

    if (kind === 'check') {
      this.tone(ctx, 620, 880, 0.08, 'sine', 0.12, now);
      this.tone(ctx, 880, 660, 0.12, 'triangle', 0.1, now + 0.075);
      return;
    }

    if (kind === 'error') {
      this.tone(ctx, 240, 150, 0.13, 'sawtooth', 0.1, now);
      this.tone(ctx, 170, 115, 0.16, 'triangle', 0.09, now + 0.09);
      return;
    }

    if (kind === 'hint') {
      this.tone(ctx, 520, 680, 0.09, 'sine', 0.08, now);
      return;
    }

    if (kind === 'mastery') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        this.tone(ctx, freq, freq * 1.01, 0.18, 'sine', 0.09, now + idx * 0.075);
      });
    }
  }

  private tone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    startTime: number,
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }
}

export const soundEngine = new SoundEngine();
