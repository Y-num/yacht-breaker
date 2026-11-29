export type SkillTag = 'slash' | 'fire' | 'shock' | 'poison' | 'guard' | 'blood';

export type CardId =
  | 'iron_sword'
  | 'hunter_bow'
  | 'venom_dagger'
  | 'iron_shield'
  | 'fire_staff'
  | 'blood_blade'
  | 'twin_fang'
  | 'thunder_lance'
  | 'plague_flask'
  | 'arcane_tome'
  | 'spiked_buckler'
  | 'holy_bell'
  | 'evo_laevateinn'
  | 'evo_astra'
  | 'evo_reaper_fang'
  | 'evo_aegis'
  | 'evo_blood_scythe'
  | 'evo_meteor_staff';

export type ModCoreId =
  | 'core_multi'
  | 'core_haste'
  | 'core_venom'
  | 'core_ignite'
  | 'core_chain'
  | 'core_vamp'
  | 'core_crit'
  | 'core_barrier';

export type RelicId =
  | 'berserk_torc'
  | 'alchemist_vial'
  | 'perpetual_gear'
  | 'thorn_mail'
  | 'greed_crown'
  | 'opening_horn'
  | 'chain_prism'
  | 'blood_chalice'
  | 'ancient_anvil'
  | 'wind_boots';

export type SanctuaryUpgradeId =
  | 'deck_slots'
  | 'vitality'
  | 'attack_power'
  | 'loot_luck'
  | 'starter_core'
  | 'advanced_pool';

export interface CardDef {
  id: CardId;
  name: string;
  icon: string;
  sprite: string;
  tag: SkillTag;
  rarity: 'common' | 'rare' | 'mythic';
  isEvolved?: boolean;
  requiresAdvancedPool?: boolean;
  cooldown: number;
  baseDamage: number;
  hits: number;
  shieldGain: number;
  healGain: number;
  selfDamage: number;
  poisonApply: number;
  burnApply: number;
  shockApply: number;
  critBonus: number;
  aoe: boolean;
  color: string;
  desc: string;
  chainDesc?: string;
}

export interface ModCoreDef {
  id: ModCoreId;
  name: string;
  icon: string;
  sprite: string;
  shortName: string;
  color: string;
  desc: string;
}

export interface EvolutionRecipe {
  baseCardId: CardId;
  requiredCoreId: ModCoreId;
  resultCardId: CardId;
  hint: string;
}

export interface RelicDef {
  id: RelicId;
  name: string;
  icon: string;
  sprite: string;
  desc: string;
}

export interface SanctuaryUpgradeDef {
  id: SanctuaryUpgradeId;
  name: string;
  icon: string;
  sprite: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  desc: (level: number) => string;
}

export interface CardInstance {
  uid: string;
  cardId: CardId;
  stars: 1 | 2 | 3;
  cores: ModCoreId[];
  cdRemaining: number;
  cdTotal: number;
  buffNextMult: number;
  flashTimer: number;
}

export type LootItem =
  | {
      uid: string;
      kind: 'card';
      card: CardInstance;
    }
  | {
      uid: string;
      kind: 'core';
      coreId: ModCoreId;
    };

export type EnemyArchetype =
  | 'slime'
  | 'goblin'
  | 'knight'
  | 'pyromancer'
  | 'elite_ogre'
  | 'boss_dragon';

export interface EnemyUnit {
  id: number;
  archetype: EnemyArchetype;
  name: string;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  shield: number;
  attack: number;
  attackCd: number;
  attackInterval: number;
  speed: number;
  poison: number;
  burn: number;
  shock: number;
  hitFlash: number;
  attackAnim: number;
  isElite: boolean;
  isBoss: boolean;
  color: string;
}

export interface VisualProjectile {
  x: number;
  y: number;
  tx: number;
  ty: number;
  progress: number;
  speed: number;
  color: string;
  size: number;
  arcHeight: number;
}

export interface VisualSlash {
  x: number;
  y: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface VisualLightning {
  points: Array<{ x: number; y: number }>;
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface DropChestAnim {
  x: number;
  y: number;
  vy: number;
  icon: string;
  color: string;
  life: number;
}

export interface MetaSaveData {
  bestDistance: number;
  lastDistance: number;
  totalRuns: number;
  soulShards: number;
  upgrades: Record<SanctuaryUpgradeId, number>;
  discoveredCards: CardId[];
  discoveredCores: ModCoreId[];
}

export type RunPhase =
  | 'sanctuary'
  | 'expedition'
  | 'boss_relic'
  | 'gameover';
