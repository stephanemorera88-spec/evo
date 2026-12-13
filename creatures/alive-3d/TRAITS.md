# Alive-3D creature trait table

The visual references below inform the materials and anatomy. The current design keeps the transformations inside one body with one eye.
1. `creatures/glass/albedo.jpg` (clear refractive liquid glass with inner amber, cyan, and amethyst crystal).
2. `creatures/alive/states.mp4` (six energy and texture states of the glass organism).
3. Reference study `49fb9434` (thick folded iridescent liquid chrome body with blooming crystal flower eye and glowing belly veins).
4. Reference study `04938060` (eye core that splits into two crystal flowers, lights cyan-gold branching veins, and throws liquid splash drops).
5. Reference study `0a08fd46` (hot obsidian-chrome variation with ruby crystal bank and magma veins, dual cores spinning into spirals, ruby liquid throw, and white-hot burst).
6. Reference study `9cc973f9` (fractal variation: 1 to 5 blooming crystal mandala flowers nested in a subdividing 3D chrome coral lattice whose branches end in beads).
7. Reference study `f6bafc45` (hot + fractal variation with a pale frost-white spiral fractal field and orange buds in the space around the body).

State uses the signal clock, with a 100 ms maximum step and frame-rate independent smoothing. Pausing the clock (`dt = 0`) holds every eased value and every phase. `awake`, `sleepBreath`, `bend`, `fieldGlow` and the LFO 1 phase are read directly from the signals and still follow them.

Below full `awake`, the heartbeat, fluid flow, crystal bank, and harmony rows blend toward the dormant idle breath from `CREATURE-TRAITS.md`: `target = sound * awake + dormant * (1 - awake)`.

