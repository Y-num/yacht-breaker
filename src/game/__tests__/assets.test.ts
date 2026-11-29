import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CARDS,
  MOD_CORES,
  RELICS,
  SANCTUARY_UPGRADES,
} from '../catalog';
import {
  BIOME_BG_SRCS,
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
  it('verifies all battle character, monster, chest, and biome sprites exist in public/assets', () => {
    checkPublicAsset(HERO_SPRITE_SPEC.src);
    checkPublicAsset(CHEST_SHEET_SPEC.src);
    for (const spec of Object.values(ENEMY_SPRITE_SPECS)) {
      checkPublicAsset(spec.src);
    }
    for (const bg of BIOME_BG_SRCS) {
      checkPublicAsset(bg);
    }
    checkPublicAsset('./assets/LICENSE-CC0.txt');
  });

  it('verifies every card, mod core, relic, and sanctuary upgrade icon sprite exists', () => {
    for (const card of Object.values(CARDS)) {
      checkPublicAsset(card.sprite);
    }
    for (const core of Object.values(MOD_CORES)) {
      checkPublicAsset(core.sprite);
    }
    for (const relic of Object.values(RELICS)) {
      checkPublicAsset(relic.sprite);
    }
    for (const upg of SANCTUARY_UPGRADES) {
      checkPublicAsset(upg.sprite);
    }
  });
});
