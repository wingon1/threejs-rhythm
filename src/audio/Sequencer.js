// Sequencer — deterministic generator of BOTH the audio event stream and the
// playable note chart from a single pass, guaranteeing mathematically perfect
// sync between what is heard and what is spawned.

import { MINOR, PROGRESSION, makeRng, midiToFreq } from './Songs.js';

const LEAD_IN = 3.0; // seconds of silence before bar 1 (covers the 3-2-1 countdown)

/**
 * Generate the full song. Returns:
 *  {
 *    audioEvents: [{ t, type, ...params }]   sorted by t (seconds, song-relative)
 *    notes:       [{ t, lane, id }]          sorted by t
 *    duration, leadIn, bpm
 *  }
 */
export function generateSong(def) {
  const rng = makeRng(def.seed);
  const laneRng = makeRng(def.seed ^ 0x5A5A5A5A);

  const spb = 60 / def.bpm;            // seconds per beat
  const barLen = spb * 4;
  const sixteenth = spb / 4;

  const audio = [];
  const candidates = []; // chartable musical moments: { t, kind, strength, pitchIdx }

  const scaleMidi = (degree, octave = 0) => {
    const d = ((degree % 7) + 7) % 7;
    const oct = Math.floor(degree / 7) + octave;
    return def.root + MINOR[d] + 12 * oct;
  };

  for (let bar = 0; bar < def.bars; bar++) {
    const barT = LEAD_IN + bar * barLen;
    const section = sectionOf(bar, def.bars); // intro | build | drop | break | outro
    const chordDeg = PROGRESSION[bar % 4];

    // ---- KICK: four on the floor (skip in break's first half) ----
    for (let b = 0; b < 4; b++) {
      if (section === 'break' && b !== 0) continue;
      if (section === 'intro' && bar === 0 && b === 0) { /* keep */ }
      const t = barT + b * spb;
      audio.push({ t, type: 'kick' });
      candidates.push({ t, kind: 'kick', strength: b === 0 ? 1.0 : 0.8 });
    }

    // ---- SUB BASS: offbeat 8ths rolling on the chord root ----
    if (section !== 'intro' || bar >= 2) {
      const bassMidi = scaleMidi(chordDeg, -1);
      for (let e = 0; e < 8; e++) {
        const isOff = e % 2 === 1;
        const driving = section === 'drop' || section === 'build';
        if (!isOff && !driving) continue;
        const t = barT + e * (spb / 2);
        const freq = midiToFreq(e % 4 === 3 ? bassMidi + 12 : bassMidi);
        audio.push({ t, type: 'sub', freq, dur: spb * 0.42 });
        if (isOff) candidates.push({ t, kind: 'bass', strength: 0.55 });
      }
    }

    // ---- SNARE: beats 2 & 4, plus end-of-section fill ----
    if (section !== 'intro') {
      audio.push({ t: barT + spb, type: 'snare' });
      audio.push({ t: barT + spb * 3, type: 'snare' });
      candidates.push({ t: barT + spb, kind: 'snare', strength: 0.95 });
      candidates.push({ t: barT + spb * 3, kind: 'snare', strength: 0.95 });
      if (bar % 8 === 7) { // fill on last beat
        for (let f = 0; f < 4; f++) {
          const t = barT + spb * 3 + f * sixteenth;
          audio.push({ t, type: 'snare', soft: true });
          candidates.push({ t, kind: 'fill', strength: 0.7 });
        }
      }
    }

    // ---- HATS ----
    const hatSteps = def.hatRate;
    if (section !== 'break') {
      for (let h = 0; h < hatSteps; h++) {
        const t = barT + h * (barLen / hatSteps);
        const open = h % 4 === 2 && (section === 'drop');
        audio.push({ t, type: 'hat', open, accent: h % 2 === 0 });
        if (open) candidates.push({ t, kind: 'hat', strength: 0.4 });
      }
    }

    // ---- ARP LEAD: melodic engine of the chart ----
    const arpOn = section === 'drop' || section === 'build' || section === 'outro';
    if (arpOn) {
      const steps = def.arpRate;
      const stepLen = barLen / steps;
      const shape = arpShape(rng, steps);
      for (let s = 0; s < steps; s++) {
        if (section === 'build' && s % 2 === 1 && bar % 2 === 0) continue;
        const deg = chordDeg + shape[s];
        const midi = scaleMidi(deg, 2);
        const t = barT + s * stepLen;
        audio.push({ t, type: 'arp', freq: midiToFreq(midi), dur: stepLen * 0.85, bright: section === 'drop' });
        candidates.push({ t, kind: 'arp', strength: s % 4 === 0 ? 0.85 : 0.6, pitchIdx: deg });
      }
    }

    // ---- CHORD STAB: bar 1 of each progression cycle in drops ----
    if (section === 'drop' && bar % 2 === 0) {
      const freqs = [0, 2, 4].map(n => midiToFreq(scaleMidi(chordDeg + n, 1)));
      audio.push({ t: barT, type: 'stab', freqs, dur: spb * 1.6 });
    }

    // ---- PAD: long chords in intro / break ----
    if (section === 'intro' || section === 'break') {
      const freqs = [0, 2, 4].map(n => midiToFreq(scaleMidi(chordDeg + n, 0)));
      audio.push({ t: barT, type: 'pad', freqs, dur: barLen * 0.95 });
    }

    // ---- RISER into a drop ----
    if (section === 'build' && sectionOf(bar + 1, def.bars) === 'drop') {
      audio.push({ t: barT, type: 'riser', dur: barLen });
    }
  }

  audio.sort((a, b) => a.t - b.t);
  candidates.sort((a, b) => a.t - b.t);

  const notes = chartFromCandidates(candidates, def, laneRng);
  const duration = LEAD_IN + def.bars * barLen + 3.0; // tail for last notes to resolve

  return { audioEvents: audio, notes, duration, leadIn: LEAD_IN, bpm: def.bpm };
}

