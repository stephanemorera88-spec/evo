# EVO creature trait table

Every visible change on a creature comes from one measurement or one patch value in `signals`.
`web/signals.mjs` computes the frozen `signals` object once per animation frame from the latest
`features` event, the current patch, the clock, and the previous `signals` object, following
`docs/creature-contract.md`.

## Signals mapping (`computeSignals` in `web/signals.mjs`)

A rack slot or matrix row whose `bypass` is `true` or `1` contributes nothing, and a lookup by type
takes the first slot of that type across `main`, `bus1`, `bus2` that is not bypassed. The page before
creatures were modules counted a bypassed reverb or delay in the droplets, which was wrong and is not kept.

| Signal key | Range | Mapping |
|---|---|---|
| `time` | `>= 0` | Seconds since the window opened (`clock` or `clock.time`, 0 if non-finite or negative) |
| `dt` | `0..1` | `clamp01(time - prev.time)`, or 0 on the first frame |
| `awake` | `0..1` | Moves toward 1 while `clock.active` is true and toward 0 otherwise, keeping `0.96 ^ (60 * dt)` of the distance each frame (4% per frame at 60 frames per second) |
| `level` | `0..1` | `clamp01(features.rms)` |
| `peak` | `0..1` | `clamp01(features.peak)` |
| `bands` | 6 of `0..1` | Frozen `[sub, bass, lowMid, mid, presence, air]`, each `clamp01(features.<band>)` |
| `brightness` | `0..1` | `clamp01(features.brightness)`, share of band energy in `presence + air` |
| `width` | `0..1` | `clamp01(features.widthNorm)`, unison stereo width from the core |
| `notes` | integer `0..64` | `round(features.voices)` clamped to `0..64`, 0 when not a number |
| `env` | 4 of `0..1` | Frozen `features.envOut[0..3]`, each clamped to `0..1` |
| `lfo` | 10 of `-1..1` | Frozen `features.lfoOut[0..9]`, each clamped to `-1..1`, 0 when missing |
| `lfoPhase` | 10 of `0..1` | Frozen `features.lfoPh[0..9]`, each clamped to `0..1` |
| `lfoLead` | `-1` or `0..9` | 0-based index of the `lfo1..lfo10` source with the largest `abs(amount)` (> 0) among `patch.matrix` rows that are not bypassed, or `-1` |
| `tempo` | `20..300` | `features.tempo` clamped to `20..300` when positive, otherwise `120` |
| `drive` | `0..1` | `clamp01(features.drive)`, maximum active distortion slot drive from the core |
| `cutoff` | `0..1` | `clamp01(features.cutoffNorm)`, normalized Filter 1 cutoff when Filter 1 is on, otherwise `1` |
| `resonance` | `0..1` | `clamp01(features.resonance)` when published, otherwise `max` of `filter1.res` (when `filter1.on`) and `filter2.res` (when `filter2.on`), or `0` |
| `warp` | `0..1` | `clamp01(features.warp)` when published, otherwise maximum `warp1.amount` or `warp2.amount` across `oscA`, `oscB`, `oscC` that are on and whose warp `mode` is not `off` |
| `warmth` | `0..1` | `clamp01(features.warmth)` when published, otherwise `clamp01(patch.analog.warmth)` |
| `drift` | `0..1` | `clamp01(features.drift)` when published, otherwise `clamp01(patch.analog.drift)` |
| `detune` | `0..1` | `clamp01(features.detune)`, strongest unison detune among sounding voices |
| `rackCutoff` | `0..1` | `clamp01(features.rackCutoff)`, normalized rack low-pass cutoff, `1` when none is active |
| `wobble` | `0..1` | `clamp01(4 * features.wobble)`, effective LFO 1 depth on rack filter cutoff |
| `lfoRate` | `0..1` | `clamp01(log(max(0.1, rate) / 0.1) / log(240))` from `features.lfoRate` or `patch.lfo1.rate` (default `2` Hz) |
| `space` | `0..1` | `clamp01(features.space)` when published, otherwise `clamp01(reverbMix * 0.85 + delayMix * 0.65 + bodeMix)` from the first active `reverb`, `delay` and `bode` slots |
| `squeeze` | `0..1` | For the first `compressor` slot that is not bypassed and has `ratio > 1`, `clamp01(mix * (((ratio - 1) / 19) * 0.6 + (-threshold / 60) * 0.4 + (multiband ? 0.25 : 0)))`, otherwise `0` |
| `edge` | `0..1` | `clamp01(features.edge)`. The core computes it as `clamp01(oscA.wtPos * 0.7 + oscA.warp1.amount * 0.5)` from the modulated values (`dsp/EvoCore.h`) |
| `formant` | `0` or `1` | `1` when `filter1.on` and `filter1.type` is `formant`, otherwise `0` |
| `spread` | `0..1` | `clamp01(features.spread)` when published, otherwise `clamp01(dimMix)` of the first `hyper` slot that is not bypassed, or `0` |
| `pointerX`, `pointerY` | `0..1` or `-1` | `clock.pointerX` and `clock.pointerY` when both are numbers from 0 to 1 (across the canvas from the top left), otherwise `-1` for both |
| `mud` | `0..1` | `features.rms > 0.01 ? clamp01((features.lowMidRatioDb + 6) / 12) : 0` |
| `phase` | `0..1` | `(features.sub + features.bass) > 0.005 ? clamp01((0.38 - features.correlationLow) / 0.95) : 0` |
| `strain` | `0..1` | `features.rms > 0.015 ? clamp01((5.2 - features.crest) / 3.4) : 0` |

