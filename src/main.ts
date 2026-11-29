import './style.css';
import { AutoBattlerEngine } from './game/engine';
import { BattleRenderer } from './game/renderer';
import { AppUI } from './ui/app';

const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
const engine = new AutoBattlerEngine();
const renderer = new BattleRenderer(canvas);
const ui = new AppUI(engine, renderer);

renderer.resize();
window.addEventListener('resize', () => renderer.resize());

let lastNow = performance.now();

function frame(now: number): void {
  const dt = (now - lastNow) / 1000;
  lastNow = now;

  if (engine.phase === 'expedition') {
    engine.update(dt);
    renderer.render(engine, dt);
    ui.tickFrame();
  } else if (engine.phase === 'boss_relic' || engine.phase === 'gameover') {
    renderer.render(engine, 0);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