function sectionOf(bar, total) {
  if (bar < 4) return 'intro';
  if (bar >= total - 4) return 'outro';
  const cycle = (bar - 4) % 24;
  if (cycle < 4) return 'build';
  if (cycle < 16) return 'drop';
  if (cycle < 20) return 'break';
  return 'build';
}

function arpShape(rng, steps) {
  // deterministic per-call arpeggio contour over chord tones / scale runs
  const shapes = [
    [0, 2, 4, 7], [0, 4, 2, 4], [0, 2, 4, 2], [7, 4, 2, 0], [0, 4, 7, 4]
  ];
  const base = shapes[Math.floor(rng() * shapes.length)];
  const out = [];
  for (let i = 0; i < steps; i++) out.push(base[i % base.length] + (i >= steps / 2 && rng() > 0.6 ? 7 : 0));
  return out;
}

function chartFromCandidates(cands, def, rng) {
  const notes = [];
  const minGap = def.minGapMs / 1000;
  const lastInLane = [-Infinity, -Infinity, -Infinity, -Infinity];
  let lastT = -Infinity;
  let lastLane = -1;
  let id = 0;
  let melodyLane = Math.floor(rng() * 4);

  for (const c of cands) {
    // density gate, weighted by musical strength
    if (rng() > def.noteDensity * (0.5 + c.strength * 0.7)) continue;
    // global minimum spacing (except chords added below)
    if (c.t - lastT < minGap * 0.7) continue;

    let lane;
    if (c.kind === 'arp' && c.pitchIdx !== undefined) {
      // melodic mapping: pitch contour steers lane direction — feels musical
      melodyLane = ((c.pitchIdx % 4) + 4) % 4;
      lane = melodyLane;
    } else if (c.kind === 'kick') {
      lane = rng() > 0.5 ? 0 : 3; // anchors on outer lanes
    } else if (c.kind === 'snare') {
      lane = rng() > 0.5 ? 1 : 2; // inner lanes
    } else {
      lane = Math.floor(rng() * 4);
    }
    // avoid jackhammering one lane
    if (lane === lastLane && c.t - lastInLane[lane] < minGap * 1.6) {
      lane = (lane + 1 + Math.floor(rng() * 3)) % 4;
    }
    if (c.t - lastInLane[lane] < minGap) continue;

    notes.push({ t: c.t, lane, id: id++ });
    lastInLane[lane] = c.t;
    lastT = c.t;
    lastLane = lane;

    // chords on strong hits for harder charts
    if (c.strength >= 0.8 && rng() < def.chordChance) {
      let l2 = (lane + 1 + Math.floor(rng() * 3)) % 4;
      if (c.t - lastInLane[l2] >= minGap) {
        notes.push({ t: c.t, lane: l2, id: id++ });
        lastInLane[l2] = c.t;
      }
    }
  }
  notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  return notes;
}
