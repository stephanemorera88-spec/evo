# Alive-3D creature trait table

One eye, one shell. The named meshes come from `organism.glb`. Touch sculpting uses `screenZoneAt` from `web/zones.mjs`.

## Reading the tables

`C(x)` clamps to [0, 1]. Signal names refer to the input unless a row defines an eased value. `b0` through `b5` are the six clamped bands. `sleep(sound, idle)` means `sound * awake + idle * (1 - awake)`. Rates are fractions of the remaining distance per 60 Hz frame, applied as `1 - (1 - rate) ** (60 * dt)`. The first frame takes the targets directly, with integrated phases at zero. Later frames hold at zero dt and advance at most 100 ms per draw.

## Opening the glass

| State and uniform | Input and response | Visible effect |
|---|---|---|
| `awake`, `sleepBreath` | Direct wake signal. Sleep adds `(1 - awake) * (0.5 - 0.5 * cos((time % 4) * π / 2))`. | The body drops by up to 0.06 asleep. Sleep adds up to 0.026 to body scale. |
| `u_awakeGain`, `u_eyeAwakeGain` | The shell and crystals share the haze gain of `0.58 + 0.48 * awake`. Eye and cavern use `0.74 + 0.32 * awake`. | The cavern takes the eye gain under the name `u_awakeGain`. All surfaces except haze also scale light by 0.68. |
| `aperture`, `u_aperture` | Direct minimum of cutoff and rackCutoff. Missing filters default to 1. | Closing the filter lowers the lid and absorbs blue. In fully exposed glass the socket contracts by up to 0.27 and iris aperture scale ranges from 0.64 to 1. |
| `cutoffCentre`, `filterPulse`, `u_filterPulse` | Centre follows aperture at 0.035. Pulse p is `awake * clamp(4 * (aperture - cutoffCentre), -1, 1)`. | Outer petal scale multiplies by `1 + 0.16p`, cavern sampling radius by `1 - 0.18p`, iris and cavern light by `1 + 0.65p`. Positive pulses dilute the tint by `0.90p`. Both filter routes use the measured opening. |
| `exposure`, `reveal` | Ease the clamped maximum of warp, formant, resonance, `(notes - 1) / 3`, `(brightness - 0.05) / 0.80`, width, `spread / 0.8`, `space / 0.3`, `(1 - aperture) / 0.92` and twice the absolute pulse at 0.14. Reveal is smoothstep of exposure from 0 to 1. | A held control keeps the glass open when another releases. |
| `heat`, `u_heat` | Ease `drive ** 0.75` at 0.14. | The shell darkens and gains grain. The violet core turns ruby. |
| `cool`, `u_cool` | `cool = 1 - smoothstep(0.15, 0.95, heat)`. The uniform is `cool * reveal`, called G below. | G blends resting crystal and obsidian toward translucent petals and glass. |
| `chrome`, `u_chrome` | Ease `C(0.14 + 0.65 * (squeeze + max(0, edge - 0.18) + formant))` at 0.12. | More reflection and less light in the cavern. |
| `warmth`, `u_warmth` | Warmth at 0.14. | Amber light in the cavern and folds. |

## Shape and light

`B(a,b)` blends from a to b with `smoothstep(0.15, 0.95, drive ** 0.75)` before easing. The number of notes is rounded and clamped to 0 through 64. The lead amount L is the clamped absolute value of the selected LFO, zero without a valid lead.

