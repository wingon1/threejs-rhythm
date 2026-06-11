// Particles — pooled, instanced burst engine. One InstancedMesh, zero
// allocation during gameplay; physics integrated on CPU into a dynamic buffer.

import * as THREE from 'three';
import { makeParticleTexture } from '../gfx/Textures.js';

const MAX = 1024;
const GRAVITY = -7.5;
const DRAG = 0.96;

export class Particles {
  constructor(scene) {
    this.scene = scene;
    this.tex = makeParticleTexture();
    this.geo = new THREE.PlaneGeometry(0.16, 0.16);
    this.mat = new THREE.MeshBasicMaterial({
      map: this.tex, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    scene.add(this.mesh);

    // SoA particle state
    this.px = new Float32Array(MAX); this.py = new Float32Array(MAX); this.pz = new Float32Array(MAX);
    this.vx = new Float32Array(MAX); this.vy = new Float32Array(MAX); this.vz = new Float32Array(MAX);
    this.life = new Float32Array(MAX);   // seconds remaining
    this.lifeMax = new Float32Array(MAX);
    this.size = new Float32Array(MAX);
    this.cr = new Float32Array(MAX); this.cg = new Float32Array(MAX); this.cb = new Float32Array(MAX);

    this.head = 0; // ring allocator — oldest particles get overwritten under load
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._camQuat = new THREE.Quaternion();
  }

  /** Explode `count` particles at pos with judgment color (hex). */
  burst(pos, colorHex, count = 26, power = 1) {
    this._color.setHex(colorHex);
    const r = this._color.r, g = this._color.g, b = this._color.b;
    for (let n = 0; n < count; n++) {
      const i = this.head; this.head = (this.head + 1) % MAX;
      const theta = Math.random() * Math.PI * 2;
      const up = Math.random();
      const sp = (1.6 + Math.random() * 3.4) * power;
      this.px[i] = pos.x + (Math.random() - 0.5) * 0.3;
      this.py[i] = pos.y + Math.random() * 0.1;
      this.pz[i] = pos.z + (Math.random() - 0.5) * 0.2;
      this.vx[i] = Math.cos(theta) * sp * 0.8;
      this.vy[i] = (1.5 + up * 3.2) * power;
      this.vz[i] = Math.sin(theta) * sp * 0.5 + 1.2; // bias toward camera
      this.life[i] = this.lifeMax[i] = 0.45 + Math.random() * 0.5;
      this.size[i] = 0.7 + Math.random() * 1.6;
      const bright = 1.2 + Math.random() * 1.3;
      this.cr[i] = r * bright; this.cg[i] = g * bright; this.cb[i] = b * bright;
    }
  }

  update(dt, camera) {
    camera.getWorldQuaternion(this._camQuat);
    const d = this._dummy;
    const drag = Math.pow(DRAG, dt * 60);
    let dirty = false;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      dirty = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        d.position.set(0, -999, 0); d.scale.setScalar(0.0001); d.updateMatrix();
        this.mesh.setMatrixAt(i, d.matrix);
        continue;
      }
      this.vx[i] *= drag; this.vz[i] *= drag;
      this.vy[i] = this.vy[i] * drag + GRAVITY * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      if (this.py[i] < 0.02) { this.py[i] = 0.02; this.vy[i] *= -0.45; } // floor bounce
      const k = this.life[i] / this.lifeMax[i];
      d.position.set(this.px[i], this.py[i], this.pz[i]);
      d.quaternion.copy(this._camQuat); // billboard
      d.scale.setScalar(this.size[i] * (0.4 + k * 0.8));
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      this._color.setRGB(this.cr[i] * k, this.cg[i] * k, this.cb[i] * k);
      this.mesh.setColorAt(i, this._color);
    }
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  clear() {
    this.life.fill(0);
    const d = this._dummy;
    d.position.set(0, -999, 0); d.scale.setScalar(0.0001); d.updateMatrix();
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, d.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
