import { sfx } from './audio';
import {
  ALL_CORE_IDS,
  ALL_RELIC_IDS,
  BASE_WEAPON_IDS,
  EVOLUTION_RECIPES,
  SANCTUARY_UPGRADES,
  WEAPONS,
} from './catalog';
import { formatTimeMMSS, getUpgradeCost, loadMetaSave, saveMetaSave } from './storage';
import type {
  ArenaEnemy,
  ArenaPickup,
  ArenaProjectile,
  BlastRing,
  ChainArc,
  DraftOption,
  EnemyArchetype,
  EquippedWeapon,
  FloatingDamage,
  GamePhase,
  GroundHazard,
  LaserBolt,
  MetaSaveData,
  RelicId,
  SanctuaryUpgradeId,
  WeaponId,
} from './types';

export const ARENA_W = 2200;
export const ARENA_H = 2200;
export const MAX_SOCKETS = 2;

export class SurvivorEngine {
  public meta: MetaSaveData;
  public phase: GamePhase = 'sanctuary';

  // Player state
  public playerX = ARENA_W / 2;
  public playerY = ARENA_H / 2;
  public playerRadius = 18;
  public facingAngle = 0;
  public facingLeft = false;
  public isMoving = false;
  public hp = 120;
  public maxHp = 120;
  public shield = 0;
  public moveSpeed = 215;
  public magnetRadius = 125;
  public invulnTimer = 0;
  public attackAnim = 0;
  public dashTimer = 0;
  public dashCooldown = 0;
  public dashMaxCooldown = 2.4;
  public dashDirX = 1;
  public dashDirY = 0;
  public orbitAngle = 0;

  // Progression & Records
  public elapsedSec = 0;
  public prevLastTimeSec = 0;
  public prevBestTimeSec = 0;
  public passedLastRecord = false;
  public passedBestRecord = false;
  public level = 1;
  public xp = 0;
  public xpToNext = 20;
  public kills = 0;
  public bossesKilled = 0;
  public earnedShards = 0;
  public recordBonusShards = 0;

  // Deck & Relics
  public deck: EquippedWeapon[] = [];
  public relics = new Set<RelicId>();
  public draftOptions: DraftOption[] = [];
  public draftIsChest = false;
  private pendingDrafts = 0;
  private totalWeaponFires = 0;
  public chaliceBonus = 0;

  // Arena Entities
  public enemies: ArenaEnemy[] = [];
  public projectiles: ArenaProjectile[] = [];
  public hazards: GroundHazard[] = [];
  public lasers: LaserBolt[] = [];
  public chainArcs: ChainArc[] = [];
  public blastRings: BlastRing[] = [];
  public pickups: ArenaPickup[] = [];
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

  // Internal timers
  private spawnTimer = 0;
  private statusTickTimer = 0;
  private nextSpecialSpawnSec = 25;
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

  public getMaxDeckSlots(): number {
    return Math.min(6, 4 + (this.meta.upgrades.deck_slots ?? 0));
  }

  public getWaveNumber(): number {
    return Math.floor(this.elapsedSec / 20) + 1;
  }

  public buySanctuaryUpgrade(id: SanctuaryUpgradeId): boolean {
    const def = SANCTUARY_UPGRADES.find((u) => u.id === id);
    if (!def) return false;
    const lv = this.meta.upgrades[id] ?? 0;
    if (lv >= def.maxLevel) return false;
    const cost = getUpgradeCost(id, lv);
    if (this.meta.soulShards < cost) return false;

    this.meta.soulShards -= cost;
    this.meta.upgrades[id] = lv + 1;
    saveMetaSave(this.meta);
    sfx.playLevelUp();
    this.onStateChange?.();
    return true;
  }

  public startRun(): void {
    this.phase = 'combat';
    this.playerX = ARENA_W / 2;
    this.playerY = ARENA_H / 2;
    this.facingAngle = 0;
    this.facingLeft = false;
    this.isMoving = false;

    const vitLv = this.meta.upgrades.vitality ?? 0;
    const moveLv = this.meta.upgrades.move_magnet ?? 0;

    this.maxHp = 120 + vitLv * 25;
    this.hp = this.maxHp;
    this.shield = 0;
    this.moveSpeed = 218 * (1 + moveLv * 0.06);
    this.magnetRadius = 130 * (1 + moveLv * 0.2);
    this.invulnTimer = 0;
    this.attackAnim = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashMaxCooldown = 2.3;
    this.orbitAngle = 0;

    this.elapsedSec = 0;
    this.prevLastTimeSec = this.meta.lastTimeSec;
    this.prevBestTimeSec = this.meta.bestTimeSec;
    this.passedLastRecord = this.prevLastTimeSec <= 0;
    this.passedBestRecord = this.prevBestTimeSec <= 0;

    this.level = 1;
    this.xp = 0;
    this.xpToNext = 18;
    this.kills = 0;
    this.bossesKilled = 0;
    this.earnedShards = 0;
    this.recordBonusShards = 0;
    this.chaliceBonus = 0;
    this.totalWeaponFires = 0;
    this.pendingDrafts = 0;

    // Equip starter weapon (+ starter cores if unlocked)
    const starterWeapon = this.createEquippedWeapon('iron_sword');
    const starterCoreCount = Math.min(2, this.meta.upgrades.starter_core ?? 0);
    for (let i = 0; i < starterCoreCount; i++) {
      const c = ALL_CORE_IDS[Math.floor(this.rng() * ALL_CORE_IDS.length)];
      starterWeapon.cores.push(c);
    }
    this.recomputeWeaponCooldown(starterWeapon);
    this.deck = [starterWeapon];

    this.relics = new Set<RelicId>();
    this.draftOptions = [];
    this.enemies = [];
    this.projectiles = [];
    this.hazards = [];
    this.lasers = [];
    this.chainArcs = [];
    this.blastRings = [];
    this.pickups = [];
    this.popups = [];
    this.banner = null;
    this.shakeTimer = 0;
    this.spawnTimer = 0.2;
    this.statusTickTimer = 0;
    this.nextSpecialSpawnSec = 25;
    this.orbitHitCooldowns.clear();
    this.clearTransientInputs();

    // Spawn an initial small pack so action starts within 1 second!
    for (let i = 0; i < 4; i++) {
      this.spawnEnemy('slime');
    }

    this.onStateChange?.();
  }

