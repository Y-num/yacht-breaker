import type { DieFace, DieState, FaceMod, FaceValue } from './types';

/** Create a standard 1..6 die with optional overrides */
export function createStandardDie(
  id: number,
  overrides?: Partial<Record<number, Partial<DieFace>>>
): DieState {
  const faces = [1, 2, 3, 4, 5, 6].map((val, idx) => {
    const patch = overrides?.[idx];
    return {
      value: (patch?.value ?? val) as FaceValue,
      mod: patch?.mod ?? 'none',
    };
  }) as [DieFace, DieFace, DieFace, DieFace, DieFace, DieFace];

  return {
    id,
    faces,
    currentFaceIndex: 0,
    locked: false,
    rollAnim: 0,
    tumbleValue: faces[0].value,
  };
}

export function getActiveFace(die: DieState): DieFace {
  return die.faces[die.currentFaceIndex];
}

/** Roll all unlocked dice, triggering visual tumble animation */
export function rollDice(
  dice: DieState[],
  rng: () => number = Math.random,
  loadedWeight = false
): void {
  for (const die of dice) {
    if (die.locked) continue;

    let pickedIdx = Math.floor(rng() * 6);
    if (loadedWeight) {
      // Loaded weight slightly biases toward higher values (4-6) by giving 1 extra re-draw if low
      if (die.faces[pickedIdx].value <= 3 && rng() < 0.35) {
        pickedIdx = Math.floor(rng() * 6);
      }
    }

    die.currentFaceIndex = pickedIdx;
    die.rollAnim = 1;
    die.tumbleValue = ((Math.floor(rng() * 6) + 1) as FaceValue);
  }
}

export function setDieFaceValue(
  die: DieState,
  faceIndex: number,
  value: FaceValue
): void {
  if (faceIndex < 0 || faceIndex >= 6) return;
  die.faces[faceIndex] = {
    ...die.faces[faceIndex],
    value,
  };
}

export function setDieFaceMod(
  die: DieState,
  faceIndex: number,
  mod: FaceMod
): void {
  if (faceIndex < 0 || faceIndex >= 6) return;
  die.faces[faceIndex] = {
    ...die.faces[faceIndex],
    mod,
  };
}

export function clearAllLocks(dice: DieState[]): void {
  for (const die of dice) {
    die.locked = false;
  }
}

/** Compute probability counts for faces 1..6 across all dice for UI stats */
export function computeDeckDistribution(dice: DieState[]): {
  valueCounts: Record<FaceValue, number>;
  wildCount: number;
  modCount: number;
  totalFaces: number;
} {
  const valueCounts: Record<FaceValue, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  };
  let wildCount = 0;
  let modCount = 0;

  for (const die of dice) {
    for (const face of die.faces) {
      valueCounts[face.value]++;
      if (face.mod === 'wild') wildCount++;
      if (face.mod !== 'none') modCount++;
    }
  }

  return {
    valueCounts,
    wildCount,
    modCount,
    totalFaces: dice.length * 6,
  };
}
