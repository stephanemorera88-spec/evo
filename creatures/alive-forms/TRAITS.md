# Alive forms trait table

`creatures/alive-forms/creature.js` is the `alive` creature with twenty-five footage states in place of six. It runs the same glass shader (`web/glass-creature-core.mjs`) over two cross-fading `<video>` decks. The six original states play from `creatures/alive/states.mp4`, and nineteen new forms play from `creatures/alive-forms/forms.mp4`. Every behaviour in `creatures/alive/TRAITS.md` applies as written (framing fade, `dt * 60` easing and pause rules, playback rate, morph dissolve, flinch, and the shader traits and flaws), except where this table states otherwise.

## The footage

`forms.mp4` is cut by `node tools/alive-forms/cut-forms.mjs` from the five reference clips in `lab/creature-refs/` (kept out of the repository) (`states_copy_*_1080p.mp4`). Each segment is cut frame-exact, scaled to 960 by 540 and played forward then backward, so its last frame meets its first. The script writes the start and end of every segment to `creatures/alive-forms/segments.mjs`.

| State | Clip | Seconds in the clip | What it shows |
|---|---|---|---|
| `chromeEye` | 1, `49fb9434` | 1.70 to 2.70 | the chrome body's crystal eye opens |
| `chromeFolded` | 1 | 3.60 to 6.00 | folded liquid chrome with amber and cyan veins |
| `flower` | 1 | 11.00 to 13.30 | the crystal flower core lit inside the veins |
| `chromeSplash` | 1 | 13.70 to 14.90 | the chrome body splashes outward |
| `singleEye` | 2, `04938060` | 0.05 to 1.45 | one eye on the glass body, before it splits |
| `twinFlowers` | 2 | 3.00 to 6.00 | twin mandala flowers |
| `twinSplash` | 2 | 7.60 to 8.80 | the twin flowers throw a splash |
| `starburst` | 2 | 11.80 to 12.90 | the twin flowers merged into one starburst |
| `goldBurst` | 2 | 13.30 to 14.90 | the starburst bursts in gold |
| `hotEye` | 3, `0a08fd46` | 0.20 to 3.20 | black body with one red disc core |
| `hotTwin` | 3 | 4.20 to 6.00 | twin red cores and red veins |
| `hotSpirals` | 3 | 6.40 to 7.40 | the red cores spin into spirals |
| `hotBurst` | 3 | 13.20 to 14.90 | white-hot burst |
| `fractalEye` | 4, `9cc973f9` | 0.10 to 1.60 | the eye grows fractal branches |
| `fiveFlowers` | 4 | 4.00 to 7.00 | the flowers multiply to five |
| `lattice` | 4 | 12.40 to 14.80 | chrome coral lattice fills the frame |
| `frostEye` | 5, `f6bafc45` | 0.20 to 2.60 | a red eye inside a frost-white fractal field |
| `frostSpirals` | 5 | 5.00 to 8.00 | twin spirals inside the field |
| `frostBurst` | 5 | 13.20 to 14.90 | white-hot burst inside the field |

## Framing (no signal)

`alive` fades the outer 10% of the footage at the sides and 12% at top and bottom to black, because its haze ends in a straight line at the frame. Six of the new forms fill the whole frame, and on them that fade showed as a rounded rectangle with straight edges. Their border is two to five times brighter than the glass footage's (mean luma of the outer band in the untouched footage, against 17 for `calm`).

| State | Left band | Top band |
|---|---|---|
| `lattice` | 62 | 89 |
| `frostSpirals` | 57 | 57 |
| `frostBurst` | 51 | 64 |
| `frostEye` | 40 | 46 |
| `hotBurst` | 29 | 44 |
| `fiveFlowers` | 23 | 40 |

These six fade along an oval in place of the box, `1 - smoothstep(0.6, 1.0, length((uv - 0.5) * 2))`, which starts 60% of the way out from the centre and reaches black at the edge midpoints and the corners. Every other state keeps the box fade of `alive`. `u_oval` eases between the two at `0.08` per 60 fps frame across a morph. Like the box fade it is fixed framing and carries no meaning. Frames before and after are in `build/demo-frames/alive-forms/edge-before` and `edge-after`.

