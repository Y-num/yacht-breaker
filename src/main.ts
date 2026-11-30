import './style.css';
import { SurvivorEngine } from './game/engine';
import { ArenaRenderer } from './game/renderer';
import { SurvivorUI } from './ui/app';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const engine = new SurvivorEngine();
const renderer = new ArenaRenderer(canvas);
const ui = new SurvivorUI(uiRoot, engine, canvas);

renderer.resize();
window.addEventListener('resize', () => renderer.resize());

let lastTime = performance.now();

function loop(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  engine.update(dt);
  renderer.render(engine, engine.phase === 'combat' ? dt : 0);
  ui.tickFrame();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
