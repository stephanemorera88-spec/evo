# Writing an EVO Creature

A creature is a single JavaScript module at `creatures/<name>/creature.js`. It receives a `<canvas>` once and a frozen `signals` object on each animation frame, and draws the sound. The full specification is in [docs/creature-contract.md](../docs/creature-contract.md), and the signal formulas, with the code that computes each one, are in [CREATURE-TRAITS.md](../CREATURE-TRAITS.md).

## What the glass creature shows

`creatures/glass/creature.js` maps `signals` onto a single WebGL2 fragment shader:

- Heartbeat in the amber core from sub and bass energy (`bands[0] + bands[1]`), with a dormant breath at rest.
- Interior liquid flow and cyan glow from low-mid and mid share plus `formant`.
- Crystal spire extension, violet glow and tip flare from `brightness` and `edge`.
- Wing stretch from `width` and `spread`, and orbiting droplets from `space`.
- Breathing across the body outline and liquid volume from `env[0]` shaped by `level`.
- A spine pulse travelling from base to crown once per cycle of `lfoPhase[lfoLead]`, lit by `abs(lfo[lfoLead])` and `awake`.
- Surface skin roughness and sharp specular breakup from `drive`.
- Mix flaw cues for `mud` fog, `phase` sag, and `strain` cracks, plus violet bloom for harmony, `awake` brightness, and pointer hover tilt.

## Copy the example

1. Copy the example folder to a new name. Use only lowercase letters, digits, hyphen and underscore, or the page build and the plugin build stop:
   ```sh
   cp -r creatures/example creatures/coral
   ```
2. Edit `creatures/coral/creature.js`. Keep the default export `createCreature(canvas)` returning `{ draw(signals), zoneAt(x, y), dispose() }`, where `zoneAt` is optional and takes `x` and `y` from 0 to 1 across the canvas from the top left.
3. Regenerate the creature list from the repository root with `node lang/build-manifest.mjs`. It writes `creatures/list.mjs`, the list of creatures that the page, the lab and the contract test read, and `web/manifest.txt`, the files the plugin serves.
4. Run the tests from the repository root:
   ```sh
   node --test web/test/
   ```
5. Rebuild the plugin to add the creature to EVO's menu.

## Run the creature lab

Serve the repository root over HTTP so browser modules and recorded tracks load:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/creatures/lab.html`. Pick a creature and one of the recorded tracks in `creatures/tracks/`, then use Play, Pause and the scrub slider while watching the live signal bars beside the canvas. Moving the pointer over the canvas sets `pointerX` and `pointerY` and counts as input for `awake`. `Open Track File` plays any `.jsonl` track with its `.patch.json`. If a track cannot be loaded, the status line says so and nothing plays.

## Recorded tracks

`creatures/tracks/tracks.mjs` describes each track: its patch changes from the schema defaults, its notes, its length and tempo. One command rebuilds every `.patch.json` and, through `dsp/test/record_track.cpp`, every `.jsonl`, byte for byte (it needs `clang++`):

```sh
node creatures/tracks/build.mjs
```

`node creatures/tracks/build.mjs --check` rebuilds into a temporary folder and fails if a committed track differs. `node --test web/test/` runs the same check.

## What each signal means

Every value is `0` to `1` unless noted below:

- `time`, `dt`: seconds since the window opened, and seconds since the previous frame.
- `awake`: eases to `1` while there is sound or input (pointer move, key, sentence) within the last three seconds, and back to `0` at rest.
- `level`, `peak`: current output RMS loudness and peak level.
- `bands`: frozen array of 6 band levels from sub to air (`[sub, bass, lowMid, mid, presence, air]`).
- `brightness`: share of energy in the top two bands (`presence + air`).
- `width`: unison stereo width.
- `notes`: whole number of sounding voices, `0` to `64`.
- `env`: frozen array of 4 live envelope levels (`env1` to `env4`).
- `lfo`: frozen array of 10 live LFO outputs from `-1` to `1`.
- `lfoPhase`: frozen array of 10 LFO cycle positions from `0` to `1`.
- `lfoLead`: index `0` to `9` of the strongest LFO modulation row that is not bypassed, or `-1` when none is active.
- `tempo`: host tempo in beats per minute.
- `drive`, `cutoff`, `resonance`, `warp`: distortion amount, Filter 1 openness, filter resonance, and oscillator warp amount.
- `warmth` and `drift` give the effective analog saturation and pitch instability, falling back to the patch value or `0`.
- `detune` gives the strongest active unison detune across enabled oscillators, or `0` at rest.
- `rackCutoff` gives the wet-weighted low-pass aperture of the rack filter, or `1` when none is active.
- `wobble` gives the scaled LFO 1 modulation depth on the wet rack filter cutoff (four times the engine depth, capped at `1`), or `0`.
- `lfoRate` gives LFO 1's free rate mapped logarithmically from `0.1` to `24` Hz, falling back to the patch rate or `2` Hz.
- `space`, `squeeze`: reverb, delay, and Bode frequency shifter mix amount, and compressor amount, preferring the engine's effective value when present.
- `edge`: the engine's edge feature, from oscillator A's wavetable position and warp amount.
- `formant`: `1` when Filter 1 is on and is the formant type, otherwise `0`.
- `spread`: the dimension mix of the first `hyper` slot that is not bypassed.
- `warmth`, `drift`: analog saturation and analog pitch drift.
- `detune`: the strongest unison detune among the sounding voices.
- `rackCutoff`: how open the rack low-pass filter is, `1` when there is none.
- `wobble`: how far LFO 1 moves the rack filter cutoff.
- `lfoRate`: the LFO 1 free rate setting, on a logarithmic scale from 0.1 to 24 Hz.

The last six, and `drive`, `cutoff`, `resonance`, `warp`, `space` and `spread`, are the engine's effective values after modulation when the plugin publishes them. The full definitions are in `docs/creature-contract.md`.
- `pointerX`, `pointerY`: the pointer position from `0` to `1` across the canvas from the top left, or `-1` for both when the pointer is outside it.
- `mud`, `phase`, `strain`: heuristic mix flaw levels for low-mid mud, low-end stereo phase cancellation, and over-compressed crest strain.

## The three rules for a creature

1. Draw only from `signals`. Do not animate anything that is not driven by a signal, apart from a slow idle motion while `awake` is near `0`.
2. Do not touch the patch, the plugin bridge, the network, or browser storage.
3. Keep `draw` fast, and free any allocated WebGL objects or timers in `dispose()`.

A creature that throws while starting or drawing is replaced by the example for the rest of the session. The saved choice stays the creature the user picked.
