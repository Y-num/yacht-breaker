import { beforeEach, describe, expect, it } from 'vitest';
import { EVOLUTION_RECIPES } from '../catalog';
import { SurvivorEngine } from '../engine';
import { createDefaultSave, saveMetaSave } from '../storage';

describe('SurvivorEngine Arena, Weapon Deck, Cores & Evolutions', () => {
  beforeEach(() => {
    saveMetaSave(createDefaultSave());
  });

  it('spawns initial swarm and fires auto-weapons in 2D arena combat', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();

    expect(engine.phase).toBe('combat');
    expect(engine.deck.length).toBe(1);
    expect(engine.deck[0].weaponId).toBe('iron_sword');
    expect(engine.enemies.length).toBeGreaterThanOrEqual(4);

    for (let i = 0; i < 40; i++) {
      engine.update(0.05);
    }

    expect(engine.elapsedSec).toBeGreaterThan(1.5);
  });

  it('surfaces guaranteed Mythic Evolution in draft for all 6 weapon + core recipes', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();

    for (const recipe of EVOLUTION_RECIPES) {
      const base = engine.createEquippedWeapon(recipe.baseWeaponId);
      base.stars = 2;
      base.cores = [recipe.requiredCoreId, 'core_giant'];
      engine.deck = [base];

      engine.openDraft(true);
      expect(engine.phase).toBe('draft');
      const evoOpt = engine.draftOptions.find((o) => o.kind === 'evolution');
      expect(evoOpt).toBeDefined();
      if (evoOpt && evoOpt.kind === 'evolution') {
        expect(evoOpt.recipe.resultWeaponId).toBe(recipe.resultWeaponId);
        expect(engine.selectDraftOption(evoOpt.uid)).toBe(true);
        expect(engine.deck[0].weaponId).toBe(recipe.resultWeaponId);
        // Preserves stars & second core!
        expect(engine.deck[0].stars).toBe(2);
        expect(engine.deck[0].cores).toEqual(['core_giant']);
      }
    }
  });

  it('triggers poison death-nova chain explosion when poisoned enemy dies', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();
    engine.enemies = [];

    const a = engine.spawnEnemy('slime');
    const b = engine.spawnEnemy('slime');
    a.x = 600;
    a.y = 600;
    a.poison = 5;
    a.hp = 1;

    b.x = 630;
    b.y = 600;
    const prevBHp = b.hp;

    // Trigger poison DoT tick
    for (let i = 0; i < 20; i++) {
      engine.update(0.05);
    }

    expect(b.hp).toBeLessThan(prevBHp);
    expect(b.poison).toBeGreaterThan(0);
  });

  it('computes orbital shield positions and supports deck reordering', () => {
    const engine = new SurvivorEngine(() => 0.3);
    engine.startRun();

    const shieldWpn = engine.createEquippedWeapon('iron_shield');
    shieldWpn.cores = ['core_multi'];
    engine.deck.push(shieldWpn);

    const orbs = engine.getOrbitalPositions(shieldWpn);
    expect(orbs.length).toBe(4); // 2 base + 2 from core_multi

    expect(engine.swapDeckOrder(0, 1)).toBe(true);
    expect(engine.deck[0].weaponId).toBe('iron_shield');
  });
});
