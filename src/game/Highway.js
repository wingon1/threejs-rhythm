// Highway — 4-lane 3D track, pooled InstancedMesh notes, receptors,
// groove gauge, 3D combo counter and judgment popups.
//
// Pooling contract: note instances are allocated once at construction and
// recycled forever. Nothing is created or destroyed during gameplay.

import * as THREE from 'three';
import {
  makeHighwayTexture, makeNoteTexture, makeReceptorTexture,
  makeBeamTexture, makeTextSprite
} from '../gfx/Textures.js';
import { JUDGE_COLOR } from './Judge.js';

export const LANE_X = [-1.5, -0.5, 0.5, 1.5];
export const JUDGE_Z = 3.4;
const SPAWN_Z = -46;
const KILL_Z = 7.5;
const NOTE_POOL = 128;

// 4 clearly distinct hues — one per lane/finger. Hue identity NEVER changes
// (fever shifts brightness + environment instead), so notes stay readable.
export const LANE_COLORS = [0x00f0ff, 0xff2bd6, 0xffd24a, 0x39ff6e];
// fever only brightens, it never remaps hues
const FEVER_BOOST = [1.0, 1.25, 1.45];

export class Highway {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this._disposables = [];

    this._buildTrack();
    this._buildReceptors();
    this._buildNotes();
    this._buildGauge();
    this._buildComboSprite();
    this._buildJudgePopup();

