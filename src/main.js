// NEON RUSH — entry point.

import { Game } from './game/Game.js';

try {
  const container = document.getElementById('app');
  new Game(container);
} catch (err) {
  const el = document.getElementById('boot-error');
  el.style.display = 'flex';
  el.textContent = 'BOOT FAILURE :: ' + (err && err.message ? err.message : String(err)) +
    ' — a WebGL2-capable browser is required.';
  console.error(err);
}
