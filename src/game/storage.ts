import { SANCTUARY_UPGRADES } from './catalog';
import type {
  CardId,
  MetaSaveData,
  ModCoreId,
  SanctuaryUpgradeId,
} from './types';

const STORAGE_KEY = 'relic_chain_save_v1';

export function createDefaultSave(): MetaSaveData {
  return {
    bestDistance: 0,
    lastDistance: 0,
    totalRuns: 0,
    soulShards: 0,
    upgrades: {
      deck_slots: 0,
      vitality: 0,
      attack_power: 0,
      loot_luck: 0,
      starter_core: 0,
      advanced_pool: 0,
    },
    discoveredCards: ['iron_sword', 'hunter_bow'],
    discoveredCores: [],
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
      bestDistance:
        typeof parsed.bestDistance === 'number' ? parsed.bestDistance : 0,
      lastDistance:
        typeof parsed.lastDistance === 'number' ? parsed.lastDistance : 0,
      totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
      soulShards:
        typeof parsed.soulShards === 'number' ? parsed.soulShards : 0,
      upgrades: {
        ...base.upgrades,
        ...(parsed.upgrades ?? {}),
      },
      discoveredCards: Array.isArray(parsed.discoveredCards)
        ? (parsed.discoveredCards as CardId[])
        : base.discoveredCards,
      discoveredCores: Array.isArray(parsed.discoveredCores)
        ? (parsed.discoveredCores as ModCoreId[])
        : base.discoveredCores,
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
    // Ignore storage quota / private mode errors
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