| State and uniform | Input and response | Visible effect |
|---|---|---|
| `heartbeat`, `u_heartbeat` | Ease `sleep(C(max(0.14 + 0.05 sin(1.8 time), 4.2 (b0 + b1))), 0.20 + 0.10 sin(1.4 time))` at 0.14. | Amber light, bead size and bloom. Iris scale includes `0.94 + 0.18 heartbeat`. |
| `breath`, `u_breath` | `C(env[0] * level * 3.5)`, rise 0.5, fall 0.06. | Adds up to 0.065 to body scale and strengthens the shell waves. |
| `eyeOpen`, `u_eyeOpen` | Add `0.22 * change in aperture * awake` immediately, clamp, then ease to `C(0.54 + awake * (0.22 aperture + 0.24 breath + 0.14 heartbeat))` at 0.12. | Opens the socket and expands petals. Resting iris scale includes `(0.84 + 0.20 eyeOpen)(0.54 + 0.46 aperture)`. |
| `whiteHot`, `u_whiteHot` | `C((heat - 0.65) / 0.35) * C(2.6 level + 0.45 heartbeat) * awake`, rise 0.22, fall 0.08. | Core and vein flash. Rays appear above 0.05 or when heartbeat exceeds 0.38. Their scale is `0.35 + 0.55 heartbeat + 0.32 whiteHot`. |
| `viscosity`, `u_viscosity` | Mid share M is `C(1.4 (b2 + b3) / (sum of bands + 0.000001) + 0.3 formant)`. Ease `sleep(M, 0.35 + 0.08 cos(0.9 time))` at 0.14. | Cyan light, wave amplitude, flow speed and refraction. |
| `veinGlow`, `u_veinGlow` | `C(0.18 + awake * (2.2 level + 0.52 M + 0.75 drive))`, rise 0.18, fall 0.07. | Branching veins in the cavity. |
| `crystals`, `u_crystals` | Ease `sleep(C(2.6 brightness + 0.25 edge), 0.32 + 0.06 sin(1.1 time))` at 0.14. | Quartz height gains 0.14, outward push gains 0.035. Also lights violet reflections and petal edges. |
| `resonance`, `u_resonance` | Resonance at 0.14. | Spectral rings and up to 30% outer petal expansion. G times resonance adds up to 0.38 to quartz height, 0.06 to push and 0.24 to dispersion. |
| `warpLight`, `u_warpLight` | Ease `awake * smoothstep(0, 1, C(1 - 4 * abs(warp - 0.5)))` at 0.14. Multiply by cool for the uniform. | Lifts petal translucency to 0.76 and dome glass to 0.82, lights the spiral arms on the dome, and holds violet crystal colour on the outer petal facets while the vortex forms. |
| `firstRing`, `u_firstRing` | Ease awake at exactly two notes and zero at every other count at 0.14. Multiply by cool for the uniform. | Turns the inner petals translucent around the pupil and shows the first six-lobed opal ring inside the outer crystal facets. Fades into the wider mandala at the third note. |
| `chord`, `u_fold.y` | Target Q is `awake * C((notes - 1) / 4)`, eased at 0.14. | Crossfades even symmetry orders from 4 to 12 with scalloped rings. |
| `relief`, `foldDepth`, `u_fold.x` | H is `C(0.14 + 0.72 warp + 0.46 formant + 0.22 max(0, edge - 0.32) + 0.25 Q + 0.12 C(3.5 level))`. Ease `awake * H` and `awake * B(C(1.35 warp + 0.78 formant), H)` at 0.10. | Reveal blends relief toward foldDepth. Up to five nested layers in the iris and cavity. The shell tucks and rolls. |
| `facets`, `u_fold.z` | Ease `C(awake * (1.75 brightness + 0.68 formant))` at 0.14. | Round cells turn angular and take on ice blue reflections. |
| `droplets`, `u_fold.w` | Ease `B(C(space / 0.30), space)` at 0.14. | Blue rings and deeper refraction. Bead visibility is `1 - G + G * droplets`, hidden at or below 0.01. |
| `fieldGlow`, `u_fieldGlow` | `0.16 * droplets * awake`. | Radial haze appears above 0.01. |
| `wingSpan`, `u_wingSpan` | Ease `C(0.75 width + spread * B(1.25, 0.5))` at 0.14. | X stretch gains `(0.16 + 0.13 G) wingSpan`, Y loses `(0.11 + 0.18 G) wingSpan`. Aqua reflections spread sideways. |
| `roundness` | Ease `C(5 awake (b0 + b1))` at 0.14. | Subtracts up to 0.14 from X stretch, adds 0.14 to Y and 0.18 to Z. X then scales by 0.96. G blends in inverse XY stretch on the iris. |
| `drift`, `detune`, `bend`, `u_bend` | Drift and detune at 0.14 each. Bend is `awake * (0.65 drift + 0.35 detune)`. | Sideways shell sway. Eye offset is `0.13 drift sin(1.3 idlePh)`. Detune modulates petal spin. |
| `spiral`, `u_spiral` | Ease `awake * B(C(1.35 warp + 0.55 formant), C(0.90 warp + 0.78 drive ** 0.75 + 0.25 L))` at 0.14. | Twists the petals. Heat times spiral retracts them into the dome. |

## Movement and flaws

The activity A is `1 - awake * (1 - C(level * B(24, 48)))`. All integrated rates below are radians per second. Wrap counts are in whole turns so the harmonics meet at the seam.

