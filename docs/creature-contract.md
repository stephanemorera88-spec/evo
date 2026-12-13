# The creature contract

EVO's creature is a swappable part. A creature is one JavaScript module that receives numbers
describing the sound and draws a picture. It never touches the synth. Anyone can write one without
reading the engine.

## The whole interface

```js
// creatures/<name>/creature.js
export default function createCreature(canvas) {
  return {
    draw(signals) {},   // called once per animation frame
    zoneAt(x, y) {},    // optional. x, y from 0 to 1 across the canvas from the top left.
                        // Returns 'crown', 'core', 'left', 'right' or null
    dispose() {},       // free what you allocated
  };
}
```

That is all a creature author has to learn. `canvas` is yours to use with WebGL or 2D. EVO sizes it
and calls `draw` while the window is visible.

## Signals, version 1

`signals` is a plain frozen object. Every key is present on every frame. Values are 0 to 1 unless
the table says otherwise. EVO computes them once, so every creature reads the sound the same way.

| Key | Meaning | Source |
|---|---|---|
| `time`, `dt` | seconds since the window opened, seconds since the last frame | clock |
| `awake` | eases to 1 while there is sound or input (pointer move, key, sentence) within the last three seconds, back to 0 at rest | measured |
| `level`, `peak` | loudness of the output now | measured |
| `bands` | six numbers, sub to air | measured |
| `brightness` | share of energy in the top two bands | measured |
| `width` | stereo width | measured |
| `notes` | how many voices are sounding (integer) | engine |
| `env` | four numbers, the live level of envelopes 1 to 4 | engine |
| `lfo` | ten numbers from -1 to 1, the live output of each LFO | engine |
| `lfoPhase` | ten numbers, where each LFO is in its cycle | engine |
| `lfoLead` | index of the LFO with the strongest routing, or -1 | patch |
| `tempo` | host tempo in beats per minute | host |
| `drive`, `cutoff`, `resonance`, `warp` | how hard the patch is distorting, how open the filter is, how resonant, how much warp | patch |
| `space` | reverb and delay amount | patch |
| `squeeze` | compression amount | patch |
| `edge` | the engine's edge feature, from oscillator A's wavetable position and warp amount | engine |
| `formant` | 1 when Filter 1 is on and is the formant type, otherwise 0 | patch |
| `spread` | the mix of the first widening effect that is not bypassed (the `hyper` slot's dimension mix) | patch |
| `pointerX`, `pointerY` | where the pointer is, 0 to 1 across the canvas from the top left, or -1 for both when it is outside | input |
| `mud`, `phase`, `strain` | mix problems. Heuristics with thresholds stated in `CREATURE-TRAITS.md` | measured |

New keys may be added in later versions. A key is never removed or redefined inside version 1.

## Rules for a creature

1. Draw only from `signals`. No motion that is not driven by a signal, apart from a slow idle while
   `awake` is near 0.
2. No access to the patch, the plugin bridge, the network or storage.
3. Keep `draw` fast.

## Touch

Sculpting stays in EVO. EVO reads the pointer, asks the creature `zoneAt(x, y)` which part is under
it, with `x` and `y` from 0 to 1 across the canvas measured from the top left, and turns the drag
into a patch edit with one undo step. A creature without `zoneAt` still works and uses EVO's
default four screen zones (`web/zones.mjs`).

## What ships with it

- Two creatures, so the seam is real. The glass creature that ships today, moved behind this
  interface, and a small example of about sixty lines that people can copy.
- A creature lab page that plays recorded signal tracks into any creature in a browser. No Ableton
  and no plugin build needed to make one.
- A contract test that plays the recorded tracks into each creature and fails if the creature reads
  a key that is not in `signals`, never draws, or throws. The signals test checks that every key is
  present and in range.

## Choosing a creature

Version 1 picks creatures at build time. Drop a folder in `creatures/`, rebuild, and it appears in a
menu. A folder name uses only lowercase letters, digits, hyphen and underscore, and the page build
and the plugin build stop with a message on any other name. A creature that throws is replaced by
the example for the rest of that session, and the saved choice stays the one the user picked. Loading a creature file at run time is left for later, because it means running someone
else's code inside the plugin and that needs a sandbox first.

## First behaviours on the glass creature

- Breathing. The body swells and settles with `env[0]` and `level`.
- Spine pulse. A pulse travels the spine in time with `lfo[lfoLead]`, at the real LFO rate.
- Skin. `drive` roughens the surface.

## Phase 1 additions to signals v1

All new keys are finite, normalized to 0 through 1, and always present. Old tracks continue to work. The runtime prefers the effective engine value, including zero, to the unmodulated patch.

| Key | Meaning | Older source fallback |
|---|---|---|
| warmth, drift | Analog saturation and pitch instability | Patch, then zero |
| detune | Strongest active unison detune | Zero |
| rackCutoff | Rack low-pass aperture, twice the logarithmic cutoff fraction, wet-weighted and capped at one | One |
| wobble | Sum of absolute LFO 1 depths on wet rack cutoff, weighted by auxiliary source and scaled by four | Zero |
| lfoRate | LFO 1 free-rate knob, logarithmic from 0.1 to 24 Hz | Patch rate, then 2 Hz |

The engine publishes latest completed 60 Hz windows independently of the editor.
The native feature envelope includes sampleEnd (exclusive, reset on prepare),
sampleRate in Hz and windowSamples. Meter boundaries follow audio samples.
Control snapshots describe the end of the processing chunk containing that
boundary. A slow consumer may skip windows. Sample-offset DAW MIDI remains
on the audio clock. Editor audition notes enter at the next callback boundary.
A future event consumer must use a dedicated ordered queue for note edges.

For the synth adapter, width and detune use enabled unison oscillators. The
strongest sounding voice supplies each per-voice control. At rest the global
setting applies. Warp excludes distortion, which contributes to drive along
with wet Filter 1 drive and wet rack distortion. Resonance includes rack
filters. Space is capped at 0.85 × reverb + 0.65 × delay + Bode mix. Spread
uses dimension mix. Each rack type uses its strongest processed slot on an
unmuted bus, including smoothing and modulation. These are control values,
not measurements of the energy passing through each effect.