  public clearTransientInputs(): void {
    this.joystickVector = null;
    this.joystickVisual = null;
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
      cdRemaining: 0.25,
      cdTotal: def.cooldown,
      flashTimer: 0,
    };
    this.recomputeWeaponCooldown(w);
    return w;
  }

  public recomputeWeaponCooldown(w: EquippedWeapon): void {
    const def = WEAPONS[w.weaponId];
    const hasteCores = w.cores.filter((c) => c === 'core_haste').length;
    const sanctHaste = 1 - (this.meta.upgrades.haste_mastery ?? 0) * 0.06;
    const gearMult = this.relics.has('perpetual_gear') ? 0.82 : 1.0;
    const starSpeed = w.stars === 3 ? 0.86 : w.stars === 2 ? 0.93 : 1.0;

    w.cdTotal = Math.max(
      0.24,
      Number(
        (
          def.cooldown *
          Math.pow(0.75, hasteCores) *
          sanctHaste *
          gearMult *
          starSpeed
        ).toFixed(2)
      )
    );
    w.cdRemaining = Math.min(w.cdRemaining, w.cdTotal);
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

  public triggerDash(): void {
    if (this.phase !== 'combat' || this.dashCooldown > 0) return;

    const mv = this.getMoveVector();
    if (mv.x !== 0 || mv.y !== 0) {
      this.dashDirX = mv.x;
      this.dashDirY = mv.y;
    } else {
      this.dashDirX = Math.cos(this.facingAngle);
      this.dashDirY = Math.sin(this.facingAngle);
    }

    this.dashTimer = 0.22;
    this.invulnTimer = Math.max(this.invulnTimer, 0.4);
    const cdMult = this.relics.has('wind_boots') ? 0.65 : 1.0;
    this.dashCooldown = this.dashMaxCooldown * cdMult;

    sfx.playDash();
    this.blastRings.push({
      x: this.playerX,
      y: this.playerY,
      radius: 75,
      color: '#38bdf8',
      life: 0.2,
      maxLife: 0.2,
    });

    // Perpetual Gear relic: dashing triggers all weapons at once!
    if (this.relics.has('perpetual_gear')) {
      for (let i = 0; i < this.deck.length; i++) {
        this.fireWeapon(i, true);
      }
    }
  }

  // ==========================================
  // DRAFT & BUILD EVOLUTION SYSTEM
  // ==========================================

  public openDraft(isChest: boolean): void {
    this.draftIsChest = isChest;
    this.draftOptions = this.generateDraftOptions(isChest);
    this.phase = 'draft';
    this.clearTransientInputs();
    sfx.playLevelUp();
    this.onStateChange?.();
  }

  public generateDraftOptions(isChest: boolean): DraftOption[] {
    const candidates: DraftOption[] = [];

    // 1. Always surface any ready Mythic Evolution!
    for (let i = 0; i < this.deck.length; i++) {
      const w = this.deck[i];
      const recipe = EVOLUTION_RECIPES.find(
        (r) => r.baseWeaponId === w.weaponId && w.cores.includes(r.requiredCoreId)
      );
      if (recipe) {
        candidates.push({
          uid: this.nextUid('opt_evo'),
          kind: 'evolution',
          slotIndex: i,
          recipe,
        });
      }
    }

    // 2. Weapon star upgrades for equipped weapons (< 3 stars)
    for (let i = 0; i < this.deck.length; i++) {
      const w = this.deck[i];
      if (w.stars < 3) {
        candidates.push({
          uid: this.nextUid('opt_upg'),
          kind: 'weapon_upgrade',
          slotIndex: i,
          weaponId: w.weaponId,
          nextStars: (w.stars + 1) as 2 | 3,
        });
      }
    }

    // 3. New weapons if deck has free slots
    if (this.deck.length < this.getMaxDeckSlots()) {
      const equippedBaseOrEvo = new Set(this.deck.map((d) => d.weaponId));
      const availableNew = BASE_WEAPON_IDS.filter((id) => !equippedBaseOrEvo.has(id));
      for (const wId of availableNew) {
        candidates.push({
          uid: this.nextUid('opt_new'),
          kind: 'weapon_new',
          weaponId: wId,
        });
      }
    }

    // 4. Socketable Mod Cores targeting equipped weapons with open sockets (< 2)
    const socketableSlots = this.deck
      .map((w, idx) => ({ w, idx }))
      .filter(({ w }) => w.cores.length < MAX_SOCKETS);

    if (socketableSlots.length > 0) {
      const shuffledCores = [...ALL_CORE_IDS].sort(() => this.rng() - 0.5);
      for (const coreId of shuffledCores.slice(0, 4)) {
        // Prefer pairing an evolution-matching core with its matching weapon if present!
        let pickedTarget =
          socketableSlots.find(({ w }) =>
            EVOLUTION_RECIPES.some(
              (r) => r.baseWeaponId === w.weaponId && r.requiredCoreId === coreId
            )
          ) ?? socketableSlots[Math.floor(this.rng() * socketableSlots.length)];

        const triggersEvoHint = EVOLUTION_RECIPES.some(
          (r) =>
            r.baseWeaponId === pickedTarget.w.weaponId &&
            r.requiredCoreId === coreId
        );

        candidates.push({
          uid: this.nextUid('opt_core'),
          kind: 'core_socket',
          coreId,
          targetSlotIndex: pickedTarget.idx,
          triggersEvoHint,
        });
      }
    }

    // 5. Passive Relics (guaranteed candidate on chests, occasional on level-up)
    const unownedRelics = ALL_RELIC_IDS.filter((r) => !this.relics.has(r));
    if (unownedRelics.length > 0 && (isChest || this.rng() < 0.35)) {
      const rId = unownedRelics[Math.floor(this.rng() * unownedRelics.length)];
      candidates.push({
        uid: this.nextUid('opt_relic'),
        kind: 'relic',
        relicId: rId,
      });
    }

    // Pull out evolutions first so they are NEVER missed, then shuffle the rest!
    const evolutions = candidates.filter((c) => c.kind === 'evolution');
    const others = candidates.filter((c) => c.kind !== 'evolution');
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }

    const finalOptions: DraftOption[] = [...evolutions.slice(0, 1)];
    const usedKeys = new Set<string>();
    for (const opt of others) {
      if (finalOptions.length >= 3) break;
      const key =
        opt.kind === 'weapon_new'
          ? `w_${opt.weaponId}`
          : opt.kind === 'weapon_upgrade'
            ? `u_${opt.slotIndex}`
            : opt.kind === 'core_socket'
              ? `c_${opt.coreId}`
              : opt.kind;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      finalOptions.push(opt);
    }

    while (finalOptions.length < 3) {
      finalOptions.push({
        uid: this.nextUid('opt_heal'),
        kind: 'heal_boost',
      });
    }

    return finalOptions;
  }

  public selectDraftOption(uid: string): boolean {
    if (this.phase !== 'draft') return false;
    const opt = this.draftOptions.find((o) => o.uid === uid);
    if (!opt) return false;

    switch (opt.kind) {
      case 'evolution': {
        const w = this.deck[opt.slotIndex];
        if (w) {
          const cIdx = w.cores.indexOf(opt.recipe.requiredCoreId);
          if (cIdx !== -1) w.cores.splice(cIdx, 1);
          w.weaponId = opt.recipe.resultWeaponId;
          w.flashTimer = 1.0;
          if (!this.meta.discoveredWeapons.includes(w.weaponId)) {
            this.meta.discoveredWeapons.push(w.weaponId);
            saveMetaSave(this.meta);
          }
          this.recomputeWeaponCooldown(w);
          const evoDef = WEAPONS[w.weaponId];
          this.showBanner(`✨ 神話進化！『${evoDef.name}』覚醒!!`, '#fef08a');
          sfx.playEvolution();
        }
        break;
      }

      case 'weapon_new': {
        if (this.deck.length < this.getMaxDeckSlots()) {
          this.deck.push(this.createEquippedWeapon(opt.weaponId));
          sfx.playLevelUp();
        }
        break;
      }

      case 'weapon_upgrade': {
        const w = this.deck[opt.slotIndex];
        if (w) {
          w.stars = opt.nextStars;
          w.flashTimer = 0.6;
          this.recomputeWeaponCooldown(w);
          sfx.playLevelUp();
        }
        break;
      }

      case 'core_socket': {
        const w = this.deck[opt.targetSlotIndex];
        if (w && w.cores.length < MAX_SOCKETS) {
          w.cores.push(opt.coreId);
          w.flashTimer = 0.6;
          this.recomputeWeaponCooldown(w);
          sfx.playLevelUp();
        }
        break;
      }

      case 'relic': {
        this.relics.add(opt.relicId);
        if (opt.relicId === 'thorn_mail') {
          this.maxHp += 35;
          this.hp = Math.min(this.maxHp, this.hp + 35);
        } else if (opt.relicId === 'wind_boots') {
          this.moveSpeed *= 1.22;
        } else if (opt.relicId === 'greed_crown') {
          this.magnetRadius *= 1.6;
        }
        for (const w of this.deck) this.recomputeWeaponCooldown(w);
        sfx.playEvolution();
        break;
      }

      case 'heal_boost': {
        this.maxHp += 15;
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.4));
        sfx.playLevelUp();
        break;
      }
    }

    this.draftOptions = [];

    if (this.pendingDrafts > 0) {
      this.pendingDrafts -= 1;
      this.openDraft(false);
    } else {
      this.phase = 'combat';
      this.onStateChange?.();
    }
    return true;
  }

  public swapDeckOrder(indexA: number, indexB: number): boolean {
    if (
      indexA < 0 ||
      indexB < 0 ||
      indexA >= this.deck.length ||
      indexB >= this.deck.length ||
      indexA === indexB
    ) {
      return false;
    }
    const tmp = this.deck[indexA];
    this.deck[indexA] = this.deck[indexB];
    this.deck[indexB] = tmp;
    this.onStateChange?.();
    return true;
  }

  // ==========================================
  // MAIN 60FPS ARENA UPDATE
  // ==========================================

  private getMoveVector(): { x: number; y: number } {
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
    if (this.joystickVector) {
      return this.joystickVector;
    }
    return { x: 0, y: 0 };
  }

  public update(rawDt: number): void {
    if (this.phase !== 'combat') return;
    const dt = Math.min(rawDt, 0.05);

    this.elapsedSec += dt;
    this.orbitAngle += dt * 3.6;

    // Check Previous & Best survival time records!
    if (!this.passedLastRecord && this.elapsedSec >= this.prevLastTimeSec) {
      this.passedLastRecord = true;
      this.recordBonusShards += 4;
      this.pickups.push({
        id: this.idSeq++,
        kind: 'chest',
        x: Math.max(80, Math.min(ARENA_W - 80, this.playerX + 90)),
        y: this.playerY,
        value: 1,
        magnetized: false,
      });
      this.showBanner(
        `🎉 前回記録 (${formatTimeMMSS(this.prevLastTimeSec)}) 突破!! 祝福の宝箱出現!`,
        '#38bdf8'
      );
      sfx.playRecordBreak();
      this.onStateChange?.();
    }

    if (!this.passedBestRecord && this.elapsedSec >= this.prevBestTimeSec) {
      this.passedBestRecord = true;
      this.recordBonusShards += 6;
      this.showBanner(
        `👑 自己最高記録 (${formatTimeMMSS(this.prevBestTimeSec)}) 更新!! +6💎`,
        '#facc15'
      );
      sfx.playRecordBreak();
      this.onStateChange?.();
    }

    // Decay timers
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    if (this.attackAnim > 0) this.attackAnim = Math.max(0, this.attackAnim - dt * 3);
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.shakeTimer > 0) this.shakeTimer -= dt;
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    // Gentle passive regen from vitality upgrade
    const vitLv = this.meta.upgrades.vitality ?? 0;
    if (vitLv > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + vitLv * 0.35 * dt);
    }

    // Player Movement
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      const spd = this.moveSpeed * 2.85;
      this.playerX += this.dashDirX * spd * dt;
      this.playerY += this.dashDirY * spd * dt;
      this.isMoving = true;
    } else {
      const mv = this.getMoveVector();
      if (mv.x !== 0 || mv.y !== 0) {
        this.playerX += mv.x * this.moveSpeed * dt;
        this.playerY += mv.y * this.moveSpeed * dt;
        this.facingAngle = Math.atan2(mv.y, mv.x);
        if (Math.abs(mv.x) > 0.08) {
          this.facingLeft = mv.x < 0;
        }
        this.isMoving = true;
      } else {
        this.isMoving = false;
      }
    }

    this.playerX = Math.max(36, Math.min(ARENA_W - 36, this.playerX));
    this.playerY = Math.max(36, Math.min(ARENA_H - 36, this.playerY));

    // Update Weapon Deck Cooldowns & Continuous Orbitals
    const berserkSpeed =
      this.relics.has('berserk_torc') && this.hp <= this.maxHp * 0.6 ? 1.4 : 1.0;

    for (let i = 0; i < this.deck.length; i++) {
      const w = this.deck[i];
      if (w.flashTimer > 0) w.flashTimer = Math.max(0, w.flashTimer - dt * 3);
      w.cdRemaining -= dt * berserkSpeed;
      if (w.cdRemaining <= 0) {
        w.cdRemaining += w.cdTotal;
        this.fireWeapon(i, false);
      }
      if (w.weaponId === 'iron_shield' || w.weaponId === 'evo_aegis') {
        this.updateOrbitalShieldCollision(w, dt);
      }
    }

    // Status DoT ticks every 0.8s
    this.statusTickTimer += dt;
    if (this.statusTickTimer >= 0.8) {
      this.statusTickTimer -= 0.8;
      this.tickEnemyStatuses();
    }

    this.updateSpawner(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateHazardsAndVisuals(dt);
    this.updatePickups(dt);
  }

  // ==========================================
  // WEAPON FIRING & SYNERGY TRIGGERS
  // ==========================================

  public getOrbitalPositions(
    w: EquippedWeapon
  ): Array<{ x: number; y: number; radius: number; sprite: string }> {
    const def = WEAPONS[w.weaponId];
    const multiCount = w.cores.filter((c) => c === 'core_multi').length;
    const giantCount = w.cores.filter((c) => c === 'core_giant').length;
    const count = def.projectiles + multiCount * 2 + (w.stars - 1);
    const orbitR = 68 * def.areaScale * (1 + giantCount * 0.25);
    const hitR = 18 * def.areaScale * (1 + giantCount * 0.35);

    const out: Array<{ x: number; y: number; radius: number; sprite: string }> = [];
    for (let i = 0; i < count; i++) {
      const a = this.orbitAngle * (w.weaponId === 'evo_aegis' ? 1.45 : 1.0) + (i * Math.PI * 2) / count;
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
    const venom = w.cores.filter((c) => c === 'core_venom').length * 3;
    const chains = w.cores.filter((c) => c === 'core_chain').length;

    for (const orb of orbitals) {
      for (const e of [...this.enemies]) {
        if (e.hp <= 0 || this.orbitHitCooldowns.has(e.id)) continue;
        const d = Math.hypot(e.x - orb.x, e.y - orb.y);
        if (d <= orb.radius + e.radius) {
          this.orbitHitCooldowns.set(e.id, 0.38);
          const ang = Math.atan2(e.y - this.playerY, e.x - this.playerX);
          this.applyHitWithMods(
            e,
            dmg,
            WEAPONS[w.weaponId].color,
            Math.cos(ang) * 240,
            Math.sin(ang) * 240,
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
    const starMult = w.stars === 3 ? 2.15 : w.stars === 2 ? 1.5 : 1.0;
    const sanctAtk = 1 + (this.meta.upgrades.attack_power ?? 0) * 0.12;
    const giantBoost = 1 + w.cores.filter((c) => c === 'core_giant').length * 0.2;
    const barrierBoost = 1 + w.cores.filter((c) => c === 'core_barrier').length * 0.2;
    const berserkAtk =
      this.relics.has('berserk_torc') && this.hp <= this.maxHp * 0.6 ? 1.25 : 1.0;

    let anvilMult = 1.0;
    if (this.relics.has('ancient_anvil')) {
      const totalCores = this.deck.reduce((sum, item) => sum + item.cores.length, 0);
      anvilMult = 1 + totalCores * 0.16;
    }

    return Math.max(
      1,
      Math.round(
        def.baseDamage *
          starMult *
          sanctAtk *
          giantBoost *
          barrierBoost *
          berserkAtk *
          anvilMult *
          (1 + this.chaliceBonus)
      )
    );
  }

  private fireWeapon(slotIndex: number, isChainTrigger: boolean): void {
    const w = this.deck[slotIndex];
    if (!w) return;
    const def = WEAPONS[w.weaponId];

    w.flashTimer = 0.35;
    this.attackAnim = 1.0;

    if (!isChainTrigger) {
      this.totalWeaponFires += 1;

      // Haste core accelerates right neighbor
      const hasteCount = w.cores.filter((c) => c === 'core_haste').length;
      const right = this.deck[slotIndex + 1];
      if (hasteCount > 0 && right) {
        right.cdRemaining = Math.max(0, right.cdRemaining - 0.28 * hasteCount);
      }

      // Left neighbor Venom Dagger / Reaper Fang auto-follow-up!
      const left = slotIndex > 0 ? this.deck[slotIndex - 1] : undefined;
      if (
        left &&
        (left.weaponId === 'venom_dagger' || left.weaponId === 'evo_reaper_fang')
      ) {
        this.fireWeapon(slotIndex - 1, true);
      }

      // Arcane Tome triggers free volley every 4 weapon fires!
      if (this.totalWeaponFires % 4 === 0) {
        for (let j = 0; j < this.deck.length; j++) {
          if (j !== slotIndex && this.deck[j].weaponId === 'arcane_tome') {
            this.fireWeapon(j, true);
          }
        }
      }
    }

    const multiCount = w.cores.filter((c) => c === 'core_multi').length;
    const giantCount = w.cores.filter((c) => c === 'core_giant').length;
    const igniteCount = w.cores.filter((c) => c === 'core_ignite').length;
    const chainCount =
      w.cores.filter((c) => c === 'core_chain').length +
      (w.weaponId === 'evo_astra' ? 2 : 0);
    const venomAmount =
      w.cores.filter((c) => c === 'core_venom').length * 4 +
      (w.weaponId === 'venom_dagger' ? 3 : w.weaponId === 'evo_reaper_fang' ? 7 : 0);
    const vampRatio =
      w.cores.filter((c) => c === 'core_vamp').length * 0.08 +
      (w.weaponId === 'blood_blade' ? 0.08 : w.weaponId === 'evo_blood_scythe' ? 0.16 : 0);
    const barrierCount = w.cores.filter((c) => c === 'core_barrier').length;

    if (barrierCount > 0) {
      this.shield = Math.min(this.maxHp, this.shield + barrierCount * 10);
    }

    const dmg = this.computeWeaponDamage(w);
    const sizeMult = def.areaScale * (1 + giantCount * 0.4) * (w.stars === 3 ? 1.2 : 1.0);
    const extraPierce = giantCount * 2 + (w.stars - 1);
    const count = def.projectiles + multiCount * 2 + (w.stars >= 3 ? 1 : 0);
    const aim = this.getAimAngle();

    switch (w.weaponId) {
      case 'iron_sword': {
        sfx.playSlash();
        for (let i = 0; i < count; i++) {
          const spread = (i - (count - 1) / 2) * 0.28;
          const a = aim + spread;
          this.spawnProj({
            style: 'slash_wave',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 460,
            vy: Math.sin(a) * 460,
            angle: a,
            spin: 0,
            radius: 26 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 0,
            returning: false,
            life: 0.55,
            color: def.color,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
            explodeRadius: 0,
          });
        }
        break;
      }

      case 'evo_laevateinn': {
        sfx.playSlash();
        const totalWaves = Math.max(6, count);
        for (let i = 0; i < totalWaves; i++) {
          const a = aim + (i * Math.PI * 2) / totalWaves;
          this.spawnProj({
            style: 'slash_wave',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 500,
            vy: Math.sin(a) * 500,
            angle: a,
            spin: 0,
            radius: 34 * sizeMult,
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
            explodeRadius: 0,
          });
        }
        this.spawnFireZone(this.playerX, this.playerY, 95 * sizeMult, Math.round(dmg * 0.55));
        break;
      }

      case 'hunter_bow':
      case 'evo_astra': {
        sfx.playShot();
        for (let i = 0; i < count; i++) {
          const spread = (i - (count - 1) / 2) * 0.22;
          const a = aim + spread;
          this.spawnProj({
            style: 'arrow',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 620,
            vy: Math.sin(a) * 620,
            angle: a,
            spin: 0,
            radius: 9 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: w.weaponId === 'evo_astra' ? 7.5 : 4.5,
            returning: false,
            life: 1.35,
            color: def.color,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
            explodeRadius: 0,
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
            ? this.orbitAngle * 2 + (i * Math.PI * 2) / count
            : aim + (i - (count - 1) / 2) * 0.25;
          this.spawnProj({
            style: 'dagger',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 560,
            vy: Math.sin(a) * 560,
            angle: a,
            spin: isReaper ? 14 : 0,
            radius: (isReaper ? 16 : 10) * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 0,
            returning: false,
            life: 0.95,
            color: def.color,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
            explodeRadius: 0,
          });
        }
        break;
      }

      case 'iron_shield':
      case 'evo_aegis': {
        const gain = w.weaponId === 'evo_aegis' ? 35 : 16;
        this.shield = Math.min(this.maxHp, this.shield + gain);
        if (w.weaponId === 'evo_aegis') {
          this.triggerExplosion(
            this.playerX,
            this.playerY,
            210 * sizeMult,
            dmg * 1.4,
            '#2dd4bf'
          );
        }
        break;
      }

      case 'fire_staff':
      case 'evo_meteor_staff': {
        sfx.playBlast();
        const shots = w.weaponId === 'evo_meteor_staff' ? Math.max(4, count) : count;
        for (let i = 0; i < shots; i++) {
          let tx = this.playerX + Math.cos(aim + i * 1.2) * 180;
          let ty = this.playerY + Math.sin(aim + i * 1.2) * 180;
          if (this.enemies.length > 0) {
            const pick = this.enemies[Math.floor(this.rng() * this.enemies.length)];
            tx = pick.x + (this.rng() - 0.5) * 40;
            ty = pick.y + (this.rng() - 0.5) * 40;
          }
          const blastR = (w.weaponId === 'evo_meteor_staff' ? 115 : 82) * sizeMult;
          this.triggerExplosion(tx, ty, blastR, dmg, def.color);
          this.spawnFireZone(tx, ty, blastR * 0.85, Math.round(dmg * 0.42));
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
            vx: Math.cos(a) * 470,
            vy: Math.sin(a) * 470,
            angle: a,
            spin: 15,
            radius: 28 * sizeMult,
            damage: dmg,
            pierce: 999,
            homing: 0,
            returning: true,
            life: 1.35,
            color: def.color,
            sprite: def.sprite,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
            explodeRadius: 0,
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
            720,
            24 * sizeMult,
            dmg,
            def.color,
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
          const a = aim + (i - (count - 1) / 2) * 0.35;
          this.spawnProj({
            style: 'arcane_orb',
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 500,
            vy: Math.sin(a) * 500,
            angle: a,
            spin: 0,
            radius: 11 * sizeMult,
            damage: dmg,
            pierce: def.pierce + extraPierce,
            homing: 6.5,
            returning: false,
            life: 1.5,
            color: def.color,
            ignite: igniteCount,
            venom: venomAmount,
            chainCount,
            vampRatio,
            explodeRadius: 0,
          });
        }
        break;
      }
    }
  }

  private spawnFireZone(x: number, y: number, radius: number, dps: number): void {
    const alchMult = this.relics.has('alchemist_vial') ? 1.45 : 1.0;
    this.hazards.push({
      x,
      y,
      radius: radius * (this.relics.has('alchemist_vial') ? 1.25 : 1.0),
      dps: Math.round(dps * alchMult),
      color: '#f97316',
      life: 2.6,
      maxLife: 2.6,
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

    this.lasers.push({
      x1,
      y1,
      x2,
      y2,
      width,
      color,
      life: 0.22,
      maxLife: 0.22,
    });

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;

    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      const t = Math.max(0, Math.min(1, ((e.x - x1) * dx + (e.y - y1) * dy) / lenSq));
      const px = x1 + t * dx;
      const py = y1 + t * dy;
      if (Math.hypot(e.x - px, e.y - py) <= e.radius + width * 0.6) {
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

  private spawnProj(opts: Omit<ArenaProjectile, 'id' | 'maxLife' | 'fromEnemy' | 'hitIds'> & { fromEnemy?: boolean }): void {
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
      this.healPlayer(2);
    }

    if (ignite > 0) {
      const blastR = 64 + ignite * 16;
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
            other.burn += 2;
            this.damageEnemy(other, Math.round(damage * 0.45), '#fb923c', 0, 0);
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
            Math.hypot(o.x - enemy.x, o.y - enemy.y) < 230
        )
        .slice(0, chainCount);

      for (const bounce of nearby) {
        this.damageEnemy(bounce, Math.round(damage * 0.55), '#fef08a', 0, 0);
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
    this.blastRings.push({
      x,
      y,
      radius,
      color,
      life: 0.28,
      maxLife: 0.28,
    });
    this.shakeTimer = Math.max(this.shakeTimer, 0.14);
    this.shakeIntensity = Math.max(this.shakeIntensity, 5);

    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d <= radius + e.radius) {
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

  private tickEnemyStatuses(): void {
    const alchMult = this.relics.has('alchemist_vial') ? 1.45 : 1.0;
    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      if (e.poison > 0) {
        const dmg = Math.max(2, Math.round(e.poison * 2.8 * alchMult));
        e.poison = Math.max(0, e.poison - 1);
        this.damageEnemy(e, dmg, '#c084fc', 0, 0);
      }
      if (e.hp > 0 && e.burn > 0) {
        const dmg = Math.max(2, Math.round(e.burn * 3.2 * alchMult));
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
  // SWARM SPAWNER & ENEMY AI
  // ==========================================

  private updateSpawner(dt: number): void {
    // Spawn Elite every 30s and Dragon Boss every 60s!
    if (this.elapsedSec >= this.nextSpecialSpawnSec) {
      const isBossTime = Math.round(this.nextSpecialSpawnSec) % 60 === 0;
      this.nextSpecialSpawnSec += 30;
      if (isBossTime) {
        this.spawnEnemy('boss_dragon');
        this.showBanner('👑 巨大ボス『紅蓮の深淵竜王』襲来!!', '#fb7185');
        this.shakeTimer = 0.35;
        this.shakeIntensity = 9;
      } else {
        this.spawnEnemy('elite_ogre');
        this.showBanner('⚠️ エリート『雷槌の巨神兵』出現！（撃破で宝箱）', '#facc15');
      }
    }

    this.spawnTimer -= dt;
    const wave = this.getWaveNumber();
    const maxMobCap = Math.min(145, 35 + wave * 12);

    if (this.spawnTimer <= 0 && this.enemies.length < maxMobCap) {
      this.spawnTimer = Math.max(0.22, 0.92 - wave * 0.06);
      const batch = Math.min(7, 2 + Math.floor(wave * 0.7));

      for (let i = 0; i < batch; i++) {
        const r = this.rng();
        let arch: EnemyArchetype = 'slime';
        if (wave >= 3 && r < 0.18) arch = 'knight';
        else if (wave >= 2 && r < 0.38) arch = 'pyromancer';
        else if (wave >= 1 && r < 0.62) arch = 'goblin';
        this.spawnEnemy(arch);
      }
    }
  }

  public spawnEnemy(archetype: EnemyArchetype): ArenaEnemy {
    const angle = this.rng() * Math.PI * 2;
    const dist = 430 + this.rng() * 130;
    const x = Math.max(40, Math.min(ARENA_W - 40, this.playerX + Math.cos(angle) * dist));
    const y = Math.max(40, Math.min(ARENA_H - 40, this.playerY + Math.sin(angle) * dist));

    const wave = this.getWaveNumber();
    const hpScale = Math.pow(1.22, wave - 1);
    const dmgScale = 1 + (wave - 1) * 0.16;

    let radius = 16;
    let hp = 26 * hpScale;
    let speed = 84 + Math.min(55, wave * 4);
    let damage = Math.round(9 * dmgScale);
    let xpValue = 5;
    let isElite = false;
    let isBoss = false;
    let name = 'スライム';

    switch (archetype) {
      case 'slime':
        break;
      case 'goblin':
        name = '荒牙ボア';
        radius = 18;
        hp = 40 * hpScale;
        speed = 96 + Math.min(55, wave * 4);
        damage = Math.round(12 * dmgScale);
        xpValue = 7;
        break;
      case 'knight':
        name = '竜人重装兵';
        radius = 21;
        hp = 82 * hpScale;
        speed = 68 + Math.min(40, wave * 3);
        damage = Math.round(15 * dmgScale);
        xpValue = 12;
        break;
      case 'pyromancer':
        name = '呪炎レイス';
        radius = 16;
        hp = 34 * hpScale;
        speed = 76 + wave * 2;
        damage = Math.round(11 * dmgScale);
        xpValue = 8;
        break;
      case 'elite_ogre':
        name = '雷槌の巨神兵';
        radius = 30;
        hp = 420 * hpScale;
        speed = 86;
        damage = Math.round(20 * dmgScale);
        xpValue = 35;
        isElite = true;
        break;
      case 'boss_dragon':
        name = '紅蓮の深淵竜王';
        radius = 38;
        hp = 1350 * hpScale;
        speed = 94;
        damage = Math.round(26 * dmgScale);
        xpValue = 90;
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
      xpValue,
      poison: 0,
      burn: 0,
      hitFlash: 0,
      attackAnim: 0,
      facingLeft: x > this.playerX,
      aiTimer: 1.8 + this.rng() * 1.5,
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

      if (Math.abs(dx) > 4) {
        e.facingLeft = dx < 0;
      }

      if (e.archetype === 'goblin' || e.isBoss) {
        e.aiTimer -= dt;
        if (e.aiState === 'chase') {
          e.x += nx * e.speed * dt;
          e.y += ny * e.speed * dt;
          if (e.aiTimer <= 0 && dist < 310) {
            e.aiState = 'windup';
            e.aiTimer = 0.5;
            e.dashDirX = nx;
            e.dashDirY = ny;
          }
        } else if (e.aiState === 'windup') {
          if (e.aiTimer <= 0) {
            e.aiState = 'dash';
            e.aiTimer = 0.38;
            e.attackAnim = 1.0;
          }
        } else {
          e.x += e.dashDirX * e.speed * 3.1 * dt;
          e.y += e.dashDirY * e.speed * 3.1 * dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'chase';
            e.aiTimer = 2.5;
          }
        }
      } else if (e.archetype === 'pyromancer') {
        if (dist > 250) {
          e.x += nx * e.speed * dt;
          e.y += ny * e.speed * dt;
        }
        e.aiTimer -= dt;
        if (e.aiTimer <= 0 && dist < 380) {
          e.aiTimer = 2.6;
          e.attackAnim = 1.0;
          this.spawnProj({
            style: 'enemy_orb',
            x: e.x,
            y: e.y,
            vx: nx * 215,
            vy: ny * 215,
            angle: 0,
            spin: 0,
            radius: 7,
            damage: e.damage,
            pierce: 0,
            homing: 0,
            returning: false,
            life: 2.8,
            color: '#fb7185',
            fromEnemy: true,
            ignite: 0,
            venom: 0,
            chainCount: 0,
            vampRatio: 0,
            explodeRadius: 0,
          });
        }
      } else {
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
      }

      // Knockback decay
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

    // Soft enemy separation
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
    const kbResist = enemy.isBoss ? 0.1 : enemy.isElite ? 0.25 : 1.0;
    enemy.vx += kbX * kbResist;
    enemy.vy += kbY * kbResist;

    this.popups.push({
      x: enemy.x + (this.rng() - 0.5) * 16,
      y: enemy.y - enemy.radius - 12,
      vy: -38,
      text: `${amount}`,
      color: amount >= 80 ? '#fef08a' : color,
      scale: amount >= 80 ? 1.18 : 0.9,
      life: 0.65,
      maxLife: 0.65,
    });

    if (enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    }
  }

  private handleEnemyKilled(enemy: ArenaEnemy): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx !== -1) this.enemies.splice(idx, 1);

    this.kills += 1;

    // Blood Chalice relic growth
    if (this.relics.has('blood_chalice') && this.kills % 20 === 0) {
      this.healPlayer(5);
      this.chaliceBonus = Math.min(0.6, this.chaliceBonus + 0.02);
    }

    // Venom death-nova chain explosion!!
    if (enemy.poison > 0) {
      const novaR = 88;
      this.blastRings.push({
        x: enemy.x,
        y: enemy.y,
        radius: novaR,
        color: '#c084fc',
        life: 0.25,
        maxLife: 0.25,
      });
      const novaDmg = Math.max(8, enemy.poison * 5);
      for (const other of [...this.enemies]) {
        if (other.hp > 0 && Math.hypot(other.x - enemy.x, other.y - enemy.y) <= novaR) {
          other.poison += 3;
          this.damageEnemy(other, novaDmg, '#c084fc', 0, 0);
        }
      }
    }

    // Drop XP gem
    this.pickups.push({
      id: this.idSeq++,
      kind: 'xp',
      x: enemy.x,
      y: enemy.y,
      value: enemy.xpValue,
      magnetized: false,
    });

    // Elite & Boss drop real Treasure Chests!
    if (enemy.isBoss || enemy.isElite) {
      if (enemy.isBoss) this.bossesKilled += 1;
      this.pickups.push({
        id: this.idSeq++,
        kind: 'chest',
        x: enemy.x,
        y: enemy.y,
        value: 1,
        magnetized: false,
      });
    } else if (this.rng() < 0.025) {
      this.pickups.push({
        id: this.idSeq++,
        kind: 'heart',
        x: enemy.x,
        y: enemy.y,
        value: 18,
        magnetized: false,
      });
    }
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
      this.shakeIntensity = 8;
      this.popups.push({
        x: this.playerX,
        y: this.playerY - 28,
        vy: -35,
        text: `-${dmg}`,
        color: '#ef4444',
        scale: 1.15,
        life: 0.75,
        maxLife: 0.75,
      });
    } else {
      this.popups.push({
        x: this.playerX,
        y: this.playerY - 28,
        vy: -35,
        text: 'SHIELD!',
        color: '#34d399',
        scale: 1.0,
        life: 0.65,
        maxLife: 0.65,
      });
    }

    if (this.relics.has('thorn_mail')) {
      this.triggerExplosion(this.playerX, this.playerY, 155, 35 + this.level * 5, '#34d399');
    }

    if (this.hp <= 0) {
      this.finishRun();
    }
  }

  private healPlayer(amount: number): void {
    if (amount <= 0 || this.hp >= this.maxHp) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.spin !== 0) {
        p.angle += p.spin * dt;
      }

      if (p.returning && p.life < p.maxLife * 0.55) {
        const dx = this.playerX - p.x;
        const dy = this.playerY - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const spd = 540;
        p.vx = (dx / d) * spd;
        p.vy = (dy / d) * spd;
        if (d < 26) {
          this.projectiles.splice(i, 1);
          continue;
        }
      } else if (!p.fromEnemy && p.homing > 0 && this.enemies.length > 0) {
        const target = this.findNearestEnemy(p.x, p.y);
        if (target) {
          const desired = Math.atan2(target.y - p.y, target.x - p.x);
          const spd = Math.hypot(p.vx, p.vy) || 520;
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
          if (this.invulnTimer <= 0) {
            this.damagePlayer(p.damage);
          }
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
          if (p.pierce > 0) {
            p.pierce -= 1;
          } else {
            removeProj = true;
            break;
          }
        }
      }

      if (removeProj) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateHazardsAndVisuals(dt: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hz = this.hazards[i];
      hz.life -= dt;
      hz.tickTimer -= dt;
      if (hz.tickTimer <= 0) {
        hz.tickTimer = 0.45;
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

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      const dx = this.playerX - pk.x;
      const dy = this.playerY - pk.y;
      const dist = Math.hypot(dx, dy) || 1;

      if (pk.kind !== 'chest' && (pk.magnetized || dist < this.magnetRadius)) {
        pk.magnetized = true;
        pk.x += (dx / dist) * 480 * dt;
        pk.y += (dy / dist) * 480 * dt;
      }

      const pickupRange = pk.kind === 'chest' ? this.playerRadius + 24 : this.playerRadius + 14;
      if (dist <= pickupRange) {
        this.pickups.splice(i, 1);
        if (pk.kind === 'xp') {
          sfx.playGem();
          const mult = this.relics.has('greed_crown') ? 1.3 : 1.0;
          this.gainXp(Math.round(pk.value * mult));
        } else if (pk.kind === 'heart') {
          this.healPlayer(pk.value);
          sfx.playLevelUp();
        } else if (pk.kind === 'chest') {
          this.openDraft(true);
          return;
        }
      }
    }
  }

  private gainXp(amount: number): void {
    this.xp += amount;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.xpToNext = Math.round(this.xpToNext * 1.28 + 10);
      if (this.phase === 'combat') {
        this.openDraft(false);
      } else {
        this.pendingDrafts += 1;
      }
    }
  }

  private finishRun(): void {
    this.phase = 'gameover';
    this.clearTransientInputs();

    const survived = Math.floor(this.elapsedSec);
    const baseShards = Math.max(
      5,
      Math.floor(survived / 6) + Math.floor(this.kills / 12) + this.bossesKilled * 12
    );
    this.earnedShards = baseShards + this.recordBonusShards;

    this.meta.soulShards += this.earnedShards;
    this.meta.lastTimeSec = survived;
    if (survived > this.meta.bestTimeSec) {
      this.meta.bestTimeSec = survived;
    }
    if (this.kills > this.meta.bestKills) {
      this.meta.bestKills = this.kills;
    }
    this.meta.totalRuns += 1;
    saveMetaSave(this.meta);

    this.onStateChange?.();
  }

  private showBanner(text: string, color: string): void {
    this.banner = { text, color, timer: 2.8 };
  }
}
