// Song definitions — everything else (audio + chart) is derived deterministically.

export const SONGS = [
  {
    id: 'neon-drift',
    name: 'NEON DRIFT',
    bpm: 120,
    difficulty: 'EASY',
    color: '#00f0ff',
    seed: 0xCAFE01,
    bars: 64,                 // ~2:08 at 120bpm
    root: 45,                 // A2 (midi) — minor scale root
    noteDensity: 0.42,        // fraction of candidate events charted
    chordChance: 0.0,         // simultaneous 2-lane notes
    minGapMs: 230,
    arpRate: 8,               // arp notes per bar (8ths)
    hatRate: 8
  },
  {
    id: 'cyber-strike',
    name: 'CYBER STRIKE',
    bpm: 140,
    difficulty: 'HARD',
    color: '#ff00d4',
    seed: 0xBEEF22,
    bars: 72,
    root: 43,                 // G2
    noteDensity: 0.62,
    chordChance: 0.10,
    minGapMs: 150,
    arpRate: 16,
    hatRate: 16
  },
  {
    id: 'quantum-glitch',
    name: 'QUANTUM GLITCH',
    bpm: 170,
    difficulty: 'EXPERT',
    color: '#8a2bff',
    seed: 0xD00D33,
    bars: 80,
    root: 41,                 // F2
    noteDensity: 0.80,
    chordChance: 0.22,
    minGapMs: 95,
    arpRate: 16,
    hatRate: 16
  }
];

// Natural minor scale intervals
export const MINOR = [0, 2, 3, 5, 7, 8, 10];

// i – VI – III – VII style progression (degrees of the minor scale, per bar, cycle of 4)
export const PROGRESSION = [0, 5, 2, 6];

export function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

// Deterministic PRNG (mulberry32)
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