    // runtime
    this.chart = null;
    this.spawnIdx = 0;
    this.travelTime = 1.6;
    this.speed = (JUDGE_Z - SPAWN_Z) / this.travelTime;
    this.feverTier = 0;
  }

  _track(obj) { this._disposables.push(obj); return obj; }

  // ---------- construction ----------

  _buildTrack() {
    const tex = this._track(makeHighwayTexture());
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 16);
    this.floorTex = tex;
    const geo = this._track(new THREE.PlaneGeometry(4.2, 80));
    const mat = this._track(new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.92, depthWrite: false
    }));
    this.floor = new THREE.Mesh(geo, mat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, 0, -32);
    this.group.add(this.floor);

    // glowing side rails
    const railGeo = this._track(new THREE.BoxGeometry(0.07, 0.07, 80));
    const railMatL = this._track(new THREE.MeshBasicMaterial({ color: 0x00f0ff }));
    const railMatR = this._track(new THREE.MeshBasicMaterial({ color: 0xff00d4 }));
    this.railL = new THREE.Mesh(railGeo, railMatL);
    this.railL.position.set(-2.15, 0.04, -32);
    this.railR = new THREE.Mesh(railGeo, railMatR);
    this.railR.position.set(2.15, 0.04, -32);
    this.group.add(this.railL, this.railR);

    // judgment line beam
    const beamTex = this._track(makeBeamTexture());
    const beamGeo = this._track(new THREE.PlaneGeometry(4.3, 1.1));
    const beamMat = this._track(new THREE.MeshBasicMaterial({
      map: beamTex, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, color: 0x00f0ff, opacity: 0.8
    }));
    this.beam = new THREE.Mesh(beamGeo, beamMat);
    this.beam.position.set(0, 0.55, JUDGE_Z);
    this.group.add(this.beam);

    const lineGeo = this._track(new THREE.BoxGeometry(4.3, 0.04, 0.05));
    const lineMat = this._track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.judgeLine = new THREE.Mesh(lineGeo, lineMat);
    this.judgeLine.position.set(0, 0.02, JUDGE_Z);
    this.group.add(this.judgeLine);
  }

  _buildReceptors() {
    const tex = this._track(makeReceptorTexture());
    const geo = this._track(new THREE.PlaneGeometry(0.82, 0.82));
    this.receptors = [];
    for (let i = 0; i < 4; i++) {
      const mat = this._track(new THREE.MeshBasicMaterial({
        map: tex, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, color: LANE_COLORS[i], opacity: 0.75
      }));
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(LANE_X[i], 0.03, JUDGE_Z);
      m.userData.flash = 0;
      this.group.add(m);
      this.receptors.push(m);
    }
  }

  _buildNotes() {
    const tex = this._track(makeNoteTexture());
    const geo = this._track(new THREE.PlaneGeometry(0.92, 0.52));
    // NORMAL blending + opaque dark plate in the texture → notes read as solid
    // objects instead of additive glow soup
    const mat = this._track(new THREE.MeshBasicMaterial({
      map: tex, transparent: true,
      depthWrite: false, side: THREE.DoubleSide,
      alphaTest: 0.02
    }));
    this.notesMesh = new THREE.InstancedMesh(geo, mat, NOTE_POOL);
    this.notesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.notesMesh.frustumCulled = false;
    const colors = new Float32Array(NOTE_POOL * 3);
    this.notesMesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    this.group.add(this.notesMesh);

    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    // pool bookkeeping
    this.free = [];
    for (let i = NOTE_POOL - 1; i >= 0; i--) this.free.push(i);
    this.active = []; // { inst, note }
    this._hideAll();
  }

  _hideAll() {
    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.setScalar(0.0001);
    this._dummy.updateMatrix();
    for (let i = 0; i < NOTE_POOL; i++) this.notesMesh.setMatrixAt(i, this._dummy.matrix);
    this.notesMesh.instanceMatrix.needsUpdate = true;
  }

  _buildGauge() {
    // diegetic neon energy bar standing on the left of the track
    const frameGeo = this._track(new THREE.BoxGeometry(0.16, 3.1, 0.16));
    const frameMat = this._track(new THREE.MeshBasicMaterial({
      color: 0x16334d, transparent: true, opacity: 0.9
    }));
    this.gaugeFrame = new THREE.Mesh(frameGeo, frameMat);
    this.gaugeFrame.position.set(-2.85, 1.55, JUDGE_Z - 1.2);
    this.group.add(this.gaugeFrame);

    const fillGeo = this._track(new THREE.BoxGeometry(0.11, 3.0, 0.11));
    fillGeo.translate(0, 1.5, 0); // pivot at bottom
    const fillMat = this._track(new THREE.MeshBasicMaterial({ color: 0x00ff9a }));
    this.gaugeFill = new THREE.Mesh(fillGeo, fillMat);
    this.gaugeFill.position.set(-2.85, 0.05, JUDGE_Z - 1.2);
    this.group.add(this.gaugeFill);
    this._gaugeShown = 1;
  }

  _buildComboSprite() {
    const ts = makeTextSprite(512, 256);
    this._track(ts.texture);
    this.comboText = ts;
    const mat = this._track(new THREE.SpriteMaterial({
      map: ts.texture, transparent: true, depthWrite: false, depthTest: false
    }));
    this.comboSprite = new THREE.Sprite(mat);
    this.comboSprite.scale.set(3.2, 1.6, 1);
    this.comboSprite.position.set(0, 2.6, -6);
    this.comboSprite.visible = false;
    this.group.add(this.comboSprite);
    this._comboPop = 0;
    this._lastCombo = 0;
  }

  _buildJudgePopup() {
    const ts = makeTextSprite(512, 128);
    this._track(ts.texture);
    this.judgeText = ts;
    const mat = this._track(new THREE.SpriteMaterial({
      map: ts.texture, transparent: true, depthWrite: false, depthTest: false, opacity: 0
    }));
    this.judgeSprite = new THREE.Sprite(mat);
    this.judgeSprite.scale.set(2.6, 0.65, 1);
    this.judgeSprite.position.set(0, 1.45, JUDGE_Z - 2.2);
    this.group.add(this.judgeSprite);
    this._judgeLife = 0;
  }

  // ---------- song lifecycle ----------

  startSong(chart, travelTime) {
    this.chart = chart;
    this.spawnIdx = 0;
    this.travelTime = travelTime;
    this.speed = (JUDGE_Z - SPAWN_Z) / travelTime; // distance / time
    this.feverTier = 0;
    // recycle everything
    for (const a of this.active) this.free.push(a.inst);
    this.active.length = 0;
    this._hideAll();
    this._lastCombo = 0;
    this.comboSprite.visible = false;
    this.judgeSprite.material.opacity = 0;
    this._gaugeShown = 1;
  }

  /** Remove the on-track instance for a hit note (returns its world pos for FX). */
  consumeNote(noteId, outPos) {
    for (let i = 0; i < this.active.length; i++) {
      const a = this.active[i];
      if (a.note.id === noteId) {
        if (outPos) outPos.set(LANE_X[a.note.lane], 0.25, a.z ?? JUDGE_Z);
        this.free.push(a.inst);
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.notesMesh.setMatrixAt(a.inst, this._dummy.matrix);
        this.active.splice(i, 1);
        return true;
      }
    }
    if (outPos) outPos.set(LANE_X[0], 0.25, JUDGE_Z);
    return false;
  }

  flashReceptor(lane, strength = 1) {
    this.receptors[lane].userData.flash = Math.max(this.receptors[lane].userData.flash, strength);
  }

  showJudgment(judgment, comboColorHex) {
    const names = { marvelous: 'MARVELOUS', perfect: 'PERFECT', great: 'GREAT', miss: 'MISS' };
    const col = '#' + new THREE.Color(JUDGE_COLOR[judgment]).getHexString();
    this.judgeText.update(names[judgment], col);
    this.judgeSprite.material.opacity = 1;
    this._judgeLife = 1;
  }

  setFever(tier) { this.feverTier = tier; }

  // ---------- per-frame ----------

  update(songTime, dt, audioLevel, combo, health, beatPhase) {
    // spawn
    if (this.chart) {
      while (this.spawnIdx < this.chart.length &&
             this.chart[this.spawnIdx].t - songTime <= this.travelTime) {
        const note = this.chart[this.spawnIdx++];
        if (this.free.length > 0) {
          this.active.push({ inst: this.free.pop(), note, z: SPAWN_Z });
        }
      }
    }

    // move actives
    const laneCols = LANE_COLORS;
    const boost = FEVER_BOOST[this.feverTier];
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i];
      const z = JUDGE_Z - (a.note.t - songTime) * this.speed;
      a.z = z;
      if (z > KILL_Z) { // sailed past (missed): recycle
        this.free.push(a.inst);
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.notesMesh.setMatrixAt(a.inst, this._dummy.matrix);
        this.active.splice(i, 1);
        continue;
      }
      const nearGlow = THREE.MathUtils.clamp(1 - Math.abs(z - JUDGE_Z) / 6, 0, 1);
      // raised + tilted toward the camera so the face is actually visible
      this._dummy.position.set(LANE_X[a.note.lane], 0.16 + nearGlow * 0.04, z);
      this._dummy.rotation.set(-Math.PI / 2 + 0.62, 0, 0);
      const s = 1 + nearGlow * 0.16;
      this._dummy.scale.set(s, s, s);
      this._dummy.updateMatrix();
      this.notesMesh.setMatrixAt(a.inst, this._dummy.matrix);
      // gentle brightening near the line — capped so hue identity survives bloom
      this._tmpColor.setHex(laneCols[a.note.lane]).multiplyScalar((1 + nearGlow * 0.45) * boost);
      this.notesMesh.setColorAt(a.inst, this._tmpColor);
    }
    this.notesMesh.instanceMatrix.needsUpdate = true;
    if (this.notesMesh.instanceColor) this.notesMesh.instanceColor.needsUpdate = true;

    // grid pulse with master volume + beat (kept dim so notes stay dominant)
    const pulse = 0.38 + audioLevel * 0.35;
    this.floor.material.opacity = THREE.MathUtils.clamp(pulse, 0.3, 0.72);
    this.floorTex.offset.y = (this.floorTex.offset.y - dt * 0.55) % 1;
    const beat = Math.pow(1 - beatPhase, 3);
    this.railL.material.color.setHex(laneCols[0]).multiplyScalar(0.7 + beat * 0.9 + audioLevel);
    this.railR.material.color.setHex(laneCols[1]).multiplyScalar(0.7 + beat * 0.9 + audioLevel);
    this.beam.material.opacity = 0.28 + beat * 0.28; // subtle: must not hide arriving notes

    // receptors flash decay
    for (let i = 0; i < 4; i++) {
      const r = this.receptors[i];
      r.userData.flash = Math.max(0, r.userData.flash - dt * 6);
      const f = r.userData.flash;
      r.material.color.setHex(laneCols[i]).multiplyScalar(1 + f * 2.2);
      const rs = 1 + f * 0.28;
      r.scale.set(rs, rs, rs);
      r.material.opacity = 0.7 + f * 0.3;
    }

    // groove gauge (smoothed)
    this._gaugeShown += (health - this._gaugeShown) * Math.min(1, dt * 8);
    const hv = Math.max(0.001, this._gaugeShown);
    this.gaugeFill.scale.y = hv;
    const gc = this.gaugeFill.material.color;
    if (hv > 0.5) gc.setHex(0x00ff9a);
    else if (hv > 0.25) gc.setHex(0xffd24a);
    else gc.setHex(0xff2050);
    gc.multiplyScalar(0.8 + audioLevel * 0.8 + (hv < 0.25 ? beat * 1.2 : 0));

    // combo sprite: grow + shake
    if (combo !== this._lastCombo) {
      if (combo > 0) {
        const col = this.feverTier === 2 ? '#c8ff00' : this.feverTier === 1 ? '#ffd24a' : '#00f0ff';
        this.comboText.update(String(combo), col, 'COMBO', col);
        this.comboSprite.visible = true;
        this._comboPop = 1;
      } else {
        this.comboSprite.visible = false;
      }
      this._lastCombo = combo;
    }
    if (this.comboSprite.visible) {
      this._comboPop = Math.max(0, this._comboPop - dt * 4);
      const grow = 1 + Math.min(combo, 150) * 0.0035;
      const pop = 1 + this._comboPop * 0.35;
      this.comboSprite.scale.set(3.2 * grow * pop, 1.6 * grow * pop, 1);
      const shake = this._comboPop * 0.12;
      this.comboSprite.position.set(
        (Math.random() - 0.5) * shake, 2.6 + (Math.random() - 0.5) * shake, -6
      );
    }

    // judgment popup decay
    if (this._judgeLife > 0) {
      this._judgeLife = Math.max(0, this._judgeLife - dt * 2.2);
      this.judgeSprite.material.opacity = this._judgeLife;
      this.judgeSprite.position.y = 1.45 + (1 - this._judgeLife) * 0.5;
      const js = 1 + (1 - this._judgeLife) * 0.12;
      this.judgeSprite.scale.set(2.6 * js, 0.65 * js, 1);
    }
  }

  setVisible(v) { this.group.visible = v; }

  dispose() {
    this.scene.remove(this.group);
    for (const d of this._disposables) {
      if (d.dispose) d.dispose();
    }
    this._disposables.length = 0;
  }
}
