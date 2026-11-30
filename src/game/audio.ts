class SoundFX {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(24, endFreq),
        now + duration
      );
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playSlash(): void {
    this.playTone(420, 160, 0.075, 'sawtooth', 0.05);
  }

  public playShot(): void {
    this.playTone(620, 260, 0.06, 'triangle', 0.045);
  }

  public playBlast(): void {
    this.playTone(150, 42, 0.2, 'sawtooth', 0.085);
  }

  public playThunder(): void {
    this.playTone(920, 220, 0.11, 'square', 0.055);
  }

  public playDash(): void {
    this.playTone(260, 720, 0.11, 'sine', 0.08);
  }

  public playGem(): void {
    this.playTone(920, 1340, 0.045, 'sine', 0.035);
  }

  public playLevelUp(): void {
    this.playTone(523.25, 523.25, 0.09, 'triangle', 0.09, 0);
    this.playTone(659.25, 659.25, 0.09, 'triangle', 0.09, 0.07);
    this.playTone(783.99, 1046.5, 0.2, 'sine', 0.1, 0.14);
  }

  public playEvolution(): void {
    this.playTone(392.0, 392.0, 0.1, 'triangle', 0.1, 0);
    this.playTone(523.25, 523.25, 0.1, 'triangle', 0.1, 0.08);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.11, 0.16);
    this.playTone(1046.5, 1318.5, 0.35, 'sawtooth', 0.11, 0.24);
  }

  public playRecordBreak(): void {
    this.playTone(587.33, 587.33, 0.1, 'triangle', 0.1, 0);
    this.playTone(783.99, 783.99, 0.1, 'triangle', 0.1, 0.09);
    this.playTone(1174.66, 1174.66, 0.3, 'sine', 0.12, 0.18);
  }

  public playPlayerHit(): void {
    this.playTone(155, 52, 0.18, 'sawtooth', 0.12);
  }
}

export const sfx = new SoundFX();
