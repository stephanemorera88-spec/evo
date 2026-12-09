# Alive creature trait table

`creatures/alive/creature.js` runs the shared glass-organism shader (`web/glass-creature-core.mjs`) over dual cross-fading `<video>` decks playing rendered 960 by 540 segments from `creatures/alive/states.mp4`. Because the footage carries no separate painted anatomy texture, `sampleAnatomyRaw` derives `vec3(depth, amber, crystal)` live from footage colour (`depth = smoothstep(0.03, 0.50, luma)`, `amber = clamp((c.r - c.b) * 2.4, 0.0, 1.0) * depth`, `crystal = clamp((min(c.r, c.b) - c.g) * 3.2, 0.0, 1.0) * depth`).

## Framing (no signal)

The footage's haze ends in a straight line at the edge of the frame, which drew a visible box around the body. `sourceEdgeFade(uv)` in `creatures/alive/creature.js` multiplies every footage sample by `smoothstep(0, 0.10, min(uv.x, 1 - uv.x)) * smoothstep(0, 0.12, min(uv.y, 1 - uv.y))`, so the outer 10% of the frame at the sides and 12% at top and bottom fade to black. The body map read from the footage fades with it. It is fixed framing and carries no meaning. `web/test/creature-render.test.mjs` checks it on real pixels in headless Chrome. Before the fade the frame edge jumped 1.4 to 3.6 brightness levels between neighbouring pixel lines, and with it no jump is larger than one 8-bit step.

## Frame step, `dt * 60` easing, and pause rules

Every state step in `web/glass-creature-core.mjs` and `creatures/alive/creature.js` guards `dt = clamp(finite(signals.dt, 0), 0, 0.1)`, sets `step = dt * 60`, and converts each 60 frames per second ease rate `r` to `easeRate(r, step) = 1 - (1 - r) ** step`.

- **Zero or negative `dt`**: When `dt <= 0` (on frame 0, or while paused or scrubbing in `creatures/lab.html`), no eased, spring, dwell, or fade state advances, and both `<video>` elements pause immediately so footage never advances on wall-clock time while `signals` is stopped.
- **Playback rate and awake silence**: Footage speed computes `desiredRate = 0.30 * (1 - awake) + energy * (0.75 * awake + 1.30 + 0.50 * drive)`. While dormant (`awake = 0`, `energy = 0`), `calm` breathes slowly at `0.30x`. When `awake` is high in silence (`level = 0`, so `energy` decays to `0`), `0.30 * (1 - awake)` drops toward `0`; once `!fading && desiredRate < 0.02` (`IDLE_PAUSE_RATE`, reached in silence above `awake = 0.933`), both `<video>` decks pause so pointer motion or the 3-second post-note hold never drives unprompted video motion. Whenever sound arrives (`desiredRate >= 0.02`) or an active fade is finishing, `video.playbackRate` is clamped to `[0.25, 2.5]`, reaching `2.05x` at full clean energy and `2.50x` under heavy drive.

## Footage state selection (`STATES` in `creatures/alive/creature.js`)

Four internal scalars drive footage selection when `dt > 0`:
- `energy`: target `clamp01(level * 4.0)`, eased at `0.3` per 60 fps frame rising and `0.04` falling.
- `drive`: target `clamp01(signals.drive)`, eased at `0.1` per 60 fps frame.
- `lfoEnv`: target `lfoLead >= 0 ? clamp01(abs(lfo[lfoLead])) : 0`, eased at `0.6` per 60 fps frame rising and `0.03` falling.
- `warmth`: target `clamp01(brightness * 0.65 + cutoff * 0.35) * awake`, eased at `0.1` per 60 fps frame.

Each segment in `states.mp4` plays forward then backward so its end frame matches its start frame. `pickState(awake, lead)` evaluates the six states in priority order after `dwell > 1.6` seconds (`MIN_DWELL`):