| Behaviour | State and uniform | Formula from `signals` | Ease or spring constants | 3D anatomy, lights, and shader terms |
|---|---|---|---|---|
| Interior reveal | `reveal` | Smoothstep from 0 to 1 on the strongest normalized control below | Ease the maximum at 0.14 per frame before smoothstep | Opaque violet crystal petals part and thin as the dark shell becomes transmitting glass. |
| Glass and chrome | `chrome` | `clamp01(0.14 + 0.65 * (squeeze + max(0, edge - 0.18) + formant))` | 0.12 | Interior folds preserve transmission through reflective glass. |
| Temperature | `heat`, `skin`, `whiteHot` | Drive raised to 0.75. Drive above the heat threshold of 0.65 and high level ignite the core. | 0.14, flash rises at 0.22 and falls at 0.08 | Amethyst to garnet, hot filaments and a short central flare. |
| Internal fractals | `foldDepth`, `chord`, `facets` | Independent controls below | Depth 0.10, chord and facets 0.14 | A single iris and a recessed, refracted cavern |
| Depth | `droplets`, `fieldGlow` | Effective space and wakefulness | 0.14 | Beads, reflected bands and depth haze |
| Always-visible eye core and breath bloom | `eyeOpen` / `u_eyeOpen` (`float`), `breath` / `u_breath` (`float`) | `breath` targets `clamp01(env[0] * level * 3.5)`; `eyeOpen` targets `clamp01(0.54 + (0.22 * cutoff + 0.24 * breath + 0.14 * heartbeat) * awake)` | `breath` eases at `0.5` rising, `0.06` falling; the cutoff contribution is immediate, with the remaining eye response eased at `0.12` per 60 fps frame | Keeps the convex 3D crystal cabochon iris and sacred-geometry lotus mandala clearly visible inside its circular liquid-chrome bezel even at rest (`eyeOpen = 0.54` in `silence`), dilating the socket aperture vertically in `SHELL_VERT` (`u_eyeOpen`) and blooming the 24 faceted lotus petals and body volume (`1.0 + 0.065 * breath`) on notes |
| Body shape | `wingSpan`, `roundness`, `bend` | Width and spread, bass energy, drift and detune | 0.14 | A plump body blends into a horizontal lens. Sides undulate out of phase. |
| Core spiral vortex spin | `spiral`, `spiralPh`, `twist` | Cool spiral strength follows warp and formant. Heat adds the molten vortex. | 0.14 | The outer and inner jewels turn in opposite directions over a logarithmic spiral. |
| Subsurface belly vein tree and LFO pulse | `veinGlow` / `u_veinGlow` (`float`), `u_spinePulse` (`vec2`) | `veinGlow` targets `clamp01(0.18 + (level * 2.2 + viscSound * 0.52 + drive * 0.75) * awake)` using unsmoothed `viscSound`; `u_spinePulse` is `(0, 0)` when `lfoLead < 0`, else `(lfoPhase[lfoLead], clamp01(abs(lfo[lfoLead])) * awake)` | `veinGlow` eases at `0.18` rising, `0.07` falling; `u_spinePulse.x` forward at `0.35` across `1 -> 0` wraps (instant on retrigger drop `< 0.5`), `u_spinePulse.y` at `0.14` | Lights the multi-forking tree-like root vein network strictly inside the dark recessed belly cavern (`Inner_Cavern`, never on the outer chrome shell) in cyan-emerald and warm amber (shifting to blazing magma red-gold with `u_heat` and `u_heartbeat`), while active LFO cycles surge radially outward from the eye core along the branching veins |
| Brief liquid tips | `curl` | Peak minus twice the held peak minus 0.04 must exceed 0.30. | At least 0.85 seconds between triggers, decays over about half a second | Only arcs 00 and 03 appear, at most 24% of their authored length. Sustained controls cannot hold them open. |
| Flinch | `flinch` | A peak onset (`peak - 2 * held peak - 0.04 > 0`) kicks the spring velocity by `34 * onset` (clamped to `[-30, 30]`, not gated by `awake`) | Spring `-420 * position - 19 * velocity`, integrated at 240 Hz, position held within 1.5 | Squashes the body vertically by `1 - 0.08 * flinch` (kept between 0.75 and 1.25) and widens it to keep its volume |
| Heartbeat and bass amber swell | `heartbeat` / `u_heartbeat` (`float`) | `clamp01(max(0.14 + 0.05 * sin(time * 1.8), (bands[0] + bands[1]) * 4.2)) * awake + (0.20 + 0.10 * sin(time * 1.4)) * (1 - awake)` | Ease `0.14` per frame at 60 fps | Scales the eye (`0.94 + 0.18 * heartbeat`), warms the amber zone of the cavern (`0.42 + 0.85 * u_heartbeat`), floods the iris core with molten amber-gold on heavy bass (`clamp((u_heartbeat - 0.38) * 1.65, 0, 1)`, cooled by heat), and flares the starburst rays above `0.38` |
| Liquid wave flow | `viscosity`, `flowPh` | Mid-band energy share and formant | 0.14 | Sound drives the fluid wave and iris rotation. See clock rules below. |
| Refractive quartz | `crystals` | Brightness and edge | 0.14 | A low crest tucked into the glass, with a travelling LFO highlight. |
| Pointer lean and 3D parallax | `camRot` (`vec2`), `idlePh` (`float`) | Target `((pointerX * 2 - 1) * 0.34, (pointerY * 2 - 1) * 0.24)` while `pointerX` and `pointerY` are in `[0, 1]`, otherwise `(0, 0.05)`; `idlePh += dt * 0.50 * (1 - 0.65 * strain)`, wrapping every 20 turns | Ease `0.08` per frame at 60 fps; `idlePh` advances only when `dt > 0` | Orbits the 3D `PerspectiveCamera` on a spherical arc looking at `(0, 0.01, 0)` (`azimuth = -camRot.x * 0.84 + 0.048 * sin(idlePh)`, `elevation = 0.05 + camRot.y * 0.64 + 0.026 * cos(idlePh * 1.3)`, radius `4.72`, vertical offset `0.02`) while `organismGroup` leans and the eye core turns to track the pointer against the background fractal field |
| Flaw: mud | `mudFog` / `u_mudFog` (`float`) | `clamp01(mud)` | Ease `0.14` per frame at 60 fps | Pools 3D turbid grey fog across the lower belly lobes and cavern (`worldPos.y < -0.04`), clouds clear-glass transmission and dulls chrome contrast, desaturates lower colours, and dims bloom intensity by `1.0 - 0.55 * mudFog` |
| Flaw: phase | `phaseSlouch` / `u_phaseSlouch` (`float`), `tremblePh` (`float`) | `clamp01(phase)`; `tremblePh += dt * 22.0`, wrapping every 10 turns | Ease `0.14` per frame at 60 fps; `tremblePh` advances only when `dt > 0` | Sags `organismGroup` downward (`posY -= 0.13 * phaseSlouch`, `rotZ -= 0.10 * phaseSlouch`), trembles horizontally (`0.024 * phaseSlouch * sin(tremblePh)`), and widens the RGB refraction split (`0.16 * u_phaseSlouch`) |
| Flaw: strain | `strain` / `u_strain` (`float`) | `clamp01(signals.strain)` | Ease `0.14` per frame at 60 fps | Adds fine high-frequency surface tension shimmer above the flaw threshold (`smoothstep(0.45, 0.95, u_strain)`). Damps the surface waves (`1.0 - 0.68 * u_strain`), slows the liquid flow (`1 - 0.55 * strain`) and idle phase (`1 - 0.65 * strain`), damps vertical float (`1.0 - 0.70 * strain`), and shivers the crystals above `0.38` |
| Harmony | `harmony` / `u_harmony` (`float`) | `clamp01(min(1, level * 5 + 0.35) * (1 - mud * 0.95) * (1 - phase * 0.95) * (1 - strain * 0.85)) * awake + 0.65 * (1 - awake)` | Ease `0.14` per frame at 60 fps | Above `0.35` strengthens thin-film iridescence across the folded chrome lobes, less under heat. Above `0.45` it also lifts the bloom |
| Sleep and waking | `awake` (`float`), `sleepBreath` (`float`) | `awake = clamp01(signals.awake)` directly; `sleepBreath = (1 - awake) * (0.5 - 0.5 * cos((time % 4.0) * (pi * 0.5)))` | Follows `signals.awake` directly with no extra ease; autonomous sleep breath has a `4.0` second period from `signals.time` | Settles `organismGroup` downward (`-0.06 * (1 - awake)`), keeps the resting eye core visible and softly glowing (`eyeAwakeGain = mix(0.74, 1.06, awake)`, `shellAwakeGain = mix(0.58, 1.06, awake)`), retracts liquid tips, and adds `+0.026 * sleepBreath` idle swell |

