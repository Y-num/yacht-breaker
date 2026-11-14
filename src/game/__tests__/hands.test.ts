import { describe, expect, it } from 'vitest';
import { createStandardDie } from '../dice';
import { evaluateFaces, suggestAutoLocks, type EvalContext } from '../hands';
import type { DieFace, FaceMod, FaceValue, HandId, RelicId } from '../types';

function makeFaces(vals: FaceValue[], mods: FaceMod[] = []): DieFace[] {
  return vals.map((value, i) => ({
    value,
    mod: mods[i] ?? 'none',
  }));
}

function makeCtx(overrides: Partial<EvalContext> = {}): EvalContext {
  const handLevels: Record<HandId, number> = {
    high_card: 1,
    one_pair: 1,
    two_pair: 1,
    three_kind: 1,
    small_straight: 1,
    full_house: 1,
    large_straight: 1,
    four_kind: 1,
    yacht: 1,
  };
  return {
    handLevels,
    relics: new Set<RelicId>(),
    gold: 0,
    lockedCount: 0,
    lastHandId: null,
    ...overrides,
  };
}

describe('evaluateFaces', () => {
  it('classifies all standard Yacht hands accurately', () => {
    const ctx = makeCtx();
    expect(evaluateFaces(makeFaces([1, 2, 3, 5, 6]), ctx).handId).toBe('high_card');
    expect(evaluateFaces(makeFaces([2, 2, 4, 5, 6]), ctx).handId).toBe('one_pair');
    expect(evaluateFaces(makeFaces([2, 2, 5, 5, 6]), ctx).handId).toBe('two_pair');
    expect(evaluateFaces(makeFaces([4, 4, 4, 2, 6]), ctx).handId).toBe('three_kind');
    expect(evaluateFaces(makeFaces([1, 2, 3, 4, 6]), ctx).handId).toBe('small_straight');
    expect(evaluateFaces(makeFaces([3, 3, 3, 5, 5]), ctx).handId).toBe('full_house');
    expect(evaluateFaces(makeFaces([2, 3, 4, 5, 6]), ctx).handId).toBe('large_straight');
    expect(evaluateFaces(makeFaces([6, 6, 6, 6, 2]), ctx).handId).toBe('four_kind');
    expect(evaluateFaces(makeFaces([5, 5, 5, 5, 5]), ctx).handId).toBe('yacht');
  });

  it('optimally assigns wild faces to form the strongest possible hand', () => {
    const ctx = makeCtx();

    // 4 sixes + 1 wild -> Yacht!
    const y = evaluateFaces(
      makeFaces([6, 6, 6, 6, 2], ['none', 'none', 'none', 'none', 'wild']),
      ctx
    );
    expect(y.handId).toBe('yacht');
    expect(y.resolvedValues).toEqual([6, 6, 6, 6, 6]);

    // [1, 2, 4, 5] + 1 wild -> Large Straight [1, 2, 3, 4, 5]!
    const ls = evaluateFaces(
      makeFaces([1, 2, 4, 5, 1], ['none', 'none', 'none', 'none', 'wild']),
      ctx
    );
    expect(ls.handId).toBe('large_straight');

    // 4 wilds + 1 three -> Yacht of 3s
    const w4 = evaluateFaces(
      makeFaces([3, 1, 2, 4, 5], ['none', 'wild', 'wild', 'wild', 'wild']),
      ctx
    );
    expect(w4.handId).toBe('yacht');
    expect(w4.resolvedValues).toEqual([3, 3, 3, 3, 3]);
  });

  it('applies rule-bending relics (clover, mirror_bowl, pinzoro_seal, chinchiro_soul)', () => {
    // Clover: 3-card run -> small_straight, 4-card run -> large_straight
    const cloverCtx = makeCtx({ relics: new Set<RelicId>(['clover']) });
    expect(evaluateFaces(makeFaces([1, 2, 3, 6, 6]), cloverCtx).handId).toBe(
      'small_straight'
    );
    expect(evaluateFaces(makeFaces([2, 3, 4, 5, 2]), cloverCtx).handId).toBe(
      'large_straight'
    );

    // Mirror Bowl: Two Pair -> Full House
    const mirrorCtx = makeCtx({ relics: new Set<RelicId>(['mirror_bowl']) });
    expect(evaluateFaces(makeFaces([4, 4, 2, 2, 6]), mirrorCtx).handId).toBe(
      'full_house'
    );

    // Pinzoro Seal: 1s multiply by 2.5x
    const pinzoroCtx = makeCtx({ relics: new Set<RelicId>(['pinzoro_seal']) });
    const ev1 = evaluateFaces(makeFaces([1, 1, 3, 4, 6]), pinzoroCtx);
    const ev6 = evaluateFaces(makeFaces([6, 6, 3, 4, 2]), pinzoroCtx);
    expect(ev1.isPinzoro).toBe(true);
    expect(ev1.totalMult).toBeGreaterThan(ev6.totalMult);

    // Chinchiro Soul: detects 1-2-3 & 4-5-6
    const chinCtx = makeCtx({ relics: new Set<RelicId>(['chinchiro_soul']) });
    const hifumi = evaluateFaces(makeFaces([1, 2, 3, 1, 6]), chinCtx);
    expect(hifumi.hasHifumi).toBe(true);
    expect(hifumi.bonusMult).toBeGreaterThan(1.5);
  });

  it('tracks face mod triggers (gold, bomb, pierce, vamp, cursed)', () => {
    const ctx = makeCtx();
    const res = evaluateFaces(
      makeFaces([6, 6, 2, 4, 5], ['gold', 'bomb', 'pierce', 'vamp', 'cursed']),
      ctx
    );
    expect(res.goldEarned).toBe(2);
    expect(res.bombCount).toBe(1);
    expect(res.pierceCount).toBe(2);
    expect(res.healAmount).toBe(1);
    expect(res.selfDamage).toBe(1);
    expect(res.bonusMult).toBeGreaterThan(2.5);
  });

  it('supports 6 dice cleanly (Sixth Die relic)', () => {
    const ctx = makeCtx();
    const sixDice = evaluateFaces(makeFaces([2, 2, 2, 2, 2, 5]), ctx);
    expect(sixDice.handId).toBe('yacht');
  });
});

describe('suggestAutoLocks', () => {
  it('locks matching groups and wilds up to maxLocks', () => {
    const dice = [
      createStandardDie(0),
      createStandardDie(1),
      createStandardDie(2),
      createStandardDie(3),
      createStandardDie(4),
    ];
    // Force [6, 6, 6, 2, 4]
    dice[0].currentFaceIndex = 5;
    dice[1].currentFaceIndex = 5;
    dice[2].currentFaceIndex = 5;
    dice[3].currentFaceIndex = 1;
    dice[4].currentFaceIndex = 3;

    const locks = suggestAutoLocks(dice, 3, new Set());
    expect(locks).toEqual([0, 1, 2]);
  });

  it('respects maxLocks cap', () => {
    const dice = [
      createStandardDie(0),
      createStandardDie(1),
      createStandardDie(2),
      createStandardDie(3),
      createStandardDie(4),
    ];
    dice.forEach((d) => {
      d.currentFaceIndex = 5;
    });
    const locks = suggestAutoLocks(dice, 2, new Set());
    expect(locks.length).toBe(2);
  });
});
