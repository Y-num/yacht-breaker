import { HANDS } from './catalog';
import { getActiveFace } from './dice';
import type {
  DieFace,
  DieState,
  FaceValue,
  HandEval,
  HandId,
  RelicId,
} from './types';

export interface EvalContext {
  handLevels: Record<HandId, number>;
  relics: Set<RelicId>;
  gold: number;
  lockedCount: number;
  lastHandId: HandId | null;
}

const HAND_RANK: Record<HandId, number> = {
  high_card: 0,
  one_pair: 1,
  two_pair: 2,
  three_kind: 3,
  small_straight: 4,
  full_house: 5,
  large_straight: 6,
  four_kind: 7,
  yacht: 8,
};

function findBestStraightRun(
  values: FaceValue[],
  minLen: number
): number[] | null {
  const unique = Array.from(new Set(values)).sort((a, b) => a - b);
  let bestRun: FaceValue[] = [];
  let curRun: FaceValue[] = [];

  for (const v of unique) {
    if (curRun.length === 0 || v === curRun[curRun.length - 1] + 1) {
      curRun.push(v);
    } else {
      if (curRun.length >= bestRun.length) {
        bestRun = curRun;
      }
      curRun = [v];
    }
  }
  if (curRun.length >= bestRun.length) {
    bestRun = curRun;
  }

  if (bestRun.length < minLen) return null;

  // Return indices corresponding to one die per value in bestRun
  const targetRun = bestRun.slice(bestRun.length - minLen);
  const indices: number[] = [];
  for (const val of targetRun) {
    const idx = values.indexOf(val);
    if (idx !== -1) indices.push(idx);
  }
  return indices;
}

interface ConcreteHandResult {
  handId: HandId;
  scoringIndices: number[];
  isPinzoro: boolean;
}

function classifyConcreteValues(
  values: FaceValue[],
  relics: Set<RelicId>
): ConcreteHandResult {
  const groups = new Map<FaceValue, number[]>();
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    const list = groups.get(v) ?? [];
    list.push(i);
    groups.set(v, list);
  }

  // Sort value groups by (count desc, value desc)
  const sortedGroups = Array.from(groups.entries()).sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    // If pinzoro_seal active, prefer 1 on ties
    if (relics.has('pinzoro_seal')) {
      if (a[0] === 1) return -1;
      if (b[0] === 1) return 1;
    }
    return b[0] - a[0];
  });

  const top = sortedGroups[0];
  const second = sortedGroups[1];
  const hasClover = relics.has('clover');
  const largeLen = hasClover ? 4 : 5;
  const smallLen = hasClover ? 3 : 4;

  // 1. Yacht (5+ of a kind)
  if (top && top[1].length >= 5) {
    return {
      handId: 'yacht',
      scoringIndices: top[1].slice(0, 5),
      isPinzoro: top[0] === 1,
    };
  }

  // 2. Four of a kind
  if (top && top[1].length >= 4) {
    return {
      handId: 'four_kind',
      scoringIndices: top[1].slice(0, 4),
      isPinzoro: top[0] === 1,
    };
  }

  // 3. Large Straight
  const largeRun = findBestStraightRun(values, largeLen);
  if (largeRun) {
    return {
      handId: 'large_straight',
      scoringIndices: largeRun,
      isPinzoro: false,
    };
  }

  // 4. Full House (3 + 2, or Two Pair with Mirror Bowl!)
  if (top && top[1].length >= 3 && second && second[1].length >= 2) {
    return {
      handId: 'full_house',
      scoringIndices: [...top[1].slice(0, 3), ...second[1].slice(0, 2)],
      isPinzoro: top[0] === 1 || second[0] === 1,
    };
  }
  if (
    relics.has('mirror_bowl') &&
    top &&
    top[1].length >= 2 &&
    second &&
    second[1].length >= 2
  ) {
    return {
      handId: 'full_house',
      scoringIndices: [...top[1].slice(0, 2), ...second[1].slice(0, 2)],
      isPinzoro: top[0] === 1 || second[0] === 1,
    };
  }

  // 5. Small Straight
  const smallRun = findBestStraightRun(values, smallLen);
  if (smallRun) {
    return {
      handId: 'small_straight',
      scoringIndices: smallRun,
      isPinzoro: false,
    };
  }

  // 6. Three of a kind
  if (top && top[1].length >= 3) {
    return {
      handId: 'three_kind',
      scoringIndices: top[1].slice(0, 3),
      isPinzoro: top[0] === 1,
    };
  }

  // 7. Two Pair
  if (top && top[1].length >= 2 && second && second[1].length >= 2) {
    return {
      handId: 'two_pair',
      scoringIndices: [...top[1].slice(0, 2), ...second[1].slice(0, 2)],
      isPinzoro: top[0] === 1 || second[0] === 1,
    };
  }

  // 8. One Pair
  if (top && top[1].length >= 2) {
    return {
      handId: 'one_pair',
      scoringIndices: top[1].slice(0, 2),
      isPinzoro: top[0] === 1,
    };
  }

  // 9. High Card
  let bestIdx = 0;
  for (let i = 1; i < values.length; i++) {
    if (values[i] > values[bestIdx]) bestIdx = i;
  }
  return {
    handId: 'high_card',
    scoringIndices: [bestIdx],
    isPinzoro: false,
  };
}

