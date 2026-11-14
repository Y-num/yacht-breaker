import { ARENA_H, ARENA_W, GameEngine } from './engine';
import type { Enemy } from './types';

export class GameRenderer {
  private ctx: CanvasRenderingContext2D;
  private time = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(engine: GameEngine, dt: number): void {
    this.time += dt;
    const ctx = this.ctx;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Clear outer void
    ctx.fillStyle = '#06090e';
    ctx.fillRect(0, 0, vw, vh);

    // Camera centered on player (+ screen shake)
    let shakeX = 0;
    let shakeY = 0;
    if (engine.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * engine.shakeIntensity * 2;
      shakeY = (Math.random() - 0.5) * engine.shakeIntensity * 2;
    }

    const camX = engine.playerX - vw / 2 + shakeX;
    const camY = engine.playerY - vh / 2 + shakeY;

    ctx.save();
    ctx.translate(-camX, -camY);

    this.drawArenaFloor(ctx, camX, camY, vw, vh);
    this.drawPickups(ctx, engine);
    this.drawMeteors(ctx, engine);
    this.drawExplosions(ctx, engine);
    this.drawSlashRings(ctx, engine);
    this.drawLasers(ctx, engine);
    this.drawEnemies(ctx, engine);
    this.drawPlayer(ctx, engine);
    this.drawProjectiles(ctx, engine);
    this.drawParticles(ctx, engine);
    this.drawFloatingTexts(ctx, engine);

    ctx.restore();

    // Draw Boss top health bar in screen space if a boss is active
    const activeBoss = engine.enemies.find((e) => e.isBoss);
    if (activeBoss) {
      this.drawBossHudBar(ctx, vw, activeBoss);
    }

    // Draw floating touch/drag virtual thumbstick
    if (engine.joystickVisual) {
      this.drawVirtualJoystick(ctx, engine.joystickVisual);
    }
  }