Patch switches (`on`, `bypass`, `multiband`) count as set only when they are `true` or `1`.

### Activity (`createActivity` in `web/signals.mjs`)

`clock.active` comes from `activity.activeAt(time, features)`. It is true while the last sound or the
last input is at most 3 seconds old. Sound is `features.rms > 0.002` or `features.peak > 0.005`.
Input is reported with `activity.input(time)`: the page calls it from `awakenOrganism` (pointer down,
keys, sentences, buttons, the console) and on every pointer move over the creature, and the lab calls
it on every pointer move over its canvas (`createTrackPlayer` in `web/tracks.mjs`). The page and the
lab report the pointer as `clock.pointerX` and `clock.pointerY` from the canvas `pointermove` event
and set both to `-1` on `pointerleave`.

## Trait tables of the other creatures

The glass creature's traits are below. The other creatures keep their tables beside their code, and every trait there follows the same rule.

- `creatures/alive/TRAITS.md`, the glass behaviours over footage states picked by the sound
- `creatures/alive-glow/TRAITS.md`, alive with its light spilling into the dark around it
- `creatures/alive-forms/TRAITS.md`, footage of twenty-five states picked by the sound
- `creatures/alive-3d/TRAITS.md`, the live 3D organism

## Glass creature sound traits (`creatures/glass/creature.js`)

The glass creature eases each scalar value toward its target by 0.14 per frame (unless the row states
another rate) and passes it to `FRAG_SRC` as the uniform named in the last column. Below full `awake`, the first three rows and
the harmony row blend toward a dormant breath: target = `sound * awake + dormant * (1 - awake)`.

| Signal mapping | Dormant breath | What the glass creature does | Code (`FRAG_SRC` unless named) |
|---|---|---|---|
| `(bands[0] + bands[1]) * 4.2`, never below `0.14 + 0.05 * sin(time * 1.8)` | `0.20 + 0.10 * sin(time * 1.4)` | the amber core around the heart swells and its inner amber glow rises | `u_heartbeat`, `beatAmp`, `heartGlowBoost` |
| `(bands[2] + bands[3]) / (sum(bands) + 1e-6) * 1.4 + formant * 0.3` | `0.35 + 0.08 * cos(time * 0.9)` | the liquid flows faster, its surface ripple and caustic glints grow, and above 0.30 the fluid ribbons glow cyan | `u_viscosity`, `tFlow`, `liquidUv`, `cyanZone` |
| `brightness * 2.6 + edge * 0.25` | `0.32 + 0.06 * sin(time * 1.1)` | the crystal spires extend up and to the right, the crystals glow violet, the colour fringe on them widens, and above 0.32 the brightest tips flare | `u_crystals`, `spirePush`, `crystalBoost`, `tipMask`, `dispOffset` |
| `width * 0.75 + spread * 0.5` | none | the sides of the body stretch outward and the droplet orbit widens slightly | `u_wingSpan`, `wingFactor`, `orbitSpan` |
| `space` | none | the 14 glass droplets orbit wider | `u_droplets`, `orbitSpan` |
| `clamp01(env[0] * level * 3.5)`, eased by 0.5 per frame while rising and 0.06 per frame while falling, because `level` is one short audio block and on a pluck stays high for a single frame | none | the body grows by about 3.6% about the image centre at full breath and the liquid interior expands and loosens, settling back to rest in silence | `u_breath`, `breathScale`, `breathVolume`, `liquidMobility` |
| `(lfoPhase[lfoLead], clamp01(abs(lfo[lfoLead])) * awake)`, position eased forward by 0.35 per frame, across the 1 to 0 wrap when the phase is behind by more than half a cycle, and set to the phase when it is behind by less (an LFO restart); brightness eased by 0.14 per frame; `(0, 0)` when `lfoLead` is `-1` | none | a band of light travels the curved spine from base through core to crown once per active LFO cycle | `u_spinePulse`, `spineS`, `spinePerp`, `spineBand` |
| `clamp01(drive) ** 0.75`, eased by 0.14 per frame | none | fine high-frequency grain displaces the surface and breaks specular reflections into sharper, brighter glints without fracture lines | `u_skin`, `skinGrain`, `skinMask`, `surfNorm`, `skinSpec` |
| `awake` | | the body brightens from 0.86 to 1.06 of its colour | `u_awake` |
| `pointerX`, `pointerY` | | the body tilts toward the pointer, `((pointerX * 2 - 1) * 0.28, (pointerY * 2 - 1) * 0.22)`, eased by 0.08 per frame, back to `(0, 0.06)` when the pointer is outside | `u_camRot`, `tilt` |