| Priority | State | Segment in `states.mp4` | Condition in `pickState` | Transition and boundary rules |
|---|---|---|---|---|
| 1 | `calm` | `0.05..9.36` s | `awake < 0.25` or `energy <= 0.05` (also fallback at priority 7) | Half-speed interpolated idle state; selected whenever dormant or silent even if static patch `drive` is nonzero |
| 2 | `spiked` | `38.55..48.03` s | `awake >= 0.25`, `energy > 0.05`, and `drive > 0.55` | Heavy distortion with active sound |
| 3 | `molten` | `32.97..38.45` s | `awake >= 0.25`, `energy > 0.05`, and `0.2 < drive <= 0.55` | Moderate distortion with active sound |
| 4 | `ribbons` | `48.13..67.60` s | `awake >= 0.25`, `drive <= 0.2`, `lfoLead >= 0`, `lfoEnv > 0.25`, and `energy > 0.12` | Active LFO-modulated sound |
| 5 | `reach` | `9.47..21.78` s | `awake >= 0.25`, `drive <= 0.2`, `energy > 0.12`, and not `ribbons` | Active clean sound without strong LFO modulation |
| 6 | `warm` | `21.89..32.86` s | `awake >= 0.25`, `0.05 < energy <= 0.12`, `drive <= 0.2`, and `warmth > 0.45` | Gentle bright or open-filter sound (half-speed interpolated segment) |

A same-state seamless loop starts at `currentTime >= end - 0.7 * playbackRate` over `FADE_SECONDS = 0.7` s (`u_morph = 0`). A state change starts after `dwell > 1.6` s over `MORPH_SECONDS = 1.3` s (`u_morph = 1`), mutating `state` and resetting `dwell` only after assigning `incoming.video.currentTime = clip.start` succeeds. `fade` waits at `0` until `!incoming.video.seeking && incoming.video.readyState >= 3`, and each deck pauses and clamps at its own `clip.end` so a slow seek never plays into the next state. While `u_fade` is `0`, only the primary deck texture is uploaded and sampled.

## Shader traits and flaws (`creatures/alive/creature.js` and `web/glass-creature-core.mjs`)

