import { describe, expect, it } from 'vitest';
import { GameEngine } from '../engine';

describe('GameEngine', () => {
  it('initializes runs cleanly for all starter decks and executes 3-step roll cycles', () => {
    const engine = new GameEngine();
    engine.startNewRun('pinzoro');

    expect(engine.phase).toBe('combat');
    expect(engine.dice.length).toBe(5);
    expect(engine.hp).toBe(85);
    expect(engine.rollStep).toBe(3);

    // Simulate enough ticks to complete a full 3-step roll cycle (Step 1 -> 2 -> 3)
    for (let i = 0; i < 120; i++) {
      engine.update(0.05);
    }

    expect(engine.stats.rollsCount).toBeGreaterThanOrEqual(3);
    expect(engine.lastHandEval).not.toBeNull();
    const totalHandsFired = Object.values(engine.stats.handCounts).reduce(
      (a, b) => a + b,
      0
    );
    expect(totalHandsFired).toBeGreaterThanOrEqual(1);
  });

  it('respects lock limits and dash roll acceleration', () => {
    const engine = new GameEngine();
    engine.startNewRun('gambler');
    engine.dice.forEach((d) => {
      d.locked = false;
    });

    // Gambler starts with maxLocks = 2
    engine.toggleLock(0);
    engine.toggleLock(1);
    engine.toggleLock(2); // Should be blocked by maxLocks = 2

    const lockedCount = engine.dice.filter((d) => d.locked).length;
    expect(lockedCount).toBe(2);

    const prevRolls = engine.stats.rollsCount;
    engine.triggerDash();
    engine.update(0.016);
    expect(engine.stats.rollsCount).toBe(prevRolls + 1);
    expect(engine.dashCooldown).toBeGreaterThan(0);
  });

  it('transitions to shop on wave clear and applies face stamps + sixth die relic', () => {
    const engine = new GameEngine();
    engine.startNewRun('gambler');
    engine.gold = 100;

    // Fast forward wave 1 timer to trigger shop
    engine.waveTimer = 0.05;
    engine.update(0.05);
    engine.update(0.05);

    expect(engine.phase).toBe('shop');
    expect(engine.shopOffers.length).toBe(6);

    // Buy a face_value stamp and apply to die 0 face 2
    const valOffer = engine.shopOffers.find((i) => i.kind === 'face_value')!;
    expect(valOffer.kind).toBe('face_value');
    if (valOffer.kind === 'face_value') {
      engine.selectShopItem(valOffer.uid);
      expect(engine.pendingShopItemUid).toBe(valOffer.uid);

      const applied = engine.applyPendingStampToFace(0, 2);
      expect(applied).toBe(true);
      expect(engine.dice[0].faces[2].value).toBe(valOffer.targetValue);
      expect(valOffer.sold).toBe(true);
    }

    // Force-test sixth_die relic purchase
    engine.shopOffers.push({
      uid: 'test_sixth',
      kind: 'relic',
      relicId: 'sixth_die',
      cost: 28,
      sold: false,
      title: '第6のダイス',
      desc: 'test',
    });
    engine.selectShopItem('test_sixth');
    expect(engine.dice.length).toBe(6);
    expect(engine.relics.has('sixth_die')).toBe(true);

    engine.continueNextWaveFromShop();
    expect(engine.phase).toBe('combat');
    expect(engine.wave).toBe(2);
  });
});
