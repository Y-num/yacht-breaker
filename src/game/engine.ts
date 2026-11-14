import { sfx } from './audio';
import { HANDS, STARTER_CLASSES } from './catalog';
import {
  clearAllLocks,
  getActiveFace,
  rollDice,
  setDieFaceMod,
  setDieFaceValue,
} from './dice';
import { evaluateDice, suggestAutoLocks } from './hands';
import { generateShopOffers, pickLevelUpPerks } from './shop';
import type {
  DieState,
  Enemy,
  EnemyKind,
  Explosion,
  FloatingText,
  GamePhase,
  HandEval,
  HandId,
  LaserBeam,
  LevelUpPerk,
  MeteorStrike,
  Particle,
  Pickup,
  Projectile,
  RelicId,
  RunStats,
  ShopItem,
  SlashRing,
  StarterId,
} from './types';

export const ARENA_W = 1600;
export const ARENA_H = 1200;
export const MAX_STORY_WAVE = 10;

interface Vec2 {
  x: number;
  y: number;
}

export class GameEngine {
  public phase: GamePhase = 'title';
  public starterId: StarterId = 'gambler';

  // Player state
  public playerX = ARENA_W / 2;
  public playerY = ARENA_H / 2;
  public playerRadius = 16;
  public facingAngle = 0;
  public hp = 100;
  public maxHp = 100;
  public moveSpeed = 215;
  public invulnTimer = 0;
  public dashTimer = 0;
  public dashCooldown = 0;
  public dashMaxCooldown = 2.2;
  public dashDirX = 1;
  public dashDirY = 0;
  public magnetRadius = 115;

  // Progression & Build
  public level = 1;
  public xp = 0;
  public xpToNext = 25;
  public gold = 16;
  public wave = 1;
  public waveTimer = 24;
  public waveDuration = 24;
  public isEndless = false;

  public dice: DieState[] = [];
  public maxLocks = 2;
  public autoHoldEnabled = true;
  public manualTouchedThisCycle = false;

  public handLevels: Record<HandId, number> = this.createDefaultHandLevels();
  public relics = new Set<RelicId>();
  public globalDamageMult = 1.0;
  public rollSpeedBonus = 1.0;

  // Roll cycle (1 -> 2 -> 3)
  public rollStep: 1 | 2 | 3 = 1;
  public rollTimer = 0;
  public baseRollInterval = 1.05;
  public lastHandEval: HandEval | null = null;
  public lastFinalHandId: HandId | null = null;
  public handBannerTimer = 0;

  // Entities
  public enemies: Enemy[] = [];
  public projectiles: Projectile[] = [];
  public lasers: LaserBeam[] = [];
  public slashRings: SlashRing[] = [];
  public meteors: MeteorStrike[] = [];
  public explosions: Explosion[] = [];
  public pickups: Pickup[] = [];
  public floatingTexts: FloatingText[] = [];
  public particles: Particle[] = [];

  // Screen shake
  public shakeTime = 0;
  public shakeIntensity = 0;

  // Modals / Shop
  public levelUpChoices: LevelUpPerk[] = [];
  public shopOffers: ShopItem[] = [];
  public shopRerollCost = 5;
  public pendingShopItemUid: string | null = null;

  // Spawner
  private spawnTimer = 0;
  private bossSpawnedThisWave = false;
  private entityIdSeq = 1;

  // Input state
  public keys = new Set<string>();
  public pointerTarget: Vec2 | null = null;
  public joystickVector: Vec2 | null = null;
  public joystickVisual: {
    originX: number;
    originY: number;
    curX: number;
    curY: number;
  } | null = null;

  // Run stats
  public stats: RunStats = this.createEmptyStats();

  // Notification hook for UI refresh
  public onStateChange?: () => void;

  public clearTransientInputs(): void {
    this.pointerTarget = null;
    this.joystickVector = null;
    this.joystickVisual = null;
  }

  private createDefaultHandLevels(): Record<HandId, number> {
    return {
      high_card: 1,
      one_pair: 1,
      two_pair: 1,
      three_kind: 1,
      small_straight: 1,
      full_house: 1,
      large_straight: 1,
      four_kind: 1,
      yacht: 1,
    };
  }

  private createEmptyStats(): RunStats {
    return {
      kills: 0,
      totalDamage: 0,
      biggestHit: 0,
      rollsCount: 0,
      handCounts: {
        high_card: 0,
        one_pair: 0,
        two_pair: 0,
        three_kind: 0,
        small_straight: 0,
        full_house: 0,
        large_straight: 0,
        four_kind: 0,
        yacht: 0,
      },
    };
  }

  public startNewRun(starterId: StarterId): void {
    const starter =
      STARTER_CLASSES.find((s) => s.id === starterId) ?? STARTER_CLASSES[0];
    this.starterId = starter.id;

    this.playerX = ARENA_W / 2;
    this.playerY = ARENA_H / 2;
    this.hp = starter.maxHp;
    this.maxHp = starter.maxHp;
    this.moveSpeed = starter.moveSpeed;
    this.invulnTimer = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashMaxCooldown = 2.2;
    this.magnetRadius = 115;

    this.level = 1;
    this.xp = 0;
    this.xpToNext = 22;
    this.gold = starter.startGold;
    this.wave = 1;
    this.isEndless = false;

    this.dice = starter.createDice();
    this.maxLocks = starter.maxLocks;
    this.autoHoldEnabled = true;
    this.manualTouchedThisCycle = false;

    this.handLevels = this.createDefaultHandLevels();
    this.relics = new Set<RelicId>();
    this.globalDamageMult = 1.0;
    this.rollSpeedBonus = 1.0;

    this.rollStep = 1;
    this.rollTimer = 0;
    this.lastHandEval = null;
    this.lastFinalHandId = null;
    this.handBannerTimer = 0;

    this.stats = this.createEmptyStats();
    this.pendingShopItemUid = null;
    this.levelUpChoices = [];
    this.shopOffers = [];

    this.startWave(1);
  }

