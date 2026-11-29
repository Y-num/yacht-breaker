import { beforeEach, describe, expect, it } from 'vitest';
import { AutoBattlerEngine } from '../engine';
import { createDefaultSave, loadMetaSave, saveMetaSave } from '../storage';

describe('Expedition Milestones & Sanctuary Meta-Progression', () => {
  beforeEach(() => {
    saveMetaSave(createDefaultSave());
  });

  it('awards bonus shards & loot when surpassing previous and best run distances', () => {
    const seeded = createDefaultSave();
    seeded.lastDistance = 10;
    seeded.bestDistance = 12;
    saveMetaSave(seeded);

    const engine = new AutoBattlerEngine(() => 0.2);
    engine.startExpedition();
    expect(engine.prevLastDistance).toBe(10);
    expect(engine.prevBestDistance).toBe(12);
    expect(engine.passedLastRecord).toBe(false);
    expect(engine.passedBestRecord).toBe(false);

    // March past 13m (first encounter is at 15m)
    for (let i = 0; i < 20; i++) {
      engine.update(0.05);
    }

    expect(engine.distance).toBeGreaterThan(12);
    expect(engine.passedLastRecord).toBe(true);
    expect(engine.passedBestRecord).toBe(true);
    expect(engine.recordBonusShards).toBe(8); // +3 last +5 best
    expect(engine.lootBag.length).toBeGreaterThanOrEqual(1);

    // Retreat and verify save updated
    engine.retreatExpedition();
    expect(engine.phase).toBe('gameover');
    const saved = loadMetaSave();
    expect(saved.bestDistance).toBeGreaterThanOrEqual(12);
    expect(saved.soulShards).toBeGreaterThanOrEqual(12);
  });

  it('unlocks extra deck slots and starter cores via Sanctuary upgrades', () => {
    const seeded = createDefaultSave();
    seeded.soulShards = 200;
    saveMetaSave(seeded);

    const engine = new AutoBattlerEngine(() => 0.2);
    expect(engine.buySanctuaryUpgrade('deck_slots')).toBe(true);
    expect(engine.buySanctuaryUpgrade('deck_slots')).toBe(true);
    expect(engine.buySanctuaryUpgrade('starter_core')).toBe(true);

    engine.startExpedition();
    expect(engine.deck.length).toBe(6);
    expect(engine.lootBag.some((i) => i.kind === 'core')).toBe(true);
  });

  it('triggers Boss Relic 3-choice draft when a 100m Boss is defeated', () => {
    const engine = new AutoBattlerEngine(() => 0.2);
    engine.startExpedition();

    // Jump to 100m Boss encounter
    engine.distance = 100;
    engine.nextEncounterDist = 100;
    engine.update(0.05);

    const boss = engine.enemies.find((e) => e.isBoss);
    expect(boss).toBeDefined();

    // Equip mythic weapon and defeat boss
    engine.deck[0] = engine.createCardInstance('evo_laevateinn', 3);
    boss!.hp = 1;
    boss!.shield = 0;
    engine.deck[0]!.cdRemaining = 0.01;
    engine.update(0.05);

    expect(engine.phase).toBe('boss_relic');
    expect(engine.relicChoices.length).toBe(3);

    const chosen = engine.relicChoices[0];
    expect(engine.chooseBossRelic(chosen)).toBe(true);
    expect(engine.relics.has(chosen)).toBe(true);
    expect(engine.phase).toBe('expedition');
  });
});