function solveOptimalValues(
  faces: DieFace[],
  relics: Set<RelicId>
): { values: FaceValue[]; classified: ConcreteHandResult } {
  const baseValues = faces.map((f) => f.value);
  const wildIndices: number[] = [];
  for (let i = 0; i < faces.length; i++) {
    if (faces[i].mod === 'wild') wildIndices.push(i);
  }

  if (wildIndices.length === 0) {
    return {
      values: baseValues,
      classified: classifyConcreteValues(baseValues, relics),
    };
  }

  // If 4+ wilds, assigning all wilds to match a non-wild (or 1/6) guarantees Yacht or Four of a Kind
  if (wildIndices.length >= 4) {
    let bestResult: {
      values: FaceValue[];
      classified: ConcreteHandResult;
      score: number;
    } | null = null;

    for (let v = 1; v <= 6; v++) {
      const candidate = [...baseValues] as FaceValue[];
      for (const idx of wildIndices) candidate[idx] = v as FaceValue;
      const classified = classifyConcreteValues(candidate, relics);
      const pinzoroScore =
        classified.isPinzoro && relics.has('pinzoro_seal') ? 50 : 0;
      const score =
        HAND_RANK[classified.handId] * 1000 + pinzoroScore + v;
      if (!bestResult || score > bestResult.score) {
        bestResult = { values: candidate, classified, score };
      }
    }
    return {
      values: bestResult!.values,
      classified: bestResult!.classified,
    };
  }

  // Up to 3 wilds -> enumerate all 6^k combinations (max 216)
  let best: {
    values: FaceValue[];
    classified: ConcreteHandResult;
    score: number;
  } | null = null;

  const current = [...baseValues] as FaceValue[];

  function search(depth: number): void {
    if (depth === wildIndices.length) {
      const classified = classifyConcreteValues(current, relics);
      const pipSum = current.reduce((acc, v) => acc + v, 0);
      const pinzoroScore =
        classified.isPinzoro && relics.has('pinzoro_seal') ? 500 : 0;
      const score =
        HAND_RANK[classified.handId] * 10000 + pinzoroScore + pipSum;
      if (!best || score > best.score) {
        best = {
          values: [...current],
          classified,
          score,
        };
      }
      return;
    }

    const idx = wildIndices[depth];
    for (let v = 1; v <= 6; v++) {
      current[idx] = v as FaceValue;
      search(depth + 1);
    }
  }

  search(0);
  return {
    values: best!.values,
    classified: best!.classified,
  };
}

