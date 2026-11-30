export type WeaponId =
  | 'iron_sword'
  | 'hunter_bow'
  | 'venom_dagger'
  | 'iron_shield'
  | 'fire_staff'
  | 'blood_blade'
  | 'thunder_lance'
  | 'arcane_tome'
  | 'evo_laevateinn'
  | 'evo_astra'
  | 'evo_reaper_fang'
  | 'evo_aegis'
  | 'evo_blood_scythe'
  | 'evo_meteor_staff';

export type ModCoreId =
  | 'core_multi'
  | 'core_ignite'
  | 'core_chain'
  | 'core_venom'
  | 'core_giant'
  | 'core_haste'
  | 'core_vamp'
  | 'core_barrier';

export type RelicId =
  | 'berserk_torc'
  | 'alchemist_vial'
  | 'perpetual_gear'
  | 'thorn_mail'
  | 'greed_crown'
  | 'blood_chalice'
  | 'ancient_anvil'
  | 'wind_boots';

export type SanctuaryUpgradeId =
  | 'deck_slots'
  | 'vitality'
  | 'attack_power'
  | 'loot_fortune'
  | 'haste_mastery'
  | 'starter_core';

export type LootRarity = 'common' | 'rare' | 'epic' | 'mythic';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  sprite: string;
  isEvolved?: boolean;
  cooldown: number;
  baseDamage: number;
  projectiles: number;
  pierce: number;
  areaScale: number;
  color: string;
  shortDesc: string;
  chainDesc: string;
}

export interface ModCoreDef {
  id: ModCoreId;
  name: string;
  shortName: string;
  sprite: string;
  color: string;
  shortDesc: string;
}

export interface EvolutionRecipe {
  baseWeaponId: WeaponId;
  requiredCoreId: ModCoreId;
  resultWeaponId: WeaponId;
  title: string;
}

export interface RelicDef {
  id: RelicId;
  name: string;
  sprite: string;
  desc: string;
}

export interface SanctuaryUpgradeDef {
  id: SanctuaryUpgradeId;
  name: string;
  sprite: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  desc: (lv: number) => string;
}

export interface EquippedWeapon {
  uid: string;
  weaponId: WeaponId;
  stars: number; // 1..5
  cores: ModCoreId[]; // up to 3 sockets!
  cdRemaining: number;
  cdTotal: number;
  nextDmgMult: number;
  flashTimer: number;
  chainLinkTimer: number; // visual link flash to neighbor
}

export type TrayItem =
  | {
      uid: string;
      kind: 'weapon';
      weaponId: WeaponId;
      rarity: LootRarity;
    }
  | {
      uid: string;
      kind: 'core';
      coreId: ModCoreId;
      rarity: LootRarity;
    };

export interface GroundLoot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rarity: LootRarity;
  sprite: string;
  label: string;
  payload:
    | { kind: 'weapon'; weaponId: WeaponId }
    | { kind: 'core'; coreId: ModCoreId }
    | { kind: 'relic'; relicId: RelicId }
    | { kind: 'heart'; heal: number };
}

export type EnemyArchetype =
  | 'slime'
  | 'goblin'
  | 'knight'
  | 'pyromancer'
  | 'elite_ogre'
  | 'boss_dragon';

export interface ArenaEnemy {
  id: number;
  archetype: EnemyArchetype;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  poison: number;
  burn: number;
  hitFlash: number;
  attackAnim: number;
  facingLeft: boolean;
  aiTimer: number;
  aiState: 'chase' | 'windup' | 'dash';
  dashDirX: number;
  dashDirY: number;
  isElite: boolean;
  isBoss: boolean;
}

export type ProjectileStyle =
  | 'slash_wave'
  | 'arrow'
  | 'dagger'
  | 'boomerang'
  | 'arcane_orb'
  | 'enemy_orb';

export interface ArenaProjectile {
  id: number;
  style: ProjectileStyle;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  radius: number;
  damage: number;
  pierce: number;
  homing: number;
  returning: boolean;
  life: number;
  maxLife: number;
  color: string;
  sprite?: string;
  fromEnemy: boolean;
  ignite: number;
  venom: number;
  chainCount: number;
  vampRatio: number;
  hitIds: Set<number>;
}

export interface GroundHazard {
  x: number;
  y: number;
  radius: number;
  dps: number;
  color: string;
  life: number;
  maxLife: number;
  tickTimer: number;
}

export interface LaserBolt {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface ChainArc {
  points: Array<{ x: number; y: number }>;
  color: string;
  life: number;
  maxLife: number;
}

export interface BlastRing {
  x: number;
  y: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingDamage {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface MetaSaveData {
  bestFloor: number;
  lastFloor: number;
  bestKills: number;
  totalRuns: number;
  soulShards: number;
  upgrades: Record<SanctuaryUpgradeId, number>;
  discoveredWeapons: WeaponId[];
}

export type GamePhase = 'sanctuary' | 'combat' | 'paused' | 'gameover';