  public startWave(waveNum: number): void {
    this.wave = waveNum;
    this.phase = 'combat';
    this.playerX = ARENA_W / 2;
    this.playerY = ARENA_H / 2;
    this.enemies = [];
    this.projectiles = [];
    this.lasers = [];
    this.slashRings = [];
    this.meteors = [];
    this.explosions = [];
    this.pickups = [];
    this.floatingTexts = [];
    this.particles = [];
    this.bossSpawnedThisWave = false;
    this.spawnTimer = 0.4;

    if (waveNum === MAX_STORY_WAVE) {
      // Final Boss wave: lasts until Boss defeated (timer shows elapsed/enrage or 60s)
      this.waveDuration = 75;
      this.waveTimer = 75;
    } else {
      this.waveDuration = Math.min(40, 22 + waveNum * 2);
      this.waveTimer = this.waveDuration;
    }

    // Start first roll almost immediately
    this.rollStep = 3;
    this.rollTimer = Math.max(0, this.getEffectiveRollInterval() - 0.25);
    clearAllLocks(this.dice);
    this.manualTouchedThisCycle = false;
    this.onStateChange?.();
  }

  public getEffectiveMaxLocks(): number {
    const relicBonus = this.relics.has('rigged_magnet') ? 1 : 0;
    return Math.min(this.dice.length, this.maxLocks + relicBonus);
  }

  public getEffectiveRollInterval(): number {
    const relicSpeed = this.relics.has('overclock_spring') ? 1.38 : 1.0;
    return Math.max(0.32, this.baseRollInterval / (this.rollSpeedBonus * relicSpeed));
  }

  public toggleLock(dieIndex: number): void {
    if (this.phase !== 'combat') return;
    const die = this.dice[dieIndex];
    if (!die) return;

    if (die.locked) {
      die.locked = false;
      this.manualTouchedThisCycle = true;
      sfx.playLock(false);
    } else {
      const lockedCount = this.dice.filter((d) => d.locked).length;
      if (lockedCount >= this.getEffectiveMaxLocks()) {
        // Flash hint
        this.addFloatingText(
          this.playerX,
          this.playerY - 34,
          `ロック上限 (${this.getEffectiveMaxLocks()}個)`,
          '#f87171',
          0.95
        );
        return;
      }
      die.locked = true;
      this.manualTouchedThisCycle = true;
      sfx.playLock(true);
    }
    this.onStateChange?.();
  }

  public toggleAutoHold(): void {
    this.autoHoldEnabled = !this.autoHoldEnabled;
    if (this.autoHoldEnabled && this.phase === 'combat' && this.rollStep < 3) {
      this.applySmartAutoHold();
    }
    sfx.playLock(this.autoHoldEnabled);
    this.onStateChange?.();
  }

  private applySmartAutoHold(): void {
    const suggested = suggestAutoLocks(
      this.dice,
      this.getEffectiveMaxLocks(),
      this.relics
    );
    clearAllLocks(this.dice);
    for (const idx of suggested) {
      if (this.dice[idx]) this.dice[idx].locked = true;
    }
  }

  public triggerDash(): void {
    if (this.phase !== 'combat') return;
    if (this.dashCooldown > 0) return;

    const dir = this.getMoveVector();
    if (dir.x !== 0 || dir.y !== 0) {
      this.dashDirX = dir.x;
      this.dashDirY = dir.y;
    } else {
      this.dashDirX = Math.cos(this.facingAngle);
      this.dashDirY = Math.sin(this.facingAngle);
    }

    this.dashTimer = 0.2;
    this.invulnTimer = Math.max(this.invulnTimer, 0.34);
    this.dashCooldown = this.dashMaxCooldown;

    // Instant roll advance! (Tactical synergy between dodge & dice tempo)
    this.rollTimer = this.getEffectiveRollInterval();

    sfx.playDash();
    for (let i = 0; i < 10; i++) {
      this.particles.push({
        x: this.playerX,
        y: this.playerY,
        vx: -this.dashDirX * (70 + Math.random() * 120) + (Math.random() - 0.5) * 60,
        vy: -this.dashDirY * (70 + Math.random() * 120) + (Math.random() - 0.5) * 60,
        size: 4 + Math.random() * 4,
        color: '#38bdf8',
        life: 0.28,
        maxLife: 0.28,
      });
    }
  }

  public togglePause(): void {
    if (this.phase === 'combat') {
      this.phase = 'paused';
      this.onStateChange?.();
    } else if (this.phase === 'paused') {
      this.phase = 'combat';
      this.onStateChange?.();
    }
  }

  public chooseLevelUpPerk(perkId: string): void {
    if (this.phase !== 'level_up') return;
    switch (perkId) {
      case 'roll_speed':
        this.rollSpeedBonus += 0.15;
        break;
      case 'might':
        this.globalDamageMult += 0.2;
        break;
      case 'lock_slot':
        this.maxLocks += 1;
        break;
      case 'max_hp':
        this.maxHp += 25;
        this.hp = Math.min(this.maxHp, this.hp + 30);
        break;
      case 'move_speed':
        this.moveSpeed *= 1.14;
        this.dashMaxCooldown = Math.max(1.1, this.dashMaxCooldown * 0.85);
        break;
      case 'magnet':
        this.magnetRadius *= 1.55;
        break;
    }

    this.levelUpChoices = [];
    this.phase = 'combat';
    sfx.playShopBuy();
    this.onStateChange?.();
  }

