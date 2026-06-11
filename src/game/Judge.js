// Judge — strict millisecond timing windows + scoring + groove gauge.

export const WINDOWS = {
  marvelous: 0.020,
  perfect:   0.045,
  great:     0.090
};
export const MISS_WINDOW = 0.090; // beyond this (or unhit) = miss

export const JUDGE_SCORE = { marvelous: 1000, perfect: 700, great: 350, miss: 0 };
export const JUDGE_HEALTH = { marvelous: +0.012, perfect: +0.009, great: +0.004, miss: -0.07 };

export const JUDGE_COLOR = {
  marvelous: 0xffd24a, // gold
  perfect:   0x00f0ff, // cyan
  great:     0x7bff9e, // mint
  miss:      0xb3273c  // dull red
};

export class Judge {
  constructor(notes) {
    // active window per lane: queue of pending note indices
    this.notes = notes;       // sorted by t
    this.state = new Uint8Array(notes.length); // 0 pending, 1 hit, 2 missed
    this.laneQueues = [[], [], [], []];
    for (let i = 0; i < notes.length; i++) this.laneQueues[notes[i].lane].push(i);
    this.laneHead = [0, 0, 0, 0];

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.health = 1.0;
    this.counts = { marvelous: 0, perfect: 0, great: 0, miss: 0 };
    this.totalNotes = notes.length;
    this.failed = false;
  }

  /** Attempt to hit `lane` at song-time `t`. Returns {judgment, note, deltaMs} or null (stray tap). */
  hit(lane, t) {
    const q = this.laneQueues[lane];
    let h = this.laneHead[lane];
    // skip already-resolved
    while (h < q.length && this.state[q[h]] !== 0) h++;
    this.laneHead[lane] = h;
    if (h >= q.length) return null;

    const idx = q[h];
    const note = this.notes[idx];
    const delta = t - note.t; // + late, - early
    if (Math.abs(delta) > MISS_WINDOW) return null; // too far: stray tap, no penalty

    const ad = Math.abs(delta);
    let judgment;
    if (ad <= WINDOWS.marvelous) judgment = 'marvelous';
    else if (ad <= WINDOWS.perfect) judgment = 'perfect';
    else judgment = 'great';

    this.state[idx] = 1;
    this.laneHead[lane] = h + 1;
    this._apply(judgment);
    return { judgment, note, deltaMs: delta * 1000 };
  }

  /** Sweep for unhit notes past the miss window. Returns array of missed notes. */
  sweep(t) {
    const missed = [];
    for (let lane = 0; lane < 4; lane++) {
      const q = this.laneQueues[lane];
      let h = this.laneHead[lane];
      while (h < q.length) {
        const idx = q[h];
        if (this.state[idx] !== 0) { h++; continue; }
        const note = this.notes[idx];
        if (t - note.t > MISS_WINDOW) {
          this.state[idx] = 2;
          this._apply('miss');
          missed.push(note);
          h++;
        } else break;
      }
      this.laneHead[lane] = h;
    }
    return missed;
  }

  _apply(judgment) {
    this.counts[judgment]++;
    if (judgment === 'miss') {
      this.combo = 0;
      this.health = Math.max(0, this.health + JUDGE_HEALTH.miss);
      if (this.health <= 0) this.failed = true;
    } else {
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      const comboMult = 1 + Math.min(this.combo, 200) * 0.002; // up to 1.4x
      this.score += Math.round(JUDGE_SCORE[judgment] * comboMult);
      this.health = Math.min(1, this.health + JUDGE_HEALTH[judgment]);
    }
  }

  get fever() { return this.combo >= 50; }
  get feverTier() { return this.combo >= 100 ? 2 : this.combo >= 50 ? 1 : 0; }

  accuracy() {
    const judged = this.counts.marvelous + this.counts.perfect + this.counts.great + this.counts.miss;
    if (judged === 0) return 1;
    const w = this.counts.marvelous * 1 + this.counts.perfect * 0.92 + this.counts.great * 0.6;
    return w / judged;
  }

  grade() {
    if (this.failed) return 'F';
    const a = this.accuracy();
    if (a >= 0.985 && this.counts.miss === 0) return 'S+';
    if (a >= 0.95) return 'S';
    if (a >= 0.88) return 'A';
    if (a >= 0.78) return 'B';
    if (a >= 0.6) return 'C';
    return 'F';
  }

  done() {
    return this.counts.marvelous + this.counts.perfect + this.counts.great + this.counts.miss >= this.totalNotes;
  }
}
