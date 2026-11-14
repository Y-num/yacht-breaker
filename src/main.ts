import './style.css';
import { GameEngine } from './game/engine';
import { GameRenderer } from './game/renderer';
import { GameUI } from './ui/app';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const engine = new GameEngine();
const renderer = new GameRenderer(canvas);
const ui = new GameUI(uiRoot, engine, canvas);

renderer.resize();
window.addEventListener('resize', () => renderer.resize());

let lastTime = performance.now();

function loop(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  engine.update(dt);
  renderer.render(engine, dt);
  ui.tickFrame();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
