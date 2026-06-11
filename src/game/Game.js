// Game — top-level state machine wiring Engine, Synth, Sequencer, Input,
// Judge, Highway, Particles, Environment and UI into the full arcade loop:
//   title → select → countdown → playing → (results | failing → results) → select

import * as THREE from 'three';
import { Engine } from '../core/Engine.js';
import { Synth } from '../audio/Synth.js';
import { generateSong } from '../audio/Sequencer.js';
import { SONGS } from '../audio/Songs.js';
import { Input } from './Input.js';
import { Judge, JUDGE_COLOR } from './Judge.js';
import { Highway, JUDGE_Z, LANE_X } from './Highway.js';
import { Particles } from './Particles.js';
import { Environment } from '../gfx/Environment.js';
import { UI } from '../ui/UI.js';

// seconds a note spends on screen — longer = slower scroll, easier to read
const TRAVEL_TIME = { EASY: 2.7, HARD: 2.1, EXPERT: 1.6 };
const BURST_COUNT = { marvelous: 34, perfect: 26, great: 16, miss: 10 };
const BURST_POWER = { marvelous: 1.35, perfect: 1.1, great: 0.85, miss: 0.6 };

export class Game {
  constructor(container) {
    this.engine = new Engine(container);
    this.synth = new Synth();
    this.input = new Input();
    this.ui = new UI();

    this.env = new Environment(this.engine.scene);
    this.highway = new Highway(this.engine.scene);
    this.particles = new Particles(this.engine.scene);

    this.state = 'title';
    this.songIdx = 0;
    this.songData = null;
    this.judge = null;
    this.failT = 0;
    this.visualTime = 0;     // frozen song-time used during fail slow-mo
    this._hitPos = new THREE.Vector3();
    this._countdownStage = -1;

    this._wireUI();
    this._wireInput();
    this._enterTitle();

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  // ---------- persistence ----------

  _bests() {
    try { return JSON.parse(localStorage.getItem('nr_bests') || '{}'); }
    catch (_) { return {}; }
  }
  _saveBest(songId, score, grade) {
    const b = this._bests();
    const prev = b[songId];
    const isNew = !prev || score > prev.score;
    if (isNew) {
      b[songId] = { score, grade };
      localStorage.setItem('nr_bests', JSON.stringify(b));
    }
    return isNew;
  }
  _bestTotal() {
    const b = this._bests();
    return Object.values(b).reduce((s, v) => s + (v.score || 0), 0);
  }

  // ---------- wiring ----------

  _wireUI() {
    this.ui
      .on('keyset', (ks) => {
        this.input.setKeyset(ks);
        this.ui.setKeysetUI(ks);
        this.synth.uiMove();
      })
      .on('songPick', (i) => { this.songIdx = i; this._startSong(); })
      .on('songFocus', (i) => {
        if (i !== this.songIdx) { this.songIdx = i; this.ui.focusSong(i); this.synth.uiMove(); }
      });
  }

  _wireInput() {
    this.input.onAnyKey = (e) => this._menuKey(e);
    // mouse users: click acts as "any key" on title/results (also unlocks audio)
    window.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('.keybind-row')) {
        this.synth.unlock(); // still a user gesture: unlock audio, stay on title
        return;
      }
      if (this.state === 'title' || this.state === 'results') this._menuKey({ code: 'Pointer' });
    });
    this.input.onLaneDown = (lane) => {
      if (this.state === 'playing') this.highway.flashReceptor(lane, 0.7);
    };
  }

  _menuKey(e) {
    switch (this.state) {
      case 'title':
        this.synth.unlock();           // user gesture → safe to create AudioContext
        this.synth.uiConfirm();
        this._enterSelect();
        break;
      case 'select':
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          const d = e.code === 'ArrowLeft' ? -1 : 1;
          this.songIdx = (this.songIdx + d + SONGS.length) % SONGS.length;
          this.ui.focusSong(this.songIdx);
          this.synth.uiMove();
        } else if (e.code === 'Enter' || e.code === 'Space') {
          this._startSong();
        } else if (e.code === 'Escape') {
          this.synth.uiBack();
          this._enterTitle();
        }
        break;
      case 'playing':
        if (e.code === 'Escape') this._abortSong();
        break;
      case 'results':
        if (this._resultsLock > 0) return;
        this.synth.uiConfirm();
        this._enterSelect();
        break;
    }
  }

  // ---------- state transitions ----------

  _enterTitle() {
    this.state = 'title';
    this.engine.setMode('menu');
    this.highway.setVisible(false);
    this.ui.showTitle(this._bestTotal(), this.input.keyset);
  }

  _enterSelect() {
    this.state = 'select';
    this.engine.setMode('menu');
    this.highway.setVisible(false);
    this.ui.showSelect(SONGS, this._bests(), this.songIdx);
  }

  _startSong() {
    const def = SONGS[this.songIdx];
    this.synth.uiConfirm();
    this.ui.hideAll();

    this.songDef = def;
    this.songData = generateSong(def);          // deterministic: audio + chart from one pass
    this.judge = new Judge(this.songData.notes);
    this.highway.startSong(this.songData.notes, TRAVEL_TIME[def.difficulty]);
    this.highway.setVisible(true);
    this.particles.clear();
    this.engine.setMode('game');
    this.engine.timeScale = 1;
    this._countdownStage = -1;
    this._feverTier = 0;
    this._lastBeatPhase = undefined;

    this.ui.showHUD(def.name);
    this.ui.setFever(false, 0);
    this.synth.play(this.songData);
    this.state = 'playing';
  }

  _abortSong() {
    this.synth.stop(0.2);
    this.synth.uiBack();
    this.ui.hideHUD();
    this._enterSelect();
  }

  _finishSong() {
    this.synth.stop(1.2);
    this.ui.hideHUD();
    const j = this.judge;
    const grade = j.grade();
    const stats = {
      score: j.score, maxCombo: j.maxCombo, counts: { ...j.counts },
      accuracy: j.accuracy(), grade,
      newRecord: !j.failed && this._saveBest(this.songDef.id, j.score, grade)
    };
    this.state = 'results';
    this._resultsLock = 0.9; // ignore keys briefly so the fade-in lands
    this.engine.setMode('menu');
    this.highway.setVisible(false);
    this.ui.hideFail();
    this.ui.showResults(stats);
  }

  _beginFail() {
    this.state = 'failing';
    this.failT = 0;
    this.visualTime = this.synth.songTime();
    this.synth.failSequence();
    this.engine.glitchPulse(1);
    this.ui.setFever(false, 0);
    this.ui.showFail();
  }

  // ---------- main loop ----------

  _loop() {
    requestAnimationFrame(this._loop);
    const rawDt = this.engine.tickRaw();
    const level = this.synth.unlocked ? this.synth.level() : 0.15;

    switch (this.state) {
      case 'title':
      case 'select':
      case 'results': {
        if (this._resultsLock > 0) this._resultsLock -= rawDt;
        this.input.drain(); // discard stale lane presses
        this.env.update(performance.now() / 1000, rawDt, level, 0.5, 0);
        this.engine.updateCamera(rawDt, 0, level, 0);
        break;
      }
      case 'playing': this._updatePlaying(rawDt, level); break;
      case 'failing': this._updateFailing(rawDt, level); break;
    }

    this.particles.update(
      this.state === 'failing' ? rawDt * this.engine.timeScale : rawDt,
      this.engine.camera
    );
    this.engine.render();
  }

  _updatePlaying(dt, level) {
    const j = this.judge;
    const songTime = this.synth.songTime();
    const spb = 60 / this.songDef.bpm;
    const musicTime = songTime - this.songData.leadIn;
    const beatPhase = musicTime >= 0 ? ((musicTime / spb) % 1 + 1) % 1 : 1;

    // countdown 3-2-1-GO over the lead-in
    const stage = Math.floor(this.songData.leadIn - songTime); // 2,1,0 then negative
    if (songTime >= 0 && songTime < this.songData.leadIn + 0.2) {
      const want = Math.max(0, Math.min(3, stage + 1));
      if (want !== this._countdownStage && this.songData.leadIn - songTime < 3.05) {
        this._countdownStage = want;
        this.ui.countdown(want === 0 ? 0 : want);
        if (want > 0) this.synth.uiMove(); else this.synth.uiConfirm();
      }
    }

    // --- judge raw input (hardware-timestamped) ---
    const presses = this.input.drain();
    for (const p of presses) {
      const t = this.synth.songTimeAt(p.tMs);
      const res = j.hit(p.lane, t);
      if (res) this._onHit(res);
    }

    // --- sweep unhit ---
    const missed = j.sweep(songTime);
    for (const note of missed) this._onMiss(note);

    if (j.failed) { this._beginFail(); return; }

    // --- end of song ---
    if (songTime > this.songData.duration || (j.done() && this.highway.active.length === 0 && songTime > this.songData.leadIn)) {
      this._finishSong();
      return;
    }

    // --- audio FX bus reacts to performance ---
    const combo01 = Math.min(1, j.combo / 120);
    j.feverTier !== this._feverTier && this._onFeverChange(j.feverTier);
    this.synth.setPerformance(combo01, j.health, j.fever);

    // --- world ---
    this.highway.setFever(j.feverTier);
    this.highway.update(songTime, dt, level, j.combo, j.health, beatPhase);
    this.env.update(performance.now() / 1000, dt, level, beatPhase, j.feverTier);
    this.engine.updateCamera(dt, combo01, level, Math.pow(1 - beatPhase, 3));
    this.ui.setScore(j.score);

    // heavy-beat camera kick (downbeat during drops)
    if (this._lastBeatPhase !== undefined && beatPhase < this._lastBeatPhase && musicTime > 0) {
      const beatIdx = Math.round(musicTime / spb);
      if (beatIdx % 4 === 0 && level > 0.4) this.engine.addShake(0.18);
    }
    this._lastBeatPhase = beatPhase;
  }

  _onFeverChange(tier) {
    this._feverTier = tier;
    this.ui.setFever(tier > 0, tier);
    if (tier > 0) {
      this.engine.flash(0.22);
      this.engine.glitchPulse(0.5);
      this.engine.addShake(0.5);
    }
  }

  _onHit(res) {
    const { judgment, note } = res;
    this.highway.consumeNote(note.id, this._hitPos);
    this._hitPos.set(LANE_X[note.lane], 0.25, JUDGE_Z);
    this.particles.burst(this._hitPos, JUDGE_COLOR[judgment], BURST_COUNT[judgment], BURST_POWER[judgment]);
    this.highway.flashReceptor(note.lane, 1);
    this.highway.showJudgment(judgment);
    this.synth.hitSfx(judgment);
    if (judgment === 'marvelous') { this.engine.addShake(0.32); this.engine.flash(0.10); }
    else if (judgment === 'perfect') this.engine.addShake(0.18);
  }

  _onMiss(note) {
    this._hitPos.set(LANE_X[note.lane], 0.2, JUDGE_Z);
    this.particles.burst(this._hitPos, JUDGE_COLOR.miss, BURST_COUNT.miss, BURST_POWER.miss);
    this.highway.showJudgment('miss');
    this.synth.missSfx();
    this.engine.glitchPulse(0.35);
    this.ui.setFever(false, 0);
    this._feverTier = 0;
    this.highway.setFever(0);
  }

  _updateFailing(dt, level) {
    this.failT += dt;
    // ramp slow-motion 1 → 0.12 over ~2.2s, then results
    this.engine.timeScale = Math.max(0.12, 1 - this.failT / 2.0);
    const sdt = dt * this.engine.timeScale;
    this.visualTime += sdt;
    this.engine.glitchPulse(dt * 0.5);

    this.highway.update(this.visualTime, sdt, level * (1 - this.failT / 3), 0, 0, 0.5);
    this.env.update(performance.now() / 1000, sdt, level * 0.5, 0.5, 0);
    this.engine.updateCamera(sdt, 0, level * 0.4, 0);
    this.input.drain();

    if (this.failT > 3.4) {
      this.engine.timeScale = 1;
      this._finishSong();
    }
  }
}
