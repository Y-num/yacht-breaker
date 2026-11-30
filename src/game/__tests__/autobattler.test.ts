import { beforeEach, describe, expect, it } from 'vitest';
import { EVOLUTION_RECIPES } from '../catalog';
import { SurvivorEngine } from '../engine';
import { createDefaultSave, saveMetaSave } from '../storage';

describe('SurvivorEngine Auto-Pilot, 3-Socket Crafting & Evolutions', () => {
  beforeEach(() => {
    saveMetaSave(createDefaultSave());
  });

  it('auto-pilots player to dodge threats and collect dropped ground loot', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();
    engine.enemies = [];

    const startX = engine.playerX;
    engine.groundLoots.push({
      id: 999,
      x: startX + 190,
      y: engine.playerY,
      vx: 0,
      vy: 0,
      rarity: 'epic',
      sprite: './assets/items/13.png',
      label: '爆炎コア',
      payload: { kind: 'core', coreId: 'core_ignite' },
    });

    for (let i = 0; i < 45; i++) {
      engine.update(0.05);
    }

    expect(engine.playerX).toBeGreaterThan(startX + 30);
    expect(engine.groundLoots.length).toBe(0);
    expect(
      engine.lootTray.some((t) => t.kind === 'core' && t.coreId === 'core_ignite')
    ).toBe(true);
  });

  it('sockets up to 3 cores, rotates oldest core on 4th, and evolves all 6 mythic weapons', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();

    engine.lootTray = [
      { uid: 'c1', kind: 'core', coreId: 'core_multi', rarity: 'rare' },
      { uid: 'c2', kind: 'core', coreId: 'core_giant', rarity: 'rare' },
      { uid: 'c3', kind: 'core', coreId: 'core_haste', rarity: 'rare' },
      { uid: 'c4', kind: 'core', coreId: 'core_chain', rarity: 'rare' },
    ];

    expect(engine.socketCoreFromTray('c1', 0)).toBe(true);
    expect(engine.socketCoreFromTray('c2', 0)).toBe(true);
    expect(engine.socketCoreFromTray('c3', 0)).toBe(true);
    expect(engine.deck[0]!.cores).toEqual(['core_multi', 'core_giant', 'core_haste']);

    // 4th core cycles core_multi back to lootTray
    expect(engine.socketCoreFromTray('c4', 0)).toBe(true);
    expect(engine.deck[0]!.cores).toEqual(['core_giant', 'core_haste', 'core_chain']);
    expect(
      engine.lootTray.some((t) => t.kind === 'core' && t.coreId === 'core_multi')
    ).toBe(true);

    // Test all 6 Mythic Evolutions via tray catalyst (preserving existing 3 cores!)
    for (const recipe of EVOLUTION_RECIPES) {
      const w = engine.createEquippedWeapon(recipe.baseWeaponId);
      w.stars = 3;
      w.cores = ['core_giant', 'core_multi'];
      engine.deck[0] = w;
      engine.lootTray = [
        { uid: 'evo_cat', kind: 'core', coreId: recipe.requiredCoreId, rarity: 'epic' },
      ];

      expect(engine.getReadyEvolution(0)?.resultWeaponId).toBe(recipe.resultWeaponId);
      expect(engine.evolveSlot(0)).toBe(true);
      expect(engine.deck[0]!.weaponId).toBe(recipe.resultWeaponId);
      expect(engine.deck[0]!.stars).toBe(3);
      expect(engine.deck[0]!.cores).toEqual(['core_giant', 'core_multi']);

      // Evolved weapon can still absorb base weapon copies up to ★5!
      engine.lootTray.push({
        uid: 'base_dup',
        kind: 'weapon',
        weaponId: recipe.baseWeaponId,
        rarity: 'common',
      });
      expect(engine.starMergeSlot(0)).toBe(true);
      expect(engine.deck[0]!.stars).toBe(4);
    }
  });

  it('converts all tray items into permanent ATK% & HP via salvageAllTray', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();
    engine.hp = 60;
    engine.lootTray = [
      { uid: 't1', kind: 'core', coreId: 'core_vamp', rarity: 'rare' },
      { uid: 't2', kind: 'weapon', weaponId: 'fire_staff', rarity: 'common' },
      { uid: 't3', kind: 'core', coreId: 'core_haste', rarity: 'rare' },
    ];

    const count = engine.salvageAllTray();
    expect(count).toBe(3);
    expect(engine.lootTray.length).toBe(0);
    expect(engine.forgeAtkBonus).toBeCloseTo(0.12);
    expect(engine.hp).toBeGreaterThan(60);
  });
});
