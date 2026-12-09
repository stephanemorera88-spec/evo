# Expose Eight Host-Automatable Macros Plus Master Level

EVO has over 100 built parameters, which its knob console edits inside the plugin window (see ADR 0004), so exposing every static and dynamic rack parameter to Ableton would clutter host automation lists and break when rack slots reorder. Instead, `EvoProcessor` exposes nine fixed JUCE host parameters (`macro1` through `macro8` plus `master_level`), bridged bidirectionally with the DSP core and UI session. Producers design sound in natural language and bind any target to a Macro when they want DAW automation or hardware controller mapping.

## Consequences

- Ableton Live automation lanes, Push/MIDI Configure mode, and preset recall work reliably without dynamic host parameter churn.
- Host automation writes are applied lock-free on the audio thread and reflected back to the UI without feedback loops.
