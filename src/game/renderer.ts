import type { AutoBattlerEngine } from './engine';
import {
  BIOME_BG_SRCS,
  CHEST_SHEET_SPEC,
  ENEMY_SPRITE_SPECS,
  HERO_SPRITE_SPEC,
  getLoadedImage,
  preloadBattleSprites,
  type AnimClip,
  type SpriteSheetSpec,
} from './sprites';
import type { EnemyUnit } from './types';

const STAGE_W = 420;
const STAGE_H = 215;

export class BattleRenderer {
  private ctx: CanvasRenderingContext2D;
  private time = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D context unavailable');
    this.ctx = c;
    preloadBattleSprites();
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(rect.width * dpr);
    this.canvas.height = Math.floor(rect.height * dpr);
  }

  public render(engine: AutoBattlerEngine, dt: number): void {
    this.time += dt * (engine.paused ? 0 : engine.speedMult);
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === 0 || h === 0) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    this.drawBiomeBackdrop(ctx, w, h, engine.distance);

    const scale = Math.min(w / STAGE_W, h / STAGE_H);
    const offsetX = (w - STAGE_W * scale) / 2;
    const offsetY = (h - STAGE_H * scale) / 2;

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    this.drawGroundAndMarkers(ctx, engine);
    this.drawHero(ctx, engine);
    this.drawEnemies(ctx, engine);
    this.drawSlashes(ctx, engine);
    this.drawLightnings(ctx, engine);
    this.drawProjectiles(ctx, engine);
    this.drawChestAnims(ctx, engine);
    this.drawPopups(ctx, engine);
    this.drawBanner(ctx, engine);

    ctx.restore();
  }

  private drawBiomeBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    distance: number
  ): void {
    const biomeIdx = Math.floor(distance / 100) % 3;
    const bgImg = getLoadedImage(BIOME_BG_SRCS[biomeIdx]);

    if (bgImg) {
      // Cover-fit background with gentle horizontal parallax pan
      const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
      const drawH = Math.max(h, w / imgAspect);
      const drawW = drawH * imgAspect;
      const pan = ((distance * 3) % 60) - 30;
      const dx = (w - drawW) / 2 - pan * (w / STAGE_W) * 0.25;
      const dy = (h - drawH) * 0.55;
      ctx.drawImage(bgImg, dx, dy, drawW, drawH);

      // Subtle atmospheric dark gradient overlay so UI bars & numbers pop cleanly
      const vignette = ctx.createLinearGradient(0, 0, 0, h);
      vignette.addColorStop(0, 'rgba(5, 10, 20, 0.42)');
      vignette.addColorStop(0.6, 'rgba(5, 10, 20, 0.16)');
      vignette.addColorStop(1, 'rgba(5, 10, 20, 0.65)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#09131f');
      grad.addColorStop(1, '#112233');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawSpriteFrame(
    ctx: CanvasRenderingContext2D,
    spec: SpriteSheetSpec,
    clip: AnimClip,
    frameIdx: number,
    footX: number,
    footY: number
  ): boolean {
    const img = getLoadedImage(spec.src);
    if (!img) return false;

    const col = clip.startCol + (frameIdx % clip.frames);
    const sx = col * spec.frameW;
    const sy = clip.row * spec.frameH;

    const drawH = spec.drawHeight;
    const drawW = (spec.frameW / spec.frameH) * drawH;
    const anchorOffsetY = drawH * spec.footAnchorY;

    ctx.save();
    ctx.translate(footX, footY);
    if (spec.flipX) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      img,
      sx,
      sy,
      spec.frameW,
      spec.frameH,
      -drawW / 2,
      -anchorOffsetY,
      drawW,
      drawH
    );
    ctx.restore();
    return true;
  }

  private drawGroundShadow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rx: number,
    ry: number
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawGroundAndMarkers(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    const groundY = 182;
    const scroll = engine.distance * 8;

    // Subtle ground road strip & ticks
    ctx.fillStyle = 'rgba(8, 13, 24, 0.55)';
    ctx.fillRect(0, groundY + 2, STAGE_W, STAGE_H - groundY);

    ctx.fillStyle = 'rgba(248, 250, 252, 0.16)';
    for (let i = -1; i < 12; i++) {
      const tx = ((i * 42 - (scroll % 42)) + 504) % 504 - 42;
      ctx.fillRect(tx, groundY + 6, 12, 2);
    }

    // World-space Tombstone for Previous Run (prevLastDistance)
    if (engine.prevLastDistance > 0) {
      const rel = (engine.prevLastDistance - engine.distance) * 9 + engine.heroX;
      if (rel > -40 && rel < STAGE_W + 40) {
        ctx.save();
        this.drawGroundShadow(ctx, rel, groundY, 13, 4);
        ctx.fillStyle = engine.passedLastRecord ? '#38bdf8' : '#94a3b8';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rel, groundY - 18, 9, Math.PI, 0);
        ctx.lineTo(rel + 9, groundY);
        ctx.lineTo(rel - 9, groundY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Cross engraving
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(rel - 1, groundY - 21, 2, 11);
        ctx.fillRect(rel - 4, groundY - 18, 8, 2);

        ctx.font = '800 9px system-ui, sans-serif';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 2.5;
        ctx.textAlign = 'center';
        ctx.strokeText(`🚩前回 ${engine.prevLastDistance}m`, rel, groundY - 32);
        ctx.fillStyle = '#bae6fd';
        ctx.fillText(`🚩前回 ${engine.prevLastDistance}m`, rel, groundY - 32);
        ctx.restore();
      }
    }

    // World-space Golden Flag for Best Run (prevBestDistance)
    if (
      engine.prevBestDistance > 0 &&
      engine.prevBestDistance !== engine.prevLastDistance
    ) {
      const rel = (engine.prevBestDistance - engine.distance) * 9 + engine.heroX;
      if (rel > -40 && rel < STAGE_W + 40) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rel, groundY);
        ctx.lineTo(rel, groundY - 34);
        ctx.stroke();

        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(rel, groundY - 34);
        ctx.lineTo(rel + 16, groundY - 28);
        ctx.lineTo(rel, groundY - 22);
        ctx.closePath();
        ctx.fill();

        ctx.font = '800 9px system-ui, sans-serif';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 2.5;
        ctx.textAlign = 'center';
        ctx.strokeText(`👑最高 ${engine.prevBestDistance}m`, rel, groundY - 40);
        ctx.fillText(`👑最高 ${engine.prevBestDistance}m`, rel, groundY - 40);
        ctx.restore();
      }
    }
  }

  private drawHero(ctx: CanvasRenderingContext2D, engine: AutoBattlerEngine): void {
    const bob = engine.isMarching ? Math.abs(Math.sin(this.time * 10)) * 3.5 : 0;
    const lunge = engine.heroAttackAnim > 0 ? Math.sin(engine.heroAttackAnim * Math.PI) * 14 : 0;
    const hx = engine.heroX + lunge;
    const hy = engine.heroY - bob;

    ctx.save();
    this.drawGroundShadow(ctx, hx, engine.heroY, 22, 6);

    // Choose animation clip & frame
    const spec = HERO_SPRITE_SPEC;
    let clip = spec.idle;
    let frameIdx = Math.floor(this.time * clip.fps);

    if (engine.heroAttackAnim > 0) {
      clip = spec.attack;
      const progress = 1 - engine.heroAttackAnim;
      frameIdx = Math.min(clip.frames - 1, Math.floor(progress * clip.frames));
    } else if (engine.heroHitFlash > 0.35) {
      clip = spec.hit;
      frameIdx = Math.floor(this.time * clip.fps);
    }

    const drewSprite = this.drawSpriteFrame(ctx, spec, clip, frameIdx, hx, hy);
    if (!drewSprite) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(hx, hy - 20, 15, 0, Math.PI * 2);
      ctx.fill();
    }

    // Translucent emerald shield aura if shielded
    if (engine.shield > 0) {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.8)';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hx, hy - 28, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // HP & Shield readout below hero
    const bw = 56;
    const bx = engine.heroX - bw / 2;
    const by = 190;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(bx, by, bw * Math.max(0, engine.hp / engine.maxHp), 5);

    ctx.font = '800 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 2.5;
    const hpText =
      engine.shield > 0
        ? `HP ${engine.hp} (+🛡️${engine.shield})`
        : `HP ${engine.hp}/${engine.maxHp}`;
    ctx.strokeText(hpText, engine.heroX, by + 16);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(hpText, engine.heroX, by + 16);

    ctx.restore();
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, engine: AutoBattlerEngine): void {
    // Draw back-to-front so front enemy overlaps cleanly
    for (let i = engine.enemies.length - 1; i >= 0; i--) {
      this.drawSingleEnemy(ctx, engine.enemies[i], i);
    }
  }

  private drawSingleEnemy(
    ctx: CanvasRenderingContext2D,
    e: EnemyUnit,
    indexOffset: number
  ): void {
    ctx.save();

    const spec = ENEMY_SPRITE_SPECS[e.archetype];
    const lunge = e.attackAnim > 0 ? Math.sin(e.attackAnim * Math.PI) * 14 : 0;
    const ex = e.x - lunge;
    const ey = e.y;

    this.drawGroundShadow(
      ctx,
      ex,
      ey,
      e.isBoss ? 36 : e.isElite ? 28 : 18,
      e.isBoss ? 8 : 5
    );

    let clip = spec.idle;
    let frameIdx = Math.floor((this.time + indexOffset * 0.23) * clip.fps);

    if (e.attackAnim > 0) {
      clip = spec.attack;
      const progress = 1 - e.attackAnim;
      frameIdx = Math.min(clip.frames - 1, Math.floor(progress * clip.frames));
    } else if (e.hitFlash > 0) {
      clip = spec.hit;
      frameIdx = Math.floor(this.time * clip.fps);
    }

    const drew = this.drawSpriteFrame(ctx, spec, clip, frameIdx, ex, ey);
    if (!drew) {
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.arc(ex, ey - e.radius, e.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Overhead HP bar + Attack timer bar + Statuses
    const bw = e.isBoss ? 72 : e.isElite ? 54 : 38;
    const bx = ex - bw / 2;
    const topHeight = e.isBoss ? 88 : e.isElite ? 78 : Math.min(54, spec.drawHeight * 0.82);
    const by = Math.max(22, ey - topHeight);

    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
    ctx.fillStyle = e.isBoss ? '#f43f5e' : '#ef4444';
    ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 5);

    if (e.shield > 0) {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(bx, by - 3, Math.min(bw, (e.shield / e.maxHp) * bw), 2.5);
    }

    // Attack windup bar
    const atkPct = Math.max(0, 1 - e.attackCd / e.attackInterval);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx, by + 6, bw * atkPct, 2);

    // Status badges (Poison / Burn / Shock)
    const badges: string[] = [];
    if (e.poison > 0) badges.push(`☠️${e.poison}`);
    if (e.burn > 0) badges.push(`🔥${e.burn}`);
    if (e.shock > 0) badges.push(`⚡${e.shock}`);
    if (badges.length > 0) {
      ctx.font = '800 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.lineWidth = 2.5;
      ctx.strokeText(badges.join(' '), ex, by - 6);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(badges.join(' '), ex, by - 6);
    }

    ctx.restore();
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    for (const p of engine.projectiles) {
      const t = Math.min(1, p.progress);
      const x = p.x + (p.tx - p.x) * t;
      const arc = Math.sin(t * Math.PI) * p.arcHeight;
      const y = p.y - 18 + (p.ty - 24 - (p.y - 18)) * t - arc;

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, p.size * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawSlashes(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    for (const s of engine.slashes) {
      const alpha = s.life / s.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 5 * alpha;
      ctx.beginPath();
      ctx.arc(s.x, s.y - 26, s.radius * (1.2 - 0.3 * alpha), -0.8, 1.8);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawLightnings(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    for (const l of engine.lightnings) {
      const alpha = l.life / l.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = l.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      l.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y - 24);
        else ctx.lineTo(pt.x, pt.y - 24);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawChestAnims(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    const chestImg = getLoadedImage(CHEST_SHEET_SPEC.src);
    for (const ch of engine.chestAnims) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ch.life * 2);
      if (chestImg) {
        const progress = Math.max(0, Math.min(1, 1 - ch.life / 0.75));
        const frame = Math.min(
          CHEST_SHEET_SPEC.frames - 1,
          Math.floor(progress * CHEST_SHEET_SPEC.frames)
        );
        const dw = 42;
        const dh = (CHEST_SHEET_SPEC.frameH / CHEST_SHEET_SPEC.frameW) * dw;
        ctx.drawImage(
          chestImg,
          frame * CHEST_SHEET_SPEC.frameW,
          0,
          CHEST_SHEET_SPEC.frameW,
          CHEST_SHEET_SPEC.frameH,
          ch.x - dw / 2,
          ch.y - dh,
          dw,
          dh
        );
      } else {
        ctx.font = '16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(ch.icon, ch.x, ch.y);
      }
      ctx.restore();
    }
  }

  private drawPopups(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    ctx.textAlign = 'center';
    for (const pop of engine.popups) {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      const sz = Math.round(11 * pop.scale);
      ctx.font = `800 ${sz}px system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeText(pop.text, pop.x, pop.y - 20);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y - 20);
      ctx.restore();
    }
  }

  private drawBanner(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    if (!engine.bannerMessage) return;
    const b = engine.bannerMessage;
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 1.5;
    ctx.fillRect(24, 8, STAGE_W - 48, 24);
    ctx.strokeRect(24, 8, STAGE_W - 48, 24);

    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = b.color;
    ctx.textAlign = 'center';
    ctx.fillText(b.text, STAGE_W / 2, 24);
    ctx.restore();
  }
}