## Footage state selection (`pickState` in `creatures/alive-forms/creature.js`)

The mapping is PROPOSED. Stephane has not confirmed it.

The internal scalars of `alive` (`energy`, `drive`, `lfoEnv`, `warmth`) are kept with the same targets and rates. Five more are added, all advancing only while `dt > 0`.

- `warp` targets `clamp01(signals.warp)`, eased at `0.1` per 60 fps frame.
- `spread` targets `clamp01(max(signals.width, signals.spread))`, eased at `0.1` per 60 fps frame.
- `chord` targets `1` while `signals.notes >= 2`, otherwise `0`, eased at `0.05` per 60 fps frame rising and `0.02` falling, so an arpeggio that dips to one note between chord tones does not drop the twin forms.
- `held` is the seconds of sound so far. It counts up by `dt` while `energy > 0.12`, holds while `energy` is between `0.08` and `0.12`, and goes back to `0` once `energy <= 0.08`.
- `burst` is the seconds a burst has left. A strong onset sets it to `2.4`. A strong onset is `peak - 2 * heldPeak - 0.04 > 0.30` (the flinch onset of `alive` with a higher bar) while `awake >= 0.25`, at least `8` seconds after the last strong onset. It counts down by `dt`.

The family of the sound comes first, then the state within the family.

| Priority | Family | Condition | State |
|---|---|---|---|
| 1 | rest | `awake < 0.25` or `energy <= 0.05` | `calm` |
| 2 | burst | `burst > 0`, any family below | the family's burst state, in the last column of the family table |
| 3 | frost | `drive > 0.65` and `warp > 0.5` | `frostSpirals` when `chord > 0.5` or `lfoEnv > 0.25`, otherwise `frostEye` |
| 4 | hot | `drive > 0.65` | `hotSpirals` when `lfoEnv > 0.25`, `hotTwin` when `chord > 0.5`, otherwise `hotEye` |
| 5 | driven | `0.4 < drive <= 0.65` | `spiked` |
| 6 | warm drive | `0.2 < drive <= 0.4` | `molten` |
| 7 | fractal | `warp > 0.3` | `lattice` when `warp > 0.75`, `fiveFlowers` when `warp > 0.5`, otherwise `fractalEye` |
| 8 | twin | `chord > 0.5` | `starburst` when `lfoEnv > 0.25`, `twinFlowers` when `held > 2.0`, otherwise `singleEye` |
| 9 | ribbons | `lead >= 0`, `lfoEnv > 0.25` and `energy > 0.12` | `ribbons` |
| 10 | wide | `spread > 0.5` and `energy > 0.12` | `chromeFolded` |
| 11 | vowel | `formant` is `1` and `energy > 0.12` | `chromeEye` |
| 12 | clean | `energy > 0.12` | `flower` when `held > 2.5`, otherwise `reach` |
| 13 | quiet | `warmth > 0.45` | `warm` |
| 14 | quiet | otherwise | `calm` |

| Family | Burst state |
|---|---|
| frost | `frostBurst` |
| hot, driven, warm drive | `hotBurst` |
| fractal | `goldBurst` |
| twin | `twinSplash` |
| ribbons, wide, vowel, clean, quiet | `chromeSplash` |

### Loops

Each state plays forward then backward, so its last frame is its first. A same-state loop cross-fades over `min(0.7, 0.25 * length / playbackRate)` seconds, where `length` is the state's length in the footage, and starts that long before the end. `alive` fades over a fixed 0.7 seconds, which is fine for its states of 5 to 19 seconds. The new forms are 1.9 to 5.9 seconds long and play at up to 2.5 times speed, and with the fixed fade a short state spent nearly all its time fading into itself, ghosting, and was never free to change. Seen on 2026-12-09 in `build/alive-forms/timeline-loopfade`, where the chord held `singleEye` for six seconds and never reached `twinFlowers`.

### Flicker

