import { beforeEach, describe, expect, it } from 'vitest';
import { SurvivorEngine } from '../engine';
import { createDefaultSave, loadMetaSave, saveMetaSave } from '../storage';

describe('Floor Boss Progression, Skill Node Tree & Drop Deck', () => {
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

  it('enforces Skill Node Tree parent reachability, unlocks 6 deck slots, and unlocks elite gear', () => {
    const seeded = createDefaultSave();
    seeded.soulShards = 300;
    saveMetaSave(seeded);

    const engine = new SurvivorEngine(() => 0.25);

    // Child nodes cannot be purchased before parent is unlocked
    expect(engine.upgradeSkillNode('deck_slot_5')).toBe(false);
    expect(engine.upgradeSkillNode('starter_pack')).toBe(false);
    expect(engine.toggleDropDeckWeapon('blood_blade')).toBe(false);
    expect(engine.toggleDropDeckCore('core_vamp')).toBe(false);

    // Unlock Offense branch: atk_1 -> deck_slot_5 -> deck_slot_6 & unlock_blood
    expect(engine.upgradeSkillNode('atk_1')).toBe(true);
    expect(engine.upgradeSkillNode('deck_slot_5')).toBe(true);
    expect(engine.upgradeSkillNode('deck_slot_6')).toBe(true);
    expect(engine.upgradeSkillNode('unlock_blood')).toBe(true);

    // Unlock Loot branch: loot_rate -> starter_pack
    expect(engine.upgradeSkillNode('loot_rate')).toBe(true);
    expect(engine.upgradeSkillNode('starter_pack')).toBe(true);

    // Now blood_blade & core_vamp can be toggled into the Drop Deck
    expect(engine.toggleDropDeckWeapon('blood_blade')).toBe(true);
    expect(engine.toggleDropDeckCore('core_vamp')).toBe(true);
    expect(engine.meta.dropDeck.weapons).toContain('blood_blade');
    expect(engine.meta.dropDeck.cores).toContain('core_vamp');

    engine.startRun();
    expect(engine.deck.length).toBe(6);
    expect(engine.lootTray.length).toBeGreaterThanOrEqual(1);
  });

  it('strictly filters weapon and mod core drops to the configured Drop Deck', () => {
    let tick = 0;
    const seq = [0.71, 0.13, 0.89, 0.42, 0.61, 0.27, 0.94, 0.08, 0.55, 0.33];
    const engine = new SurvivorEngine(() => seq[tick++ % seq.length]);

    engine.applyDropDeckPreset({
      weapons: ['iron_sword', 'fire_staff'],
      cores: ['core_ignite', 'core_multi'],
    });

    const activeEvos = engine.getActiveDeckEvolutions().map((r) => r.resultWeaponId);
    expect(activeEvos).toEqual(['evo_laevateinn', 'evo_meteor_staff']);

    engine.startRun();
    // Starts lean with 1 starter weapon so growth leaps are clearly felt!
    expect(engine.deck[0]?.weaponId).toBe('iron_sword');
    expect(engine.deck[1]).toBeNull();
    expect(engine.lootTray.length).toBe(0);

    // ★1 fires 1 clean slash; ★2 merge fires immediately with 2 slashes; Ignite core tints orange!
    engine.enemies = [];
    engine.projectiles = [];
    engine.deck[0]!.cdRemaining = 0.01;
    engine.update(0.02);
    expect(engine.projectiles.length).toBe(1);

    engine.projectiles = [];
    engine.lootTray.push({
      uid: 'dup_sword',
      kind: 'weapon',
      weaponId: 'iron_sword',
      rarity: 'common',
    });
    expect(engine.starMergeSlot(0)).toBe(true);
    expect(engine.deck[0]!.stars).toBe(2);
    expect(engine.deck[0]!.cdRemaining).toBeLessThanOrEqual(0.05);
    engine.update(0.05);
    expect(engine.projectiles.length).toBe(2);

    engine.projectiles = [];
    engine.lootTray.push({
      uid: 'ignite_core',
      kind: 'core',
      coreId: 'core_ignite',
      rarity: 'rare',
    });
    expect(engine.socketCoreFromTray('ignite_core', 0)).toBe(true);
    expect(engine.deck[0]!.cdRemaining).toBeLessThanOrEqual(0.05);
    engine.update(0.05);
    expect(engine.projectiles.length).toBe(2);
    expect(engine.projectiles[0].color).toBe('#fb923c');

    engine.groundLoots = [];
    for (let i = 0; i < 60; i++) {
      engine.spawnLootDrop(engine.playerX + 100, engine.playerY, false);
    }

    const droppedWeapons = engine.groundLoots
      .filter((l) => l.payload.kind === 'weapon')
      .map((l) => (l.payload.kind === 'weapon' ? l.payload.weaponId : ''));
    const droppedCores = engine.groundLoots
      .filter((l) => l.payload.kind === 'core')
      .map((l) => (l.payload.kind === 'core' ? l.payload.coreId : ''));

    expect(droppedWeapons.length).toBeGreaterThan(0);
    expect(droppedCores.length).toBeGreaterThan(0);
    for (const w of droppedWeapons) {
      expect(['iron_sword', 'fire_staff']).toContain(w);
    }
    for (const c of droppedCores) {
      expect(['core_ignite', 'core_multi']).toContain(c);
    }
  });

  it('drops 2 guaranteed items on Golden Mimic death and triggers Phoenix Revive once on lethal damage', () => {
    const seeded = createDefaultSave();
    seeded.soulShards = 300;
    saveMetaSave(seeded);

    const engine = new SurvivorEngine(() => 0.4);
    expect(engine.upgradeSkillNode('vit_1')).toBe(true);
    expect(engine.upgradeSkillNode('regen_shield')).toBe(true);
    expect(engine.upgradeSkillNode('phoenix_revive')).toBe(true);

    engine.startRun();
    expect(engine.phoenixReviveAvailable).toBe(true);
    expect(engine.shield).toBe(25);

    // Golden Mimic drops 2 guaranteed loots when slain
    engine.enemies = [];
    engine.groundLoots = [];
    const trayBefore = engine.lootTray.length;
    const relicsBefore = engine.relics.size;
    const equippedBefore = engine.deck.filter(Boolean).length;
    const mimic = engine.spawnEnemy('mimic');
    mimic.x = engine.playerX + 60;
    mimic.y = engine.playerY;
    mimic.hp = 1;
    engine.deck[0] = engine.createEquippedWeapon('evo_laevateinn');
    engine.deck[0]!.cdRemaining = 0.01;
    engine.update(0.05);
    const totalDropsReceived =
      engine.groundLoots.length +
      (engine.lootTray.length - trayBefore) +
      (engine.relics.size - relicsBefore) +
      (engine.deck.filter(Boolean).length - equippedBefore);
    expect(totalDropsReceived).toBe(2);

    // Lethal hit activates Phoenix Revive at 60% HP
    engine.enemies = [];
    engine.groundLoots = [];
    engine.shield = 0;
    engine.hp = 10;
    engine.invulnTimer = 0;
    const killer = engine.spawnEnemy('boss_gold_dragon');
    killer.x = engine.playerX;
    killer.y = engine.playerY;
    killer.damage = 9999;
    engine.update(0.02);

    expect(engine.phase).toBe('combat');
    expect(engine.phoenixReviveAvailable).toBe(false);
    expect(engine.hp).toBeGreaterThanOrEqual(Math.round(engine.maxHp * 0.6));

    // Second lethal hit triggers gameover
    engine.invulnTimer = 0;
    engine.hp = 10;
    const killer2 = engine.spawnEnemy('boss_gold_dragon');
    killer2.x = engine.playerX;
    killer2.y = engine.playerY;
    killer2.damage = 9999;
    engine.update(0.02);
    expect(engine.phase).toBe('gameover');
  });
});
