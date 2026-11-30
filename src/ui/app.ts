import { sfx } from '../game/audio';
import {
  EVOLUTION_RECIPES,
  MOD_CORES,
  RELICS,
  SANCTUARY_UPGRADES,
  WEAPONS,
} from '../game/catalog';
import type { SurvivorEngine } from '../game/engine';
import { formatTimeMMSS, getUpgradeCost } from '../game/storage';
import type { DraftOption, GamePhase, SanctuaryUpgradeId } from '../game/types';

function iconImg(src: string, alt: string, size: '' | 'sm' | 'lg' = ''): string {
  const cls = size ? `pixel-icon ${size}` : 'pixel-icon';
  return `<img class="${cls}" src="${src}" alt="${alt}" />`;
}

export class SurvivorUI {
  private showGuideModal = false;
  private swapSelectedIdx: number | null = null;
  private lastPhase: GamePhase | null = null;
  private lastDeckKey = '';

  // Cached DOM refs for 60fps HUD updates
  private xpFillEl: HTMLElement | null = null;
  private hpFillEl: HTMLElement | null = null;
  private hpTextEl: HTMLElement | null = null;
  private timerEl: HTMLElement | null = null;
  private waveSubEl: HTMLElement | null = null;
  private dashBtnEl: HTMLElement | null = null;
  private cdFillEls: Array<HTMLElement | null> = [];
  private weaponTileEls: Array<HTMLElement | null> = [];

  constructor(
    private root: HTMLElement,
    private engine: SurvivorEngine,
    private canvas: HTMLCanvasElement
  ) {
    this.engine.onStateChange = () => this.syncUI();
    this.bindControls();
    this.syncUI();
  }

  private bindControls(): void {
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
        return;
      }

