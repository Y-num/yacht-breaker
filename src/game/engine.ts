import { sfx } from './audio';
import {
  ALL_CORE_IDS,
  ALL_RELIC_IDS,
  CARDS,
  DROP_BASE_CARDS,
  EVOLUTION_RECIPES,
  MOD_CORES,
  RELICS,
  SANCTUARY_UPGRADES,
} from './catalog';
import { getUpgradeCost, loadMetaSave, saveMetaSave } from './storage';
import type {
  CardId,
  CardInstance,
  DropChestAnim,
  EnemyArchetype,
  EnemyUnit,
  EvolutionRecipe,
  FloatingPopup,
  LootItem,
  MetaSaveData,
  ModCoreId,
  RelicId,
  RunPhase,
  SanctuaryUpgradeId,
  VisualLightning,
  VisualProjectile,
  VisualSlash,
} from './types';

export const MAX_LOOT_BAG = 8;
export const MAX_SOCKETS_PER_CARD = 2;

export class AutoBattlerEngine {
  public meta: MetaSaveData;
  public phase: RunPhase = 'sanctuary';
  public speedMult: 1 | 2 | 3 = 1;
  public paused = false;

  // Expedition progress
  public distance = 0;
  public nextEncounterDist = 16;
  public prevLastDistance = 0;
  public prevBestDistance = 0;
  public passedLastRecord = false;
  public passedBestRecord = false;
  public bossesDefeated = 0;
  public kills = 0;
  public earnedShardsThisRun = 0;
  public recordBonusShards = 0;

  // Hero state
  public heroX = 96;
  public heroY = 178;
  public hp = 120;
  public maxHp = 120;
  public shield = 0;
  public heroAttackAnim = 0;
  public heroHitFlash = 0;
  public isMarching = true;

  // Build state
  public deck: Array<CardInstance | null> = [];
  public lootBag: LootItem[] = [];
  public relics = new Set<RelicId>();
  public relicChoices: RelicId[] = [];
  public forgeAtkBonus = 0; // +0.03 per salvaged item
  public chaliceStacks = 0; // Blood chalice stacks
  public totalCastsCount = 0;

  // Combat entities & visuals
  public enemies: EnemyUnit[] = [];
  public projectiles: VisualProjectile[] = [];
  public slashes: VisualSlash[] = [];
  public lightnings: VisualLightning[] = [];
  public popups: FloatingPopup[] = [];
  public chestAnims: DropChestAnim[] = [];
  public bannerMessage: { text: string; color: string; timer: number } | null =
    null;

  private statusTickTimer = 0;
  private uidSeq = 1;
  private rng: () => number;