## Flaws (heuristic thresholds)

| Signal | What the glass creature does | Code (`FRAG_SRC`) |
|---|---|---|
| `mud`, the low mid ratio in dB mapped from -6 dB to +6 dB onto 0 to 1, zero when RMS is at or below 0.01 | grey fog pools around the base | `u_mudFog` |
| `phase`, `(0.38 - correlationLow) / 0.95` from the low band stereo correlation, zero when sub plus bass is at or below 0.005 | the body sags and trembles, a sideways colour fringe appears, the amber core turns grey and its glow dims | `u_phaseSlouch`, `slouchArch`, `dispOffset`, `heartGlowBoost` |
| `strain`, `(5.2 - crest) / 3.4` from the crest factor, zero when RMS is at or below 0.015 | white cracks spread over the body, and the float, heartbeat and liquid motion stiffen | `u_strain`, `floatBreath`, `beatAmp`, `liquidMobility` |
| Harmony, `min(1, 5 * level + 0.35) * (1 - mud * 0.95) * (1 - phase * 0.95) * (1 - strain * 0.85)`, dormant `0.65` | above 0.45 a soft violet bloom lights the body | `u_harmony` |

When `mud` or `phase` passes 0.35, or `strain` passes 0.42, `evaluateFlaws` in `web/page-controller.mjs`
flags the flaw for the heal chips above the echo line and the Analog Console telemetry badges. Clicking a
heal chip runs `cleaner low end`, `heartbeat centred` or `warmer, less compression` through the session as
one undo step.

## Touch

Dragging on the creature sculpts the patch. The zone under the pointer comes from the creature's
`zoneAt(x, y)` when it has one, or from `screenZoneAt` in `web/zones.mjs` when it does not or when it
throws (`createCreatureHost` in `web/creature-host.mjs`). The glass creature uses `screenZoneAt` as its
`zoneAt`. `sculptZoneFromCreatureZone` in `web/page-controller.mjs` reads `left` and `right` as the wings and `null`
as the halo, and the drag is committed through `session.applyDirect` as one undo step.

| Zone | Vertical drag | Horizontal drag |
|---|---|---|
| Core (`core`) | analog warmth | analog drift |
| Crown (`crown`) | Filter 1 cutoff | Filter 1 resonance and drive |
| Wings (`left` or `right`) | Oscillator A warp amount | Oscillator A unison width and detune |
| Halo (`null`) | mix of the first `bode`, `reverb` or `delay` slot, or Filter 1 cutoff when there is none | LFO 1 rate |

## Effective controls and metering

[Phase 1 signal definitions](docs/creature-contract.md#phase-1-additions-to-signals-v1)
take precedence over the patch-only fallbacks above when the DSP publishes
effective values. Bass through air use stereo band energy over complete 60 Hz
windows. Anti-phase input can therefore register a phase warning even when
its mono sum cancels. The warning thresholds remain heuristic and unchanged.
See the [live 3D table](creatures/alive-3d/TRAITS.md) for the gesture responses.

### Alive 3D shape and texture

| Signal | Visible response |
|---|---|
| Strongest of warp, formant, chord, resonance, brightness, stereo width, spread, space, filter closure and pulse | A single eased reveal parts the violet crystal petals and opens the obsidian shell to show the mineral chambers. |
| Lower of `cutoff` and `rackCutoff` | The single iris and socket follow the current filter opening. |
| Opening relative to its slow average | The petals expand, cavern folds spread and the mineral tint clears as interior light rises on opening. Closing restores the tint and contracts the folds. Static cutoff gives no pulse. |
| Wobble rate | The interior follows every measured cutoff cycle, including Filter 1 driven by LFO 2 and the rack filter driven by LFO 1. |
| `wobble`, `lfoPhase[0]`, `lfoRate` | Only active rack wobble lights the emerald band on the crest. |
| Warp and formant | Fold and twist the recessed mineral chambers and part the two petal layers. |
| Warp from 25% to 75% | The petals turn translucent early so the dome spiral shows through while the outer facets hold their violet crystal light, peaking at 50%. |
| Voice count | Two notes bring out the first scalloped ring. Three and four notes open the existing mandala. |
| Brightness and formant | Round amber and indigo cells sharpen into silver and cyan facets. |
| Resonance | Spectral rings, colour separation at the glass edge and taller quartz. |
| Width and spread | A horizontal lens forms around the round bezel. |
| Space | Deep reflected echoes, a droplet orbit and a radial glow emerge from black. |
| Drive | The cool glass transitions to the molten iris and hot chrome. |

Sharp attacks can
raise two small curls. See the [renderer mappings](creatures/alive-3d/TRAITS.md).
