import { FLOOR_BIOMES } from './catalog';
import { ARENA_H, ARENA_W, type SurvivorEngine } from './engine';
import {
  ENEMY_SPRITE_SPECS,
  HERO_SPRITE_SPEC,
  getLoadedImage,
  preloadBattleSprites,
  type AnimClip,
  type SpriteSheetSpec,
} from './sprites';
import type { ArenaEnemy, LootRarity } from './types';

const RARITY_COLORS: Record<LootRarity, string> = {
  common: '#cbd5e1',
  rare: '#38bdf8',
  epic: '#d946ef',
  mythic: '#facc15',
};

export class ArenaRenderer {
  private ctx: CanvasRenderingContext2D;
  private time = 0;
  private viewW = 400;
  private viewH = 300;
  private biomePatterns: Array<CanvasPattern | null> = [];

  constructor(private canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D context unavailable');
    this.ctx = c;
    preloadBattleSprites();
    this.biomePatterns = FLOOR_BIOMES.map((b) =>
      this.createBiomeTilePattern(b.bg, b.slab, b.highlight)
    );
  }

  private createBiomeTilePattern(
    bg: string,
    slab: string,
    highlight: string
  ): CanvasPattern | null {
    if (typeof document === 'undefined') return null;
    const tile = document.createElement('canvas');
    tile.width = 64;
    tile.height = 64;
    const tctx = tile.getContext('2d');
    if (!tctx) return null;

    tctx.fillStyle = bg;
    tctx.fillRect(0, 0, 64, 64);

    tctx.fillStyle = slab;
    tctx.fillRect(2, 2, 28, 28);
    tctx.fillRect(34, 2, 28, 28);
    tctx.fillRect(2, 34, 18, 28);
    tctx.fillRect(24, 34, 38, 28);

    tctx.fillStyle = highlight;
    tctx.fillRect(4, 4, 24, 2);
    tctx.fillRect(36, 4, 24, 2);
    tctx.fillRect(26, 36, 34, 2);

    tctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    tctx.fillRect(0, 31, 64, 2);
    tctx.fillRect(31, 0, 2, 32);
    tctx.fillRect(21, 32, 2, 32);

    return this.ctx.createPattern(tile, 'repeat');
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = rect.width;
    this.viewH = rect.height;
    this.canvas.width = Math.floor(rect.width * dpr);
    this.canvas.height = Math.floor(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(engine: SurvivorEngine, dt: number): void {
    this.time += dt * engine.speedMult;
    const ctx = this.ctx;
    const vw = this.viewW;
    const vh = this.viewH;
    if (vw <= 0 || vh <= 0) return;

    const biomeIdx = (engine.floor - 1) % FLOOR_BIOMES.length;
    const biome = FLOOR_BIOMES[biomeIdx];

    ctx.fillStyle = '#060910';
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

    this.drawArenaFloor(ctx, biomeIdx, biome.border);
    this.drawHazards(ctx, engine);
    this.drawGroundLoots(ctx, engine);
    this.drawBlastRings(ctx, engine);
    this.drawLasers(ctx, engine);
    this.drawChainArcs(ctx, engine);
    this.drawEntitiesYSorted(ctx, engine, camX, camY, vw, vh);
    this.drawOrbitalWeapons(ctx, engine);
    this.drawProjectiles(ctx, engine);
    this.drawPopups(ctx, engine);

    ctx.restore();

    // Screen-space Boss bar, Banner & Virtual Thumbstick
    const activeBoss = engine.enemies.find((e) => e.isBoss);
    if (activeBoss) {
      this.drawBossBar(ctx, vw, activeBoss);
    }

    if (engine.banner) {
      this.drawBanner(ctx, vw, engine.banner.text, engine.banner.color);
    }

    if (engine.joystickVisual) {
      this.drawJoystick(ctx, engine.joystickVisual);
    }
  }

  private drawArenaFloor(
    ctx: CanvasRenderingContext2D,
    biomeIdx: number,
    borderColor: string
  ): void {
    const pat = this.biomePatterns[biomeIdx];
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    } else {
      ctx.fillStyle = '#121926';
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, ARENA_W - 4, ARENA_H - 4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 14;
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

  private drawGroundLoots(
    ctx: CanvasRenderingContext2D,
    engine: SurvivorEngine
  ): void {
    const bob = Math.sin(this.time * 6) * 3.5;

    for (const gl of engine.groundLoots) {
      const beamColor = RARITY_COLORS[gl.rarity];
      const beamH =
        gl.rarity === 'mythic'
          ? 74
          : gl.rarity === 'epic'
            ? 56
            : gl.rarity === 'rare'
              ? 40
              : 24;

      ctx.save();

      // Ground glow ellipse
      ctx.fillStyle = beamColor;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.ellipse(gl.x, gl.y + 8, 15, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Vertical Diablo-style loot pillar!
      const grad = ctx.createLinearGradient(gl.x, gl.y + 6, gl.x, gl.y - beamH);
      grad.addColorStop(0, beamColor);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalAlpha = gl.rarity === 'common' ? 0.35 : 0.68;
      ctx.fillStyle = grad;
      const bw = gl.rarity === 'mythic' ? 14 : 10;
      ctx.fillRect(gl.x - bw / 2, gl.y - beamH, bw, beamH + 6);

      ctx.globalAlpha = 1;
      const img = getLoadedImage(gl.sprite);
      if (img) {
        const sz = gl.rarity === 'mythic' ? 30 : 26;
        ctx.drawImage(img, gl.x - sz / 2, gl.y - sz / 2 + bob, sz, sz);
      } else {
        ctx.fillStyle = beamColor;
        ctx.beginPath();
        ctx.arc(gl.x, gl.y + bob, 8, 0, Math.PI * 2);
        ctx.fill();
      }

      if (gl.rarity === 'mythic') {
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0,0,0,0.9)';
        ctx.lineWidth = 3;
        ctx.strokeText(gl.label, gl.x, gl.y - 18 + bob);
        ctx.fillStyle = beamColor;
        ctx.fillText(gl.label, gl.x, gl.y - 18 + bob);
      }

      ctx.restore();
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
    for (const e of visibleEnemies) list.push({ y: e.y, kind: 'enemy', e });
    list.sort((a, b) => a.y - b.y);

    for (const item of list) {
      if (item.kind === 'hero') this.drawHeroSprite(ctx, engine);
      else this.drawEnemySprite(ctx, item.e);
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
    if (flipHoriz) ctx.scale(-1, 1);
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
      frameIdx = Math.min(clip.frames - 1, Math.floor((1 - engine.attackAnim) * clip.frames));
    }

    const drew = this.drawSheetFrame(
      ctx,
      spec,
      clip,
      frameIdx,
      px,
      py - bob,
      !engine.facingLeft,
      0.92
    );

    if (!drew) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, engine.playerRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (engine.shield > 0) {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py - 4, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const bw = 46;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.fillRect(px - bw / 2 - 1, py + 18, bw + 2, 6);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(px - bw / 2, py + 19, bw * Math.max(0, engine.hp / engine.maxHp), 4);
    if (engine.shield > 0) {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(px - bw / 2, py + 16, bw * Math.min(1, engine.shield / engine.maxHp), 2.5);
    }

    ctx.restore();
  }

  private drawEnemySprite(ctx: CanvasRenderingContext2D, e: ArenaEnemy): void {
    ctx.save();

    if (e.aiState === 'windup') {
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
      ctx.lineWidth = e.radius * 0.75;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + e.dashDirX * 210, e.y + e.dashDirY * 210);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (e.isElite || e.isBoss) {
      ctx.strokeStyle = e.isBoss ? 'rgba(244, 63, 94, 0.75)' : 'rgba(250, 204, 21, 0.65)';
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

    const scale = e.isBoss ? 1.02 : e.isElite ? 0.9 : 0.84;
    const drew = this.drawSheetFrame(ctx, spec, clip, frameIdx, e.x, e.y, e.facingLeft, scale);

    if (!drew) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (e.poison > 0 || e.burn > 0) {
      const pipY = e.y - e.radius - 11;
      if (e.poison > 0) {
        ctx.fillStyle = '#c084fc';
        ctx.beginPath();
        ctx.arc(e.x - (e.burn > 0 ? 4 : 0), pipY, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.burn > 0) {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(e.x + (e.poison > 0 ? 4 : 0), pipY, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (!e.isBoss && e.hp < e.maxHp) {
      const bw = Math.max(26, e.radius * 1.8);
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
      if (!w || (w.weaponId !== 'iron_shield' && w.weaponId !== 'evo_aegis')) continue;
      const orbs = engine.getOrbitalPositions(w);
      for (const orb of orbs) {
        ctx.save();
        ctx.fillStyle =
          w.weaponId === 'evo_aegis'
            ? 'rgba(45, 212, 191, 0.3)'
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
        ctx.arc(-p.radius * 0.35, 0, p.radius, -1.08, 1.08);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-p.radius * 0.3, 0, p.radius * 0.92, -0.88, 0.88);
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
            const sz = p.radius * 1.85;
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
      ctx.lineWidth = l.width * 0.42 * alpha;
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
    const visible =
      engine.popups.length > 22 ? engine.popups.slice(-22) : engine.popups;
    for (const pop of visible) {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      const sz = Math.round(13 * pop.scale);
      ctx.font = `800 ${sz}px system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  private drawBossBar(
    ctx: CanvasRenderingContext2D,
    vw: number,
    boss: ArenaEnemy
  ): void {
    const barW = Math.min(360, vw - 32);
    const x = (vw - barW) / 2;
    const y = 52;

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.fillRect(x - 3, y - 3, barW + 6, 18);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(x, y, barW * Math.max(0, boss.hp / boss.maxHp), 12);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, barW, 12);

    ctx.font = '800 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(`👑 ${boss.name}  ${Math.max(0, boss.hp)}/${boss.maxHp}`, vw / 2, y - 7);
    ctx.restore();
  }

  private drawBanner(
    ctx: CanvasRenderingContext2D,
    vw: number,
    text: string,
    color: string
  ): void {
    ctx.save();
    ctx.font = '900 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.lineWidth = 4;
    ctx.strokeText(text, vw / 2, 82);
    ctx.fillStyle = color;
    ctx.fillText(text, vw / 2, 82);
    ctx.restore();
  }

  private drawJoystick(
    ctx: CanvasRenderingContext2D,
    joy: { originX: number; originY: number; curX: number; curY: number }
  ): void {
    const rect = this.canvas.getBoundingClientRect();
    const ox = joy.originX - rect.left;
    const oy = joy.originY - rect.top;
    const cx = joy.curX - rect.left;
    const cy = joy.curY - rect.top;

    const maxR = 42;
    const dx = cx - ox;
    const dy = cy - oy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const kx = dist > 0 ? ox + (dx / dist) * clamped : ox;
    const ky = dist > 0 ? oy + (dy / dist) * clamped : oy;

    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox, oy, maxR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.beginPath();
    ctx.arc(kx, ky, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
