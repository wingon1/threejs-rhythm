// Environment — the neon void: starfield, audio-reactive city pillars,
// synthwave sun and an endless outer wireframe grid. Shared by menu + game.

import * as THREE from 'three';

const PILLAR_COUNT = 56;

export class Environment {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this._disposables = [];
    this.hue = 0;

    this._buildStars();
    this._buildSun();
    this._buildOuterGrid();
    this._buildPillars();
  }

  _track(o) { this._disposables.push(o); return o; }

  _buildStars() {
    const N = 900;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const r = 60 + Math.random() * 140;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * 90 - 8;
      pos[i * 3 + 2] = Math.sin(a) * r - 40;
      c.setHSL(0.5 + Math.random() * 0.35, 0.9, 0.55 + Math.random() * 0.4);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    const geo = this._track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = this._track(new THREE.PointsMaterial({
      size: 0.5, vertexColors: true, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    }));
    this.stars = new THREE.Points(geo, mat);
    this.group.add(this.stars);
  }

  _buildSun() {
    // banded synthwave sun on the horizon
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#ffd24a');
    grad.addColorStop(0.5, '#ff00d4');
    grad.addColorStop(1, '#8a2bff');
    g.fillStyle = grad;
    g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 6; i++) {
      const y = 128 + i * 18 + 6;
      g.fillRect(0, y, 256, 4 + i * 2.2);
    }
    const tex = this._track(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = this._track(new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity: 0.9
    }));
    const geo = this._track(new THREE.PlaneGeometry(34, 34));
    this.sun = new THREE.Mesh(geo, mat);
    this.sun.position.set(0, 9, -120);
    this.group.add(this.sun);
  }

  _buildOuterGrid() {
    const geo = this._track(new THREE.PlaneGeometry(300, 300, 46, 46));
    const mat = this._track(new THREE.MeshBasicMaterial({
      color: 0x1a2a66, wireframe: true, transparent: true, opacity: 0.5
    }));
    this.grid = new THREE.Mesh(geo, mat);
    this.grid.rotation.x = -Math.PI / 2;
    this.grid.position.set(0, -0.6, -80);
    this.group.add(this.grid);
  }

  _buildPillars() {
    const geo = this._track(new THREE.BoxGeometry(1.6, 1, 1.6));
    geo.translate(0, 0.5, 0); // grow upward from base
    const mat = this._track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85 }));
    this.pillars = new THREE.InstancedMesh(geo, mat, PILLAR_COUNT);
    this.pillars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pillars.frustumCulled = false;
    this.pillars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PILLAR_COUNT * 3), 3);
    this.group.add(this.pillars);

    this._pillarData = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < PILLAR_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (6 + Math.random() * 18);
      const z = -8 - (i / PILLAR_COUNT) * 110 + Math.random() * 4;
      const h = 2 + Math.random() * 11;
      this._pillarData.push({ x, z, h, phase: Math.random() * Math.PI * 2, band: Math.floor(Math.random() * 18) });
      dummy.position.set(x, -0.55, z);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      this.pillars.setMatrixAt(i, dummy.matrix);
    }
    this.pillars.instanceMatrix.needsUpdate = true;
    this._dummy = dummy;
    this._color = new THREE.Color();
  }

  /** fft: Uint8Array | null, feverTier shifts the palette. */
  update(t, dt, level, beatPhase, feverTier) {
    this.stars.rotation.y = t * 0.004;
    const beat = Math.pow(1 - beatPhase, 2.5);

    // palette: normal cyan/violet → fever gold/orange → fever2 rainbow drift
    let baseHue;
    if (feverTier === 2) baseHue = (t * 0.12) % 1;
    else if (feverTier === 1) baseHue = 0.09;
    else baseHue = 0.58;

    this.grid.material.color.setHSL(baseHue, 0.85, 0.18 + level * 0.25 + beat * 0.1);
    this.grid.material.opacity = 0.35 + level * 0.4;
    this.sun.material.opacity = 0.75 + level * 0.25;
    const ss = 1 + level * 0.06;
    this.sun.scale.set(ss, ss, 1);

    for (let i = 0; i < PILLAR_COUNT; i++) {
      const p = this._pillarData[i];
      const wob = Math.sin(t * 1.4 + p.phase) * 0.12;
      const energy = level * (0.7 + 0.6 * Math.sin(p.phase * 7 + t * 2));
      const h = p.h * (1 + wob * 0.2 + energy * 0.9 + beat * 0.25);
      this._dummy.position.set(p.x, -0.55, p.z);
      this._dummy.scale.set(1, h, 1);
      this._dummy.updateMatrix();
      this.pillars.setMatrixAt(i, this._dummy.matrix);
      this._color.setHSL(
        (baseHue + (i % 2 ? 0.42 : 0) + (feverTier === 2 ? i * 0.01 : 0)) % 1,
        0.95,
        0.12 + energy * 0.4 + beat * 0.12
      );
      this.pillars.setColorAt(i, this._color);
    }
    this.pillars.instanceMatrix.needsUpdate = true;
    this.pillars.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.group);
    for (const d of this._disposables) if (d.dispose) d.dispose();
    this._disposables.length = 0;
  }
}
