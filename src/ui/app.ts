import { sfx } from '../game/audio';
import {
  ALL_CORE_IDS,
  BASE_WEAPON_IDS,
  DROP_DECK_PRESETS,
  EVOLUTION_RECIPES,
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

const BRANCH_TABS: Array<{ id: TreeBranchTab; icon: string; color: string }> = [
  { id: 'offense', icon: '⚔️', color: '#fb923c' },
  { id: 'loot', icon: '💎', color: '#facc15' },
  { id: 'chain', icon: '⚡', color: '#38bdf8' },
  { id: 'defense', icon: '🛡️', color: '#34d399' },
];

const BRANCH_NODE_POS: Partial<Record<SkillNodeId, { x: number; y: number }>> = {
  // Offense (5)
  atk_1: { x: 50, y: 18 },
  unlock_blood: { x: 24, y: 50 },
  deck_slot_5: { x: 74, y: 50 },
  evo_mastery: { x: 46, y: 82 },
  deck_slot_6: { x: 78, y: 82 },
  // Loot (5)
  loot_rate: { x: 50, y: 18 },
  starter_pack: { x: 20, y: 50 },
  mimic_hunter: { x: 50, y: 50 },
  convert_boost: { x: 80, y: 50 },
  boss_bounty: { x: 50, y: 82 },
  // Chain / Speed (5)
  haste_1: { x: 50, y: 18 },
  unlock_thunder: { x: 20, y: 50 },
  chain_amp: { x: 50, y: 50 },
  unlock_arcane: { x: 80, y: 50 },
  overdrive: { x: 50, y: 82 },
  // Defense (4)
  vit_1: { x: 50, y: 18 },
  unlock_barrier: { x: 26, y: 50 },
  regen_shield: { x: 74, y: 50 },
  phoenix_revive: { x: 50, y: 82 },
};

/** Pure visual stat glyphs underneath each tree node — zero prose needed! */
const NODE_VISUAL_TAG: Partial<Record<SkillNodeId, string>> = {
  atk_1: '⚔️ +14%',
  unlock_blood: '🩸 🔓',
  deck_slot_5: '📦 5',
  deck_slot_6: '📦 6',
  evo_mastery: '✨ +25%',
  loot_rate: '🍀 +12%',
  starter_pack: '🎁 +1',
  mimic_hunter: '💰 ↑',
  convert_boost: '🔥 +35%',
  boss_bounty: '👑 +2',
  haste_1: '⏩ -6%',
  unlock_thunder: '⚡ 🔓',
  chain_amp: '🔗 +35%',
  unlock_arcane: '📖 🔓',
  overdrive: '👟 +14%',
  vit_1: '❤️ +30',
  unlock_barrier: '🛡️ 🔓',
  regen_shield: '💚+🛡️',
  phoenix_revive: '🔥 ❤️',
};

const PRESET_ICONS: Record<string, string> = {
  fire_storm: '🔥',
  poison_chain: '☠️',
  balanced: '⚖️',
};

function iconImg(src: string, alt: string, size: '' | 'sm' | 'md' | 'lg' = ''): string {
  const cls = size ? `pixel-icon ${size}` : 'pixel-icon';
  return `<img class="${cls}" src="${src}" alt="${alt}" />`;
}

export class GameAppUI {
  private selection: DockSelection = null;
  private showGuideModal = false;
  private sanctuaryTab: SanctuaryTab = 'tree';
  private activeBranch: TreeBranchTab = 'offense';
  private selectedNodeId: SkillNodeId = 'atk_1';

  private shellEl: HTMLElement;
  private stageHudEl: HTMLElement;
  private dockEl: HTMLElement;
  private overlayEl: HTMLElement;

  // Cached 60fps DOM nodes
  private floorProgFillEl: HTMLElement | null = null;
  private floorBossIconEl: HTMLElement | null = null;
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

    if (this.floorProgFillEl && this.floorBossIconEl) {
      if (this.engine.floorBossSpawned) {
        this.floorProgFillEl.style.width = '100%';
        this.floorBossIconEl.textContent = '👑';
        this.floorBossIconEl.classList.add('boss-live');
      } else {
        const pct = Math.min(
          100,
          (this.engine.floorKills / this.engine.floorTargetKills) * 100
        );
        this.floorProgFillEl.style.width = `${pct}%`;
        this.floorBossIconEl.textContent = '💀';
        this.floorBossIconEl.classList.remove('boss-live');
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
  // ZERO-TEXT VISUAL BATTLE HUD
  // ==========================================

  private renderStageHud(): void {
    this.stageHudEl.innerHTML = `
      <div class="stage-top-bar">
        <div class="hud-glass floor-pill">
          <span class="floor-num">F${this.engine.floor}</span>
          <div class="floor-bar-track">
            <div id="floor-prog-fill" class="floor-bar-fill"></div>
          </div>
          <span id="floor-boss-icon" class="floor-boss-icon">💀</span>
        </div>

        <div class="stage-btns">
          <button id="btn-auto-ai" class="mini-btn ${this.engine.autoMoveEnabled ? 'on' : ''}" aria-label="Auto Move">
            🤖
          </button>
          <button id="btn-spd" class="mini-btn ${this.engine.speedMult === 2 ? 'on' : ''}" aria-label="Speed">
            ${this.engine.speedMult}x
          </button>
          <button id="btn-pause" class="mini-btn" aria-label="Pause">⏸</button>
        </div>
      </div>
    `;

    this.floorProgFillEl = this.stageHudEl.querySelector('#floor-prog-fill');
    this.floorBossIconEl = this.stageHudEl.querySelector('#floor-boss-icon');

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
  // ICON-FIRST BOTTOM CRAFT DOCK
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
              return `<span title="${r.name}">${iconImg(r.sprite, r.name, 'sm')}</span>`;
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

        if (!w) {
          const isWeaponTarget = selectedTrayItem?.kind === 'weapon';
          return `
            <button
              class="deck-card empty ${isWeaponTarget ? 'target-glow' : ''} ${isDeckSelected ? 'selected' : ''}"
              data-deck-idx="${idx}"
              aria-label="Slot ${idx + 1}"
            >
              <span>＋</span>
            </button>
          `;
        }

        const def = WEAPONS[w.weaponId];
        const evoReady = this.engine.getReadyEvolution(idx);
        const mergeReady = this.engine.getReadyStarMergeTrayUid(idx);

        // Highlight specific visual match when a tray item is selected
        let targetClass = '';
        if (selectedTrayItem) {
          if (selectedTrayItem.kind === 'core') {
            const matchesEvo = EVOLUTION_RECIPES.some(
              (r) =>
                r.baseWeaponId === w.weaponId &&
                r.requiredCoreId === selectedTrayItem.coreId
            );
            targetClass = matchesEvo ? 'target-evo' : 'target-glow';
          } else {
            const baseRec = EVOLUTION_RECIPES.find((r) => r.resultWeaponId === w.weaponId);
            const matchesMerge =
              w.stars < 5 &&
              (w.weaponId === selectedTrayItem.weaponId ||
                baseRec?.baseWeaponId === selectedTrayItem.weaponId);
            targetClass = matchesMerge ? 'target-merge' : 'target-glow';
          }
        }

        // Pure visual 1-tap action badge: shows actual evolved icon or ⬆★!
        let actionBadge = '';
        if (evoReady) {
          const evoRes = WEAPONS[evoReady.resultWeaponId];
          actionBadge = `<span class="one-tap-badge evo" data-one-tap-evo="${idx}">✨${iconImg(evoRes.sprite, evoRes.name, 'sm')}</span>`;
        } else if (mergeReady) {
          actionBadge = `<span class="one-tap-badge" data-one-tap-merge="${idx}">⬆★</span>`;
        }

        const socketsHtml = Array.from({ length: MAX_SOCKETS }, (_, sIdx) => {
          const cId = w.cores[sIdx];
          if (!cId) return '<span class="socket-empty"></span>';
          return iconImg(MOD_CORES[cId].sprite, MOD_CORES[cId].name, 'sm');
        }).join('');

        return `
          <button
            class="deck-card ${def.isEvolved ? 'mythic' : ''} ${isDeckSelected ? 'selected' : ''} ${targetClass}"
            data-deck-idx="${idx}"
            title="${def.name}"
          >
            ${actionBadge}
            <div class="card-stars">${'★'.repeat(w.stars)}</div>
            ${iconImg(def.sprite, def.name, 'lg')}
            <div class="socket-dots">${socketsHtml}</div>
            <div class="cd-strip">
              <div class="cd-strip-fill" data-cd-slot="${idx}" style="background:${def.color}"></div>
            </div>
          </button>
        `;
      })
      .join('');

    const hintHtml = this.selection
      ? this.buildVisualActionStripHtml(selectedTrayItem)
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
            title="${cDef.name}"
          >
            ${isEvoKey ? '<span class="tray-dot evo">✨</span>' : ''}
            ${iconImg(cDef.sprite, cDef.name, 'md')}
            <span class="tray-glyph" style="color:${cDef.color}">${cDef.glyph}</span>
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
            title="${wDef.name}"
          >
            ${isMergeMat ? '<span class="tray-dot">★</span>' : ''}
            ${iconImg(wDef.sprite, wDef.name, 'md')}
          </button>
        `;
      }
    }).join('');

    this.dockEl.innerHTML = `
      <div class="dock-status-bar">
        <div class="relic-strip">${relicIcons}</div>
        <span class="atk-pill">⚔️ +${totalAtkPct}%</span>
        <button id="btn-salvage-all" class="atk-convert-btn" ${trayCount === 0 ? 'disabled' : ''}>
          🔥 ${trayCount > 0 ? `+${convertGainPct}%` : '0'}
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

  /** Icon-driven contextual bar (appears only when user taps a card/item) */
  private buildVisualActionStripHtml(
    selectedTrayItem: SurvivorEngine['lootTray'][number] | undefined
  ): string {
    if (selectedTrayItem) {
      if (selectedTrayItem.kind === 'core') {
        const cDef = MOD_CORES[selectedTrayItem.coreId];
        const evoMatch = EVOLUTION_RECIPES.find(
          (r) =>
            r.requiredCoreId === selectedTrayItem.coreId &&
            this.engine.deck.some((w) => w && w.weaponId === r.baseWeaponId)
        );
        const evoPreview = evoMatch
          ? `✨${iconImg(WEAPONS[evoMatch.resultWeaponId].sprite, '', 'sm')}`
          : '⬆ ⚔️';
        return `
          <div class="hint-strip">
            <span class="visual-formula">
              ${iconImg(cDef.sprite, cDef.name, 'sm')}
              <strong style="color:${cDef.color}">${cDef.glyph}</strong>
              <span class="arrow">➔</span>
              <span>${evoPreview}</span>
            </span>
            <button class="chip-btn fire" data-salvage-one="${selectedTrayItem.uid}">🔥 +⚔️</button>
          </div>
        `;
      } else {
        const wDef = WEAPONS[selectedTrayItem.weaponId];
        return `
          <div class="hint-strip">
            <span class="visual-formula">
              ${iconImg(wDef.sprite, wDef.name, 'sm')}
              <span class="arrow">➔</span>
              <span>⬆ ＋ / ★</span>
            </span>
            <button class="chip-btn fire" data-salvage-one="${selectedTrayItem.uid}">🔥 +⚔️</button>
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
          return `<button class="chip-btn" data-unsocket-slot="${slot}" data-unsocket-idx="${cIdx}">${iconImg(cDef.sprite, '', 'sm')} ✕</button>`;
        })
        .join('');

      return `
        <div class="hint-strip">
          <span class="visual-formula">
            ${iconImg(def.sprite, def.name, 'sm')}
            <span style="color:var(--gold);">${'★'.repeat(w.stars)}</span>
            <span style="color:var(--muted);">⇄</span>
          </span>
          <div class="unsocket-row">${unsocketBtns}</div>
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
  // VISUAL-FIRST SANCTUARY SHELL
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

  /** Renders pure visual Before -> After formula (or unlocked item icons) for any Skill Node */
  private buildNodeVisualFormulaHtml(nodeId: SkillNodeId, lv: number, maxLv: number): string {
    const next = Math.min(maxLv, lv + 1);
    const arrow = lv < maxLv ? '<span class="arrow">➔</span>' : '';

    switch (nodeId) {
      case 'atk_1':
        return lv < maxLv
          ? `⚔️ +${lv * 14}% ${arrow} <strong>+${next * 14}%</strong>`
          : `⚔️ <strong>+${lv * 14}%</strong>`;
      case 'unlock_blood':
        return `${iconImg(WEAPONS.blood_blade.sprite, '', 'sm')} ＋ ${iconImg(MOD_CORES.core_vamp.sprite, '', 'sm')} 🔓`;
      case 'deck_slot_5':
        return `📦 4 ${arrow} <strong>5</strong>`;
      case 'deck_slot_6':
        return `📦 5 ${arrow} <strong>6</strong>`;
      case 'evo_mastery':
        return lv < maxLv
          ? `✨ +${lv * 25}% ${arrow} <strong>+${next * 25}%</strong>${next >= 2 ? ' ★2' : ''}`
          : `✨ <strong>+${lv * 25}% ★2</strong>`;
      case 'loot_rate':
        return lv < maxLv
          ? `🍀 +${lv * 12}% ${arrow} <strong>+${next * 12}%</strong>`
          : `🍀 <strong>+${lv * 12}%</strong>`;
      case 'starter_pack':
        return lv < maxLv
          ? `🎁 ${lv} ${arrow} <strong>${next}</strong>`
          : `🎁 <strong>${lv}</strong>`;
      case 'mimic_hunter':
        return lv < maxLv
          ? `💰👑 +${lv * 30}% ${arrow} <strong>+${next * 30}%</strong>`
          : `💰👑 <strong>+${lv * 30}%</strong>`;
      case 'convert_boost':
        return lv < maxLv
          ? `🔥 +${lv * 35}% ${arrow} <strong>+${next * 35}%</strong>`
          : `🔥 <strong>+${lv * 35}%</strong>`;
      case 'boss_bounty':
        return lv < maxLv
          ? `👑🎁 ${3 + lv * 2} ${arrow} <strong>${3 + next * 2}</strong>`
          : `👑🎁 <strong>${3 + lv * 2}</strong>`;
      case 'haste_1':
        return lv < maxLv
          ? `⏩ -${lv * 6}% ${arrow} <strong>-${next * 6}%</strong>`
          : `⏩ <strong>-${lv * 6}%</strong>`;
      case 'unlock_thunder':
        return `${iconImg(WEAPONS.thunder_lance.sprite, '', 'sm')} ＋ ${iconImg(MOD_CORES.core_giant.sprite, '', 'sm')} 🔓`;
      case 'unlock_arcane':
        return `${iconImg(WEAPONS.arcane_tome.sprite, '', 'sm')} 🔓`;
      case 'chain_amp':
        return lv < maxLv
          ? `🔗 +${lv * 35}% ${arrow} <strong>+${next * 35}%</strong>`
          : `🔗 <strong>+${lv * 35}%</strong>`;
      case 'overdrive':
        return lv < maxLv
          ? `👟 +${lv * 14}% ${arrow} <strong>+${next * 14}%</strong>`
          : `👟 <strong>+${lv * 14}%</strong>`;
      case 'vit_1':
        return lv < maxLv
          ? `❤️ ${140 + lv * 30} ${arrow} <strong>${140 + next * 30}</strong>`
          : `❤️ <strong>${140 + lv * 30}</strong>`;
      case 'unlock_barrier':
        return `${iconImg(MOD_CORES.core_barrier.sprite, '', 'sm')} 🔓`;
      case 'regen_shield':
        return lv < maxLv
          ? `🛡️ ${lv * 25} ${arrow} <strong>${next * 25}</strong> · 💚`
          : `🛡️ <strong>${lv * 25}</strong> · 💚`;
      case 'phoenix_revive':
        return `💀 ➔ 🔥 <strong>❤️ 60%</strong>`;
      default:
        return '✨';
    }
  }

  private renderSanctuaryOverlay(): void {
    const meta = this.engine.meta;
    const anyAffordable = this.hasAffordableInBranch();
    const starter = WEAPONS[meta.dropDeck.weapons[0]];

    const tabBodyHtml =
      this.sanctuaryTab === 'tree'
        ? this.buildSkillTreeTabHtml()
        : this.buildDropDeckTabHtml();

    const guideModal = this.showGuideModal ? this.buildGuideSheetHtml() : '';

    this.overlayEl.innerHTML = `
      <div class="sanctuary-page">
        <header class="sanct-topbar">
          <div class="sanct-brand">⚔️ RELIC</div>
          <div class="sanct-stats">
            <span class="stat-chip">👑 F${meta.bestFloor}</span>
            <span class="stat-chip shards">💎 ${meta.soulShards}</span>
            <button id="btn-open-guide" class="icon-btn" aria-label="Recipes">📖</button>
            <button id="btn-sanct-mute" class="icon-btn" aria-label="Audio">${sfx.muted ? '🔇' : '🔊'}</button>
          </div>
        </header>

        <nav class="sanct-tabs" role="tablist">
          <button
            class="sanct-tab ${this.sanctuaryTab === 'tree' ? 'active' : ''}"
            data-sanct-tab="tree"
            role="tab"
          >
            🌳 強化
            ${anyAffordable ? '<span class="notif-dot"></span>' : ''}
          </button>
          <button
            class="sanct-tab ${this.sanctuaryTab === 'deck' ? 'active' : ''}"
            data-sanct-tab="deck"
            role="tab"
          >
            🃏 デッキ
          </button>
        </nav>

        <main class="sanct-body">
          ${tabBodyHtml}
        </main>

        <footer class="sanct-footer">
          <button id="btn-depart" class="btn-start-big">
            ${starter ? `<span class="depart-icons">${iconImg(starter.sprite, starter.name)}</span>` : ''}
            <span>▶ PLAY</span>
          </button>
        </footer>
      </div>
      ${guideModal}
    `;

    this.bindSanctuaryEvents();
  }

  private buildSkillTreeTabHtml(): string {
    const meta = this.engine.meta;

    const branchBarHtml = BRANCH_TABS.map((b) => {
      const hasAff = this.hasAffordableInBranch(b.id);
      return `
        <button
          class="branch-pill ${this.activeBranch === b.id ? 'active' : ''}"
          style="--branch-color:${b.color};"
          data-branch-tab="${b.id}"
        >
          <span class="branch-icon">${b.icon}</span>
          ${hasAff ? '<span class="notif-dot sm"></span>' : ''}
        </button>
      `;
    }).join('');

    const branchNodes = SKILL_NODES.filter((n) => n.branch === this.activeBranch);
    const branchIds = new Set(branchNodes.map((n) => n.id));
    if (!branchIds.has(this.selectedNodeId) && branchNodes.length > 0) {
      this.selectedNodeId = branchNodes[0].id;
    }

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
            : 'rgba(148, 163, 184, 0.24)';
        const dash = unlocked ? '' : 'stroke-dasharray="2.5 2"';

        return `<line x1="${pPos.x}" y1="${pPos.y}" x2="${cPos.x}" y2="${cPos.y}" stroke="${stroke}" stroke-width="${unlocked ? 1.5 : 0.9}" ${dash} stroke-linecap="round" />`;
      })
      .join('');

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

        return `
          <button
            class="tree-node-wrap ${stateClass} ${affordable ? 'affordable' : ''} ${isSelected ? 'selected' : ''}"
            style="left:${pos.x}%;top:${pos.y}%;--node-color:${n.color};"
            data-node-id="${n.id}"
            title="${n.name}"
          >
            <span class="tree-node-circle">
              ${iconImg(n.sprite, n.name, 'md')}
              <span class="node-lv-pill">${lvTag}</span>
            </span>
            <span class="tree-node-tag">${NODE_VISUAL_TAG[n.id] ?? ''}</span>
          </button>
        `;
      })
      .join('');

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
        ? `<button class="btn-buy affordable" data-jump-deck="1">🃏 ➔</button>`
        : `<button class="btn-buy" disabled>👑</button>`;
    } else if (!selReachable && parentDef) {
      actionBtnHtml = `<button class="btn-buy" data-select-parent="${parentDef.id}">🔒 ${iconImg(parentDef.sprite, '', 'sm')}</button>`;
    } else {
      actionBtnHtml = `
        <button
          class="btn-buy ${selAffordable ? 'affordable' : ''}"
          data-upgrade-node="${selDef.id}"
          ${!selAffordable ? 'disabled' : ''}
        >
          ⬆ 💎${selCost}
        </button>
      `;
    }

    const formulaHtml = this.buildNodeVisualFormulaHtml(selDef.id, selLv, selDef.maxLevel);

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
            <div class="inspector-formula">${formulaHtml}</div>
            <div class="inspector-dots">
              ${Array.from(
                { length: selDef.maxLevel },
                (_, i) => `<span class="lv-pip ${i < selLv ? 'on' : ''}"></span>`
              ).join('')}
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
        <button class="preset-chip" data-preset-id="${p.id}" title="${p.name}">
          ${PRESET_ICONS[p.id] ?? '⚔️'}
        </button>
      `
    ).join('');

    // Pure visual recipe chips: [WeaponIcon] + [CoreIcon] -> [MythicIcon]!
    const evoRecipesHtml =
      activeEvos.length > 0
        ? activeEvos
            .map((r) => {
              const base = WEAPONS[r.baseWeaponId];
              const core = MOD_CORES[r.requiredCoreId];
              const res = WEAPONS[r.resultWeaponId];
              return `
                <span class="evo-pair-pill" title="${r.title}">
                  ${iconImg(base.sprite, base.name, 'sm')}+${iconImg(core.sprite, core.name, 'sm')}➔${iconImg(res.sprite, res.name, 'sm')}
                </span>
              `;
            })
            .join('')
        : '<span class="evo-none">—</span>';

    const weaponTilesHtml = BASE_WEAPON_IDS.map((wId) => {
      const def = WEAPONS[wId];
      const unlocked = isWeaponUnlocked(wId, meta.nodes);
      const deckIdx = deck.weapons.indexOf(wId);
      const selected = deckIdx !== -1;

      let corner = '';
      if (!unlocked) corner = '<span class="tile-tag lock">🔒</span>';
      else if (deckIdx === 0) corner = '<span class="tile-tag starter">⭐</span>';

      const dataAttr = unlocked
        ? `data-toggle-weapon="${wId}"`
        : `data-goto-node="${def.unlockNodeId ?? 'atk_1'}"`;

      return `
        <button
          class="deck-tile ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}"
          ${dataAttr}
          title="${def.name}"
        >
          ${corner}
          ${iconImg(def.sprite, def.name, 'lg')}
        </button>
      `;
    }).join('');

    const coreTilesHtml = ALL_CORE_IDS.map((cId) => {
      const def = MOD_CORES[cId];
      const unlocked = isCoreUnlocked(cId, meta.nodes);
      const selected = deck.cores.includes(cId);

      const corner = !unlocked
        ? '<span class="tile-tag lock">🔒</span>'
        : `<span class="tile-glyph" style="color:${def.color}">${def.glyph}</span>`;

      const dataAttr = unlocked
        ? `data-toggle-core="${cId}"`
        : `data-goto-node="${def.unlockNodeId ?? 'atk_1'}"`;

      return `
        <button
          class="deck-tile ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}"
          ${dataAttr}
          title="${def.name}"
        >
          ${corner}
          ${iconImg(def.sprite, def.name, 'lg')}
        </button>
      `;
    }).join('');

    return `
      <div class="deck-clean-wrap">
        <div class="deck-top-row">
          <div class="evo-strip-list">✨ ${evoRecipesHtml}</div>
          <div class="preset-chips">${presetsHtml}</div>
        </div>

        <div class="pool-head">
          <span>⚔️</span>
          <span class="pool-count">${deck.weapons.length} / ${MAX_DECK_WEAPONS}</span>
        </div>
        <div class="tile-grid">${weaponTilesHtml}</div>

        <div class="pool-head">
          <span>💎</span>
          <span class="pool-count">${deck.cores.length} / ${MAX_DECK_CORES}</span>
        </div>
        <div class="tile-grid">${coreTilesHtml}</div>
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
          this.engine.applyDropDeckPreset(preset.deck);
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-toggle-weapon]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const wId = el.getAttribute('data-toggle-weapon') as WeaponId;
        this.engine.toggleDropDeckWeapon(wId);
      });
    });

    this.overlayEl.querySelectorAll('[data-toggle-core]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        const cId = el.getAttribute('data-toggle-core') as ModCoreId;
        this.engine.toggleDropDeckCore(cId);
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
          <div class="sheet-box" style="max-width:300px;text-align:center;">
            <h2 style="margin:0 0 12px;font-size:20px;color:var(--gold);">⏸</h2>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <button id="btn-resume" class="btn-start-big">▶</button>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <button id="btn-pause-guide" class="mini-btn" style="padding:11px;font-size:16px;">📖</button>
                <button id="btn-pause-mute" class="mini-btn" style="padding:11px;font-size:16px;">${sfx.muted ? '🔇' : '🔊'}</button>
              </div>
              <button id="btn-retreat" class="mini-btn" style="padding:10px;color:#fda4af;">🏠 ➔</button>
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
          <div class="sheet-box" style="max-width:360px;text-align:center;">
            <div style="font-size:28px;margin-bottom:10px;">
              ${beatLast ? '👑✨' : '⚔️'}
            </div>

            <div class="record-row">
              <div class="record-cell">
                <div class="record-label">🏰</div>
                <div class="record-val" style="color:var(--gold);">F${this.engine.floor}</div>
              </div>
              <div class="record-cell">
                <div class="record-label">💀</div>
                <div class="record-val">${this.engine.kills}</div>
              </div>
              <div class="record-cell">
                <div class="record-label">💎</div>
                <div class="record-val" style="color:#d946ef;">+${this.engine.earnedShards}</div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
              <button id="btn-to-sanct" class="btn-start-big">🌳 💎 ${this.engine.meta.soulShards}</button>
              <button id="btn-retry-now" class="mini-btn" style="padding:11px;font-size:15px;">🔄 ▶</button>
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

  /** Pure visual Mythic Evolution chart: [Weapon] + [Core] -> ✨ [Mythic] */
  private buildGuideSheetHtml(): string {
    const rows = EVOLUTION_RECIPES.map((r) => {
      const base = WEAPONS[r.baseWeaponId];
      const core = MOD_CORES[r.requiredCoreId];
      const res = WEAPONS[r.resultWeaponId];
      const found = this.engine.meta.discoveredWeapons.includes(r.resultWeaponId);
      return `
        <div class="guide-row ${found ? 'found' : ''}">
          ${iconImg(base.sprite, base.name, 'md')}
          <span class="guide-op">＋</span>
          <span class="guide-core-wrap">
            ${iconImg(core.sprite, core.name, 'md')}
            <span class="guide-glyph" style="color:${core.color}">${core.glyph}</span>
          </span>
          <span class="guide-op">➔</span>
          <span class="guide-res-wrap">
            ✨ ${iconImg(res.sprite, res.name, 'lg')}
          </span>
        </div>
      `;
    }).join('');

    return `
      <div class="overlay-screen" style="z-index:50;">
        <div class="sheet-box" style="max-width:340px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <span style="font-size:16px;font-weight:900;color:var(--gold);">📖 ✨</span>
            <button id="btn-close-guide" class="mini-btn">✕</button>
          </div>
          <div class="guide-grid">${rows}</div>
        </div>
      </div>
    `;
  }
}
