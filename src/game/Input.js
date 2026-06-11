// Input — raw, latency-free keyboard capture.
// Lane presses are timestamped with the hardware event's high-resolution
// `event.timeStamp` (performance.now() domain) the instant the event fires —
// never waiting for the next animation frame — then queued for the game loop.

export const KEYSETS = {
  DFJK: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  ASKL: ['KeyA', 'KeyS', 'KeyK', 'KeyL']
};

export class Input {
  constructor() {
    this.keyset = localStorage.getItem('nr_keyset') || 'DFJK';
    this._laneOf = this._buildMap();

    this.queue = [];          // { lane, tMs } raw hardware-timestamped presses
    this.held = [false, false, false, false];
    this.onAnyKey = null;     // menus
    this.onLaneDown = null;   // immediate visual feedback (receptor flash)
    this.enabled = true;

    this._down = (e) => {
      if (!this.enabled || e.repeat) return;
      const lane = this._laneOf[e.code];
      if (lane !== undefined) {
        e.preventDefault();
        this.held[lane] = true;
        this.queue.push({ lane, tMs: e.timeStamp || performance.now() });
        if (this.onLaneDown) this.onLaneDown(lane);
      }
      if (this.onAnyKey) this.onAnyKey(e);
    };
    this._up = (e) => {
      const lane = this._laneOf[e.code];
      if (lane !== undefined) this.held[lane] = false;
    };

    // capture phase + passive:false → earliest possible delivery
    window.addEventListener('keydown', this._down, { capture: true, passive: false });
    window.addEventListener('keyup', this._up, { capture: true });
    window.addEventListener('blur', () => this.held.fill(false));
  }

  _buildMap() {
    const map = {};
    KEYSETS[this.keyset].forEach((code, lane) => { map[code] = lane; });
    return map;
  }

  setKeyset(name) {
    if (!KEYSETS[name]) return;
    this.keyset = name;
    localStorage.setItem('nr_keyset', name);
    this._laneOf = this._buildMap();
  }

  keyLabels() {
    return KEYSETS[this.keyset].map(c => c.replace('Key', ''));
  }

  /** Drain queued presses (called once per logic step). */
  drain() {
    if (this.queue.length === 0) return EMPTY;
    const q = this.queue;
    this.queue = [];
    return q;
  }
}

const EMPTY = [];
