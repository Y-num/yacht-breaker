import { ARENA_H, ARENA_W, type SurvivorEngine } from './engine';
import {
  CHEST_SHEET_SPEC,
  ENEMY_SPRITE_SPECS,
  HERO_SPRITE_SPEC,
  getLoadedImage,
  preloadBattleSprites,
  type AnimClip,
  type SpriteSheetSpec,
} from './sprites';
import type { ArenaEnemy } from './types';

export class ArenaRenderer {
  private ctx: CanvasRenderingContext2D;
  private time = 0;
  private floorPattern: CanvasPattern | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D context unavailable');
    this.ctx = c;
    preloadBattleSprites();
    this.floorPattern = this.buildPixelStonePattern();
  }

  private buildPixelStonePattern(): CanvasPattern | null {
    if (typeof document === 'undefined') return null;
    const tile = document.createElement('canvas');
    tile.width = 64;
    tile.height = 64;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;

    // Base dark dungeon slate
    tctx.fillStyle = '#121926';
    tctx.fillRect(0, 0, 64, 64);

    // Cobblestone slabs
    tctx.fillStyle = '#182232';
    tctx.fillRect(2, 2, 28, 28);
    tctx.fillRect(34, 2, 28, 28);
    tctx.fillRect(2, 34, 18, 28);
    tctx.fillRect(24, 34, 38, 28);

    // Pixel highlights & subtle moss accents
    tctx.fillStyle = '#202d42';
    tctx.fillRect(4, 4, 24, 2);
    tctx.fillRect(36, 4, 24, 2);
    tctx.fillRect(26, 36, 34, 2);

    tctx.fillStyle = '#0c111a';
    tctx.fillRect(0, 31, 64, 2);
    tctx.fillRect(31, 0, 2, 32);
    tctx.fillRect(21, 32, 2, 32);

    tctx.fillStyle = 'rgba(52, 211, 153, 0.08)';
    tctx.fillRect(6, 24, 4, 4);
    tctx.fillRect(48, 54, 6, 4);

    return this.ctx.createPattern(tile, 'repeat');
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

  public render(engine: SurvivorEngine, dt: number): void {
    this.time += dt;
    const ctx = this.ctx;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, vw, vh);

    let shakeX = 0;
    let shakeY = 0;
    if (engine.shakeTimer > 0) {
      shakeX = (Math.random() - 0.5) * engine.shakeIntensity * 2;
      shakeY = (Math.random() - 0.5) * engine.shakeIntensity * 2;
    }

    const camX = engine.playerX - vw / 2 + shakeX;
    const camY = engine.playerY - vh / 2 + shakeY;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(-camX, -camY);

    this.drawArenaFloor(ctx);
    this.drawHazards(ctx, engine);
    this.drawPickups(ctx, engine);
    this.drawBlastRings(ctx, engine);
    this.drawLasers(ctx, engine);
    this.drawChainArcs(ctx, engine);
    this.drawEntitiesYSorted(ctx, engine, camX, camY, vw, vh);
    this.drawOrbitalWeapons(ctx, engine);
    this.drawProjectiles(ctx, engine);
    this.drawPopups(ctx, engine);

    ctx.restore();

    // Screen-space indicators: off-screen chest pointers, boss HP bar, banner, joystick
    this.drawOffscreenChestIndicators(ctx, engine, camX, camY, vw, vh);

    const activeBoss = engine.enemies.find((e) => e.isBoss);
    if (activeBoss) {
      this.drawBossBar(ctx, vw, activeBoss);
    }

    if (engine.banner) {
      this.drawCenterBanner(ctx, vw, engine.banner.text, engine.banner.color);
    }

    if (engine.joystickVisual) {
      this.drawJoystick(ctx, engine.joystickVisual);
    }
  }

  private drawArenaFloor(ctx: CanvasRenderingContext2D): void {
    if (this.floorPattern) {
      ctx.fillStyle = this.floorPattern;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    } else {
      ctx.fillStyle = '#121926';
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    // Glowing arena boundary
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, ARENA_W - 4, ARENA_H - 4);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, ARENA_W - 16, ARENA_H - 16);
  }

  private drawHazards(ctx: CanvasRenderingContext2D, engine: SurvivorEngine): void {
    for (const hz of engine.hazards) {
      const alpha = Math.min(0.55, (hz.life / hz.maxLife) * 0.7);
      ctx.save();
      ctx.globalAlpha = alpha;
      const grad = ctx.createRadialGradient(hz.x, hz.y, 6, hz.x, hz.y, hz.radius);
      grad.addColorStop(0, '#fde047');
      grad.addColorStop(0.55, '#f97316');
      grad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D, engine: SurvivorEngine): void {
    const bob = Math.sin(this.time * 5) * 2.5;
    const chestImg = getLoadedImage(CHEST_SHEET_SPEC.src);

    for (const pk of engine.pickups) {
      if (pk.kind === 'xp') {
        ctx.fillStyle = pk.value >= 12 ? '#facc15' : '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(pk.x, pk.y - 6 + bob * 0.5);
        ctx.lineTo(pk.x + 5, pk.y + bob * 0.5);
        ctx.lineTo(pk.x, pk.y + 6 + bob * 0.5);
        ctx.lineTo(pk.x - 5, pk.y + bob * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(pk.x - 1.5, pk.y - 1.5 + bob * 0.5, 3, 3);
      } else if (pk.kind === 'heart') {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(pk.x - 3.5, pk.y - 2 + bob, 4.5, 0, Math.PI * 2);
        ctx.arc(pk.x + 3.5, pk.y - 2 + bob, 4.5, 0, Math.PI * 2);
        ctx.lineTo(pk.x, pk.y + 7 + bob);
        ctx.closePath();
        ctx.fill();
      } else if (pk.kind === 'chest') {
        // Golden beacon aura + pixel-art chest sprite!
        ctx.save();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.beginPath();
        ctx.arc(pk.x, pk.y, 24 + Math.sin(this.time * 6) * 4, 0, Math.PI * 2);
        ctx.fill();

        if (chestImg) {
          const frame = Math.floor(this.time * 4) % 2; // closed gleaming frames 0..1
          const dw = 44;
          const dh = (CHEST_SHEET_SPEC.frameH / CHEST_SHEET_SPEC.frameW) * dw;
          ctx.drawImage(
            chestImg,
            frame * CHEST_SHEET_SPEC.frameW,
            0,
            CHEST_SHEET_SPEC.frameW,
            CHEST_SHEET_SPEC.frameH,
            pk.x - dw / 2,
            pk.y - dh * 0.65 + bob,
            dw,
            dh
          );
        } else {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(pk.x - 12, pk.y - 10, 24, 20);
        }
        ctx.restore();
      }
    }
  }

  private drawEntitiesYSorted(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine,
    camX: number,
    camY: number,
    vw: number,
    vh: number
  ): void {
    // Cull off-screen enemies with generous margin for large boss sprites
    const margin = 120;
    const visibleEnemies = engine.enemies.filter(
      (e) =>
        e.x >= camX - margin &&
        e.x <= camX + vw + margin &&
        e.y >= camY - margin &&
        e.y <= camY + vh + margin
    );

    type DrawItem = { y: number; kind: 'hero' } | { y: number; kind: 'enemy'; e: ArenaEnemy };
    const list: DrawItem[] = [{ y: engine.playerY, kind: 'hero' }];
    for (const e of visibleEnemies) {
      list.push({ y: e.y, kind: 'enemy', e });
    }
    list.sort((a, b) => a.y - b.y);

    for (const item of list) {
      if (item.kind === 'hero') {
        this.drawHeroSprite(ctx, engine);
      } else {
        this.drawEnemySprite(ctx, item.e);
      }
    }
  }

  private drawSheetFrame(
    ctx: CanvasRenderingContext2D,
    spec: SpriteSheetSpec,
    clip: AnimClip,
    frameIdx: number,
    cx: number,
    cy: number,
    flipHoriz: boolean,
    scaleOverride = 1.0
  ): boolean {
    const img = getLoadedImage(spec.src);
    if (!img) return false;

    const col = clip.startCol + (frameIdx % clip.frames);
    const sx = col * spec.frameW;
    const sy = clip.row * spec.frameH;

    const drawH = spec.drawHeight * scaleOverride;
    const drawW = (spec.frameW / spec.frameH) * drawH;
    const anchorY = drawH * spec.footAnchorY;

    ctx.save();
    ctx.translate(cx, cy + 12);
    if (flipHoriz) {
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      img,
      sx,
      sy,
      spec.frameW,
      spec.frameH,
      -drawW / 2,
      -anchorY,
      drawW,
      drawH
    );
    ctx.restore();
    return true;
  }

  private drawHeroSprite(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine
  ): void {
    const px = engine.playerX;
    const py = engine.playerY;
    const bob = engine.isMoving ? Math.abs(Math.sin(this.time * 13)) * 3 : 0;

    ctx.save();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(px, py + 14, 18, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    if (engine.invulnTimer > 0 && Math.floor(this.time * 20) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    const spec = HERO_SPRITE_SPEC;
    let clip = spec.idle;
    let frameIdx = Math.floor(this.time * (engine.isMoving ? 12 : clip.fps));
    if (engine.attackAnim > 0) {
      clip = spec.attack;
      frameIdx = Math.min(
        clip.frames - 1,
        Math.floor((1 - engine.attackAnim) * clip.frames)
      );
    }

    // hero.png natively faces LEFT -> flip when facing RIGHT (!facingLeft)
    const drew = this.drawSheetFrame(
      ctx,
      spec,
      clip,
      frameIdx,
      px,
      py - bob,
      !engine.facingLeft,
      0.95
    );

    if (!drew) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, engine.playerRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shield bubble
    if (engine.shield > 0) {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.13)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py - 4, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Compact world HP bar right under hero's feet
    const bw = 44;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
    ctx.fillRect(px - bw / 2 - 1, py + 19, bw + 2, 6);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(px - bw / 2, py + 20, bw * Math.max(0, engine.hp / engine.maxHp), 4);
    if (engine.shield > 0) {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(
        px - bw / 2,
        py + 17,
        bw * Math.min(1, engine.shield / engine.maxHp),
        2.5
      );
    }

    ctx.restore();
  }

  private drawEnemySprite(ctx: CanvasRenderingContext2D, e: ArenaEnemy): void {
    ctx.save();

    // Charger/Boss dash telegraph line!
    if (e.aiState === 'windup') {
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
      ctx.lineWidth = e.radius * 0.75;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + e.dashDirX * 220, e.y + e.dashDirY * 220);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Elite / Boss golden ring under feet
    if (e.isElite || e.isBoss) {
      ctx.strokeStyle = e.isBoss ? 'rgba(244, 63, 94, 0.7)' : 'rgba(250, 204, 21, 0.65)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + 12, e.radius * 1.1, e.radius * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + 11, e.radius * 0.8, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const spec = ENEMY_SPRITE_SPECS[e.archetype];
    let clip = spec.idle;
    let frameIdx = Math.floor((this.time + e.id * 0.17) * clip.fps);

    if (e.attackAnim > 0) {
      clip = spec.attack;
      frameIdx = Math.min(clip.frames - 1, Math.floor((1 - e.attackAnim) * clip.frames));
    } else if (e.hitFlash > 0.3) {
      clip = spec.hit;
      frameIdx = Math.floor(this.time * clip.fps);
    }

    // Monster sheets natively face RIGHT -> flip when facingLeft is true!
    const scale = e.isBoss ? 1.05 : e.isElite ? 0.92 : 0.86;
    const drew = this.drawSheetFrame(
      ctx,
      spec,
      clip,
      frameIdx,
      e.x,
      e.y,
      e.facingLeft,
      scale
    );

    if (!drew) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Status tint overlay icons (Poison / Burn)
    if (e.poison > 0 || e.burn > 0) {
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const statusStr = `${e.poison > 0 ? '☠️' : ''}${e.burn > 0 ? '🔥' : ''}`;
      ctx.fillText(statusStr, e.x, e.y - e.radius - 10);
    }

    // Damaged HP bar for non-bosses
    if (!e.isBoss && e.hp < e.maxHp) {
      const bw = Math.max(28, e.radius * 1.8);
      const bx = e.x - bw / 2;
      const by = e.y - e.radius - 8;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.fillRect(bx, by, bw, 4);
      ctx.fillStyle = e.isElite ? '#facc15' : '#fb7185';
      ctx.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 4);
    }

    ctx.restore();
  }

  private drawOrbitalWeapons(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine
  ): void {
    for (const w of engine.deck) {
      if (w.weaponId !== 'iron_shield' && w.weaponId !== 'evo_aegis') continue;
      const orbs = engine.getOrbitalPositions(w);
      for (const orb of orbs) {
        ctx.save();
        ctx.fillStyle =
          w.weaponId === 'evo_aegis'
            ? 'rgba(45, 212, 191, 0.28)'
            : 'rgba(52, 211, 153, 0.22)';
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
        ctx.fill();

        const img = getLoadedImage(orb.sprite);
        if (img) {
          const sz = orb.radius * 1.85;
          ctx.drawImage(img, orb.x - sz / 2, orb.y - sz / 2, sz, sz);
        }
        ctx.restore();
      }
    }
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine
  ): void {
    for (const p of engine.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      if (p.style === 'slash_wave') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(-p.radius * 0.35, 0, p.radius, -1.05, 1.05);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-p.radius * 0.3, 0, p.radius * 0.92, -0.85, 0.85);
        ctx.stroke();
      } else if (p.style === 'boomerang') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 1.5);
        ctx.stroke();

        if (p.sprite) {
          const img = getLoadedImage(p.sprite);
          if (img) {
            const sz = p.radius * 1.8;
            ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
          }
        }
      } else if (p.style === 'arrow' || p.style === 'dagger') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.radius * 1.4, 0);
        ctx.lineTo(-p.radius, -p.radius * 0.55);
        ctx.lineTo(-p.radius * 0.5, 0);
        ctx.lineTo(-p.radius, p.radius * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, -1.5, p.radius, 3);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawBlastRings(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine
  ): void {
    for (const b of engine.blastRings) {
      const t = 1 - b.life / b.maxLife;
      const alpha = 1 - t;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * (0.4 + 0.6 * t), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3 * alpha;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawLasers(ctx: CanvasRenderingContext2D, engine: SurvivorEngine): void {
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
      ctx.lineWidth = l.width * 0.4 * alpha;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawChainArcs(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine
  ): void {
    for (const arc of engine.chainArcs) {
      const alpha = arc.life / arc.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      arc.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPopups(ctx: CanvasRenderingContext2D, engine: SurvivorEngine): void {
    ctx.textAlign = 'center';
    for (const pop of engine.popups) {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      const sz = Math.round(14 * pop.scale);
      ctx.font = `800 ${sz}px system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  private drawOffscreenChestIndicators(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine,
    camX: number,
    camY: number,
    vw: number,
    vh: number
  ): void {
    for (const pk of engine.pickups) {
      if (pk.kind !== 'chest') continue;
      if (
        pk.x >= camX + 30 &&
        pk.x <= camX + vw - 30 &&
        pk.y >= camY + 30 &&
        pk.y <= camY + vh - 30
      ) {
        continue;
      }

      const ang = Math.atan2(pk.y - engine.playerY, pk.x - engine.playerX);
      const pad = 42;
      const ix = Math.max(pad, Math.min(vw - pad, vw / 2 + Math.cos(ang) * (vw / 2 - pad)));
      const iy = Math.max(85, Math.min(vh - 110, vh / 2 + Math.sin(ang) * (vh / 2 - pad)));

      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ix, iy, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fef08a';
      ctx.fillText('📦', ix, iy);
      ctx.restore();
    }
  }

  private drawBossBar(
    ctx: CanvasRenderingContext2D,
    vw: number,
    boss: ArenaEnemy
  ): void {
    const barW = Math.min(420, vw - 40);
    const x = (vw - barW) / 2;
    const y = vw <= 680 ? 108 : 74;

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.fillRect(x - 4, y - 4, barW + 8, 20);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(x, y, barW * Math.max(0, boss.hp / boss.maxHp), 12);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, barW, 12);

    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(`👑 ${boss.name}  ${Math.max(0, boss.hp)}/${boss.maxHp}`, vw / 2, y - 9);
    ctx.restore();
  }

  private drawCenterBanner(
    ctx: CanvasRenderingContext2D,
    vw: number,
    text: string,
    color: string
  ): void {
    const y = vw <= 680 ? 146 : 112;
    ctx.save();
    ctx.font = '900 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.lineWidth = 4.5;
    ctx.strokeText(text, vw / 2, y);
    ctx.fillStyle = color;
    ctx.fillText(text, vw / 2, y);
    ctx.restore();
  }

  private drawJoystick(
    ctx: CanvasRenderingContext2D,
    joy: { originX: number; originY: number; curX: number; curY: number }
  ): void {
    const maxR = 46;
    const dx = joy.curX - joy.originX;
    const dy = joy.curY - joy.originY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const kx = dist > 0 ? joy.originX + (dx / dist) * clamped : joy.originX;
    const ky = dist > 0 ? joy.originY + (dy / dist) * clamped : joy.originY;

    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, maxR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.beginPath();
    ctx.arc(kx, ky, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
