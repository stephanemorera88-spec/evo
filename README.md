# EVO

**Your synth comes to life.** The creature is the instrument.

Created by [Stephane Morera](https://stephanemorera.com), built openly with Claude Code, Gemini and Codex. Carbon (Gemini 4 Carbon) designed the creature and diagnosed what held it back, Astra (GPT 6.3, Codex) built the wobble lock, low drive morphing and the stage fixes, and Neon (Gemini 4 Neon) verified and ported the release. Free and open source.

EVO is a synthesizer plugin for macOS, built as an Audio Unit (AU), a VST3 and a standalone app, whose interface is an animated creature. You shape the sound by typing plain sentences such as "brighter" or "put the wobble rate on macro 3", clicking through 20 factory presets, or switching to the brushed stainless console, and the creature moves with what the plugin measures in the audio.

[![The alive-3d creature in EVO, an iridescent glass organism with a pink crystal crown, a luminous vortex eye and orbiting droplets on black](docs/evo-card-2026-12-15.jpg)](https://stephanemorera88-spec.github.io/evo/)

The picture links to the [EVO site](https://stephanemorera88-spec.github.io/evo/), where the creature runs live in your browser and recorded clips play with sound.

The Analog Console button switches to a brushed stainless console view of the same patch, with the live 3D creature framed in the center porthole and a 20-patch factory preset browser in the top bar.

![The Stainless Console view, with the live 3D creature in the center porthole, top-bar preset browser, three oscillators, dual filters, eight macros, envelopes and ten LFOs](docs/evo-analog-console.jpg)

## Drag the creature

The creature watches your cursor. Move the pointer over it and the body leans toward you, and on `alive-3d` the eye turns to follow.

Click anywhere on the creature and slide, and that part of its body works like a knob. Each part of the body has two controls, one for dragging up and down and one for dragging side to side. A label at the top of the window names the control and its value while you drag. A plain click changes nothing, and each drag is one undo step.

For example, press on the eye and drag upward. The label reads `CORE · Warmth 40%` and the number climbs as you go. Do the same in the dark space around the body and the reverb mix rises, and the creature changes with the sound.

| Where you drag | Up and down | Side to side |
|---|---|---|
| Crown, the top of the creature | filter 1 cutoff | filter 1 resonance and drive |
| Core, the eye | analog warmth | analog drift |
| Wings, the body left and right of the eye | oscillator A warp amount | oscillator A unison width and detune |
| Halo, the space around the body | the mix of the frequency shifter, reverb or delay in the patch, or the filter cutoff when it has none | LFO 1 rate |

## What works today

On 2026-12-14 the schema generator printed this line about the engine.

```
built in the engine: 269 of 327 static parameters, 16 of 16 rack modules, buses main, bus1, bus2, 34 of 34 modulation sources
```

The validator answers "not built yet" for anything outside that list. Test results from the 0.1.0 build follow.

- The web and creature suite printed 178 tests, 178 passed, 0 failed.
- The language suite printed "809 passed, 0 failed".
- The render test printed "95 passed, 0 failed". It swept 624 built parameter changes with 0 silent, and of 214 accepted modulation routes 0 were silent.
- The 20-patch factory preset bank rendered 20 of 20 offline in clang++ with 0 silent, 0 over 0 dBFS, and 0 alike pairs.
- The rack sweep tested 1098 changes across the main bus, bus1 and bus2 with 0 silent, and 76 macro routes into module parameters with 0 silent.
- The macro test rendered 22 cases with 0 silent and 0 over 0 dBFS.
- The move test rendered 39 cases with 0 silent.
- The universal Audio Unit passed Apple `auval -v aumu Evo1 Evox`.

EVO publishes nine synth controls to a DAW or hardware controller, the eight macros and the master level (alongside standard host bypass and MIDI mappings). A new instance gives every macro a job and a name.

## Planned

Live performance with a MIDI controller is the next goal. Today EVO plays notes from MIDI, and a controller reaches the eight macros and the master level through the host. Playing a full set from hardware is planned and not built yet.

## The creatures

- `alive` lays the glass creature's shader over footage of a glass organism in six states, and the sound picks the state.
- `alive-forms` plays footage of a glass organism in twenty-five states and lets the sound pick the state. A held chord splits its eye into twin mandala flowers, warp grows a chrome coral lattice, and drive turns the body black with red cores.
- `alive-3d` is the default creature on a fresh install, a live 3D organism drawn in real time with WebGL2. At rest it keeps a faceted violet crystal iris inside a dark obsidian shell, and sound controls ease the shell open into glass. Cutoff closes the socket, wobble pulses the interior and lights an emerald band on the crest, resonance adds rainbow rings and raises the crystal crown, and warp twists teal folds around the pupil. Held chords bloom a mirrored mandala flower, drive shifts the body into molten ruby and hot chrome, bass rounds it, and stereo spread flattens it.
- `alive-glow` is the footage creature with the light of its body spilling into the dark around it, brighter as the sound gets louder.
- `glass` is the first creature, one WebGL2 shader over a painted body map.
- `example` is 67 lines and is the one to copy when you write your own.

## What does your creature sound like?

We made EVO open source to see where people take it. Try making a creature of your own.

A creature is one JavaScript file. It gets a canvas and 34 named signals that describe the sound, and it draws whatever you like. Copy `creatures/example`, which is 67 lines, and follow `creatures/README.md`. When you have one, open a pull request with a clip so we can see it. `CONTRIBUTING.md` has the steps, and creature authors are credited by name.

## See a creature in your browser

The creature lab plays recorded tracks into any creature with no plugin build. From the repository root, start a local web server.

```
python3 -m http.server 8000
```

Open http://localhost:8000/creatures/lab.html, pick a creature and a track, and press Play. Moving the pointer over the canvas wakes the creature.

## Download or build

### Download the universal Mac installer

Download [EVO-0.1.0-macOS-installer.pkg](https://github.com/stephanemorera88-spec/evo/releases/download/v0.1.0/EVO-0.1.0-macOS-installer.pkg) (or browse [GitHub Releases](https://github.com/stephanemorera88-spec/evo/releases)) for macOS 13 or later on Apple silicon and Intel Macs. The single installer places `EVO.app` in `/Applications`, `EVO.vst3` in `/Library/Audio/Plug-Ins/VST3/` (Ableton, FL Studio, Reaper, Bitwig), `EVO.component` in `/Library/Audio/Plug-Ins/Components/` (Logic Pro, GarageBand), and one shared versioned asset tree in `/Library/Application Support/EVO/assets/0.1.0/`.

macOS will warn on first open because this installer is not notarized with Apple yet. Right-click `EVO-0.1.0-macOS-installer.pkg` and choose Open (or click Done, open System Settings, go to Privacy & Security, and click Open Anyway).

### Build from source

EVO builds on macOS with CMake, Ninja and clang. JUCE is not in this repository, so clone it first.

```
git clone --depth 1 --branch 9.0.5 https://github.com/juce-framework/JUCE.git vendor/JUCE
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build --target EVO_Standalone EVO_VST3 EVO_AU -j 8
```

The standalone app lands in `build/EVO_artefacts/Release/Standalone/`. The VST3 and Audio Unit are copied to `~/Library/Audio/Plug-Ins/VST3/EVO.vst3` and `~/Library/Audio/Plug-Ins/Components/EVO.component`.

## The design idea

Every visible change on a creature comes from one measured value or one patch value. Each mapping is written in a trait table before it goes into the shader. Three rows from those tables show how it reads.

| Signal | What the creature does |
|---|---|
| `space`, the reverb and delay amount | the 14 glass droplets orbit wider |
| `mud`, the low mid ratio mapped from -6 dB to +6 dB | grey fog pools around the base |
| `notes`, two or more held (`alive-forms`) | the single eye splits into twin mandala flowers |

The full tables are in `CREATURE-TRAITS.md` and in a `TRAITS.md` beside each creature. A creature is one JavaScript module that reads a frozen `signals` object and draws. The interface is in `docs/creature-contract.md`.

## License

Copyright (C) 2026 EVOIX LLC. EVO is released under the GNU Affero General Public License version 3. The full text is in `LICENSE` and the third party notices are in `NOTICE.md`. EVO is built on JUCE and uses it under JUCE's open source terms, which are the AGPLv3.

---

# Engineering notes

The sections below are for people working on the code.

## Layout

```
CMakeLists.txt        JUCE plugin target (EVO), staging for the web assets
plugin/               PluginProcessor (owns the DSP core, nine host parameters, state save and restore)
                      PluginEditor (WebBrowserComponent, native functions, resource provider)
dsp/EvoCore.h         header-only DSP core, no JUCE
dsp/AnalogDsp.h       analog filter and waveshaper building blocks used by EvoCore.h
dsp/ParamIds.h        generated by lang/gen-cpp.mjs from lang/schema/params.json
dsp/test/             offline render tests (render_test.cpp, rack_sweep_test.cpp, move_render_test.cpp, macro_test.cpp, shared test_common.h)
lang/                 natural language layer, engine codec, schema and manifest generators, regression corpus
web/index.html        static page shell loading web/analog-console.css and web/app.mjs
web/app.mjs           DOM and JUCE WebView wiring for the creature host, the sentence bar and the console
web/page-controller.mjs  session lifecycle, engine codec dispatch, sculpting, flaw evaluation, and wake state
web/analog-console.*  console view ES module and stylesheet, editing through the page controller
web/juce.js           copy of JUCE's @juce-framework/webview dist (bridge to the backend)
web/signals.mjs       the signals a creature draws from, and the activity that drives awake
web/creature-host.mjs mounts a creature and swaps in the example when one throws (page and lab)
web/zones.mjs         default touch zones. web/tracks.mjs plays recorded tracks (lab and tests)
creatures/            creature modules, the lab, recorded tracks, list.mjs (generated by lang/build-manifest.mjs)
tools/                build scripts for the creature assets (the glow bundle, the alive-forms footage cut)
docs/adr/             decision records
blender/              Blender scripts that build the alive-3d model and render creature studies (needs Blender, not part of the build)
vendor/JUCE           JUCE 9.0.5, cloned in the Build step (gitignored)
build/                CMake and Ninja output, and the test binaries (gitignored)
```

## Generated files

These files are generated. Edit their sources and regenerate from the repo root.

```
node lang/gen-schema.mjs        # writes lang/schema/params.json
node lang/gen-cpp.mjs           # writes dsp/ParamIds.h
node lang/build-manifest.mjs    # writes web/manifest.txt and creatures/list.mjs
node creatures/tracks/build.mjs # writes the recorded tracks in creatures/tracks/ (needs clang++)
node tools/3d-stack/build-glow.mjs # writes creatures/alive-glow/effects.bundle.js (needs npm install in tools/3d-stack)
node tools/3d-stack/alive3d-build.mjs # writes creatures/alive-3d/engine.bundle.js (needs npm install in tools/3d-stack)
node tools/alive-forms/cut-forms.mjs # writes creatures/alive-forms/forms.mp4 and segments.mjs (needs ffmpeg)
```

## How the pieces talk

- The audio thread measures the output in complete 60 Hz windows and publishes the latest window, with the effective values after modulation, through a lock-free snapshot (`evo::Latest` in `dsp/Telemetry.h`). It reads the nine host parameters at the start of each block.
- An editor timer (60 Hz) emits a `features` event into the page with those numbers.
- The page calls native functions `applyEdits(writes, rack, patchJson, sessionJson, revision)`, `noteOn(note, vel, revision, automatic)` and `noteOff(note, 0, revision)`.
- MIDI from the host is rendered sample-accurately inside `processBlock`. Notes played from the page go through a bounded lock-free queue that always keeps room to release every held note.
- The editor serves files listed in the web manifest through its resource provider. Development builds include the assets in each bundle. The [macOS installer](packaging/macos/README.md) shares one versioned asset tree across all formats.

## Language layer

`lang/` turns sentences into operations on the patch.

```
lang/gen-schema.mjs      generates lang/schema/params.json (full wavetable synth feature set inventory, stage 1/2/3, implemented flag)
lang/grammar.mjs         Tier 1, sentence to operations, offline. Asks one question when ambiguous, never mutates
lang/validate.mjs        validator and resolver (relative to absolute, units, ranges, enums, catalogs) and the named moves
lang/fresh.mjs           the fresh patch, the page's starting sound and the default macro assignments
lang/tier2-gemini.mjs    Tier 2, a Gemini client under a strict operation schema (gemini-3.8-flash). Tested with a mocked network in web/test/tier2-schema.test.mjs. Live calls need GEMINI_API_KEY
lang/probe3.mjs          runs twenty reference sentences in order, prints the table, writes lang/PROBE3-RESULTS.md
```

Run `node lang/gen-schema.mjs && node lang/probe3.mjs --tier1`. With `GEMINI_API_KEY` in the shell, drop `--tier1` and the two judgement sentences go to the model.

Relative amounts are taken from the value a control has now. "Increase the attack by 50 percent" takes 100 ms to 150 ms, the same holds for frequencies, rates, counts and ratios, and on a 0 to 1 amount such as a mix it adds 0.5. "Double", "halve", "twice as long" and "up by half" multiply the value now. A control in dB, semitones, octaves, cents or degrees, a switch, a choice or a synced division asks one question in place of a percentage or a multiplier, and a result past the range stops at the end and the echo says so.

## Engine, honesty contract and language

- In the engine (`dsp/EvoCore.h`), oscillator offsets are derived from `ParamIds.h` with static_asserts. Modulation, ramps and envelope coefficients refresh every 32 samples (smooth LFO sweeps at 1/16). Envelopes respond on held notes, and all four run. Synced LFOs follow the host tempo. The multiband compressor is a three-band upward and downward design (heuristic), and both compressor modes are loudness-matched. Sub pan works, noise restarts per note, and oversized host blocks are processed in chunks.
- For honesty, `lang/gen-schema.mjs` has a BUILT block listing exactly what the engine renders (the line under What works today). The validator answers "not built yet" for everything else, and `dsp/test/render_test.cpp` sweeps every built parameter and value and fails if a change is silent. Edit the BUILT block in the same commit as the engine.
- In the language layer, `lang/session.mjs` is the one conversation pipeline, used by the page and the tests. The grammar reads number words, note values, "less/more/too much/again" on the last thing touched, LFO movement inside a clause, extremes by direction, steps in octaves, dB and ratios. It asks one question in place of a guess (and takes the next sentence as the answer), and reports every clause it did not understand. A clause lands whole or not at all. "Start over" resets to the initial patch as one undo step.
- On the page, a click does not sculpt (8 px threshold). A drag locks to one axis across the four body zones listed under Drag the creature, prints an echo, and commits as one undo step. The editor opens at 1120x700.

The decisions behind these are in `docs/adr/`.

## Controllers

A DAW or a hardware controller reaches nine host parameters and nothing else (`docs/adr/0002-daw-macro-parameter-seam.md`). They are `macro1` to `macro8` and `master_level`. The host shows each macro by its name in the patch, and the plugin tells the host when a name changes. The parameter ids, their order and their count stay the same, so automation written earlier still binds.

A new instance and "start over" give the eight macros a job each, from the FRESH block in `lang/gen-schema.mjs`. With every macro at 0 the patch sounds as it did without them, because every module they need starts neutral.

| Macro | Name | What it moves | Added to the patch for it |
|---|---|---|---|
| 1 | Cutoff | rack filter cutoff down 35 percent (a low-pass sweep) | rack Filter as a DJ filter at its 632 Hz centre, which passes the sound unchanged |
| 2 | Resonance | rack filter resonance up 60 percent, cutoff down 15 percent so the peak is heard | the same filter |
| 3 | Drive | warp 2 amount on oscillators A and B up 60 percent | warp 2 on A and B set to distortion at amount 0 |
| 4 | Wobble Rate | LFO 1 rate up 15 percent, with a light wobble of its own on the filter cutoff | LFO 1 set to run free at 2 Hz |
| 5 | Wobble | how far LFO 1 moves the filter cutoff, around a lowered centre | nothing more |
| 6 | Width | Hyper/Dimension dimension mix up 80 percent | Hyper/Dimension with both mixes at 0 |
| 7 | Space | reverb mix up 35 percent | Reverb at mix 0 |
| 8 | Growl | FM amount from B into A up 50 percent | warp 1 on A set to FM from B at amount 0 |

The plugin starts from the same assignments before its window has ever opened (`Fresh` in `dsp/ParamIds.h`, generated by `lang/gen-cpp.mjs`). A saved session or project loads as it was saved, without them.

Sentences give a macro a job. "knob" and "strip" mean macro, and the number can be a digit or a word.

- "macro 2 controls distortion drive", "put the wobble rate on macro 3", "map macro 4 to reverb mix", "macro 5 to resonance", "assign macro 1 to the cutoff"
- "by 50 percent", "fully" or "a little" set the amount, 50 percent when none is said. "macro 6 closes the filter" moves it the other way.
- "macro 1 to cutoff and macro 2 to drive" sets two at once, as one undo step.
- A new job replaces the old one and names the macro for it. "macro 1 also moves resonance" adds a job and keeps the name.
- "clear macro 3" or "macro 3 controls nothing" removes its job. "call macro 1 Growl" renames it. "what does macro 3 do" answers from the patch and changes nothing.
- "wobble rate" is the rate of the LFO on a filter cutoff (LFO 1 when none is), and "wobble depth" is how far that LFO moves the cutoff.
- When the target needs a module the patch lacks, the sentence adds it at mix 0, or switches Filter 1 on as a DJ filter at its centre, and says so. A target a macro cannot turn (a switch, a choice, a whole-number control) is refused with its name.

## Creatures

Each creature is a swappable ES module at `creatures/<name>/creature.js` implementing `docs/creature-contract.md`. `web/signals.mjs` turns the 60 Hz `features` stream, the current patch, the clock and the pointer into the frozen `signals` object documented in `CREATURE-TRAITS.md`. Creature folders under `creatures/` are discovered by `node lang/build-manifest.mjs` and listed in `creatures/list.mjs`. `creatures/lab.html` plays the recorded tracks in `creatures/tracks/` into any creature in a browser, and `node creatures/tracks/build.mjs` rebuilds those tracks from `creatures/tracks/tracks.mjs` (see `creatures/README.md`).

## Tests

Six suites, run from the repo root. The language and web suites need only Node. The four engine suites compile with clang++ and need no JUCE. They write their binaries to `build/`, which a fresh clone does not have until the first `cmake` run, so make it first.

```
mkdir -p build
node --test web/test/
node lang/regress.mjs
clang++ -std=c++20 -O2 -I dsp dsp/test/render_test.cpp -o build/render_test && ./build/render_test
clang++ -std=c++20 -O2 -I dsp dsp/test/rack_sweep_test.cpp -o build/rack_sweep_test && ./build/rack_sweep_test
node lang/move-cases.mjs > build/move_cases.txt
clang++ -std=c++20 -O2 -I dsp dsp/test/move_render_test.cpp -o build/move_render_test && ./build/move_render_test build/move_cases.txt
node lang/macro-cases.mjs > build/macro_cases.txt
clang++ -std=c++20 -O2 -I dsp dsp/test/macro_test.cpp -o build/macro_test && ./build/macro_test build/macro_cases.txt
```

- `web/test/` tests `web/signals.mjs`, the recorded tracks and their rebuild (skipped without `clang++`), `web/page-controller.mjs` and the Analog Console, the Tier 2 Gemini schema adapter, the `alive-3d` motion model and trait coverage, the glass creature's uniforms against reference formulas kept in the test, the glass creature's dormant breath, awake and tilt, the creature host, the creature contract across `creatures/list.mjs` (with fixtures that are meant to fail), the page build, `creatures/lab.html`, and the state rules of `alive-forms` against its trait table. `creature-render.test.mjs` draws creatures in headless Chrome through Playwright and checks real pixels (the footage edge, the alive-glow spill and its trait mapping, an alive-forms hot form under drive, and alive-3d rendering, resize and context restore), and is skipped when Playwright or Chrome is missing. `glow-bundle.test.mjs` checks that `creatures/alive-glow/effects.bundle.js` matches its source, skipped when `tools/3d-stack` has no packages installed.
- `lang/regress.mjs` runs sentences and console edits through `lang/session.mjs` and writes `lang/REGRESS-RESULTS.md`.
- `render_test.cpp` measures single changes, sweeps every built static parameter and value ("built means audible"), and renders a modulation route into every built target from a global source and from velocity, failing if an accepted route is silent or a refused one is heard.
- `rack_sweep_test.cpp` sweeps every built parameter and enum value of all sixteen rack modules on main, bus1 and bus2, checks each module against the bus that carries no signal, checks each splitter band, and renders a macro route into every number of every module. It takes about 75 seconds.
- `macro_test.cpp` renders the cases `lang/macro-cases.mjs` writes. It fails if the fresh patch with every macro at 0 differs from the starting patch without macros, if a default macro alone is not heard or sounds like another, if any macro alone or all eight at full go over 0 dBFS or give a non-finite sample, if the plugin's generated fresh state differs from the language layer's, or if a macro sentence's macro is not heard.
- `move_render_test.cpp` renders the cases `lang/move-cases.mjs` writes, the patch after each named move with and without each clause of its description, and fails if a clause is not heard, if `brighter` lowers the spectral centroid or if `darker` raises it.

The last full run, on 2026-12-13, printed these result lines.

```
web/test         tests 145, pass 145, fail 0, skipped 0
lang/regress     809 passed, 0 failed
render_test      624 changes tested, 0 silent, 0 skipped (no other built value)  PASS
                 214 accepted (0 silent), 52 refused (0 heard)  PASS
                 53 passed, 0 failed
rack_sweep_test  rack routes: 76 macro routes into module parameters tested, 0 silent
                 rack sweep, main bus1 bus2: 1098 changes tested, 0 silent, 0 untestable; bus checks failed 0 of 32; splitter band checks failed 0  PASS
move_render_test move clauses: 39 cases rendered, 0 silent, 0 that should match differ, 0 centroid the wrong way, 0 non-finite  PASS
macro_test       macros: 22 cases rendered, 0 silent, 0 that should match differ, 0 pairs alike, 0 over 0 dBFS, 0 non-finite  PASS
```
