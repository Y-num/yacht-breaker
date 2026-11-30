import { beforeEach, describe, expect, it } from 'vitest';
import { SurvivorEngine } from '../engine';
import { createDefaultSave, loadMetaSave, saveMetaSave } from '../storage';

describe('Record Milestones, Chests & Sanctuary Meta-Progression', () => {
  beforeEach(() => {
    saveMetaSave(createDefaultSave());
  });

  it('spawns bonus chest & shards upon breaking previous survival time record', () => {
    const seeded = createDefaultSave();
    seeded.lastTimeSec = 2;
    seeded.bestTimeSec = 3;
    saveMetaSave(seeded);

    const engine = new SurvivorEngine(() => 0.25);
    engine.startRun();
    engine.enemies = []; // Keep player safe while timer advances

    for (let i = 0; i < 70; i++) {
      engine.update(0.05);
    }

    expect(engine.passedLastRecord).toBe(true);
    expect(engine.passedBestRecord).toBe(true);
    expect(engine.recordBonusShards).toBe(10); // +4 last +6 best
    expect(engine.pickups.some((p) => p.kind === 'chest')).toBe(true);

    engine.retreatRun();
    expect(engine.phase).toBe('gameover');
    const saved = loadMetaSave();
    expect(saved.bestTimeSec).toBeGreaterThanOrEqual(3);
    expect(saved.soulShards).toBeGreaterThanOrEqual(15);
  });

  it('applies Sanctuary upgrades for extra deck slots and starter cores', () => {
    const seeded = createDefaultSave();
    seeded.soulShards = 200;
    saveMetaSave(seeded);

    const engine = new SurvivorEngine(() => 0.25);
    expect(engine.buySanctuaryUpgrade('deck_slots')).toBe(true);
    expect(engine.buySanctuaryUpgrade('deck_slots')).toBe(true);
    expect(engine.buySanctuaryUpgrade('starter_core')).toBe(true);

    engine.startRun();
    expect(engine.getMaxDeckSlots()).toBe(6);
    expect(engine.deck[0].cores.length).toBe(1);
  });
});