  private drawArenaFloor(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    vw: number,
    vh: number
  ): void {
    // Casino felt floor
    ctx.fillStyle = '#0b141a';
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Subtle felt grid
    const gridSize = 80;
    const startX = Math.max(0, Math.floor(camX / gridSize) * gridSize);
    const endX = Math.min(ARENA_W, camX + vw + gridSize);
    const startY = Math.max(0, Math.floor(camY / gridSize) * gridSize);
    const endY = Math.min(ARENA_H, camY + vh + gridSize);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += gridSize) {
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let y = startY; y <= endY; y += gridSize) {
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.stroke();

    // Subtle diamond suit emblems on felt intersections
    ctx.fillStyle = 'rgba(250, 204, 21, 0.04)';
    for (let x = startX; x <= endX; x += gridSize * 2) {
      for (let y = startY; y <= endY; y += gridSize * 2) {
        ctx.beginPath();
        ctx.moveTo(x, y - 6);
        ctx.lineTo(x + 5, y);
        ctx.lineTo(x, y + 6);
        ctx.lineTo(x - 5, y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Glowing casino table border
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, ARENA_W - 4, ARENA_H - 4);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, ARENA_W - 12, ARENA_H - 12);
  }

  private drawPickups(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const bob = Math.sin(this.time * 5) * 2;
    for (const p of engine.pickups) {
      if (p.kind === 'xp') {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 6 + bob);
        ctx.lineTo(p.x + 5, p.y + bob);
        ctx.lineTo(p.x, p.y + 6 + bob);
        ctx.lineTo(p.x - 5, p.y + bob);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(p.x - 1.5, p.y - 1.5 + bob, 3, 3);
      } else if (p.kind === 'gold') {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(p.x, p.y + bob, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#a16207';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(p.x - 3, p.y - 2 + bob, 4, 0, Math.PI * 2);
        ctx.arc(p.x + 3, p.y - 2 + bob, 4, 0, Math.PI * 2);
        ctx.lineTo(p.x, p.y + 6 + bob);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawMeteors(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const m of engine.meteors) {
      const progress = 1 - m.delay / m.maxDelay;
      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(251, 113, 133, 0.18)';
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius * progress, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawExplosions(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const ex of engine.explosions) {
      const t = 1 - ex.life / ex.maxLife;
      const alpha = 1 - t;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ex.color;
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, ex.radius * (0.45 + 0.55 * t), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4 * alpha;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSlashRings(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const ring of engine.slashRings) {
      const alpha = ring.life / ring.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 10 * alpha + 3;
      ctx.beginPath();
      const spin = this.time * 12 + ring.angleOffset;
      ctx.arc(ring.x, ring.y, ring.radius, spin, spin + Math.PI * 1.45);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3 * alpha;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.radius - 4, spin + 0.3, spin + Math.PI * 1.3);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawLasers(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const l of engine.lasers) {
      const alpha = l.life / l.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.width * alpha;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = l.width * 0.42 * alpha;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const e of engine.enemies) {
      ctx.save();

      // Charger/Boss dash telegraph line
      if (e.aiState === 'windup') {
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
        ctx.lineWidth = e.radius * 0.7;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + e.dashDirX * 260, e.y + e.dashDirY * 260);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const fill =
        e.hitFlash > 0
          ? '#ffffff'
          : e.kind === 'slime'
            ? '#ec4899'
            : e.kind === 'charger'
              ? '#ef4444'
              : e.kind === 'shooter'
                ? '#a855f7'
                : e.kind === 'golem'
                  ? '#64748b'
                  : e.kind === 'boss_5'
                    ? '#dc2626'
                    : '#eab308';

      ctx.fillStyle = fill;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;

      if (e.kind === 'charger') {
        // Spiked square die enemy
        ctx.translate(e.x, e.y);
        ctx.rotate(this.time * 2);
        ctx.fillRect(-e.radius, -e.radius, e.radius * 2, e.radius * 2);
        ctx.strokeRect(-e.radius, -e.radius, e.radius * 2, e.radius * 2);
      } else if (e.kind === 'shooter') {
        // Diamond caster
        ctx.beginPath();
        ctx.moveTo(e.x, e.y - e.radius);
        ctx.lineTo(e.x + e.radius, e.y);
        ctx.lineTo(e.x, e.y + e.radius);
        ctx.lineTo(e.x - e.radius, e.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Boss crown & rotating aura
      if (e.isBoss) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(
          e.x,
          e.y,
          e.radius + 9 + Math.sin(this.time * 6) * 3,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }

      // Eyes (not rotated with charger)
      if (e.kind !== 'charger') {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(e.x - e.radius * 0.32, e.y - e.radius * 0.15, Math.max(2, e.radius * 0.14), 0, Math.PI * 2);
        ctx.arc(e.x + e.radius * 0.32, e.y - e.radius * 0.15, Math.max(2, e.radius * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }

      // Non-boss damaged HP bar
      if (!e.isBoss && e.hp < e.maxHp) {
        const bw = e.radius * 2;
        const bx = e.x - bw / 2;
        const by = e.y - e.radius - 9;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(bx, by, bw, 4);
        ctx.fillStyle = '#fb7185';
        ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
      }

      ctx.restore();
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const px = engine.playerX;
    const py = engine.playerY;

    ctx.save();

    // Subtle magnet radius ring
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px, py, engine.magnetRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Roll cycle ring around player
    const progress = engine.rollTimer / engine.getEffectiveRollInterval();
    ctx.strokeStyle =
      engine.rollStep === 2 ? 'rgba(250, 204, 21, 0.65)' : 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px, py, engine.playerRadius + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    // Invulnerability blink
    if (engine.invulnTimer > 0 && Math.floor(this.time * 20) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    // Orbiting mini-dice showing dice count
    const diceCount = engine.dice.length;
    for (let i = 0; i < diceCount; i++) {
      const a = this.time * 2.4 + (i * Math.PI * 2) / diceCount;
      const ox = px + Math.cos(a) * 30;
      const oy = py + Math.sin(a) * 30;
      ctx.fillStyle = engine.dice[i].locked ? '#facc15' : '#f8fafc';
      ctx.fillRect(ox - 3.5, oy - 3.5, 7, 7);
    }

    // Player body (neon diamond gambler)
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px, py, engine.playerRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner die pip core
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();

    // Facing indicator
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(
      px + Math.cos(engine.facingAngle) * (engine.playerRadius + 1),
      py + Math.sin(engine.facingAngle) * (engine.playerRadius + 1),
      4,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.restore();
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const p of engine.projectiles) {
      if (p.trail.length > 1) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.radius * 0.9;
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        for (const pt of p.trail) {
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = p.fromEnemy ? '#fb7185' : p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const pt of engine.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of engine.floatingTexts) {
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      const fontSize = Math.round(14 * ft.scale);
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private drawBossHudBar(
    ctx: CanvasRenderingContext2D,
    vw: number,
    boss: Enemy
  ): void {
    const barW = Math.min(460, vw - 48);
    const x = (vw - barW) / 2;
    const y = vw <= 680 ? 116 : 68;
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(x - 4, y - 4, barW + 8, 22);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(x, y, barW * Math.max(0, boss.hp / boss.maxHp), 14);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, barW, 14);

    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.fillText(
      `👑 ${boss.name ?? 'BOSS'}  ${Math.max(0, boss.hp)} / ${boss.maxHp}`,
      vw / 2,
      y - 11
    );
    ctx.restore();
  }

  private drawVirtualJoystick(
    ctx: CanvasRenderingContext2D,
    joy: { originX: number; originY: number; curX: number; curY: number }
  ): void {
    const maxR = 46;
    const dx = joy.curX - joy.originX;
    const dy = joy.curY - joy.originY;
    const dist = Math.hypot(dx, dy);
    const clampDist = Math.min(maxR, dist);
    const knobX =
      dist > 0 ? joy.originX + (dx / dist) * clampDist : joy.originX;
    const knobY =
      dist > 0 ? joy.originY + (dy / dist) * clampDist : joy.originY;

    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, maxR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.beginPath();
    ctx.arc(knobX, knobY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
