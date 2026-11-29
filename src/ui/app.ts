import { sfx } from '../game/audio';
import {
  CARDS,
  EVOLUTION_RECIPES,
  MOD_CORES,
  RELICS,
  SANCTUARY_UPGRADES,
  TAG_LABELS,
} from '../game/catalog';
import { AutoBattlerEngine, MAX_LOOT_BAG, MAX_SOCKETS_PER_CARD } from '../game/engine';
import type { BattleRenderer } from '../game/renderer';
import { getUpgradeCost } from '../game/storage';
import type { RelicId, SanctuaryUpgradeId } from '../game/types';

type Selection =
  | { type: 'deck'; slot: number }
  | { type: 'loot'; uid: string }
  | null;

function iconImg(src: string, alt: string, sizeClass: '' | 'sm' | 'lg' = ''): string {
  const cls = sizeClass ? `pixel-icon ${sizeClass}` : 'pixel-icon';
  return `<img class="${cls}" src="${src}" alt="${alt}" />`;
}

export class AppUI {
  private selection: Selection = null;
  private showGuideModal = false;

  // Cached DOM references for 60fps smooth updates
  private shellEl: HTMLElement;
  private topBarEl: HTMLElement;
  private relicBarEl: HTMLElement;
  private workbenchEl: HTMLElement;
  private modalRootEl: HTMLElement;

  private distMainEl: HTMLElement | null = null;
  private progressFillEl: HTMLElement | null = null;
  private cdFillEls: Array<HTMLElement | null> = [];
  private deckSlotEls: Array<HTMLElement | null> = [];

  constructor(
    private engine: AutoBattlerEngine,
    private renderer: BattleRenderer
  ) {
    this.shellEl = document.getElementById('layout-shell')!;
    this.topBarEl = document.getElementById('top-bar')!;
    this.relicBarEl = document.getElementById('relic-bar')!;
    this.workbenchEl = document.getElementById('workbench-panel')!;
    this.modalRootEl = document.getElementById('modal-root')!;

    this.engine.onStateChange = () => this.syncUI();

    window.addEventListener('touchstart', () => sfx.unlock(), { passive: true });
    window.addEventListener('pointerdown', () => sfx.unlock(), { passive: true });

    this.syncUI();
  }

  /** Smooth 60fps updates for distance, boss bar, and card cooldowns */
  public tickFrame(): void {
    if (this.engine.phase === 'sanctuary') return;

    if (this.distMainEl) {
      this.distMainEl.textContent = `${Math.floor(this.engine.distance)}m`;
    }

    if (this.progressFillEl) {
      const pct = this.engine.distance % 100;
      this.progressFillEl.style.width = `${Math.min(100, pct)}%`;
    }

    for (let i = 0; i < this.engine.deck.length; i++) {
      const card = this.engine.deck[i];
      const fillEl = this.cdFillEls[i];
      const slotEl = this.deckSlotEls[i];
      if (card && fillEl) {
        const pct = Math.max(
          0,
          Math.min(100, ((card.cdTotal - card.cdRemaining) / card.cdTotal) * 100)
        );
        fillEl.style.width = `${pct}%`;
      }
      if (slotEl) {
        if (card && card.flashTimer > 0) {
          slotEl.classList.add('firing');
        } else {
          slotEl.classList.remove('firing');
        }
      }
    }
  }

  public syncUI(): void {
    if (this.selection?.type === 'loot') {
      const selUid = this.selection.uid;
      const stillThere = this.engine.lootBag.some((i) => i.uid === selUid);
      if (!stillThere) this.selection = null;
    } else if (this.selection?.type === 'deck') {
      if (this.selection.slot >= this.engine.deck.length) {
        this.selection = null;
      }
    }

    if (this.engine.phase === 'sanctuary') {
      this.shellEl.className = 'mode-sanctuary';
      this.renderSanctuary();
      this.renderModals();
      return;
    }

    const wasSanctuary = this.shellEl.classList.contains('mode-sanctuary');
    this.shellEl.className = 'mode-expedition';
    if (wasSanctuary) {
      requestAnimationFrame(() => this.renderer.resize());
    }

    this.renderExpeditionTopBar();
    this.renderRelicBar();
    this.renderWorkbench();
    this.renderModals();
  }

