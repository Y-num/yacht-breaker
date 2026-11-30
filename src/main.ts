import './style.css';
import { SurvivorEngine } from './game/engine';
import { ArenaRenderer } from './game/renderer';
import { GameAppUI } from './ui/app';

const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
const engine = new SurvivorEngine();
const renderer = new ArenaRenderer(canvas);
const ui = new GameAppUI(engine, renderer, canvas);

renderer.resize();
window.addEventListener('resize', () => renderer.resize());

let lastTime = performance.now();

function loop(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  if (engine.phase === 'combat') {
    engine.update(dt);
    renderer.render(engine, dt);
    ui.tickFrame();
  } else if (engine.phase === 'paused' || engine.phase === 'gameover') {
    renderer.render(engine, 0);
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
