import type { AutoBattlerEngine } from './engine';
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

    // Scale virtual 420x215 stage cleanly to fit canvas while filling background
    const scale = Math.min(w / STAGE_W, h / STAGE_H);
    const offsetX = (w - STAGE_W * scale) / 2;
    const offsetY = (h - STAGE_H * scale) / 2;

    this.drawBiomeBackdrop(ctx, w, h, engine.distance);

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
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (biomeIdx === 0) {
      grad.addColorStop(0, '#09131f');
      grad.addColorStop(1, '#112233');
    } else if (biomeIdx === 1) {
      grad.addColorStop(0, '#1c0c12');
      grad.addColorStop(1, '#2b1419');
    } else {
      grad.addColorStop(0, '#120b24');
      grad.addColorStop(1, '#1e1136');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  private drawGroundAndMarkers(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    const groundY = 184;

    // Distant parallax pillars
    const scroll = engine.distance * 8;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.07)';
    for (let i = -1; i < 7; i++) {
      const px = ((i * 85 - (scroll * 0.35) % 85) + 600) % 510 - 45;
      ctx.fillRect(px, 38, 22, groundY - 38);
    }

    // Ground floor
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(0, groundY, STAGE_W, STAGE_H - groundY);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(STAGE_W, groundY);
    ctx.stroke();

    // Scrolling ground ticks
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    for (let i = -1; i < 12; i++) {
      const tx = ((i * 42 - scroll % 42) + 504) % 504 - 42;
      ctx.fillRect(tx, groundY + 8, 14, 3);
    }

    // World-space Tombstone for Previous Run (prevLastDistance)
    if (engine.prevLastDistance > 0) {
      const rel = (engine.prevLastDistance - engine.distance) * 9 + engine.heroX;
      if (rel > -40 && rel < STAGE_W + 40) {
        ctx.save();
        ctx.fillStyle = engine.passedLastRecord ? '#38bdf8' : '#64748b';
        ctx.fillRect(rel - 9, groundY - 24, 18, 24);
        ctx.beginPath();
        ctx.arc(rel, groundY - 24, 9, Math.PI, 0);
        ctx.fill();
        ctx.font = '700 9px system-ui, sans-serif';
        ctx.fillStyle = '#bae6fd';
        ctx.textAlign = 'center';
        ctx.fillText(`🚩前回 ${engine.prevLastDistance}m`, rel, groundY - 38);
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
        ctx.textAlign = 'center';
        ctx.fillText(`👑最高 ${engine.prevBestDistance}m`, rel, groundY - 40);
        ctx.restore();
      }
    }
  }

  private drawHero(ctx: CanvasRenderingContext2D, engine: AutoBattlerEngine): void {
    const bob = engine.isMarching ? Math.abs(Math.sin(this.time * 9)) * 4 : 0;
    const lunge = engine.heroAttackAnim * 12;
    const hx = engine.heroX + lunge;
    const hy = engine.heroY - bob;

    ctx.save();

    // Shield bubble
    if (engine.shield > 0) {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hx, hy - 4, 25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Cape
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.moveTo(hx - 6, hy - 12);
    ctx.lineTo(hx - 20 - (engine.isMarching ? 4 : 0), hy + 12);
    ctx.lineTo(hx - 4, hy + 10);
    ctx.closePath();
    ctx.fill();

    // Body & Visor
    ctx.fillStyle = engine.heroHitFlash > 0 ? '#ffffff' : '#38bdf8';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx, hy - 4, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Helmet visor slit
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(hx + 2, hy - 8, 10, 4);

    // HP & Shield bar above/below hero
    const bw = 48;
    const bx = engine.heroX - bw / 2;
    const by = 192;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(bx, by, bw * Math.max(0, engine.hp / engine.maxHp), 5);

    ctx.font = '800 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    const hpText =
      engine.shield > 0
        ? `HP ${engine.hp} (+🛡️${engine.shield})`
        : `HP ${engine.hp}/${engine.maxHp}`;
    ctx.fillText(hpText, engine.heroX, by + 16);

    ctx.restore();
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, engine: AutoBattlerEngine): void {
    for (const e of engine.enemies) {
      this.drawSingleEnemy(ctx, e);
    }
  }

  private drawSingleEnemy(ctx: CanvasRenderingContext2D, e: EnemyUnit): void {
    ctx.save();
    const fill = e.hitFlash > 0 ? '#ffffff' : e.color;
    ctx.fillStyle = fill;
    ctx.strokeStyle = e.isBoss ? '#fef08a' : e.isElite ? '#fbbf24' : '#0f172a';
    ctx.lineWidth = e.isBoss || e.isElite ? 2.5 : 2;

    if (e.isBoss) {
      // Spiked Dragon Boss silhouette
      ctx.beginPath();
      ctx.arc(e.x, e.y - 8, e.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Horns
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(e.x - 14, e.y - e.radius - 4);
      ctx.lineTo(e.x - 24, e.y - e.radius - 20);
      ctx.lineTo(e.x - 4, e.y - e.radius - 8);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(e.x + 14, e.y - e.radius - 4);
      ctx.lineTo(e.x + 24, e.y - e.radius - 20);
      ctx.lineTo(e.x + 4, e.y - e.radius - 8);
      ctx.fill();
    } else if (e.archetype === 'knight' || e.isElite) {
      const r = e.radius;
      ctx.fillRect(e.x - r, e.y - r, r * 2, r * 2);
      ctx.strokeRect(e.x - r, e.y - r, r * 2, r * 2);
    } else {
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Angry eyes
    ctx.fillStyle = '#0f172a';
    const eyeY = e.isBoss ? e.y - 12 : e.y - 3;
    ctx.fillRect(e.x - 8, eyeY, 4, 4);
    ctx.fillRect(e.x - 1, eyeY, 4, 4);

    // HP bar + Attack timer bar
    const bw = Math.max(34, e.radius * 2);
    const bx = e.x - bw / 2;
    const by = (e.isBoss ? e.y - 8 : e.y) - e.radius - 14;

    ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
    ctx.fillStyle = e.isBoss ? '#f43f5e' : '#ef4444';
    ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);

    if (e.shield > 0) {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(bx, by - 3, Math.min(bw, (e.shield / e.maxHp) * bw), 2.5);
    }

    // Attack cooldown windup line
    const atkPct = Math.max(0, 1 - e.attackCd / e.attackInterval);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx, by + 5, bw * atkPct, 2);

    // Status badges (Poison / Burn / Shock)
    const badges: string[] = [];
    if (e.poison > 0) badges.push(`☠️${e.poison}`);
    if (e.burn > 0) badges.push(`🔥${e.burn}`);
    if (e.shock > 0) badges.push(`⚡${e.shock}`);
    if (badges.length > 0) {
      ctx.font = '700 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(badges.join(' '), e.x, by - 6);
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
      const y = p.y + (p.ty - p.y) * t - arc;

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
      ctx.arc(s.x, s.y, s.radius * (1.2 - 0.3 * alpha), -0.8, 1.8);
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
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawChestAnims(
    ctx: CanvasRenderingContext2D,
    engine: AutoBattlerEngine
  ): void {
    ctx.textAlign = 'center';
    ctx.font = '16px system-ui, sans-serif';
    for (const ch of engine.chestAnims) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ch.life * 2);
      ctx.fillText(ch.icon, ch.x, ch.y);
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
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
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
    ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 1.5;
    ctx.fillRect(30, 10, STAGE_W - 60, 24);
    ctx.strokeRect(30, 10, STAGE_W - 60, 24);

    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = b.color;
    ctx.textAlign = 'center';
    ctx.fillText(b.text, STAGE_W / 2, 26);
    ctx.restore();
  }
}
