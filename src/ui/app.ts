import { sfx } from '../game/audio';
import {
  ALL_CORE_IDS,
  BASE_WEAPON_IDS,
  DROP_DECK_PRESETS,
  EVOLUTION_RECIPES,
  FLOOR_BIOMES,
  MOD_CORES,
  RELICS,
  SKILL_NODE_MAP,
  SKILL_NODES,
  WEAPONS,
} from '../game/catalog';
import { MAX_SOCKETS, MAX_TRAY, type SurvivorEngine } from '../game/engine';
import type { ArenaRenderer } from '../game/renderer';
import {
  MAX_DECK_CORES,
  MAX_DECK_WEAPONS,
  MIN_DECK_CORES,
  MIN_DECK_WEAPONS,
  getSkillNodeCost,
  isCoreUnlocked,
  isNodeReachable,
  isWeaponUnlocked,
} from '../game/storage';
import type { ModCoreId, SkillNodeId, WeaponId } from '../game/types';

type DockSelection =
  | { type: 'deck'; slot: number }
  | { type: 'tray'; uid: string }
  | null;

type SanctuaryTab = 'tree' | 'deck';
type TreeBranchTab = 'offense' | 'loot' | 'chain' | 'defense';

const BRANCH_TABS: Array<{ id: TreeBranchTab; icon: string; label: string; color: string }> = [
  { id: 'offense', icon: '⚔️', label: '攻撃', color: '#fb923c' },
  { id: 'loot', icon: '💎', label: '財宝', color: '#facc15' },
  { id: 'chain', icon: '⚡', label: '速度', color: '#38bdf8' },
  { id: 'defense', icon: '🛡️', label: '耐久', color: '#34d399' },
];

/** Clean spacious per-branch coordinates (percent inside SVG 100x100) */
const BRANCH_NODE_POS: Partial<Record<SkillNodeId, { x: number; y: number }>> = {
  // Offense (5)
  atk_1: { x: 50, y: 17 },
  unlock_blood: { x: 24, y: 50 },
  deck_slot_5: { x: 72, y: 50 },
  evo_mastery: { x: 46, y: 82 },
  deck_slot_6: { x: 78, y: 82 },
  // Loot (5)
  loot_rate: { x: 50, y: 17 },
  starter_pack: { x: 20, y: 50 },
  mimic_hunter: { x: 50, y: 50 },
  convert_boost: { x: 80, y: 50 },
  boss_bounty: { x: 50, y: 82 },
  // Chain / Speed (5)
  haste_1: { x: 50, y: 17 },
  unlock_thunder: { x: 20, y: 50 },
  chain_amp: { x: 50, y: 50 },
  unlock_arcane: { x: 80, y: 50 },
  overdrive: { x: 50, y: 82 },
  // Defense (4)
  vit_1: { x: 50, y: 17 },
  unlock_barrier: { x: 26, y: 50 },
  regen_shield: { x: 74, y: 50 },
  phoenix_revive: { x: 50, y: 82 },
};

const SHORT_NODE_LABELS: Partial<Record<SkillNodeId, string>> = {
  atk_1: '攻撃力UP',
  unlock_blood: '血鎌＆吸血',
  deck_slot_5: '装備5枠',
  deck_slot_6: '装備6枠',
  evo_mastery: '神話覚醒',
  loot_rate: 'ドロップ率',
  starter_pack: '初期支給',
  mimic_hunter: '黄金ミミック',
  convert_boost: '魔力抽出',
  boss_bounty: '王の財宝',
  haste_1: '攻撃速度',
  unlock_thunder: '雷槍＆巨大',
  chain_amp: '連鎖増幅',
  unlock_arcane: '連鎖魔導書',
  overdrive: '疾風迅雷',
  vit_1: '最大HP',
  unlock_barrier: '障壁コア',
  regen_shield: '再生＆聖壁',
  phoenix_revive: '不死鳥復活',
};

const SHORT_PRESET_LABELS: Record<string, string> = {
  fire_storm: '🔥 爆炎',
  poison_chain: '☠️ 劇毒',
  balanced: '⚔️ 万能',
};

function iconImg(src: string, alt: string, size: '' | 'sm' | 'lg' = ''): string {
  const cls = size ? `pixel-icon ${size}` : 'pixel-icon';
  return `<img class="${cls}" src="${src}" alt="${alt}" />`;
}

export class GameAppUI {
  private selection: DockSelection = null;
  private showGuideModal = false;
  private sanctuaryTab: SanctuaryTab = 'tree';
  private activeBranch: TreeBranchTab = 'offense';
  private selectedNodeId: SkillNodeId = 'atk_1';
  private deckInfoLine = '武器2〜5種・コア2〜5種を選択（武器の先頭2つが初期装備）';

  private shellEl: HTMLElement;
  private stageHudEl: HTMLElement;
  private dockEl: HTMLElement;
  private overlayEl: HTMLElement;

  // Cached 60fps DOM nodes
  private floorProgFillEl: HTMLElement | null = null;
  private floorStatusEl: HTMLElement | null = null;
  private cdFillEls: Array<HTMLElement | null> = [];
  private deckCardEls: Array<HTMLElement | null> = [];