export function evaluateFaces(faces: DieFace[], ctx: EvalContext): HandEval {
  const { values, classified } = solveOptimalValues(faces, ctx.relics);
  const handDef = HANDS[classified.handId];
  const level = ctx.handLevels[classified.handId] ?? 1;

  const baseDamage = handDef.baseDamage + (level - 1) * handDef.levelDmgGain;
  const handMult = handDef.baseMult + (level - 1) * handDef.levelMultGain;

  let bonusMult = 1.0;
  let goldEarned = 0;
  let healAmount = 0;
  let selfDamage = 0;
  let bombCount = 0;
  let pierceCount = 0;

  // Apply face mod bonuses from active faces
  for (const face of faces) {
    switch (face.mod) {
      case 'gold':
        goldEarned += 2;
        bonusMult *= 1.35;
        break;
      case 'bomb':
        bombCount += 1;
        break;
      case 'pierce':
        pierceCount += 2;
        bonusMult += 0.35;
        break;
      case 'vamp':
        healAmount += 1;
        bonusMult += 0.25;
        break;
      case 'cursed':
        selfDamage += 1;
        bonusMult += 0.9;
        break;
      case 'wild':
      case 'none':
        break;
    }
  }

  // Special Chinchirorin patterns
  const valSet = new Set(values);
  const hasHifumi = valSet.has(1) && valSet.has(2) && valSet.has(3);
  const hasShigoro = valSet.has(4) && valSet.has(5) && valSet.has(6);

  // Pinzoro bonus (when a matching hand is formed by 1s)
  if (classified.isPinzoro) {
    bonusMult *= ctx.relics.has('pinzoro_seal') ? 2.5 : 1.35;
  }

  // Relic modifiers
  if (ctx.relics.has('chinchiro_soul')) {
    if (hasHifumi) bonusMult += 1.0;
    if (hasShigoro) bonusMult += 1.2;
  }

  if (ctx.relics.has('loaded_weight')) {
    const highCount = values.filter((v) => v >= 4).length;
    bonusMult += highCount * 0.12;
  }

  if (ctx.relics.has('rigged_magnet') && ctx.lockedCount > 0) {
    bonusMult += ctx.lockedCount * 0.25;
  }

  if (ctx.relics.has('golden_goblet')) {
    bonusMult += Math.floor(ctx.gold / 10) * 0.35;
  }

  if (
    ctx.relics.has('combo_gear') &&
    ctx.lastHandId !== null &&
    ctx.lastHandId === classified.handId
  ) {
    bonusMult *= 1.75;
  }

  if (classified.handId === 'full_house') {
    healAmount += 1;
  }

  const totalMult = Number((handMult * bonusMult).toFixed(2));

  return {
    handId: classified.handId,
    handName: handDef.name,
    resolvedValues: values,
    scoringIndices: classified.scoringIndices,
    baseDamage,
    handMult,
    bonusMult: Number(bonusMult.toFixed(2)),
    totalMult,
    isPinzoro: classified.isPinzoro,
    hasHifumi,
    hasShigoro,
    goldEarned,
    healAmount,
    selfDamage,
    bombCount,
    pierceCount,
  };
}

export function evaluateDice(dice: DieState[], ctx: EvalContext): HandEval {
  return evaluateFaces(dice.map(getActiveFace), ctx);
}

/** Smart Auto-Hold advisor: chooses up to `maxLocks` best indices to keep */
export function suggestAutoLocks(
  dice: DieState[],
  maxLocks: number,
  relics: Set<RelicId>
): number[] {
  if (maxLocks <= 0 || dice.length === 0) return [];

  const faces = dice.map(getActiveFace);
  const { values, classified } = solveOptimalValues(faces, relics);

  // Always lock wild dice first
  const selected = new Set<number>();
  for (let i = 0; i < faces.length; i++) {
    if (faces[i].mod === 'wild' && selected.size < maxLocks) {
      selected.add(i);
    }
  }

  // If already a very strong hand, lock its scoring dice
  if (
    classified.handId === 'yacht' ||
    classified.handId === 'large_straight' ||
    classified.handId === 'full_house' ||
    classified.handId === 'four_kind'
  ) {
    for (const idx of classified.scoringIndices) {
      if (selected.size >= maxLocks) break;
      selected.add(idx);
    }
    return Array.from(selected);
  }

  // Check if we have a strong straight draw (3+ consecutive unique values) when no 3-kind exists
  const groups = new Map<FaceValue, number[]>();
  for (let i = 0; i < values.length; i++) {
    if (faces[i].mod === 'wild') continue;
    const list = groups.get(values[i]) ?? [];
    list.push(i);
    groups.set(values[i], list);
  }

  const sortedGroups = Array.from(groups.entries()).sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    if (relics.has('pinzoro_seal')) {
      if (a[0] === 1) return -1;
      if (b[0] === 1) return 1;
    }
    return b[0] - a[0];
  });

  const bestNonWildCount = sortedGroups[0]?.[1].length ?? 0;

  // If no pair yet, check for a 3+ straight run
  if (bestNonWildCount <= 1) {
    const run = findBestStraightRun(values, 3);
    if (run && run.length >= 3) {
      for (const idx of run) {
        if (selected.size >= maxLocks) break;
        selected.add(idx);
      }
      return Array.from(selected);
    }
  }

  // Lock the largest matching group (and second pair if mirror_bowl or full house hunting)
  if (sortedGroups[0]) {
    for (const idx of sortedGroups[0][1]) {
      if (selected.size >= maxLocks) break;
      selected.add(idx);
    }
  }
  if (
    sortedGroups[1] &&
    sortedGroups[1][1].length >= 2 &&
    selected.size < maxLocks
  ) {
    for (const idx of sortedGroups[1][1]) {
      if (selected.size >= maxLocks) break;
      selected.add(idx);
    }
  }

  return Array.from(selected);
}
