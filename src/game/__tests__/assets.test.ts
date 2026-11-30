import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MOD_CORES,
  RELICS,
  SKILL_NODES,
  WEAPONS,
} from '../catalog';
import {
  CHEST_SHEET_SPEC,
  ENEMY_SPRITE_SPECS,
  HERO_SPRITE_SPEC,
} from '../sprites';

function checkPublicAsset(relUrl: string): void {
  const clean = relUrl.replace(/^\.\//, '');
  const fullPath = resolve(process.cwd(), 'public', clean);
  expect(existsSync(fullPath), `Missing asset file: ${fullPath}`).toBe(true);
}

describe('Downloaded CC0 Asset Integrity', () => {
  it('verifies all 14 monster sprites, hero, chest, and CC0 license exist in public/assets', () => {
    checkPublicAsset(HERO_SPRITE_SPEC.src);
    checkPublicAsset(CHEST_SHEET_SPEC.src);
    const enemySpecs = Object.values(ENEMY_SPRITE_SPECS);
    expect(enemySpecs.length).toBeGreaterThanOrEqual(14);
    for (const spec of enemySpecs) {
      checkPublicAsset(spec.src);
    }
    checkPublicAsset('./assets/LICENSE-CC0.txt');
  });

  it('verifies every weapon, mod core, relic, and skill node icon sprite exists', () => {
    for (const wpn of Object.values(WEAPONS)) {
      checkPublicAsset(wpn.sprite);
    }
    for (const core of Object.values(MOD_CORES)) {
      checkPublicAsset(core.sprite);
    }
    for (const relic of Object.values(RELICS)) {
      checkPublicAsset(relic.sprite);
    }
    expect(SKILL_NODES.length).toBe(20);
    for (const node of SKILL_NODES) {
      checkPublicAsset(node.sprite);
    }
  });
});