| State and uniform | Input and response | Visible effect |
|---|---|---|
| `flowPh`, `u_flowPh` | Rate `A (0.55 + 2.7 viscosity)(1 + 0.18 breath)(1 - 0.55 strain)`, wrap 1000. | Drives shell waves and mineral folds. Outer petal spin is `0.16 flowPh + 0.32 detune sin(flowPh)`. Inner rotation is `0.26 - 1.35 spin`, rays rotate by `-0.5 spin`. |
| `twist`, `u_twist`, `spiralPh`, `u_spiralPh` | With speed S equal to `A (1.2 + 4.4 spiral)`, twist advances at `0.5 S spiral` and wraps at 1. Spiral phase advances at `S B(spiral, 1)` and wraps at 5. | Petal twist and mineral curl use twist. Counterrotating arms use 2.2 and 4.4 times spiral phase. |
| `beadPh` | Orbit O is `droplets + (1 - droplets)(1 - reveal) A`. Rate `B(O, A)(0.28 + 0.90 droplets)(0.35 + 0.65 awake)`, wrap 1000. | Beads orbit in alternating directions and bob. |
| `rate`, `phase`, `wobble`, `u_crown` | Phase is LFO 1 phase, independent of the phase flaw. Wobble depth is direct. Ease lfoRate at 0.14. | Emerald band on quartz has phase `phase` and gain `rate * awake * wobble`. |
| `spinePos`, `spineGlow`, `u_spinePulse` | Lead phase at 0.35. Drops over half a turn wrap forward, smaller drops and exactly half a turn reset immediately. Ease `L * awake` at 0.14. Both reset to zero without a lead. | A pulse moves out from the eye across veins and diagonally over shell and crystals. |
| `heldPeak`, `flinch` | Onset is `peak - 2 heldPeak - 0.04`. Start at peak, track higher peaks immediately, otherwise decay at 0.02. Positive onset adds 34 times onset to velocity. | Spring stiffness 420, damping 19, steps at most 1/240 s. Speed limited to 30, displacement to ±1.5. Y scale changes by `-0.08 flinch`, X and Z compensate. |
| `curlAge`, `curlStrength`, `curl` | Onset above 0.30 after at least 0.85 s sets strength to `C(5 (onset - 0.30))` and resets age. Age stops at 0.85 s. | For 0.48 s, curl is `awake * strength * sin²(π sqrt(age / 0.48))`. Arcs 00 and 03 appear above 0.01 at scale `0.24 curl`. |
| `camRotX`, `camRotY`, `idlePh` | Ease pointer coordinates mapped to ±0.34 and ±0.24 at 0.08, default (0, 0.05) outside. Idle rate `0.5 (1 - 0.65 strain)`, wrap 20. | Camera radius 4.72, azimuth `-0.84 camRotX + 0.048 sin(idlePh)`, vertical angle `0.05 + 0.64 camRotY + 0.026 cos(1.3 idlePh)`. The body leans and the eye follows. |
| `mudFog`, `u_mudFog` | Mud at 0.14. | Grey fog on the lower body. Bloom multiplies by `1 - 0.55 mudFog`. |
| `phaseSlouch`, `u_phaseSlouch`, `tremblePh` | Phase flaw at 0.14. Tremble rate 22, wrap 10. | Adds up to 0.16 dispersion, drops Y by 0.13, rolls by −0.10 and trembles sideways by up to 0.024. |
| `strain`, `u_strain` | Strain at 0.14. | Float amplitude falls by up to 70%, wave amplitude by 68%. Quartz shivers above 0.38. Shell and crystal shimmer use smoothstep from 0.45 to 0.95. |
| `harmony`, `u_harmony` | Ease `sleep(C(min(1, 5 level + 0.35)(1 - 0.95 mud)(1 - 0.95 phase)(1 - 0.85 strain)), 0.65)` at 0.14 using the raw flaws. | Violet reflections, iridescence boost above 0.35 and extra bloom above 0.45. |

## Material and render inputs

| Uniform | Source | Use |
|---|---|---|
| `u_partType`, `u_spinDir` | Dome 0, petals 1, pupil 2, rays 3. Inner petals use −1, all others +1. | Selects the eye material and rotation direction. |
| `u_waveAmp`, `u_isArc` | Body 1, bezel 0.35, arcs 0.45, beads 0.10. Arcs and beads set the flag. | Wave multiplier and small liquid surface material. Only the body deforms around the socket. |
| `u_interiorTex`, `u_resolution` | Interior pass without refractive meshes at 65% resolution, minimum 64 per side. Resolution is the full render size in pixels. | Shell and quartz sample refracted colour at screen coordinates. |
