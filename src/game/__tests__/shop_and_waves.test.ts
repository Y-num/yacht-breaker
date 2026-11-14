import { describe, expect, it } from 'vitest';
import { RELICS } from '../catalog';
import { GameEngine, MAX_STORY_WAVE } from '../engine';
import { generateShopOffers, pickLevelUpPerks } from '../shop';
import type { RelicId } from '../types';

describe('Shop and Progression', () => {
  it('generates 6 valid shop offers and excludes already-owned relics', () => {
    const allRelics = Object.keys(RELICS) as RelicId[];
    const almostAll = new Set<RelicId>(allRelics.slice(0, allRelics.length - 1));
    const lastRelic = allRelics[allRelics.length - 1];

    const offers = generateShopOffers(3, almostAll);
    expect(offers.length).toBe(6);

    const relicOffer = offers.find((o) => o.kind === 'relic');
    expect(relicOffer).toBeDefined();
    if (relicOffer && relicOffer.kind === 'relic') {
      expect(relicOffer.relicId).toBe(lastRelic);
    }

    // When all relics are owned, replaces relic slot with a second hand scroll
    const allOwned = new Set<RelicId>(allRelics);
    const fullOffers = generateShopOffers(5, allOwned);
    expect(fullOffers.length).toBe(6);
    expect(fullOffers.some((o) => o.kind === 'relic')).toBe(false);
  });

  it('picks 3 unique level-up perks and applies perk effects cleanly', () => {
    const perks = pickLevelUpPerks(3);
    expect(perks.length).toBe(3);
    expect(new Set(perks.map((p) => p.id)).size).toBe(3);

    const engine = new GameEngine();
    engine.startNewRun('gambler');
    engine.phase = 'level_up';
    const prevLocks = engine.maxLocks;
    engine.chooseLevelUpPerk('lock_slot');
    expect(engine.maxLocks).toBe(prevLocks + 1);
    expect(engine.phase).toBe('combat');

    engine.phase = 'level_up';
    const prevMaxHp = engine.maxHp;
    engine.chooseLevelUpPerk('max_hp');
    expect(engine.maxHp).toBe(prevMaxHp + 25);
  });

  it('spawns Wave 10 Boss, triggers Victory when defeated, and enters Endless mode', () => {
    const engine = new GameEngine();
    engine.startNewRun('straight');
    engine.startWave(MAX_STORY_WAVE);

    // Advance past 3s so Boss spawns
    for (let i = 0; i < 70; i++) {
      engine.update(0.05);
    }

    const boss = engine.enemies.find((e) => e.isBoss);
    expect(boss).toBeDefined();

    // Remove boss to simulate defeating it
    engine.enemies = engine.enemies.filter((e) => !e.isBoss);
    engine.update(0.05);

    expect(engine.phase).toBe('victory');

    engine.continueEndlessMode();
    expect(engine.isEndless).toBe(true);
    expect(engine.phase).toBe('shop');

    engine.continueNextWaveFromShop();
    expect(engine.phase).toBe('combat');
    expect(engine.wave).toBe(11);
  });
});