A state changes only after `MIN_DWELL = 1.6` seconds in the last one and then morphs over `MORPH_SECONDS = 1.3`, so the footage changes at most once every 2.9 seconds. A new state must also stay wanted for `SETTLE = 0.3` seconds before the morph starts (a burst goes at once). Without it, turning warp from 0 to 0.9 in one move stopped on `fractalEye` for 2.9 seconds on the way to `lattice`, because the eased warp crossed 0.3 first (seen in `build/demo-frames/alive-forms/timeline` before the fix). Four of the inputs would still swing near a threshold, and each has its own guard.

- `notes` flips between 1 and 2 on an arpeggio or a release tail. `chord` eases slowly and the threshold sits at 0.5.
- `held` resets whenever the sound stops, which on a pluck happens every note. It holds between `energy` 0.08 and 0.12, and `flower` and `twinFlowers` need 2 seconds or more of sound, so a run of short plucks stays on `reach` or `singleEye`.
- A drum loop or a pluck run gives an onset on almost every hit. The 0.30 bar, the 8 second gap between bursts and the 2.4 second hold make a burst an event, at most one in 8 seconds.
- `drive` and `warp` come from the patch and move only when someone turns them, but a drag that settles near a threshold such as `drive 0.65` can sit across it. The 0.1 ease and the dwell keep that to one change per 2.9 seconds. If it shows on the call, the fix is a hysteresis band of 0.05 on each threshold.

## Live layer per state (`LIVE` in `creatures/alive-forms/creature.js`)

The body map that every live behaviour reads comes from the footage colour (`sampleAnatomyRaw`, as in `alive`). The tuning was done on the glass footage of `states.mp4`. On the new footage some behaviours fight the picture, so each state scales the three channels of the body map before the shader uses them. `u_live = vec3(depth, amber, crystal)` multiplies `vec3(depth, amber, crystal)`. It eases toward the incoming state's values over the morph (`0.08` per 60 fps frame).

- `depth` scales skin grain under drive, the strain cracks, the liquid ripple, the cyan glow, the spine pulse band and the parallax.
- `amber` scales the heartbeat swell and the amber heart glow.
- `crystal` scales the violet crystal glow, the spire push and the tip flare.

The six original states keep `1, 1, 1`. The new forms were rendered in headless Chrome under a loud, bright, strained sound (`level 0.25`, `brightness 0.35`, `strain 0.6`, `space 0.4`, `drive 0.9` on the hot and frost forms) and compared with the same footage untouched. The frames are in `build/alive-forms/live-v1` (all at full strength) and `build/alive-forms/live-v2` (after).

| States | `u_live` | What fought the footage at full strength |
|---|---|---|
| `calm`, `reach`, `warm`, `molten`, `spiked`, `ribbons`, `singleEye` | `1, 1, 1` | nothing, this is the glass footage the layer was tuned on |
| `chromeEye`, `chromeFolded`, `flower`, `chromeSplash` | `1, 1, 0.45` | the violet crystals tore at the spire push and glowed over the chrome |
| `twinFlowers`, `twinSplash`, `starburst` | `1, 1, 0.35` | the crystals and the mandala petals tore and lit electric violet |
| `fractalEye`, `fiveFlowers`, `lattice` | `0.8, 1, 0.4` | the same violet tearing on the flowers, and the bright lattice took a cyan cast |
| `hotEye`, `hotTwin`, `hotSpirals` | `0.6, 0.45, 1` | red reads as amber everywhere, so the heart glow turned the deep red crystals orange, and skin grain at full drive broke up the black body |
| `frostEye`, `frostSpirals` | `0.25, 0.45, 1` | skin grain and the strain cracks on the bright field turned the soft frost into glitter |
| `goldBurst`, `hotBurst`, `frostBurst` | `0.4, 0.45, 0.5` | the white flash fills the frame, and grain, cracks and glow on it read as noise |

The behaviours that do not read the body map (droplets, hover tilt, flinch, morph seam, sleep dimming, mud fog and the phase sag) run at full strength on every state.
