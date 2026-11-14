import { FACE_MODS, HANDS, HAND_ORDER, LEVEL_UP_PERKS, RELICS } from './catalog';
import type {
  FaceMod,
  FaceValue,
  HandId,
  LevelUpPerk,
  RelicId,
  ShopItem,
} from './types';

let uidCounter = 1;
function nextUid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${uidCounter}`;
}

function pickRandom<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

export function generateShopOffers(
  wave: number,
  ownedRelics: Set<RelicId>,
  rng: () => number = Math.random
): ShopItem[] {
  const offers: ShopItem[] = [];

  // 1-2: Face Value Stamps (let players skew toward 1s, 6s, or straight connectors)
  const preferredValues: FaceValue[] = [1, 6, 5, 4, 3, 2];
  const val1 = rng() < 0.55 ? (rng() < 0.5 ? 6 : 1) : pickRandom(preferredValues, rng);
  let val2 = pickRandom(preferredValues, rng);
  if (val2 === val1) {
    val2 = ((val1 % 6) + 1) as FaceValue;
  }

  for (const v of [val1, val2]) {
    offers.push({
      uid: nextUid('val'),
      kind: 'face_value',
      targetValue: v,
      cost: v === 6 || v === 1 ? 6 : 5,
      sold: false,
      title: `刻印：出目「${v}」`,
      desc: `好きなダイスの1面を数字「${v}」に書き換える（元の特殊効果は保持）`,
    });
  }

  // 3-4: Face Mod Stamps
  const commonMods: FaceMod[] = ['gold', 'bomb', 'pierce', 'vamp', 'cursed'];
  const mod1 = pickRandom(commonMods, rng);
  const remainingMods = commonMods.filter((m) => m !== mod1);
  // Wild stamp has a higher chance in wave 2+
  const mod2: FaceMod =
    wave >= 2 && rng() < 0.28 ? 'wild' : pickRandom(remainingMods, rng);

  const modCosts: Record<FaceMod, number> = {
    none: 0,
    gold: 8,
    bomb: 9,
    pierce: 9,
    vamp: 10,
    cursed: 7,
    wild: 15,
  };

  for (const m of [mod1, mod2]) {
    const def = FACE_MODS[m];
    offers.push({
      uid: nextUid('mod'),
      kind: 'face_mod',
      mod: m,
      cost: modCosts[m],
      sold: false,
      title: `魔改造：${def.name}`,
      desc: def.desc,
    });
  }

  // 5: Hand Level-Up Scroll
  const handPool: HandId[] = HAND_ORDER.filter((id) => id !== 'high_card');
  const pickedHand = pickRandom(handPool, rng);
  const handDef = HANDS[pickedHand];
  const handCost =
    pickedHand === 'yacht' || pickedHand === 'four_kind'
      ? 13
      : pickedHand === 'large_straight' || pickedHand === 'full_house'
        ? 11
        : 9;

  offers.push({
    uid: nextUid('hand'),
    kind: 'hand_level',
    handId: pickedHand,
    cost: handCost,
    sold: false,
    title: `極意書：${handDef.name}`,
    desc: `${handDef.name}のLv+1（基礎ダメ+${handDef.levelDmgGain} / 倍率+${handDef.levelMultGain.toFixed(2)}x）`,
  });

  // 6: Rule-Bending Relic (or second Hand Scroll if all relics are already owned)
  const unownedRelics = (Object.keys(RELICS) as RelicId[]).filter(
    (id) => !ownedRelics.has(id)
  );
  if (unownedRelics.length > 0) {
    const relicId = pickRandom(unownedRelics, rng);
    const relic = RELICS[relicId];
    offers.push({
      uid: nextUid('relic'),
      kind: 'relic',
      relicId,
      cost: relic.cost,
      sold: false,
      title: `${relic.icon} ${relic.name}`,
      desc: relic.desc,
    });
  } else {
    const bonusHand = pickRandom(
      handPool.filter((id) => id !== pickedHand),
      rng
    );
    const def = HANDS[bonusHand];
    offers.push({
      uid: nextUid('hand2'),
      kind: 'hand_level',
      handId: bonusHand,
      cost: 10,
      sold: false,
      title: `極意書：${def.name}`,
      desc: `${def.name}のLv+1（基礎ダメ+${def.levelDmgGain} / 倍率+${def.levelMultGain.toFixed(2)}x）`,
    });
  }

  return offers;
}

export function pickLevelUpPerks(
  count = 3,
  rng: () => number = Math.random
): LevelUpPerk[] {
  const pool = [...LEVEL_UP_PERKS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
