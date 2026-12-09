# Lock v1 DSP Scope to Deepened Stage 1 Architecture

EVO's parameter schema models 324 parameters across three stages, covering the full wavetable synth feature set, which creates a pull toward chasing feature parity with large commercial synths (granular, spectral, multisample, convolution, 3 buses, clip sequencer). We lock v1 to a deepened Stage 1 instrument (two wavetable oscillators with unison and warp, sub, noise, two true 4-pole/formant filters, four live envelopes, four LFOs, eight macros, mod matrix, mono/legato/glide voicing, and eight main-bus effects) and enforce the Honesty Contract so unbuilt Stage 2 and 3 items are explicitly refused until v1 earns daily Ableton use.

## Consequences

- Engineering effort concentrates on sound quality (cascaded filters, oversampled distortion, reverb, MIDI expression) and away from broad shallow stubs.
- The schema retains Stage 2 and 3 definitions so future expansion does not break parameter IDs or grammar vocabulary, while `BUILT` remains the single source of truth.
