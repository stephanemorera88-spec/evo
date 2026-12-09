# Probe 3 results

Run 2026-11-27T15:28:24.587Z on darwin, node v26.12.1. Gemini key in shell: absent. maxStage 3 (every stage allowed; stage is reported per operation).

Schema: 324 static parameters, 17 templates. Grammar: Tier 1, no network. Sentences run in order and the patch carries state from one to the next (so "a bit more drive" sees the distortion inserted by sentence 1).

| # | sentence | tier | operations | result |
|---|---|---|---|---|
| 1 | add distortion | Tier 1 | insert module=distortion bus=main position=end clause=0 | OK Distortion added |
| 2 | add a low-pass filter | Tier 1 | enable target=filter1 with={"type":"lp_12"} clause=0; route from=oscA to=filter1 clause=0; route from=oscB to=filter1 clause=0 | OK Filter 1 on as a 12 dB low pass · OK Oscillator A into Filter 1 · OK Oscillator B into Filter 1 |
| 3 | FM from B | Tier 1 | set target=oscA.warp1.mode value=fm clause=0; set target=oscA.warp1.amount value=0.3 clause=0 | OK Oscillator A warp 1 mode: off to fm · OK Oscillator A warp 1 amount: 0 to 0.3 |
| 4 | change the saw wave | Tier 1 |  | ASK: Change the saw on Oscillator A to what? (sine, triangle, saw, square, pulse, or a wavetable name) |
| 5 | up 7 semitones | Tier 1 | nudge target=oscA.semi amount=7 unit=semitones clause=0; nudge target=oscB.semi amount=7 unit=semitones clause=0 | OK Oscillator A semitones: 0 semitones to 7 semitones · OK Oscillator B semitones: 0 semitones to 7 semitones |
| 6 | B down an octave | Tier 1 | nudge target=oscB.oct amount=-1 unit=octaves clause=0 | OK Oscillator B octave: 0 octaves to -1 octaves |
| 7 | change the saw to a square | Tier 1 | set target=oscA.wtPos value=1 clause=0 | OK Oscillator A WT position: 0.66 to 1 |
| 8 | a bit more drive | Tier 1 | nudge target=fx.main[0].drive amount=7 unit=percent clause=0 | OK Distortion drive: 0.35 to 0.42 |
| 9 | cutoff to 800 Hz | Tier 1 | set target=filter1.cutoff value=800 clause=0 | OK Filter 1 cutoff: 2000 Hz to 800 Hz |
| 10 | turn off the sub | Tier 1 | disable target=sub clause=0 | OK The sub off |
| 11 | set unison on A to 7 voices | Tier 1 | set target=oscA.unison.count value=7 clause=0 | OK Oscillator A unison voices: 1 voices to 7 voices |
| 12 | slow attack, long release | Tier 1 | nudge target=env1.attack amount=3 unit=x minStep=150 clause=0; nudge target=env1.release amount=3 unit=x minStep=150 clause=1 | OK Envelope 1 attack: 2 ms to 152 ms · OK Envelope 1 release: 300 ms to 900 ms |
| 13 | put a plate reverb on it, 30 percent | Tier 1 | insert module=reverb bus=main position=end with={"mode":"plate","mix":0.3} clause=0 | OK Reverb added, plate, mix 0.3 |
| 14 | route osc A to filter 2 | Tier 1 | route from=oscA to=filter2 clause=0 | OK Oscillator A into Filter 2 |
| 15 | modulate the cutoff with LFO 1 | Tier 1 | modulate source=lfo1 target=filter1.cutoff amount=0.25 clause=0 | OK LFO 1 moves Filter 1 cutoff by 25 percent |
| 16 | more resonance on filter 1 | Tier 1 | nudge target=filter1.res amount=15 unit=percent clause=0 | OK Filter 1 resonance: 0.15 to 0.3 |
| 17 | warmer | Tier 1 | move name=warmer strength=1 clause=0 | OK Warmer: Filter 1 cutoff: 800 Hz to 476 Hz |
| 18 | undo | Tier 1 | undo | restored the patch from before the previous sentence |
| 19 | make it sit better in the mix | Tier 2 (blocked: no key in shell) |  | grammar: unparsed, needs the model |
| 20 | give it that neuro growl | Tier 2 (blocked: no key in shell) |  | grammar: unparsed, needs the model |

Stats: {"tier1":17,"tier2":0,"ask":1,"blocked":2,"accepted":22,"rejected":0}

Final rack: main: [distortion, reverb]  bus1: []  bus2: []
Final matrix: lfo1 -> filter1.cutoff 0.25