  public onStateChange?: () => void;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    this.meta = loadMetaSave();
  }

  private nextUid(prefix: string): string {
    this.uidSeq += 1;
    return `${prefix}_${this.uidSeq}`;
  }

  public getMaxDeckSlots(): number {
    return Math.min(6, 4 + (this.meta.upgrades.deck_slots ?? 0));
  }

  public buySanctuaryUpgrade(id: SanctuaryUpgradeId): boolean {
    const def = SANCTUARY_UPGRADES.find((u) => u.id === id);
    if (!def) return false;
    const curLv = this.meta.upgrades[id] ?? 0;
    if (curLv >= def.maxLevel) return false;
    const cost = getUpgradeCost(id, curLv);
    if (this.meta.soulShards < cost) return false;

    this.meta.soulShards -= cost;
    this.meta.upgrades[id] = curLv + 1;
    saveMetaSave(this.meta);
    sfx.playMerge();
    this.onStateChange?.();
    return true;
  }

  public createCardInstance(cardId: CardId, stars: 1 | 2 | 3 = 1): CardInstance {
    const def = CARDS[cardId];
    this.recordCardDiscovery(cardId);
    return {
      uid: this.nextUid('card'),
      cardId,
      stars,
      cores: [],
      cdRemaining: def.cooldown * 0.6,
      cdTotal: def.cooldown,
      buffNextMult: 1,
      flashTimer: 0,
    };
  }

  private recordCardDiscovery(cardId: CardId): void {
    if (!this.meta.discoveredCards.includes(cardId)) {
      this.meta.discoveredCards.push(cardId);
    }
  }

  private recordCoreDiscovery(coreId: ModCoreId): void {
    if (!this.meta.discoveredCores.includes(coreId)) {
      this.meta.discoveredCores.push(coreId);
    }
  }

  public startExpedition(): void {
    this.phase = 'expedition';
    this.paused = false;
    this.distance = 0;
    this.nextEncounterDist = 15;
    this.prevLastDistance = this.meta.lastDistance;
    this.prevBestDistance = this.meta.bestDistance;
    this.passedLastRecord = this.prevLastDistance <= 0;
    this.passedBestRecord = this.prevBestDistance <= 0;
    this.bossesDefeated = 0;
    this.kills = 0;
    this.earnedShardsThisRun = 0;
    this.recordBonusShards = 0;

    const vitLv = this.meta.upgrades.vitality ?? 0;
    this.maxHp = 125 + vitLv * 25;
    this.hp = this.maxHp;
    this.shield = 0;
    this.heroAttackAnim = 0;
    this.heroHitFlash = 0;
    this.isMarching = true;

    const slotCount = this.getMaxDeckSlots();
    this.deck = Array.from({ length: slotCount }, () => null);
    this.deck[0] = this.createCardInstance('iron_sword', 1);
    this.deck[1] = this.createCardInstance('hunter_bow', 1);

    this.lootBag = [];
    const starterCores = this.meta.upgrades.starter_core ?? 0;
    for (let i = 0; i < starterCores; i++) {
      const cId = ALL_CORE_IDS[Math.floor(this.rng() * ALL_CORE_IDS.length)];
      this.recordCoreDiscovery(cId);
      this.lootBag.push({
        uid: this.nextUid('loot'),
        kind: 'core',
        coreId: cId,
      });
    }

    this.relics = new Set<RelicId>();
    this.relicChoices = [];
    this.forgeAtkBonus = 0;
    this.chaliceStacks = 0;
    this.totalCastsCount = 0;

    this.enemies = [];
    this.projectiles = [];
    this.slashes = [];
    this.lightnings = [];
    this.popups = [];
    this.chestAnims = [];
    this.bannerMessage = null;
    this.statusTickTimer = 0;

    saveMetaSave(this.meta);
    this.onStateChange?.();
  }

  public setSpeed(mult: 1 | 2 | 3): void {
    this.speedMult = mult;
    this.onStateChange?.();
  }

  public togglePause(): void {
    if (this.phase !== 'expedition') return;
    this.paused = !this.paused;
    this.onStateChange?.();
  }

  // ==========================================
  // DECK, SOCKET, MERGE & EVOLUTION OPERATIONS
  // ==========================================

  public equipLootCard(lootUid: string, targetSlot?: number): boolean {
    const idx = this.lootBag.findIndex((i) => i.uid === lootUid && i.kind === 'card');
    if (idx === -1) return false;
    const item = this.lootBag[idx];
    if (item.kind !== 'card') return false;

    let slot = targetSlot;
    if (slot === undefined) {
      slot = this.deck.findIndex((s) => s === null);
      if (slot === -1) slot = this.deck.length - 1;
    }
    if (slot < 0 || slot >= this.deck.length) return false;

    const displaced = this.deck[slot];
    this.lootBag.splice(idx, 1);
    this.deck[slot] = item.card;
    this.recomputeCardCooldownTotal(item.card);

    if (displaced) {
      this.lootBag.push({
        uid: this.nextUid('loot'),
        kind: 'card',
        card: displaced,
      });
    }

    sfx.playEquip();
    this.onStateChange?.();
    return true;
  }

  public unequipDeckCard(slotIndex: number): boolean {
    const card = this.deck[slotIndex];
    if (!card) return false;
    if (this.lootBag.length >= MAX_LOOT_BAG) return false;

    this.deck[slotIndex] = null;
    this.lootBag.push({
      uid: this.nextUid('loot'),
      kind: 'card',
      card,
    });
    sfx.playEquip();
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
    const temp = this.deck[slotA];
    this.deck[slotA] = this.deck[slotB];
    this.deck[slotB] = temp;
    sfx.playEquip();
    this.onStateChange?.();
    return true;
  }

  public socketCoreToDeckCard(lootUid: string, slotIndex: number): boolean {
    const card = this.deck[slotIndex];
    if (!card) return false;
    const idx = this.lootBag.findIndex((i) => i.uid === lootUid && i.kind === 'core');
    if (idx === -1) return false;
    const item = this.lootBag[idx];
    if (item.kind !== 'core') return false;

    this.lootBag.splice(idx, 1);

    if (card.cores.length >= MAX_SOCKETS_PER_CARD) {
      const removed = card.cores.shift()!;
      this.lootBag.push({
        uid: this.nextUid('loot'),
        kind: 'core',
        coreId: removed,
      });
    }

    card.cores.push(item.coreId);
    this.recomputeCardCooldownTotal(card);
    sfx.playEquip();
    this.onStateChange?.();
    return true;
  }

  public unsocketCoreFromDeckCard(slotIndex: number, coreIndex: number): boolean {
    const card = this.deck[slotIndex];
    if (!card || coreIndex < 0 || coreIndex >= card.cores.length) return false;
    if (this.lootBag.length >= MAX_LOOT_BAG) return false;

    const [removed] = card.cores.splice(coreIndex, 1);
    this.lootBag.push({
      uid: this.nextUid('loot'),
      kind: 'core',
      coreId: removed,
    });
    this.recomputeCardCooldownTotal(card);
    sfx.playEquip();
    this.onStateChange?.();
    return true;
  }

  /** Find a matching card in lootBag that can star-upgrade deck[slotIndex] */
  public canStarMergeDeckCard(slotIndex: number): string | null {
    const card = this.deck[slotIndex];
    if (!card || card.stars >= 3) return null;
    const match = this.lootBag.find(
      (item) => item.kind === 'card' && item.card.cardId === card.cardId
    );
    return match ? match.uid : null;
  }

  public starMergeDeckCard(slotIndex: number): boolean {
    const card = this.deck[slotIndex];
    if (!card || card.stars >= 3) return false;
    const lootUid = this.canStarMergeDeckCard(slotIndex);
    if (!lootUid) return false;

    const idx = this.lootBag.findIndex((i) => i.uid === lootUid);
    const item = this.lootBag[idx];
    if (idx === -1 || item.kind !== 'card') return false;

    this.lootBag.splice(idx, 1);

    // Preserve any cores that were on the consumed card if room
    for (const c of item.card.cores) {
      if (card.cores.length < MAX_SOCKETS_PER_CARD) {
        card.cores.push(c);
      } else if (this.lootBag.length < MAX_LOOT_BAG) {
        this.lootBag.push({ uid: this.nextUid('loot'), kind: 'core', coreId: c });
      }
    }

    card.stars = Math.min(3, card.stars + 1) as 1 | 2 | 3;
    card.flashTimer = 0.5;
    this.showBanner(`★${card.stars} ランクアップ！『${CARDS[card.cardId].name}』`, '#facc15');
    sfx.playMerge();
    this.onStateChange?.();
    return true;
  }

  /** Check if deck[slotIndex] has an available Evolution Recipe via socketed core or lootBag core */
  public getAvailableEvolution(slotIndex: number): EvolutionRecipe | null {
    const card = this.deck[slotIndex];
    if (!card) return null;

    const recipe = EVOLUTION_RECIPES.find((r) => r.baseCardId === card.cardId);
    if (!recipe) return null;

    const inSocket = card.cores.includes(recipe.requiredCoreId);
    const inBag = this.lootBag.some(
      (i) => i.kind === 'core' && i.coreId === recipe.requiredCoreId
    );

    return inSocket || inBag ? recipe : null;
  }

  public evolveDeckCard(slotIndex: number): boolean {
    const card = this.deck[slotIndex];
    const recipe = this.getAvailableEvolution(slotIndex);
    if (!card || !recipe) return false;

    // Consume the catalyst core from socket first, otherwise from lootBag
    const socketIdx = card.cores.indexOf(recipe.requiredCoreId);
    if (socketIdx !== -1) {
      card.cores.splice(socketIdx, 1);
    } else {
      const bagIdx = this.lootBag.findIndex(
        (i) => i.kind === 'core' && i.coreId === recipe.requiredCoreId
      );
      if (bagIdx === -1) return false;
      this.lootBag.splice(bagIdx, 1);
    }

    card.cardId = recipe.resultCardId;
    card.flashTimer = 0.85;
    this.recordCardDiscovery(recipe.resultCardId);
    this.recomputeCardCooldownTotal(card);
    saveMetaSave(this.meta);

    const newDef = CARDS[recipe.resultCardId];
    this.showBanner(`✨ 神話進化！『${newDef.name}』誕生!!`, '#fef08a');
    sfx.playEvolution();
    this.onStateChange?.();
    return true;
  }

  public salvageLootItem(lootUid: string): boolean {
    const idx = this.lootBag.findIndex((i) => i.uid === lootUid);
    if (idx === -1) return false;
    const [removed] = this.lootBag.splice(idx, 1);

    const greedMult = this.relics.has('greed_crown') ? 1.5 : 1.0;
    const starsMult = removed.kind === 'card' ? removed.card.stars : 1;
    const atkGain = 0.03 * greedMult * starsMult;
    this.forgeAtkBonus += atkGain;

    const healAmt = Math.round(this.maxHp * 0.07);
    this.hp = Math.min(this.maxHp, this.hp + healAmt);

    this.addPopup(
      this.heroX,
      this.heroY - 38,
      `鍛冶 +${Math.round(atkGain * 100)}%ATK / +${healAmt}HP`,
      '#4ade80',
      0.95
    );
    sfx.playSalvage();
    this.onStateChange?.();
    return true;
  }

  public chooseBossRelic(relicId: RelicId): boolean {
    if (this.phase !== 'boss_relic') return false;
    if (!this.relicChoices.includes(relicId)) return false;

    this.relics.add(relicId);
    this.relicChoices = [];
    this.hp = Math.min(this.maxHp, Math.round(this.hp + this.maxHp * 0.35));
    this.phase = 'expedition';
    sfx.playEvolution();
    this.showBanner(`遺物獲得：${RELICS[relicId].icon} ${RELICS[relicId].name}`, '#facc15');
    this.onStateChange?.();
    return true;
  }

  private recomputeCardCooldownTotal(card: CardInstance): void {
    const def = CARDS[card.cardId];
    const hasteCount = card.cores.filter((c) => c === 'core_haste').length;
    const hasteFactor = Math.pow(0.75, hasteCount);
    card.cdTotal = Math.max(0.35, Number((def.cooldown * hasteFactor).toFixed(2)));
    card.cdRemaining = Math.min(card.cdRemaining, card.cdTotal);
  }

  // ==========================================
  // SIMULATION LOOP
  // ==========================================

  public update(rawDt: number): void {
    if (this.phase !== 'expedition' || this.paused) return;

    const clamped = Math.min(rawDt, 0.05) * this.speedMult;
    // Sub-step when running at 2x/3x speed for crisp accuracy
    const steps = this.speedMult;
    const dt = clamped / steps;

    for (let s = 0; s < steps; s++) {
      this.stepSimulation(dt);
      if (this.phase !== 'expedition') break;
    }
  }

  private stepSimulation(dt: number): void {
    // Visual decay timers
    if (this.heroAttackAnim > 0) this.heroAttackAnim = Math.max(0, this.heroAttackAnim - dt * 2.5);
    if (this.heroHitFlash > 0) this.heroHitFlash = Math.max(0, this.heroHitFlash - dt * 5);
    if (this.bannerMessage) {
      this.bannerMessage.timer -= dt;
      if (this.bannerMessage.timer <= 0) this.bannerMessage = null;
    }
    for (const c of this.deck) {
      if (c && c.flashTimer > 0) {
        c.flashTimer = Math.max(0, c.flashTimer - dt * 3);
      }
    }

    this.updateVisualEffects(dt);

    // Marching vs Combat
    if (this.enemies.length === 0) {
      this.isMarching = true;
      const marchSpeed = this.relics.has('wind_boots') ? 23 : 18;
      this.distance += marchSpeed * dt;

      // Check Last Run & Best Run record milestones!
      if (!this.passedLastRecord && this.distance >= this.prevLastDistance) {
        this.passedLastRecord = true;
        this.recordBonusShards += 3;
        const heal = Math.round(this.maxHp * 0.2);
        this.hp = Math.min(this.maxHp, this.hp + heal);
        this.grantRandomLoot(true);
        this.showBanner(
          `🚩 前回記録 (${this.prevLastDistance}m) 突破!! +3💎 & レア戦利品!`,
          '#38bdf8'
        );
        sfx.playRecordBreak();
        this.onStateChange?.();
      }

      if (!this.passedBestRecord && this.distance >= this.prevBestDistance) {
        this.passedBestRecord = true;
        this.recordBonusShards += 5;
        this.showBanner(
          `👑 自己最高記録 (${this.prevBestDistance}m) 更新!! +5💎`,
          '#facc15'
        );
        sfx.playRecordBreak();
        this.onStateChange?.();
      }

      if (this.distance >= this.nextEncounterDist) {
        this.spawnEncounter();
      }
      return;
    }

    this.isMarching = false;

    // Update Deck Cooldowns
    let globalCdRate = 1.0;
    if (this.relics.has('wind_boots')) globalCdRate += 0.18;
    if (this.relics.has('berserk_torc') && this.hp <= this.maxHp * 0.6) {
      globalCdRate += 0.45;
    }

    for (let i = 0; i < this.deck.length; i++) {
      const card = this.deck[i];
      if (!card) continue;
      this.recomputeCardCooldownTotal(card);
      card.cdRemaining -= dt * globalCdRate;
      if (card.cdRemaining <= 0) {
        card.cdRemaining += card.cdTotal;
        this.triggerDeckSkill(i, false);
        if (this.enemies.length === 0) break;
      }
    }

    // Status ticks every 1.0s
    this.statusTickTimer += dt;
    if (this.statusTickTimer >= 1.0) {
      this.statusTickTimer -= 1.0;
      this.applyStatusTicks();
    }

    // Enemy movement & attacks
    this.updateEnemies(dt);
  }

  private triggerDeckSkill(slotIndex: number, isBonusChain: boolean): void {
    const card = this.deck[slotIndex];
    if (!card || this.enemies.length === 0) return;

    const def = CARDS[card.cardId];
    card.flashTimer = 0.35;
    this.heroAttackAnim = 1.0;
    this.totalCastsCount += 1;

    sfx.playSkillCast(def.tag);

    // Perpetual Gear relic: every 8 casts, reduce all CDs by 50%
    if (
      !isBonusChain &&
      this.relics.has('perpetual_gear') &&
      this.totalCastsCount % 8 === 0
    ) {
      for (const c of this.deck) {
        if (c) c.cdRemaining *= 0.5;
      }
      this.addPopup(this.heroX, this.heroY - 46, '⚙️ 永久機関加速!!', '#38bdf8', 1.05);
    }

    // Other cards reactive to ANY cast (Arcane Tome / Meteor Staff)
    if (!isBonusChain) {
      for (let j = 0; j < this.deck.length; j++) {
        if (j === slotIndex) continue;
        const other = this.deck[j];
        if (!other) continue;
        if (other.cardId === 'arcane_tome') {
          other.cdRemaining = Math.max(0, other.cdRemaining - 0.45);
        } else if (other.cardId === 'evo_meteor_staff') {
          other.cdRemaining = Math.max(0, other.cdRemaining - 0.3);
        }
      }

      // Check left neighbor reactive passives (Venom Dagger / Reaper Fang triggers when right neighbor fires!)
      const leftNeighbor = slotIndex > 0 ? this.deck[slotIndex - 1] : null;
      if (
        leftNeighbor &&
        (leftNeighbor.cardId === 'venom_dagger' ||
          leftNeighbor.cardId === 'evo_reaper_fang')
      ) {
        this.fireFollowUpPoisonDart(leftNeighbor);
      }
    }

    // Star multiplier
    const starMult = card.stars === 3 ? 2.25 : card.stars === 2 ? 1.55 : 1.0;

    // Global & Relic multipliers
    const sanctAtkMult = 1 + (this.meta.upgrades.attack_power ?? 0) * 0.12;
    let totalAtkMult =
      starMult *
      sanctAtkMult *
      (1 + this.forgeAtkBonus + this.chaliceStacks * 0.01) *
      card.buffNextMult;
    card.buffNextMult = 1; // consume buff

    if (this.relics.has('ancient_anvil')) {
      const socketedCards = this.deck.filter((c) => c && c.cores.length > 0).length;
      totalAtkMult *= 1 + socketedCards * 0.18;
    }

    if (this.relics.has('chain_prism')) {
      const left = slotIndex > 0 ? this.deck[slotIndex - 1] : null;
      const right = slotIndex < this.deck.length - 1 ? this.deck[slotIndex + 1] : null;
      const diffLeft = left && CARDS[left.cardId].tag !== def.tag;
      const diffRight = right && CARDS[right.cardId].tag !== def.tag;
      if (diffLeft || diffRight) {
        totalAtkMult *= 1.3;
      }
    }

    // Inspect socketed cores
    const multiCount = card.cores.filter((c) => c === 'core_multi').length;
    const hasteCount = card.cores.filter((c) => c === 'core_haste').length;
    const venomCount = card.cores.filter((c) => c === 'core_venom').length;
    const igniteCount = card.cores.filter((c) => c === 'core_ignite').length;
    const chainCount = card.cores.filter((c) => c === 'core_chain').length;
    const vampCount = card.cores.filter((c) => c === 'core_vamp').length;
    const critCount = card.cores.filter((c) => c === 'core_crit').length;
    const barrierCount = card.cores.filter((c) => c === 'core_barrier').length;

    // Self-damage (Blood Blade)
    if (def.selfDamage > 0) {
      this.hp = Math.max(1, this.hp - def.selfDamage);
      this.addPopup(this.heroX, this.heroY - 22, `-${def.selfDamage}`, '#fb7185', 0.85);
      // Blood blade self-harm chain: accelerate all blood_blades
      for (const c of this.deck) {
        if (c && c.cardId === 'blood_blade') {
          c.cdRemaining = Math.max(0, c.cdRemaining - 0.35);
        }
      }
    }

    // Shield & Heal gain
    const shieldGain =
      Math.round(def.shieldGain * starMult) + barrierCount * 14;
    if (shieldGain > 0) {
      this.shield += shieldGain;
      this.addPopup(
        this.heroX + 12,
        this.heroY - 30,
        `🛡️+${shieldGain}`,
        '#34d399',
        0.9
      );
    }

    const healGain = Math.round(def.healGain * starMult);
    if (healGain > 0) {
      this.healHero(healGain, card.cardId === 'evo_blood_scythe');
    }

    // Haste core neighbor acceleration & Right-neighbor buffs (Holy Bell / Spiked Buckler / Aegis)
    const rightNeighbor =
      slotIndex < this.deck.length - 1 ? this.deck[slotIndex + 1] : null;
    if (rightNeighbor) {
      if (hasteCount > 0) {
        rightNeighbor.cdRemaining = Math.max(
          0,
          rightNeighbor.cdRemaining - 0.3 * hasteCount
        );
      }
      if (card.cardId === 'holy_bell' || card.cardId === 'evo_aegis') {
        rightNeighbor.buffNextMult = Math.max(rightNeighbor.buffNextMult, 1.5);
      } else if (card.cardId === 'spiked_buckler') {
        rightNeighbor.buffNextMult = Math.max(rightNeighbor.buffNextMult, 1.35);
      }
    }

    // Compute Hits & Damage
    const hits = def.hits + multiCount;
    const multiPenalty = multiCount > 0 ? Math.pow(0.78, multiCount) : 1.0;
    const igniteBoost = igniteCount > 0 ? 1 + igniteCount * 0.2 : 1.0;
    const isAoe = def.aoe || igniteCount > 0;

    let rawHitDmg = def.baseDamage * totalAtkMult * multiPenalty * igniteBoost;

    // Shield bash scaling (Iron Shield / Aegis)
    if (card.cardId === 'iron_shield') {
      rawHitDmg += this.shield * 0.5;
    } else if (card.cardId === 'evo_aegis') {
      rawHitDmg += this.shield * 1.0;
    }

    const alchBonus = this.relics.has('alchemist_vial') ? 2 : 0;
    const poisonAdd =
      def.poisonApply + venomCount * 3 + (def.poisonApply > 0 || venomCount > 0 ? alchBonus : 0);
    const burnAdd =
      def.burnApply + igniteCount * 3 + (def.burnApply > 0 || igniteCount > 0 ? alchBonus : 0);
    const shockAdd =
      def.shockApply + chainCount * 2 + (def.shockApply > 0 || chainCount > 0 ? alchBonus : 0);

    const critChance = Math.min(0.95, 0.08 + def.critBonus + critCount * 0.3);
    const critMult = 1.65 + critCount * 0.6;

    let totalDealt = 0;

    for (let h = 0; h < hits; h++) {
      if (this.enemies.length === 0) break;

      const targets = isAoe ? [...this.enemies] : [this.enemies[0]];

      for (const target of targets) {
        if (target.hp <= 0) continue;

        let dmg = rawHitDmg;

        // Conditional synergies!
        if (card.cardId === 'thunder_lance' && target.shock > 0) {
          dmg *= 1.6;
        }
        if (card.cardId === 'plague_flask' && target.poison > 0) {
          dmg += target.poison * 3 * starMult;
        }
        if (card.cardId === 'evo_reaper_fang' && target.poison > 0) {
          dmg += target.poison * 4 * starMult;
        }

        let isCrit = this.rng() < critChance;
        if (card.cardId === 'evo_laevateinn' && target.burn > 0) {
          dmg *= 1.8;
          isCrit = true;
        }

        if (isCrit) {
          dmg *= critMult;
          this.onCritTriggered();
        }

        // Apply statuses
        if (poisonAdd > 0) target.poison += poisonAdd;
        if (burnAdd > 0) target.burn += burnAdd;
        if (shockAdd > 0) target.shock += shockAdd;

        const dealt = this.damageEnemy(target, Math.max(1, Math.round(dmg)), def.color, isCrit);
        totalDealt += dealt;

        // Spawn visual projectile / slash
        if (isAoe) {
          this.slashes.push({
            x: target.x,
            y: target.y,
            radius: target.radius + 22,
            color: def.color,
            life: 0.24,
            maxLife: 0.24,
          });
        } else {
          this.projectiles.push({
            x: this.heroX + 16,
            y: this.heroY - 12,
            tx: target.x,
            ty: target.y,
            progress: 0,
            speed: 6.5,
            color: def.color,
            size: 7,
            arcHeight: def.id.includes('bow') || def.id === 'evo_astra' ? 28 : 6,
          });
        }

        // Chain lightning (core_chain or evo_astra)
        const totalChains = chainCount + (card.cardId === 'evo_astra' ? 1 : 0);
        if (totalChains > 0 && this.enemies.length > 1) {
          const others = this.enemies.filter((e) => e.id !== target.id && e.hp > 0);
          for (let c = 0; c < Math.min(totalChains, others.length); c++) {
            const bounceTarget = others[c];
            bounceTarget.shock += 2 + alchBonus;
            const chainDmg = Math.max(1, Math.round(dmg * 0.6));
            totalDealt += this.damageEnemy(bounceTarget, chainDmg, '#facc15', false);
            this.lightnings.push({
              points: [
                { x: target.x, y: target.y },
                {
                  x: (target.x + bounceTarget.x) / 2,
                  y: Math.min(target.y, bounceTarget.y) - 18,
                },
                { x: bounceTarget.x, y: bounceTarget.y },
              ],
              color: '#fef08a',
              life: 0.22,
              maxLife: 0.22,
            });
          }
        }
      }
    }

    // Lifesteal from Vamp Core
    if (vampCount > 0 && totalDealt > 0) {
      const vampHeal = Math.max(1, Math.round(totalDealt * 0.2 * vampCount));
      this.healHero(vampHeal, card.cardId === 'evo_blood_scythe');
    }
  }

  private fireFollowUpPoisonDart(daggerCard: CardInstance): void {
    if (this.enemies.length === 0) return;
    const target = this.enemies[0];
    const isEvo = daggerCard.cardId === 'evo_reaper_fang';
    const starMult = daggerCard.stars === 3 ? 2.25 : daggerCard.stars === 2 ? 1.55 : 1.0;

    target.poison += isEvo ? 4 : 2;
    let dmg = Math.round((isEvo ? 18 : 9) * starMult);
    if (isEvo && target.poison > 0) {
      dmg += target.poison * 3;
    }

    this.projectiles.push({
      x: this.heroX + 14,
      y: this.heroY - 6,
      tx: target.x,
      ty: target.y,
      progress: 0,
      speed: 8,
      color: '#c084fc',
      size: 5,
      arcHeight: 12,
    });
    this.damageEnemy(target, dmg, '#c084fc', false);
  }

  private onCritTriggered(): void {
    for (const c of this.deck) {
      if (c && c.cardId === 'twin_fang') {
        c.cdRemaining = Math.max(0, c.cdRemaining - 0.5);
      }
    }
  }

  private healHero(amount: number, overhealToShield = false): void {
    if (amount <= 0) return;
    const missing = this.maxHp - this.hp;
    if (amount > missing && overhealToShield) {
      const excess = amount - missing;
      this.shield += excess;
    }
    this.hp = Math.min(this.maxHp, this.hp + amount);
    this.addPopup(this.heroX - 10, this.heroY - 34, `+${amount}HP`, '#4ade80', 0.85);
  }

  private applyStatusTicks(): void {
    const dotMult = this.relics.has('alchemist_vial') ? 1.5 : 1.0;
    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      if (e.poison > 0) {
        const pDmg = Math.max(1, Math.round(e.poison * 3.2 * dotMult));
        e.poison = Math.max(0, e.poison - 1);
        this.damageEnemy(e, pDmg, '#c084fc', false, true);
      }
      if (e.hp > 0 && e.burn > 0) {
        const bDmg = Math.max(1, Math.round(e.burn * 4.5 * dotMult));
        e.burn = Math.max(0, e.burn - 1);
        this.damageEnemy(e, bDmg, '#fb923c', false);
      }
      if (e.shock > 0) {
        e.shock = Math.max(0, e.shock - 1);
      }
    }
  }

  private damageEnemy(
    enemy: EnemyUnit,
    rawAmount: number,
    color: string,
    isCrit: boolean,
    bypassShield = false
  ): number {
    if (enemy.hp <= 0) return 0;

    // Shock vulnerability (+8% per shock stack, up to +80%)
    const shockMult = 1 + Math.min(0.8, enemy.shock * 0.08);
    let dmg = Math.max(1, Math.round(rawAmount * shockMult));

    if (!bypassShield && enemy.shield > 0) {
      const absorbed = Math.min(enemy.shield, dmg);
      enemy.shield -= absorbed;
      dmg -= absorbed;
    }

    enemy.hp -= dmg;
    enemy.hitFlash = 0.14;

    this.addPopup(
      enemy.x + (this.rng() - 0.5) * 18,
      enemy.y - enemy.radius - 10,
      isCrit ? `💥${dmg}!` : `${dmg}`,
      isCrit ? '#fef08a' : color,
      isCrit ? 1.15 : 0.9
    );

    if (enemy.hp <= 0) {
      this.handleEnemyDefeated(enemy);
    }

    return dmg;
  }

  private handleEnemyDefeated(enemy: EnemyUnit): void {
    const idx = this.enemies.indexOf(enemy);
    if (idx !== -1) this.enemies.splice(idx, 1);

    this.kills += 1;

    if (this.relics.has('blood_chalice')) {
      this.chaliceStacks = Math.min(50, this.chaliceStacks + 1);
      this.healHero(Math.max(2, Math.round(this.maxHp * 0.05)));
    }

    // Loot drop check
    const luckBonus = (this.meta.upgrades.loot_luck ?? 0) * 0.1;
    const greedBonus = this.relics.has('greed_crown') ? 0.35 : 0;
    const baseDropChance = enemy.isBoss || enemy.isElite ? 1.0 : 0.45 + luckBonus + greedBonus;

    if (this.rng() < baseDropChance) {
      this.grantRandomLoot(enemy.isElite || enemy.isBoss, enemy.x, enemy.y);
    }

    if (enemy.isBoss) {
      this.bossesDefeated += 1;
      this.offerBossRelics();
    }

    // Small breather heal when clearing an encounter pack
    if (this.enemies.length === 0 && this.phase === 'expedition') {
      const vitLv = this.meta.upgrades.vitality ?? 0;
      const clearHeal = 4 + vitLv * 2;
      this.hp = Math.min(this.maxHp, this.hp + clearHeal);
      this.shield = Math.floor(this.shield * 0.5); // retain 50% shield between packs
    }

    this.onStateChange?.();
  }

  public grantRandomLoot(guaranteedRare = false, fromX = 240, fromY = 155): void {
    const isCore = this.rng() < 0.44;
    let icon = '🎁';
    let color = '#facc15';

    if (isCore) {
      const coreId = ALL_CORE_IDS[Math.floor(this.rng() * ALL_CORE_IDS.length)];
      this.recordCoreDiscovery(coreId);
      icon = MOD_CORES[coreId].icon;
      color = MOD_CORES[coreId].color;

      if (this.lootBag.length < MAX_LOOT_BAG) {
        this.lootBag.push({
          uid: this.nextUid('loot'),
          kind: 'core',
          coreId,
        });
      } else {
        this.autoSalvageOverflow();
      }
    } else {
      const hasAdv = (this.meta.upgrades.advanced_pool ?? 0) > 0;
      const pool = DROP_BASE_CARDS.filter((id) => {
        const def = CARDS[id];
        if (def.requiresAdvancedPool && !hasAdv) return false;
        if (guaranteedRare && def.rarity === 'common' && this.rng() < 0.65) return false;
        return true;
      });
      const pickedId = pool[Math.floor(this.rng() * pool.length)] ?? 'iron_sword';
      const cardInst = this.createCardInstance(pickedId, 1);
      icon = CARDS[pickedId].icon;
      color = CARDS[pickedId].color;

      if (this.lootBag.length < MAX_LOOT_BAG) {
        this.lootBag.push({
          uid: this.nextUid('loot'),
          kind: 'card',
          card: cardInst,
        });
      } else {
        this.autoSalvageOverflow();
      }
    }

    this.chestAnims.push({
      x: fromX,
      y: fromY,
      vy: -65,
      icon,
      color,
      life: 0.75,
    });
    sfx.playLootDrop();
    saveMetaSave(this.meta);
  }

  private autoSalvageOverflow(): void {
    this.forgeAtkBonus += 0.02;
    this.hp = Math.min(this.maxHp, this.hp + 4);
    this.addPopup(this.heroX, this.heroY - 40, 'バッグ満杯→自動鍛冶+2%ATK', '#fde047', 0.82);
  }

  private offerBossRelics(): void {
    const unowned = ALL_RELIC_IDS.filter((r) => !this.relics.has(r));
    if (unowned.length === 0) return;

    const shuffled = [...unowned];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    this.relicChoices = shuffled.slice(0, 3);
    this.phase = 'boss_relic';
    this.onStateChange?.();
  }

  private spawnEncounter(): void {
    const depthStep = Math.round(this.nextEncounterDist);
    this.nextEncounterDist += 20;

    const isBoss = depthStep > 0 && depthStep % 100 === 0;
    const isElite = !isBoss && depthStep > 0 && depthStep % 60 === 0;

    // Scale smoothly with distance so better builds push noticeably further!
    const distScale = Math.pow(1.0155, depthStep);

    if (isBoss) {
      const bossTier = Math.floor(depthStep / 100);
      this.enemies.push({
        id: this.uidSeq++,
        archetype: 'boss_dragon',
        name: `紅蓮の深淵竜王 Lv.${bossTier}`,
        x: 318,
        y: 178,
        radius: 34,
        hp: Math.round(280 * distScale * (1 + bossTier * 0.25)),
        maxHp: Math.round(280 * distScale * (1 + bossTier * 0.25)),
        shield: Math.round(40 * distScale),
        attack: Math.round(14 * Math.pow(1.011, depthStep)),
        attackCd: 2.1,
        attackInterval: 2.1,
        speed: 25,
        poison: 0,
        burn: 0,
        shock: 0,
        hitFlash: 0,
        attackAnim: 0,
        isElite: false,
        isBoss: true,
        color: '#f43f5e',
      });
      this.showBanner(`⚠️ BOSS 出現：紅蓮の深淵竜王 (${depthStep}m)`, '#fb7185');
    } else if (isElite) {
      this.enemies.push({
        id: this.uidSeq++,
        archetype: 'elite_ogre',
        name: '雷槌の巨神兵',
        x: 298,
        y: 178,
        radius: 28,
        hp: Math.round(145 * distScale),
        maxHp: Math.round(145 * distScale),
        shield: Math.round(20 * distScale),
        attack: Math.round(11 * Math.pow(1.011, depthStep)),
        attackCd: 1.9,
        attackInterval: 1.9,
        speed: 30,
        poison: 0,
        burn: 0,
        shock: 0,
        hitFlash: 0,
        attackAnim: 0,
        isElite: true,
        isBoss: false,
        color: '#f59e0b',
      });
    } else {
      const count = depthStep < 40 ? 2 : this.rng() < 0.55 ? 2 : 3;
      const archetypes: EnemyArchetype[] = ['slime', 'goblin', 'knight', 'pyromancer'];
      for (let i = 0; i < count; i++) {
        const arch =
          archetypes[Math.min(archetypes.length - 1, Math.floor(this.rng() * (depthStep < 40 ? 2 : 4)))];
        const baseHp = arch === 'knight' ? 58 : arch === 'pyromancer' ? 42 : 46;
        const baseAtk = arch === 'pyromancer' ? 9 : arch === 'goblin' ? 7 : 6;
        this.enemies.push({
          id: this.uidSeq++,
          archetype: arch,
          name:
            arch === 'slime'
              ? 'スライム'
              : arch === 'goblin'
                ? '荒牙ボア'
                : arch === 'knight'
                  ? '竜人重装兵'
                  : '呪炎レイス',
          x: 268 + i * 54,
          y: 178 + (i % 2 === 0 ? 0 : -4),
          radius: arch === 'knight' ? 20 : 17,
          hp: Math.round(baseHp * distScale),
          maxHp: Math.round(baseHp * distScale),
          shield: arch === 'knight' ? Math.round(14 * distScale) : 0,
          attack: Math.round(baseAtk * Math.pow(1.011, depthStep)),
          attackCd: 1.5 + i * 0.35,
          attackInterval: arch === 'goblin' ? 1.45 : 1.85,
          speed: 42,
          poison: 0,
          burn: 0,
          shock: 0,
          hitFlash: 0,
          attackAnim: 0,
          isElite: false,
          isBoss: false,
          color:
            arch === 'slime'
              ? '#38bdf8'
              : arch === 'goblin'
                ? '#4ade80'
                : arch === 'knight'
                  ? '#94a3b8'
                  : '#fb923c',
        });
      }
    }

    // Opening Horn relic: start encounter with 75% cooldowns charged!
    if (this.relics.has('opening_horn')) {
      for (const c of this.deck) {
        if (c) c.cdRemaining = Math.min(c.cdRemaining, c.cdTotal * 0.25);
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 3.5);
      if (e.attackAnim > 0) e.attackAnim = Math.max(0, e.attackAnim - dt * 2.2);

      const desiredX = 200 + i * 48;
      if (e.x > desiredX) {
        e.x = Math.max(desiredX, e.x - e.speed * dt);
      }

      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        e.attackCd = e.attackInterval;
        e.attackAnim = 1.0;
        this.enemyAttackHero(e);
        if (this.phase !== 'expedition') return;
      }
    }
  }

  private enemyAttackHero(enemy: EnemyUnit): void {
    let incoming = enemy.attack;
    this.heroHitFlash = 1.0;

    if (this.shield > 0) {
      const blocked = Math.min(this.shield, incoming);
      this.shield -= blocked;
      incoming -= blocked;
    }

    if (incoming > 0) {
      this.hp = Math.max(0, this.hp - incoming);
      this.addPopup(this.heroX, this.heroY - 26, `-${incoming}`, '#ef4444', 1.05);
    } else {
      this.addPopup(this.heroX, this.heroY - 26, 'BLOCK!', '#34d399', 0.9);
    }

    // Thorn Mail reflection
    if (this.relics.has('thorn_mail')) {
      const reflectDmg = Math.max(
        2,
        Math.round(enemy.attack * 1.8 + this.shield * 0.4)
      );
      for (const target of [...this.enemies]) {
        this.damageEnemy(target, reflectDmg, '#34d399', false);
      }
    }

    if (this.hp <= 0) {
      this.finishRun();
    }
  }

  private finishRun(): void {
    this.phase = 'gameover';
    const reached = Math.floor(this.distance);
    const baseShards = Math.max(4, Math.floor(reached / 7) + this.bossesDefeated * 10);
    this.earnedShardsThisRun = baseShards + this.recordBonusShards;

    this.meta.soulShards += this.earnedShardsThisRun;
    this.meta.lastDistance = reached;
    if (reached > this.meta.bestDistance) {
      this.meta.bestDistance = reached;
    }
    this.meta.totalRuns += 1;
    saveMetaSave(this.meta);

    sfx.playDefeat();
    this.onStateChange?.();
  }

  public returnToSanctuary(): void {
    this.phase = 'sanctuary';
    this.onStateChange?.();
  }

  public retreatExpedition(): void {
    if (this.phase === 'expedition') {
      this.finishRun();
    }
  }

  private updateVisualEffects(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.progress += p.speed * dt;
      if (p.progress >= 1) this.projectiles.splice(i, 1);
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }
    for (let i = this.lightnings.length - 1; i >= 0; i--) {
      this.lightnings[i].life -= dt;
      if (this.lightnings[i].life <= 0) this.lightnings.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y += pop.vy * dt;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
    for (let i = this.chestAnims.length - 1; i >= 0; i--) {
      const ch = this.chestAnims[i];
      ch.life -= dt;
      ch.y += ch.vy * dt;
      ch.vy += 150 * dt;
      if (ch.life <= 0) this.chestAnims.splice(i, 1);
    }
  }

  private addPopup(
    x: number,
    y: number,
    text: string,
    color: string,
    scale: number
  ): void {
    this.popups.push({
      x,
      y,
      vy: -32,
      text,
      color,
      scale,
      life: 0.72,
      maxLife: 0.72,
    });
  }

  private showBanner(text: string, color: string): void {
    this.bannerMessage = { text, color, timer: 2.6 };
  }
}
