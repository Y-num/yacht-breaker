import { MOD_CORES, RELICS, SKILL_NODES, WEAPONS } from './catalog';
import type { EnemyArchetype } from './types';

export interface AnimClip {
  row: number;
  startCol: number;
  frames: number;
  fps: number;
}

export interface SpriteSheetSpec {
  src: string;
  frameW: number;
  frameH: number;
  drawHeight: number;
  footAnchorY: number;
  flipX: boolean;
  idle: AnimClip;
  attack: AnimClip;
  hit: AnimClip;
}

export const HERO_SPRITE_SPEC: SpriteSheetSpec = {
  src: './assets/chars/hero.png',
  frameW: 182,
  frameH: 123,
  drawHeight: 74,
  footAnchorY: 0.88,
  flipX: true,
  idle: { row: 0, startCol: 0, frames: 6, fps: 8 },
  attack: { row: 1, startCol: 0, frames: 6, fps: 16 },
  hit: { row: 3, startCol: 4, frames: 2, fps: 10 },
};

export const ENEMY_SPRITE_SPECS: Record<EnemyArchetype, SpriteSheetSpec> = {
  slime: {
    src: './assets/monsters/slime.png',
    frameW: 141,
    frameH: 107,
    drawHeight: 48,
    footAnchorY: 0.78,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 7 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 12 },
    hit: { row: 4, startCol: 2, frames: 2, fps: 8 },
  },
  slime_venom: {
    src: './assets/monsters/slime_alt.png',
    frameW: 141,
    frameH: 107,
    drawHeight: 50,
    footAnchorY: 0.78,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 8 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 13 },
    hit: { row: 4, startCol: 2, frames: 2, fps: 8 },
  },
  bat: {
    src: './assets/monsters/bat.png',
    frameW: 121,
    frameH: 89,
    drawHeight: 48,
    footAnchorY: 0.82,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 10 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 13 },
    hit: { row: 3, startCol: 2, frames: 2, fps: 8 },
  },
  snake: {
    src: './assets/monsters/snake.png',
    frameW: 147,
    frameH: 94,
    drawHeight: 48,
    footAnchorY: 0.84,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 8 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 13 },
    hit: { row: 3, startCol: 2, frames: 2, fps: 8 },
  },
  goblin: {
    src: './assets/monsters/boar.png',
    frameW: 239,
    frameH: 178,
    drawHeight: 64,
    footAnchorY: 0.82,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 6, fps: 8 },
    attack: { row: 2, startCol: 0, frames: 6, fps: 13 },
    hit: { row: 3, startCol: 2, frames: 3, fps: 9 },
  },
  mushroom: {
    src: './assets/monsters/mushroom.png',
    frameW: 192,
    frameH: 153,
    drawHeight: 58,
    footAnchorY: 0.84,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 7 },
    attack: { row: 2, startCol: 0, frames: 5, fps: 11 },
    hit: { row: 6, startCol: 0, frames: 3, fps: 8 },
  },
  dino: {
    src: './assets/monsters/dino.png',
    frameW: 154,
    frameH: 118,
    drawHeight: 56,
    footAnchorY: 0.82,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 8 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 13 },
    hit: { row: 3, startCol: 3, frames: 2, fps: 8 },
  },
  pyromancer: {
    src: './assets/monsters/ghost.png',
    frameW: 112,
    frameH: 93,
    drawHeight: 54,
    footAnchorY: 0.85,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 6, fps: 8 },
    attack: { row: 2, startCol: 0, frames: 6, fps: 12 },
    hit: { row: 4, startCol: 4, frames: 2, fps: 8 },
  },
  knight: {
    src: './assets/monsters/reptile.png',
    frameW: 248,
    frameH: 151,
    drawHeight: 68,
    footAnchorY: 0.88,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 7 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 13 },
    hit: { row: 2, startCol: 3, frames: 2, fps: 9 },
  },
  mimic: {
    src: './assets/monsters/mimic.png',
    frameW: 213,
    frameH: 172,
    drawHeight: 68,
    footAnchorY: 0.85,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 6, fps: 8 },
    attack: { row: 1, startCol: 0, frames: 6, fps: 12 },
    hit: { row: 4, startCol: 0, frames: 1, fps: 6 },
  },
  elite_ogre: {
    src: './assets/monsters/giant.png',
    frameW: 385,
    frameH: 318,
    drawHeight: 108,
    footAnchorY: 0.76,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 7, fps: 7 },
    attack: { row: 1, startCol: 0, frames: 6, fps: 12 },
    hit: { row: 3, startCol: 4, frames: 4, fps: 8 },
  },
  boss_titan: {
    src: './assets/monsters/giant_alt.png',
    frameW: 385,
    frameH: 318,
    drawHeight: 116,
    footAnchorY: 0.76,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 7, fps: 7 },
    attack: { row: 1, startCol: 0, frames: 6, fps: 12 },
    hit: { row: 3, startCol: 4, frames: 4, fps: 8 },
  },
  boss_dragon: {
    src: './assets/monsters/dragon.png',
    frameW: 258,
    frameH: 209,
    drawHeight: 116,
    footAnchorY: 0.88,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 7 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 11 },
    hit: { row: 3, startCol: 2, frames: 3, fps: 9 },
  },
  boss_gold_dragon: {
    src: './assets/monsters/dragon_gold.png',
    frameW: 258,
    frameH: 209,
    drawHeight: 124,
    footAnchorY: 0.88,
    flipX: true,
    idle: { row: 0, startCol: 0, frames: 5, fps: 7 },
    attack: { row: 1, startCol: 0, frames: 5, fps: 11 },
    hit: { row: 3, startCol: 2, frames: 3, fps: 9 },
  },
};

export const CHEST_SHEET_SPEC = {
  src: './assets/items/chest_sheet.png',
  frameW: 127,
  frameH: 88,
  frames: 6,
};

const imageCache = new Map<string, HTMLImageElement>();

export function getLoadedImage(src: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  let img = imageCache.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    imageCache.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function preloadBattleSprites(): void {
  if (typeof Image === 'undefined') return;
  getLoadedImage(HERO_SPRITE_SPEC.src);
  for (const spec of Object.values(ENEMY_SPRITE_SPECS)) {
    getLoadedImage(spec.src);
  }
  getLoadedImage(CHEST_SHEET_SPEC.src);
  for (const w of Object.values(WEAPONS)) getLoadedImage(w.sprite);
  for (const c of Object.values(MOD_CORES)) getLoadedImage(c.sprite);
  for (const r of Object.values(RELICS)) getLoadedImage(r.sprite);
  for (const n of SKILL_NODES) getLoadedImage(n.sprite);
  getLoadedImage('./assets/items/10.png');
}