  public selectShopItem(uid: string): void {
    if (this.phase !== 'shop') return;
    const item = this.shopOffers.find((i) => i.uid === uid);
    if (!item || item.sold) return;
    if (this.gold < item.cost) return;

    if (item.kind === 'face_value' || item.kind === 'face_mod') {
      // Toggle pending face-stamp mode
      this.pendingShopItemUid =
        this.pendingShopItemUid === uid ? null : uid;
      this.onStateChange?.();
      return;
    }

    if (item.kind === 'hand_level') {
      this.gold -= item.cost;
      this.handLevels[item.handId] += 1;
      item.sold = true;
      this.pendingShopItemUid = null;
      sfx.playShopBuy();
      this.onStateChange?.();
      return;
    }

    if (item.kind === 'relic') {
      this.gold -= item.cost;
      this.relics.add(item.relicId);
      item.sold = true;
      this.pendingShopItemUid = null;

      // Immediate relic effects
      if (item.relicId === 'sixth_die' && this.dice.length < 6) {
        this.dice.push({
          id: this.dice.length,
          faces: [
            { value: 1, mod: 'none' },
            { value: 2, mod: 'none' },
            { value: 3, mod: 'none' },
            { value: 4, mod: 'none' },
            { value: 5, mod: 'none' },
            { value: 6, mod: 'none' },
          ],
          currentFaceIndex: 0,
          locked: false,
          rollAnim: 0,
          tumbleValue: 1,
        });
      }
      if (item.relicId === 'blood_pact') {
        this.maxHp += 20;
        this.hp = Math.min(this.maxHp, this.hp + 20);
      }

      sfx.playLevelUp();
      this.onStateChange?.();
    }
  }

  public applyPendingStampToFace(dieIndex: number, faceIndex: number): boolean {
    if (this.phase !== 'shop' || !this.pendingShopItemUid) return false;
    const item = this.shopOffers.find(
      (i) => i.uid === this.pendingShopItemUid && !i.sold
    );
    const die = this.dice[dieIndex];
    if (!item || !die) return false;
    if (this.gold < item.cost) return false;

    if (item.kind === 'face_value') {
      setDieFaceValue(die, faceIndex, item.targetValue);
    } else if (item.kind === 'face_mod') {
      setDieFaceMod(die, faceIndex, item.mod);
    } else {
      return false;
    }

    this.gold -= item.cost;
    item.sold = true;
    this.pendingShopItemUid = null;
    sfx.playShopBuy();
    this.onStateChange?.();
    return true;
  }

  public rerollShop(): void {
    if (this.phase !== 'shop') return;
    if (this.gold < this.shopRerollCost) return;
    this.gold -= this.shopRerollCost;
    this.shopRerollCost += 2;
    this.pendingShopItemUid = null;
    this.shopOffers = generateShopOffers(this.wave, this.relics);
    sfx.playDiceRoll();
    this.onStateChange?.();
  }

  public buyShopHeal(): void {
    if (this.phase !== 'shop') return;
    const cost = 6;
    if (this.gold < cost || this.hp >= this.maxHp) return;
    this.gold -= cost;
    this.hp = Math.min(this.maxHp, this.hp + 30);
    sfx.playShopBuy();
    this.onStateChange?.();
  }

  public continueNextWaveFromShop(): void {
    if (this.phase !== 'shop') return;
    this.pendingShopItemUid = null;
    this.startWave(this.wave + 1);
  }

  public continueEndlessMode(): void {
    if (this.phase !== 'victory') return;
    this.isEndless = true;
    this.openShop();
  }

  private openShop(): void {
    // Collect leftover pickups automatically at wave end
    for (const p of this.pickups) {
      if (p.kind === 'xp') this.gainXp(p.value, false);
      else if (p.kind === 'gold') this.gold += p.value;
    }
    this.pickups = [];

    this.phase = 'shop';
    this.clearTransientInputs();
    this.pendingShopItemUid = null;
    this.shopRerollCost = 5;
    this.shopOffers = generateShopOffers(this.wave, this.relics);
    sfx.playWaveClear();
    this.onStateChange?.();
  }

  private getMoveVector(): Vec2 {
    let dx = 0;
    let dy = 0;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dy += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;

    if (dx === 0 && dy === 0 && this.joystickVector) {
      dx = this.joystickVector.x;
      dy = this.joystickVector.y;
    } else if (dx === 0 && dy === 0 && this.pointerTarget) {
      const pdx = this.pointerTarget.x - this.playerX;
      const pdy = this.pointerTarget.y - this.playerY;
      const dist = Math.hypot(pdx, pdy);
      if (dist > 14) {
        dx = pdx / dist;
        dy = pdy / dist;
      }
    } else if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
    }