Touch sculpting uses `screenZoneAt` from `web/zones.mjs` (`zoneAt: screenZoneAt`). Where `canvas.getContext("webgl2")` is not a browser `WebGL2RenderingContext` (such as the Node contract test with `web/test/stub-canvas.mjs`), `createCreature` runs the full signal state update on every frame and issues one stub WebGL draw call so contract verification exercises every read signal key without throwing. `dispose()` aborts pending loads and releases all Three.js geometries, materials, render targets, postprocessing passes, and WebGL renderer state.

## Effective controls

The iris and cavity share a recursive pattern in local coordinates. Each
fold rotates, mirrors and magnifies the previous one. Rounded cells turn
into cut facets. Fine contours fade as they approach pixel size. The shell
refracts the cavity while the iris retains its own motion and dark pupil.

| Input | Primary response |
|---|---|
| Lower of Filter 1 and rack cutoff | `aperture = min(cutoff, rackCutoff)` each frame. The socket draws inward by up to 0.27 local units, shading the upper and lower eye, damping refraction and leaving a dark pupil. The aperture scale on the iris goes from 0.64 to 1. |
| Resonance | Raises crystal scale Y by up to 0.38 and pushes the crest outward by 0.06. Adds 0.24 to channel dispersion, lights concentric spectral ridges and expands the outer petals. |
| Drive | Ruby and molten gold replace the cool mineral palette, surface grain increases |
| Wobble | Start the centre at the first aperture, then ease it toward aperture by `0.035` per 60 Hz frame. The signed pulse `p = awake * clamp(4 * (aperture - centre), -1, 1)` expands the outer petals by a factor of `1 + 0.16p`, samples the cavern veins and folds at `1 - 0.18p` times their radius, and scales iris and cavern light by `1 + 0.65p`. On the opening half of the pulse, the cool iris and cavern mix their base tint toward clear transmission by `0.90 * max(p, 0)`. The closing half and a steady aperture keep the full mineral tint. The body outline has no wobble scale. |
| Wobble rate | The pulse samples the effective opening every frame. Macro 4/5 follows the rack cutoff, typed filter wobble follows Filter 1, including LFO 2 at any lead index. No separate oscillator. A manual sweep also moves the interior and a steady opening settles to zero. |
| Rack wobble depth, LFO 1 phase and rate | The emerald band follows `lfoPhase[0]` with gain `awake * wobble * rate`. Depth is immediate, normalized `lfoRate` eases at `0.14` per 60 Hz frame. Zero depth extinguishes the band immediately. |
| Spread and unison width | `wingSpan = clamp01(0.75 * width + 1.25 * spread)`. Stretch X gains 29%, Y loses 29%. The stretched glass concentrates pale aqua reflections into a horizontal band. Inverse X/Y scaling keeps the bezel round. |
| Space | `droplets = clamp01(space / 0.30)`. At zero, fully revealed glass hides beads, haze and echo rings. Full wet spreads and lights the orbit, increases refracted depth, repeats the interior in blue bands and reveals radial haze fading to black. `fieldGlow = 0.16 * droplets * awake`. |
| Warp, formant, edge | At low drive only warp and formant set depth, `awake * clamp01(1.35 * warp + 0.78 * formant)`. Up to five recursive layers twist around the pupil. Edge retains its chrome and crystal response. |
| Sounding voices | `chord = awake * clamp01((notes - 1) / 4)` crossfades even symmetry orders from 4 to 12 and opens concentric chromatic rings without raising fold depth. |
| Brightness and formant | `facets = awake * clamp01(1.75 * brightness + 0.68 * formant)`. The distance metric shifts from circular to polygonal. Indigo and amber shift to silver, ice blue and cyan. |
| Bass and sub | Body narrows and rises in the middle, with more depth |
| Warmth | The cavern and folded layers take on amber absorption |
| Drift and detune | Asymmetric bend of the folded shell, eye drift and opposing petal motion |
| Sharp peak onset | Two brief curls on the sides, independent of wet mix and sustained distortion |

