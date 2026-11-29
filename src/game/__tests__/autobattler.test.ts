import { beforeEach, describe, expect, it } from 'vitest';
import { EVOLUTION_RECIPES } from '../catalog';
import { AutoBattlerEngine } from '../engine';
import { createDefaultSave, saveMetaSave } from '../storage';

describe('AutoBattlerEngine Deck, Sockets, Merge & Evolutions', () => {
  beforeEach(() => {
    saveMetaSave(createDefaultSave());
  });

  it('starts expedition with 4 deck slots and marches into auto-combat', () => {
    const engine = new AutoBattlerEngine(() => 0.25);
    engine.startExpedition();

    expect(engine.phase).toBe('expedition');
    expect(engine.deck.length).toBe(4);
    expect(engine.deck[0]?.cardId).toBe('iron_sword');
    expect(engine.deck[1]?.cardId).toBe('hunter_bow');

    // Simulate marching and fighting first encounter
    for (let i = 0; i < 160; i++) {
      engine.update(0.05);
    }

    expect(engine.distance).toBeGreaterThan(14);
    expect(engine.totalCastsCount).toBeGreaterThan(0);
  });

  it('sockets up to 2 cores, rotates oldest core back to bag, and applies haste cooldown reduction', () => {
    const engine = new AutoBattlerEngine(() => 0.3);
    engine.startExpedition();

    const baseCd = engine.deck[0]!.cdTotal;
    engine.lootBag.push(
      { uid: 'c1', kind: 'core', coreId: 'core_haste' },
      { uid: 'c2', kind: 'core', coreId: 'core_venom' },
      { uid: 'c3', kind: 'core', coreId: 'core_crit' }
    );

    expect(engine.socketCoreToDeckCard('c1', 0)).toBe(true);
    expect(engine.deck[0]!.cdTotal).toBeLessThan(baseCd);

    expect(engine.socketCoreToDeckCard('c2', 0)).toBe(true);
    expect(engine.deck[0]!.cores).toEqual(['core_haste', 'core_venom']);

    // Socketing a 3rd core pops core_haste back into lootBag
    expect(engine.socketCoreToDeckCard('c3', 0)).toBe(true);
    expect(engine.deck[0]!.cores).toEqual(['core_venom', 'core_crit']);
    expect(
      engine.lootBag.some((i) => i.kind === 'core' && i.coreId === 'core_haste')
    ).toBe(true);
  });

  it('merges duplicate cards in lootBag up to 3 stars and salvages unwanted loot', () => {
    const engine = new AutoBattlerEngine(() => 0.3);
    engine.startExpedition();
    engine.hp = 60;

    engine.lootBag.push({
      uid: 'dup1',
      kind: 'card',
      card: engine.createCardInstance('iron_sword', 1),
    });
    expect(engine.canStarMergeDeckCard(0)).toBe('dup1');
    expect(engine.starMergeDeckCard(0)).toBe(true);
    expect(engine.deck[0]!.stars).toBe(2);

    engine.lootBag.push({
      uid: 'dup2',
      kind: 'card',
      card: engine.createCardInstance('iron_sword', 1),
    });
    expect(engine.starMergeDeckCard(0)).toBe(true);
    expect(engine.deck[0]!.stars).toBe(3);

    // Cannot merge past 3 stars
    engine.lootBag.push({
      uid: 'dup3',
      kind: 'card',
      card: engine.createCardInstance('iron_sword', 1),
    });
    expect(engine.canStarMergeDeckCard(0)).toBeNull();

    // Salvage dup3 for permanent run ATK bonus & heal
    const prevHp = engine.hp;
    expect(engine.salvageLootItem('dup3')).toBe(true);
    expect(engine.forgeAtkBonus).toBeGreaterThan(0);
    expect(engine.hp).toBeGreaterThan(prevHp);
  });

  it('evolves all 6 mythic weapon recipes cleanly', () => {
    const engine = new AutoBattlerEngine(() => 0.3);
    engine.startExpedition();

    for (const recipe of EVOLUTION_RECIPES) {
      engine.deck[0] = engine.createCardInstance(recipe.baseCardId, 2);
      engine.lootBag = [
        { uid: 'cat_core', kind: 'core', coreId: recipe.requiredCoreId },
      ];

      const detected = engine.getAvailableEvolution(0);
      expect(detected?.resultCardId).toBe(recipe.resultCardId);

      expect(engine.evolveDeckCard(0)).toBe(true);
      expect(engine.deck[0]!.cardId).toBe(recipe.resultCardId);
      expect(engine.deck[0]!.stars).toBe(2); // Preserves star upgrades!
      expect(engine.lootBag.length).toBe(0);
    }
  });

  it('triggers neighbor synergies (Holy Bell buff & Venom Dagger follow-up)', () => {
    const engine = new AutoBattlerEngine(() => 0.5);
    engine.startExpedition();

    // Place holy_bell in slot 0 and iron_sword in slot 1
    engine.deck[0] = engine.createCardInstance('holy_bell', 1);
    engine.deck[1] = engine.createCardInstance('iron_sword', 1);
    engine.deck[0]!.cdRemaining = 0.01;
    engine.deck[1]!.cdRemaining = 10;

    // Advance into first encounter so enemies exist
    engine.distance = 16;
    engine.update(0.05); // spawns encounter
    engine.update(0.05); // fires holy_bell

    expect(engine.deck[1]!.buffNextMult).toBe(1.5);

    // Place venom_dagger in slot 0 and fire slot 1 -> triggers poison dart on enemy[0]
    engine.deck[0] = engine.createCardInstance('venom_dagger', 1);
    engine.deck[0]!.cdRemaining = 10;
    engine.deck[1]!.cdRemaining = 0.01;
    const prevPoison = engine.enemies[0]?.poison ?? 0;
    engine.update(0.05);
    if (engine.enemies[0]) {
      expect(engine.enemies[0].poison).toBeGreaterThan(prevPoison);
    }
  });
});
