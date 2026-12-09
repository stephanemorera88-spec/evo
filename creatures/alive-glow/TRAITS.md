# Alive glow trait table

`creatures/alive-glow/creature.js` is the `alive` creature, unchanged, with one more trait. The light of the body spills into the dark around it. `alive` draws into an offscreen buffer, and a bloom pass from the `postprocessing` library (on `three`) spreads its bright parts outward before the frame reaches the screen. Every `alive` trait in `creatures/alive/TRAITS.md` applies as written.

## Glow

| Signal | Mapping | What it looks like | Code |
|---|---|---|---|
| `level` | `loud = clamp01(level * 4)`, so the glow is at full strength from a quarter of full scale up | louder sound, more light spills into the dark around the body | `glowTarget` in `creatures/alive-glow/glow.mjs` |
| `awake` | multiplies by `0.55 + 0.45 * awake` | the glow sinks to just over half while the creature sleeps | `glowTarget` |
| `mud` | multiplies by `1 - 0.6 * clamp01(mud)` | a muddy low mid dulls the glow to 40%, because light that spills from a muddy mix would flatter it | `glowTarget` |

`glowTarget = (0.45 + 0.75 * loud) * (0.55 + 0.45 * awake) * (1 - 0.6 * clamp01(mud))`. Worked through, silent and awake gives `0.45`, loud and awake `1.20`, loud and asleep `0.66`, and loud, awake and fully muddy `0.48`.

On the first frame the glow starts at its target, so a creature opened mid-song does not fade in from dark. After that it eases toward its target by `0.3` per 60 fps frame while rising and `0.04` while falling (the same rates as the footage `energy` in `alive`), with `easeRate(r, dt * 60)` so 60 Hz and 120 Hz move alike, and holds still while `dt <= 0`.

The eased glow is the bloom `intensity`. The rest of the bloom is fixed, with mipmap blur, `luminanceThreshold 0.5`, `luminanceSmoothing 0.3` and `radius 0.8`. Only parts of the body brighter than half scale give off light, so the dark haze never glows.

## Where it runs

In a browser or the plugin window the bloom pass loads from `creatures/alive-glow/effects.bundle.js`, built from `tools/3d-stack/glow-effects.mjs` by `node tools/3d-stack/build-glow.mjs`. Until it has loaded, and wherever there is no real WebGL2 (the contract test runs in Node with a stub canvas), the creature draws plain `alive`.

`web/test/creature-render.test.mjs` renders in headless Chrome. It checks the spill around a bright disc, that the spill follows `level`, `awake` and `mud` as above, that the body keeps its colours below the threshold, that `alive-glow` loads its effects bundle without an error, and the edge of the `alive-glow` frame. `web/test/glow-bundle.test.mjs` checks that the bundle matches its source.