  private renderSanctuary(): void {
    const meta = this.engine.meta;

    const upgradesHtml = SANCTUARY_UPGRADES.map((u) => {
      const lv = meta.upgrades[u.id] ?? 0;
      const isMax = lv >= u.maxLevel;
      const cost = getUpgradeCost(u.id, lv);
      const canBuy = !isMax && meta.soulShards >= cost;

      return `
        <div class="upgrade-card">
          <div style="display:flex;align-items:center;gap:10px;">
            ${iconImg(u.sprite, u.name)}
            <div>
              <div style="font-size:13.5px;font-weight:900;">
                ${u.name} <span style="color:var(--cyan);font-size:11.5px;">Lv.${lv}/${u.maxLevel}</span>
              </div>
              <div style="font-size:11.5px;color:var(--muted);margin-top:3px;line-height:1.35;">
                ${u.desc(lv)}
              </div>
            </div>
          </div>
          <button
            class="btn-act ${canBuy ? 'gold' : ''}"
            data-buy-upgrade="${u.id}"
            ${!canBuy ? 'disabled' : ''}
            style="min-width:82px;text-align:center;"
          >
            ${isMax ? 'MAX' : `💎 ${cost}`}
          </button>
        </div>
      `;
    }).join('');

    this.workbenchEl.innerHTML = `
      <div class="hero-banner">
        <div class="game-title">⚔️ RELIC CHAIN</div>
        <div style="font-size:12px;color:var(--muted);margin-top:3px;">
          ドロップ品を合成・連鎖させ、前回の墓標を超えて進むオートバトラー
        </div>

        <div class="title-diorama" aria-hidden="true">
          <div class="diorama-sprite diorama-hero" style="background-image:url('./assets/chars/hero.png')"></div>
          <span style="font-size:16px;font-weight:900;color:var(--gold);padding-bottom:14px;">⚡VS⚡</span>
          <div class="diorama-sprite diorama-slime" style="background-image:url('./assets/monsters/slime.png')"></div>
          <div class="diorama-sprite diorama-dragon" style="background-image:url('./assets/monsters/dragon.png')"></div>
        </div>

        <div class="record-strip">
          <div class="record-box">
            <div class="record-label">🚩 前回の到達</div>
            <div class="record-val" style="color:var(--cyan);">${meta.lastDistance}m</div>
          </div>
          <div class="record-box">
            <div class="record-label">👑 過去最高記録</div>
            <div class="record-val" style="color:var(--gold);">${meta.bestDistance}m</div>
          </div>
          <div class="record-box">
            <div class="record-label">💎 ソウル結晶</div>
            <div class="record-val" style="color:#c084fc;">${meta.soulShards}</div>
          </div>
        </div>

        <button id="btn-start-exp" class="btn-depart">⚔️ 遠征に出発する</button>

        <div style="display:flex;justify-content:center;gap:8px;margin-top:10px;">
          <button id="btn-open-guide" class="ctrl-btn">📖 進化レシピ＆図鑑 (${meta.discoveredCards.length}/${Object.keys(CARDS).length})</button>
          <button id="btn-toggle-mute" class="ctrl-btn">${sfx.muted ? '🔇 消音中' : '🔊 効果音ON'}</button>
        </div>
      </div>

      <div>
        <div class="section-title">
          <span>🏛️ 遺物聖堂（永続強化・アンロック）</span>
          <span>次の遠征から常時発動</span>
        </div>
        <div class="upgrade-list">${upgradesHtml}</div>
      </div>
    `;

    this.workbenchEl.querySelector('#btn-start-exp')?.addEventListener('click', () => {
      sfx.unlock();
      this.selection = { type: 'deck', slot: 0 };
      this.engine.startExpedition();
    });

    this.workbenchEl.querySelector('#btn-open-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      this.renderModals();
    });