    return { x: dx, y: dy };
  }

  public update(dt: number): void {
    // Cap dt to prevent huge physics jumps on tab switch
    const clampedDt = Math.min(dt, 0.05);
    if (this.phase !== 'combat') return;

    // 1. Timers
    if (this.invulnTimer > 0) this.invulnTimer -= clampedDt;
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - clampedDt);
    if (this.handBannerTimer > 0) this.handBannerTimer -= clampedDt;
    if (this.shakeTime > 0) this.shakeTime -= clampedDt;

    // 2. Player movement
    if (this.dashTimer > 0) {
      this.dashTimer -= clampedDt;
      const spd = this.moveSpeed * 2.85;
      this.playerX += this.dashDirX * spd * clampedDt;
      this.playerY += this.dashDirY * spd * clampedDt;
    } else {
      const mv = this.getMoveVector();
      if (mv.x !== 0 || mv.y !== 0) {
        this.playerX += mv.x * this.moveSpeed * clampedDt;
        this.playerY += mv.y * this.moveSpeed * clampedDt;
        this.facingAngle = Math.atan2(mv.y, mv.x);
      }
    }

    this.playerX = Math.max(24, Math.min(ARENA_W - 24, this.playerX));
    this.playerY = Math.max(24, Math.min(ARENA_H - 24, this.playerY));

    // 3. Dice tumble visuals & Roll Cycle
    let animSettled = false;
    for (const die of this.dice) {
      if (die.rollAnim > 0) {
        die.rollAnim = Math.max(0, die.rollAnim - clampedDt * 4.5);
        die.tumbleValue = (((Math.floor(Math.random() * 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6));
        if (die.rollAnim === 0) animSettled = true;
      }
    }
    if (animSettled) {
      this.onStateChange?.();
    }

    this.rollTimer += clampedDt;
    const interval = this.getEffectiveRollInterval();
    if (this.rollTimer >= interval) {
      this.rollTimer -= interval;
      this.advanceRollStep();
    }

    // 4. Wave spawner & wave completion
    this.updateSpawner(clampedDt);

    // 5. Update enemies
    this.updateEnemies(clampedDt);

    // 6. Update projectiles, lasers, slash rings, meteors, explosions
    this.updateProjectiles(clampedDt);
    this.updateEffects(clampedDt);

    // 7. Update pickups
    this.updatePickups(clampedDt);

    // 8. Check wave end
    if (this.wave === MAX_STORY_WAVE && !this.isEndless) {
      const bossAlive = this.enemies.some((e) => e.isBoss);
      if (this.bossSpawnedThisWave && !bossAlive) {
        this.phase = 'victory';
        this.clearTransientInputs();
        sfx.playLevelUp();
        this.onStateChange?.();
        return;
      }
      this.waveTimer = Math.max(0, this.waveTimer - clampedDt);
    } else {
      this.waveTimer -= clampedDt;
      if (this.waveTimer <= 0) {
        this.openShop();
        return;
      }
    }
  }

  private advanceRollStep(): void {
    if (this.rollStep === 3) {
      // Begin new 3-step cycle
      this.rollStep = 1;
      clearAllLocks(this.dice);
      this.manualTouchedThisCycle = false;
      rollDice(this.dice, Math.random, this.relics.has('loaded_weight'));
      if (this.autoHoldEnabled) {
        this.applySmartAutoHold();
      }
      this.fireQuickShot();
      sfx.playDiceRoll();
    } else if (this.rollStep === 1) {
      this.rollStep = 2;
      rollDice(this.dice, Math.random, this.relics.has('loaded_weight'));
      if (this.autoHoldEnabled && !this.manualTouchedThisCycle) {
        this.applySmartAutoHold();
      }
      this.fireQuickShot();
      sfx.playDiceRoll();
    } else {
      // Step 2 -> Step 3 (FINAL BURST!)
      this.rollStep = 3;
      rollDice(this.dice, Math.random, this.relics.has('loaded_weight'));
      this.executeFinalHandBurst();
    }

    this.stats.rollsCount += 1;
    this.onStateChange?.();
  }

  private getEvalContext() {
    return {
      handLevels: this.handLevels,
      relics: this.relics,
      gold: this.gold,
      lockedCount: this.dice.filter((d) => d.locked).length,
      lastHandId: this.lastFinalHandId,
    };
  }

  private findNearestEnemy(fromX = this.playerX, fromY = this.playerY): Enemy | null {
    let best: Enemy | null = null;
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

  private fireQuickShot(): void {
    const ev = evaluateDice(this.dice, this.getEvalContext());
    this.lastHandEval = ev;

    const aim = this.getAimAngle();
    const pipSum = this.dice.reduce((s, d) => s + getActiveFace(d).value, 0);
    const dmg = Math.round((8 + pipSum * 0.65) * this.globalDamageMult);

    for (const offset of [-0.14, 0.14]) {
      const a = aim + offset;
      this.spawnProjectile({
        x: this.playerX,
        y: this.playerY,
        vx: Math.cos(a) * 520,
        vy: Math.sin(a) * 520,
        radius: 6,
        damage: dmg,
        pierce: 0,
        bounces: 0,
        homing: 0,
        explodeRadius: 0,
        color: '#94a3b8',
        life: 1.0,
      });
    }
    sfx.playQuickShot();
  }

  private executeFinalHandBurst(): void {
    const ev = evaluateDice(this.dice, this.getEvalContext());
    this.lastHandEval = ev;
    this.lastFinalHandId = ev.handId;
    this.handBannerTimer = 1.65;
    this.stats.handCounts[ev.handId] += 1;

    // Apply immediate face mod economy/healing/curse
    if (ev.goldEarned > 0) {
      this.gold += ev.goldEarned;
      this.addFloatingText(
        this.playerX,
        this.playerY - 46,
        `+${ev.goldEarned}G`,
        '#facc15',
        1.1
      );
      sfx.playCoin();
    }
    if (ev.healAmount > 0 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + ev.healAmount);
      this.addFloatingText(
        this.playerX + 20,
        this.playerY - 38,
        `+${ev.healAmount} HP`,
        '#4ade80',
        1.0
      );
    }
    if (ev.selfDamage > 0) {
      this.hp = Math.max(1, this.hp - ev.selfDamage);
      this.addFloatingText(
        this.playerX - 20,
        this.playerY - 38,
        `呪印 -${ev.selfDamage}`,
        '#c084fc',
        0.95
      );
    }

    const totalDamage = Math.round(
      ev.baseDamage * ev.totalMult * this.globalDamageMult
    );
    const handColor = HANDS[ev.handId].color;
    const baseAngle = this.getAimAngle();
    const extraPierce = ev.pierceCount;

    // Dramatic Hand callout
    const label = ev.isPinzoro
      ? `🔴 ピンゾロ ${ev.handName}! ×${ev.totalMult}`
      : `${ev.handName}! ×${ev.totalMult}`;
    this.addFloatingText(
      this.playerX,
      this.playerY - 34,
      label,
      handColor,
      ev.handId === 'yacht' ? 1.65 : 1.25
    );

    sfx.playHandBurst(ev.handId);

    switch (ev.handId) {
      case 'high_card': {
        for (const off of [-0.22, 0, 0.22]) {
          const a = baseAngle + off;
          this.spawnProjectile({
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 560,
            vy: Math.sin(a) * 560,
            radius: 7,
            damage: totalDamage,
            pierce: extraPierce,
            bounces: 0,
            homing: 0,
            explodeRadius: 0,
            color: handColor,
            life: 1.25,
          });
        }
        break;
      }

      case 'one_pair': {
        for (const off of [-0.18, 0.18]) {
          const a = baseAngle + off;
          this.spawnProjectile({
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 600,
            vy: Math.sin(a) * 600,
            radius: 8,
            damage: totalDamage,
            pierce: 1 + extraPierce,
            bounces: 0,
            homing: 4.5,
            explodeRadius: 0,
            color: handColor,
            life: 1.5,
          });
        }
        break;
      }

      case 'two_pair': {
        for (let i = 0; i < 4; i++) {
          const a = baseAngle + (i * Math.PI) / 2;
          this.spawnProjectile({
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 520,
            vy: Math.sin(a) * 520,
            radius: 9,
            damage: totalDamage,
            pierce: 1 + extraPierce,
            bounces: 3,
            homing: 0,
            explodeRadius: 0,
            color: handColor,
            life: 2.2,
          });
        }
        break;
      }

      case 'three_kind': {
        for (let i = -3; i <= 3; i++) {
          const a = baseAngle + i * 0.14;
          this.spawnProjectile({
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 650,
            vy: Math.sin(a) * 650,
            radius: 8,
            damage: Math.round(totalDamage * 0.72),
            pierce: 2 + extraPierce,
            bounces: 0,
            homing: 0,
            explodeRadius: 0,
            color: handColor,
            life: 0.95,
          });
        }
        this.triggerShake(0.12, 4);
        break;
      }

      case 'small_straight': {
        for (const off of [0, 0.32]) {
          this.fireLaser(baseAngle + off, 780, 26, Math.round(totalDamage * 1.15), handColor);
        }
        this.triggerShake(0.15, 5);
        break;
      }

      case 'full_house': {
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI * 2) / 8;
          this.spawnProjectile({
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 380,
            vy: Math.sin(a) * 380,
            radius: 9,
            damage: Math.round(totalDamage * 0.75),
            pierce: extraPierce,
            bounces: 0,
            homing: 6.5,
            explodeRadius: 68,
            color: handColor,
            life: 2.2,
          });
        }
        this.triggerShake(0.18, 6);
        break;
      }

      case 'large_straight': {
        this.spawnSlashRing(210, Math.round(totalDamage * 1.1), handColor, 0);
        this.spawnSlashRing(270, Math.round(totalDamage * 0.9), '#fef08a', Math.PI / 4);
        this.triggerShake(0.22, 8);
        break;
      }

      case 'four_kind': {
        for (let i = 0; i < 4; i++) {
          let tx = this.playerX + (Math.random() - 0.5) * 420;
          let ty = this.playerY + (Math.random() - 0.5) * 340;
          if (this.enemies.length > 0) {
            const pick = this.enemies[Math.floor(Math.random() * this.enemies.length)];
            tx = pick.x + (Math.random() - 0.5) * 50;
            ty = pick.y + (Math.random() - 0.5) * 50;
          }
          this.meteors.push({
            x: Math.max(40, Math.min(ARENA_W - 40, tx)),
            y: Math.max(40, Math.min(ARENA_H - 40, ty)),
            radius: 125,
            damage: Math.round(totalDamage * 1.25),
            delay: 0.25 + i * 0.1,
            maxDelay: 0.25 + i * 0.1,
            color: handColor,
          });
        }
        this.triggerShake(0.26, 9);
        break;
      }

      case 'yacht': {
        // Clear all enemy projectiles
        this.projectiles = this.projectiles.filter((p) => !p.fromEnemy);
        // 16 radial lasers
        for (let i = 0; i < 16; i++) {
          const a = (i * Math.PI * 2) / 16;
          this.fireLaser(a, 900, 30, Math.round(totalDamage * 0.7), '#facc15');
        }
        // Massive shockwave damaging all nearby enemies
        this.spawnSlashRing(560, Math.round(totalDamage * 1.4), '#fef08a', 0);
        this.explosions.push({
          x: this.playerX,
          y: this.playerY,
          radius: 420,
          color: '#facc15',
          life: 0.45,
          maxLife: 0.45,
        });
        this.triggerShake(0.45, 14);
        break;
      }
    }

    // Bomb face trigger
    if (ev.bombCount > 0) {
      const blastRadius = 150 + ev.bombCount * 28;
      const blastDmg = Math.round(totalDamage * (0.45 + ev.bombCount * 0.18));
      this.triggerExplosion(this.playerX, this.playerY, blastRadius, blastDmg, '#f97316');

      if (this.relics.has('chaos_trigger')) {
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.random() * 0.5;
          this.spawnProjectile({
            x: this.playerX,
            y: this.playerY,
            vx: Math.cos(a) * 340,
            vy: Math.sin(a) * 340,
            radius: 10,
            damage: Math.round(blastDmg * 0.7),
            pierce: 0,
            bounces: 1,
            homing: 0,
            explodeRadius: 95,
            color: '#fb923c',
            life: 1.2,
          });
        }
      }
    }

    // Chinchiro Soul Hifumi blood slash!
    if (ev.hasHifumi && this.relics.has('chinchiro_soul')) {
      this.spawnSlashRing(230, Math.round(totalDamage * 1.15), '#ef4444', 0);
      this.addFloatingText(
        this.playerX,
        this.playerY - 62,
        '🥣 ヒフミ血刃!!',
        '#ef4444',
        1.2
      );
    }
  }

  private fireLaser(
    angle: number,
    length: number,
    width: number,
    damage: number,
    color: string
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
      life: 0.24,
      maxLife: 0.24,
    });

    // Line-circle collision against all enemies
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;

    for (const enemy of this.enemies) {
      const t = Math.max(
        0,
        Math.min(1, ((enemy.x - x1) * dx + (enemy.y - y1) * dy) / lenSq)
      );
      const px = x1 + t * dx;
      const py = y1 + t * dy;
      const dist = Math.hypot(enemy.x - px, enemy.y - py);
      if (dist <= enemy.radius + width * 0.6) {
        this.damageEnemy(enemy, damage, Math.cos(angle) * 140, Math.sin(angle) * 140);
      }
    }
  }

  private spawnSlashRing(
    maxRadius: number,
    damage: number,
    color: string,
    angleOffset: number
  ): void {
    this.slashRings.push({
      x: this.playerX,
      y: this.playerY,
      radius: 28,
      maxRadius,
      angleOffset,
      color,
      life: 0.3,
      maxLife: 0.3,
    });

    for (const enemy of this.enemies) {
      const dist = Math.hypot(enemy.x - this.playerX, enemy.y - this.playerY);
      if (dist <= maxRadius + enemy.radius) {
        const ang = Math.atan2(enemy.y - this.playerY, enemy.x - this.playerX);
        this.damageEnemy(enemy, damage, Math.cos(ang) * 260, Math.sin(ang) * 260);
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
    this.explosions.push({
      x,
      y,
      radius,
      color,
      life: 0.28,
      maxLife: 0.28,
    });
    sfx.playExplosion();

    for (const enemy of this.enemies) {
      const dist = Math.hypot(enemy.x - x, enemy.y - y);
      if (dist <= radius + enemy.radius) {
        const ang = Math.atan2(enemy.y - y, enemy.x - x);
        this.damageEnemy(enemy, damage, Math.cos(ang) * 200, Math.sin(ang) * 200);
      }
    }
  }

  private spawnProjectile(opts: {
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
    fromEnemy?: boolean;
  }): void {
    this.projectiles.push({
      id: this.entityIdSeq++,
      x: opts.x,
      y: opts.y,
      vx: opts.vx,
      vy: opts.vy,
      radius: opts.radius,
      damage: opts.damage,
      pierce: opts.pierce,
      bounces: opts.bounces,
      homing: opts.homing,
      explodeRadius: opts.explodeRadius,
      color: opts.color,
      life: opts.life,
      maxLife: opts.life,
      fromEnemy: opts.fromEnemy ?? false,
      hitIds: new Set<number>(),
      trail: [],
    });
  }

  private updateSpawner(dt: number): void {
    // Mid-boss on wave 5, Final boss on wave 10 (and every 5 waves in endless!)
    if (!this.bossSpawnedThisWave && this.wave % 5 === 0) {
      const elapsed = this.waveDuration - this.waveTimer;
      if (elapsed >= 3.0) {
        this.bossSpawnedThisWave = true;
        this.spawnEnemy(this.wave >= 10 ? 'boss_10' : 'boss_5');
        this.addFloatingText(
          this.playerX,
          this.playerY - 56,
          this.wave >= 10 ? '👑 運命のルーレット魔王 出現!!' : '⚠️ 中ボス レッド・キング 出現!!',
          '#fb7185',
          1.45
        );
        this.triggerShake(0.3, 8);
      }
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < 130) {
      const interval = Math.max(0.24, 1.05 - this.wave * 0.065);
      this.spawnTimer = interval;

      const batchSize =
        this.wave <= 2 ? 2 : this.wave <= 5 ? 3 : Math.min(6, 2 + Math.floor(this.wave / 2));

      for (let i = 0; i < batchSize; i++) {
        const roll = Math.random();
        let kind: EnemyKind = 'slime';
        if (this.wave >= 4 && roll < 0.14) kind = 'golem';
        else if (this.wave >= 3 && roll < 0.34) kind = 'shooter';
        else if (this.wave >= 2 && roll < 0.56) kind = 'charger';
        this.spawnEnemy(kind);
      }
    }
  }

  private spawnEnemy(kind: EnemyKind): void {
    // Spawn around a ring outside typical screen perimeter, clamped to arena
    const angle = Math.random() * Math.PI * 2;
    const dist = 420 + Math.random() * 140;
    const x = Math.max(30, Math.min(ARENA_W - 30, this.playerX + Math.cos(angle) * dist));
    const y = Math.max(30, Math.min(ARENA_H - 30, this.playerY + Math.sin(angle) * dist));

    const hpScale = 1 + (this.wave - 1) * 0.36 + (this.wave > 10 ? (this.wave - 10) * 0.65 : 0);

    let radius = 14;
    let hp = 26 * hpScale;
    let speed = 82 + Math.min(60, this.wave * 4);
    let damage = 8 + Math.floor(this.wave * 1.4);
    let xp = 4;
    let goldChance = 0.25;
    let isBoss = false;
    let name: string | undefined;

    switch (kind) {
      case 'slime':
        break;
      case 'charger':
        radius = 15;
        hp = 42 * hpScale;
        speed = 92 + this.wave * 3;
        damage = 12 + Math.floor(this.wave * 1.6);
        xp = 6;
        goldChance = 0.35;
        break;
      case 'shooter':
        radius = 15;
        hp = 34 * hpScale;
        speed = 70 + this.wave * 2;
        damage = 10 + Math.floor(this.wave * 1.3);
        xp = 7;
        goldChance = 0.4;
        break;
      case 'golem':
        radius = 24;
        hp = 135 * hpScale;
        speed = 54 + this.wave * 2;
        damage = 16 + Math.floor(this.wave * 2);
        xp = 16;
        goldChance = 0.85;
        break;
      case 'boss_5':
        radius = 38;
        hp = 1350 * (1 + (this.wave - 5) * 0.4);
        speed = 95;
        damage = 22;
        xp = 80;
        goldChance = 1.0;
        isBoss = true;
        name = 'レッド・キング';
        break;
      case 'boss_10':
        radius = 46;
        hp = 4200 * (1 + Math.max(0, this.wave - 10) * 0.55);
        speed = 106;
        damage = 28;
        xp = 150;
        goldChance = 1.0;
        isBoss = true;
        name = '運命のルーレット魔王';
        break;
    }

    this.enemies.push({
      id: this.entityIdSeq++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      radius,
      hp: Math.round(hp),
      maxHp: Math.round(hp),
      speed,
      damage,
      xp,
      goldChance,
      hitFlash: 0,
      aiTimer: 1.5 + Math.random() * 1.5,
      aiState: 'chase',
      dashDirX: 0,
      dashDirY: 0,
      isBoss,
      name,
    });
  }

  private updateEnemies(dt: number): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash -= dt;

      const dx = this.playerX - e.x;
      const dy = this.playerY - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;

      if (e.kind === 'charger' || e.isBoss) {
        e.aiTimer -= dt;
        if (e.aiState === 'chase') {
          e.x += nx * e.speed * dt;
          e.y += ny * e.speed * dt;

          // Boss radial bullet pattern
          if (e.isBoss && Math.floor((e.aiTimer + dt) * 1.2) !== Math.floor(e.aiTimer * 1.2)) {
            const count = e.kind === 'boss_10' ? 10 : 6;
            const rot = Date.now() * 0.002;
            for (let b = 0; b < count; b++) {
              const a = rot + (b * Math.PI * 2) / count;
              this.spawnProjectile({
                x: e.x,
                y: e.y,
                vx: Math.cos(a) * 230,
                vy: Math.sin(a) * 230,
                radius: 7,
                damage: Math.round(e.damage * 0.75),
                pierce: 0,
                bounces: 0,
                homing: 0,
                explodeRadius: 0,
                color: '#f43f5e',
                life: 3.0,
                fromEnemy: true,
              });
            }
          }

          if (e.aiTimer <= 0 && dist < 340) {
            e.aiState = 'windup';
            e.aiTimer = 0.55;
            e.dashDirX = nx;
            e.dashDirY = ny;
          }
        } else if (e.aiState === 'windup') {
          if (e.aiTimer <= 0) {
            e.aiState = 'dash';
            e.aiTimer = 0.42;
          }
        } else if (e.aiState === 'dash') {
          const dashSpd = e.speed * 3.4;
          e.x += e.dashDirX * dashSpd * dt;
          e.y += e.dashDirY * dashSpd * dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'chase';
            e.aiTimer = e.isBoss ? 2.6 : 2.2;
          }
        }
      } else if (e.kind === 'shooter') {
        if (dist > 250) {
          e.x += nx * e.speed * dt;
          e.y += ny * e.speed * dt;
        } else if (dist < 170) {
          e.x -= nx * e.speed * 0.65 * dt;
          e.y -= ny * e.speed * 0.65 * dt;
        }
        e.aiTimer -= dt;
        if (e.aiTimer <= 0) {
          e.aiTimer = 2.4;
          this.spawnProjectile({
            x: e.x,
            y: e.y,
            vx: nx * 240,
            vy: ny * 240,
            radius: 6,
            damage: e.damage,
            pierce: 0,
            bounces: 0,
            homing: 0,
            explodeRadius: 0,
            color: '#fb7185',
            life: 2.8,
            fromEnemy: true,
          });
        }
      } else {
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
      }

      // Apply velocity knockback decay
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vx *= Math.pow(0.05, dt);
      e.vy *= Math.pow(0.05, dt);

      // Keep inside arena
      e.x = Math.max(e.radius, Math.min(ARENA_W - e.radius, e.x));
      e.y = Math.max(e.radius, Math.min(ARENA_H - e.radius, e.y));

      // Contact damage with player
      const pDist = Math.hypot(this.playerX - e.x, this.playerY - e.y);
      if (pDist < this.playerRadius + e.radius - 3 && this.invulnTimer <= 0) {
        this.damagePlayer(e.damage);
      }
    }

    // Soft enemy-enemy separation to prevent stacking on one pixel
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const dSq = dx * dx + dy * dy;
        if (dSq > 0.01 && dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const overlap = (minDist - d) * 0.35;
          const ox = (dx / d) * overlap;
          const oy = (dy / d) * overlap;
          a.x -= ox;
          a.y -= oy;
          b.x += ox;
          b.y += oy;
        }
      }
    }
  }

  private damagePlayer(amount: number): void {
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 0.65;
    this.triggerShake(0.22, 9);
    sfx.playPlayerHit();
    this.addFloatingText(
      this.playerX,
      this.playerY - 26,
      `-${amount}`,
      '#ef4444',
      1.2
    );

    if (this.hp <= 0) {
      this.phase = 'gameover';
      this.clearTransientInputs();
      this.onStateChange?.();
    }
  }

  private damageEnemy(
    enemy: Enemy,
    damage: number,
    kbX = 0,
    kbY = 0
  ): void {
    if (enemy.hp <= 0) return;

    enemy.hp -= damage;
    enemy.hitFlash = 0.12;
    const kbFactor = enemy.isBoss ? 0.1 : enemy.kind === 'golem' ? 0.3 : 1.0;
    enemy.vx += kbX * kbFactor;
    enemy.vy += kbY * kbFactor;

    this.stats.totalDamage += damage;
    if (damage > this.stats.biggestHit) {
      this.stats.biggestHit = damage;
    }

    const isCrit = damage >= 120;
    this.addFloatingText(
      enemy.x + (Math.random() - 0.5) * 14,
      enemy.y - enemy.radius - 6,
      `${damage}`,
      isCrit ? '#facc15' : '#f8fafc',
      isCrit ? 1.15 : 0.85
    );

    if (enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    }
  }

  private handleEnemyKilled(enemy: Enemy): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx !== -1) this.enemies.splice(idx, 1);

    this.stats.kills += 1;

    // Blood pact relic heal
    if (this.relics.has('blood_pact') && Math.random() < 0.06 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + 1);
    }

    // Spawn particles
    for (let i = 0; i < (enemy.isBoss ? 28 : 8); i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 140;
      this.particles.push({
        x: enemy.x,
        y: enemy.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: enemy.isBoss ? 6 : 3.5,
        color: enemy.isBoss ? '#facc15' : '#fb7185',
        life: 0.35,
        maxLife: 0.35,
      });
    }

    // Drop XP
    this.pickups.push({
      id: this.entityIdSeq++,
      kind: 'xp',
      x: enemy.x,
      y: enemy.y,
      value: enemy.xp,
      vx: (Math.random() - 0.5) * 35,
      vy: (Math.random() - 0.5) * 35,
    });

    // Drop Gold
    if (Math.random() < enemy.goldChance) {
      this.pickups.push({
        id: this.entityIdSeq++,
        kind: 'gold',
        x: enemy.x + (Math.random() - 0.5) * 14,
        y: enemy.y + (Math.random() - 0.5) * 14,
        value: enemy.isBoss ? 25 : enemy.kind === 'golem' ? 4 : 1,
        vx: (Math.random() - 0.5) * 45,
        vy: (Math.random() - 0.5) * 45,
      });
    }

    // Rare heart drop
    if (Math.random() < 0.035 || enemy.isBoss) {
      this.pickups.push({
        id: this.entityIdSeq++,
        kind: 'heart',
        x: enemy.x,
        y: enemy.y,
        value: enemy.isBoss ? 30 : 12,
        vx: 0,
        vy: 0,
      });
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.explodeRadius > 0 && !p.fromEnemy) {
          this.triggerExplosion(p.x, p.y, p.explodeRadius, p.damage, p.color);
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      // Homing steering
      if (!p.fromEnemy && p.homing > 0 && this.enemies.length > 0) {
        const target = this.findNearestEnemy(p.x, p.y);
        if (target) {
          const desiredAngle = Math.atan2(target.y - p.y, target.x - p.x);
          const curSpeed = Math.hypot(p.vx, p.vy) || 400;
          const curAngle = Math.atan2(p.vy, p.vx);
          let diff = desiredAngle - curAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const newAngle = curAngle + Math.max(-p.homing * dt, Math.min(p.homing * dt, diff));
          p.vx = Math.cos(newAngle) * curSpeed;
          p.vy = Math.sin(newAngle) * curSpeed;
        }
      }

      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 6) p.trail.shift();

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Arena edge bounce or destroy
      if (p.x < 0 || p.x > ARENA_W || p.y < 0 || p.y > ARENA_H) {
        if (p.bounces > 0) {
          if (p.x < 0 || p.x > ARENA_W) {
            p.vx = -p.vx;
            p.x = Math.max(0, Math.min(ARENA_W, p.x));
          }
          if (p.y < 0 || p.y > ARENA_H) {
            p.vy = -p.vy;
            p.y = Math.max(0, Math.min(ARENA_H, p.y));
          }
          p.bounces -= 1;
        } else {
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      if (p.fromEnemy) {
        const d = Math.hypot(p.x - this.playerX, p.y - this.playerY);
        if (d < p.radius + this.playerRadius - 2) {
          if (this.invulnTimer <= 0) {
            this.damagePlayer(p.damage);
          }
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      // Check hits on enemies
      let consumed = false;
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (p.hitIds.has(e.id)) continue;

        const d = Math.hypot(p.x - e.x, p.y - e.y);
        if (d <= p.radius + e.radius) {
          p.hitIds.add(e.id);
          if (p.explodeRadius > 0) {
            this.triggerExplosion(p.x, p.y, p.explodeRadius, p.damage, p.color);
            consumed = true;
            break;
          } else {
            const spd = Math.hypot(p.vx, p.vy) || 1;
            this.damageEnemy(
              e,
              p.damage,
              (p.vx / spd) * 110,
              (p.vy / spd) * 110
            );
            if (p.pierce > 0) {
              p.pierce -= 1;
            } else if (p.bounces > 0) {
              p.bounces -= 1;
              p.vx = -p.vx + (Math.random() - 0.5) * 120;
              p.vy = -p.vy + (Math.random() - 0.5) * 120;
            } else {
              consumed = true;
              break;
            }
          }
        }
      }

      if (consumed) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateEffects(dt: number): void {
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      this.lasers[i].life -= dt;
      if (this.lasers[i].life <= 0) this.lasers.splice(i, 1);
    }

    for (let i = this.slashRings.length - 1; i >= 0; i--) {
      const r = this.slashRings[i];
      r.life -= dt;
      const progress = 1 - r.life / r.maxLife;
      r.radius = 28 + (r.maxRadius - 28) * Math.min(1, progress * 1.4);
      if (r.life <= 0) this.slashRings.splice(i, 1);
    }

    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.delay -= dt;
      if (m.delay <= 0) {
        this.triggerExplosion(m.x, m.y, m.radius, m.damage, m.color);
        this.triggerShake(0.18, 7);
        this.meteors.splice(i, 1);
      }
    }

    for (let i = this.explosions.length - 1; i >= 0; i--) {
      this.explosions[i].life -= dt;
      if (this.explosions[i].life <= 0) this.explosions.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y += ft.vy * dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.03, dt);
      p.vy *= Math.pow(0.03, dt);

      const dx = this.playerX - p.x;
      const dy = this.playerY - p.y;
      const dist = Math.hypot(dx, dy);

      if (dist < this.magnetRadius) {
        const pull = 440;
        p.x += (dx / (dist || 1)) * pull * dt;
        p.y += (dy / (dist || 1)) * pull * dt;
      }

      if (dist < this.playerRadius + 14) {
        if (p.kind === 'xp') {
          this.gainXp(p.value, true);
          sfx.playGem();
        } else if (p.kind === 'gold') {
          this.gold += p.value;
          this.addFloatingText(this.playerX, this.playerY - 24, `+${p.value}G`, '#facc15', 0.9);
          sfx.playCoin();
        } else if (p.kind === 'heart') {
          this.hp = Math.min(this.maxHp, this.hp + p.value);
          this.addFloatingText(this.playerX, this.playerY - 24, `+${p.value} HP`, '#4ade80', 1.0);
          sfx.playShopBuy();
        }
        this.pickups.splice(i, 1);
      }
    }
  }

  private gainXp(amount: number, allowLevelPause: boolean): void {
    this.xp += amount;
    if (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.xpToNext = Math.round(this.xpToNext * 1.32 + 12);
      if (allowLevelPause) {
        this.levelUpChoices = pickLevelUpPerks(3);
        this.phase = 'level_up';
        this.clearTransientInputs();
        sfx.playLevelUp();
        this.onStateChange?.();
      } else {
        // Auto-apply minor heal if leveled up via wave-end cleanup
        this.hp = Math.min(this.maxHp, this.hp + 10);
      }
    }
  }

  private addFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    scale: number
  ): void {
    this.floatingTexts.push({
      x,
      y,
      vy: -36,
      text,
      color,
      scale,
      life: 0.78,
      maxLife: 0.78,
    });
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }
}
