import { beforeEach, describe, expect, it } from 'vitest';
import { SurvivorEngine } from '../engine';
import { createDefaultSave, loadMetaSave, saveMetaSave } from '../storage';

describe('Floor Boss Progression & Sanctuary Meta-Save', () => {
  beforeEach(() => {
    saveMetaSave(createDefaultSave());
  });

  it('spawns Floor Boss on target kills, explodes loot fountain, and advances to Floor 2 breaking record', () => {
    const seeded = createDefaultSave();
    seeded.lastFloor = 1;
    seeded.bestFloor = 1;
    saveMetaSave(seeded);

    const engine = new SurvivorEngine(() => 0.25);
    engine.startRun();
    expect(engine.floor).toBe(1);

    // Reach floorTargetKills to summon Floor Boss
    engine.floorKills = engine.floorTargetKills;
    engine.update(0.05);

    const boss = engine.enemies.find((e) => e.isBoss);
    expect(boss).toBeDefined();

    // Equip mythic weapon and slay Floor Boss
    engine.deck[0] = engine.createEquippedWeapon('evo_laevateinn');
    engine.deck[0]!.stars = 5;
    boss!.x = engine.playerX + 30;
    boss!.y = engine.playerY;
    boss!.hp = 1;
    engine.deck[0]!.cdRemaining = 0.01;

    engine.update(0.05);
    expect(engine.bossesKilled).toBe(1);
    expect(engine.groundLoots.length).toBeGreaterThanOrEqual(3);

    // Advance transition timer (1.25s) to warp to Floor 2
    for (let i = 0; i < 35; i++) {
      engine.update(0.05);
    }

    expect(engine.floor).toBe(2);
    expect(engine.passedLastRecord).toBe(true);
    expect(engine.recordBonusShards).toBeGreaterThan(0);

    engine.retreatRun();
    const saved = loadMetaSave();
    expect(saved.bestFloor).toBe(2);
    expect(saved.soulShards).toBeGreaterThanOrEqual(15);
  });

  it('unlocks extra deck slots and starter loot packs via Sanctuary', () => {
    const seeded = createDefaultSave();
    seeded.soulShards = 200;
    saveMetaSave(seeded);

    const engine = new SurvivorEngine(() => 0.25);
    expect(engine.buySanctuaryUpgrade('deck_slots')).toBe(true);
    expect(engine.buySanctuaryUpgrade('deck_slots')).toBe(true);
    expect(engine.buySanctuaryUpgrade('starter_core')).toBe(true);

    engine.startRun();
    expect(engine.deck.length).toBe(6);
    expect(engine.lootTray.length).toBeGreaterThanOrEqual(2);
  });
});
