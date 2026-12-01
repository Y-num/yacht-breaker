import { sfx } from './audio';
import {
  ALL_RELIC_IDS,
  EVOLUTION_RECIPES,
  FLOOR_BIOMES,
  MOD_CORES,
  RELICS,
  SKILL_NODE_MAP,
  WEAPONS,
} from './catalog';
import {
  MAX_DECK_CORES,
  MAX_DECK_WEAPONS,
  MIN_DECK_CORES,
  MIN_DECK_WEAPONS,
  getSkillNodeCost,
  isCoreUnlocked,
  isNodeReachable,
  isWeaponUnlocked,
  loadMetaSave,
  sanitizeDropDeck,
  saveMetaSave,
} from './storage';
import type {
  ArenaEnemy,
  ArenaProjectile,
  BlastRing,
  ChainArc,
  DropDeckConfig,
  EnemyArchetype,
  EquippedWeapon,
  EvolutionRecipe,
  FloatingDamage,
  GamePhase,
  GroundHazard,
  GroundLoot,
  LaserBolt,
  MetaSaveData,
  ModCoreId,
  RelicId,
  SkillNodeId,
  TrayItem,
  WeaponId,
} from './types';

export const ARENA_W = 1500;
export const ARENA_H = 1500;
export const MAX_SOCKETS = 3;
export const MAX_STARS = 5;
export const MAX_TRAY = 10;

export class SurvivorEngine {
  public meta: MetaSaveData;
  public phase: GamePhase = 'sanctuary';
  public speedMult: 1 | 2 = 1;
  public autoMoveEnabled = true;

  // Player state
  public playerX = ARENA_W / 2;
  public playerY = ARENA_H / 2;
  public playerRadius = 18;
  public facingAngle = 0;
  public facingLeft = false;
  public isMoving = false;
  public hp = 140;
  public maxHp = 140;
  public shield = 0;
  public moveSpeed = 230;
  public pickupPullRadius = 135;
  public invulnTimer = 0;
  public attackAnim = 0;
  public orbitAngle = 0;
  public phoenixReviveAvailable = false;

  // Floor Progression & Records
  public floor = 1;
  public floorKills = 0;
  public floorTargetKills = 16;
  public floorBossSpawned = false;
  public floorClearTransitionTimer = 0;

  public prevLastFloor = 0;
  public prevBestFloor = 0;
  public passedLastRecord = false;
  public passedBestRecord = false;

  public kills = 0;
  public bossesKilled = 0;
  public earnedShards = 0;
  public recordBonusShards = 0;

  // Deck, Loot Tray & Inflation Bonuses
  public deck: Array<EquippedWeapon | null> = [];
  public lootTray: TrayItem[] = [];
  public relics = new Set<RelicId>();
  public forgeAtkBonus = 0;
  public chaliceBonus = 0;
  private totalWeaponFires = 0;

  // Arena Entities
  public enemies: ArenaEnemy[] = [];
  public projectiles: ArenaProjectile[] = [];
  public hazards: GroundHazard[] = [];
  public lasers: LaserBolt[] = [];
  public chainArcs: ChainArc[] = [];
  public blastRings: BlastRing[] = [];
  public groundLoots: GroundLoot[] = [];
  public popups: FloatingDamage[] = [];
  public banner: { text: string; color: string; timer: number } | null = null;
  public shakeTimer = 0;
  public shakeIntensity = 0;

  // Inputs
  public keys = new Set<string>();
  public joystickVector: { x: number; y: number } | null = null;
  public joystickVisual: {
    originX: number;
    originY: number;
    curX: number;
    curY: number;
  } | null = null;

  private spawnTimer = 0;
  private statusTickTimer = 0;
  private aiWanderAngle = 0;
  private orbitHitCooldowns = new Map<number, number>();
  private idSeq = 1;
  private rng: () => number;

