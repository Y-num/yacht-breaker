export type FaceValue = 1 | 2 | 3 | 4 | 5 | 6;

export type FaceMod =
  | 'none'
  | 'wild'
  | 'gold'
  | 'bomb'
  | 'pierce'
  | 'vamp'
  | 'cursed';

export interface DieFace {
  value: FaceValue;
  mod: FaceMod;
}

export interface DieState {
  id: number;
  faces: [DieFace, DieFace, DieFace, DieFace, DieFace, DieFace];
  currentFaceIndex: number;
  locked: boolean;
  /** Visual roll animation progress (0 = settled, >0 = tumbling) */
  rollAnim: number;
  /** Display face shown briefly during tumble */
  tumbleValue: FaceValue;
}

export type HandId =
  | 'high_card'
  | 'one_pair'
  | 'two_pair'
  | 'three_kind'
  | 'small_straight'
  | 'full_house'
  | 'large_straight'
  | 'four_kind'
  | 'yacht';

export type RelicId =
  | 'clover'
  | 'mirror_bowl'
  | 'sixth_die'
  | 'pinzoro_seal'
  | 'chinchiro_soul'
  | 'loaded_weight'
  | 'rigged_magnet'
  | 'golden_goblet'
  | 'combo_gear'
  | 'chaos_trigger'
  | 'blood_pact'
  | 'overclock_spring';

export type StarterId = 'gambler' | 'pinzoro' | 'straight';

export interface HandEval {
  handId: HandId;
  handName: string;
  /** Resolved face values after optimal wild substitution */
  resolvedValues: FaceValue[];
  /** Indices of dice that directly contributed to the hand */
  scoringIndices: number[];
  /** Base damage before multipliers */
  baseDamage: number;
  /** Hand multiplier (including Hand Level bonus) */
  handMult: number;
  /** Additional multipliers from face mods & relics */
  bonusMult: number;
  /** Total effective multiplier */
  totalMult: number;
  /** Special triggers detected */
  isPinzoro: boolean;
  hasHifumi: boolean;
  hasShigoro: boolean;
  goldEarned: number;
  healAmount: number;
  selfDamage: number;
  bombCount: number;
  pierceCount: number;
}

export interface HandDef {
  id: HandId;
  name: string;
  shortDesc: string;
  attackDesc: string;
  baseDamage: number;
  baseMult: number;
  levelDmgGain: number;
  levelMultGain: number;
  color: string;
}

export interface FaceModDef {
  id: FaceMod;
  name: string;
  badge: string;
  color: string;
  bgColor: string;
  desc: string;
}

export interface RelicDef {
  id: RelicId;
  name: string;
  icon: string;
  rarity: 'common' | 'rare' | 'legend';
  cost: number;
  desc: string;
}

export interface StarterDef {
  id: StarterId;
  name: string;
  subtitle: string;
  color: string;
  maxHp: number;
  moveSpeed: number;
  startGold: number;
  maxLocks: number;
  desc: string;
  createDice: () => DieState[];
}

export interface LevelUpPerk {
  id: string;
  name: string;
  icon: string;
  desc: string;
  color: string;
}

export type ShopItem =
  | {
      uid: string;
      kind: 'face_value';
      targetValue: FaceValue;
      cost: number;
      sold: boolean;
      title: string;
      desc: string;
    }
  | {
      uid: string;
      kind: 'face_mod';
      mod: FaceMod;
      cost: number;
      sold: boolean;
      title: string;
      desc: string;
    }
  | {
      uid: string;
      kind: 'hand_level';
      handId: HandId;
      cost: number;
      sold: boolean;
      title: string;
      desc: string;
    }
  | {
      uid: string;
      kind: 'relic';
      relicId: RelicId;
      cost: number;
      sold: boolean;
      title: string;
      desc: string;
    };

export type EnemyKind =
  | 'slime'
  | 'charger'
  | 'shooter'
  | 'golem'
  | 'boss_5'
  | 'boss_10';

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  xp: number;
  goldChance: number;
  hitFlash: number;
  /** Behavior timer for charger dash or shooter fire */
  aiTimer: number;
  aiState: 'chase' | 'windup' | 'dash';
  dashDirX: number;
  dashDirY: number;
  isBoss: boolean;
  name?: string;
}

export interface Projectile {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  pierce: number;
  bounces: number;
  homing: number;
  explodeRadius: number;
  color: string;
  life: number;
  maxLife: number;
  fromEnemy: boolean;
  hitIds: Set<number>;
  trail: Array<{ x: number; y: number }>;
}

export interface LaserBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface SlashRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  angleOffset: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface MeteorStrike {
  x: number;
  y: number;
  radius: number;
  damage: number;
  delay: number;
  maxDelay: number;
  color: string;
}

export interface Explosion {
  x: number;
  y: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface Pickup {
  id: number;
  kind: 'xp' | 'gold' | 'heart';
  x: number;
  y: number;
  value: number;
  vx: number;
  vy: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export type GamePhase =
  | 'title'
  | 'combat'
  | 'level_up'
  | 'shop'
  | 'paused'
  | 'victory'
  | 'gameover';

export interface RunStats {
  kills: number;
  totalDamage: number;
  biggestHit: number;
  rollsCount: number;
  handCounts: Record<HandId, number>;
}
