import { MOD_CORES, SKILL_NODE_MAP, SKILL_NODES, WEAPONS } from './catalog';
import type {
  DropDeckConfig,
  MetaSaveData,
  ModCoreId,
  SkillNodeId,
  WeaponId,
} from './types';

const STORAGE_KEY = 'relic_survivor_nodes_save_v4';

export const MIN_DECK_WEAPONS = 2;
export const MAX_DECK_WEAPONS = 5;
export const MIN_DECK_CORES = 2;
export const MAX_DECK_CORES = 5;

export function createDefaultNodes(): Record<SkillNodeId, number> {
  const map = {} as Record<SkillNodeId, number>;
  for (const n of SKILL_NODES) {
    map[n.id] = n.id === 'origin' ? 1 : 0;
  }
  return map;
}

export function createDefaultDropDeck(): DropDeckConfig {
  return {
    weapons: ['iron_sword', 'hunter_bow', 'venom_dagger', 'fire_staff'],
    cores: ['core_ignite', 'core_chain', 'core_venom', 'core_multi'],
  };
}

export function createDefaultSave(): MetaSaveData {
  return {
    bestFloor: 0,
    lastFloor: 0,
    bestKills: 0,
    totalRuns: 0,
    soulShards: 10, // Small starter shard grant so players can test activating their first node right away!
    nodes: createDefaultNodes(),
    dropDeck: createDefaultDropDeck(),
    discoveredWeapons: ['iron_sword', 'hunter_bow'],
  };
}

let memoryFallback: MetaSaveData = createDefaultSave();

export function isWeaponUnlocked(
  weaponId: WeaponId,
  nodes: Record<SkillNodeId, number>
): boolean {
  const def = WEAPONS[weaponId];
  if (!def || def.isEvolved) return false;
  if (!def.unlockNodeId) return true;
  return (nodes[def.unlockNodeId] ?? 0) > 0;
}

export function isCoreUnlocked(
  coreId: ModCoreId,
  nodes: Record<SkillNodeId, number>
): boolean {
  const def = MOD_CORES[coreId];
  if (!def) return false;
  if (!def.unlockNodeId) return true;
  return (nodes[def.unlockNodeId] ?? 0) > 0;
}

export function isNodeReachable(
  nodeId: SkillNodeId,
  nodes: Record<SkillNodeId, number>
): boolean {
  const def = SKILL_NODE_MAP[nodeId];
  if (!def) return false;
  if (!def.parentId) return true;
  return (nodes[def.parentId] ?? 0) > 0;
}

export function getSkillNodeCost(
  nodeId: SkillNodeId,
  currentLevel: number
): number {
  const def = SKILL_NODE_MAP[nodeId];
  if (!def) return 999;
  return def.baseCost + currentLevel * def.costStep;
}

export function sanitizeDropDeck(
  deck: Partial<DropDeckConfig> | undefined,
  nodes: Record<SkillNodeId, number>
): DropDeckConfig {
  const fallback = createDefaultDropDeck();
  const rawWeapons = Array.isArray(deck?.weapons) ? deck.weapons : fallback.weapons;
  const rawCores = Array.isArray(deck?.cores) ? deck.cores : fallback.cores;

  const weapons = Array.from(new Set(rawWeapons))
    .filter((id) => isWeaponUnlocked(id, nodes))
    .slice(0, MAX_DECK_WEAPONS);
  if (weapons.length < MIN_DECK_WEAPONS) {
    for (const w of fallback.weapons) {
      if (!weapons.includes(w) && isWeaponUnlocked(w, nodes)) weapons.push(w);
      if (weapons.length >= MIN_DECK_WEAPONS) break;
    }
  }

  const cores = Array.from(new Set(rawCores))
    .filter((id) => isCoreUnlocked(id, nodes))
    .slice(0, MAX_DECK_CORES);
  if (cores.length < MIN_DECK_CORES) {
    for (const c of fallback.cores) {
      if (!cores.includes(c) && isCoreUnlocked(c, nodes)) cores.push(c);
      if (cores.length >= MIN_DECK_CORES) break;
    }
  }

  return { weapons, cores };
}

export function loadMetaSave(): MetaSaveData {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return structuredClone(memoryFallback);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw) as Partial<MetaSaveData>;
    const base = createDefaultSave();
    const nodes = {
      ...base.nodes,
      ...(parsed.nodes ?? {}),
      origin: 1,
    };
    return {
      bestFloor: typeof parsed.bestFloor === 'number' ? parsed.bestFloor : 0,
      lastFloor: typeof parsed.lastFloor === 'number' ? parsed.lastFloor : 0,
      bestKills: typeof parsed.bestKills === 'number' ? parsed.bestKills : 0,
      totalRuns: typeof parsed.totalRuns === 'number' ? parsed.totalRuns : 0,
      soulShards:
        typeof parsed.soulShards === 'number' ? parsed.soulShards : base.soulShards,
      nodes,
      dropDeck: sanitizeDropDeck(parsed.dropDeck, nodes),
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