  public onStateChange?: () => void;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    this.meta = loadMetaSave();
  }

  private nextUid(prefix: string): string {
    this.idSeq += 1;
    return `${prefix}_${this.idSeq}`;
  }

  public nodeLv(id: SkillNodeId): number {
    return this.meta.nodes[id] ?? 0;
  }

  public getMaxDeckSlots(): number {
    let slots = 4;
    if (this.nodeLv('deck_slot_5') > 0) slots = 5;
    if (this.nodeLv('deck_slot_6') > 0) slots = 6;
    return slots;
  }

  // ==========================================
  // SANCTUARY SKILL NODE TREE & DROP DECK
  // ==========================================

  public upgradeSkillNode(nodeId: SkillNodeId): boolean {
    const def = SKILL_NODE_MAP[nodeId];
    if (!def) return false;
    if (!isNodeReachable(nodeId, this.meta.nodes)) return false;

    const lv = this.nodeLv(nodeId);
    if (lv >= def.maxLevel) return false;

    const cost = getSkillNodeCost(nodeId, lv);
    if (this.meta.soulShards < cost) return false;

    this.meta.soulShards -= cost;
    this.meta.nodes[nodeId] = lv + 1;
    this.meta.dropDeck = sanitizeDropDeck(this.meta.dropDeck, this.meta.nodes);
    saveMetaSave(this.meta);
    sfx.playLevelUp();
    this.onStateChange?.();
    return true;
  }

  public toggleDropDeckWeapon(weaponId: WeaponId): boolean {
    if (!isWeaponUnlocked(weaponId, this.meta.nodes)) return false;
    const list = [...this.meta.dropDeck.weapons];
    const idx = list.indexOf(weaponId);
    if (idx !== -1) {
      if (list.length <= MIN_DECK_WEAPONS) return false;
      list.splice(idx, 1);
    } else {
      if (list.length >= MAX_DECK_WEAPONS) return false;
      list.push(weaponId);
    }
    this.meta.dropDeck.weapons = list;
    saveMetaSave(this.meta);
    this.onStateChange?.();
    return true;
  }

  public toggleDropDeckCore(coreId: ModCoreId): boolean {
    if (!isCoreUnlocked(coreId, this.meta.nodes)) return false;
    const list = [...this.meta.dropDeck.cores];
    const idx = list.indexOf(coreId);
    if (idx !== -1) {
      if (list.length <= MIN_DECK_CORES) return false;
      list.splice(idx, 1);
    } else {
      if (list.length >= MAX_DECK_CORES) return false;
      list.push(coreId);
    }
    this.meta.dropDeck.cores = list;
    saveMetaSave(this.meta);
    this.onStateChange?.();
    return true;
  }

  public applyDropDeckPreset(deck: DropDeckConfig): void {
    this.meta.dropDeck = sanitizeDropDeck(deck, this.meta.nodes);
    saveMetaSave(this.meta);
    sfx.playLevelUp();
    this.onStateChange?.();
  }

  public getActiveDeckEvolutions(): EvolutionRecipe[] {
    const wSet = new Set(this.meta.dropDeck.weapons);
    const cSet = new Set(this.meta.dropDeck.cores);
    return EVOLUTION_RECIPES.filter(
      (r) => wSet.has(r.baseWeaponId) && cSet.has(r.requiredCoreId)
    );
  }

  // ==========================================
  // RUN LIFECYCLE
  // ==========================================

  public startRun(): void {
    this.meta.dropDeck = sanitizeDropDeck(this.meta.dropDeck, this.meta.nodes);
    this.phase = 'combat';
    this.playerX = ARENA_W / 2;
    this.playerY = ARENA_H / 2;
    this.facingAngle = 0;
    this.facingLeft = false;
    this.isMoving = false;

    const vitLv = this.nodeLv('vit_1');
    const regenLv = this.nodeLv('regen_shield');
    const overLv = this.nodeLv('overdrive');

    this.maxHp = 140 + vitLv * 30;
    this.hp = this.maxHp;
    this.shield = regenLv * 25;
    this.moveSpeed = 230 * (1 + overLv * 0.14);
    this.pickupPullRadius = 135 * (1 + overLv * 0.3);
    this.invulnTimer = 0;
    this.attackAnim = 0;
    this.orbitAngle = 0;
    this.phoenixReviveAvailable = this.nodeLv('phoenix_revive') > 0;

    this.floor = 1;
    this.floorKills = 0;
    this.floorTargetKills = 22;
    this.floorBossSpawned = false;
    this.floorClearTransitionTimer = 0;

    this.prevLastFloor = this.meta.lastFloor;
    this.prevBestFloor = this.meta.bestFloor;
    this.passedLastRecord = this.prevLastFloor <= 0;
    this.passedBestRecord = this.prevBestFloor <= 0;

    this.kills = 0;
    this.bossesKilled = 0;
    this.earnedShards = 0;
    this.recordBonusShards = 0;
    this.forgeAtkBonus = 0;
    this.chaliceBonus = 0;
    this.totalWeaponFires = 0;

    // Start lean with 1 starter weapon so every new weapon/core/star feels like a HUGE leap!
    const maxSlots = this.getMaxDeckSlots();
    this.deck = Array.from({ length: maxSlots }, () => null);
    const startStars = this.nodeLv('evo_mastery') >= 2 ? 2 : 1;
    const starterWeaponId = this.meta.dropDeck.weapons[0];
    if (starterWeaponId) {
      const w = this.createEquippedWeapon(starterWeaponId);
      w.stars = startStars;
      this.recomputeWeaponCooldown(w);
      this.deck[0] = w;
    }

    // Starter Supply Pack (0 by default; +1 per starter_pack node level)
    this.lootTray = [];
    const packCount = this.nodeLv('starter_pack');
    const deckCores = this.meta.dropDeck.cores;
    const deckWeapons = this.meta.dropDeck.weapons;
    for (let i = 0; i < packCount; i++) {
      if (i % 2 === 0 && deckCores.length > 0) {
        const coreId = deckCores[Math.floor(this.rng() * deckCores.length)];
        this.lootTray.push({
          uid: this.nextUid('tray'),
          kind: 'core',
          coreId,
          rarity: 'rare',
        });
      } else if (deckWeapons.length > 0) {
        const wId = deckWeapons[Math.floor(this.rng() * deckWeapons.length)];
        this.lootTray.push({
          uid: this.nextUid('tray'),
          kind: 'weapon',
          weaponId: wId,
          rarity: 'rare',
        });
      }
    }

    this.relics = new Set<RelicId>();
    this.enemies = [];
    this.projectiles = [];
    this.hazards = [];
    this.lasers = [];
    this.chainArcs = [];
    this.blastRings = [];
    this.groundLoots = [];
    this.popups = [];
    this.banner = {
      text: '⚔️ F1',
      color: FLOOR_BIOMES[0].border,
      timer: 1.4,
    };
    this.shakeTimer = 0;
    this.spawnTimer = 0.6;
    this.statusTickTimer = 0;
    this.orbitHitCooldowns.clear();
    this.clearTransientInputs();

    // Calm, readable Floor 1 opening wave
    this.spawnEnemy('slime');
    this.spawnEnemy('slime');
    this.spawnEnemy('bat');

    this.onStateChange?.();
  }

  public clearTransientInputs(): void {
    this.joystickVector = null;
    this.joystickVisual = null;
  }

  public toggleAutoMove(): void {
    this.autoMoveEnabled = !this.autoMoveEnabled;
    this.onStateChange?.();
  }

  public setSpeed(mult: 1 | 2): void {
    this.speedMult = mult;
    this.onStateChange?.();
  }

  public togglePause(): void {
    if (this.phase === 'combat') {
      this.phase = 'paused';
      this.clearTransientInputs();
      this.onStateChange?.();
    } else if (this.phase === 'paused') {
      this.phase = 'combat';
      this.onStateChange?.();
    }
  }

  public retreatRun(): void {
    if (this.phase === 'combat' || this.phase === 'paused') {
      this.finishRun();
    }
  }

  public returnToSanctuary(): void {
    this.phase = 'sanctuary';
    this.clearTransientInputs();
    this.onStateChange?.();
  }

  public createEquippedWeapon(weaponId: WeaponId): EquippedWeapon {
    if (!this.meta.discoveredWeapons.includes(weaponId)) {
      this.meta.discoveredWeapons.push(weaponId);
      saveMetaSave(this.meta);
    }
    const def = WEAPONS[weaponId];
    const w: EquippedWeapon = {
      uid: this.nextUid('wpn'),
      weaponId,
      stars: 1,
      cores: [],
      cdRemaining: 0.2,
      cdTotal: def.cooldown,
      nextDmgMult: 1.0,
      flashTimer: 0,
      chainLinkTimer: 0,
    };
    this.recomputeWeaponCooldown(w);
    return w;
  }

  public recomputeWeaponCooldown(w: EquippedWeapon): void {
    const def = WEAPONS[w.weaponId];
    const hasteCores = w.cores.filter((c) => c === 'core_haste').length;
    const nodeHaste = Math.max(0.55, 1 - this.nodeLv('haste_1') * 0.06);
    const starSpeed = Math.pow(0.92, w.stars - 1);

    w.cdTotal = Math.max(
      0.2,
      Number((def.cooldown * Math.pow(0.72, hasteCores) * nodeHaste * starSpeed).toFixed(2))
    );
    w.cdRemaining = Math.min(w.cdRemaining, w.cdTotal);
  }

  // ==========================================
  // REAL-TIME 1-TAP / 2-TAP BUILD CRAFTING
  // ==========================================

  public getReadyEvolution(slotIndex: number): EvolutionRecipe | null {
    const w = this.deck[slotIndex];
    if (!w) return null;
    const recipe = EVOLUTION_RECIPES.find((r) => r.baseWeaponId === w.weaponId);
    if (!recipe) return null;

    const inSocket = w.cores.includes(recipe.requiredCoreId);
    const inTray = this.lootTray.some(
      (t) => t.kind === 'core' && t.coreId === recipe.requiredCoreId
    );
    return inSocket || inTray ? recipe : null;
  }

  public getReadyStarMergeTrayUid(slotIndex: number): string | null {
    const w = this.deck[slotIndex];
    if (!w || w.stars >= MAX_STARS) return null;

    const baseRecipe = EVOLUTION_RECIPES.find((r) => r.resultWeaponId === w.weaponId);
    const match = this.lootTray.find(
      (t) =>
        t.kind === 'weapon' &&
        (t.weaponId === w.weaponId ||
          (baseRecipe !== undefined && t.weaponId === baseRecipe.baseWeaponId))
    );
    return match ? match.uid : null;
  }

  private emitCraftPulse(color: string, radius = 96): void {
    this.blastRings.push({
      x: this.playerX,
      y: this.playerY,
      radius,
      color,
      life: 0.34,
      maxLife: 0.34,
    });
  }

  public evolveSlot(slotIndex: number): boolean {
    const w = this.deck[slotIndex];
    const recipe = this.getReadyEvolution(slotIndex);
    if (!w || !recipe) return false;

    const trayIdx = this.lootTray.findIndex(
      (t) => t.kind === 'core' && t.coreId === recipe.requiredCoreId
    );
    if (trayIdx !== -1) {
      this.lootTray.splice(trayIdx, 1);
    } else {
      const sIdx = w.cores.indexOf(recipe.requiredCoreId);
      if (sIdx !== -1) w.cores.splice(sIdx, 1);
    }

    w.weaponId = recipe.resultWeaponId;
    w.flashTimer = 1.0;
    if (!this.meta.discoveredWeapons.includes(w.weaponId)) {
      this.meta.discoveredWeapons.push(w.weaponId);
      saveMetaSave(this.meta);
    }
    this.recomputeWeaponCooldown(w);
    w.cdRemaining = 0.03;

    const evoDef = WEAPONS[w.weaponId];
    this.showBanner(`✨ ${evoDef.name}`, '#fef08a');
    this.triggerExplosion(this.playerX, this.playerY, 220, 80 * this.floor, '#fde047');
    sfx.playEvolution();
    this.onStateChange?.();
    return true;
  }

  public starMergeSlot(slotIndex: number): boolean {
    const w = this.deck[slotIndex];
    const trayUid = this.getReadyStarMergeTrayUid(slotIndex);
    if (!w || !trayUid) return false;

    const idx = this.lootTray.findIndex((t) => t.uid === trayUid);
    if (idx === -1) return false;
    this.lootTray.splice(idx, 1);

    w.stars = Math.min(MAX_STARS, w.stars + 1);
    w.flashTimer = 0.7;
    this.recomputeWeaponCooldown(w);
    w.cdRemaining = 0.04;
    this.emitCraftPulse('#facc15', 110);
    sfx.playLevelUp();
    this.addPopup(
      this.playerX,
      this.playerY - 30,
      `${'★'.repeat(w.stars)}`,
      '#facc15',
      1.2
    );
    this.onStateChange?.();
    return true;
  }

  public equipWeaponFromTray(trayUid: string, slotIndex?: number): boolean {
    const tIdx = this.lootTray.findIndex((t) => t.uid === trayUid && t.kind === 'weapon');
    if (tIdx === -1) return false;
    const item = this.lootTray[tIdx];
    if (item.kind !== 'weapon') return false;

    if (slotIndex !== undefined) {
      const existing = this.deck[slotIndex];
      const baseRec = existing
        ? EVOLUTION_RECIPES.find((r) => r.resultWeaponId === existing.weaponId)
        : undefined;
      if (
        existing &&
        existing.stars < MAX_STARS &&
        (existing.weaponId === item.weaponId || baseRec?.baseWeaponId === item.weaponId)
      ) {
        this.lootTray.splice(tIdx, 1);
        existing.stars += 1;
        existing.flashTimer = 0.7;
        this.recomputeWeaponCooldown(existing);
        existing.cdRemaining = 0.04;
        this.emitCraftPulse('#facc15', 110);
        sfx.playLevelUp();
        this.addPopup(
          this.playerX,
          this.playerY - 30,
          `${'★'.repeat(existing.stars)}`,
          '#facc15',
          1.2
        );
        this.onStateChange?.();
        return true;
      }
    }

    let target = slotIndex;
    if (target === undefined) {
      target = this.deck.findIndex((d) => d === null);
      if (target === -1) return false;
    }
    if (target < 0 || target >= this.deck.length) return false;

    const displaced = this.deck[target];
    this.lootTray.splice(tIdx, 1);
    const newlyEquipped = this.createEquippedWeapon(item.weaponId);
    newlyEquipped.cdRemaining = 0.05;
    this.deck[target] = newlyEquipped;

    if (displaced) {
      for (const c of displaced.cores) {
        this.pushToTrayOrSalvage({
          uid: this.nextUid('tray'),
          kind: 'core',
          coreId: c,
          rarity: 'rare',
        });
      }
      this.pushToTrayOrSalvage({
        uid: this.nextUid('tray'),
        kind: 'weapon',
        weaponId: displaced.weaponId,
        rarity: 'common',
      });
    }

    this.emitCraftPulse(WEAPONS[item.weaponId].color, 88);
    sfx.playLevelUp();
    this.onStateChange?.();
    return true;
  }

  public socketCoreFromTray(trayUid: string, slotIndex: number): boolean {
    const w = this.deck[slotIndex];
    if (!w) return false;
    const tIdx = this.lootTray.findIndex((t) => t.uid === trayUid && t.kind === 'core');
    if (tIdx === -1) return false;
    const item = this.lootTray[tIdx];
    if (item.kind !== 'core') return false;

    this.lootTray.splice(tIdx, 1);

    if (w.cores.length >= MAX_SOCKETS) {
      const popped = w.cores.shift()!;
      this.pushToTrayOrSalvage({
        uid: this.nextUid('tray'),
        kind: 'core',
        coreId: popped,
        rarity: 'rare',
      });
    }

    w.cores.push(item.coreId);
    w.flashTimer = 0.65;
    this.recomputeWeaponCooldown(w);
    w.cdRemaining = 0.04;
    this.emitCraftPulse(MOD_CORES[item.coreId].color, 100);
    sfx.playLevelUp();
    this.onStateChange?.();
    return true;
  }

  public unsocketCore(slotIndex: number, coreIndex: number): boolean {
    const w = this.deck[slotIndex];
    if (!w || coreIndex < 0 || coreIndex >= w.cores.length) return false;
    if (this.lootTray.length >= MAX_TRAY) return false;

    const [removed] = w.cores.splice(coreIndex, 1);
    this.lootTray.push({
      uid: this.nextUid('tray'),
      kind: 'core',
      coreId: removed,
      rarity: 'rare',
    });
    this.recomputeWeaponCooldown(w);
    this.onStateChange?.();
    return true;
  }

  public swapDeckSlots(slotA: number, slotB: number): boolean {
    if (
      slotA < 0 ||
      slotB < 0 ||
      slotA >= this.deck.length ||
      slotB >= this.deck.length ||
      slotA === slotB
    ) {
      return false;
    }
    const tmp = this.deck[slotA];
    this.deck[slotA] = this.deck[slotB];
    this.deck[slotB] = tmp;
    this.onStateChange?.();
    return true;
  }

  public getConvertAtkPerItem(): number {
    const greedMult = this.relics.has('greed_crown') ? 1.5 : 1.0;
    const nodeMult = 1 + this.nodeLv('convert_boost') * 0.35;
    return 0.04 * greedMult * nodeMult;
  }

  public salvageAllTray(): number {
    if (this.lootTray.length === 0) return 0;
    const count = this.lootTray.length;
    this.lootTray = [];

    const atkGain = count * this.getConvertAtkPerItem();
    this.forgeAtkBonus += atkGain;
    const heal = Math.round(
      this.maxHp * Math.min(0.55, count * (0.05 + this.nodeLv('convert_boost') * 0.015))
    );
    this.hp = Math.min(this.maxHp, this.hp + heal);

    this.emitCraftPulse('#4ade80', 95);
    this.addPopup(
      this.playerX,
      this.playerY - 34,
      `⚔️+${Math.round(atkGain * 100)}% ❤️+${heal}`,
      '#fde047',
      1.15
    );
    sfx.playLevelUp();
    this.onStateChange?.();
    return count;
  }

  public salvageSingleTrayItem(trayUid: string): boolean {
    const idx = this.lootTray.findIndex((t) => t.uid === trayUid);
    if (idx === -1) return false;
    this.lootTray.splice(idx, 1);

    const atkGain = this.getConvertAtkPerItem();
    this.forgeAtkBonus += atkGain;
    this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.05));

    this.emitCraftPulse('#4ade80', 76);
    this.addPopup(
      this.playerX,
      this.playerY - 30,
      `⚔️+${Math.round(atkGain * 100)}%`,
      '#4ade80',
      1.0
    );
    this.onStateChange?.();
    return true;
  }

  private pushToTrayOrSalvage(item: TrayItem): void {
    if (this.lootTray.length < MAX_TRAY) {
      this.lootTray.push(item);
    } else {
      const atkGain = this.getConvertAtkPerItem();
      this.forgeAtkBonus += atkGain;
      this.hp = Math.min(this.maxHp, this.hp + 4);
      this.addPopup(
        this.playerX,
        this.playerY - 26,
        `自動魔力+${Math.round(atkGain * 100)}%ATK`,
        '#fde047',
        0.85
      );
    }
  }

  // ==========================================
  // SMART AUTO-PILOT AI & MOVEMENT
  // ==========================================

  private getManualVector(): { x: number; y: number } | null {
    let dx = 0;
    let dy = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dy += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      return { x: dx / len, y: dy / len };
    }
    if (this.joystickVector) return this.joystickVector;
    return null;
  }

  private computeAutoPilotVector(dt: number): { x: number; y: number } {
    let vx = 0;
    let vy = 0;

    let nearestEnemyDist = Infinity;
    let nearestEnemy: ArenaEnemy | null = null;

    for (const e of this.enemies) {
      const dx = this.playerX - e.x;
      const dy = this.playerY - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < nearestEnemyDist) {
        nearestEnemyDist = dist;
        nearestEnemy = e;
      }

      const dangerRadius = e.aiState !== 'chase' ? 230 : e.isBoss ? 200 : 145;
      if (dist < dangerRadius) {
        const weight =
          Math.pow((dangerRadius - dist) / dangerRadius, 1.5) * (e.isBoss ? 4.2 : 2.6);
        vx += (dx / dist) * weight;
        vy += (dy / dist) * weight;
      }
    }

    for (const p of this.projectiles) {
      if (!p.fromEnemy) continue;
      const dx = this.playerX - p.x;
      const dy = this.playerY - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 130) {
        vx += (dx / dist) * 3.0;
        vy += (dy / dist) * 3.0;
      }
    }

    if (this.groundLoots.length > 0 && nearestEnemyDist > 85) {
      let bestLoot: GroundLoot | null = null;
      let bestScore = -Infinity;
      for (const gl of this.groundLoots) {
        const d = Math.hypot(gl.x - this.playerX, gl.y - this.playerY) || 1;
        const rarityBonus =
          gl.rarity === 'mythic' ? 350 : gl.rarity === 'epic' ? 200 : 80;
        const score = rarityBonus - d;
        if (score > bestScore) {
          bestScore = score;
          bestLoot = gl;
        }
      }
      if (bestLoot) {
        const dx = bestLoot.x - this.playerX;
        const dy = bestLoot.y - this.playerY;
        const d = Math.hypot(dx, dy) || 1;
        vx += (dx / d) * 1.9;
        vy += (dy / d) * 1.9;
      }
    } else if (nearestEnemy && nearestEnemyDist > 230) {
      const dx = nearestEnemy.x - this.playerX;
      const dy = nearestEnemy.y - this.playerY;
      const d = Math.hypot(dx, dy) || 1;
      vx += (dx / d) * 0.9;
      vy += (dy / d) * 0.9;
    } else {
      this.aiWanderAngle += dt * 1.1;
      vx += Math.cos(this.aiWanderAngle) * 0.55;
      vy += Math.sin(this.aiWanderAngle) * 0.55;
    }

    const margin = 160;
    if (this.playerX < margin) vx += ((margin - this.playerX) / margin) * 2.5;
    if (this.playerX > ARENA_W - margin)
      vx -= ((this.playerX - (ARENA_W - margin)) / margin) * 2.5;
    if (this.playerY < margin) vy += ((margin - this.playerY) / margin) * 2.5;
    if (this.playerY > ARENA_H - margin)
      vy -= ((this.playerY - (ARENA_H - margin)) / margin) * 2.5;

    const len = Math.hypot(vx, vy);
    if (len < 0.08) return { x: 0, y: 0 };
    return { x: vx / len, y: vy / len };
  }

  // ==========================================
  // MAIN SIMULATION LOOP
  // ==========================================

  public update(rawDt: number): void {
    if (this.phase !== 'combat') return;

    const steps = this.speedMult;
    const stepDt = Math.min(rawDt, 0.05);

    for (let s = 0; s < steps; s++) {
      this.stepWorld(stepDt);
      if (this.phase !== 'combat') break;
    }
  }

  private stepWorld(dt: number): void {
    this.orbitAngle += dt * 4.2;

    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.attackAnim > 0) this.attackAnim = Math.max(0, this.attackAnim - dt * 3.2);
    if (this.shakeTimer > 0) this.shakeTimer -= dt;
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    // Passive HP Regen from regen_shield node
    const regenLv = this.nodeLv('regen_shield');
    if (regenLv > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + regenLv * 1.6 * dt);
    }

    if (this.floorClearTransitionTimer > 0) {
      this.floorClearTransitionTimer -= dt;
      if (this.floorClearTransitionTimer <= 0) {
        this.advanceToNextFloor();
      }
    }

    const manual = this.getManualVector();
    const mv =
      manual ?? (this.autoMoveEnabled ? this.computeAutoPilotVector(dt) : { x: 0, y: 0 });
    const effMoveSpeed = this.moveSpeed * (this.relics.has('wind_boots') ? 1.28 : 1.0);

    if (mv.x !== 0 || mv.y !== 0) {
      this.playerX += mv.x * effMoveSpeed * dt;
      this.playerY += mv.y * effMoveSpeed * dt;
      this.facingAngle = Math.atan2(mv.y, mv.x);
      if (Math.abs(mv.x) > 0.08) this.facingLeft = mv.x < 0;
      this.isMoving = true;
    } else {
      this.isMoving = false;
    }

    this.playerX = Math.max(36, Math.min(ARENA_W - 36, this.playerX));
    this.playerY = Math.max(36, Math.min(ARENA_H - 36, this.playerY));

    let cdRate = 1.0;
    if (this.relics.has('berserk_torc')) {
      cdRate += this.hp <= this.maxHp * 0.5 ? 0.55 : 0.22;
    }

    for (let i = 0; i < this.deck.length; i++) {
      const w = this.deck[i];
      if (!w) continue;
      if (w.flashTimer > 0) w.flashTimer = Math.max(0, w.flashTimer - dt * 3.2);
      if (w.chainLinkTimer > 0) w.chainLinkTimer = Math.max(0, w.chainLinkTimer - dt * 2.5);

      w.cdRemaining -= dt * cdRate;
      if (w.cdRemaining <= 0) {
        w.cdRemaining += w.cdTotal;
        this.fireWeapon(i, false);
      }

      if (w.weaponId === 'iron_shield' || w.weaponId === 'evo_aegis') {
        this.updateOrbitalShieldCollision(w, dt);
      }
    }

    this.statusTickTimer += dt;
    if (this.statusTickTimer >= 0.75) {
      this.statusTickTimer -= 0.75;
      this.tickStatuses();
    }

    this.updateSpawner(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateHazardsAndVisuals(dt);
    this.updateGroundLoots(dt);
  }

  private advanceToNextFloor(): void {
    this.floor += 1;
    this.floorKills = 0;
    this.floorTargetKills = 22 + (this.floor - 1) * 10;
    this.floorBossSpawned = false;

    const vitLv = this.nodeLv('vit_1');
    const heal = Math.round(this.maxHp * 0.22 + vitLv * 8);
    this.hp = Math.min(this.maxHp, this.hp + heal);

    const regenLv = this.nodeLv('regen_shield');
    if (regenLv > 0) {
      this.shield = Math.min(this.maxHp, this.shield + regenLv * 25);
    }

    const biome = FLOOR_BIOMES[(this.floor - 1) % FLOOR_BIOMES.length];

    let brokeRecord = false;
    if (!this.passedLastRecord && this.floor > this.prevLastFloor) {
      this.passedLastRecord = true;
      this.recordBonusShards += 5;
      this.showBanner(`🎉 F${this.floor} +5💎`, '#38bdf8');
      brokeRecord = true;
    }
    if (!this.passedBestRecord && this.floor > this.prevBestFloor) {
      this.passedBestRecord = true;
      this.recordBonusShards += 8;
      this.showBanner(`👑 F${this.floor} +8💎`, '#facc15');
      brokeRecord = true;
    }
    if (brokeRecord) {
      sfx.playRecordBreak();
    } else {
      this.showBanner(`⚔️ F${this.floor}`, biome.border);
      sfx.playLevelUp();
    }

    this.onStateChange?.();
  }

  // ==========================================
  // WEAPON FIRING & CHAIN TRIGGERS
  // ==========================================

  public getOrbitalPositions(
    w: EquippedWeapon
  ): Array<{ x: number; y: number; radius: number; sprite: string }> {
    const def = WEAPONS[w.weaponId];
    const multiCount = w.cores.filter((c) => c === 'core_multi').length;
    const giantCount = w.cores.filter((c) => c === 'core_giant').length;
    const count = def.projectiles + multiCount * 2 + Math.floor(w.stars / 2);
    const orbitR = 72 * def.areaScale * (1 + giantCount * 0.25);
    const hitR = 20 * def.areaScale * (1 + giantCount * 0.35);

    const out: Array<{ x: number; y: number; radius: number; sprite: string }> = [];
    for (let i = 0; i < count; i++) {
      const a =
        this.orbitAngle * (w.weaponId === 'evo_aegis' ? 1.5 : 1.0) +
        (i * Math.PI * 2) / count;
      out.push({
        x: this.playerX + Math.cos(a) * orbitR,
        y: this.playerY + Math.sin(a) * orbitR,
        radius: hitR,
        sprite: def.sprite,
      });
    }
    return out;
  }

  private updateOrbitalShieldCollision(w: EquippedWeapon, dt: number): void {
    for (const [eId, cd] of this.orbitHitCooldowns.entries()) {
      if (cd - dt <= 0) this.orbitHitCooldowns.delete(eId);
      else this.orbitHitCooldowns.set(eId, cd - dt);
    }

    const orbitals = this.getOrbitalPositions(w);
    const dmg = this.computeWeaponDamage(w);
    const ignite = w.cores.filter((c) => c === 'core_ignite').length;
    const venom = w.cores.filter((c) => c === 'core_venom').length * 4;
    const chains = w.cores.filter((c) => c === 'core_chain').length * 2;

    for (const orb of orbitals) {
      for (const e of [...this.enemies]) {
        if (e.hp <= 0 || this.orbitHitCooldowns.has(e.id)) continue;
        if (Math.hypot(e.x - orb.x, e.y - orb.y) <= orb.radius + e.radius) {
          this.orbitHitCooldowns.set(e.id, 0.32);
          const ang = Math.atan2(e.y - this.playerY, e.x - this.playerX);
          this.applyHitWithMods(
            e,
            dmg,
            WEAPONS[w.weaponId].color,
            Math.cos(ang) * 230,
            Math.sin(ang) * 230,
            ignite,
            venom,
            chains,
            0
          );
        }
      }
    }
  }

  private computeWeaponDamage(w: EquippedWeapon): number {
    const def = WEAPONS[w.weaponId];
    const starMult = Math.pow(1.45, w.stars - 1);
    const nodeAtk = 1 + this.nodeLv('atk_1') * 0.14;
    const evoBoost = def.isEvolved ? 1 + this.nodeLv('evo_mastery') * 0.25 : 1.0;
    const giantBoost = 1 + w.cores.filter((c) => c === 'core_giant').length * 0.25;
    const vampBoost = 1 + w.cores.filter((c) => c === 'core_vamp').length * 0.2;
    const barrierBoost = 1 + w.cores.filter((c) => c === 'core_barrier').length * 0.25;

    let anvilMult = 1.0;
    if (this.relics.has('ancient_anvil')) {
      const totalCores = this.deck.reduce(
        (sum, item) => sum + (item ? item.cores.length : 0),
        0
      );
      anvilMult = 1 + totalCores * 0.18;
    }

    const raw =
      def.baseDamage *
      starMult *
      nodeAtk *
      evoBoost *
      giantBoost *
      vampBoost *
      barrierBoost *
      anvilMult *
      (1 + this.forgeAtkBonus + this.chaliceBonus) *
      w.nextDmgMult;

    return Math.max(1, Math.round(raw));
  }

  private fireWeapon(slotIndex: number, isBonusChain: boolean): void {
    const w = this.deck[slotIndex];
    if (!w) return;
    const def = WEAPONS[w.weaponId];

    w.flashTimer = 0.35;
    this.attackAnim = 1.0;

    const dmg = this.computeWeaponDamage(w);
    w.nextDmgMult = 1.0;

    const right = slotIndex < this.deck.length - 1 ? this.deck[slotIndex + 1] : null;
    const left = slotIndex > 0 ? this.deck[slotIndex - 1] : null;
    const chainAmp = 1 + this.nodeLv('chain_amp') * 0.35;

    if (!isBonusChain) {
      this.totalWeaponFires += 1;

      if (this.relics.has('perpetual_gear') && this.totalWeaponFires % 6 === 0) {
        for (const item of this.deck) {
          if (item) item.cdRemaining = Math.max(0, item.cdRemaining - 0.35 * chainAmp);
        }
      }

      if (right) {
        if (w.weaponId === 'iron_sword' || w.weaponId === 'blood_blade') {
          right.nextDmgMult = Math.max(right.nextDmgMult, 1 + 0.32 * chainAmp);
          w.chainLinkTimer = 0.45;
        } else if (w.weaponId === 'evo_laevateinn' || w.weaponId === 'evo_blood_scythe') {
          right.nextDmgMult = Math.max(right.nextDmgMult, 1 + 0.55 * chainAmp);
          w.chainLinkTimer = 0.45;
        }
      }

      if (left && (w.weaponId === 'hunter_bow' || w.weaponId === 'evo_astra')) {
        const reduce = (w.weaponId === 'evo_astra' ? 0.35 : 0.2) * chainAmp;
        left.cdRemaining = Math.max(0, left.cdRemaining - reduce);
        left.chainLinkTimer = 0.45;
      }

      const hasteCount = w.cores.filter((c) => c === 'core_haste').length;
      if (hasteCount > 0 && right) {
        right.cdRemaining = Math.max(0, right.cdRemaining - 0.28 * hasteCount * chainAmp);
        w.chainLinkTimer = 0.45;
      }

      if (
        left &&
        (left.weaponId === 'venom_dagger' || left.weaponId === 'evo_reaper_fang')
      ) {
        left.chainLinkTimer = 0.45;
        this.fireWeapon(slotIndex - 1, true);
      }

      if (this.totalWeaponFires % 3 === 0) {
        for (let j = 0; j < this.deck.length; j++) {
          const other = this.deck[j];
          if (
            j !== slotIndex &&
            other &&
            (other.weaponId === 'arcane_tome' || other.weaponId === 'evo_meteor_staff')
          ) {
            other.chainLinkTimer = 0.45;
            this.fireWeapon(j, true);
          }
        }
      }
    }

    const multiCount = w.cores.filter((c) => c === 'core_multi').length;
    const giantCount = w.cores.filter((c) => c === 'core_giant').length;
    const igniteCount = w.cores.filter((c) => c === 'core_ignite').length;
    const chainCount =
      w.cores.filter((c) => c === 'core_chain').length * 3 +
      (w.weaponId === 'evo_astra' || w.weaponId === 'thunder_lance' ? 2 : 0);
    const venomAmount =
      w.cores.filter((c) => c === 'core_venom').length * 4 +
      (w.weaponId === 'venom_dagger' ? 4 : w.weaponId === 'evo_reaper_fang' ? 8 : 0);
    const vampRatio =
      w.cores.filter((c) => c === 'core_vamp').length * 0.12 +
      (w.weaponId === 'blood_blade' ? 0.1 : w.weaponId === 'evo_blood_scythe' ? 0.2 : 0);
    const barrierCount = w.cores.filter((c) => c === 'core_barrier').length;

    if (barrierCount > 0) {
      this.shield = Math.min(this.maxHp, this.shield + barrierCount * 12);
    }

    const sizeMult =
      def.areaScale * (1 + giantCount * 0.55) * (1 + (w.stars - 1) * 0.16);
    const extraPierce = giantCount * 3 + (w.stars - 1);
    const starExtraShots = Math.floor(w.stars / 2);
    const count = def.projectiles + multiCount * 2 + starExtraShots;
    const aim = this.getAimAngle();

    // Visually tint non-mythic projectiles by the latest elemental core socketed!
    let projColor = def.color;
    if (!def.isEvolved) {
      for (let ci = w.cores.length - 1; ci >= 0; ci--) {
        const cid = w.cores[ci];
        if (
          cid === 'core_ignite' ||
          cid === 'core_venom' ||
          cid === 'core_chain' ||
          cid === 'core_vamp'
        ) {
          projColor = MOD_CORES[cid].color;
          break;
        }
      }
    }

    switch (w.weaponId) {
      case 'iron_sword': {
        sfx.playSlash();
        for (let i = 0; i < count; i++) {
          const a = aim + (i - (count - 1) / 2) * 0.28;
          this.spawnProj({
            style: 'slash_wave',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 490,
            vy: Math.sin(a) * 490,
            angle: a,
            spin: 0,
            radius: 28 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 0,
            returning: false,
            life: 0.58,
            color: projColor,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
          });
        }
        break;
      }

      case 'evo_laevateinn': {
        sfx.playSlash();
        for (let i = 0; i < count; i++) {
          const a = aim + (i * Math.PI * 2) / count;
          this.spawnProj({
            style: 'slash_wave',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 530,
            vy: Math.sin(a) * 530,
            angle: a,
            spin: 0,
            radius: 36 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 0,
            returning: false,
            life: 0.65,
            color: '#fb923c',
            ignite: igniteCount + 1,
            venom: venomAmount,
            chainCount,
            vampRatio,
          });
        }
        this.spawnFireZone(this.playerX, this.playerY, 105 * sizeMult, Math.round(dmg * 0.55));
        break;
      }

      case 'hunter_bow':
      case 'evo_astra': {
        sfx.playShot();
        for (let i = 0; i < count; i++) {
          const a = aim + (i - (count - 1) / 2) * 0.2;
          this.spawnProj({
            style: 'arrow',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 650,
            vy: Math.sin(a) * 650,
            angle: a,
            spin: 0,
            radius: 10 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: w.weaponId === 'evo_astra' ? 8.5 : 5.2,
            returning: false,
            life: 1.3,
            color: projColor,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
          });
        }
        break;
      }

      case 'venom_dagger':
      case 'evo_reaper_fang': {
        sfx.playShot();
        const isReaper = w.weaponId === 'evo_reaper_fang';
        for (let i = 0; i < count; i++) {
          const a = isReaper
            ? this.orbitAngle * 2.2 + (i * Math.PI * 2) / count
            : aim + (i - (count - 1) / 2) * 0.24;
          this.spawnProj({
            style: 'dagger',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 590,
            vy: Math.sin(a) * 590,
            angle: a,
            spin: isReaper ? 15 : 0,
            radius: (isReaper ? 17 : 11) * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 0,
            returning: false,
            life: 0.95,
            color: projColor,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
          });
        }
        break;
      }

      case 'iron_shield':
      case 'evo_aegis': {
        const gain = w.weaponId === 'evo_aegis' ? 38 : 18;
        this.shield = Math.min(this.maxHp, this.shield + gain);
        const accelFactor = w.weaponId === 'evo_aegis' ? 0.65 : 0.8;
        for (const item of this.deck) {
          if (item && item !== w) item.cdRemaining *= accelFactor;
        }
        if (w.weaponId === 'evo_aegis') {
          this.triggerExplosion(
            this.playerX,
            this.playerY,
            225 * sizeMult,
            dmg * 1.45,
            '#2dd4bf'
          );
        }
        break;
      }

      case 'fire_staff':
      case 'evo_meteor_staff': {
        sfx.playBlast();
        for (let i = 0; i < count; i++) {
          let tx = this.playerX + Math.cos(aim + i * 1.3) * 165;
          let ty = this.playerY + Math.sin(aim + i * 1.3) * 165;
          if (this.enemies.length > 0) {
            const pick = this.enemies[Math.floor(this.rng() * this.enemies.length)];
            tx = pick.x + (this.rng() - 0.5) * 36;
            ty = pick.y + (this.rng() - 0.5) * 36;
          }
          const blastR = (w.weaponId === 'evo_meteor_staff' ? 125 : 88) * sizeMult;
          this.triggerExplosion(tx, ty, blastR, dmg, projColor);
          this.spawnFireZone(tx, ty, blastR * 0.85, Math.round(dmg * 0.45));
        }
        break;
      }

      case 'blood_blade':
      case 'evo_blood_scythe': {
        sfx.playSlash();
        for (let i = 0; i < count; i++) {
          const a = aim + (i * Math.PI * 2) / Math.max(1, count);
          this.spawnProj({
            style: 'boomerang',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 490,
            vy: Math.sin(a) * 490,
            angle: a,
            spin: 16,
            radius: 30 * sizeMult,
            damage: dmg,
            pierce: 999,
            homing: 0,
            returning: true,
            life: 1.3,
            color: projColor,
            sprite: def.sprite,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
          });
        }
        break;
      }

      case 'thunder_lance': {
        sfx.playThunder();
        for (let i = 0; i < count; i++) {
          const a = aim + (i - (count - 1) / 2) * 0.24;
          this.fireLaserBeam(
            a,
            700,
            26 * sizeMult,
            dmg,
            projColor,
            igniteCount,
            venomAmount,
            chainCount
          );
        }
        break;
      }

      case 'arcane_tome': {
        sfx.playShot();
        for (let i = 0; i < count; i++) {
          const a = aim + (i * Math.PI * 2) / count;
          this.spawnProj({
            style: 'arcane_orb',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 520,
            vy: Math.sin(a) * 520,
            angle: a,
            spin: 0,
            radius: 12 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 7.0,
            returning: false,
            life: 1.45,
            color: projColor,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
          });
        }
        break;
      }
    }
  }

  private spawnFireZone(x: number, y: number, radius: number, dps: number): void {
    const alchMult = this.relics.has('alchemist_vial') ? 1.5 : 1.0;
    this.hazards.push({
      x,
      y,
      radius: radius * (this.relics.has('alchemist_vial') ? 1.3 : 1.0),
      dps: Math.round(dps * alchMult),
      color: '#f97316',
      life: 2.5,
      maxLife: 2.5,
      tickTimer: 0.2,
    });
  }

  private fireLaserBeam(
    angle: number,
    length: number,
    width: number,
    damage: number,
    color: string,
    ignite: number,
    venom: number,
    chains: number
  ): void {
    const x1 = this.playerX;
    const y1 = this.playerY;
    const x2 = x1 + Math.cos(angle) * length;
    const y2 = y1 + Math.sin(angle) * length;

    this.lasers.push({ x1, y1, x2, y2, width, color, life: 0.22, maxLife: 0.22 });

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;

    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      const t = Math.max(0, Math.min(1, ((e.x - x1) * dx + (e.y - y1) * dy) / lenSq));
      if (Math.hypot(e.x - (x1 + t * dx), e.y - (y1 + t * dy)) <= e.radius + width * 0.6) {
        this.applyHitWithMods(
          e,
          damage,
          color,
          Math.cos(angle) * 140,
          Math.sin(angle) * 140,
          ignite,
          venom,
          chains,
          0
        );
      }
    }
  }

  private spawnProj(
    opts: Omit<ArenaProjectile, 'id' | 'maxLife' | 'fromEnemy' | 'hitIds'> & {
      fromEnemy?: boolean;
    }
  ): void {
    this.projectiles.push({
      ...opts,
      id: this.idSeq++,
      maxLife: opts.life,
      fromEnemy: opts.fromEnemy ?? false,
      hitIds: new Set<number>(),
    });
  }

  private applyHitWithMods(
    enemy: ArenaEnemy,
    damage: number,
    color: string,
    kbX: number,
    kbY: number,
    ignite: number,
    venom: number,
    chainCount: number,
    vampRatio: number
  ): void {
    if (enemy.hp <= 0) return;

    if (venom > 0) enemy.poison += venom;
    if (ignite > 0) enemy.burn += ignite * 3;

    this.damageEnemy(enemy, damage, color, kbX, kbY);

    if (vampRatio > 0 && this.rng() < vampRatio) {
      this.hp = Math.min(this.maxHp, this.hp + 3);
    }

    if (ignite > 0) {
      const alchScale = this.relics.has('alchemist_vial') ? 1.35 : 1.0;
      const blastR = (72 + ignite * 20) * alchScale;
      this.blastRings.push({
        x: enemy.x,
        y: enemy.y,
        radius: blastR,
        color: '#fb923c',
        life: 0.22,
        maxLife: 0.22,
      });
      for (const other of [...this.enemies]) {
        if (other.id !== enemy.id && other.hp > 0) {
          if (Math.hypot(other.x - enemy.x, other.y - enemy.y) <= blastR + other.radius) {
            other.burn += 3;
            this.damageEnemy(other, Math.round(damage * 0.5), '#fb923c', 0, 0);
          }
        }
      }
    }

    if (chainCount > 0 && this.enemies.length > 1) {
      const nearby = this.enemies
        .filter(
          (o) =>
            o.id !== enemy.id &&
            o.hp > 0 &&
            Math.hypot(o.x - enemy.x, o.y - enemy.y) < 250
        )
        .slice(0, chainCount);

      for (const bounce of nearby) {
        this.damageEnemy(bounce, Math.round(damage * 0.6), '#fef08a', 0, 0);
        this.chainArcs.push({
          points: [
            { x: enemy.x, y: enemy.y },
            {
              x: (enemy.x + bounce.x) / 2 + (this.rng() - 0.5) * 24,
              y: (enemy.y + bounce.y) / 2 + (this.rng() - 0.5) * 24,
            },
            { x: bounce.x, y: bounce.y },
          ],
          color: '#fef08a',
          life: 0.2,
          maxLife: 0.2,
        });
      }
    }
  }

  private triggerExplosion(
    x: number,
    y: number,
    radius: number,
    damage: number,
    color: string
  ): void {
    this.blastRings.push({ x, y, radius, color, life: 0.28, maxLife: 0.28 });
    this.shakeTimer = Math.max(this.shakeTimer, 0.14);
    this.shakeIntensity = Math.max(this.shakeIntensity, 5);

    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
        const ang = Math.atan2(e.y - y, e.x - x);
        this.damageEnemy(
          e,
          Math.round(damage),
          color,
          Math.cos(ang) * 180,
          Math.sin(ang) * 180
        );
      }
    }
  }

  private tickStatuses(): void {
    const alchMult = this.relics.has('alchemist_vial') ? 1.5 : 1.0;
    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      if (e.poison > 0) {
        const dmg = Math.max(3, Math.round(e.poison * 3.2 * alchMult));
        e.poison = Math.max(0, e.poison - 1);
        this.damageEnemy(e, dmg, '#c084fc', 0, 0);
      }
      if (e.hp > 0 && e.burn > 0) {
        const dmg = Math.max(3, Math.round(e.burn * 3.6 * alchMult));
        e.burn = Math.max(0, e.burn - 1);
        this.damageEnemy(e, dmg, '#fb923c', 0, 0);
      }
    }
  }

  private findNearestEnemy(fromX = this.playerX, fromY = this.playerY): ArenaEnemy | null {
    let best: ArenaEnemy | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - fromX, e.y - fromY);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private getAimAngle(): number {
    const nearest = this.findNearestEnemy();
    if (nearest) {
      return Math.atan2(nearest.y - this.playerY, nearest.x - this.playerX);
    }
    return this.facingAngle;
  }

  // ==========================================
  // 14-MONSTER FLOOR SPAWNER & DROP DECK LOOT
  // ==========================================

  private getFloorMonsterPool(): EnemyArchetype[] {
    const idx = (this.floor - 1) % 5;
    if (this.floor === 1) return ['slime', 'bat', 'snake', 'goblin'];
    if (idx === 1) return ['dino', 'goblin', 'mushroom', 'slime_venom'];
    if (idx === 2) return ['pyromancer', 'knight', 'bat', 'mushroom', 'slime_venom'];
    if (idx === 3) return ['knight', 'dino', 'snake', 'goblin', 'pyromancer'];
    return ['slime_venom', 'bat', 'snake', 'mushroom', 'dino', 'pyromancer', 'knight'];
  }

  private getFloorBossArchetype(): EnemyArchetype {
    const bossRotation: EnemyArchetype[] = [
      'elite_ogre',
      'boss_dragon',
      'boss_titan',
      'boss_gold_dragon',
    ];
    return bossRotation[(this.floor - 1) % bossRotation.length];
  }

  private updateSpawner(dt: number): void {
    if (this.floorClearTransitionTimer > 0) return;

    if (!this.floorBossSpawned && this.floorKills >= this.floorTargetKills) {
      this.floorBossSpawned = true;
      const boss = this.spawnEnemy(this.getFloorBossArchetype());
      boss.isBoss = true;
      this.showBanner(`👑 BOSS`, '#fb7185');
      this.shakeTimer = 0.3;
      this.shakeIntensity = 8;
      this.onStateChange?.();
    }

    this.spawnTimer -= dt;
    const cap = this.floorBossSpawned ? 18 : Math.min(110, 22 + this.floor * 10);

    if (this.spawnTimer <= 0 && this.enemies.length < cap) {
      this.spawnTimer = Math.max(0.32, 1.25 - this.floor * 0.1);
      const batch = Math.min(6, 1 + Math.floor((this.floor + 1) * 0.65));
      const pool = this.getFloorMonsterPool();

      // Rare Golden Mimic spawn!
      const mimicChance = 0.025 + this.nodeLv('mimic_hunter') * 0.03;
      if (this.rng() < mimicChance && !this.enemies.some((e) => e.archetype === 'mimic')) {
        this.spawnEnemy('mimic');
        this.showBanner('💰 ×2', '#facc15');
      }

      for (let i = 0; i < batch; i++) {
        const arch = pool[Math.floor(this.rng() * pool.length)];
        this.spawnEnemy(arch);
      }
    }
  }

  public spawnEnemy(archetype: EnemyArchetype): ArenaEnemy {
    const angle = this.rng() * Math.PI * 2;
    const dist = 340 + this.rng() * 120;
    const x = Math.max(40, Math.min(ARENA_W - 40, this.playerX + Math.cos(angle) * dist));
    const y = Math.max(40, Math.min(ARENA_H - 40, this.playerY + Math.sin(angle) * dist));

    const hpScale = Math.pow(1.3, this.floor - 1);
    const dmgScale = 1 + (this.floor - 1) * 0.2;

    let radius = 16;
    let hp = 26 * hpScale;
    let speed = 88 + Math.min(55, this.floor * 4);
    let damage = Math.round(8 * dmgScale);
    let isElite = false;
    let isBoss = false;
    let name = 'ブルースライム';

    switch (archetype) {
      case 'slime':
        break;
      case 'slime_venom':
        name = '劇毒スライム';
        radius = 17;
        hp = 34 * hpScale;
        speed = 92 + Math.min(55, this.floor * 4);
        damage = Math.round(10 * dmgScale);
        break;
      case 'bat':
        name = '洞窟コウモリ';
        radius = 15;
        hp = 20 * hpScale;
        speed = 118 + Math.min(55, this.floor * 4);
        damage = Math.round(8 * dmgScale);
        break;
      case 'snake':
        name = '紅牙バイパー';
        radius = 16;
        hp = 28 * hpScale;
        speed = 104 + Math.min(55, this.floor * 4);
        damage = Math.round(10 * dmgScale);
        break;
      case 'goblin':
        name = '荒牙ボア';
        radius = 18;
        hp = 40 * hpScale;
        speed = 96 + Math.min(55, this.floor * 4);
        damage = Math.round(11 * dmgScale);
        break;
      case 'mushroom':
        name = '胞子キノコ';
        radius = 18;
        hp = 46 * hpScale;
        speed = 72 + this.floor * 2;
        damage = Math.round(11 * dmgScale);
        break;
      case 'dino':
        name = '溶岩トカゲ';
        radius = 18;
        hp = 48 * hpScale;
        speed = 98 + Math.min(55, this.floor * 4);
        damage = Math.round(12 * dmgScale);
        break;
      case 'pyromancer':
        name = '呪炎レイス';
        radius = 16;
        hp = 36 * hpScale;
        speed = 78 + this.floor * 2;
        damage = Math.round(11 * dmgScale);
        break;
      case 'knight':
        name = '竜人重装兵';
        radius = 21;
        hp = 82 * hpScale;
        speed = 70 + Math.min(40, this.floor * 3);
        damage = Math.round(14 * dmgScale);
        break;
      case 'mimic':
        name = '黄金ミミック';
        radius = 22;
        hp = 140 * hpScale;
        speed = 110;
        damage = Math.round(13 * dmgScale);
        isElite = true;
        break;
      case 'elite_ogre':
        name = '雷槌の巨神兵';
        radius = 30;
        hp = 350 * hpScale;
        speed = 90;
        damage = Math.round(18 * dmgScale);
        isElite = true;
        break;
      case 'boss_titan':
        name = '紫電の黄金巨神';
        radius = 34;
        hp = 540 * hpScale;
        speed = 94;
        damage = Math.round(21 * dmgScale);
        isBoss = true;
        break;
      case 'boss_dragon':
        name = '紅蓮の深淵竜王';
        radius = 38;
        hp = 680 * hpScale;
        speed = 96;
        damage = Math.round(22 * dmgScale);
        isBoss = true;
        break;
      case 'boss_gold_dragon':
        name = '黄金の古竜王';
        radius = 40;
        hp = 820 * hpScale;
        speed = 100;
        damage = Math.round(25 * dmgScale);
        isBoss = true;
        break;
    }

    const enemy: ArenaEnemy = {
      id: this.idSeq++,
      archetype,
      name,
      x,
      y,
      vx: 0,
      vy: 0,
      radius,
      hp: Math.round(hp),
      maxHp: Math.round(hp),
      speed,
      damage,
      poison: 0,
      burn: 0,
      hitFlash: 0,
      attackAnim: 0,
      facingLeft: x > this.playerX,
      aiTimer: 1.7 + this.rng() * 1.4,
      aiState: 'chase',
      dashDirX: 0,
      dashDirY: 0,
      isElite,
      isBoss,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  private updateEnemies(dt: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 4);
      if (e.attackAnim > 0) e.attackAnim = Math.max(0, e.attackAnim - dt * 2.5);

      const dx = this.playerX - e.x;
      const dy = this.playerY - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;

      if (Math.abs(dx) > 4) e.facingLeft = dx < 0;

      const isCharger =
        e.archetype === 'goblin' ||
        e.archetype === 'dino' ||
        e.archetype === 'snake' ||
        e.isBoss;
      const isShooter =
        e.archetype === 'pyromancer' || e.archetype === 'mushroom';

      if (isCharger) {
        e.aiTimer -= dt;
        if (e.aiState === 'chase') {
          e.x += nx * e.speed * dt;
          e.y += ny * e.speed * dt;
          if (e.aiTimer <= 0 && dist < 290) {
            e.aiState = 'windup';
            e.aiTimer = 0.48;
            e.dashDirX = nx;
            e.dashDirY = ny;
          }
        } else if (e.aiState === 'windup') {
          if (e.aiTimer <= 0) {
            e.aiState = 'dash';
            e.aiTimer = 0.35;
            e.attackAnim = 1.0;
          }
        } else {
          e.x += e.dashDirX * e.speed * 3.0 * dt;
          e.y += e.dashDirY * e.speed * 3.0 * dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'chase';
            e.aiTimer = 2.4;
          }
        }
      } else if (isShooter) {
        if (dist > 235) {
          e.x += nx * e.speed * dt;
          e.y += ny * e.speed * dt;
        }
        e.aiTimer -= dt;
        if (e.aiTimer <= 0 && dist < 360) {
          e.aiTimer = e.archetype === 'mushroom' ? 2.9 : 2.5;
          e.attackAnim = 1.0;
          const orbColor = e.archetype === 'mushroom' ? '#c084fc' : '#fb7185';
          this.spawnProj({
            style: 'enemy_orb',
            x: e.x,
            y: e.y,
            vx: nx * 210,
            vy: ny * 210,
            angle: 0,
            spin: 0,
            radius: 7,
            damage: e.damage,
            pierce: 0,
            homing: 0,
            returning: false,
            life: 2.6,
            color: orbColor,
            fromEnemy: true,
            ignite: 0,
            venom: 0,
            chainCount: 0,
            vampRatio: 0,
          });
        }
      } else {
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
      }

      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vx *= Math.pow(0.04, dt);
      e.vy *= Math.pow(0.04, dt);

      e.x = Math.max(e.radius, Math.min(ARENA_W - e.radius, e.x));
      e.y = Math.max(e.radius, Math.min(ARENA_H - e.radius, e.y));

      if (dist < this.playerRadius + e.radius - 3 && this.invulnTimer <= 0) {
        e.attackAnim = 1.0;
        this.damagePlayer(e.damage);
        if (this.phase !== 'combat') return;
      }
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minD = a.radius + b.radius;
        const dSq = dx * dx + dy * dy;
        if (dSq > 0.01 && dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.3;
          const ox = (dx / d) * push;
          const oy = (dy / d) * push;
          a.x -= ox;
          a.y -= oy;
          b.x += ox;
          b.y += oy;
        }
      }
    }
  }

  private damageEnemy(
    enemy: ArenaEnemy,
    amount: number,
    color: string,
    kbX: number,
    kbY: number
  ): void {
    if (enemy.hp <= 0) return;

    enemy.hp -= amount;
    enemy.hitFlash = 1.0;
    const kbResist = enemy.isBoss ? 0.12 : enemy.isElite ? 0.25 : 1.0;
    enemy.vx += kbX * kbResist;
    enemy.vy += kbY * kbResist;

    this.addPopup(
      enemy.x + (this.rng() - 0.5) * 16,
      enemy.y - enemy.radius - 12,
      `${amount}`,
      amount >= 90 ? '#fef08a' : color,
      amount >= 90 ? 1.18 : 0.9
    );

    if (enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    }
  }

  private handleEnemyKilled(enemy: ArenaEnemy): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx !== -1) this.enemies.splice(idx, 1);

    this.kills += 1;
    this.floorKills += 1;

    if (this.relics.has('blood_chalice') && this.kills % 15 === 0) {
      this.hp = Math.min(this.maxHp, this.hp + 6);
      this.chaliceBonus += 0.03;
    }

    if (enemy.poison > 0) {
      const alchScale = this.relics.has('alchemist_vial') ? 1.35 : 1.0;
      const novaR = 96 * alchScale;
      this.blastRings.push({
        x: enemy.x,
        y: enemy.y,
        radius: novaR,
        color: '#c084fc',
        life: 0.25,
        maxLife: 0.25,
      });
      const novaDmg = Math.max(10, enemy.poison * 5);
      for (const other of [...this.enemies]) {
        if (other.hp > 0 && Math.hypot(other.x - enemy.x, other.y - enemy.y) <= novaR) {
          other.poison += 4;
          this.damageEnemy(other, novaDmg, '#c084fc', 0, 0);
        }
      }
    }

    // Boss loot fountain!
    if (enemy.isBoss) {
      this.bossesKilled += 1;
      this.enemies = [];
      this.projectiles = this.projectiles.filter((p) => !p.fromEnemy);
      const bossDrops = 3 + this.nodeLv('boss_bounty') * 2;
      for (let k = 0; k < bossDrops; k++) {
        this.spawnLootDrop(enemy.x, enemy.y, k <= this.nodeLv('boss_bounty'));
      }
      this.floorClearTransitionTimer = 1.25;
      this.showBanner(`✨ F${this.floor} CLEAR`, '#fde047');
      sfx.playEvolution();
      this.onStateChange?.();
      return;
    }

    // Golden Mimic drops 2 guaranteed high-tier items!
    if (enemy.archetype === 'mimic') {
      this.spawnLootDrop(enemy.x, enemy.y, true);
      this.spawnLootDrop(enemy.x, enemy.y, true);
      return;
    }

    const luckMult =
      1 + this.nodeLv('loot_rate') * 0.12 + (this.relics.has('greed_crown') ? 0.4 : 0);
    const dropChance = enemy.isElite ? 1.0 : Math.min(0.45, 0.085 * luckMult);

    if (this.rng() < dropChance) {
      this.spawnLootDrop(enemy.x, enemy.y, enemy.isElite);
    } else if (this.hp < this.maxHp * 0.8 && this.rng() < 0.08) {
      this.groundLoots.push({
        id: this.idSeq++,
        x: enemy.x,
        y: enemy.y,
        vx: (this.rng() - 0.5) * 90,
        vy: (this.rng() - 0.5) * 90,
        rarity: 'common',
        sprite: './assets/items/10.png',
        label: '回復薬',
        payload: { kind: 'heart', heal: Math.round(this.maxHp * 0.16) },
      });
    }
  }

  /** Drops ONLY weapons & mod cores configured in the player's Drop Deck (+ rare Relics)! */
  public spawnLootDrop(x: number, y: number, highTier = false): void {
    const groundRelics = new Set<RelicId>();
    for (const gl of this.groundLoots) {
      if (gl.payload.kind === 'relic') groundRelics.add(gl.payload.relicId);
    }
    const unownedRelics = ALL_RELIC_IDS.filter(
      (r) => !this.relics.has(r) && !groundRelics.has(r)
    );
    const angle = this.rng() * Math.PI * 2;
    const popSpd = 65 + this.rng() * 75;

    const relicBoost = 1 + this.nodeLv('mimic_hunter') * 0.3;
    const relicProb = (highTier ? 0.52 : 0.055) * relicBoost;

    if (unownedRelics.length > 0 && this.rng() < relicProb) {
      const relicId = unownedRelics[Math.floor(this.rng() * unownedRelics.length)];
      const rDef = RELICS[relicId];
      this.groundLoots.push({
        id: this.idSeq++,
        x,
        y,
        vx: Math.cos(angle) * popSpd,
        vy: Math.sin(angle) * popSpd,
        rarity: 'mythic',
        sprite: rDef.sprite,
        label: rDef.name,
        payload: { kind: 'relic', relicId },
      });
      return;
    }

    const deckCores = this.meta.dropDeck.cores;
    const deckWeapons = this.meta.dropDeck.weapons;

    if (this.rng() < 0.54 && deckCores.length > 0) {
      const coreId = deckCores[Math.floor(this.rng() * deckCores.length)];
      const cDef = MOD_CORES[coreId];
      const matchesEvo = this.deck.some(
        (w) =>
          w &&
          EVOLUTION_RECIPES.some(
            (r) => r.baseWeaponId === w.weaponId && r.requiredCoreId === coreId
          )
      );
      this.groundLoots.push({
        id: this.idSeq++,
        x,
        y,
        vx: Math.cos(angle) * popSpd,
        vy: Math.sin(angle) * popSpd,
        rarity: matchesEvo ? 'epic' : 'rare',
        sprite: cDef.sprite,
        label: cDef.name,
        payload: { kind: 'core', coreId },
      });
    } else if (deckWeapons.length > 0) {
      const weaponId = deckWeapons[Math.floor(this.rng() * deckWeapons.length)];
      const wDef = WEAPONS[weaponId];
      const matchesEquipped = this.deck.some((w) => w && w.weaponId === weaponId);
      this.groundLoots.push({
        id: this.idSeq++,
        x,
        y,
        vx: Math.cos(angle) * popSpd,
        vy: Math.sin(angle) * popSpd,
        rarity: matchesEquipped ? 'rare' : 'common',
        sprite: wDef.sprite,
        label: wDef.name,
        payload: { kind: 'weapon', weaponId },
      });
    }
  }

  private updateGroundLoots(dt: number): void {
    const pullR =
      this.floorClearTransitionTimer > 0
        ? 2500
        : this.pickupPullRadius * (this.relics.has('wind_boots') ? 1.8 : 1.0);

    for (let i = this.groundLoots.length - 1; i >= 0; i--) {
      const gl = this.groundLoots[i];
      gl.x += gl.vx * dt;
      gl.y += gl.vy * dt;
      gl.vx *= Math.pow(0.02, dt);
      gl.vy *= Math.pow(0.02, dt);
      gl.x = Math.max(30, Math.min(ARENA_W - 30, gl.x));
      gl.y = Math.max(30, Math.min(ARENA_H - 30, gl.y));

      const dx = this.playerX - gl.x;
      const dy = this.playerY - gl.y;
      const dist = Math.hypot(dx, dy) || 1;

      if (dist < pullR) {
        const pullSpd = this.floorClearTransitionTimer > 0 ? 780 : 480;
        gl.x += (dx / dist) * pullSpd * dt;
        gl.y += (dy / dist) * pullSpd * dt;
      }

      if (dist <= this.playerRadius + 18) {
        this.groundLoots.splice(i, 1);
        this.collectGroundLoot(gl);
      }
    }
  }

  private collectGroundLoot(gl: GroundLoot): void {
    const p = gl.payload;
    if (p.kind === 'heart') {
      this.hp = Math.min(this.maxHp, this.hp + p.heal);
      this.addPopup(this.playerX, this.playerY - 26, `+${p.heal}HP`, '#4ade80', 1.0);
      sfx.playGem();
      return;
    }

    if (p.kind === 'relic') {
      const isNew = !this.relics.has(p.relicId);
      this.relics.add(p.relicId);
      if (isNew && p.relicId === 'thorn_mail') {
        this.maxHp += 40;
        this.hp = Math.min(this.maxHp, this.hp + 40);
      }
      this.showBanner(`👑 ${RELICS[p.relicId].name}`, '#facc15');
      sfx.playEvolution();
      this.onStateChange?.();
      return;
    }

    sfx.playGem();
    if (p.kind === 'core') {
      this.pushToTrayOrSalvage({
        uid: this.nextUid('tray'),
        kind: 'core',
        coreId: p.coreId,
        rarity: gl.rarity,
      });
    } else {
      this.pushToTrayOrSalvage({
        uid: this.nextUid('tray'),
        kind: 'weapon',
        weaponId: p.weaponId,
        rarity: gl.rarity,
      });
    }
    this.onStateChange?.();
  }

  private damagePlayer(rawAmount: number): void {
    let dmg = rawAmount;
    this.invulnTimer = 0.58;
    sfx.playPlayerHit();

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      dmg -= absorbed;
    }

    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      this.shakeTimer = 0.2;
      this.shakeIntensity = 7;
      this.addPopup(this.playerX, this.playerY - 28, `-${dmg}`, '#ef4444', 1.12);
    } else {
      this.addPopup(this.playerX, this.playerY - 28, 'BLOCK!', '#34d399', 0.95);
    }

    if (this.relics.has('thorn_mail')) {
      this.triggerExplosion(this.playerX, this.playerY, 165, 45 * this.floor, '#34d399');
    }

    if (this.hp <= 0) {
      // Phoenix Revive Keystone Node!
      if (this.phoenixReviveAvailable) {
        this.phoenixReviveAvailable = false;
        this.hp = Math.round(this.maxHp * 0.6);
        this.invulnTimer = 1.6;
        this.triggerExplosion(this.playerX, this.playerY, 280, 140 * this.floor, '#fde047');
        this.showBanner('🔥 復活!', '#fde047');
        sfx.playEvolution();
        this.onStateChange?.();
        return;
      }
      this.finishRun();
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.spin !== 0) p.angle += p.spin * dt;

      if (p.returning && p.life < p.maxLife * 0.55) {
        const dx = this.playerX - p.x;
        const dy = this.playerY - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.vx = (dx / d) * 560;
        p.vy = (dy / d) * 560;
        if (d < 26) {
          this.projectiles.splice(i, 1);
          continue;
        }
      } else if (!p.fromEnemy && p.homing > 0 && this.enemies.length > 0) {
        const target = this.findNearestEnemy(p.x, p.y);
        if (target) {
          const desired = Math.atan2(target.y - p.y, target.x - p.x);
          const spd = Math.hypot(p.vx, p.vy) || 540;
          let diff = desired - Math.atan2(p.vy, p.vx);
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextA =
            Math.atan2(p.vy, p.vx) +
            Math.max(-p.homing * dt, Math.min(p.homing * dt, diff));
          p.vx = Math.cos(nextA) * spd;
          p.vy = Math.sin(nextA) * spd;
          p.angle = nextA;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.fromEnemy) {
        if (Math.hypot(p.x - this.playerX, p.y - this.playerY) <= p.radius + this.playerRadius - 2) {
          if (this.invulnTimer <= 0) this.damagePlayer(p.damage);
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      let removeProj = false;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0 || p.hitIds.has(e.id)) continue;
        if (Math.hypot(p.x - e.x, p.y - e.y) <= p.radius + e.radius) {
          p.hitIds.add(e.id);
          const spd = Math.hypot(p.vx, p.vy) || 1;
          this.applyHitWithMods(
            e,
            p.damage,
            p.color,
            (p.vx / spd) * 115,
            (p.vy / spd) * 115,
            p.ignite,
            p.venom,
            p.chainCount,
            p.vampRatio
          );
          if (p.pierce > 0) p.pierce -= 1;
          else {
            removeProj = true;
            break;
          }
        }
      }

      if (removeProj) this.projectiles.splice(i, 1);
    }
  }

  private updateHazardsAndVisuals(dt: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hz = this.hazards[i];
      hz.life -= dt;
      hz.tickTimer -= dt;
      if (hz.tickTimer <= 0) {
        hz.tickTimer = 0.42;
        for (const e of [...this.enemies]) {
          if (e.hp > 0 && Math.hypot(e.x - hz.x, e.y - hz.y) <= hz.radius + e.radius) {
            e.burn += 2;
            this.damageEnemy(e, hz.dps, hz.color, 0, 0);
          }
        }
      }
      if (hz.life <= 0) this.hazards.splice(i, 1);
    }

    for (let i = this.lasers.length - 1; i >= 0; i--) {
      this.lasers[i].life -= dt;
      if (this.lasers[i].life <= 0) this.lasers.splice(i, 1);
    }
    for (let i = this.chainArcs.length - 1; i >= 0; i--) {
      this.chainArcs[i].life -= dt;
      if (this.chainArcs[i].life <= 0) this.chainArcs.splice(i, 1);
    }
    for (let i = this.blastRings.length - 1; i >= 0; i--) {
      this.blastRings[i].life -= dt;
      if (this.blastRings[i].life <= 0) this.blastRings.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y += pop.vy * dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  private finishRun(): void {
    this.phase = 'gameover';
    this.clearTransientInputs();

    const baseShards = Math.max(
      6,
      this.floor * 5 + Math.floor(this.kills / 10) + this.bossesKilled * 8
    );
    this.earnedShards = baseShards + this.recordBonusShards;

    this.meta.soulShards += this.earnedShards;
    this.meta.lastFloor = this.floor;
    if (this.floor > this.meta.bestFloor) this.meta.bestFloor = this.floor;
    if (this.kills > this.meta.bestKills) this.meta.bestKills = this.kills;
    this.meta.totalRuns += 1;
    saveMetaSave(this.meta);

    this.onStateChange?.();
  }

  private addPopup(
    x: number,
    y: number,
    text: string,
    color: string,
    scale: number
  ): void {
    this.popups.push({ x, y, vy: -38, text, color, scale, life: 0.65, maxLife: 0.65 });
  }

  private showBanner(text: string, color: string): void {
    this.banner = { text, color, timer: 2.6 };
  }
}
