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

export type SkillNodeId =
  | 'origin'
  | 'atk_1'
  | 'unlock_blood'
  | 'deck_slot_5'
  | 'deck_slot_6'
  | 'evo_mastery'
  | 'loot_rate'
  | 'starter_pack'
  | 'mimic_hunter'
  | 'convert_boost'
  | 'boss_bounty'
  | 'haste_1'
  | 'unlock_thunder'
  | 'unlock_arcane'
  | 'chain_amp'
  | 'overdrive'
  | 'vit_1'
  | 'unlock_barrier'
  | 'regen_shield'
  | 'phoenix_revive';

export type LootRarity = 'common' | 'rare' | 'epic' | 'mythic';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  sprite: string;
  isEvolved?: boolean;
  unlockNodeId?: SkillNodeId;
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
  glyph: string;
  sprite: string;
  unlockNodeId?: SkillNodeId;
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

export interface SkillNodeDef {
  id: SkillNodeId;
  name: string;
  sprite: string;
  branch: 'core' | 'offense' | 'loot' | 'chain' | 'defense';
  color: string;
  /** Position in percent (0..100) on the node graph canvas */
  x: number;
  y: number;
  parentId: SkillNodeId | null;
  maxLevel: number;
  baseCost: number;
  costStep: number;
  desc: (lv: number) => string;
}

export interface DropDeckConfig {
  weapons: WeaponId[];
  cores: ModCoreId[];
}

export interface EquippedWeapon {
  uid: string;
  weaponId: WeaponId;
  stars: number; // 1..5
  cores: ModCoreId[]; // up to 3 sockets
  cdRemaining: number;
  cdTotal: number;
  nextDmgMult: number;
  flashTimer: number;
  chainLinkTimer: number;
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
  | 'slime_venom'
  | 'bat'
  | 'snake'
  | 'goblin'
  | 'mushroom'
  | 'dino'
  | 'pyromancer'
  | 'knight'
  | 'mimic'
  | 'elite_ogre'
  | 'boss_titan'
  | 'boss_dragon'
  | 'boss_gold_dragon';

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
  nodes: Record<SkillNodeId, number>;
  dropDeck: DropDeckConfig;
  discoveredWeapons: WeaponId[];
}

export type GamePhase = 'sanctuary' | 'combat' | 'paused' | 'gameover';
