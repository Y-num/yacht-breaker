import { SANCTUARY_UPGRADES } from './catalog';
import type { MetaSaveData, SanctuaryUpgradeId, WeaponId } from './types';

const STORAGE_KEY = 'survivor_chain_save_v2';

export function createDefaultSave(): MetaSaveData {
  return {
    bestTimeSec: 0,
    lastTimeSec: 0,
    bestKills: 0,
    totalRuns: 0,
    soulShards: 0,
    upgrades: {
      deck_slots: 0,
      vitality: 0,
      attack_power: 0,
      move_magnet: 0,
      haste_mastery: 0,
      starter_core: 0,
    },
    discoveredWeapons: ['iron_sword'],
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
      bestTimeSec: typeof parsed.bestTimeSec === 'number' ? parsed.bestTimeSec : 0,
      lastTimeSec: typeof parsed.lastTimeSec === 'number' ? parsed.lastTimeSec : 0,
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

export function formatTimeMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}
