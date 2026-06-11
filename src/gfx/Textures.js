// Textures — all textures are generated procedurally on 2D canvas. Zero assets.

import * as THREE from 'three';

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Highway floor: dark with glowing lane grid lines. Tiles vertically. */
export function makeHighwayTexture() {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#05030f';
    g.fillRect(0, 0, w, h);
    // lane divider verticals (5 lines for 4 lanes)
    for (let i = 0; i <= 4; i++) {
      const x = (i / 4) * w;
      const grad = g.createLinearGradient(x - 6, 0, x + 6, 0);
      grad.addColorStop(0, 'rgba(0,240,255,0)');
      grad.addColorStop(0.5, 'rgba(0,240,255,0.42)');
      grad.addColorStop(1, 'rgba(0,240,255,0)');
      g.fillStyle = grad;
      g.fillRect(x - 6, 0, 12, h);
    }
    // horizontal beat rungs
    for (let j = 0; j < 4; j++) {
      const y = (j / 4) * h;
      const grad = g.createLinearGradient(0, y - 4, 0, y + 4);
      grad.addColorStop(0, 'rgba(138,43,255,0)');
      grad.addColorStop(0.5, 'rgba(138,43,255,0.22)');
      grad.addColorStop(1, 'rgba(138,43,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, y - 4, w, 8);
    }
    // faint center sheen
    const sheen = g.createLinearGradient(0, 0, w, 0);
    sheen.addColorStop(0, 'rgba(0,0,0,0)');
    sheen.addColorStop(0.5, 'rgba(40,80,160,0.10)');
    sheen.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, w, h);
  });
}

/** Note face: solid neon bar — opaque core, dark outline, white center stripe.
 *  High contrast against the floor; lane hue comes from instance color. */
export function makeNoteTexture() {
  const tex = canvasTexture(256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const r = 26;
    const x = 14, y = 16, bw = w - 28, bh = h - 32;
    const rr = (xx, yy, ww, hh, rad) => {
      g.beginPath();
      g.moveTo(xx + rad, yy);
      g.arcTo(xx + ww, yy, xx + ww, yy + hh, rad);
      g.arcTo(xx + ww, yy + hh, xx, yy + hh, rad);
      g.arcTo(xx, yy + hh, xx, yy, rad);
      g.arcTo(xx, yy, xx + ww, yy, rad);
      g.closePath();
    };
    // 1) dark backing plate — keeps the note readable over glowing floor
    rr(x - 6, y - 6, bw + 12, bh + 12, r + 6);
    g.fillStyle = 'rgba(2,2,10,0.92)';
    g.fill();
    // 2) solid colored body (white → takes pure lane color)
    rr(x, y, bw, bh, r);
    g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(255,255,255,0.9)';
    g.shadowBlur = 10;
    g.fill();
    g.shadowBlur = 0;
    // 3) inner shading for 3D-bar feel
    const shade = g.createLinearGradient(0, y, 0, y + bh);
    shade.addColorStop(0, 'rgba(255,255,255,0)');
    shade.addColorStop(0.55, 'rgba(0,0,20,0.18)');
    shade.addColorStop(1, 'rgba(0,0,30,0.45)');
    rr(x, y, bw, bh, r);
    g.fillStyle = shade;
    g.fill();
    // 4) bright white center stripe — strong hit-point cue
    const sy = y + bh / 2 - 8;
    const stripe = g.createLinearGradient(x, 0, x + bw, 0);
    stripe.addColorStop(0, 'rgba(255,255,255,0.1)');
    stripe.addColorStop(0.5, 'rgba(255,255,255,1)');
    stripe.addColorStop(1, 'rgba(255,255,255,0.1)');
    g.fillStyle = stripe;
    g.fillRect(x + 10, sy, bw - 20, 16);
    // 5) crisp dark outline
    rr(x, y, bw, bh, r);
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(0,0,12,0.85)';
    g.stroke();
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Receptor ring at the judgment line. */
export function makeReceptorTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 5;
    g.shadowColor = 'rgba(255,255,255,0.9)';
    g.shadowBlur = 12;
    // hex ring
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = cx + Math.cos(a) * 46, y = cy + Math.sin(a) * 46;
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath();
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, 8, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fill();
  });
}

/** Soft round particle. */
export function makeParticleTexture() {
  return canvasTexture(64, 64, (g, w, h) => {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
}

/** Judgment-line beam. */
export function makeBeamTexture() {
  return canvasTexture(64, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.85, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0.95)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
}

/** Dynamic text sprite (combo counter, judgment popups). Returns {texture, update(text,color)}. */
export function makeTextSprite(maxW = 512, maxH = 256) {
  const c = document.createElement('canvas');
  c.width = maxW; c.height = maxH;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  function update(text, color = '#ffffff', sub = '', subColor = '#00f0ff') {
    g.clearRect(0, 0, maxW, maxH);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${sub ? 120 : 150}px 'Courier New', monospace`;
    g.shadowColor = color;
    g.shadowBlur = 28;
    g.fillStyle = '#ffffff';
    g.fillText(text, maxW / 2, sub ? maxH / 2 - 30 : maxH / 2);
    g.shadowBlur = 16;
    g.fillStyle = color;
    g.globalAlpha = 0.65;
    g.fillText(text, maxW / 2, sub ? maxH / 2 - 30 : maxH / 2);
    g.globalAlpha = 1;
    if (sub) {
      g.font = `700 44px 'Courier New', monospace`;
      g.shadowColor = subColor;
      g.shadowBlur = 14;
      g.fillStyle = subColor;
      g.fillText(sub, maxW / 2, maxH / 2 + 70);
    }
    tex.needsUpdate = true;
  }
  return { texture: tex, update };
}
