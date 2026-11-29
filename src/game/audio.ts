import type { SkillTag } from './types';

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

  public playSkillCast(tag: SkillTag): void {
    switch (tag) {
      case 'slash':
        this.playTone(460, 180, 0.08, 'sawtooth', 0.06);
        break;
      case 'fire':
        this.playTone(220, 70, 0.16, 'sawtooth', 0.08);
        break;
      case 'shock':
        this.playTone(880, 310, 0.09, 'square', 0.055);
        break;
      case 'poison':
        this.playTone(340, 220, 0.09, 'triangle', 0.06);
        break;
      case 'guard':
        this.playTone(320, 520, 0.11, 'sine', 0.07);
        break;
      case 'blood':
        this.playTone(280, 120, 0.13, 'triangle', 0.075);
        break;
    }
  }

  public playLootDrop(): void {
    this.playTone(784, 1175, 0.09, 'sine', 0.065);
  }

  public playEquip(): void {
    this.playTone(440, 660, 0.07, 'triangle', 0.08);
  }

  public playMerge(): void {
    this.playTone(523.25, 783.99, 0.1, 'triangle', 0.09, 0);
    this.playTone(783.99, 1046.5, 0.16, 'sine', 0.1, 0.08);
  }

  public playEvolution(): void {
    this.playTone(392.0, 392.0, 0.1, 'triangle', 0.1, 0);
    this.playTone(523.25, 523.25, 0.1, 'triangle', 0.1, 0.09);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.11, 0.18);
    this.playTone(1046.5, 1318.5, 0.34, 'sawtooth', 0.11, 0.27);
  }

  public playRecordBreak(): void {
    this.playTone(587.33, 587.33, 0.1, 'triangle', 0.1, 0);
    this.playTone(783.99, 783.99, 0.1, 'triangle', 0.1, 0.09);
    this.playTone(1174.66, 1174.66, 0.28, 'sine', 0.12, 0.18);
  }

  public playSalvage(): void {
    this.playTone(600, 900, 0.06, 'sine', 0.06);
  }

  public playDefeat(): void {
    this.playTone(240, 80, 0.38, 'sawtooth', 0.12);
  }
}

export const sfx = new SoundFX();
