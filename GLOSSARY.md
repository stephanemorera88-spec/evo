# EVO

A wavetable synthesizer plugin whose interface is a living organism, shaped by natural language and live audio analysis in place of knobs.

## Language

### Instrument and Sound

**Patch**:
The complete sound state of the instrument: oscillators, filters, envelopes, LFOs, macros, modulation rows, and effect rack slots.
_Avoid_: Preset bundle, synth state, config

**Rack**:
The ordered chain of audio effect slots applied after voice mixing on an effect bus.
_Avoid_: FX chain, pedalboard, effects list

**Matrix Row**:
A single modulation connection pairing one modulation source with one target parameter and a bipolar depth.
_Avoid_: Mod link, wire, routing entry

**Macro**:
One of eight named performance controls exposed to the DAW host for automation and hardware mapping. A macro moves the matrix rows whose source it is and scales the rows that name it as aux, into static parameters and into the numbers of rack modules. A fresh patch gives all eight a job and a name, and the host shows the name.
_Avoid_: Host knob, DAW slider

### Language and Conversation

**Clause**:
A single atomic intent extracted from a producer's sentence; a clause lands whole or not at all.
_Avoid_: Command, token, phrase

**Operation**:
A structured edit action (such as setting, nudging, enabling, inserting, routing, modulating, or undoing) produced from a clause and checked before touching the patch.
_Avoid_: Mutation, diff, action payload

**Move**:
A named musical compound gesture (such as "warmer", "wider", or "tighter") that expands into multiple operations scaled by strength.
_Avoid_: Macro (reserved for host controls), preset, shortcut

**Sculpt**:
Dragging across a creature's touch zones (core, crown, wings, or halo) to edit the patch directly by hand as one undo step.
_Avoid_: Anatomy drag, canvas gesture, XY pad

**Session**:
The ongoing conversation with the instrument, holding the current patch, undo history, conversational focus, and any pending clarifying question.
_Avoid_: Chat, context, prompt state

**Focus**:
The module, parameter, rack slot, or matrix row most recently touched in the session, used to resolve relative follow-ups like "less", "again", or "too much".
_Avoid_: Selection, cursor, active target

**Echo**:
The concise plain-language confirmation shown after a sentence or gesture, stating what actually changed, what was refused, or what needs clarification.
_Avoid_: Toast, log line, status message

**Honesty Contract**:
The invariant that any parameter, value, module, bus, or modulation source marked built must audibly change the sound, and anything unbuilt must be refused, never faked.
_Avoid_: Feature flag, stub check

### Visuals and Telemetry

**Creature**:
The swappable visual organism module (`creatures/<name>/creature.js`) that renders the instrument's current sound and flaws from `signals` in place of traditional synthesizer controls.
_Avoid_: Avatar, visualizer, blob

**Trait**:
A documented mapping from one measured audio feature or patch value to one visible behavior on the creature. Every trait is listed in `CREATURE-TRAITS.md`.
_Avoid_: Animation, effect, visual cue

**Flaw**:
A measured acoustic problem (mud, low-end phase cancellation, or brittle dynamic strain) surfaced visibly on the creature so the producer can hear and see it together.
_Avoid_: Warning, diagnostic alert, error state

**Signals**:
The frozen plain object computed once per animation frame by `web/signals.mjs` from processor `features`, the current patch, and the clock, passed as the sole input to a creature's `draw(signals)` method.
_Avoid_: Telemetry packet, shader state, props

**Track**:
A recorded 60 Hz JSON-lines sequence of processor `features` paired with its patch under `creatures/tracks/`, rendered offline from the DSP core by `node creatures/tracks/build.mjs` for testing and previewing creatures without running the plugin.
_Avoid_: Audio clip, preset demo, trace

**Lab**:
The static browser page at `creatures/lab.html` that plays recorded tracks through `web/tracks.mjs` and `web/signals.mjs` into any creature module with play, pause, scrub, and live signal bars.
_Avoid_: Playground, storybook, harness
