import { SANCTUARY_UPGRADES } from './catalog';
import type { MetaSaveData, SanctuaryUpgradeId, WeaponId } from './types';

const STORAGE_KEY = 'relic_survivor_save_v3';

export function createDefaultSave(): MetaSaveData {
  return {
    bestFloor: 0,
    lastFloor: 0,
    bestKills: 0,
    totalRuns: 0,
    soulShards: 0,
    upgrades: {
      deck_slots: 0,
      vitality: 0,
      attack_power: 0,
      loot_fortune: 0,
      haste_mastery: 0,
      starter_core: 0,
    },
    discoveredWeapons: ['iron_sword', 'hunter_bow'],
  };
}

let memoryFallback: MetaSaveData = createDefaultSave();

export function loadMetaSave(): MetaSaveData {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return structuredClone(memoryFallback);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw) as Partial<MetaSaveData>;
    const base = createDefaultSave();
    return {
      bestFloor: typeof parsed.bestFloor === 'number' ? parsed.bestFloor : 0,
      lastFloor: typeof parsed.lastFloor === 'number' ? parsed.lastFloor : 0,
      bestKills: typeof parsed.bestKills === 'number' ? parsed.bestKills : 0,
      totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
      soulShards: typeof parsed.soulShards === 'number' ? parsed.soulShards : 0,
      upgrades: {
        ...base.upgrades,
        ...(parsed.upgrades ?? {}),
      },
      discoveredWeapons: Array.isArray(parsed.discoveredWeapons)
        ? (parsed.discoveredWeapons as WeaponId[])
        : base.discoveredWeapons,
    };
  } catch {
    return createDefaultSave();
  }
}

export function saveMetaSave(data: MetaSaveData): void {
  memoryFallback = structuredClone(data);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage errors
  }
}

export function getUpgradeCost(
  id: SanctuaryUpgradeId,
  currentLevel: number
): number {
  const def = SANCTUARY_UPGRADES.find((u) => u.id === id);
  if (!def) return 999;
  return def.baseCost + currentLevel * def.costStep;
}
