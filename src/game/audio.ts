import type { HandId } from './types';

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
        Math.max(20, endFreq),
        now + duration
      );
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playDiceRoll(): void {
    // Rapid triple woody tap imitating dice clattering on felt
    this.playTone(320, 180, 0.045, 'triangle', 0.09, 0);
    this.playTone(480, 260, 0.04, 'triangle', 0.08, 0.055);
    this.playTone(390, 210, 0.05, 'triangle', 0.1, 0.11);
  }

  public playLock(locked: boolean): void {
    if (locked) {
      this.playTone(620, 920, 0.06, 'sine', 0.1);
    } else {
      this.playTone(540, 340, 0.05, 'sine', 0.07);
    }
  }

  public playQuickShot(): void {
    this.playTone(420, 200, 0.07, 'square', 0.045);
  }

  public playHandBurst(handId: HandId): void {
    switch (handId) {
      case 'yacht':
        // Epic chord burst
        this.playTone(261.6, 523.2, 0.35, 'sawtooth', 0.12, 0);
        this.playTone(329.6, 659.2, 0.35, 'triangle', 0.1, 0.03);
        this.playTone(392.0, 784.0, 0.4, 'sine', 0.12, 0.06);
        this.playTone(130, 45, 0.45, 'sine', 0.16, 0);
        break;
      case 'four_kind':
      case 'large_straight':
        this.playTone(190, 65, 0.28, 'sawtooth', 0.11, 0);
        this.playTone(520, 880, 0.2, 'triangle', 0.09, 0.04);
        break;
      case 'full_house':
      case 'small_straight':
        this.playTone(680, 220, 0.18, 'sawtooth', 0.09, 0);
        this.playTone(440, 660, 0.15, 'sine', 0.08, 0.03);
        break;
      case 'three_kind':
      case 'two_pair':
        this.playTone(320, 110, 0.14, 'square', 0.075, 0);
        break;
      default:
        this.playTone(500, 240, 0.1, 'triangle', 0.07, 0);
        break;
    }
  }

  public playDash(): void {
    this.playTone(260, 680, 0.11, 'sine', 0.09);
  }

  public playExplosion(): void {
    this.playTone(135, 38, 0.24, 'sawtooth', 0.11);
  }

  public playGem(): void {
    this.playTone(880, 1320, 0.055, 'sine', 0.045);
  }

  public playCoin(): void {
    this.playTone(1174, 1568, 0.09, 'sine', 0.07);
  }

  public playPlayerHit(): void {
    this.playTone(150, 55, 0.18, 'sawtooth', 0.14);
  }

  public playLevelUp(): void {
    this.playTone(523.25, 523.25, 0.1, 'triangle', 0.1, 0);
    this.playTone(659.25, 659.25, 0.1, 'triangle', 0.1, 0.08);
    this.playTone(783.99, 783.99, 0.12, 'triangle', 0.11, 0.16);
    this.playTone(1046.5, 1046.5, 0.24, 'triangle', 0.12, 0.24);
  }

  public playShopBuy(): void {
    this.playTone(420, 630, 0.07, 'triangle', 0.09, 0);
    this.playTone(630, 840, 0.09, 'sine', 0.09, 0.06);
  }

  public playWaveClear(): void {
    this.playTone(440, 440, 0.1, 'sine', 0.1, 0);
    this.playTone(554.37, 554.37, 0.1, 'sine', 0.1, 0.09);
    this.playTone(659.25, 659.25, 0.2, 'sine', 0.11, 0.18);
  }
}

export const sfx = new SoundFX();