  constructor(
    private engine: SurvivorEngine,
    private renderer: ArenaRenderer,
    private canvas: HTMLCanvasElement
  ) {
    this.shellEl = document.getElementById('app-shell')!;
    this.stageHudEl = document.getElementById('stage-hud')!;
    this.dockEl = document.getElementById('craft-dock')!;
    this.overlayEl = document.getElementById('overlay-root')!;

    this.engine.onStateChange = () => this.syncUI();
    this.bindInputs();
    this.syncUI();
  }

  private bindInputs(): void {
    window.addEventListener('touchstart', () => sfx.unlock(), { passive: true });

    window.addEventListener('keydown', (e) => {
      sfx.unlock();
      this.engine.keys.add(e.code);
      if (e.code === 'Escape') {
        if (this.showGuideModal) {
          this.showGuideModal = false;
          this.syncUI();
          return;
        }
        this.engine.togglePause();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.engine.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.engine.keys.clear();
      this.engine.clearTransientInputs();
    });

    // Manual override drag thumbstick on battle canvas
    let activePointerId: number | null = null;
    let originX = 0;
    let originY = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      sfx.unlock();
      if (this.engine.phase !== 'combat' || activePointerId !== null) return;
      activePointerId = e.pointerId;
      originX = e.clientX;
      originY = e.clientY;
      this.engine.joystickVisual = { originX, originY, curX: originX, curY: originY };
      this.engine.joystickVector = null;
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointerId || this.engine.phase !== 'combat') return;
      const dx = e.clientX - originX;
      const dy = e.clientY - originY;
      const dist = Math.hypot(dx, dy);
      this.engine.joystickVisual = { originX, originY, curX: e.clientX, curY: e.clientY };
      if (dist > 7) {
        this.engine.joystickVector = { x: dx / dist, y: dy / dist };
      } else {
        this.engine.joystickVector = null;
      }
    });

    const release = (e: PointerEvent) => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      this.engine.clearTransientInputs();
    };

    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }

  public tickFrame(): void {
    if (this.engine.phase !== 'combat') return;

    if (this.floorProgFillEl && this.floorStatusEl) {
      if (this.engine.floorBossSpawned) {
        this.floorProgFillEl.style.width = '100%';
        this.floorStatusEl.textContent = 'BOSS';
      } else {
        const pct = Math.min(
          100,
          (this.engine.floorKills / this.engine.floorTargetKills) * 100
        );
        this.floorProgFillEl.style.width = `${pct}%`;
        this.floorStatusEl.textContent = `残${Math.max(0, this.engine.floorTargetKills - this.engine.floorKills)}`;
      }
    }

    for (let i = 0; i < this.engine.deck.length; i++) {
      const w = this.engine.deck[i];
      const fill = this.cdFillEls[i];
      const cardEl = this.deckCardEls[i];
      if (w && fill) {
        const pct = Math.max(
          0,
          Math.min(100, ((w.cdTotal - w.cdRemaining) / w.cdTotal) * 100)
        );
        fill.style.width = `${pct}%`;
      }
      if (cardEl) {
        cardEl.classList.toggle('firing', Boolean(w && w.flashTimer > 0));
        cardEl.classList.toggle('chained', Boolean(w && w.chainLinkTimer > 0));
      }
    }
  }

  public syncUI(): void {
    if (this.selection?.type === 'tray') {
      const selUid = this.selection.uid;
      if (!this.engine.lootTray.some((t) => t.uid === selUid)) {
        this.selection = null;
      }
    } else if (this.selection?.type === 'deck') {
      if (this.selection.slot >= this.engine.deck.length) {
        this.selection = null;
      }
    }

    if (this.engine.phase === 'sanctuary') {
      this.shellEl.className = 'sanctuary-mode';
      this.renderSanctuaryOverlay();
      return;
    }

    const wasSanctuary = this.shellEl.classList.contains('sanctuary-mode');
    this.shellEl.className = '';
    if (wasSanctuary) {
      requestAnimationFrame(() => this.renderer.resize());
    }

    this.renderStageHud();
    this.renderCraftDock();
    this.renderModalOverlay();
  }

  // ==========================================
  // CLEAN MINIMAL BATTLE HUD
  // ==========================================

  private renderStageHud(): void {
    const biome = FLOOR_BIOMES[(this.engine.floor - 1) % FLOOR_BIOMES.length];
    const bestFloor = Math.max(this.engine.prevBestFloor, this.engine.floor);

    this.stageHudEl.innerHTML = `
      <div class="stage-top-bar">
        <div class="hud-glass">
          <div class="floor-row">
            <span class="floor-num">F-${this.engine.floor}</span>
            <span class="floor-biome">${biome.name}</span>
            <span id="floor-status-text" class="floor-rem">残${this.engine.floorTargetKills}</span>
          </div>
          <div class="floor-bar-track">
            <div id="floor-prog-fill" class="floor-bar-fill"></div>
          </div>
          <div class="record-mini">👑最高 F-${bestFloor}</div>
        </div>

        <div class="stage-btns">
          <button id="btn-auto-ai" class="mini-btn ${this.engine.autoMoveEnabled ? 'on' : ''}" title="オート移動">
            🤖${this.engine.autoMoveEnabled ? 'ON' : 'OFF'}
          </button>
          <button id="btn-spd" class="mini-btn ${this.engine.speedMult === 2 ? 'on' : ''}" title="倍速">
            ${this.engine.speedMult}x
          </button>
          <button id="btn-pause" class="mini-btn" title="メニュー">⏸</button>
        </div>
      </div>
    `;

    this.floorProgFillEl = this.stageHudEl.querySelector('#floor-prog-fill');
    this.floorStatusEl = this.stageHudEl.querySelector('#floor-status-text');

    this.stageHudEl.querySelector('#btn-auto-ai')?.addEventListener('click', () => {
      this.engine.toggleAutoMove();
    });
    this.stageHudEl.querySelector('#btn-spd')?.addEventListener('click', () => {
      this.engine.setSpeed(this.engine.speedMult === 1 ? 2 : 1);
    });
    this.stageHudEl.querySelector('#btn-pause')?.addEventListener('click', () => {
      this.engine.togglePause();
    });
  }

  // ==========================================
  // CLEAN BOTTOM CRAFT DOCK
  // ==========================================

  private renderCraftDock(): void {
    const selUid = this.selection?.type === 'tray' ? this.selection.uid : null;
    const selectedTrayItem = selUid
      ? this.engine.lootTray.find((t) => t.uid === selUid)
      : undefined;

    const relicIcons =
      this.engine.relics.size === 0
        ? '<span class="relic-empty">👑 0</span>'
        : Array.from(this.engine.relics)
            .map((rId) => {
              const r = RELICS[rId];
              return `<span title="${r.name}: ${r.desc}">${iconImg(r.sprite, r.name, 'sm')}</span>`;
            })
            .join('');

    const totalAtkPct = Math.round(
      (this.engine.forgeAtkBonus +
        this.engine.chaliceBonus +
        this.engine.nodeLv('atk_1') * 0.14) *
        100
    );
    const trayCount = this.engine.lootTray.length;
    const convertGainPct = Math.round(
      trayCount * this.engine.getConvertAtkPerItem() * 100
    );

    const deckHtml = this.engine.deck
      .map((w, idx) => {
        const isDeckSelected =
          this.selection?.type === 'deck' && this.selection.slot === idx;
        const isTargetGlow =
          Boolean(selectedTrayItem) &&
          (selectedTrayItem!.kind === 'weapon' || w !== null);

        if (!w) {
          return `
            <button
              class="deck-card empty ${isTargetGlow ? 'target-glow' : ''} ${isDeckSelected ? 'selected' : ''}"
              data-deck-idx="${idx}"
              aria-label="空き枠${idx + 1}"
            >
              <span>＋</span>
            </button>
          `;
        }

        const def = WEAPONS[w.weaponId];
        const evoReady = this.engine.getReadyEvolution(idx);
        const mergeReady = this.engine.getReadyStarMergeTrayUid(idx);

        let actionBadge = '';
        if (evoReady) {
          actionBadge = `<span class="one-tap-badge evo" data-one-tap-evo="${idx}">✨進化</span>`;
        } else if (mergeReady) {
          actionBadge = `<span class="one-tap-badge" data-one-tap-merge="${idx}">★合体</span>`;
        }

        const socketsHtml = Array.from({ length: MAX_SOCKETS }, (_, sIdx) => {
          const cId = w.cores[sIdx];
          if (!cId) return '<span class="socket-empty"></span>';
          return iconImg(MOD_CORES[cId].sprite, MOD_CORES[cId].shortName, 'sm');
        }).join('');

        return `
          <button
            class="deck-card ${def.isEvolved ? 'mythic' : ''} ${isDeckSelected ? 'selected' : ''} ${isTargetGlow ? 'target-glow' : ''}"
            data-deck-idx="${idx}"
          >
            ${actionBadge}
            <div class="card-stars">${'★'.repeat(w.stars)}</div>
            ${iconImg(def.sprite, def.name)}
            <div class="card-name" style="color:${def.color}">${def.name}</div>
            <div class="socket-dots">${socketsHtml}</div>
            <div class="cd-strip">
              <div class="cd-strip-fill" data-cd-slot="${idx}" style="background:${def.color}"></div>
            </div>
          </button>
        `;
      })
      .join('');

    // Show contextual hint strip ONLY when something is selected!
    const hintHtml = this.selection
      ? this.buildCompactHintStripHtml(selectedTrayItem)
      : '';

    const trayHtml = Array.from({ length: MAX_TRAY }, (_, idx) => {
      const item = this.engine.lootTray[idx];
      if (!item) {
        return `<div class="tray-slot empty" aria-hidden="true"></div>`;
      }

      const isSelected =
        this.selection?.type === 'tray' && this.selection.uid === item.uid;

      if (item.kind === 'core') {
        const cDef = MOD_CORES[item.coreId];
        const isEvoKey = this.engine.deck.some(
          (w) =>
            w &&
            EVOLUTION_RECIPES.some(
              (r) => r.baseWeaponId === w.weaponId && r.requiredCoreId === item.coreId
            )
        );
        return `
          <button
            class="tray-slot ${item.rarity} ${isSelected ? 'selected' : ''}"
            data-tray-uid="${item.uid}"
          >
            ${isEvoKey ? '<span class="tray-dot evo">✨</span>' : ''}
            ${iconImg(cDef.sprite, cDef.name)}
            <span class="tray-label" style="color:${cDef.color}">${cDef.shortName}</span>
          </button>
        `;
      } else {
        const wDef = WEAPONS[item.weaponId];
        const isMergeMat = this.engine.deck.some((w) => {
          if (!w || w.stars >= 5) return false;
          const baseRec = EVOLUTION_RECIPES.find((r) => r.resultWeaponId === w.weaponId);
          return w.weaponId === item.weaponId || baseRec?.baseWeaponId === item.weaponId;
        });
        return `
          <button
            class="tray-slot ${item.rarity} ${isSelected ? 'selected' : ''}"
            data-tray-uid="${item.uid}"
          >
            ${isMergeMat ? '<span class="tray-dot">★</span>' : ''}
            ${iconImg(wDef.sprite, wDef.name)}
            <span class="tray-label" style="color:${wDef.color}">${wDef.name}</span>
          </button>
        `;
      }
    }).join('');

    this.dockEl.innerHTML = `
      <div class="dock-status-bar">
        <div class="relic-strip">${relicIcons}</div>
        <span class="atk-pill">ATK +${totalAtkPct}%</span>
        <button id="btn-salvage-all" class="atk-convert-btn" ${trayCount === 0 ? 'disabled' : ''}>
          🔥変換 ${trayCount > 0 ? `+${convertGainPct}%` : ''}
        </button>
      </div>

      <div class="deck-row">${deckHtml}</div>
      ${hintHtml}
      <div class="tray-grid">${trayHtml}</div>
    `;

    this.cdFillEls = this.engine.deck.map((_, i) =>
      this.dockEl.querySelector(`[data-cd-slot="${i}"]`)
    );
    this.deckCardEls = this.engine.deck.map((_, i) =>
      this.dockEl.querySelector(`[data-deck-idx="${i}"]`)
    );

    this.bindDockEvents();
  }

  private buildCompactHintStripHtml(
    selectedTrayItem: SurvivorEngine['lootTray'][number] | undefined
  ): string {
    if (selectedTrayItem) {
      if (selectedTrayItem.kind === 'core') {
        const cDef = MOD_CORES[selectedTrayItem.coreId];
        return `
          <div class="hint-strip">
            <span class="hint-text"><strong>${cDef.name}</strong>: ${cDef.shortDesc}</span>
            <button class="chip-btn" data-salvage-one="${selectedTrayItem.uid}">🔥変換</button>
          </div>
        `;
      } else {
        const wDef = WEAPONS[selectedTrayItem.weaponId];
        return `
          <div class="hint-strip">
            <span class="hint-text"><strong>${wDef.name}</strong>: 上の枠をタップで装備</span>
            <button class="chip-btn" data-salvage-one="${selectedTrayItem.uid}">🔥変換</button>
          </div>
        `;
      }
    }

    if (this.selection?.type === 'deck') {
      const slot = this.selection.slot;
      const w = this.engine.deck[slot];
      if (!w) return '';
      const def = WEAPONS[w.weaponId];
      const unsocketBtns = w.cores
        .map((cId, cIdx) => {
          const cDef = MOD_CORES[cId];
          return `<button class="chip-btn" data-unsocket-slot="${slot}" data-unsocket-idx="${cIdx}">${cDef.shortName}✕</button>`;
        })
        .join('');

      return `
        <div class="hint-strip">
          <span class="hint-text"><strong>${def.name} ★${w.stars}</strong> ${def.shortDesc}</span>
          ${unsocketBtns}
        </div>
      `;
    }

    return '';
  }

  private bindDockEvents(): void {
    this.dockEl.querySelectorAll('[data-one-tap-evo]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const slot = Number(el.getAttribute('data-one-tap-evo'));
        this.selection = null;
        this.engine.evolveSlot(slot);
      });
    });

    this.dockEl.querySelectorAll('[data-one-tap-merge]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const slot = Number(el.getAttribute('data-one-tap-merge'));
        this.selection = null;
        this.engine.starMergeSlot(slot);
      });
    });

    this.dockEl.querySelectorAll('[data-deck-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = Number(el.getAttribute('data-deck-idx'));

        if (this.selection?.type === 'tray') {
          const uid = this.selection.uid;
          const tItem = this.engine.lootTray.find((t) => t.uid === uid);
          if (tItem?.kind === 'core') {
            if (this.engine.socketCoreFromTray(uid, slot)) {
              this.selection = null;
              this.renderCraftDock();
            }
          } else if (tItem?.kind === 'weapon') {
            if (this.engine.equipWeaponFromTray(uid, slot)) {
              this.selection = null;
              this.renderCraftDock();
            }
          }
          return;
        }

        if (this.selection?.type === 'deck') {
          if (this.selection.slot === slot) {
            this.selection = null;
          } else {
            this.engine.swapDeckSlots(this.selection.slot, slot);
            this.selection = null;
          }
          this.renderCraftDock();
          return;
        }

        this.selection = { type: 'deck', slot };
        this.renderCraftDock();
      });
    });

    this.dockEl.querySelectorAll('[data-tray-uid]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.getAttribute('data-tray-uid')!;
        if (this.selection?.type === 'tray' && this.selection.uid === uid) {
          this.selection = null;
        } else {
          this.selection = { type: 'tray', uid };
        }
        this.renderCraftDock();
      });
    });

    this.dockEl.querySelectorAll('[data-unsocket-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = Number(el.getAttribute('data-unsocket-slot'));
        const cIdx = Number(el.getAttribute('data-unsocket-idx'));
        this.engine.unsocketCore(slot, cIdx);
      });
    });

    this.dockEl.querySelectorAll('[data-salvage-one]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.getAttribute('data-salvage-one')!;
        this.selection = null;
        this.engine.salvageSingleTrayItem(uid);
      });
    });

    this.dockEl.querySelector('#btn-salvage-all')?.addEventListener('click', () => {
      this.selection = null;
      this.engine.salvageAllTray();
    });
  }

  // ==========================================
  // CLEAN, SPACIOUS SANCTUARY SHELL
  // ==========================================

  private hasAffordableInBranch(branch?: TreeBranchTab): boolean {
    const meta = this.engine.meta;
    for (const n of SKILL_NODES) {
      if (n.id === 'origin') continue;
      if (branch && n.branch !== branch) continue;
      const lv = meta.nodes[n.id] ?? 0;
      if (lv >= n.maxLevel) continue;
      if (!isNodeReachable(n.id, meta.nodes)) continue;
      if (meta.soulShards >= getSkillNodeCost(n.id, lv)) return true;
    }
    return false;
  }

  private renderSanctuaryOverlay(): void {
    const meta = this.engine.meta;
    const anyAffordable = this.hasAffordableInBranch();
    const starter1 = WEAPONS[meta.dropDeck.weapons[0]];
    const starter2 = WEAPONS[meta.dropDeck.weapons[1]];

    const tabBodyHtml =
      this.sanctuaryTab === 'tree'
        ? this.buildSkillTreeTabHtml()
        : this.buildDropDeckTabHtml();

    const guideModal = this.showGuideModal ? this.buildGuideSheetHtml() : '';

    this.overlayEl.innerHTML = `
      <div class="sanctuary-page">
        <header class="sanct-topbar">
          <div class="sanct-brand">⚔️ RELIC SURVIVOR</div>
          <div class="sanct-stats">
            <span class="stat-chip">👑 F-${meta.bestFloor}</span>
            <span class="stat-chip shards">💎 ${meta.soulShards}</span>
            <button id="btn-open-guide" class="icon-btn" title="進化レシピ">📖</button>
            <button id="btn-sanct-mute" class="icon-btn" title="効果音">${sfx.muted ? '🔇' : '🔊'}</button>
          </div>
        </header>

        <nav class="sanct-tabs" role="tablist">
          <button
            class="sanct-tab ${this.sanctuaryTab === 'tree' ? 'active' : ''}"
            data-sanct-tab="tree"
            role="tab"
          >
            🌳 ノード強化
            ${anyAffordable ? '<span class="notif-dot"></span>' : ''}
          </button>
          <button
            class="sanct-tab ${this.sanctuaryTab === 'deck' ? 'active' : ''}"
            data-sanct-tab="deck"
            role="tab"
          >
            🃏 ドロップデッキ
          </button>
        </nav>

        <main class="sanct-body">
          ${tabBodyHtml}
        </main>

        <footer class="sanct-footer">
          <button id="btn-depart" class="btn-start-big">
            <span>⚔️ 出撃する</span>
            <span class="depart-icons">
              ${starter1 ? iconImg(starter1.sprite, starter1.name, 'sm') : ''}
              ${starter2 ? iconImg(starter2.sprite, starter2.name, 'sm') : ''}
            </span>
          </button>
        </footer>
      </div>
      ${guideModal}
    `;

    this.bindSanctuaryEvents();
  }

  private buildSkillTreeTabHtml(): string {
    const meta = this.engine.meta;

    // 4 clean branch selector pills
    const branchBarHtml = BRANCH_TABS.map((b) => {
      const hasAff = this.hasAffordableInBranch(b.id);
      return `
        <button
          class="branch-pill ${this.activeBranch === b.id ? 'active' : ''}"
          style="--branch-color:${b.color};"
          data-branch-tab="${b.id}"
        >
          ${b.icon} ${b.label}
          ${hasAff ? '<span class="notif-dot sm"></span>' : ''}
        </button>
      `;
    }).join('');

    const branchNodes = SKILL_NODES.filter((n) => n.branch === this.activeBranch);
    const branchIds = new Set(branchNodes.map((n) => n.id));

    // Ensure selectedNodeId belongs to activeBranch
    if (!branchIds.has(this.selectedNodeId) && branchNodes.length > 0) {
      this.selectedNodeId = branchNodes[0].id;
    }

    // Crisp SVG connectors only between nodes inside this branch
    const edgesHtml = branchNodes
      .filter((n) => n.parentId && branchIds.has(n.parentId))
      .map((n) => {
        const pPos = BRANCH_NODE_POS[n.parentId!]!;
        const cPos = BRANCH_NODE_POS[n.id]!;
        const childLv = meta.nodes[n.id] ?? 0;
        const parentLv = meta.nodes[n.parentId!] ?? 0;
        const unlocked = childLv > 0;
        const reachable = parentLv > 0 && childLv === 0;

        const stroke = unlocked
          ? n.color
          : reachable
            ? 'rgba(250, 204, 21, 0.7)'
            : 'rgba(148, 163, 184, 0.25)';
        const dash = unlocked ? '' : 'stroke-dasharray="2.5 2"';

        return `<line x1="${pPos.x}" y1="${pPos.y}" x2="${cPos.x}" y2="${cPos.y}" stroke="${stroke}" stroke-width="${unlocked ? 1.4 : 0.9}" ${dash} stroke-linecap="round" />`;
      })
      .join('');

    // Spacious node buttons with clean short labels underneath
    const nodesHtml = branchNodes
      .map((n) => {
        const pos = BRANCH_NODE_POS[n.id]!;
        const lv = meta.nodes[n.id] ?? 0;
        const isMax = lv >= n.maxLevel;
        const reachable = isNodeReachable(n.id, meta.nodes);
        const cost = getSkillNodeCost(n.id, lv);
        const affordable = !isMax && reachable && meta.soulShards >= cost;
        const isSelected = this.selectedNodeId === n.id;

        const stateClass = isMax
          ? 'maxed'
          : lv > 0
            ? 'unlocked'
            : reachable
              ? 'available'
              : 'locked';

        const lvTag = isMax
          ? 'MAX'
          : lv > 0
            ? `${lv}/${n.maxLevel}`
            : reachable
              ? `💎${cost}`
              : '🔒';

        const cleanName = SHORT_NODE_LABELS[n.id] ?? n.name.replace('【奥義】', '');

        return `
          <button
            class="tree-node-wrap ${stateClass} ${affordable ? 'affordable' : ''} ${isSelected ? 'selected' : ''}"
            style="left:${pos.x}%;top:${pos.y}%;--node-color:${n.color};"
            data-node-id="${n.id}"
          >
            <span class="tree-node-circle">
              ${iconImg(n.sprite, n.name)}
              <span class="node-lv-pill">${lvTag}</span>
            </span>
            <span class="tree-node-label">${cleanName}</span>
          </button>
        `;
      })
      .join('');

    // Clean Inspector Bar below the tree
    const selDef = SKILL_NODE_MAP[this.selectedNodeId] ?? branchNodes[0];
    const selLv = meta.nodes[selDef.id] ?? 0;
    const selMax = selLv >= selDef.maxLevel;
    const selReachable = isNodeReachable(selDef.id, meta.nodes);
    const selCost = getSkillNodeCost(selDef.id, selLv);
    const selAffordable = !selMax && selReachable && meta.soulShards >= selCost;
    const parentDef = selDef.parentId ? SKILL_NODE_MAP[selDef.parentId] : null;
    const isUnlockNode = selDef.id.startsWith('unlock_');

    let actionBtnHtml = '';
    if (selMax) {
      actionBtnHtml = isUnlockNode
        ? `<button class="btn-buy affordable" data-jump-deck="1">デッキ編成 ➔</button>`
        : `<button class="btn-buy" disabled>MAX</button>`;
    } else if (!selReachable && parentDef) {
      actionBtnHtml = `<button class="btn-buy" data-select-parent="${parentDef.id}">🔒 未解放</button>`;
    } else {
      actionBtnHtml = `
        <button
          class="btn-buy ${selAffordable ? 'affordable' : ''}"
          data-upgrade-node="${selDef.id}"
          ${!selAffordable ? 'disabled' : ''}
        >
          ${selLv === 0 ? '解放' : '強化'} 💎${selCost}
        </button>
      `;
    }

    return `
      <div class="branch-bar">${branchBarHtml}</div>

      <div class="node-tree-board">
        <svg class="tree-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          ${edgesHtml}
        </svg>
        ${nodesHtml}
      </div>

      <div class="node-inspector" style="--node-color:${selDef.color};">
        <div class="inspector-main">
          ${iconImg(selDef.sprite, selDef.name, 'lg')}
          <div class="inspector-text">
            <div class="inspector-title">
              <strong>${selDef.name}</strong>
              <span class="inspector-lv">Lv.${selLv}/${selDef.maxLevel}</span>
            </div>
            <div class="inspector-desc">
              ${!selReachable && parentDef ? `先に「${parentDef.name}」を解放` : selDef.desc(selLv)}
            </div>
          </div>
        </div>
        ${actionBtnHtml}
      </div>
    `;
  }

  private buildDropDeckTabHtml(): string {
    const meta = this.engine.meta;
    const deck = meta.dropDeck;
    const activeEvos = this.engine.getActiveDeckEvolutions();

    const presetsHtml = DROP_DECK_PRESETS.map(
      (p) => `
        <button class="preset-chip" data-preset-id="${p.id}">
          ${SHORT_PRESET_LABELS[p.id] ?? p.name}
        </button>
      `
    ).join('');

    const evoLineHtml =
      activeEvos.length > 0
        ? activeEvos
            .map((r) => {
              const res = WEAPONS[r.resultWeaponId];
              return `<span class="evo-mini">${iconImg(res.sprite, res.name, 'sm')}${res.name}</span>`;
            })
            .join('')
        : '<span style="color:#fbbf24;">進化ペアなし</span>';

    const weaponTilesHtml = BASE_WEAPON_IDS.map((wId) => {
      const def = WEAPONS[wId];
      const unlocked = isWeaponUnlocked(wId, meta.nodes);
      const deckIdx = deck.weapons.indexOf(wId);
      const selected = deckIdx !== -1;

      let corner = '';
      if (!unlocked) corner = '<span class="tile-tag lock">🔒</span>';
      else if (deckIdx === 0 || deckIdx === 1) {
        corner = `<span class="tile-tag starter">初期${deckIdx + 1}</span>`;
      }

      const dataAttr = unlocked
        ? `data-toggle-weapon="${wId}"`
        : `data-goto-node="${def.unlockNodeId ?? 'atk_1'}"`;

      return `
        <button class="deck-tile ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}" ${dataAttr}>
          ${corner}
          ${iconImg(def.sprite, def.name)}
          <span class="tile-name" style="color:${unlocked ? def.color : 'var(--muted)'}">${def.name}</span>
        </button>
      `;
    }).join('');

    const coreTilesHtml = ALL_CORE_IDS.map((cId) => {
      const def = MOD_CORES[cId];
      const unlocked = isCoreUnlocked(cId, meta.nodes);
      const selected = deck.cores.includes(cId);

      const corner = !unlocked ? '<span class="tile-tag lock">🔒</span>' : '';
      const dataAttr = unlocked
        ? `data-toggle-core="${cId}"`
        : `data-goto-node="${def.unlockNodeId ?? 'atk_1'}"`;

      return `
        <button class="deck-tile ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}" ${dataAttr}>
          ${corner}
          ${iconImg(def.sprite, def.name)}
          <span class="tile-name" style="color:${unlocked ? def.color : 'var(--muted)'}">${def.shortName}</span>
        </button>
      `;
    }).join('');

    return `
      <div class="deck-clean-wrap">
        <div class="deck-top-row">
          <span class="deck-sublabel">プリセット</span>
          <div class="preset-chips">${presetsHtml}</div>
        </div>

        <div class="evo-strip">
          <span class="evo-strip-label">✨進化</span>
          <div class="evo-strip-list">${evoLineHtml}</div>
        </div>

        <div class="pool-head">
          <span>⚔️ 武器</span>
          <span class="pool-count">${deck.weapons.length}/${MAX_DECK_WEAPONS}（最低${MIN_DECK_WEAPONS}）</span>
        </div>
        <div class="tile-grid">${weaponTilesHtml}</div>

        <div class="pool-head">
          <span>💎 改造コア</span>
          <span class="pool-count">${deck.cores.length}/${MAX_DECK_CORES}（最低${MIN_DECK_CORES}）</span>
        </div>
        <div class="tile-grid">${coreTilesHtml}</div>

        <div class="deck-info-bar">${this.deckInfoLine}</div>
      </div>
    `;
  }

  private bindSanctuaryEvents(): void {
    this.overlayEl.querySelector('#btn-depart')?.addEventListener('click', () => {
      sfx.unlock();
      this.selection = null;
      this.engine.startRun();
    });

    this.overlayEl.querySelector('#btn-open-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      this.renderSanctuaryOverlay();
    });

    this.overlayEl.querySelector('#btn-close-guide')?.addEventListener('click', () => {
      this.showGuideModal = false;
      this.renderSanctuaryOverlay();
    });

    this.overlayEl.querySelector('#btn-sanct-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.renderSanctuaryOverlay();
    });

    this.overlayEl.querySelectorAll('[data-sanct-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const tab = el.getAttribute('data-sanct-tab') as SanctuaryTab;
        if (this.sanctuaryTab !== tab) {
          this.sanctuaryTab = tab;
          this.renderSanctuaryOverlay();
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-branch-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const branch = el.getAttribute('data-branch-tab') as TreeBranchTab;
        this.activeBranch = branch;
        const first = SKILL_NODES.find((n) => n.branch === branch);
        if (first) this.selectedNodeId = first.id;
        this.renderSanctuaryOverlay();
      });
    });

    this.overlayEl.querySelectorAll('[data-node-id]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const id = el.getAttribute('data-node-id') as SkillNodeId;
        this.selectedNodeId = id;
        this.renderSanctuaryOverlay();
      });
    });

    this.overlayEl.querySelector('[data-upgrade-node]')?.addEventListener('click', (e) => {
      sfx.unlock();
      const id = (e.currentTarget as HTMLElement).getAttribute(
        'data-upgrade-node'
      ) as SkillNodeId;
      this.engine.upgradeSkillNode(id);
    });

    this.overlayEl.querySelector('[data-select-parent]')?.addEventListener('click', (e) => {
      const parentId = (e.currentTarget as HTMLElement).getAttribute(
        'data-select-parent'
      ) as SkillNodeId;
      const p = SKILL_NODE_MAP[parentId];
      if (p && p.branch !== 'core') this.activeBranch = p.branch;
      this.selectedNodeId = parentId;
      this.renderSanctuaryOverlay();
    });

    this.overlayEl.querySelector('[data-jump-deck]')?.addEventListener('click', () => {
      this.sanctuaryTab = 'deck';
      this.renderSanctuaryOverlay();
    });

    this.overlayEl.querySelectorAll('[data-preset-id]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const presetId = el.getAttribute('data-preset-id');
        const preset = DROP_DECK_PRESETS.find((p) => p.id === presetId);
        if (preset) {
          this.deckInfoLine = `${preset.name}: ${preset.desc}`;
          this.engine.applyDropDeckPreset(preset.deck);
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-toggle-weapon]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const wId = el.getAttribute('data-toggle-weapon') as WeaponId;
        const w = WEAPONS[wId];
        this.deckInfoLine = `${w.name}: ${w.shortDesc}`;
        if (!this.engine.toggleDropDeckWeapon(wId)) {
          this.renderSanctuaryOverlay();
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-toggle-core]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const cId = el.getAttribute('data-toggle-core') as ModCoreId;
        const c = MOD_CORES[cId];
        this.deckInfoLine = `${c.name}: ${c.shortDesc}`;
        if (!this.engine.toggleDropDeckCore(cId)) {
          this.renderSanctuaryOverlay();
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-goto-node]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const nodeId = el.getAttribute('data-goto-node') as SkillNodeId;
        const node = SKILL_NODE_MAP[nodeId];
        if (node && node.branch !== 'core') this.activeBranch = node.branch;
        this.selectedNodeId = nodeId;
        this.sanctuaryTab = 'tree';
        this.renderSanctuaryOverlay();
      });
    });
  }

  private renderModalOverlay(): void {
    if (this.showGuideModal) {
      this.overlayEl.innerHTML = this.buildGuideSheetHtml();
      this.overlayEl.querySelector('#btn-close-guide')?.addEventListener('click', () => {
        this.showGuideModal = false;
        if (this.engine.phase === 'paused') this.engine.phase = 'combat';
        this.syncUI();
      });
      return;
    }

    if (this.engine.phase === 'paused') {
      this.overlayEl.innerHTML = `
        <div class="overlay-screen">
          <div class="sheet-box" style="max-width:340px;text-align:center;">
            <h2 style="margin:0 0 12px;font-size:18px;color:var(--gold);">⏸ メニュー</h2>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <button id="btn-resume" class="btn-start-big">▶ 再開する</button>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <button id="btn-pause-guide" class="mini-btn" style="padding:10px;">📖 進化レシピ</button>
                <button id="btn-pause-mute" class="mini-btn" style="padding:10px;">${sfx.muted ? '🔇 消音' : '🔊 効果音'}</button>
              </div>
              <button id="btn-retreat" class="mini-btn" style="padding:10px;color:#fda4af;">🏳️ 拠点へ帰還</button>
            </div>
          </div>
        </div>
      `;
      this.overlayEl.querySelector('#btn-resume')?.addEventListener('click', () => {
        this.engine.togglePause();
      });
      this.overlayEl.querySelector('#btn-pause-guide')?.addEventListener('click', () => {
        this.showGuideModal = true;
        this.renderModalOverlay();
      });
      this.overlayEl.querySelector('#btn-pause-mute')?.addEventListener('click', () => {
        sfx.muted = !sfx.muted;
        this.renderModalOverlay();
      });
      this.overlayEl.querySelector('#btn-retreat')?.addEventListener('click', () => {
        this.engine.retreatRun();
      });
      return;
    }

    if (this.engine.phase === 'gameover') {
      const beatLast =
        this.engine.prevLastFloor > 0 && this.engine.floor > this.engine.prevLastFloor;

      this.overlayEl.innerHTML = `
        <div class="overlay-screen">
          <div class="sheet-box" style="max-width:400px;text-align:center;">
            <h2 style="margin:0 0 10px;font-size:20px;color:${beatLast ? '#facc15' : '#38bdf8'};">
              ${beatLast ? '🎉 記録更新!!' : '⚔️ 遠征終了'}
            </h2>

            <div class="record-row">
              <div class="record-cell">
                <div class="record-label">到達階層</div>
                <div class="record-val" style="color:var(--gold);">F-${this.engine.floor}</div>
              </div>
              <div class="record-cell">
                <div class="record-label">撃破数</div>
                <div class="record-val">${this.engine.kills}</div>
              </div>
              <div class="record-cell">
                <div class="record-label">獲得結晶</div>
                <div class="record-val" style="color:#d946ef;">+${this.engine.earnedShards}💎</div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
              <button id="btn-to-sanct" class="btn-start-big">🌳 拠点で強化する (${this.engine.meta.soulShards}💎)</button>
              <button id="btn-retry-now" class="mini-btn" style="padding:10px;">🔄 すぐ再出撃</button>
            </div>
          </div>
        </div>
      `;

      this.overlayEl.querySelector('#btn-to-sanct')?.addEventListener('click', () => {
        this.engine.returnToSanctuary();
      });
      this.overlayEl.querySelector('#btn-retry-now')?.addEventListener('click', () => {
        this.selection = null;
        this.engine.startRun();
      });
      return;
    }

    this.overlayEl.innerHTML = '';
  }

  private buildGuideSheetHtml(): string {
    const rows = EVOLUTION_RECIPES.map((r) => {
      const base = WEAPONS[r.baseWeaponId];
      const core = MOD_CORES[r.requiredCoreId];
      const res = WEAPONS[r.resultWeaponId];
      const found = this.engine.meta.discoveredWeapons.includes(r.resultWeaponId);
      return `
        <div class="guide-row">
          <div style="font-size:12px;font-weight:800;color:${found ? '#fde047' : '#f8fafc'};display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
            ${iconImg(base.sprite, base.name, 'sm')}${base.name} ＋ ${iconImg(core.sprite, core.name, 'sm')}${core.shortName} ➔ ${iconImg(res.sprite, res.name, 'sm')}${res.name}
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="overlay-screen" style="z-index:50;">
        <div class="sheet-box" style="max-width:460px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3 style="margin:0;font-size:15px;color:var(--gold);">📖 神話進化レシピ</h3>
            <button id="btn-close-guide" class="mini-btn">✕</button>
          </div>
          ${rows}
          <div style="margin-top:8px;font-size:10px;color:var(--muted);">
            Assets: Superpowers RPG Battle System (CC0 1.0)
          </div>
        </div>
      </div>
    `;
  }
}