## Resting crystal and exposed glass

Take the maximum of warp, formant, resonance, (notes − 1) / 3,
(brightness − 0.05) / 0.80, width, spread / 0.80, space / 0.30,
(1 − aperture) / 0.92 and twice the absolute filter pulse. Clamp to [0, 1].
The pulse keeps the chambers visible during a sweep without using a timer.
Ease that value, then apply smoothstep. No single control can close the
petals while another still holds them open.

Multiply the cool glass contribution by this reveal for petal separation,
translucency, shell transmission, iris scale and bead visibility. At rest
the opaque crystal and obsidian use the original shallow relief (the hot
depth formula below). As the glass opens, this gives way to the independent
warp and formant depth. The resting beads move with sound or sleep breath
and shrink away as the dry glass opens. Full heat keeps its own motion.

## Cool glass and molten glass

The cool response fades out with `smoothstep(0.15, 0.95, heat)`, where heat
targets `drive ** 0.75`. Shape controls blend their targets before easing.
At full heat retain the original wing span, space, petal retraction, iris scale,
spiral and fold depth. The hot depth combines the original 0.14 base with
0.72 warp, 0.46 formant, 0.22 excess edge above 0.32, 0.25 chord and
0.12 normalized level, clamped and multiplied by awake.

The cool spiral follows `awake * clamp01(1.35 * warp + 0.55 * formant)`.
Spiral, chord and opening separate the two translucent petal layers.
The outer petals turn forward, the inner petals backward. Their surface
normals offset the mineral pattern below. Fold curvature follows the sine
of the twist angle, so the texture meets itself at each revolution.
The facing glass passes the cavern through. Grazing angles retain studio
chrome. The same aperture preserves the grazing highlights and dims blue light in the iris, cavern and shell.
Resonance, wet echoes and chord bands share the local radius of the glass.

At low drive the awake flow clock is weighted by `clamp01(24 * level)`.
Spiral and twist also require spiral strength. Bead motion follows wet
depth. At full heat, sound drives the original bead orbit and spin rates,
reaching full speed at level 1/48. A sleeping body retains its slow idle. Pausing freezes every clock.

The LFO 1 band is independent of the lead pulse. Flow, idle, bead and
tremble phases wrap at whole cycles of their harmonics. Spiral rotation
integrates strength separately to avoid jumps on depth changes.
