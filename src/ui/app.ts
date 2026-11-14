import { sfx } from '../game/audio';
import {
  FACE_MODS,
  HANDS,
  HAND_ORDER,
  RELICS,
  STARTER_CLASSES,
} from '../game/catalog';
import { computeDeckDistribution, getActiveFace } from '../game/dice';
import { GameEngine, MAX_STORY_WAVE } from '../game/engine';
import type {
  DieFace,
  FaceMod,
  FaceValue,
  GamePhase,
  StarterId,
} from '../game/types';

// 3x3 grid positions (1..9) for standard die pips
const PIP_POSITIONS: Record<FaceValue, number[]> = {
  1: [5],
  2: [3, 7],
  3: [3, 5, 7],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
};

function renderDieFaceHtml(
  face: DieFace,
  opts: {
    small?: boolean;
    locked?: boolean;
    rolling?: boolean;
    displayValue?: FaceValue;
  } = {}
): string {
  const val = opts.displayValue ?? face.value;
  const modDef = FACE_MODS[face.mod];
  const pips = PIP_POSITIONS[val];
  const cells = Array.from({ length: 9 }, (_, i) => {
    const cellNum = i + 1;
    if (!pips.includes(cellNum)) return '<span></span>';
    const isRedOne = val === 1 && face.mod === 'none';
    return `<span class="pip${isRedOne ? ' red-one' : ''}"></span>`;
  }).join('');

  const classes = [
    'die-cube',
    opts.small ? 'small' : '',
    opts.locked ? 'locked' : '',
    opts.rolling ? 'rolling' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const lockTag = opts.locked ? '<span class="die-lock-tag">LOCK</span>' : '';
  const modBadge =
    face.mod !== 'none'
      ? `<span class="die-mod-badge" style="color:${modDef.color}">${modDef.badge}</span>`
      : '';

  return `
    <div class="${classes}" style="background:${modDef.bgColor};color:${modDef.color}">
      ${lockTag}
      ${modBadge}
      ${cells}
    </div>
  `;
}

export class GameUI {
  private selectedStarter: StarterId = 'gambler';
  private showGuideModal = false;
  private lastRenderedPhase: GamePhase | null = null;
  private lastDiceStructureKey = '';

  // Cached DOM nodes for smooth 60fps updates
  private hpFillEl: HTMLElement | null = null;
  private hpTextEl: HTMLElement | null = null;
  private xpFillEl: HTMLElement | null = null;
  private xpTextEl: HTMLElement | null = null;
  private timerEl: HTMLElement | null = null;
  private killsEl: HTMLElement | null = null;
  private goldEl: HTMLElement | null = null;
  private rollBarEl: HTMLElement | null = null;
  private dashBtnEl: HTMLElement | null = null;

  constructor(
    private root: HTMLElement,
    private engine: GameEngine,
    private canvas: HTMLCanvasElement
  ) {
    this.engine.onStateChange = () => this.syncUI();
    this.bindInputs();
    this.syncUI();
  }

  private bindInputs(): void {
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

      if (e.code === 'KeyH') {
        if (this.engine.phase === 'combat' || this.engine.phase === 'paused') {
          this.showGuideModal = !this.showGuideModal;
          if (this.showGuideModal && this.engine.phase === 'combat') {
            this.engine.phase = 'paused';
          } else if (!this.showGuideModal && this.engine.phase === 'paused') {
            this.engine.phase = 'combat';
          }
          this.syncUI();
        }
        return;
      }

      if (this.engine.phase === 'combat') {
        if (e.code === 'Space') {
          e.preventDefault();
          this.engine.triggerDash();
        } else if (e.code === 'KeyQ') {
          this.engine.toggleAutoHold();
        } else if (e.code.startsWith('Digit')) {
          const num = Number(e.code.replace('Digit', ''));
          if (num >= 1 && num <= 6) {
            this.engine.toggleLock(num - 1);
          }
        }
      } else if (this.engine.phase === 'level_up') {
        if (e.code.startsWith('Digit')) {
          const idx = Number(e.code.replace('Digit', '')) - 1;
          const perk = this.engine.levelUpChoices[idx];
          if (perk) this.engine.chooseLevelUpPerk(perk.id);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.engine.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.engine.keys.clear();
      this.engine.clearTransientInputs();
    });

    // Global audio unlock for iOS Safari / Android Chrome
    window.addEventListener('touchstart', () => sfx.unlock(), { passive: true });

    // Relative virtual thumbstick on canvas (supports multi-touch alongside HUD taps)
    let activePointerId: number | null = null;
    let joyOriginX = 0;
    let joyOriginY = 0;

    const updateJoystick = (clientX: number, clientY: number) => {
      const dx = clientX - joyOriginX;
      const dy = clientY - joyOriginY;
      const dist = Math.hypot(dx, dy);
      this.engine.joystickVisual = {
        originX: joyOriginX,
        originY: joyOriginY,
        curX: clientX,
        curY: clientY,
      };
      if (dist > 8) {
        this.engine.joystickVector = {
          x: dx / dist,
          y: dy / dist,
        };
      } else {
        this.engine.joystickVector = null;
      }
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      sfx.unlock();
      if (this.engine.phase !== 'combat') return;
      if (activePointerId !== null) return;
      activePointerId = e.pointerId;
      joyOriginX = e.clientX;
      joyOriginY = e.clientY;
      this.engine.joystickVisual = {
        originX: joyOriginX,
        originY: joyOriginY,
        curX: joyOriginX,
        curY: joyOriginY,
      };
      this.engine.joystickVector = null;
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointerId || this.engine.phase !== 'combat') return;
      updateJoystick(e.clientX, e.clientY);
    });

    const releasePointer = (e: PointerEvent) => {
      if (e.pointerId !== activePointerId) return;
      activePointerId = null;
      this.engine.joystickVector = null;
      this.engine.joystickVisual = null;
    };

    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
  }

  /** Called every animation frame for smooth bars without rebuilding DOM */
  public tickFrame(): void {
    if (this.engine.phase !== 'combat') return;

    if (this.hpFillEl && this.hpTextEl) {
      const pct = Math.max(0, (this.engine.hp / this.engine.maxHp) * 100);
      this.hpFillEl.style.width = `${pct}%`;
      this.hpTextEl.textContent = `HP ${Math.ceil(this.engine.hp)}/${this.engine.maxHp}`;
    }

    if (this.xpFillEl && this.xpTextEl) {
      const xpPct = Math.min(100, (this.engine.xp / this.engine.xpToNext) * 100);
      this.xpFillEl.style.width = `${xpPct}%`;
      this.xpTextEl.textContent = `Lv.${this.engine.level}`;
    }

    if (this.timerEl) {
      if (this.engine.wave === MAX_STORY_WAVE && !this.engine.isEndless && this.engine.waveTimer <= 0) {
        this.timerEl.textContent = 'BOSS!';
      } else {
        this.timerEl.textContent = `${Math.ceil(this.engine.waveTimer)}s`;
      }
    }

    if (this.killsEl) {
      this.killsEl.textContent = `撃破 ${this.engine.stats.kills}`;
    }

    if (this.goldEl) {
      this.goldEl.textContent = `🪙 ${this.engine.gold}G`;
    }

    if (this.rollBarEl) {
      const p = Math.min(
        100,
        (this.engine.rollTimer / this.engine.getEffectiveRollInterval()) * 100
      );
      this.rollBarEl.style.width = `${p}%`;
    }

    if (this.dashBtnEl) {
      if (this.engine.dashCooldown > 0) {
        this.dashBtnEl.classList.add('cooling');
        this.dashBtnEl.textContent = `[Space] 回避+即ロール (${this.engine.dashCooldown.toFixed(1)}s)`;
      } else {
        this.dashBtnEl.classList.remove('cooling');
        this.dashBtnEl.textContent = '[Space] 回避ダッシュ＆即ロール OK!';
      }
    }
  }

  public syncUI(): void {
    const phase = this.engine.phase;
    const structureKey = `${phase}:${this.showGuideModal}:${this.engine.dice.length}:${this.engine.pendingShopItemUid ?? ''}`;

    // Render full screen views for non-combat phases or initial combat entry
    if (
      phase === 'title' ||
      phase === 'shop' ||
      phase === 'level_up' ||
      phase === 'victory' ||
      phase === 'gameover' ||
      this.showGuideModal ||
      this.lastRenderedPhase !== phase ||
      this.lastDiceStructureKey !== structureKey
    ) {
      this.renderFull();
      this.lastRenderedPhase = phase;
      this.lastDiceStructureKey = structureKey;
      return;
    }

    // In combat/paused, update only the Dice Tray & Relics cleanly
    if (phase === 'combat' || phase === 'paused') {
      this.updateCombatTrayDom();
    }
  }

  private renderFull(): void {
    const phase = this.engine.phase;

    if (phase === 'title') {
      this.renderTitle();
      return;
    }

    if (phase === 'shop') {
      this.renderShop();
      return;
    }

    // Combat HUD base (underlays level_up, paused, guide, victory, gameover)
    const hudHtml = this.buildCombatHudHtml();
    let modalHtml = '';

    if (this.showGuideModal) {
      modalHtml = this.buildGuideModalHtml();
    } else if (phase === 'level_up') {
      modalHtml = this.buildLevelUpModalHtml();
    } else if (phase === 'paused') {
      modalHtml = this.buildPausedModalHtml();
    } else if (phase === 'victory') {
      modalHtml = this.buildResultModalHtml(true);
    } else if (phase === 'gameover') {
      modalHtml = this.buildResultModalHtml(false);
    }

    this.root.innerHTML = hudHtml + modalHtml;
    this.cacheCombatElements();
    this.bindDynamicEvents();
  }

  private updateCombatTrayDom(): void {
    const trayEl = this.root.querySelector('#hud-bottom-slot');
    if (trayEl) {
      trayEl.innerHTML = this.buildBottomTrayInnerHtml();
    }
    const relicStrip = this.root.querySelector('#relic-strip');
    if (relicStrip) {
      relicStrip.innerHTML = this.buildRelicStripHtml();
    }
    this.cacheCombatElements();
    this.bindCombatTrayEvents();
  }

  private cacheCombatElements(): void {
    this.hpFillEl = this.root.querySelector('#hp-fill');
    this.hpTextEl = this.root.querySelector('#hp-text');
    this.xpFillEl = this.root.querySelector('#xp-fill');
    this.xpTextEl = this.root.querySelector('#xp-text');
    this.timerEl = this.root.querySelector('#wave-timer');
    this.killsEl = this.root.querySelector('#wave-kills');
    this.goldEl = this.root.querySelector('#hud-gold');
    this.rollBarEl = this.root.querySelector('#roll-bar-fill');
    this.dashBtnEl = this.root.querySelector('#btn-dash');
  }

  private renderTitle(): void {
    const starterCards = STARTER_CLASSES.map((st) => {
      const selected = st.id === this.selectedStarter;
      const previewDice = st
        .createDice()
        .slice(0, 5)
        .map((d) => renderDieFaceHtml(d.faces[1], { small: true }))
        .join('');

      return `
        <button class="starter-card interactive ${selected ? 'selected' : ''}" data-starter="${st.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong style="font-size:16px;color:${st.color}">${st.name}</strong>
            <span style="font-size:11px;color:var(--muted);">${st.subtitle}</span>
          </div>
          <p style="margin:0 0 10px;font-size:12px;color:#cbd5e1;line-height:1.45;">${st.desc}</p>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">${previewDice}</div>
          <div style="font-size:11px;color:var(--muted);">HP ${st.maxHp} / ロック枠 ${st.maxLocks} / 初期 ${st.startGold}G</div>
        </button>
      `;
    }).join('');

    this.root.innerHTML = `
      <div class="overlay interactive">
        <div class="modal-box">
          <div class="title-hero">
            <div class="title-logo">🎲 YACHT BREAKER</div>
            <div class="title-sub">完成されたダイス役ゲーム「ヨット」を魔改造する ローグライト・ヴァンサバ</div>
          </div>

          <div class="rules-strip">
            <div class="rule-card">
              <strong>1. 避けて、自動3連ロール</strong>
              WASD / ドラッグで群れを回避。ダイスは自動で3回振り直され、<strong>3投目に成立した「役」で必殺攻撃</strong>が炸裂！
            </div>
            <div class="rule-card">
              <strong>2. ロックで確率を操る</strong>
              1〜2投目の間にダイスをクリック（または1〜5キー）で<strong>キープ</strong>！『Space』で回避ダッシュ＋即ロール！
            </div>
            <div class="rule-card">
              <strong>3. ショップで面を魔改造</strong>
              ウェーブ間に<strong>「出目の書き換え」「特殊効果スタンプ」「ルール破壊レリック」</strong>で確率を壊す最強ビルドを作ろう！
            </div>
          </div>

          <h3 style="margin-bottom:10px;font-size:14px;color:var(--gold);">初期デッキを選択</h3>
          <div class="starter-grid">${starterCards}</div>

          <div style="text-align:center;">
            <button id="btn-start-run" class="btn-primary interactive">ゲーム開始（出撃！）</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelectorAll('[data-starter]').forEach((el) => {
      el.addEventListener('click', () => {
        sfx.unlock();
        this.selectedStarter = el.getAttribute('data-starter') as StarterId;
        this.renderTitle();
      });
    });

    this.root.querySelector('#btn-start-run')?.addEventListener('click', () => {
      sfx.unlock();
      this.engine.startNewRun(this.selectedStarter);
    });
  }

  private buildRelicStripHtml(): string {
    return Array.from(this.engine.relics)
      .map((id) => {
        const r = RELICS[id];
        return `<span class="relic-chip" title="${r.name}: ${r.desc}">${r.icon}</span>`;
      })
      .join('');
  }

  private buildCombatHudHtml(): string {
    const hpPct = Math.max(0, (this.engine.hp / this.engine.maxHp) * 100);
    const xpPct = Math.min(100, (this.engine.xp / this.engine.xpToNext) * 100);
    const waveLabel = this.engine.isEndless
      ? `ENDLESS WAVE ${this.engine.wave}`
      : `WAVE ${this.engine.wave} / ${MAX_STORY_WAVE}`;

    return `
      <div class="hud-top">
        <div class="hud-card hud-stats">
          <div class="bar-row">
            <span id="hp-text" style="min-width:84px;color:#fda4af;">HP ${Math.ceil(this.engine.hp)}/${this.engine.maxHp}</span>
            <div class="bar-track"><div id="hp-fill" class="bar-fill-hp" style="width:${hpPct}%"></div></div>
          </div>
          <div class="bar-row">
            <span id="xp-text" style="min-width:46px;color:#7dd3fc;">Lv.${this.engine.level}</span>
            <div class="bar-track"><div id="xp-fill" class="bar-fill-xp" style="width:${xpPct}%"></div></div>
          </div>
          <div id="relic-strip" class="relic-strip">${this.buildRelicStripHtml()}</div>
        </div>

        <div class="hud-card hud-wave">
          <div class="wave-title">${waveLabel}</div>
          <div id="wave-timer" class="wave-timer">${Math.ceil(this.engine.waveTimer)}s</div>
          <div id="wave-kills" class="wave-kills">撃破 ${this.engine.stats.kills}</div>
        </div>

        <div class="hud-actions interactive">
          <div id="hud-gold" class="gold-pill">🪙 ${this.engine.gold}G</div>
          <button id="btn-guide" class="btn-icon" title="役・効果一覧 [H]">📖 役一覧 [H]</button>
          <button id="btn-mute" class="btn-icon" title="音量切替">${sfx.muted ? '🔇' : '🔊'}</button>
          <button id="btn-pause" class="btn-icon" title="一時停止 [Esc]">⏸</button>
        </div>
      </div>

      <div id="hud-bottom-slot" class="hud-bottom">
        ${this.buildBottomTrayInnerHtml()}
      </div>
    `;
  }

  private buildBottomTrayInnerHtml(): string {
    const ev = this.engine.lastHandEval;
    const isBurst = this.engine.rollStep === 3 && this.engine.handBannerTimer > 0;
    const handColor = ev ? HANDS[ev.handId].color : '#94a3b8';
    const handText = ev
      ? `${ev.isPinzoro ? '🔴 ピンゾロ ' : ''}${ev.handName} (Lv.${this.engine.handLevels[ev.handId]})`
      : 'ロール待機中...';
    const multText = ev ? `×${ev.totalMult}` : '';

    const diceButtons = this.engine.dice
      .map((die, idx) => {
        const face = getActiveFace(die);
        const rolling = die.rollAnim > 0;
        const faceHtml = renderDieFaceHtml(face, {
          locked: die.locked,
          rolling,
          displayValue: rolling ? die.tumbleValue : face.value,
        });
        return `
          <button class="die-slot interactive" data-die-idx="${idx}" title="クリックまたは [${idx + 1}] でロック切替">
            ${faceHtml}
            <span class="die-key-hint">[${idx + 1}]</span>
          </button>
        `;
      })
      .join('');

    const lockedCount = this.engine.dice.filter((d) => d.locked).length;
    const maxLocks = this.engine.getEffectiveMaxLocks();

    return `
      <div class="hand-banner ${isBurst ? 'burst' : ''}" style="border-color:${handColor}">
        <div class="step-dots">
          <span class="step-pip ${this.engine.rollStep === 1 ? 'active' : ''}">1投</span>
          <span class="step-pip ${this.engine.rollStep === 2 ? 'active' : ''}">2投</span>
          <span class="step-pip final ${this.engine.rollStep === 3 ? 'active' : ''}">🔥 3投発動</span>
        </div>
        <span style="color:${handColor};">${handText}</span>
        ${multText ? `<span style="color:#fef08a;font-size:15px;">${multText}</span>` : ''}
      </div>

      <div class="dice-tray interactive">
        <div class="roll-progress-track">
          <div id="roll-bar-fill" class="roll-progress-fill"></div>
        </div>
        <div class="dice-row">${diceButtons}</div>
        <div class="tray-controls">
          <button id="btn-autohold" class="pill-toggle ${this.engine.autoHoldEnabled ? 'on' : ''}">
            [Q] 自動スマートロック: ${this.engine.autoHoldEnabled ? 'ON' : 'OFF'} (ロック ${lockedCount}/${maxLocks})
          </button>
          <button id="btn-dash" class="dash-pill">[Space] 回避ダッシュ＆即ロール</button>
          <span class="move-hint" style="color:var(--muted);">WASD / ドラッグ移動</span>
        </div>
      </div>
    `;
  }

  private buildLevelUpModalHtml(): string {
    const cards = this.engine.levelUpChoices
      .map(
        (perk, i) => `
        <button class="perk-card interactive" data-perk="${perk.id}">
          <div style="font-size:28px;margin-bottom:8px;">${perk.icon}</div>
          <div style="font-size:16px;font-weight:900;color:${perk.color};margin-bottom:6px;">[${i + 1}] ${perk.name}</div>
          <div style="font-size:13px;color:#cbd5e1;line-height:1.45;">${perk.desc}</div>
        </button>
      `
      )
      .join('');

    return `
      <div class="overlay interactive">
        <div class="modal-box narrow">
          <h2 style="color:var(--gold);text-align:center;font-size:24px;">⬆️ LEVEL UP! (Lv.${this.engine.level})</h2>
          <p style="text-align:center;color:var(--muted);font-size:13px;margin:6px 0 0;">強化を1つ選択してください</p>
          <div class="perk-grid">${cards}</div>
        </div>
      </div>
    `;
  }

  private renderShop(): void {
    const pendingItem = this.engine.shopOffers.find(
      (i) => i.uid === this.engine.pendingShopItemUid && !i.sold
    );
    const isStamping = Boolean(pendingItem);

    const dist = computeDeckDistribution(this.engine.dice);
    const distHtml = ([1, 2, 3, 4, 5, 6] as FaceValue[])
      .map(
        (v) =>
          `<span class="dist-chip">出目${v}: <strong>${dist.valueCounts[v]}</strong>/${dist.totalFaces}</span>`
      )
      .join('') +
      (dist.wildCount > 0
        ? `<span class="dist-chip" style="border-color:#a855f7;color:#e9d5ff;">★ワイルド: ${dist.wildCount}</span>`
        : '');

    const diceRowsHtml = this.engine.dice
      .map((die, dIdx) => {
        const facesHtml = die.faces
          .map((face, fIdx) => {
            const modDef = FACE_MODS[face.mod];
            return `
              <button
                class="forge-face-btn ${isStamping ? 'targetable' : ''}"
                data-forge-die="${dIdx}"
                data-forge-face="${fIdx}"
                title="出目${face.value} / ${modDef.name}: ${modDef.desc}"
              >
                ${renderDieFaceHtml(face, { small: true })}
              </button>
            `;
          })
          .join('');

        return `
          <div class="forge-die-row">
            <span class="forge-die-label">ダイス#${dIdx + 1}</span>
            <div class="forge-faces">${facesHtml}</div>
          </div>
        `;
      })
      .join('');

    const shopCardsHtml = this.engine.shopOffers
      .map((item) => {
        const canAfford = this.engine.gold >= item.cost;
        const isPending = this.engine.pendingShopItemUid === item.uid;
        const kindLabel =
          item.kind === 'face_value'
            ? '出目書き換え'
            : item.kind === 'face_mod'
              ? '特殊効果スタンプ'
              : item.kind === 'hand_level'
                ? '役レベルアップ'
                : 'ルール破壊レリック';

        return `
          <button
            class="shop-card interactive ${item.sold ? 'sold' : ''} ${isPending ? 'pending' : ''}"
            data-shop-uid="${item.uid}"
            ${item.sold || !canAfford ? 'disabled' : ''}
          >
            <div>
              <div class="shop-card-type">${kindLabel}</div>
              <div class="shop-card-title">${item.title}</div>
              <div class="shop-card-desc">${item.desc}</div>
            </div>
            <div class="shop-card-price">${item.sold ? 'SOLD OUT' : isPending ? '▶ ダイス面をクリック' : `🪙 ${item.cost}G`}</div>
          </button>
        `;
      })
      .join('');

    const handSummaryRows = HAND_ORDER.map((id) => {
      const def = HANDS[id];
      const lv = this.engine.handLevels[id];
      const mult = (def.baseMult + (lv - 1) * def.levelMultGain).toFixed(2);
      return `
        <tr>
          <td style="color:${def.color};font-weight:800;">${def.name}</td>
          <td>Lv.${lv}</td>
          <td>×${mult}</td>
        </tr>
      `;
    }).join('');

    const stampBanner = pendingItem
      ? `<div class="stamp-banner">⚡「${pendingItem.title}」を適用中 — 左下の書き換えたいダイス面を1つクリックしてください（再クリックでキャンセル）</div>`
      : '';

    this.root.innerHTML = `
      <div class="overlay interactive">
        <div class="modal-box">
          <div class="shop-header">
            <div>
              <h2 style="color:var(--gold);font-size:22px;">🎲 イカサマ工房 & ショップ (WAVE ${this.engine.wave} クリア!)</h2>
              <div style="font-size:12px;color:var(--muted);margin-top:2px;">
                HP ${Math.ceil(this.engine.hp)}/${this.engine.maxHp} | ロック枠 ${this.engine.getEffectiveMaxLocks()} | 所持レリック ${this.engine.relics.size}個
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <div class="gold-pill">🪙 ${this.engine.gold}G</div>
              <button id="btn-shop-heal" class="btn-secondary" ${this.engine.gold < 6 || this.engine.hp >= this.engine.maxHp ? 'disabled' : ''}>
                ❤️ HP+30回復 (6G)
              </button>
              <button id="btn-shop-reroll" class="btn-secondary" ${this.engine.gold < this.engine.shopRerollCost ? 'disabled' : ''}>
                🔄 品揃え更新 (${this.engine.shopRerollCost}G)
              </button>
              <button id="btn-next-wave" class="btn-primary">
                WAVE ${this.engine.wave + 1} へ出撃 ▶
              </button>
            </div>
          </div>

          ${stampBanner}

          <div class="shop-layout">
            <div>
              <h3 style="font-size:14px;color:var(--cyan);margin-bottom:8px;">
                マイダイス一覧（全${this.engine.dice.length}個 × 6面）
              </h3>
              <div class="forge-dice-list">${diceRowsHtml}</div>
              <div class="dist-bar">${distHtml}</div>

              <h3 style="font-size:13px;color:var(--muted);margin:14px 0 4px;">現在の役レベル</h3>
              <table class="hand-table">
                <thead><tr><th>役</th><th>Lv</th><th>基礎倍率</th></tr></thead>
                <tbody>${handSummaryRows}</tbody>
              </table>
            </div>

            <div>
              <h3 style="font-size:14px;color:var(--gold);margin-bottom:8px;">魔改造ショップ</h3>
              <div class="shop-grid">${shopCardsHtml}</div>

              <div style="margin-top:14px;">
                <h3 style="font-size:13px;color:var(--muted);margin-bottom:6px;">所持レリック</h3>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  ${
                    this.engine.relics.size === 0
                      ? '<span style="font-size:12px;color:var(--muted);">まだレリックを所持していません</span>'
                      : Array.from(this.engine.relics)
                          .map((id) => {
                            const r = RELICS[id];
                            return `<div style="font-size:12px;background:rgba(15,23,42,0.85);padding:6px 10px;border-radius:8px;border:1px solid rgba(250,204,21,0.2);"><strong>${r.icon} ${r.name}</strong> — <span style="color:#cbd5e1;">${r.desc}</span></div>`;
                          })
                          .join('')
                  }
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#btn-shop-heal')?.addEventListener('click', () => {
      this.engine.buyShopHeal();
    });
    this.root.querySelector('#btn-shop-reroll')?.addEventListener('click', () => {
      this.engine.rerollShop();
    });
    this.root.querySelector('#btn-next-wave')?.addEventListener('click', () => {
      this.engine.continueNextWaveFromShop();
    });

    this.root.querySelectorAll('[data-shop-uid]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.getAttribute('data-shop-uid');
        if (uid) this.engine.selectShopItem(uid);
      });
    });

    this.root.querySelectorAll('[data-forge-die]').forEach((el) => {
      el.addEventListener('click', () => {
        const dIdx = Number(el.getAttribute('data-forge-die'));
        const fIdx = Number(el.getAttribute('data-forge-face'));
        this.engine.applyPendingStampToFace(dIdx, fIdx);
      });
    });
  }

  private buildGuideModalHtml(): string {
    const rows = HAND_ORDER.map((id) => {
      const def = HANDS[id];
      const lv = this.engine.handLevels[id];
      const dmg = def.baseDamage + (lv - 1) * def.levelDmgGain;
      const mult = (def.baseMult + (lv - 1) * def.levelMultGain).toFixed(2);
      return `
        <tr>
          <td style="color:${def.color};font-weight:900;">${def.name}</td>
          <td>${def.shortDesc}</td>
          <td>Lv.${lv}</td>
          <td>${dmg} × ${mult}</td>
          <td style="color:#cbd5e1;">${def.attackDesc}</td>
        </tr>
      `;
    }).join('');

    const modRows = (Object.keys(FACE_MODS) as FaceMod[])
      .filter((m) => m !== 'none')
      .map((m) => {
        const def = FACE_MODS[m];
        return `<div style="font-size:12px;margin-bottom:4px;"><strong style="color:${def.color};">${def.name}</strong>: ${def.desc}</div>`;
      })
      .join('');

    return `
      <div class="overlay interactive">
        <div class="modal-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 style="color:var(--gold);">📖 役＆特殊面ガイド</h2>
            <button id="btn-close-guide" class="btn-secondary">閉じる [H / Esc]</button>
          </div>
          <table class="hand-table">
            <thead>
              <tr><th>役名</th><th>条件</th><th>Lv</th><th>威力×倍率</th><th>発動する必殺技</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
          <h3 style="margin:16px 0 8px;font-size:14px;color:var(--cyan);">特殊ダイス面</h3>
          ${modRows}
        </div>
      </div>
    `;
  }

  private buildPausedModalHtml(): string {
    return `
      <div class="overlay interactive">
        <div class="modal-box narrow" style="text-align:center;">
          <h2 style="color:var(--gold);margin-bottom:16px;">⏸ PAUSE</h2>
          <div style="display:flex;justify-content:center;gap:12px;">
            <button id="btn-resume" class="btn-primary">再開する [Esc]</button>
            <button id="btn-quit" class="btn-secondary">タイトルへ戻る</button>
          </div>
        </div>
      </div>
    `;
  }

  private buildResultModalHtml(isVictory: boolean): string {
    const topHandEntry = Object.entries(this.engine.stats.handCounts).sort(
      (a, b) => b[1] - a[1]
    )[0];
    const topHandName = topHandEntry
      ? `${HANDS[topHandEntry[0] as keyof typeof HANDS].name} (${topHandEntry[1]}回)`
      : '-';

    return `
      <div class="overlay interactive">
        <div class="modal-box narrow" style="text-align:center;">
          <h2 style="font-size:32px;color:${isVictory ? '#facc15' : '#fb7185'};margin-bottom:6px;">
            ${isVictory ? '🏆 VICTORY!! WAVE 10 制覇！' : '💀 GAME OVER'}
          </h2>
          <p style="color:var(--muted);font-size:13px;margin:0 0 18px;">
            ${isVictory ? '運命のルーレット魔王を撃破しました！エンドレスモードでさらなるインフレを目指せます。' : `WAVE ${this.engine.wave} で力尽きました。`}
          </p>

          <div class="rules-strip" style="text-align:left;">
            <div class="rule-card"><strong>到達WAVE</strong>${this.engine.wave} (Lv.${this.engine.level})</div>
            <div class="rule-card"><strong>総撃破数</strong>${this.engine.stats.kills} 体</div>
            <div class="rule-card"><strong>最大単発ダメージ</strong>${this.engine.stats.biggestHit}</div>
            <div class="rule-card"><strong>最多成立役</strong>${topHandName}</div>
          </div>

          <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-top:16px;">
            ${isVictory ? '<button id="btn-endless" class="btn-primary">🔥 エンドレスモードへ (Wave 11+)</button>' : ''}
            <button id="btn-restart" class="${isVictory ? 'btn-secondary' : 'btn-primary'}">タイトルに戻る</button>
          </div>
        </div>
      </div>
    `;
  }

  private bindDynamicEvents(): void {
    this.root.querySelector('#btn-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      if (this.engine.phase === 'combat') this.engine.phase = 'paused';
      this.syncUI();
    });

    this.root.querySelector('#btn-close-guide')?.addEventListener('click', () => {
      this.showGuideModal = false;
      if (this.engine.phase === 'paused') this.engine.phase = 'combat';
      this.syncUI();
    });

    this.root.querySelector('#btn-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.renderFull();
    });

    this.root.querySelector('#btn-pause')?.addEventListener('click', () => {
      this.engine.togglePause();
    });

    this.root.querySelector('#btn-resume')?.addEventListener('click', () => {
      this.engine.togglePause();
    });

    this.root.querySelector('#btn-quit')?.addEventListener('click', () => {
      this.engine.phase = 'title';
      this.syncUI();
    });

    this.root.querySelector('#btn-endless')?.addEventListener('click', () => {
      this.engine.continueEndlessMode();
    });

    this.root.querySelector('#btn-restart')?.addEventListener('click', () => {
      this.engine.phase = 'title';
      this.syncUI();
    });

    this.root.querySelectorAll('[data-perk]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-perk');
        if (id) this.engine.chooseLevelUpPerk(id);
      });
    });

    this.bindCombatTrayEvents();
  }

  private bindCombatTrayEvents(): void {
    this.root.querySelectorAll('[data-die-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-die-idx'));
        this.engine.toggleLock(idx);
      });
    });

    this.root.querySelector('#btn-autohold')?.addEventListener('click', () => {
      this.engine.toggleAutoHold();
    });

    this.root.querySelector('#btn-dash')?.addEventListener('click', () => {
      this.engine.triggerDash();
    });
  }
}