      if (this.engine.phase === 'combat' && e.code === 'Space') {
        e.preventDefault();
        this.engine.triggerDash();
      } else if (this.engine.phase === 'draft' && e.code.startsWith('Digit')) {
        const idx = Number(e.code.replace('Digit', '')) - 1;
        const opt = this.engine.draftOptions[idx];
        if (opt) this.engine.selectDraftOption(opt.uid);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.engine.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.engine.keys.clear();
      this.engine.clearTransientInputs();
    });

    // Multi-touch safe relative floating thumbstick on canvas
    let activePointerId: number | null = null;
    let originX = 0;
    let originY = 0;

    this.canvas.addEventListener('pointerdown', (e) => {
      sfx.unlock();
      if (this.engine.phase !== 'combat' || activePointerId !== null) return;
      activePointerId = e.pointerId;
      originX = e.clientX;
      originY = e.clientY;
      this.engine.joystickVisual = {
        originX,
        originY,
        curX: originX,
        curY: originY,
      };
      this.engine.joystickVector = null;
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointerId || this.engine.phase !== 'combat') return;
      const dx = e.clientX - originX;
      const dy = e.clientY - originY;
      const dist = Math.hypot(dx, dy);
      this.engine.joystickVisual = {
        originX,
        originY,
        curX: e.clientX,
        curY: e.clientY,
      };
      if (dist > 8) {
        this.engine.joystickVector = { x: dx / dist, y: dy / dist };
      } else {
        this.engine.joystickVector = null;
      }
    });

    const endPointer = (e: PointerEvent) => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      this.engine.clearTransientInputs();
    };

    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
  }

  public tickFrame(): void {
    if (this.engine.phase !== 'combat') return;

    if (this.xpFillEl) {
      const pct = Math.min(100, (this.engine.xp / this.engine.xpToNext) * 100);
      this.xpFillEl.style.width = `${pct}%`;
    }

    if (this.hpFillEl && this.hpTextEl) {
      const pct = Math.max(0, (this.engine.hp / this.engine.maxHp) * 100);
      this.hpFillEl.style.width = `${pct}%`;
      const shStr = this.engine.shield > 0 ? ` +🛡️${Math.ceil(this.engine.shield)}` : '';
      this.hpTextEl.textContent = `Lv.${this.engine.level}  HP ${Math.ceil(this.engine.hp)}/${this.engine.maxHp}${shStr}`;
    }

    if (this.timerEl && this.waveSubEl) {
      this.timerEl.textContent = formatTimeMMSS(this.engine.elapsedSec);
      this.waveSubEl.textContent = `WAVE ${this.engine.getWaveNumber()} | 💀${this.engine.kills}`;
    }

    if (this.dashBtnEl) {
      if (this.engine.dashCooldown > 0) {
        this.dashBtnEl.classList.add('cooling');
        this.dashBtnEl.textContent = `💨 ${this.engine.dashCooldown.toFixed(1)}s`;
      } else {
        this.dashBtnEl.classList.remove('cooling');
        this.dashBtnEl.textContent = '💨 ダッシュ';
      }
    }

    for (let i = 0; i < this.engine.deck.length; i++) {
      const w = this.engine.deck[i];
      const fill = this.cdFillEls[i];
      const tile = this.weaponTileEls[i];
      if (fill) {
        const pct = Math.max(0, Math.min(100, ((w.cdTotal - w.cdRemaining) / w.cdTotal) * 100));
        fill.style.width = `${pct}%`;
      }
      if (tile) {
        if (w.flashTimer > 0) tile.classList.add('firing');
        else tile.classList.remove('firing');
      }
    }
  }

  public syncUI(): void {
    const phase = this.engine.phase;
    const deckKey = `${phase}:${this.showGuideModal}:${this.swapSelectedIdx ?? -1}:${this.engine.deck.map((d) => `${d.weaponId}_${d.stars}_${d.cores.join(',')}`).join('|')}:${this.engine.relics.size}`;

    if (this.lastPhase === phase && this.lastDeckKey === deckKey && phase === 'combat') {
      return;
    }

    this.lastPhase = phase;
    this.lastDeckKey = deckKey;

    if (phase === 'sanctuary') {
      this.renderSanctuary();
      return;
    }

    const hudHtml = this.buildCombatHudHtml();
    let modalHtml = '';

    if (this.showGuideModal) {
      modalHtml = this.buildGuideModalHtml();
    } else if (phase === 'draft') {
      modalHtml = this.buildDraftModalHtml();
    } else if (phase === 'paused') {
      modalHtml = this.buildPauseModalHtml();
    } else if (phase === 'gameover') {
      modalHtml = this.buildGameOverModalHtml();
    }

    this.root.innerHTML = hudHtml + modalHtml;
    this.cacheCombatDom();
    this.bindHudAndModalEvents();
  }

  private cacheCombatDom(): void {
    this.xpFillEl = this.root.querySelector('#xp-fill');
    this.hpFillEl = this.root.querySelector('#hp-fill');
    this.hpTextEl = this.root.querySelector('#hp-text');
    this.timerEl = this.root.querySelector('#hud-timer');
    this.waveSubEl = this.root.querySelector('#hud-wave-sub');
    this.dashBtnEl = this.root.querySelector('#btn-dash');
    this.cdFillEls = this.engine.deck.map((_, idx) =>
      this.root.querySelector(`[data-cd-idx="${idx}"]`)
    );
    this.weaponTileEls = this.engine.deck.map((_, idx) =>
      this.root.querySelector(`[data-tile-idx="${idx}"]`)
    );
  }

  private renderSanctuary(): void {
    const meta = this.engine.meta;

    const upgHtml = SANCTUARY_UPGRADES.map((u) => {
      const lv = meta.upgrades[u.id] ?? 0;
      const isMax = lv >= u.maxLevel;
      const cost = getUpgradeCost(u.id, lv);
      const canAfford = !isMax && meta.soulShards >= cost;

      return `
        <div class="upg-item">
          <div style="display:flex;align-items:center;gap:10px;">
            ${iconImg(u.sprite, u.name)}
            <div>
              <div style="font-size:13px;font-weight:900;">
                ${u.name} <span style="color:var(--cyan);font-size:11px;">Lv.${lv}/${u.maxLevel}</span>
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:2px;line-height:1.35;">
                ${u.desc(lv)}
              </div>
            </div>
          </div>
          <button
            class="btn-buy interactive ${canAfford ? 'affordable' : ''}"
            data-upg="${u.id}"
            ${!canAfford ? 'disabled' : ''}
          >
            ${isMax ? 'MAX' : `💎 ${cost}`}
          </button>
        </div>
      `;
    }).join('');

    const guideHtml = this.showGuideModal ? this.buildGuideModalHtml() : '';

    this.root.innerHTML = `
      <div class="overlay-screen interactive">
        <div class="sheet-box">
          <div class="title-hero">
            <div class="logo-text">⚔️ SURVIVOR CHAIN</div>
            <div style="font-size:12px;color:var(--muted);margin-top:3px;">
              見下ろし大群サバイバー × ドロップ武器・改造コア合体ビルド
            </div>

            <div class="title-diorama" aria-hidden="true">
              <div class="diorama-sprite diorama-hero" style="background-image:url('./assets/chars/hero.png')"></div>
              <span style="font-size:15px;font-weight:900;color:var(--gold);padding-bottom:14px;">⚡VS⚡</span>
              <div class="diorama-sprite diorama-slime" style="background-image:url('./assets/monsters/slime.png')"></div>
              <div class="diorama-sprite diorama-dragon" style="background-image:url('./assets/monsters/dragon.png')"></div>
            </div>

            <div class="record-row">
              <div class="record-cell">
                <div style="font-size:10.5px;color:var(--muted);">🚩 前回生存</div>
                <div style="font-size:17px;font-weight:900;color:var(--cyan);margin-top:2px;">${formatTimeMMSS(meta.lastTimeSec)}</div>
              </div>
              <div class="record-cell">
                <div style="font-size:10.5px;color:var(--muted);">👑 最高記録</div>
                <div style="font-size:17px;font-weight:900;color:var(--gold);margin-top:2px;">${formatTimeMMSS(meta.bestTimeSec)}</div>
              </div>
              <div class="record-cell">
                <div style="font-size:10.5px;color:var(--muted);">💎 ソウル結晶</div>
                <div style="font-size:17px;font-weight:900;color:#c084fc;margin-top:2px;">${meta.soulShards}</div>
              </div>
            </div>

            <button id="btn-start-run" class="btn-start-big">⚔️ 出撃する（サバイバル開始）</button>

            <div style="display:flex;justify-content:center;gap:8px;margin-top:10px;">
              <button id="btn-open-guide" class="icon-btn">📖 神話進化レシピ (${meta.discoveredWeapons.length}/${Object.keys(WEAPONS).length})</button>
              <button id="btn-mute" class="icon-btn">${sfx.muted ? '🔇 消音中' : '🔊 効果音ON'}</button>
            </div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:var(--muted);margin-bottom:8px;">
              <span>🏛️ 遺物聖堂（永続アンロック・強化）</span>
              <span>画面ドラッグで360°移動 / 自動攻撃</span>
            </div>
            <div class="upg-grid">${upgHtml}</div>
          </div>
        </div>
      </div>
      ${guideHtml}
    `;

    this.root.querySelector('#btn-start-run')?.addEventListener('click', () => {
      sfx.unlock();
      this.swapSelectedIdx = null;
      this.engine.startRun();
    });

    this.root.querySelector('#btn-open-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      this.renderSanctuary();
    });

    this.root.querySelector('#btn-close-guide')?.addEventListener('click', () => {
      this.showGuideModal = false;
      this.renderSanctuary();
    });

    this.root.querySelector('#btn-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.renderSanctuary();
    });

    this.root.querySelectorAll('[data-upg]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-upg') as SanctuaryUpgradeId;
        this.engine.buySanctuaryUpgrade(id);
      });
    });
  }

  private buildCombatHudHtml(): string {
    const hpPct = Math.max(0, (this.engine.hp / this.engine.maxHp) * 100);
    const xpPct = Math.min(100, (this.engine.xp / this.engine.xpToNext) * 100);

    const relicIcons = Array.from(this.engine.relics)
      .map((rId) => {
        const r = RELICS[rId];
        return `<span title="${r.name}: ${r.desc}">${iconImg(r.sprite, r.name, 'sm')}</span>`;
      })
      .join('');

    const maxSlots = this.engine.getMaxDeckSlots();
    const deckTiles = Array.from({ length: maxSlots }, (_, idx) => {
      const w = this.engine.deck[idx];
      if (!w) {
        return `<div class="weapon-tile empty">空き</div>`;
      }
      const def = WEAPONS[w.weaponId];
      const coresHtml = w.cores
        .map((c) => iconImg(MOD_CORES[c].sprite, MOD_CORES[c].shortName, 'sm'))
        .join('');
      return `
        <div class="weapon-tile ${def.isEvolved ? 'mythic' : ''}" data-tile-idx="${idx}">
          <span class="tile-stars">${'★'.repeat(w.stars)}</span>
          <div class="tile-cores">${coresHtml}</div>
          <div style="margin-top:11px;">${iconImg(def.sprite, def.name)}</div>
          <div class="tile-cd-bar">
            <div class="tile-cd-fill" data-cd-idx="${idx}" style="background:${def.color}"></div>
          </div>
        </div>
      `;
    }).join('');

    const lastTag =
      this.engine.prevLastTimeSec > 0
        ? `🚩前回 ${formatTimeMMSS(this.engine.prevLastTimeSec)}${this.engine.passedLastRecord ? '✓' : ''} · `
        : '';

    return `
      <div class="xp-top-edge"><div id="xp-fill" class="xp-top-fill" style="width:${xpPct}%"></div></div>

      <div class="hud-top">
        <div class="hud-pill hud-left">
          <div id="hp-text" style="font-size:11.5px;font-weight:900;color:#fda4af;">
            Lv.${this.engine.level}  HP ${Math.ceil(this.engine.hp)}/${this.engine.maxHp}
          </div>
          <div class="hp-track"><div id="hp-fill" class="hp-fill" style="width:${hpPct}%"></div></div>
          ${relicIcons ? `<div class="relic-mini-row">${relicIcons}</div>` : ''}
        </div>

        <div class="hud-pill hud-center">
          <div id="hud-timer" class="timer-big">${formatTimeMMSS(this.engine.elapsedSec)}</div>
          <div id="hud-wave-sub" class="record-sub">WAVE ${this.engine.getWaveNumber()} | 💀${this.engine.kills}</div>
          <div class="record-sub">${lastTag}👑最高 ${formatTimeMMSS(Math.max(this.engine.prevBestTimeSec, this.engine.elapsedSec))}</div>
        </div>

        <div class="hud-right interactive">
          <button id="btn-hud-guide" class="icon-btn" title="進化レシピ">📖</button>
          <button id="btn-hud-mute" class="icon-btn">${sfx.muted ? '🔇' : '🔊'}</button>
          <button id="btn-hud-pause" class="icon-btn">⏸</button>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="deck-bar">${deckTiles}</div>
        <button id="btn-dash" class="dash-fab interactive">💨 ダッシュ</button>
      </div>
    `;
  }

  private renderDraftCardHtml(opt: DraftOption, index: number): string {
    switch (opt.kind) {
      case 'evolution': {
        const res = WEAPONS[opt.recipe.resultWeaponId];
        return `
          <button class="draft-card evo interactive" data-draft-uid="${opt.uid}">
            <span class="draft-tag evo">✨ 神話合体進化！</span>
            <div style="display:flex;align-items:center;gap:10px;">
              ${iconImg(res.sprite, res.name, 'lg')}
              <div>
                <div style="font-size:15.5px;font-weight:900;color:#fde047;">[${index + 1}] ${res.name}</div>
                <div style="font-size:11px;color:#fed7aa;">${opt.recipe.title}</div>
              </div>
            </div>
            <div style="font-size:12px;color:#f8fafc;line-height:1.45;">${res.desc}</div>
          </button>
        `;
      }

      case 'weapon_new': {
        const def = WEAPONS[opt.weaponId];
        return `
          <button class="draft-card interactive" data-draft-uid="${opt.uid}">
            <span class="draft-tag">⚔️ 新武器装備</span>
            <div style="display:flex;align-items:center;gap:10px;">
              ${iconImg(def.sprite, def.name, 'lg')}
              <div>
                <div style="font-size:15px;font-weight:900;color:${def.color};">[${index + 1}] ${def.name}</div>
                <div style="font-size:11px;color:var(--muted);">空き枠へ追加</div>
              </div>
            </div>
            <div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${def.desc}</div>
            <div style="font-size:11px;color:#fde047;">${def.synergyDesc}</div>
          </button>
        `;
      }

      case 'weapon_upgrade': {
        const def = WEAPONS[opt.weaponId];
        return `
          <button class="draft-card interactive" data-draft-uid="${opt.uid}">
            <span class="draft-tag" style="background:rgba(250,204,21,0.2);color:#fde047;">⬆️ ランク合成 ★${opt.nextStars}</span>
            <div style="display:flex;align-items:center;gap:10px;">
              ${iconImg(def.sprite, def.name, 'lg')}
              <div>
                <div style="font-size:15px;font-weight:900;color:${def.color};">[${index + 1}] ${def.name} ★${opt.nextStars}</div>
                <div style="font-size:11px;color:var(--muted);">威力×1.5・貫通＆速度強化</div>
              </div>
            </div>
            <div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${def.desc}</div>
          </button>
        `;
      }

      case 'core_socket': {
        const core = MOD_CORES[opt.coreId];
        const targetW = this.engine.deck[opt.targetSlotIndex];
        const targetDef = WEAPONS[targetW.weaponId];
        return `
          <button class="draft-card ${opt.triggersEvoHint ? 'evo' : ''} interactive" data-draft-uid="${opt.uid}">
            <span class="draft-tag ${opt.triggersEvoHint ? 'evo' : ''}">
              ${opt.triggersEvoHint ? '💡 神話進化キー！コア装着' : '💎 改造コア装着'}
            </span>
            <div style="display:flex;align-items:center;gap:8px;">
              ${iconImg(core.sprite, core.name, 'lg')}
              <span style="font-weight:900;color:var(--muted);">➔</span>
              ${iconImg(targetDef.sprite, targetDef.name)}
              <div>
                <div style="font-size:14.5px;font-weight:900;color:${core.color};">[${index + 1}] ${core.name}</div>
                <div style="font-size:11px;color:#fde047;">『${targetDef.name}』に装着</div>
              </div>
            </div>
            <div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${core.desc}</div>
          </button>
        `;
      }

      case 'relic': {
        const r = RELICS[opt.relicId];
        return `
          <button class="draft-card interactive" data-draft-uid="${opt.uid}">
            <span class="draft-tag" style="background:rgba(192,132,252,0.22);color:#e9d5ff;">👑 秘宝レリック</span>
            <div style="display:flex;align-items:center;gap:10px;">
              ${iconImg(r.sprite, r.name, 'lg')}
              <div style="font-size:15px;font-weight:900;color:#e9d5ff;">[${index + 1}] ${r.name}</div>
            </div>
            <div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${r.desc}</div>
          </button>
        `;
      }

      case 'heal_boost': {
        return `
          <button class="draft-card interactive" data-draft-uid="${opt.uid}">
            <span class="draft-tag">❤️ 祝福回復</span>
            <div style="display:flex;align-items:center;gap:10px;">
              ${iconImg('./assets/items/10.png', '聖水', 'lg')}
              <div style="font-size:15px;font-weight:900;color:#4ade80;">[${index + 1}] 生命の聖水</div>
            </div>
            <div style="font-size:12px;color:#cbd5e1;">最大HP +15 ＆ HPを40%即時回復する</div>
          </button>
        `;
      }
    }
  }

  private buildDraftModalHtml(): string {
    const cardsHtml = this.engine.draftOptions
      .map((opt, idx) => this.renderDraftCardHtml(opt, idx))
      .join('');

    const reorderBar = this.engine.deck
      .map((w, idx) => {
        const def = WEAPONS[w.weaponId];
        const selected = this.swapSelectedIdx === idx;
        return `
          <button
            class="icon-btn"
            data-swap-slot="${idx}"
            style="display:flex;align-items:center;gap:4px;border-color:${selected ? '#facc15' : 'var(--border)'};"
            title="2つタップして並び順（隣り合う連鎖）を入れ替え"
          >
            <span style="font-size:11px;color:var(--muted);">#${idx + 1}</span>
            ${iconImg(def.sprite, def.name, 'sm')}
            <span style="font-size:11px;">${'★'.repeat(w.stars)}</span>
          </button>
        `;
      })
      .join('');

    return `
      <div class="overlay-screen interactive">
        <div class="sheet-box">
          <div style="text-align:center;">
            <h2 style="margin:0;color:var(--gold);font-size:21px;">
              ${this.engine.draftIsChest ? '📦 宝箱ドロップ獲得！' : `⬆️ LEVEL UP! (Lv.${this.engine.level})`}
            </h2>
            <div style="font-size:12px;color:var(--muted);margin-top:3px;">
              組み合わせたいビルド強化を1つ選んでください
            </div>
          </div>

          <div class="draft-grid">${cardsHtml}</div>

          <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">
            <span style="font-size:11px;color:var(--muted);">デッキ順入替（タップで隣り合う連鎖を調整）:</span>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">${reorderBar}</div>
          </div>
        </div>
      </div>
    `;
  }

  private buildGuideModalHtml(): string {
    const rows = EVOLUTION_RECIPES.map((r) => {
      const base = WEAPONS[r.baseWeaponId];
      const core = MOD_CORES[r.requiredCoreId];
      const res = WEAPONS[r.resultWeaponId];
      const found = this.engine.meta.discoveredWeapons.includes(r.resultWeaponId);
      return `
        <div style="background:var(--panel-alt);border:1px solid var(--border);border-radius:10px;padding:9px 11px;margin-bottom:7px;">
          <div style="font-size:13px;font-weight:900;color:${found ? '#fde047' : '#f8fafc'};display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${iconImg(base.sprite, base.name, 'sm')} ${base.name} ＋ ${iconImg(core.sprite, core.name, 'sm')} ${core.name} ➔ ✨ ${iconImg(res.sprite, res.name)} ${res.name}
          </div>
          <div style="font-size:11.5px;color:var(--muted);margin-top:3px;">${res.desc}</div>
        </div>
      `;
    }).join('');

    return `
      <div class="overlay-screen interactive" style="z-index:30;">
        <div class="sheet-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3 style="margin:0;color:var(--gold);">📖 神話合体進化レシピ</h3>
            <button id="btn-close-guide" class="icon-btn">閉じる ✕</button>
          </div>
          <p style="font-size:12px;color:#cbd5e1;margin:0 0 10px;line-height:1.45;">
            対象武器に<strong>対応する改造コア</strong>を装着すると、次のレベルアップや宝箱で<strong>✨神話合体進化</strong>が出現し弾幕が激変します！
          </p>
          ${rows}
          <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);font-size:11px;color:var(--muted);">
            🎨 Assets: Superpowers RPG Battle System Pack by Pixel-boy / Sparklin Labs (CC0 1.0)
          </div>
        </div>
      </div>
    `;
  }

  private buildPauseModalHtml(): string {
    return `
      <div class="overlay-screen interactive">
        <div class="sheet-box" style="max-width:420px;text-align:center;">
          <h2 style="margin:0 0 14px;color:var(--gold);">⏸ 一時停止中</h2>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button id="btn-resume" class="btn-start-big">▶ 戦闘を再開する</button>
            <button id="btn-retreat" class="icon-btn" style="padding:11px;">🏳️ 帰還してソウル結晶を持ち帰る</button>
          </div>
        </div>
      </div>
    `;
  }

  private buildGameOverModalHtml(): string {
    const survived = Math.floor(this.engine.elapsedSec);
    const beatLast =
      this.engine.prevLastTimeSec > 0 && survived > this.engine.prevLastTimeSec;

    return `
      <div class="overlay-screen interactive">
        <div class="sheet-box" style="max-width:520px;text-align:center;">
          <h2 style="margin:0;font-size:24px;color:${beatLast ? '#facc15' : '#38bdf8'};">
            ${beatLast ? '🎉 前回記録突破！大健闘！' : '⚔️ サバイバル終了'}
          </h2>
          <p style="font-size:12px;color:var(--muted);margin:6px 0 12px;">
            獲得したソウル結晶💎で聖堂を強化し、次の挑戦でさらに先のWAVEへ進みましょう！
          </p>

          <div class="record-row">
            <div class="record-cell">
              <div style="font-size:10.5px;color:var(--muted);">今回生存</div>
              <div style="font-size:17px;font-weight:900;color:var(--gold);margin-top:2px;">${formatTimeMMSS(survived)}</div>
            </div>
            <div class="record-cell">
              <div style="font-size:10.5px;color:var(--muted);">撃破数</div>
              <div style="font-size:17px;font-weight:900;margin-top:2px;">${this.engine.kills}体</div>
            </div>
            <div class="record-cell">
              <div style="font-size:10.5px;color:var(--muted);">獲得結晶</div>
              <div style="font-size:17px;font-weight:900;color:#c084fc;margin-top:2px;">+${this.engine.earnedShards}💎</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
            <button id="btn-to-sanctuary" class="btn-start-big">🏛️ 遺物聖堂で永続強化する (所持 ${this.engine.meta.soulShards}💎)</button>
            <button id="btn-retry" class="icon-btn" style="padding:11px;">🔄 すぐもう一度出撃する</button>
          </div>
        </div>
      </div>
    `;
  }

  private bindHudAndModalEvents(): void {
    this.root.querySelector('#btn-dash')?.addEventListener('click', () => {
      this.engine.triggerDash();
    });

    this.root.querySelector('#btn-hud-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      if (this.engine.phase === 'combat') this.engine.phase = 'paused';
      this.syncUI();
    });

    this.root.querySelector('#btn-close-guide')?.addEventListener('click', () => {
      this.showGuideModal = false;
      if (this.engine.phase === 'paused') this.engine.phase = 'combat';
      this.syncUI();
    });

    this.root.querySelector('#btn-hud-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.syncUI();
    });

    this.root.querySelector('#btn-hud-pause')?.addEventListener('click', () => {
      this.engine.togglePause();
    });

    this.root.querySelector('#btn-resume')?.addEventListener('click', () => {
      this.engine.togglePause();
    });

    this.root.querySelector('#btn-retreat')?.addEventListener('click', () => {
      this.engine.retreatRun();
    });

    this.root.querySelector('#btn-to-sanctuary')?.addEventListener('click', () => {
      this.engine.returnToSanctuary();
    });

    this.root.querySelector('#btn-retry')?.addEventListener('click', () => {
      this.engine.startRun();
    });

    this.root.querySelectorAll('[data-draft-uid]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.getAttribute('data-draft-uid')!;
        this.swapSelectedIdx = null;
        this.engine.selectDraftOption(uid);
      });
    });

    this.root.querySelectorAll('[data-swap-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-swap-slot'));
        if (this.swapSelectedIdx === null) {
          this.swapSelectedIdx = idx;
          this.syncUI();
        } else if (this.swapSelectedIdx === idx) {
          this.swapSelectedIdx = null;
          this.syncUI();
        } else {
          this.engine.swapDeckOrder(this.swapSelectedIdx, idx);
          this.swapSelectedIdx = null;
          this.syncUI();
        }
      });
    });
  }
}
