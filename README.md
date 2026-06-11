
https://toduji.netlify.app/

# NEON RUSH ⚡ cyberpunk audio-reactive rhythm game

A fully procedural 4-lane rhythm game. **Zero external assets** — every track,
sound effect, beatmap and texture is synthesized in code at runtime.

## Run

```bash
npm i && npm run dev
```

Requires a WebGL2-capable browser. Click/press any key on the title screen to
unlock audio.

## Controls

| Action | Keys |
|---|---|
| Lanes 1–4 | `D F J K` (or `A S K L`, switchable on title screen) |
| Menu | `← →` navigate · `Enter` play · `Esc` back/quit song |

## Tracks

| Track | BPM | Difficulty |
|---|---|---|
| NEON DRIFT | 120 | Easy |
| CYBER STRIKE | 140 | Hard |
| QUANTUM GLITCH | 170 | Expert |

## Timing windows

Marvelous ±20 ms · Perfect ±45 ms · Great ±90 ms · beyond = Miss.
Key presses are judged from raw hardware event timestamps mapped onto the
Web Audio clock (output-latency compensated) — judgment never waits for a frame.

## Architecture

```
src/
  main.js              entry
  core/Engine.js       renderer, dynamic camera rig, post stack (bloom,
                       chromatic aberration, scanlines, glitch, flash)
  audio/Synth.js       multi-channel Web Audio synth + performance FX bus
  audio/Sequencer.js   deterministic generator: audio events + chart in one pass
  audio/Songs.js       song definitions, scales, seeded PRNG
  game/Game.js         state machine (title→select→play→results/fail)
  game/Input.js        raw capture-phase key listeners, hardware timestamps
  game/Judge.js        ms timing windows, scoring, groove gauge, grades
  game/Highway.js      4-lane track, pooled InstancedMesh notes, receptors,
                       3D combo counter, diegetic energy bar
  game/Particles.js    pooled instanced burst engine (judgment-colored physics)
  gfx/Environment.js   starfield, audio-reactive pillars, synthwave sun, grid
  gfx/Textures.js      all canvas-generated textures
  ui/UI.js             DOM shell: title, song select, HUD, countdown, results
```

Perfect sync is structural: the sequencer emits the audio event stream and the
note chart from the same deterministic pass, and both playback and judgment run
off the `AudioContext` clock — there is nothing to drift.

Missing notes muffles the mix (low-pass + bitcrush); high combos open the
filter and add harmonics. 50x/100x combos trigger fever palette shifts. Dropping
the groove gauge to zero triggers a vinyl-stop pitch-down failure in slow motion.
