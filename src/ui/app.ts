import { sfx } from '../game/audio';
import {
  EVOLUTION_RECIPES,
  FLOOR_BIOMES,
  MOD_CORES,
  RELICS,
  SANCTUARY_UPGRADES,
  WEAPONS,
} from '../game/catalog';
import { MAX_SOCKETS, MAX_TRAY, type SurvivorEngine } from '../game/engine';
import type { ArenaRenderer } from '../game/renderer';
import { getUpgradeCost } from '../game/storage';
import type { SanctuaryUpgradeId } from '../game/types';

type DockSelection =
  | { type: 'deck'; slot: number }
  | { type: 'tray'; uid: string }
  | null;

function iconImg(src: string, alt: string, size: '' | 'sm' | 'lg' = ''): string {
  const cls = size ? `pixel-icon ${size}` : 'pixel-icon';
  return `<img class="${cls}" src="${src}" alt="${alt}" />`;
}

export class GameAppUI {
  private selection: DockSelection = null;
  private showGuideModal = false;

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
        this.floorStatusEl.textContent = '👑 階層BOSS戦!';
      } else {
        const pct = Math.min(
          100,
          (this.engine.floorKills / this.engine.floorTargetKills) * 100
        );
        this.floorProgFillEl.style.width = `${pct}%`;
        this.floorStatusEl.textContent = `BOSSまで ${Math.max(0, this.engine.floorTargetKills - this.engine.floorKills)}体`;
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
    // Clean up stale selection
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

  private renderStageHud(): void {
    const biome = FLOOR_BIOMES[(this.engine.floor - 1) % FLOOR_BIOMES.length];
    const lastStr =
      this.engine.prevLastFloor > 0
        ? `🚩前回 F-${this.engine.prevLastFloor}${this.engine.passedLastRecord ? '✓' : ''} · `
        : '';
    const bestFloor = Math.max(this.engine.prevBestFloor, this.engine.floor);

    this.stageHudEl.innerHTML = `
      <div class="stage-top-bar">
        <div class="hud-glass">
          <div class="floor-title">
            <span>FLOOR ${this.engine.floor}</span>
            <span style="font-size:11px;color:#cbd5e1;font-weight:700;">${biome.name}</span>
          </div>
          <div class="floor-bar-track">
            <div id="floor-prog-fill" class="floor-bar-fill"></div>
          </div>
          <div class="record-mini">
            <span id="floor-status-text">BOSSまで ${this.engine.floorTargetKills}体</span>
            | ${lastStr}👑最高 F-${bestFloor}
          </div>
        </div>

        <div class="stage-btns">
          <button id="btn-auto-ai" class="mini-btn ${this.engine.autoMoveEnabled ? 'on' : ''}">
            🤖オート移動:${this.engine.autoMoveEnabled ? 'ON' : 'OFF'}
          </button>
          <button id="btn-spd" class="mini-btn ${this.engine.speedMult === 2 ? 'on' : ''}">
            ⚡${this.engine.speedMult}x
          </button>
          <button id="btn-guide" class="mini-btn" title="進化レシピ">📖</button>
          <button id="btn-mute" class="mini-btn">${sfx.muted ? '🔇' : '🔊'}</button>
          <button id="btn-pause" class="mini-btn">⏸</button>
        </div>
      </div>

      <div class="stage-bottom-hint">
        ${this.engine.autoMoveEnabled ? '🤖AI自動回避＆回収中（画面ドラッグでいつでも手動操作）' : '👆画面ドラッグで移動'}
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
    this.stageHudEl.querySelector('#btn-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      if (this.engine.phase === 'combat') this.engine.phase = 'paused';
      this.syncUI();
    });
    this.stageHudEl.querySelector('#btn-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.renderStageHud();
    });
    this.stageHudEl.querySelector('#btn-pause')?.addEventListener('click', () => {
      this.engine.togglePause();
    });
  }

  private renderCraftDock(): void {
    const selUid = this.selection?.type === 'tray' ? this.selection.uid : null;
    const selectedTrayItem = selUid
      ? this.engine.lootTray.find((t) => t.uid === selUid)
      : undefined;

    // 1. Relics & One-Tap Bulk Convert Bar
    const relicIcons =
      this.engine.relics.size === 0
        ? '<span style="color:var(--muted);">👑秘宝: ボスや強敵からドロップ</span>'
        : Array.from(this.engine.relics)
            .map((rId) => {
              const r = RELICS[rId];
              return `<span title="${r.name}: ${r.desc}">${iconImg(r.sprite, r.name, 'sm')}</span>`;
            })
            .join('');

    const totalAtkPct = Math.round(
      (this.engine.forgeAtkBonus +
        this.engine.chaliceBonus +
        (this.engine.meta.upgrades.attack_power ?? 0) * 0.15) *
        100
    );
    const trayCount = this.engine.lootTray.length;
    const convertGainPct = Math.round(
      trayCount * 4 * (this.engine.relics.has('greed_crown') ? 1.5 : 1)
    );

    // 2. Equipped Deck Row (4..6 slots)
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
            >
              <span>空き#${idx + 1}</span>
            </button>
          `;
        }

        const def = WEAPONS[w.weaponId];
        const evoReady = this.engine.getReadyEvolution(idx);
        const mergeReady = this.engine.getReadyStarMergeTrayUid(idx);

        let actionBadge = '';
        if (evoReady) {
          actionBadge = `<span class="one-tap-badge evo" data-one-tap-evo="${idx}">✨進化!</span>`;
        } else if (mergeReady) {
          actionBadge = `<span class="one-tap-badge" data-one-tap-merge="${idx}">⬆️★合体!</span>`;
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

    // 3. Compact 1-Line Hint & Quick Action Strip
    const hintHtml = this.buildCompactHintStripHtml(selectedTrayItem);

    // 4. 10-Slot Loot Tray Grid
    const trayHtml = Array.from({ length: MAX_TRAY }, (_, idx) => {
      const item = this.engine.lootTray[idx];
      if (!item) {
        return `<div class="tray-slot empty"><span style="font-size:9px;">DROP</span></div>`;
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
            ${isEvoKey ? '<span class="tray-tag evo">✨進化核</span>' : ''}
            ${iconImg(cDef.sprite, cDef.name)}
            <span class="tray-label" style="color:${cDef.color}">${cDef.shortName}コア</span>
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
            ${isMergeMat ? '<span class="tray-tag">★合体材</span>' : ''}
            ${iconImg(wDef.sprite, wDef.name)}
            <span class="tray-label" style="color:${wDef.color}">${wDef.name}</span>
          </button>
        `;
      }
    }).join('');

    this.dockEl.innerHTML = `
      <div class="dock-status-bar">
        <div class="relic-strip">${relicIcons}</div>
        <span style="color:#4ade80;font-weight:900;white-space:nowrap;">ATK +${totalAtkPct}%</span>
        <button id="btn-salvage-all" class="atk-convert-btn" ${trayCount === 0 ? 'disabled' : ''}>
          🔥トレイ一括変換 (${trayCount > 0 ? `+${convertGainPct}%ATK` : '空'})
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
            <span class="hint-text">💎<strong>${cDef.name}</strong>: ${cDef.shortDesc} ➔ <strong>上の武器をタップして装着</strong></span>
            <button class="chip-btn" data-salvage-one="${selectedTrayItem.uid}">🔥変換</button>
          </div>
        `;
      } else {
        const wDef = WEAPONS[selectedTrayItem.weaponId];
        return `
          <div class="hint-strip">
            <span class="hint-text">⚔️<strong>${wDef.name}</strong>: ${wDef.shortDesc} ➔ <strong>上の枠をタップで装備/入替</strong></span>
            <button class="chip-btn" data-salvage-one="${selectedTrayItem.uid}">🔥変換</button>
          </div>
        `;
      }
    }

    if (this.selection?.type === 'deck') {
      const slot = this.selection.slot;
      const w = this.engine.deck[slot];
      if (!w) {
        return `
          <div class="hint-strip">
            <span class="hint-text">空き枠 #${slot + 1} — 下のトレイの武器をタップして装備できます</span>
          </div>
        `;
      }
      const def = WEAPONS[w.weaponId];
      const unsocketBtns = w.cores
        .map((cId, cIdx) => {
          const cDef = MOD_CORES[cId];
          return `<button class="chip-btn" data-unsocket-slot="${slot}" data-unsocket-idx="${cIdx}">${cDef.shortName}✕</button>`;
        })
        .join('');

      return `
        <div class="hint-strip">
          <span class="hint-text" title="${def.chainDesc}">
            <strong>${def.name} ★${w.stars}</strong>: ${def.chainDesc}（他枠タップで順番入替）
          </span>
          ${unsocketBtns}
        </div>
      `;
    }

    return `
      <div class="hint-strip">
        <span class="hint-text" style="color:var(--muted);">
          💡 下のドロップ品をタップ➔上の武器へ装着！光る「✨進化!」「⬆️★合体!」は1タップで即時発動！
        </span>
      </div>
    `;
  }

  private bindDockEvents(): void {
    // 1-tap instant Evolution badge!
    this.dockEl.querySelectorAll('[data-one-tap-evo]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const slot = Number(el.getAttribute('data-one-tap-evo'));
        this.selection = { type: 'deck', slot };
        this.engine.evolveSlot(slot);
      });
    });

    // 1-tap instant Star-Merge badge!
    this.dockEl.querySelectorAll('[data-one-tap-merge]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const slot = Number(el.getAttribute('data-one-tap-merge'));
        this.selection = { type: 'deck', slot };
        this.engine.starMergeSlot(slot);
      });
    });

    // Deck slot tap: attach selected tray item OR swap/select deck slot!
    this.dockEl.querySelectorAll('[data-deck-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = Number(el.getAttribute('data-deck-idx'));

        if (this.selection?.type === 'tray') {
          const uid = this.selection.uid;
          const tItem = this.engine.lootTray.find((t) => t.uid === uid);
          if (tItem?.kind === 'core') {
            if (this.engine.socketCoreFromTray(uid, slot)) {
              this.selection = { type: 'deck', slot };
              this.renderCraftDock();
            }
          } else if (tItem?.kind === 'weapon') {
            if (this.engine.equipWeaponFromTray(uid, slot)) {
              this.selection = { type: 'deck', slot };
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
            this.selection = { type: 'deck', slot };
          }
          this.renderCraftDock();
          return;
        }

        this.selection = { type: 'deck', slot };
        this.renderCraftDock();
      });
    });

    // Tray slot tap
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

    // Unsocket chip buttons
    this.dockEl.querySelectorAll('[data-unsocket-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = Number(el.getAttribute('data-unsocket-slot'));
        const cIdx = Number(el.getAttribute('data-unsocket-idx'));
        this.engine.unsocketCore(slot, cIdx);
      });
    });

    // Salvage single tray item
    this.dockEl.querySelectorAll('[data-salvage-one]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.getAttribute('data-salvage-one')!;
        this.selection = null;
        this.engine.salvageSingleTrayItem(uid);
      });
    });

    // Bulk salvage all tray items
    this.dockEl.querySelector('#btn-salvage-all')?.addEventListener('click', () => {
      this.selection = null;
      this.engine.salvageAllTray();
    });
  }

  private renderSanctuaryOverlay(): void {
    const meta = this.engine.meta;

    const upgHtml = SANCTUARY_UPGRADES.map((u) => {
      const lv = meta.upgrades[u.id] ?? 0;
      const isMax = lv >= u.maxLevel;
      const cost = getUpgradeCost(u.id, lv);
      const canAfford = !isMax && meta.soulShards >= cost;

      return `
        <div class="upg-item">
          <div style="display:flex;align-items:center;gap:9px;">
            ${iconImg(u.sprite, u.name)}
            <div>
              <div style="font-size:13px;font-weight:900;">
                ${u.name} <span style="color:var(--cyan);font-size:11px;">Lv.${lv}/${u.maxLevel}</span>
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:2px;line-height:1.3;">
                ${u.desc(lv)}
              </div>
            </div>
          </div>
          <button
            class="btn-buy ${canAfford ? 'affordable' : ''}"
            data-upg="${u.id}"
            ${!canAfford ? 'disabled' : ''}
          >
            ${isMax ? 'MAX' : `💎 ${cost}`}
          </button>
        </div>
      `;
    }).join('');

    const guideModal = this.showGuideModal ? this.buildGuideSheetHtml() : '';

    this.overlayEl.innerHTML = `
      <div class="overlay-screen">
        <div class="sheet-box">
          <div style="text-align:center;padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:12px;">
            <div class="logo-text">⚔️ RELIC SURVIVOR</div>
            <div style="font-size:11.5px;color:var(--muted);margin-top:3px;">
              オート移動AI × 無限階層ハクスラドロップ × リアルタイム3ソケット合体無双
            </div>

            <div class="title-diorama" aria-hidden="true">
              <div class="diorama-sprite diorama-hero" style="background-image:url('./assets/chars/hero.png')"></div>
              <span style="font-size:14px;font-weight:900;color:var(--gold);padding-bottom:14px;">⚡VS⚡</span>
              <div class="diorama-sprite diorama-slime" style="background-image:url('./assets/monsters/slime.png')"></div>
              <div class="diorama-sprite diorama-dragon" style="background-image:url('./assets/monsters/dragon.png')"></div>
            </div>

            <div class="record-row">
              <div class="record-cell">
                <div style="font-size:10px;color:var(--muted);">🚩 前回到達</div>
                <div style="font-size:17px;font-weight:900;color:var(--cyan);margin-top:2px;">FLOOR ${meta.lastFloor}</div>
              </div>
              <div class="record-cell">
                <div style="font-size:10px;color:var(--muted);">👑 最高到達</div>
                <div style="font-size:17px;font-weight:900;color:var(--gold);margin-top:2px;">FLOOR ${meta.bestFloor}</div>
              </div>
              <div class="record-cell">
                <div style="font-size:10px;color:var(--muted);">💎 ソウル結晶</div>
                <div style="font-size:17px;font-weight:900;color:#d946ef;margin-top:2px;">${meta.soulShards}</div>
              </div>
            </div>

            <button id="btn-depart" class="btn-start-big">⚔️ 階層遠征へ出撃する</button>

            <div style="display:flex;justify-content:center;gap:8px;margin-top:9px;">
              <button id="btn-open-guide" class="mini-btn">📖 神話進化レシピ (${meta.discoveredWeapons.length}/${Object.keys(WEAPONS).length})</button>
              <button id="btn-sanct-mute" class="mini-btn">${sfx.muted ? '🔇 消音中' : '🔊 効果音ON'}</button>
            </div>
          </div>

          <div style="font-size:12px;font-weight:800;color:var(--muted);margin-bottom:7px;">
            🏛️ 遺物聖堂（永続強化・初期ドロップ増加）
          </div>
          <div class="upg-grid">${upgHtml}</div>
        </div>
      </div>
      ${guideModal}
    `;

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
    this.overlayEl.querySelectorAll('[data-upg]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-upg') as SanctuaryUpgradeId;
        this.engine.buySanctuaryUpgrade(id);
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
          <div class="sheet-box" style="max-width:400px;text-align:center;">
            <h2 style="margin:0 0 14px;color:var(--gold);">⏸ 一時停止中</h2>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <button id="btn-resume" class="btn-start-big">▶ 戦闘を再開する</button>
              <button id="btn-retreat" class="mini-btn" style="padding:11px;">🏳️ 帰還してソウル結晶を持ち帰る</button>
            </div>
          </div>
        </div>
      `;
      this.overlayEl.querySelector('#btn-resume')?.addEventListener('click', () => {
        this.engine.togglePause();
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
          <div class="sheet-box" style="max-width:500px;text-align:center;">
            <h2 style="margin:0;font-size:23px;color:${beatLast ? '#facc15' : '#38bdf8'};">
              ${beatLast ? '🎉 前回到達階層を突破！！' : '⚔️ 遠征帰還'}
            </h2>
            <p style="font-size:12px;color:var(--muted);margin:6px 0 12px;">
              ソウル結晶💎で聖堂を強化し、次の挑戦でさらに深層を目指しましょう！
            </p>

            <div class="record-row">
              <div class="record-cell">
                <div style="font-size:10px;color:var(--muted);">今回到達</div>
                <div style="font-size:17px;font-weight:900;color:var(--gold);margin-top:2px;">FLOOR ${this.engine.floor}</div>
              </div>
              <div class="record-cell">
                <div style="font-size:10px;color:var(--muted);">総撃破数</div>
                <div style="font-size:17px;font-weight:900;margin-top:2px;">${this.engine.kills}体</div>
              </div>
              <div class="record-cell">
                <div style="font-size:10px;color:var(--muted);">獲得結晶</div>
                <div style="font-size:17px;font-weight:900;color:#d946ef;margin-top:2px;">+${this.engine.earnedShards}💎</div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
              <button id="btn-to-sanct" class="btn-start-big">🏛️ 遺物聖堂で永続強化する (所持 ${this.engine.meta.soulShards}💎)</button>
              <button id="btn-retry-now" class="mini-btn" style="padding:11px;">🔄 すぐもう一度出撃する</button>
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
        <div style="background:var(--card-bg);border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-bottom:6px;">
          <div style="font-size:12.5px;font-weight:900;color:${found ? '#fde047' : '#f8fafc'};display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${iconImg(base.sprite, base.name, 'sm')} ${base.name} ＋ ${iconImg(core.sprite, core.name, 'sm')} ${core.name} ➔ ✨ ${iconImg(res.sprite, res.name)} ${res.name}
          </div>
          <div style="font-size:11px;color:var(--muted);margin-top:2px;">${res.shortDesc}</div>
        </div>
      `;
    }).join('');

    return `
      <div class="overlay-screen" style="z-index:50;">
        <div class="sheet-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3 style="margin:0;color:var(--gold);">📖 神話合体進化レシピ＆操作</h3>
            <button id="btn-close-guide" class="mini-btn">閉じる ✕</button>
          </div>
          <p style="font-size:11.5px;color:#cbd5e1;margin:0 0 10px;line-height:1.45;">
            ・<strong>同じ武器</strong>を拾うと武器枠に <strong>[⬆️★合体!]</strong> が出現（最大★5で超強化）！<br/>
            ・下のペアが揃うと武器枠に <strong>[✨進化!]</strong> が出現し、1タップで神話武器へ合体進化します（進化後もコア3枠装着可）！
          </p>
          ${rows}
          <div style="margin-top:10px;padding-top:7px;border-top:1px solid var(--border);font-size:10.5px;color:var(--muted);">
            🎨 Assets: Superpowers RPG Battle System Pack by Pixel-boy / Sparklin Labs (CC0 1.0)
          </div>
        </div>
      </div>
    `;
  }
}