    this.workbenchEl.querySelector('#btn-toggle-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.renderSanctuary();
    });

    this.workbenchEl.querySelectorAll('[data-buy-upgrade]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-buy-upgrade') as SanctuaryUpgradeId;
        this.engine.buySanctuaryUpgrade(id);
      });
    });
  }

  private renderExpeditionTopBar(): void {
    const nextBossDist = (Math.floor(this.engine.distance / 100) + 1) * 100;
    const pct = this.engine.distance % 100;

    const lastBadge =
      this.engine.prevLastDistance > 0
        ? `<span style="color:${this.engine.passedLastRecord ? '#4ade80' : '#7dd3fc'};">🚩前回 ${this.engine.prevLastDistance}m${this.engine.passedLastRecord ? '✓' : ''}</span>`
        : '';

    this.topBarEl.innerHTML = `
      <div class="exp-header">
        <div class="dist-readout">
          <span id="dist-main" class="dist-main">${Math.floor(this.engine.distance)}m</span>
          <span class="dist-records">
            ${lastBadge}
            👑最高 ${Math.max(this.engine.prevBestDistance, Math.floor(this.engine.distance))}m
            | 💀次ボス ${nextBossDist}m
          </span>
        </div>
        <div class="ctrl-group">
          <button class="ctrl-btn ${this.engine.speedMult === 1 ? 'active' : ''}" data-spd="1">1x</button>
          <button class="ctrl-btn ${this.engine.speedMult === 2 ? 'active' : ''}" data-spd="2">2x</button>
          <button class="ctrl-btn ${this.engine.speedMult === 3 ? 'active' : ''}" data-spd="3">3x</button>
          <button id="btn-exp-pause" class="ctrl-btn ${this.engine.paused ? 'active' : ''}">${this.engine.paused ? '▶再開' : '⏸'}</button>
          <button id="btn-exp-guide" class="ctrl-btn" title="進化レシピ">📖</button>
          <button id="btn-exp-mute" class="ctrl-btn">${sfx.muted ? '🔇' : '🔊'}</button>
          <button id="btn-exp-retreat" class="ctrl-btn" title="帰還して結晶を持ち帰る">🏳️</button>
        </div>
      </div>
      <div class="progress-track">
        <div id="exp-progress-fill" class="progress-fill" style="width:${pct}%"></div>
      </div>
    `;

    this.distMainEl = this.topBarEl.querySelector('#dist-main');
    this.progressFillEl = this.topBarEl.querySelector('#exp-progress-fill');

    this.topBarEl.querySelectorAll('[data-spd]').forEach((el) => {
      el.addEventListener('click', () => {
        const s = Number(el.getAttribute('data-spd')) as 1 | 2 | 3;
        this.engine.setSpeed(s);
      });
    });

    this.topBarEl.querySelector('#btn-exp-pause')?.addEventListener('click', () => {
      this.engine.togglePause();
    });

    this.topBarEl.querySelector('#btn-exp-guide')?.addEventListener('click', () => {
      this.showGuideModal = true;
      this.renderModals();
    });

    this.topBarEl.querySelector('#btn-exp-mute')?.addEventListener('click', () => {
      sfx.muted = !sfx.muted;
      this.renderExpeditionTopBar();
    });

    this.topBarEl.querySelector('#btn-exp-retreat')?.addEventListener('click', () => {
      this.engine.retreatExpedition();
    });
  }

  private renderRelicBar(): void {
    const relicHtml =
      this.engine.relics.size === 0
        ? '<span style="color:var(--muted);">遺物なし（100mごとのボス撃破で獲得）</span>'
        : Array.from(this.engine.relics)
            .map((id) => {
              const r = RELICS[id];
              return `<span class="relic-badge" title="${r.name}: ${r.desc}">${iconImg(r.sprite, r.name, 'sm')} ${r.name}</span>`;
            })
            .join('');

    const totalBonusPct = Math.round(
      (this.engine.forgeAtkBonus +
        (this.engine.meta.upgrades.attack_power ?? 0) * 0.12 +
        this.engine.chaliceStacks * 0.01) *
        100
    );

    this.relicBarEl.innerHTML = `
      <div class="relic-icons">${relicHtml}</div>
      <div style="color:#4ade80;font-weight:800;white-space:nowrap;">鍛冶ATK +${totalBonusPct}%</div>
    `;
  }

  private renderWorkbench(): void {
    const deckCardsHtml = this.engine.deck
      .map((card, idx) => {
        const isSelected =
          this.selection?.type === 'deck' && this.selection.slot === idx;

        if (!card) {
          return `
            <button class="deck-slot empty ${isSelected ? 'selected' : ''}" data-deck-slot="${idx}">
              <span>枠 #${idx + 1}<br/>空きスロット</span>
            </button>
          `;
        }

        const def = CARDS[card.cardId];
        const tagInfo = TAG_LABELS[def.tag];
        const canEvo = Boolean(this.engine.getAvailableEvolution(idx));
        const canMerge = Boolean(this.engine.canStarMergeDeckCard(idx));
        const starsStr = '★'.repeat(card.stars);

        const socketsHtml = Array.from({ length: MAX_SOCKETS_PER_CARD }, (_, sIdx) => {
          const cId = card.cores[sIdx];
          if (!cId) return '<span class="core-pip empty-socket">◇</span>';
          const cDef = MOD_CORES[cId];
          return `<span class="core-pip" style="border-color:${cDef.color};display:inline-flex;align-items:center;gap:2px;">${iconImg(cDef.sprite, cDef.shortName, 'sm')}${cDef.shortName}</span>`;
        }).join('');

        let alertPill = '';
        if (canEvo) {
          alertPill = '<span class="alert-pill evo">✨進化可!</span>';
        } else if (canMerge) {
          alertPill = '<span class="alert-pill">⬆️★強化!</span>';
        }

        const cdPct = Math.max(
          0,
          Math.min(100, ((card.cdTotal - card.cdRemaining) / card.cdTotal) * 100)
        );

        return `
          <button
            class="deck-slot ${def.isEvolved ? 'mythic' : ''} ${isSelected ? 'selected' : ''}"
            data-deck-slot="${idx}"
          >
            ${alertPill}
            <div class="slot-top">
              <span style="color:${tagInfo.color};font-weight:800;">#${idx + 1} ${tagInfo.label}</span>
              <span class="slot-stars">${starsStr}</span>
            </div>
            <div class="slot-main">
              ${iconImg(def.sprite, def.name)}
              <span class="slot-name">${def.name}</span>
            </div>
            <div class="slot-cores">${socketsHtml}</div>
            <div class="cd-track">
              <div class="cd-fill" data-cd-slot="${idx}" style="width:${cdPct}%;background:${def.color}"></div>
            </div>
          </button>
        `;
      })
      .join('');

    const inspectorHtml = this.buildInspectorHtml();

    const lootTilesHtml = Array.from({ length: MAX_LOOT_BAG }, (_, idx) => {
      const item = this.engine.lootBag[idx];
      if (!item) {
        return `<div class="loot-tile empty"><span style="font-size:11px;">空き</span></div>`;
      }

      const isSelected =
        this.selection?.type === 'loot' && this.selection.uid === item.uid;

      if (item.kind === 'card') {
        const def = CARDS[item.card.cardId];
        const matchesDeck = this.engine.deck.some(
          (d) => d && d.cardId === item.card.cardId && d.stars < 3
        );
        return `
          <button class="loot-tile ${isSelected ? 'selected' : ''}" data-loot-uid="${item.uid}">
            ${matchesDeck ? '<span class="alert-pill">★合成</span>' : ''}
            ${iconImg(def.sprite, def.name)}
            <span class="loot-name" style="color:${def.color}">${def.name}</span>
          </button>
        `;
      } else {
        const cDef = MOD_CORES[item.coreId];
        const triggersEvo = this.engine.deck.some((d) =>
          d
            ? EVOLUTION_RECIPES.some(
                (r) => r.baseCardId === d.cardId && r.requiredCoreId === item.coreId
              )
            : false
        );
        return `
          <button class="loot-tile ${isSelected ? 'selected' : ''}" data-loot-uid="${item.uid}">
            ${triggersEvo ? '<span class="alert-pill evo">✨進化核</span>' : ''}
            ${iconImg(cDef.sprite, cDef.name)}
            <span class="loot-name" style="color:${cDef.color}">${cDef.name}</span>
          </button>
        `;
      }
    }).join('');

    this.workbenchEl.innerHTML = `
      <div>
        <div class="section-title">
          <span>⚡ アクティブ・デッキ（左→右の順で隣り合う連鎖が発動）</span>
          <span>タップで詳細・合成・並び替え</span>
        </div>
        <div class="deck-grid">${deckCardsHtml}</div>
      </div>

      ${inspectorHtml}

      <div>
        <div class="section-title">
          <span>🎒 戦利品バッグ (${this.engine.lootBag.length}/${MAX_LOOT_BAG})</span>
          <span>不要品は🔨分解で永続ATK強化＆HP回復！</span>
        </div>
        <div class="loot-grid">${lootTilesHtml}</div>
      </div>
    `;

    this.cdFillEls = this.engine.deck.map((_, i) =>
      this.workbenchEl.querySelector(`[data-cd-slot="${i}"]`)
    );
    this.deckSlotEls = this.engine.deck.map((_, i) =>
      this.workbenchEl.querySelector(`[data-deck-slot="${i}"]`)
    );

    this.bindWorkbenchEvents();
  }

  private buildInspectorHtml(): string {
    if (!this.selection) {
      return `
        <div class="inspector-card" style="opacity:0.8;">
          <div class="inspector-desc" style="color:var(--muted);">
            💡 上の<strong>デッキ枠</strong>または下の<strong>戦利品</strong>をタップすると、装備・コア装着・★合成・✨神話進化ができます。
          </div>
        </div>
      `;
    }

    if (this.selection.type === 'deck') {
      const slot = this.selection.slot;
      const card = this.engine.deck[slot];
      if (!card) {
        return `
          <div class="inspector-card">
            <div class="inspector-desc">空きスロット #${slot + 1} — 下の戦利品バッグからカードを選んで装備できます。</div>
          </div>
        `;
      }

      const def = CARDS[card.cardId];
      const evoRecipe = this.engine.getAvailableEvolution(slot);
      const canMerge = Boolean(this.engine.canStarMergeDeckCard(slot));

      const bagCores = this.engine.lootBag.filter((i) => i.kind === 'core');
      const attachCoreBtns = bagCores
        .map((i) => {
          if (i.kind !== 'core') return '';
          const cDef = MOD_CORES[i.coreId];
          return `<button class="btn-act cyan" data-attach-core="${i.uid}">${iconImg(cDef.sprite, cDef.shortName, 'sm')} ${cDef.shortName}を装着</button>`;
        })
        .join('');

      const detachBtns = card.cores
        .map((cId, cIdx) => {
          const cDef = MOD_CORES[cId];
          return `<button class="btn-act" data-detach-core="${cIdx}">${iconImg(cDef.sprite, cDef.shortName, 'sm')} ${cDef.shortName}を外す</button>`;
        })
        .join('');

      return `
        <div class="inspector-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:14px;color:${def.color};display:flex;align-items:center;gap:6px;">
              ${iconImg(def.sprite, def.name)} ${def.name} ${'★'.repeat(card.stars)} (CD ${card.cdTotal}s)
            </strong>
            ${card.buffNextMult > 1 ? `<span style="font-size:11px;color:var(--gold);font-weight:900;">次回威力 ×${card.buffNextMult}</span>` : ''}
          </div>
          <div class="inspector-desc">${def.desc}</div>
          ${def.chainDesc ? `<div class="inspector-chain">${def.chainDesc}</div>` : ''}
          <div class="action-row">
            ${
              evoRecipe
                ? `<button id="btn-do-evolve" class="btn-act gold">✨『${CARDS[evoRecipe.resultCardId].name}』へ神話進化！</button>`
                : ''
            }
            ${
              canMerge
                ? `<button id="btn-do-merge" class="btn-act gold">⬆️ 同名カードを合成して ★${card.stars + 1} へ強化！</button>`
                : ''
            }
            <button id="btn-move-left" class="btn-act" ${slot === 0 ? 'disabled' : ''}>◀ 左へ</button>
            <button id="btn-move-right" class="btn-act" ${slot >= this.engine.deck.length - 1 ? 'disabled' : ''}>右へ ▶</button>
            ${attachCoreBtns}
            ${detachBtns}
            <button id="btn-unequip" class="btn-act" ${this.engine.lootBag.length >= MAX_LOOT_BAG ? 'disabled' : ''}>バッグへ戻す</button>
          </div>
        </div>
      `;
    }

    const selUid = this.selection.uid;
    const item = this.engine.lootBag.find((i) => i.uid === selUid);
    if (!item) return '';

    if (item.kind === 'card') {
      const def = CARDS[item.card.cardId];
      const mergeSlot = this.engine.deck.findIndex(
        (d) => d && d.cardId === item.card.cardId && d.stars < 3
      );
      const hasEmptySlot = this.engine.deck.some((d) => d === null);

      const swapBtns = !hasEmptySlot
        ? this.engine.deck
            .map((d, idx) => {
              const curName = d ? CARDS[d.cardId].name : '空';
              return `<button class="btn-act" data-equip-slot="${idx}">枠#${idx + 1}(${curName})と入替</button>`;
            })
            .join('')
        : '';

      return `
        <div class="inspector-card">
          <strong style="font-size:14px;color:${def.color};display:flex;align-items:center;gap:6px;">
            ${iconImg(def.sprite, def.name)} 戦利品カード：${def.name} (CD ${def.cooldown}s)
          </strong>
          <div class="inspector-desc">${def.desc}</div>
          ${def.chainDesc ? `<div class="inspector-chain">${def.chainDesc}</div>` : ''}
          <div class="action-row">
            ${
              mergeSlot !== -1
                ? `<button class="btn-act gold" data-merge-into="${mergeSlot}">⬆️ 枠#${mergeSlot + 1}に重ねて★ランク強化！</button>`
                : ''
            }
            ${
              hasEmptySlot
                ? `<button id="btn-equip-empty" class="btn-act cyan">⚡ 空き枠に装備する</button>`
                : swapBtns
            }
            <button id="btn-salvage-loot" class="btn-act salvage">🔨 分解して鍛冶強化 (+ATK & HP回復)</button>
          </div>
        </div>
      `;
    } else {
      const cDef = MOD_CORES[item.coreId];
      const recipeHint = EVOLUTION_RECIPES.find((r) => r.requiredCoreId === item.coreId);

      const slotBtns = this.engine.deck
        .map((d, idx) => {
          if (!d) return '';
          const dDef = CARDS[d.cardId];
          const isEvoMatch = EVOLUTION_RECIPES.some(
            (r) => r.baseCardId === d.cardId && r.requiredCoreId === item.coreId
          );
          return `
            <button class="btn-act ${isEvoMatch ? 'gold' : 'cyan'}" data-socket-slot="${idx}">
              枠#${idx + 1} ${iconImg(dDef.sprite, dDef.name, 'sm')} ${dDef.name} に装着${isEvoMatch ? ' (✨進化可!)' : ''}
            </button>
          `;
        })
        .join('');

      return `
        <div class="inspector-card">
          <strong style="font-size:14px;color:${cDef.color};display:flex;align-items:center;gap:6px;">
            ${iconImg(cDef.sprite, cDef.name)} 改造コア：${cDef.name}
          </strong>
          <div class="inspector-desc">${cDef.desc}</div>
          ${recipeHint ? `<div class="inspector-chain">【進化レシピ】${recipeHint.hint}</div>` : ''}
          <div class="action-row">
            ${slotBtns || '<span style="font-size:12px;color:var(--muted);">装着できるカードがデッキにありません</span>'}
            <button id="btn-salvage-loot" class="btn-act salvage">🔨 分解して鍛冶強化 (+ATK & HP回復)</button>
          </div>
        </div>
      `;
    }
  }

  private bindWorkbenchEvents(): void {
    this.workbenchEl.querySelectorAll('[data-deck-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = Number(el.getAttribute('data-deck-slot'));
        this.selection = { type: 'deck', slot };
        this.renderWorkbench();
      });
    });

    this.workbenchEl.querySelectorAll('[data-loot-uid]').forEach((el) => {
      el.addEventListener('click', () => {
        const uid = el.getAttribute('data-loot-uid')!;
        this.selection = { type: 'loot', uid };
        this.renderWorkbench();
      });
    });

    if (this.selection?.type === 'deck') {
      const slot = this.selection.slot;

      this.workbenchEl.querySelector('#btn-do-evolve')?.addEventListener('click', () => {
        this.engine.evolveDeckCard(slot);
      });

      this.workbenchEl.querySelector('#btn-do-merge')?.addEventListener('click', () => {
        this.engine.starMergeDeckCard(slot);
      });

      this.workbenchEl.querySelector('#btn-move-left')?.addEventListener('click', () => {
        if (this.engine.swapDeckSlots(slot, slot - 1)) {
          this.selection = { type: 'deck', slot: slot - 1 };
          this.renderWorkbench();
        }
      });

      this.workbenchEl.querySelector('#btn-move-right')?.addEventListener('click', () => {
        if (this.engine.swapDeckSlots(slot, slot + 1)) {
          this.selection = { type: 'deck', slot: slot + 1 };
          this.renderWorkbench();
        }
      });

      this.workbenchEl.querySelectorAll('[data-attach-core]').forEach((el) => {
        el.addEventListener('click', () => {
          const uid = el.getAttribute('data-attach-core')!;
          this.engine.socketCoreToDeckCard(uid, slot);
        });
      });

      this.workbenchEl.querySelectorAll('[data-detach-core]').forEach((el) => {
        el.addEventListener('click', () => {
          const cIdx = Number(el.getAttribute('data-detach-core'));
          this.engine.unsocketCoreFromDeckCard(slot, cIdx);
        });
      });

      this.workbenchEl.querySelector('#btn-unequip')?.addEventListener('click', () => {
        this.engine.unequipDeckCard(slot);
      });
    } else if (this.selection?.type === 'loot') {
      const uid = this.selection.uid;

      this.workbenchEl.querySelector('#btn-equip-empty')?.addEventListener('click', () => {
        const emptyIdx = this.engine.deck.findIndex((d) => d === null);
        if (this.engine.equipLootCard(uid, emptyIdx >= 0 ? emptyIdx : undefined)) {
          this.selection = emptyIdx >= 0 ? { type: 'deck', slot: emptyIdx } : null;
          this.renderWorkbench();
        }
      });

      this.workbenchEl.querySelectorAll('[data-equip-slot]').forEach((el) => {
        el.addEventListener('click', () => {
          const slot = Number(el.getAttribute('data-equip-slot'));
          if (this.engine.equipLootCard(uid, slot)) {
            this.selection = { type: 'deck', slot };
            this.renderWorkbench();
          }
        });
      });

      this.workbenchEl.querySelectorAll('[data-merge-into]').forEach((el) => {
        el.addEventListener('click', () => {
          const slot = Number(el.getAttribute('data-merge-into'));
          if (this.engine.starMergeDeckCard(slot)) {
            this.selection = { type: 'deck', slot };
            this.renderWorkbench();
          }
        });
      });

      this.workbenchEl.querySelectorAll('[data-socket-slot]').forEach((el) => {
        el.addEventListener('click', () => {
          const slot = Number(el.getAttribute('data-socket-slot'));
          if (this.engine.socketCoreToDeckCard(uid, slot)) {
            this.selection = { type: 'deck', slot };
            this.renderWorkbench();
          }
        });
      });

      this.workbenchEl.querySelector('#btn-salvage-loot')?.addEventListener('click', () => {
        this.selection = null;
        this.engine.salvageLootItem(uid);
      });
    }
  }

  private renderModals(): void {
    if (this.showGuideModal) {
      const recipeRows = EVOLUTION_RECIPES.map((r) => {
        const base = CARDS[r.baseCardId];
        const core = MOD_CORES[r.requiredCoreId];
        const res = CARDS[r.resultCardId];
        const unlocked = this.engine.meta.discoveredCards.includes(r.resultCardId);
        return `
          <div style="background:var(--panel-alt);border:1px solid var(--border);border-radius:10px;padding:9px 11px;margin-bottom:7px;">
            <div style="font-size:13px;font-weight:900;color:${unlocked ? '#fde047' : '#e2e8f0'};display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${iconImg(base.sprite, base.name, 'sm')} ${base.name} ＋ ${iconImg(core.sprite, core.name, 'sm')} ${core.name} ➔ ✨ ${iconImg(res.sprite, res.name)} ${res.name}
            </div>
            <div style="font-size:11.5px;color:var(--muted);margin-top:4px;">${res.desc} / ${res.chainDesc ?? ''}</div>
          </div>
        `;
      }).join('');

      this.modalRootEl.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-sheet">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h3 style="margin:0;color:var(--gold);">📖 神話進化レシピ＆クレジット</h3>
              <button id="btn-close-modal" class="ctrl-btn">閉じる ✕</button>
            </div>
            <p style="font-size:12px;color:#cbd5e1;line-height:1.5;margin:0 0 12px;">
              ・<strong>同名カード</strong>をバッグから重ねると <strong>★2 → ★3</strong> へ威力強化！<br/>
              ・下の組み合わせの<strong>ベースカード＋対応コア</strong>が揃うと、<strong>✨神話進化</strong>ボタンが出現します。
            </p>
            ${recipeRows}
            <div style="margin-top:12px;padding-top:8px;border-top:1px solid var(--border);font-size:11px;color:var(--muted);">
              🎨 Sprites & Icons: Superpowers RPG Battle System Pack by Pixel-boy / Sparklin Labs (CC0 1.0 Public Domain)
            </div>
          </div>
        </div>
      `;

      this.modalRootEl.querySelector('#btn-close-modal')?.addEventListener('click', () => {
        this.showGuideModal = false;
        this.renderModals();
      });
      return;
    }

    if (this.engine.phase === 'boss_relic') {
      const picksHtml = this.engine.relicChoices
        .map((rId) => {
          const r = RELICS[rId];
          return `
            <button class="relic-pick-btn" data-pick-relic="${r.id}">
              <div style="font-size:15px;font-weight:900;color:var(--gold);margin-bottom:4px;display:flex;align-items:center;gap:8px;">
                ${iconImg(r.sprite, r.name)} ${r.name}
              </div>
              <div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${r.desc}</div>
            </button>
          `;
        })
        .join('');

      this.modalRootEl.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-sheet">
            <h3 style="margin:0;color:var(--gold);text-align:center;font-size:20px;">👑 ボス撃破！遺物を1つ選択</h3>
            <p style="text-align:center;font-size:12px;color:var(--muted);margin:6px 0 0;">選択するとHPも35%回復し、さらなる深淵へ進みます</p>
            <div class="relic-pick-grid">${picksHtml}</div>
          </div>
        </div>
      `;

      this.modalRootEl.querySelectorAll('[data-pick-relic]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.getAttribute('data-pick-relic') as RelicId;
          this.engine.chooseBossRelic(id);
        });
      });
      return;
    }

    if (this.engine.phase === 'gameover') {
      const reached = Math.floor(this.engine.distance);
      const beatLast =
        this.engine.prevLastDistance > 0 && reached > this.engine.prevLastDistance;

      this.modalRootEl.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-sheet" style="text-align:center;">
            <h2 style="margin:0;color:${beatLast ? '#facc15' : '#38bdf8'};font-size:24px;">
              ${beatLast ? '🎉 前回記録突破！遠征完了' : '⚔️ 遠征帰還'}
            </h2>
            <p style="font-size:12.5px;color:var(--muted);margin:6px 0 14px;">
              持ち帰ったソウル結晶💎で聖堂を強化し、次のチャレンジでさらに先へ進みましょう！
            </p>

            <div class="record-strip">
              <div class="record-box">
                <div class="record-label">今回の到達</div>
                <div class="record-val" style="color:var(--gold);">${reached}m</div>
              </div>
              <div class="record-box">
                <div class="record-label">前回記録</div>
                <div class="record-val">${this.engine.prevLastDistance}m</div>
              </div>
              <div class="record-box">
                <div class="record-label">獲得結晶</div>
                <div class="record-val" style="color:#c084fc;">+${this.engine.earnedShardsThisRun}💎</div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
              <button id="btn-go-sanctuary" class="btn-depart">🏛️ 遺物聖堂で永続強化する (所持 ${this.engine.meta.soulShards}💎)</button>
              <button id="btn-retry-now" class="ctrl-btn" style="padding:11px;">🔄 すぐもう一度出発する</button>
            </div>
          </div>
        </div>
      `;

      this.modalRootEl.querySelector('#btn-go-sanctuary')?.addEventListener('click', () => {
        this.engine.returnToSanctuary();
      });

      this.modalRootEl.querySelector('#btn-retry-now')?.addEventListener('click', () => {
        this.selection = { type: 'deck', slot: 0 };
        this.engine.startExpedition();
      });
      return;
    }

    this.modalRootEl.innerHTML = '';
  }
}