| Behaviour | Uniform | Formula from `signals` | Ease or spring constants (at 60 fps) | Shader terms in `FRAG_SRC` |
|---|---|---|---|---|
| Morph dissolve | `u_fade` (`float`), `u_morph` (`float`) | `u_fade = fade` (`0..1`) only while a blend is active and decoded (`0` when idle); `u_morph = 1` on cross-state morphs, `0` on same-state loop fades | Linear ramp `dt / 1.3` s when `morphing`, `dt / 0.7` s on loop fade; gated on `!seeking && readyState >= 3` | `prepareSource(baseUv)` (`SourceSampleCtx.pull` noise warp `0.09 * sin(pi * u_fade) * u_morph` and patchy `SourceSampleCtx.weight`), dual-deck blend in `sampleSculptureRaw`, and `sourceSeamGlow` (`vec3(0.75, 0.90, 1.00) * weight * (1.0 - weight) * 1.6 * luma * u_morph`) |
| Flinch | `u_flinch` (`float`) | Impulse `onset * 34` added to `flinchVel` when `onset = peak - 2 * heldPeak - 0.04 > 0` | `heldPeak` rises instantly to `peak` and falls at `0.02` per 60 fps frame; substepped (`ceil(dt * 240)`) spring `acc = -420 * flinchPos - 19 * flinchVel`, `flinchVel` in `[-30, 30]`, `flinchPos` in `[-1.5, 1.5]`, snapped to `0` below `1e-5` | `sourceZoomFactor()` (`1.0 - 0.09 * u_flinch` scaling `p` inward for a radial jolt) and `sourcePostLight(luma)` (`vec3(0.90, 0.95, 1.00) * max(0.0, u_flinch) * 0.25 * luma` transient flash) |
| Heartbeat | `u_heartbeat` (`float`) | `clamp01(max(0.14 + 0.05 * sin(time * 1.8), (bands[0] + bands[1]) * 4.2)) * awake + (0.20 + 0.10 * sin(time * 1.4)) * (1 - awake)` | Ease `0.14` | `beatAmp` radial UV swell around `heartCenter` and `heartGlowBoost` amber core emission |
| Liquid viscosity | `u_viscosity` (`float`) | `clamp01(((bands[2] + bands[3]) / (sum(bands) + 1e-6)) * 1.4 + formant * 0.3) * awake + (0.35 + 0.08 * cos(time * 0.9)) * (1 - awake)` | Ease `0.14` | `tFlow`, `flowVec`, `liquidUv` ripple displacement, cyan specular glints, and `cyanZone` glow above `0.30` |
| Crystals | `u_crystals` (`float`) | `clamp01(brightness * 2.6 + edge * 0.25) * awake + (0.32 + 0.06 * sin(time * 1.1)) * (1 - awake)` | Ease `0.14` | `spirePush` UV extrusion along `crystalGrowthDir`, `dispOffset` chromatic fringe, `crystalBoost` violet glow, and `tipMask` tip flare above `0.32` |
| Wing span | `u_wingSpan` (`float`) | `clamp01(width * 0.75 + spread * 0.5)` | Ease `0.14` | `wingFactor` horizontal body stretch and `orbitSpan` (`+ 0.18 * u_wingSpan`) |
| Droplets | `u_droplets` (`float`) | `clamp01(space)` | Ease `0.14` | `orbitSpan` (`0.72 + 0.32 * u_droplets + 0.18 * u_wingSpan`) for the 14 refractive glass droplets |
| Breath | `u_breath` (`float`) | `clamp01(env[0] * level * 3.5)` | Asymmetric ease: `0.5` rising, `0.06` falling | `breathScale` (`0.035 * u_breath` around `vec2(0.5)`), `breathVolume` (`0.022 * u_breath * fluid0`), and `liquidMobility` (`1.0 + 0.18 * u_breath`) |
| Spine pulse | `u_spinePulse` (`vec2`) | `(0, 0)` when `lfoLead < 0`; otherwise `pos` tracks `lfoPhase[lfoLead]` and `glow` targets `clamp01(abs(lfo[lfoLead])) * awake` | `pos` eases forward at `0.35` across `1` to `0` wraps (`delta < -0.5`) and jumps to `phase` on a retrigger drop under `0.5`; `glow` eases at `0.14` | `spineS`, `spinePerp`, and `spineBand` travelling light band along the curved spine |
| Skin grain | `u_skin` (`float`) | `clamp01(drive) ** 0.75` | Ease `0.14` | `skinGrain` (`190 x 107` cells, ~5 texels wide on `960 x 540` footage), `skinMask`, `surfNorm` perturbation, and `skinSpec` glints |
| Hover tilt | `u_camRot` (`vec2`) | `((pointerX * 2 - 1) * 0.28, (pointerY * 2 - 1) * 0.22)` while pointer is in `[0, 1]`, otherwise `(0, 0.06)` | Ease `0.08` | `tilt`, `persp` perspective warp, 10-layer POM `parallaxDir`, and `lightDir` shift |
| Flaw: mud | `u_mudFog` (`float`) | `clamp01(mud)` | Ease `0.14` | Dual-FBM `fogDensity`, `underGray` desaturation, and `murkySmoke` floor pool |
| Flaw: phase | `u_phaseSlouch` (`float`) | `clamp01(phase)` | Ease `0.14` | `slouchArch` downward sag and `22` rad/s vertical tremble, `dispOffset` sideways fringe, `heartGlowBoost` dimming, and amber desaturation |
| Flaw: brittle strain | `u_strain` (`float`) | `clamp01(strain) * 0.5` (`strainScale = 0.5` because the `spiked` footage state already depicts a strained body) | Ease `0.14` | `voronoiCrack` fracture lines at half amplitude and stiffening of `floatBreath`, `beatAmp`, and `liquidMobility` |
| Harmony | `u_harmony` (`float`) | `clamp01(min(1, level * 5 + 0.35) * (1 - mud * 0.95) * (1 - phase * 0.95) * (1 - brittleStrain * 0.85)) * awake + 0.65 * (1 - awake)` | Ease `0.14` | Soft violet bloom above `0.45` (`hAmt = (u_harmony - 0.45) / 0.55`) |
| Awake brightness | `u_awake` (`float`) | `clamp01(signals.awake)` directly | Follows `signals.awake` directly with no extra ease | `AWAKE_GAIN_RANGE = vec2(0.62, 1.06)` (`col *= mix(0.62, 1.06, u_awake)`, deeper sleep dimming than static `glass`'s `0.86..1.06`) |

Touch sculpting uses `screenZoneAt` from `web/zones.mjs` (`zoneAt: screenZoneAt`). `dispose()` pauses and clears both `<video>` elements, releases the reference-counted `URL.createObjectURL` lease (revoking the blob URL once the last active instance disposes, without caching failed fetches), and deletes all WebGL textures, buffers, shaders, and the program.
