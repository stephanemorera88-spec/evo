# Language regression results

Run 2026-12-13T12:26:49.674Z on node v26.15.0. Every sentence goes through lang/session.mjs, the same code the plugin page runs.

## Live session, 2026-11-03 (page.log 03:02 to 03:07)

| sentence | check | result | echo |
|---|---|---|---|
| add distortion | distortion inserted | PASS | Distortion added |
| add distortion | clean | PASS | Distortion added |
| add a low-pass filter | filter 1 on as lp_12 | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add a low-pass filter | A and B routed to filter 1 | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add a low-pass filter | clean | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| FM from B | A warp 1 is FM from B at 0.3 | PASS | Oscillator A warp 1 mode: off to fm · Oscillator A warp 1 amount: 0 to 0.3 |
| change the saw wave | asks to what | PASS | Change the saw on Oscillator A to what? (sine, triangle, saw, square, pulse, or a wavetable name) |
| change the saw wave | nothing changed | PASS | Change the saw on Oscillator A to what? (sine, triangle, saw, square, pulse, or a wavetable name) |
| change the saw to a square | A on the square frame | PASS | Oscillator A WT position: 0.66 to 1 |
| up 7 semitones | A and B at +7 | PASS | Oscillator A semitones: 0 semitones to 7 semitones · Oscillator B semitones: 0 semitones to 7 semitones |
| warmer | cutoff down from 2 kHz | PASS | Warmer: Filter 1 cutoff: 2000 Hz to 1189 Hz |
| put a plate reverb on it, 30 percent | plate reverb at 30 percent | PASS | Reverb added, plate, mix 0.3 |
| undo | reverb gone | PASS | Undone |
| Add tube distortion | drive up from 0.35, still one distortion | PASS | Distortion drive: 0.35 to 0.5 |
| increase attack | attack audibly longer, not a jump (15 to 60 ms) | PASS | Envelope 1 attack: 2 ms to 32 ms |
| add reverb | reverb in the rack | PASS | Reverb added |
| Add a multi-band compressor. | compressor in multiband mode | PASS | Compressor added, multiband on |
| Add a multi-band compressor. | clean | PASS | Compressor added, multiband on |
| Less | less compression: threshold up from -18 dB | PASS | Compressor threshold: -18 dB to -15 dB |
| Less | said something | PASS | Compressor threshold: -18 dB to -15 dB |
| Take it down two semitones. | A and B at +5 (down 2, not 4) | PASS | Oscillator A semitones: 7 semitones to 5 semitones · Oscillator B semitones: 7 semitones to 5 semitones |
| Now add a low-pass filter with an LFO, giving it a lot of movement. | no second filter | PASS | LFO 1 moves Filter 1 cutoff by 40 percent · Filter 1 is already a low pass at 1189 Hz |
| Now add a low-pass filter with an LFO, giving it a lot of movement. | an LFO on filter 1 cutoff, a lot (0.35+) | PASS | LFO 1 moves Filter 1 cutoff by 40 percent · Filter 1 is already a low pass at 1189 Hz |
| Now add a low-pass filter with an LFO, giving it a lot of movement. | says filter 1 is already a low pass | PASS | LFO 1 moves Filter 1 cutoff by 40 percent · Filter 1 is already a low pass at 1189 Hz |
| Now add a low-pass filter with an LFO, giving it a lot of movement. | nothing dropped | PASS | LFO 1 moves Filter 1 cutoff by 40 percent · Filter 1 is already a low pass at 1189 Hz |
| Turn the decay all the way down and put it to 1/16 notes. | decay all the way down | PASS | Envelope 1 decay: 1000 ms to 0 ms · Envelope 1 sustain is at 100 percent, so its decay is not audible until sustain comes down · 1/16 for Envelope 1 decay (125 ms at 120 BPM) or for the LFO 1 rate? |
| Turn the decay all the way down and put it to 1/16 notes. | asks which 1/16 is meant | PASS | Envelope 1 decay: 1000 ms to 0 ms · Envelope 1 sustain is at 100 percent, so its decay is not audible until sustain comes down · 1/16 for Envelope 1 decay (125 ms at 120 BPM) or for the LFO 1 rate? |
| Turn the decay all the way down and put it to 1/16 notes. | notes that sustain hides the decay | PASS | Envelope 1 decay: 1000 ms to 0 ms · Envelope 1 sustain is at 100 percent, so its decay is not audible until sustain comes down · 1/16 for Envelope 1 decay (125 ms at 120 BPM) or for the LFO 1 rate? |
| the LFO | LFO 1 synced at 1/16 | PASS | LFO 1 division: 1/4 to 1/16 |
| more growl, FM from B, tighter | release tighter without clicking (100 to 250 ms) | PASS | More growl: Oscillator A wavetable: Default Shapes to growl; Filter 1 type: 12 dB low pass to formant; Distortion drive: 0.5 to 0.65 · Oscillator A warp 1 amount: 0.3 to 0.45 · Tighter: Envelope 1 release: 300 ms to 180 ms; Utility added, monoBassFreq 150 Hz; Equalizer added, f1 300 Hz, g1 -3 dB, q1 1; Compressor ratio: 4 to 5.5 |
| more growl, FM from B, tighter | clean | PASS | More growl: Oscillator A wavetable: Default Shapes to growl; Filter 1 type: 12 dB low pass to formant; Distortion drive: 0.5 to 0.65 · Oscillator A warp 1 amount: 0.3 to 0.45 · Tighter: Envelope 1 release: 300 ms to 180 ms; Utility added, monoBassFreq 150 Hz; Equalizer added, f1 300 Hz, g1 -3 dB, q1 1; Compressor ratio: 4 to 5.5 |

## pitch needs a number, and the answer completes it

| sentence | check | result | echo |
|---|---|---|---|
| pitch it up | asks how far | PASS | Up by how much? Say a number of semitones, or an octave. |
| pitch it up | nothing moved | PASS | Up by how much? Say a number of semitones, or an octave. |
| two | A and B up 2 | PASS | Oscillator A semitones: 0 semitones to 2 semitones · Oscillator B semitones: 0 semitones to 2 semitones |
| B up a fifth | B at +9 | PASS | Oscillator B semitones: 2 semitones to 9 semitones |
| A down an octave | A octave -1, semitones untouched | PASS | Oscillator A octave: 0 octaves to -1 octaves |

## a percentage on a dB or synced control asks, and the answer lands

| sentence | check | result | echo |
|---|---|---|---|
| add eq | ok | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| increase the eq lows by 50 percent | asks for dB | PASS | Equalizer g1 is in dB. Up by how many dB? |
| increase the eq lows by 50 percent | nothing moved | PASS | Equalizer g1 is in dB. Up by how many dB? |
| 3 | the answer raises the lows 3 dB | PASS | Equalizer g1: 0 dB to 3 dB |
| 3 | clean | PASS | Equalizer g1: 0 dB to 3 dB |
| double the eq lows | asks up or down | PASS | Equalizer g1 is in dB. Up or down, and by how many dB? |
| down 2 | the answer lowers the lows 2 dB | PASS | Equalizer g1: 3 dB to 1 dB |
| down 2 | clean | PASS | Equalizer g1: 3 dB to 1 dB |
| increase the lfo 1 rate by 50 percent | LFO 1 is synced, so it asks in note values | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| increase the lfo 1 rate by 50 percent | the free rate is untouched | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| faster | one step faster: 1/8 | PASS | LFO 1 division: 1/4 to 1/8 · LFO 1 is not modulating anything yet |

## movement and note values

| sentence | check | result | echo |
|---|---|---|---|
| wobble the filter at 1/8 | filter 1 switched on and fed | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 · LFO 1 moves Filter 1 cutoff by 25 percent · LFO 1 division: 1/4 to 1/8 · Filter 1 switched on as a 12 dB low pass so the LFO has something to move |
| wobble the filter at 1/8 | LFO 1 on the cutoff | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 · LFO 1 moves Filter 1 cutoff by 25 percent · LFO 1 division: 1/4 to 1/8 · Filter 1 switched on as a 12 dB low pass so the LFO has something to move |
| wobble the filter at 1/8 | LFO 1 at 1/8 | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 · LFO 1 moves Filter 1 cutoff by 25 percent · LFO 1 division: 1/4 to 1/8 · Filter 1 switched on as a 12 dB low pass so the LFO has something to move |
| wobble the filter at 1/8 | clean | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 · LFO 1 moves Filter 1 cutoff by 25 percent · LFO 1 division: 1/4 to 1/8 · Filter 1 switched on as a 12 dB low pass so the LFO has something to move |
| faster | LFO 1 at 1/16 | PASS | LFO 1 division: 1/8 to 1/16 |
| less wobble | wobble depth down from 0.25 | PASS | matrix row 0 amount: 0.25 to 0.15 |
| a bit more | depth back up a little | PASS | matrix row 0 amount: 0.15 to 0.2 |
| lfo 2 to eighth note triplets | LFO 2 at 1/8T | PASS | LFO 2 division: 1/4 to 1/8T · LFO 2 is not modulating anything yet |
| lfo 2 to eighth note triplets | notes LFO 2 moves nothing yet | PASS | LFO 2 division: 1/4 to 1/8T · LFO 2 is not modulating anything yet |
| add a dotted eighth delay | delay synced at 1/8D both sides | PASS | Delay added, sync on, divL 1/8D, divR 1/8D |
| release to a quarter note | release 500 ms at 120 BPM | PASS | Envelope 1 release: 300 ms to 500 ms · 1/4 at 120 BPM is 500 ms |
| release to a quarter note | says the conversion | PASS | Envelope 1 release: 300 ms to 500 ms · 1/4 at 120 BPM is 500 ms |

## steps, extremes and "it"

| sentence | check | result | echo |
|---|---|---|---|
| attack to 50 ms | attack 50 | PASS | Envelope 1 attack: 2 ms to 50 ms |
| shorter release | release 300 to about 167 | PASS | Envelope 1 release: 300 ms to 167 ms |
| too much | half the step back (about 224) | PASS | Envelope 1 release: 167 ms to 224 ms |
| slow attack, long release | attack at least 150 ms | PASS | Envelope 1 attack: 50 ms to 200 ms · Envelope 1 release: 224 ms to 671 ms |
| slow attack, long release | release about tripled | PASS | Envelope 1 attack: 50 ms to 200 ms · Envelope 1 release: 224 ms to 671 ms |
| add a low-pass filter | ok | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| close the filter | cutoff down 2/3 octave (about 1260) | PASS | Filter 1 cutoff: 2000 Hz to 1260 Hz |
| open the filter all the way | cutoff at 20 kHz | PASS | Filter 1 cutoff: 1260 Hz to 20000 Hz |
| turn the sub up | sub +3 dB (0.7 to about 0.99) | PASS | Sub level: 0.7 to 0.99 |
| turn it down | the sub again, back down | PASS | Sub level: 0.99 to 0.7 |

## honesty: what the engine does not render is refused, never echoed as done

| sentence | check | result | echo |
|---|---|---|---|
| turn on clip | clip stays off | PASS | Clip is not built yet |
| turn on clip | says not built | PASS | Clip is not built yet |
| osc A mode granular | osc A stays wavetable | PASS | Oscillator A mode is not built yet |
| osc A mode granular | says not built | PASS | Oscillator A mode is not built yet |
| filter 1 type pz svf | filter 1 stays lp_12 | PASS | Filter 1 type "pz_svf" is not built yet (built: lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant) |
| filter 1 type pz svf | says not built | PASS | Filter 1 type "pz_svf" is not built yet (built: lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant) |
| add a pz svf filter | filter 1 stays off | PASS | Filter 1 type "pz_svf" is not built yet (built: lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant) |
| add a pz svf filter | oscillators not rerouted to a refused filter (clause is all or nothing) | PASS | Filter 1 type "pz_svf" is not built yet (built: lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant) |
| add a pz svf filter | says not built | PASS | Filter 1 type "pz_svf" is not built yet (built: lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant) |
| make it sit better in the mix | nothing guessed | PASS | Didn't catch: "make it sit better in the mix" |
| make it sit better in the mix | reported for the model | PASS | Didn't catch: "make it sit better in the mix" |
| Less | asks less of what (nothing touched yet) | PASS | Less of what? |
| add distortion | distortion in | PASS | Distortion added |
| start over | back to the initial patch | PASS | Started over from the initial patch (undo brings the old one back) |
| undo | the distortion is back | PASS | Undone |

## newly built analog and wavetable features

| sentence | check | result | echo |
|---|---|---|---|
| add a chorus | chorus inserted | PASS | Chorus added |
| add a chorus | clean | PASS | Chorus added |
| FM B from A | B warp 1 is FM from A at 0.3 | PASS | Oscillator B warp 1 mode: off to fm · Oscillator B warp 1 amount: 0 to 0.3 |
| FM B from A | clean | PASS | Oscillator B warp 1 mode: off to fm · Oscillator B warp 1 amount: 0 to 0.3 |
| add a comb filter | filter 1 on as comb | PASS | Filter 1 on as a comb · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add a comb filter | A and B routed to filter 1 | PASS | Filter 1 on as a comb · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add a comb filter | clean | PASS | Filter 1 on as a comb · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add an acid ladder | filter 2 on as acid_ladder | PASS | Filter 2 on as a acid-style diode ladder · Filter 2 runs after Filter 1 (series) |
| add an acid ladder | clean | PASS | Filter 2 on as a acid-style diode ladder · Filter 2 runs after Filter 1 (series) |
| more analog | analog drift and warmth up, envCurve 0.85, ladder | PASS | More analog: Analog drift: 0.15 to 0.4; Analog warmth: 0.25 to 0.5; Filter 1 type: comb to ladder; Filter 1 fat: 0 to 0.45; Analog env curve: 0.5 to 0.85 |
| more analog | clean | PASS | More analog: Analog drift: 0.15 to 0.4; Analog warmth: 0.25 to 0.5; Filter 1 type: comb to ladder; Filter 1 fat: 0 to 0.45; Analog env curve: 0.5 to 0.85 |
| vintage | vintage raises drift/warmth and sets ladder_dirty + tube dist | PASS | Vintage: Analog drift: 0.4 to 0.7; Analog warmth: 0.5 to 0.8; Analog env curve: 0.85 to 0.9; Filter 1 type: ladder to dirty ladder; Filter 1 fat: 0.45 to 0.5; Noise on: off to on; Noise sample: white to pink; Noise level: 0.2 to 0.06; Distortion added, tube, drive 0.3 |
| vintage | clean | PASS | Vintage: Analog drift: 0.4 to 0.7; Analog warmth: 0.5 to 0.8; Analog env curve: 0.85 to 0.9; Filter 1 type: ladder to dirty ladder; Filter 1 fat: 0.45 to 0.5; Noise on: off to on; Noise sample: white to pink; Noise level: 0.2 to 0.06; Distortion added, tube, drive 0.3 |
| add analog drift | drift nudged up | PASS | Analog drift: 0.7 to 0.85 |
| add analog drift | clean | PASS | Analog drift: 0.7 to 0.85 |
| more analog warmth | warmth nudged up | PASS | Analog warmth: 0.8 to 0.95 |
| more analog warmth | clean | PASS | Analog warmth: 0.8 to 0.95 |
| analog drift to 50 percent | drift set to 0.5 | PASS | Analog drift: 0.85 to 0.5 |
| analog drift to 50 percent | clean | PASS | Analog drift: 0.85 to 0.5 |
| add a bode shifter | bode inserted | PASS | Bode frequency shifter added |
| add a bode shifter | clean | PASS | Bode frequency shifter added |
| add frequency shifter | still one bode, mix nudged up | PASS | Bode frequency shifter mix: 0.5 to 0.65 |
| add frequency shifter | clean | PASS | Bode frequency shifter mix: 0.5 to 0.65 |
| add a convolver | convolve inserted | PASS | Convolve added |
| add a convolver | clean | PASS | Convolve added |
| add a phaser | phaser inserted | PASS | Phaser added |
| add a phaser | clean | PASS | Phaser added |
| add a flanger | flanger inserted | PASS | Flanger added |
| add a flanger | clean | PASS | Flanger added |
| add a splitter | splitter_lh inserted | PASS | Splitter L/H added |
| add a splitter | clean | PASS | Splitter L/H added |
| add a mid side splitter | splitter_ms inserted | PASS | Splitter M/S added |
| add a mid side splitter | clean | PASS | Splitter M/S added |
| add a 3 band splitter | splitter_lmh inserted | PASS | Splitter L/M/H added |
| add a 3 band splitter | clean | PASS | Splitter L/M/H added |
| add reverb on bus 1 | reverb inserted on bus1 | PASS | Reverb added on bus1 · Nothing is routed to Bus 1 yet, so the Reverb there is not heard |
| add reverb on bus 1 | clean | PASS | Reverb added on bus1 · Nothing is routed to Bus 1 yet, so the Reverb there is not heard |
| add distortion on bus 2 | distortion inserted on bus2 | PASS | Distortion added on bus2 · Nothing is routed to Bus 2 yet, so the Distortion there is not heard |
| add distortion on bus 2 | clean | PASS | Distortion added on bus2 · Nothing is routed to Bus 2 yet, so the Distortion there is not heard |
| route filter 1 to bus 1 | filter 1 routed to bus1 | PASS | Mixer filter1 route: Main to Bus 1 |
| route filter 1 to bus 1 | clean | PASS | Mixer filter1 route: Main to Bus 1 |
| route filter 2 to bus 2 | filter 2 routed to bus2 | PASS | Mixer filter2 route: Main to Bus 2 |
| route filter 2 to bus 2 | clean | PASS | Mixer filter2 route: Main to Bus 2 |
| turn on osc C | osc C enabled | PASS | Oscillator C on: off to on |
| turn on osc C | clean | PASS | Oscillator C on: off to on |
| turn on the arp | arp enabled | PASS | Arp on |
| turn on the arp | clean | PASS | Arp on |
| arpeggiator at 1/16 | arp division 1/16 | PASS | Arp division is already 1/16 |
| arpeggiator at 1/16 | clean | PASS | Arp division is already 1/16 |
| quantize to F minor | key F and scale minor | PASS | Keyboard key: C to F · Keyboard scale: chromatic to minor |
| quantize to F minor | clean | PASS | Keyboard key: C to F · Keyboard scale: chromatic to minor |
| key D, scale dorian | key D and scale dorian | PASS | Keyboard key: F to D · Keyboard scale: minor to dorian |
| key D, scale dorian | clean | PASS | Keyboard key: F to D · Keyboard scale: minor to dorian |
| key F, scale minor | key F and scale minor via comma clauses | PASS | Keyboard key: D to F · Keyboard scale: dorian to minor |
| key F, scale minor | clean | PASS | Keyboard key: D to F · Keyboard scale: dorian to minor |
| lfo 5 to filter 1 cutoff | lfo5 modulates filter1.cutoff | PASS | LFO 5 moves Filter 1 cutoff by 25 percent |
| lfo 5 to filter 1 cutoff | clean | PASS | LFO 5 moves Filter 1 cutoff by 25 percent |
| lfo 1 mode lorenz | lfo1 mode lorenz | PASS | LFO 1 mode: trigger to Lorenz chaos · LFO 1 is not modulating anything yet |
| lfo 1 mode lorenz | clean | PASS | LFO 1 mode: trigger to Lorenz chaos · LFO 1 is not modulating anything yet |
| lfo 1 shape drawn | lfo1 shape drawn | PASS | LFO 1 shape: sine to 8-step wonky · LFO 1 is not modulating anything yet |
| lfo 1 shape drawn | clean | PASS | LFO 1 shape: sine to 8-step wonky · LFO 1 is not modulating anything yet |

## newly built analog filter models and noise colours

| sentence | check | result | echo |
|---|---|---|---|
| add a dirty ladder | filter 1 on as ladder_dirty | PASS | Filter 1 on as a dirty ladder · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add a dirty ladder | clean | PASS | Filter 1 on as a dirty ladder · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| add a cmos filter | filter 2 on as cmos | PASS | Filter 2 on as a CMOS filter · Filter 2 runs after Filter 1 (series) |
| add a cmos filter | clean | PASS | Filter 2 on as a CMOS filter · Filter 2 runs after Filter 1 (series) |
| turn off filter 1, turn off filter 2 | both filters off | PASS | Filter 1 off · Filter 2 off |
| turn off filter 1, turn off filter 2 | clean | PASS | Filter 1 off · Filter 2 off |
| add a diffusor | filter 1 on as diffusor | PASS | Filter 1 on as a diffusor |
| add a diffusor | clean | PASS | Filter 1 on as a diffusor |
| add a dj filter | filter 2 on as dj_mixer | PASS | Filter 2 on as a DJ filter · Filter 2 runs after Filter 1 (series) |
| add a dj filter | clean | PASS | Filter 2 on as a DJ filter · Filter 2 runs after Filter 1 (series) |
| pink noise | noise on and pink | PASS | The noise on, sample pink |
| pink noise | clean | PASS | The noise on, sample pink |
| brown noise | noise sample brown | PASS | Noise sample: pink to brown |
| brown noise | clean | PASS | Noise sample: pink to brown |
| geiger noise | noise sample geiger | PASS | Noise sample: brown to geiger |
| geiger noise | clean | PASS | Noise sample: brown to geiger |

## number words: hundreds, thousands, decimals, halves

| sentence | check | result | echo |
|---|---|---|---|
| set the cutoff to two thousand hertz | cutoff 2000 Hz | PASS | Filter 1 cutoff is already 2000 Hz |
| set the cutoff to two thousand hertz | no refusal | PASS | Filter 1 cutoff is already 2000 Hz |
| set the cutoff to one thousand five hundred hertz | cutoff 1500 Hz | PASS | Filter 1 cutoff: 2000 Hz to 1500 Hz · Filter 1 is off, so this is not heard until it is on |
| cutoff to twelve hundred hz | cutoff 1200 Hz | PASS | Filter 1 cutoff: 1500 Hz to 1200 Hz · Filter 1 is off, so this is not heard until it is on |
| cutoff to twenty five hundred | cutoff 2500 Hz | PASS | Filter 1 cutoff: 1200 Hz to 2500 Hz · Filter 1 is off, so this is not heard until it is on |
| cutoff to one point five k | cutoff 1500 Hz | PASS | Filter 1 cutoff: 2500 Hz to 1500 Hz · Filter 1 is off, so this is not heard until it is on |
| cutoff to 2k | cutoff 2000 Hz | PASS | Filter 1 cutoff: 1500 Hz to 2000 Hz · Filter 1 is off, so this is not heard until it is on |
| set the attack to two hundred milliseconds | attack 200 ms | PASS | Envelope 1 attack: 2 ms to 200 ms |
| release to three hundred and fifty ms | release 350 ms | PASS | Envelope 1 release: 300 ms to 350 ms |
| attack to two and a half ms | attack 2.5 ms | PASS | Envelope 1 attack: 200 ms to 2.5 ms |
| decay to one point two seconds | decay 1200 ms | PASS | Envelope 1 decay: 1000 ms to 1200 ms · Envelope 1 sustain is at 100 percent, so its decay is not audible until sustain comes down |

## known but unbuilt features answer "not built yet", and three audit sentences parse

| sentence | check | result | echo |
|---|---|---|---|
| set oscillator A to granular | says not built | PASS | Oscillator A mode is not built yet |
| set oscillator A to granular | not "Didn't catch" | PASS | Oscillator A mode is not built yet |
| set oscillator A to granular | A stays wavetable | PASS | Oscillator A mode is not built yet |
| make oscillator B spectral | says not built | PASS | Oscillator B mode is not built yet |
| make oscillator B spectral | not "Didn't catch" | PASS | Oscillator B mode is not built yet |
| set A to multisample | says not built | PASS | Oscillator A mode is not built yet |
| set A to multisample | not "Didn't catch" | PASS | Oscillator A mode is not built yet |
| pan the sub hard right | sub pan +1 | PASS | Sub pan: 0 to 1 |
| pan the sub hard right | clean | PASS | Sub pan: 0 to 1 |
| modulate lfo 1 rate with envelope 2 | parsed | PASS | Envelope 2 works per note, and LFO 1 rate is shared by all notes, so Envelope 2 cannot move LFO 1 rate |
| modulate lfo 1 rate with envelope 2 | refused, naming both | PASS | Envelope 2 works per note, and LFO 1 rate is shared by all notes, so Envelope 2 cannot move LFO 1 rate |
| modulate filter 1 cutoff with envelope 2 | envelope 2 on Filter 1 cutoff | PASS | Envelope 2 moves Filter 1 cutoff by 25 percent |
| modulate filter 1 cutoff with envelope 2 | clean | PASS | Envelope 2 moves Filter 1 cutoff by 25 percent |
| add a convolver | ok | PASS | Convolve added |
| set the impulse to spring tank | convolve ir spring_tank | PASS | Convolve ir: default_hall to spring_tank |
| set the impulse to spring tank | clean | PASS | Convolve ir: default_hall to spring_tank |

## echo honesty: accepted but not heard because of the patch

| sentence | check | result | echo |
|---|---|---|---|
| route osc A to filter 2 | routed | PASS | Oscillator A into Filter 2 · Filter 2 is off, so Oscillator A passes through it unfiltered |
| route osc A to filter 2 | says Filter 2 is off and passes it unfiltered | PASS | Oscillator A into Filter 2 · Filter 2 is off, so Oscillator A passes through it unfiltered |
| add a phaser on bus 1 | phaser on bus1 | PASS | Phaser added on bus1 · Nothing is routed to Bus 1 yet, so the Phaser there is not heard |
| add a phaser on bus 1 | says nothing reaches Bus 1 | PASS | Phaser added on bus1 · Nothing is routed to Bus 1 yet, so the Phaser there is not heard |
| add eq | EQ in | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| add eq | says its gains are at 0 dB | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| eq lows to 6 db | no 0 dB note once a band moves | PASS | Equalizer g1: 0 dB to 6 dB |
| route filter 1 to bus 1 | no bus note once Bus 1 is fed | PASS | Mixer filter1 route: Main to Bus 1 |

## moves from the page default: the first word is heard, and the echo says what was switched on

| sentence | check | result | echo |
|---|---|---|---|
| warmer | Filter 1 on and fed by A and B | PASS | Warmer: Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 cutoff: 2000 Hz to 1189 Hz |
| warmer | echo says Filter 1 went on and the oscillators were routed | PASS | Warmer: Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 cutoff: 2000 Hz to 1189 Hz |
| warmer | cutoff down | PASS | Warmer: Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 cutoff: 2000 Hz to 1189 Hz |
| start over | ok | PASS | Started over from the initial patch (undo brings the old one back) |
| brighter | Filter 1 stays off | PASS | Brighter: Equalizer added, g2 3 dB |
| brighter | an EQ with its high gain up 3 dB | PASS | Brighter: Equalizer added, g2 3 dB |
| brighter | echo names the EQ and its high gain | PASS | Brighter: Equalizer added, g2 3 dB |
| brighter | the same EQ, high gain up again to 6 dB | PASS | Brighter: Equalizer g2: 3 dB to 6 dB |
| brighter | echo says the gain change | PASS | Brighter: Equalizer g2: 3 dB to 6 dB |
| start over | ok | PASS | Started over from the initial patch (undo brings the old one back) |
| more growl | formant filter fed by the oscillators | PASS | More growl: Oscillator A wavetable: Default Shapes to growl; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to formant; LFO 1 moves Filter 1 cutoff by 35 percent; Distortion added, tube, drive 0.4 |
| more growl | LFO 1 on the cutoff | PASS | More growl: Oscillator A wavetable: Default Shapes to growl; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to formant; LFO 1 moves Filter 1 cutoff by 35 percent; Distortion added, tube, drive 0.4 |
| more growl | clean | PASS | More growl: Oscillator A wavetable: Default Shapes to growl; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to formant; LFO 1 moves Filter 1 cutoff by 35 percent; Distortion added, tube, drive 0.4 |
| start over | ok | PASS | Started over from the initial patch (undo brings the old one back) |
| vintage | subtle pink noise | PASS | Vintage: Analog drift: 0.15 to 0.45; Analog warmth: 0.25 to 0.55; Analog env curve: 0.5 to 0.9; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to dirty ladder; Filter 1 fat: 0 to 0.5; Noise on: off to on; Noise sample: white to pink; Noise level: 0.2 to 0.06; Distortion added, tube, drive 0.3 |
| vintage | dirty ladder fed by the oscillators | PASS | Vintage: Analog drift: 0.15 to 0.45; Analog warmth: 0.25 to 0.55; Analog env curve: 0.5 to 0.9; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to dirty ladder; Filter 1 fat: 0 to 0.5; Noise on: off to on; Noise sample: white to pink; Noise level: 0.2 to 0.06; Distortion added, tube, drive 0.3 |
| vintage | clean | PASS | Vintage: Analog drift: 0.15 to 0.45; Analog warmth: 0.25 to 0.55; Analog env curve: 0.5 to 0.9; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to dirty ladder; Filter 1 fat: 0 to 0.5; Noise on: off to on; Noise sample: white to pink; Noise level: 0.2 to 0.06; Distortion added, tube, drive 0.3 |
| start over | ok | PASS | Started over from the initial patch (undo brings the old one back) |
| tighter | low-mid dip: an EQ at 300 Hz, down 3 dB | PASS | Tighter: Envelope 1 release: 300 ms to 180 ms; Utility added, monoBassFreq 150 Hz; Equalizer added, f1 300 Hz, g1 -3 dB, q1 1; Compressor added, threshold -18 dB, ratio 4 |
| tighter | clean | PASS | Tighter: Envelope 1 release: 300 ms to 180 ms; Utility added, monoBassFreq 150 Hz; Equalizer added, f1 300 Hz, g1 -3 dB, q1 1; Compressor added, threshold -18 dB, ratio 4 |
| start over | ok | PASS | Started over from the initial patch (undo brings the old one back) |
| cleaner low end | oscillators high-passed through Filter 2 at 60 Hz | PASS | Cleaner low end: Filter 2 on: off to on; Filter 2 type: 12 dB low pass to 12 dB high pass; Filter 2 cutoff: 2000 Hz to 60 Hz; Oscillator A into Filter 2; Oscillator B into Filter 2; Utility added, monoBassFreq 150 Hz |
| cleaner low end | sub stays direct and sine | PASS | Cleaner low end: Filter 2 on: off to on; Filter 2 type: 12 dB low pass to 12 dB high pass; Filter 2 cutoff: 2000 Hz to 60 Hz; Oscillator A into Filter 2; Oscillator B into Filter 2; Utility added, monoBassFreq 150 Hz |
| cleaner low end | no high-pass on the utility | PASS | Cleaner low end: Filter 2 on: off to on; Filter 2 type: 12 dB low pass to 12 dB high pass; Filter 2 cutoff: 2000 Hz to 60 Hz; Oscillator A into Filter 2; Oscillator B into Filter 2; Utility added, monoBassFreq 150 Hz |
| cleaner low end | clean | PASS | Cleaner low end: Filter 2 on: off to on; Filter 2 type: 12 dB low pass to 12 dB high pass; Filter 2 cutoff: 2000 Hz to 60 Hz; Oscillator A into Filter 2; Oscillator B into Filter 2; Utility added, monoBassFreq 150 Hz |
| start over | ok | PASS | Started over from the initial patch (undo brings the old one back) |
| turn on filter 2 | ok | PASS | Filter 2 on: off to on |
| cleaner low end | Filter 2 in use: says the oscillators were not high-passed | PASS | Cleaner low end: Utility added, monoBassFreq 150 Hz (skipped: Filter 2 is in use, so the oscillators were not high-passed) |
| cleaner low end | Filter 2 left as it was | PASS | Cleaner low end: Utility added, monoBassFreq 150 Hz (skipped: Filter 2 is in use, so the oscillators were not high-passed) |

## voicing, macros, and expressive MIDI

| sentence | check | result | echo |
|---|---|---|---|
| make it mono | voice mode mono | PASS | Voice mode: poly to mono |
| make it mono | clean | PASS | Voice mode: poly to mono |
| glide to 120 ms | portamento 120 ms | PASS | Voice porta time: 0 ms to 120 ms |
| glide to 120 ms | clean | PASS | Voice porta time: 0 ms to 120 ms |
| switch to legato | voice mode legato | PASS | Voice mode: mono to legato |
| switch to legato | clean | PASS | Voice mode: mono to legato |
| map macro 1 to filter cutoff | macro 1 modulates filter1.cutoff | PASS | Filter 1 on as a DJ filter, cutoff 632 Hz · Oscillator A into Filter 1 · Oscillator B into Filter 1 · Macro 1 moves Filter 1 cutoff by 50 percent (now called Cutoff) · Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it |
| map macro 1 to filter cutoff | clean | PASS | Filter 1 on as a DJ filter, cutoff 632 Hz · Oscillator A into Filter 1 · Oscillator B into Filter 1 · Macro 1 moves Filter 1 cutoff by 50 percent (now called Cutoff) · Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it |
| set macro 1 to 50 percent | macro 1 at 0.5 | PASS | Macro 1: 0 to 0.5 |
| set macro 1 to 50 percent | clean | PASS | Macro 1: 0 to 0.5 |
| mod wheel to filter cutoff | modwheel modulates filter1.cutoff | PASS | modwheel moves Filter 1 cutoff by 25 percent |
| mod wheel to filter cutoff | clean | PASS | modwheel moves Filter 1 cutoff by 25 percent |
| aftertouch to filter cutoff | aftertouch modulates filter1.cutoff | PASS | aftertouch moves Filter 1 cutoff by 25 percent |
| aftertouch to filter cutoff | clean | PASS | aftertouch moves Filter 1 cutoff by 25 percent |
| pitch bend to osc A coarse | pitchbend modulates oscA.coarse | PASS | pitchbend moves Oscillator A coarse by 25 percent |
| pitch bend to osc A coarse | clean | PASS | pitchbend moves Oscillator A coarse by 25 percent |

## macro sentences on the fresh patch

| sentence | check | result | echo |
|---|---|---|---|
| macro 2 controls distortion drive | macro 2 moves the distortion drive | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | the distortion went in at mix 0 and macro 2 brings it in | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | its old job (resonance) is gone | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | echo in parameter words | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | clean | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| put the wobble rate on macro 3 | macro 3 moves LFO 1 rate | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| put the wobble rate on macro 3 | never oscillator playback rate | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| put the wobble rate on macro 3 | its old job (drive) is gone | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| put the wobble rate on macro 3 | clean | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| map macro 4 to reverb mix | macro 4 moves the existing reverb mix | PASS | Macro 4 moves Reverb mix by 50 percent; it no longer moves LFO 1 rate or Filter FX cutoff (now called Reverb Mix) |
| map macro 4 to reverb mix | only that row | PASS | Macro 4 moves Reverb mix by 50 percent; it no longer moves LFO 1 rate or Filter FX cutoff (now called Reverb Mix) |
| map macro 4 to reverb mix | clean | PASS | Macro 4 moves Reverb mix by 50 percent; it no longer moves LFO 1 rate or Filter FX cutoff (now called Reverb Mix) |
| macro 5 to resonance | macro 5 moves the filter in use (the FX filter) resonance | PASS | Macro 5 moves Filter FX res by 50 percent; it no longer moves Filter FX cutoff (now called Resonance) |
| macro 5 to resonance | clean | PASS | Macro 5 moves Filter FX res by 50 percent; it no longer moves Filter FX cutoff (now called Resonance) |
| assign macro 1 to the cutoff by 30 percent | macro 1 on the FX filter cutoff at 30 percent | PASS | Macro 1 moves Filter FX cutoff by 30 percent |
| assign macro 1 to the cutoff by 30 percent | clean | PASS | Macro 1 moves Filter FX cutoff by 30 percent |
| route macro 1 to the cutoff | macro 1 on the cutoff at 50 percent | PASS | Macro 1 moves Filter FX cutoff by 50 percent |
| route macro 1 to the cutoff | clean | PASS | Macro 1 moves Filter FX cutoff by 50 percent |
| macro 6 closes the filter | macro 6 moves the cutoff down | PASS | Macro 6 moves Filter FX cutoff by -50 percent; it no longer moves Hyper/Dimension dimMix (now called Cutoff) |
| macro 6 closes the filter | clean | PASS | Macro 6 moves Filter FX cutoff by -50 percent; it no longer moves Hyper/Dimension dimMix (now called Cutoff) |
| knob 7 to drive fully | knob means macro: macro 7 on the distortion drive at 100 percent | PASS | Macro 7 moves Distortion drive by 100 percent and Distortion mix by 100 percent; it no longer moves Reverb mix (now called Distortion Drive) |
| knob 7 to drive fully | clean | PASS | Macro 7 moves Distortion drive by 100 percent and Distortion mix by 100 percent; it no longer moves Reverb mix (now called Distortion Drive) |
| strip three to reverb mix a little | strip and a number word: macro 3 on the reverb mix a little | PASS | Macro 3 moves Reverb mix by 15 percent; it no longer moves LFO 1 rate (now called Reverb Mix) |
| strip three to reverb mix a little | clean | PASS | Macro 3 moves Reverb mix by 15 percent; it no longer moves LFO 1 rate (now called Reverb Mix) |
| macro 1 to cutoff and macro 2 to drive | both land | PASS | Macro 1 moves Filter FX cutoff by 50 percent · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent |
| macro 1 to cutoff and macro 2 to drive | one undo step | PASS | Macro 1 moves Filter FX cutoff by 50 percent · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent |
| macro 1 to cutoff and macro 2 to drive | the distortion sits at mix 0, so macro 2 still brings it in | PASS | Macro 1 moves Filter FX cutoff by 50 percent · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent |
| macro 1 to cutoff and macro 2 to drive | clean | PASS | Macro 1 moves Filter FX cutoff by 50 percent · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent |
| undo | one undo takes the whole sentence back | PASS | Undone |
| clear macro 3 | macro 3 moves nothing | PASS | Macro 3 cleared (it moved Reverb mix) |
| clear macro 3 | says what it moved | PASS | Macro 3 cleared (it moved Reverb mix) |
| macro 4 controls nothing | macro 4 moves nothing | PASS | Macro 4 cleared (it moved Reverb mix) |
| macro 4 controls nothing | clean | PASS | Macro 4 cleared (it moved Reverb mix) |
| macro 1 also moves resonance | macro 1 keeps the cutoff and adds resonance | PASS | Macro 1 also moves Filter FX res by 50 percent |
| macro 1 also moves resonance | clean | PASS | Macro 1 also moves Filter FX res by 50 percent |
| call macro 1 Growl | macro 1 is named Growl | PASS | Macro 1 is now called Growl |
| call macro 1 Growl | echo says so | PASS | Macro 1 is now called Growl |
| what does macro 1 do | answers from the patch | PASS | Macro 1 (Growl) moves Filter FX cutoff by 50 percent and Filter FX res by 50 percent |
| what does macro 1 do | changes nothing, no undo step | PASS | Macro 1 (Growl) moves Filter FX cutoff by 50 percent and Filter FX res by 50 percent |
| macro 2 to the filter type | refused in a plain sentence naming it | PASS | Filter 1 type cannot be a macro destination. It is a choice from a list, and a macro turns a number. |
| macro 2 to the filter type | macro 2 unchanged | PASS | Filter 1 type cannot be a macro destination. It is a choice from a list, and a macro turns a number. |
| put the wobble amount on macro 8 | macro 8 sets how far LFO 1 moves the cutoff | PASS | Macro 8 sets how far LFO 1 moves Filter FX cutoff (up to 50 percent); it no longer moves Oscillator A warp 1 amount (now called Wobble) |
| put the wobble amount on macro 8 | clean | PASS | Macro 8 sets how far LFO 1 moves Filter FX cutoff (up to 50 percent); it no longer moves Oscillator A warp 1 amount (now called Wobble) |

## the macro sentences that failed on 2026-12-05, from the fresh patch

| sentence | check | result | echo |
|---|---|---|---|
| macro 2 controls distortion drive | macro 2 moves the distortion drive | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | clean | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 4 to reverb mix | macro 4 moves the reverb mix | PASS | Macro 4 moves Reverb mix by 50 percent; it no longer moves LFO 1 rate or Filter FX cutoff (now called Reverb Mix) |
| macro 4 to reverb mix | clean | PASS | Macro 4 moves Reverb mix by 50 percent; it no longer moves LFO 1 rate or Filter FX cutoff (now called Reverb Mix) |
| put the wobble rate on macro 3 | macro 3 moves LFO 1 rate, not a playback rate | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| put the wobble rate on macro 3 | clean | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| assign macro 1 to the cutoff | macro 1 moves the cutoff | PASS | Macro 1 moves Filter FX cutoff by 50 percent |
| assign macro 1 to the cutoff | clean | PASS | Macro 1 moves Filter FX cutoff by 50 percent |
| macro 2 to unison voices | refused, naming the control | PASS | Oscillator A unison voices cannot be a macro destination. It steps in whole numbers, and the engine does not move it from the matrix. |
| macro 2 to unison voices | macro 2 keeps its job | PASS | Oscillator A unison voices cannot be a macro destination. It steps in whole numbers, and the engine does not move it from the matrix. |

## macro names follow their jobs

| sentence | check | result | echo |
|---|---|---|---|
| macro 2 controls distortion drive | macro 2 is named for its new job | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent; it no longer moves Filter FX res or Filter FX cutoff (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| put the wobble rate on macro 3 | macro 3 is named Wobble Rate | PASS | Macro 3 moves LFO 1 rate by 50 percent; it no longer moves Oscillator A warp 2 amount or Oscillator B warp 2 amount (now called Wobble Rate) |
| add a delay, macro 6 controls the delay mix | a delay added earlier in the sentence is the one macro 6 moves | PASS | Delay added · Macro 6 moves Delay mix by 50 percent; it no longer moves Hyper/Dimension dimMix (now called Delay Mix) |
| add a delay, macro 6 controls the delay mix | macro 6 is named Delay Mix | PASS | Delay added · Macro 6 moves Delay mix by 50 percent; it no longer moves Hyper/Dimension dimMix (now called Delay Mix) |
| add a delay, macro 6 controls the delay mix | clean | PASS | Delay added · Macro 6 moves Delay mix by 50 percent; it no longer moves Hyper/Dimension dimMix (now called Delay Mix) |
| call macro 1 Growl | ok | PASS | Macro 1 is now called Growl |
| macro 1 also moves resonance | "also" keeps the name the user gave | PASS | Macro 1 also moves Filter FX res by 50 percent |
| clear macro 3 | a cleared macro goes back to its number | PASS | Macro 3 cleared (it moved LFO 1 rate) |

## macro sentences that need a module the patch does not have

| sentence | check | result | echo |
|---|---|---|---|
| map macro 4 to reverb mix | a reverb went in at mix 0 | PASS | Reverb added, mix 0 · Macro 4 moves Reverb mix by 50 percent (now called Reverb Mix) · The reverb starts at mix 0, so it changes nothing until the macro turns up |
| map macro 4 to reverb mix | macro 4 moves its mix | PASS | Reverb added, mix 0 · Macro 4 moves Reverb mix by 50 percent (now called Reverb Mix) · The reverb starts at mix 0, so it changes nothing until the macro turns up |
| map macro 4 to reverb mix | echo says the reverb was added | PASS | Reverb added, mix 0 · Macro 4 moves Reverb mix by 50 percent (now called Reverb Mix) · The reverb starts at mix 0, so it changes nothing until the macro turns up |
| map macro 4 to reverb mix | clean | PASS | Reverb added, mix 0 · Macro 4 moves Reverb mix by 50 percent (now called Reverb Mix) · The reverb starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | a distortion went in at mix 0, brought in by macro 2 | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| macro 2 controls distortion drive | clean | PASS | Distortion added, mix 0 · Macro 2 moves Distortion drive by 50 percent and Distortion mix by 100 percent (now called Distortion Drive) · The distortion starts at mix 0, so it changes nothing until the macro turns up |
| route macro 1 to the cutoff | Filter 1 on as a DJ filter at its centre, fed by A and B | PASS | Filter 1 on as a DJ filter, cutoff 632 Hz · Oscillator A into Filter 1 · Oscillator B into Filter 1 · Macro 1 moves Filter 1 cutoff by 50 percent (now called Cutoff) · Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it |
| route macro 1 to the cutoff | macro 1 moves Filter 1 cutoff | PASS | Filter 1 on as a DJ filter, cutoff 632 Hz · Oscillator A into Filter 1 · Oscillator B into Filter 1 · Macro 1 moves Filter 1 cutoff by 50 percent (now called Cutoff) · Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it |
| route macro 1 to the cutoff | echo says the filter went on | PASS | Filter 1 on as a DJ filter, cutoff 632 Hz · Oscillator A into Filter 1 · Oscillator B into Filter 1 · Macro 1 moves Filter 1 cutoff by 50 percent (now called Cutoff) · Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it |
| route macro 1 to the cutoff | clean | PASS | Filter 1 on as a DJ filter, cutoff 632 Hz · Oscillator A into Filter 1 · Oscillator B into Filter 1 · Macro 1 moves Filter 1 cutoff by 50 percent (now called Cutoff) · Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it |
| put the wobble rate on macro 3 | LFO 1 runs free at the rate it had synced (1/4 at 120 BPM is 2 Hz) | PASS | LFO 1 sync: on to off · Macro 3 moves LFO 1 rate by 50 percent (now called Wobble Rate) · LFO 1 now runs free at 2 Hz, the speed of 1/4 at 120 BPM, so the macro can change its rate · LFO 1 is not modulating anything yet |
| put the wobble rate on macro 3 | macro 3 moves LFO 1 rate | PASS | LFO 1 sync: on to off · Macro 3 moves LFO 1 rate by 50 percent (now called Wobble Rate) · LFO 1 now runs free at 2 Hz, the speed of 1/4 at 120 BPM, so the macro can change its rate · LFO 1 is not modulating anything yet |
| put the wobble rate on macro 3 | clean | PASS | LFO 1 sync: on to off · Macro 3 moves LFO 1 rate by 50 percent (now called Wobble Rate) · LFO 1 now runs free at 2 Hz, the speed of 1/4 at 120 BPM, so the macro can change its rate · LFO 1 is not modulating anything yet |
| wobble depth on macro 5 | macro 5 sets how far LFO 1 moves Filter 1 cutoff | PASS | Macro 5 sets how far LFO 1 moves Filter 1 cutoff (up to 50 percent) (now called Wobble) |
| wobble depth on macro 5 | clean | PASS | Macro 5 sets how far LFO 1 moves Filter 1 cutoff (up to 50 percent) (now called Wobble) |
| macro five to resonance | a number word names the macro: macro 5 on Filter 1 resonance | PASS | Macro 5 moves Filter 1 resonance by 50 percent; it no longer moves Filter 1 cutoff (now called Resonance) |
| macro five to resonance | clean | PASS | Macro 5 moves Filter 1 resonance by 50 percent; it no longer moves Filter 1 cutoff (now called Resonance) |

## first-time bare words on the fresh patch (2026-12-13 recording)

| sentence | check | result | echo |
|---|---|---|---|
| distortion | distortion added | PASS | Distortion added |
| distortion | clean | PASS | Distortion added |
| wobble | LFO 2 modulates oscA.wtPos (or filter1.cutoff when Filter 1 is on) | PASS | LFO 2 moves Oscillator A WT position by 25 percent |
| wobble | clean | PASS | LFO 2 moves Oscillator A WT position by 25 percent |
| add delay | delay added | PASS | Delay added |
| add delay | clean | PASS | Delay added |
| reverb | existing fresh-patch reverb raised above mix 0 without duplicating slot | PASS | Reverb mix: 0 to 0.15 |
| reverb | clean | PASS | Reverb mix: 0 to 0.15 |

## seed pill: A wavetable to vocal, wider, heartbeat centred

| sentence | check | result | echo |
|---|---|---|---|
| A wavetable to vocal, wider, heartbeat centred | every clause parsed and validated | PASS | Oscillator A wavetable: Default Shapes to Vocal Formant · Wider: Oscillator A unison detune: 0.25 to 0.35; Oscillator A unison width: 0.8 to 0.95; Oscillator B unison detune: 0.25 to 0.35; Oscillator B unison width: 0.8 to 0.95; Hyper/Dimension added, dimMix 0.35; Utility added, monoBassFreq 150 Hz · Heartbeat centred: already there · Oscillator A has one unison voice, so detune does nothing until it has more · Oscillator A has one unison voice, so width does nothing until it has more · Oscillator B has one unison voice, so detune does nothing until it has more · Oscillator B has one unison voice, so width does nothing until it has more |

## seed pill: more growl, FM from B, tighter

| sentence | check | result | echo |
|---|---|---|---|
| more growl, FM from B, tighter | every clause parsed and validated | PASS | More growl: Oscillator A wavetable: Default Shapes to growl; Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 type: 12 dB low pass to formant; LFO 1 moves Filter 1 cutoff by 35 percent; Distortion added, tube, drive 0.4 · Oscillator A warp 1 mode: off to fm · Oscillator A warp 1 amount: 0 to 0.3 · Tighter: Envelope 1 release: 300 ms to 180 ms; Utility added, monoBassFreq 150 Hz; Equalizer added, f1 300 Hz, g1 -3 dB, q1 1; Compressor added, threshold -18 dB, ratio 4 |

## seed pill: A wavetable to bell, FM from B, short decay, short release, put a plate reverb on it, 40 percent

| sentence | check | result | echo |
|---|---|---|---|
| A wavetable to bell, FM from B, short decay, short release, put a plate reverb on it, 40 percent | every clause parsed and validated | PASS | Oscillator A wavetable: Default Shapes to FM Bell · Oscillator A warp 1 mode: off to fm · Oscillator A warp 1 amount: 0 to 0.3 · Envelope 1 decay: 1000 ms to 333 ms · Envelope 1 release: 300 ms to 99.9 ms · Reverb added, plate, mix 0.4 · Envelope 1 sustain is at 100 percent, so its decay is not audible until sustain comes down |

## seed pill: A wavetable to brass, set unison on A to 7 voices, add distortion, warmer, add hyper

| sentence | check | result | echo |
|---|---|---|---|
| A wavetable to brass, set unison on A to 7 voices, add distortion, warmer, add hyper | every clause parsed and validated | PASS | Oscillator A wavetable: Default Shapes to brass · Oscillator A unison voices: 1 voices to 7 voices · Distortion added · Warmer: Filter 1 on: off to on; Oscillator A into Filter 1; Oscillator B into Filter 1; Filter 1 cutoff: 2000 Hz to 1189 Hz · Hyper/Dimension added |

## seed pill: add eq, eq lows to 12 db, add utility, turn on invert right

| sentence | check | result | echo |
|---|---|---|---|
| add eq, eq lows to 12 db, add utility, turn on invert right | every clause parsed and validated | PASS | Equalizer added · Equalizer g1: 0 dB to 12 dB · Utility added · Utility polarityR: off to on |

## seed pill: cleaner low end, heartbeat centred, add compressor, more ratio

| sentence | check | result | echo |
|---|---|---|---|
| cleaner low end, heartbeat centred, add compressor, more ratio | every clause parsed and validated | PASS | Cleaner low end: Filter 2 on: off to on; Filter 2 type: 12 dB low pass to 12 dB high pass; Filter 2 cutoff: 2000 Hz to 60 Hz; Oscillator A into Filter 2; Oscillator B into Filter 2; Utility added, monoBassFreq 150 Hz · Heartbeat centred: already there · Compressor added · Compressor ratio: 4 to 6.85 |

## probe 3 sentences 1 to 18 (19 and 20 are for the model)

| sentence | check | result | echo |
|---|---|---|---|
| add distortion | parsed and validated | PASS | Distortion added |
| add a low-pass filter | parsed and validated | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| FM from B | parsed and validated | PASS | Oscillator A warp 1 mode: off to fm · Oscillator A warp 1 amount: 0 to 0.3 |
| change the saw wave | asks | PASS | Change the saw on Oscillator A to what? (sine, triangle, saw, square, pulse, or a wavetable name) |
| up 7 semitones | parsed and validated | PASS | Oscillator A semitones: 0 semitones to 7 semitones · Oscillator B semitones: 0 semitones to 7 semitones |
| B down an octave | parsed and validated | PASS | Oscillator B octave: 0 octaves to -1 octaves |
| change the saw to a square | parsed and validated | PASS | Oscillator A WT position: 0.66 to 1 |
| a bit more drive | parsed and validated | PASS | Distortion drive: 0.35 to 0.42 |
| cutoff to 800 Hz | parsed and validated | PASS | Filter 1 cutoff: 2000 Hz to 800 Hz |
| turn off the sub | parsed and validated | PASS | The sub off |
| set unison on A to 7 voices | parsed and validated | PASS | Oscillator A unison voices: 1 voices to 7 voices |
| slow attack, long release | parsed and validated | PASS | Envelope 1 attack: 2 ms to 152 ms · Envelope 1 release: 300 ms to 900 ms |
| put a plate reverb on it, 30 percent | parsed and validated | PASS | Reverb added, plate, mix 0.3 |
| route osc A to filter 2 | parsed and validated | PASS | Oscillator A into Filter 2 · Filter 2 is off, so Oscillator A passes through it unfiltered |
| modulate the cutoff with LFO 1 | parsed and validated | PASS | LFO 1 moves Filter 1 cutoff by 25 percent |
| more resonance on filter 1 | parsed and validated | PASS | Filter 1 resonance: 0.15 to 0.3 |
| warmer | parsed and validated | PASS | Warmer: Filter 1 cutoff: 800 Hz to 476 Hz |
| undo | parsed and validated | PASS | Undone |

## Seam & contract checks (Tier 2 port, digest, drag seam, session persistence)

| area | check | result | echo |
|---|---|---|---|
| Tier 2 built-only digest | excludes still-unbuilt clip / oscA.mode / granular / pz_svf | PASS | checked digest |
| Tier 2 built-only digest | includes built voice.mode, macro1.value, distortion, modwheel | PASS | checked digest |
| Tier 2 built-only digest | includes newly built oscC, chorus, comb, bus1, lfo5, bode, convolve, analog.drift | PASS | checked digest |
| Tier 2 port (sayAsync) | routes unparsed clause to model and applies validated ops | PASS | Carved low-mid mud · Equalizer added, f1 250 Hz, g1 -4 dB |
| Tier 2 port (sayAsync) | still rejects unbuilt ops returned by model | PASS | Switched to granular · Oscillator A mode is not built yet |
| Direct gesture seam | applies validated ops with one undo step | PASS | Sculpted: Filter 1 on · Filter 1 cutoff: 2000 Hz to 900 Hz (undo takes it back) |
| Direct gesture seam | undo restores pre-gesture state | PASS | undone |
| Session persistence | restored session answers pending question and keeps undo history | PASS | Oscillator A WT position: 0.66 to 1 |
| Voice sources on global targets | envelope 2 on LFO 1 rate is refused, naming both | PASS | Envelope 2 works per note, and LFO 1 rate is shared by all notes, so Envelope 2 cannot move LFO 1 rate |
| Voice sources on global targets | velocity on master volume is refused | PASS | velocity works per note, and Master volume is shared by all notes, so velocity cannot move Master volume |
| Voice sources on global targets | velocity on Filter 1 cutoff (read per voice) is accepted | PASS | velocity moves Filter 1 cutoff by 50 percent (undo takes it back) |
| Voice sources on global targets | LFO 1 on LFO 2 rate (both global) is accepted | PASS | LFO 1 moves LFO 2 rate by 50 percent (undo takes it back) |
| Voice sources on global targets | the schema names per-voice sources and global-only targets (generated, both lists non-empty) | PASS | 13 per-voice sources, 52 global-only targets |
| Console choice lists | FX filter type offers the built types and no pz_svf | PASS | lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant |
| Console choice lists | Filter 1 type offers the built types and no pz_svf | PASS | lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant |
| Console choice lists | convolve ir offers its four voicings | PASS | default_hall, vintage_plate, spring_tank, analog_cab |
| Console write path | unknown filter type name is refused, patch and undo untouched | PASS | filter1.type: no filterTypes entry called no_such_filter |
| Console write path | oscA.level 5 (above its maximum of 1) is refused | PASS | oscA.level out of range: 5 (allowed 0 to 1) |
| Console write path | the string "false" switches Filter 1 off, never on | PASS | no change |
| Console write path | a valid edit lands with one undo step and its engine write | PASS | Filter 1 cutoff: 2000 Hz to 900 Hz (undo takes it back) |
| Console write path | a drag frame is validated without adding an undo step | PASS | Filter 1 cutoff: 900 Hz to 1200 Hz |
| Console write path | an unbuilt value is refused the same way a sentence is | PASS | Filter 1 type "pz_svf" is not built yet (built: lp_12, lp_24, hp_12, hp_24, bp_12, notch, peak, comb, comb_2, ladder, acid_ladder, diode_ladder, ladder_dirty, diffusor, cmos, dj_mixer, exp_mm, exp_bpf, formant) |
| Engine write is strict | unknown enum name sends nothing (null), not 0 | PASS | engineValue |
| Engine write is strict | out of range number sends nothing (null) | PASS | engineValue |
| Engine write is strict | the string "false" sends 0, "true" sends 1 | PASS | engineValue |
| Engine write is strict | a known enum name sends its index | PASS | engineValue |
| Rows into rack modules | macro 4 on the reverb mix is accepted as a row on fx.main[0].mix | PASS | Macro 4 moves Reverb mix by 40 percent (undo takes it back) |
| Rows into rack modules | the engine receives the slot parameter index (after the static parameters) | PASS | target 334 |
| Rows into rack modules | a module inserted before the reverb moves the row with it | PASS | fx.main[1].mix |
| Rows into rack modules | a per-note source into a rack module is refused | PASS | Envelope 2 works per note, and Reverb mix is shared by all notes, so Envelope 2 cannot move Reverb mix |
| Rows into rack modules | removing the reverb removes the row that moved it | PASS | [] |
| Fresh patch macros | the eight macros are named for their jobs | PASS | Cutoff, Resonance, Drive, Wobble Rate, Wobble, Width, Space, Growl |
| Fresh patch macros | every macro moves something | PASS | 13 rows |
| Fresh patch macros | every row reaches the engine | PASS | engineRack |
| Fresh patch macros | "start over" gives the same fresh patch | PASS | start over |
| Fresh patch macros | a session saved before the default macros loads exactly as saved | PASS | 1 rows, macro 1 named Macro 1 |
| Relative amounts: the owner's sentence, 2026-12-05 | "Increase the attack by 50%" from env1.attack 2777 gives 4165.5 | PASS | Envelope 1 attack: 2777 ms to 4166 ms |
| Relative amounts: time (ms) | "increase the attack by 50 percent" from env1.attack 1000 gives 1500 | PASS | Envelope 1 attack: 1000 ms to 1500 ms |
| Relative amounts: time (ms) | "decrease the attack by 25%" from env1.attack 1000 gives 750 | PASS | Envelope 1 attack: 1000 ms to 750 ms |
| Relative amounts: time (ms) | "increase the attack by 50 percent" from env1.attack 30000 gives 32000 | PASS | Envelope 1 attack: 30000 ms to 32000 ms (at its maximum of 32 s) |
| Relative amounts: time (ms) | "decrease the attack by 25%" from env1.attack 30000 gives 22500 | PASS | Envelope 1 attack: 30000 ms to 22500 ms |
| Relative amounts: frequency (Hz) | "increase the cutoff by 50 percent" from filter1.on 1, filter1.cutoff 1000 gives 1500 | PASS | Filter 1 cutoff: 1000 Hz to 1500 Hz |
| Relative amounts: frequency (Hz) | "decrease the cutoff by 25%" from filter1.on 1, filter1.cutoff 1000 gives 750 | PASS | Filter 1 cutoff: 1000 Hz to 750 Hz |
| Relative amounts: frequency (Hz) | "increase the cutoff by 50 percent" from filter1.on 1, filter1.cutoff 15000 gives 20000 | PASS | Filter 1 cutoff: 15000 Hz to 20000 Hz (at its maximum of 20 kHz) |
| Relative amounts: frequency (Hz) | "decrease the cutoff by 25%" from filter1.on 1, filter1.cutoff 15000 gives 11250 | PASS | Filter 1 cutoff: 15000 Hz to 11250 Hz |
| Relative amounts: rate (Hz) | "increase the lfo 1 rate by 50 percent" from lfo1.sync 0, lfo1.rate 2 gives 3 | PASS | LFO 1 rate: 2 Hz to 3 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "decrease the lfo 1 rate by 25%" from lfo1.sync 0, lfo1.rate 2 gives 1.5 | PASS | LFO 1 rate: 2 Hz to 1.5 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "increase the lfo 1 rate by 50 percent" from lfo1.sync 0, lfo1.rate 800 gives 1000 | PASS | LFO 1 rate: 800 Hz to 1000 Hz (at its maximum of 1 kHz) · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "decrease the lfo 1 rate by 25%" from lfo1.sync 0, lfo1.rate 800 gives 600 | PASS | LFO 1 rate: 800 Hz to 600 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: bounded amount (0 to 1) | "increase the resonance by 50 percent" from filter1.on 1, filter1.res 0.4 gives 0.9 | PASS | Filter 1 resonance: 0.4 to 0.9 |
| Relative amounts: bounded amount (0 to 1) | "decrease the resonance by 25%" from filter1.on 1, filter1.res 0.4 gives 0.15 | PASS | Filter 1 resonance: 0.4 to 0.15 |
| Relative amounts: bounded amount (0 to 1) | "increase the resonance by 50 percent" from filter1.on 1, filter1.res 0.9 gives 1 | PASS | Filter 1 resonance: 0.9 to 1 (at its maximum of 1) |
| Relative amounts: bounded amount (0 to 1) | "decrease the resonance by 25%" from filter1.on 1, filter1.res 0.9 gives 0.65 | PASS | Filter 1 resonance: 0.9 to 0.65 |
| Relative amounts: bounded amount (0 to 1) | "raise the resonance by 20 percent" from filter1.on 1, filter1.res 0.4 gives 0.6 | PASS | Filter 1 resonance: 0.4 to 0.6 |
| Relative amounts: bounded amount (0 to 1) | "more resonance by 20 percent" from filter1.on 1, filter1.res 0 gives 0.2 | PASS | Filter 1 resonance: 0 to 0.2 |
| Relative amounts: percent-shown mix | "increase the reverb mix by 50 percent" from reverb {"mix":0.3} gives 0.8 | PASS | Reverb mix: 0.3 to 0.8 |
| Relative amounts: percent-shown mix | "decrease the reverb mix by 25%" from reverb {"mix":0.3} gives 0.05 | PASS | Reverb mix: 0.3 to 0.05 |
| Relative amounts: percent-shown mix | "increase the reverb mix by 50 percent" from reverb {"mix":0.95} gives 1 | PASS | Reverb mix: 0.95 to 1 (at its maximum of 1) |
| Relative amounts: percent-shown mix | "decrease the reverb mix by 25%" from reverb {"mix":0.95} gives 0.7 | PASS | Reverb mix: 0.95 to 0.7 |
| Relative amounts: percent-shown mix | "set the reverb to 30 percent" from reverb {"mix":0.8} gives 0.3 | PASS | Reverb mix: 0.8 to 0.3 |
| Relative amounts: percent-shown mix | "turn the reverb up to 30 percent" from reverb {"mix":0.2} gives 0.3 | PASS | Reverb mix: 0.2 to 0.3 |
| Relative amounts: spoken forms | "increase the attack by fifty percent" from env1.attack 1000 gives 1500 | PASS | Envelope 1 attack: 1000 ms to 1500 ms |
| Relative amounts: spoken forms | "increase the attack by 50 per cent" from env1.attack 1000 gives 1500 | PASS | Envelope 1 attack: 1000 ms to 1500 ms |
| Relative amounts: spoken forms | "raise the attack by twenty five percent" from env1.attack 1000 gives 1250 | PASS | Envelope 1 attack: 1000 ms to 1250 ms |
| Relative amounts: spoken forms | "longer attack by 50 percent" from env1.attack 1000 gives 1500 | PASS | Envelope 1 attack: 1000 ms to 1500 ms |
| Relative amounts: spoken forms | "boost the cutoff by 50 percent" from filter1.on 1, filter1.cutoff 1000 gives 1500 | PASS | Filter 1 cutoff: 1000 Hz to 1500 Hz |
| Relative amounts: spoken forms | "cut the cutoff by 25 percent" from filter1.on 1, filter1.cutoff 1000 gives 750 | PASS | Filter 1 cutoff: 1000 Hz to 750 Hz |
| Relative amounts: spoken forms | "shorter release by 25 percent" from env1.release 400 gives 300 | PASS | Envelope 1 release: 400 ms to 300 ms |
| Relative amounts: spoken forms | "lower the resonance by 10 percent" from filter1.on 1, filter1.res 0.5 gives 0.4 | PASS | Filter 1 resonance: 0.5 to 0.4 |
| Relative amounts: dB | "increase the eq lows by 50 percent" from eq {"g1":0} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up by how many dB? |
| Relative amounts: dB | "decrease the eq lows by 25%" from eq {"g1":0} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Down by how many dB? |
| Relative amounts: dB | "increase the eq lows by 50 percent" from eq {"g1":20} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up by how many dB? |
| Relative amounts: dB | "decrease the eq lows by 25%" from eq {"g1":20} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Down by how many dB? |
| Relative amounts: semitones | "increase osc A semitones by 50 percent" from oscA.semi 0 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up by how many semitones? |
| Relative amounts: semitones | "decrease osc A semitones by 25%" from oscA.semi 0 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Down by how many semitones? |
| Relative amounts: semitones | "increase osc A semitones by 50 percent" from oscA.semi 10 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up by how many semitones? |
| Relative amounts: semitones | "decrease osc A semitones by 25%" from oscA.semi 10 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Down by how many semitones? |
| Relative amounts: semitones | "Go up 4 semitones" from oscA.semi 0 gives 4 | PASS | Oscillator A semitones: 0 semitones to 4 semitones · Oscillator B semitones: 0 semitones to 4 semitones |
| Relative amounts: semitones | "Go up 4 semitones" from oscA.semi 10 gives 12 | PASS | Oscillator A semitones: 10 semitones to 12 semitones (at its maximum of 12 semitones) · Oscillator B semitones: 0 semitones to 4 semitones |
| Relative amounts: synced division | "increase the lfo 1 rate by 50 percent" from lfo1.sync 1, lfo1.division 1/4 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "decrease the lfo 1 rate by 25%" from lfo1.sync 1, lfo1.division 1/4 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "increase the lfo 1 rate by 50 percent" from lfo1.sync 1, lfo1.division 1/32 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/32. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "increase the lfo 1 division by 50 percent" from lfo1.sync 1, lfo1.division 1/32 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/32. One step faster, one step slower, or which note value? |
| Relative amounts: toggle | "increase lfo 1 sync by 50 percent" from lfo1.sync 0 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: toggle | "decrease lfo 1 sync by 25%" from lfo1.sync 1 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: enum | "increase the voice mode by 50 percent" from voice.mode mono gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: enum | "decrease the voice mode by 25%" from voice.mode legato gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: time (ms) | "double the attack" from env1.attack 1000 gives 2000 | PASS | Envelope 1 attack: 1000 ms to 2000 ms |
| Relative amounts: time (ms) | "halve the attack" from env1.attack 1000 gives 500 | PASS | Envelope 1 attack: 1000 ms to 500 ms |
| Relative amounts: time (ms) | "attack up by half" from env1.attack 1000 gives 1500 | PASS | Envelope 1 attack: 1000 ms to 1500 ms |
| Relative amounts: time (ms) | "double the attack" from env1.attack 30000 gives 32000 | PASS | Envelope 1 attack: 30000 ms to 32000 ms (at its maximum of 32 s) |
| Relative amounts: time (ms) | "halve the attack" from env1.attack 30000 gives 15000 | PASS | Envelope 1 attack: 30000 ms to 15000 ms |
| Relative amounts: time (ms) | "attack up by half" from env1.attack 30000 gives 32000 | PASS | Envelope 1 attack: 30000 ms to 32000 ms (at its maximum of 32 s) |
| Relative amounts: frequency (Hz) | "double the cutoff" from filter1.on 1, filter1.cutoff 1000 gives 2000 | PASS | Filter 1 cutoff: 1000 Hz to 2000 Hz |
| Relative amounts: frequency (Hz) | "halve the cutoff" from filter1.on 1, filter1.cutoff 1000 gives 500 | PASS | Filter 1 cutoff: 1000 Hz to 500 Hz |
| Relative amounts: frequency (Hz) | "cutoff up by half" from filter1.on 1, filter1.cutoff 1000 gives 1500 | PASS | Filter 1 cutoff: 1000 Hz to 1500 Hz |
| Relative amounts: frequency (Hz) | "double the cutoff" from filter1.on 1, filter1.cutoff 15000 gives 20000 | PASS | Filter 1 cutoff: 15000 Hz to 20000 Hz (at its maximum of 20 kHz) |
| Relative amounts: frequency (Hz) | "halve the cutoff" from filter1.on 1, filter1.cutoff 15000 gives 7500 | PASS | Filter 1 cutoff: 15000 Hz to 7500 Hz |
| Relative amounts: frequency (Hz) | "cutoff up by half" from filter1.on 1, filter1.cutoff 15000 gives 20000 | PASS | Filter 1 cutoff: 15000 Hz to 20000 Hz (at its maximum of 20 kHz) |
| Relative amounts: rate (Hz) | "double the lfo 1 rate" from lfo1.sync 0, lfo1.rate 2 gives 4 | PASS | LFO 1 rate: 2 Hz to 4 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "halve the lfo 1 rate" from lfo1.sync 0, lfo1.rate 2 gives 1 | PASS | LFO 1 rate: 2 Hz to 1 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "lfo 1 rate up by half" from lfo1.sync 0, lfo1.rate 2 gives 3 | PASS | LFO 1 rate: 2 Hz to 3 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "double the lfo 1 rate" from lfo1.sync 0, lfo1.rate 800 gives 1000 | PASS | LFO 1 rate: 800 Hz to 1000 Hz (at its maximum of 1 kHz) · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "halve the lfo 1 rate" from lfo1.sync 0, lfo1.rate 800 gives 400 | PASS | LFO 1 rate: 800 Hz to 400 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: rate (Hz) | "lfo 1 rate up by half" from lfo1.sync 0, lfo1.rate 800 gives 1000 | PASS | LFO 1 rate: 800 Hz to 1000 Hz (at its maximum of 1 kHz) · LFO 1 is not modulating anything yet |
| Relative amounts: bounded amount (0 to 1) | "double the resonance" from filter1.on 1, filter1.res 0.4 gives 0.8 | PASS | Filter 1 resonance: 0.4 to 0.8 |
| Relative amounts: bounded amount (0 to 1) | "halve the resonance" from filter1.on 1, filter1.res 0.4 gives 0.2 | PASS | Filter 1 resonance: 0.4 to 0.2 |
| Relative amounts: bounded amount (0 to 1) | "resonance up by half" from filter1.on 1, filter1.res 0.4 gives 0.6 | PASS | Filter 1 resonance: 0.4 to 0.6 |
| Relative amounts: bounded amount (0 to 1) | "double the resonance" from filter1.on 1, filter1.res 0.9 gives 1 | PASS | Filter 1 resonance: 0.9 to 1 (at its maximum of 1) |
| Relative amounts: bounded amount (0 to 1) | "halve the resonance" from filter1.on 1, filter1.res 0.9 gives 0.45 | PASS | Filter 1 resonance: 0.9 to 0.45 |
| Relative amounts: bounded amount (0 to 1) | "resonance up by half" from filter1.on 1, filter1.res 0.9 gives 1 | PASS | Filter 1 resonance: 0.9 to 1 (at its maximum of 1) |
| Relative amounts: percent-shown mix | "double the reverb mix" from reverb {"mix":0.3} gives 0.6 | PASS | Reverb mix: 0.3 to 0.6 |
| Relative amounts: percent-shown mix | "halve the reverb mix" from reverb {"mix":0.3} gives 0.15 | PASS | Reverb mix: 0.3 to 0.15 |
| Relative amounts: percent-shown mix | "reverb mix up by half" from reverb {"mix":0.3} gives 0.45 | PASS | Reverb mix: 0.3 to 0.45 |
| Relative amounts: percent-shown mix | "double the reverb mix" from reverb {"mix":0.95} gives 1 | PASS | Reverb mix: 0.95 to 1 (at its maximum of 1) |
| Relative amounts: percent-shown mix | "halve the reverb mix" from reverb {"mix":0.95} gives 0.475 | PASS | Reverb mix: 0.95 to 0.48 |
| Relative amounts: percent-shown mix | "reverb mix up by half" from reverb {"mix":0.95} gives 1 | PASS | Reverb mix: 0.95 to 1 (at its maximum of 1) |
| Relative amounts: dB | "double the eq lows" from eq {"g1":0} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up or down, and by how many dB? |
| Relative amounts: dB | "halve the eq lows" from eq {"g1":0} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up or down, and by how many dB? |
| Relative amounts: dB | "eq lows up by half" from eq {"g1":0} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up by how many dB? |
| Relative amounts: dB | "double the eq lows" from eq {"g1":20} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up or down, and by how many dB? |
| Relative amounts: dB | "halve the eq lows" from eq {"g1":20} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up or down, and by how many dB? |
| Relative amounts: dB | "eq lows up by half" from eq {"g1":20} gives one question, nothing changed | PASS | Equalizer g1 is in dB. Up by how many dB? |
| Relative amounts: semitones | "double osc A semitones" from oscA.semi 0 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up or down, and by how many semitones? |
| Relative amounts: semitones | "halve osc A semitones" from oscA.semi 0 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up or down, and by how many semitones? |
| Relative amounts: semitones | "osc A semitones up by half" from oscA.semi 0 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up by how many semitones? |
| Relative amounts: semitones | "double osc A semitones" from oscA.semi 10 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up or down, and by how many semitones? |
| Relative amounts: semitones | "halve osc A semitones" from oscA.semi 10 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up or down, and by how many semitones? |
| Relative amounts: semitones | "osc A semitones up by half" from oscA.semi 10 gives one question, nothing changed | PASS | Oscillator A semitones is in semitones. Up by how many semitones? |
| Relative amounts: synced division | "double the lfo 1 rate" from lfo1.sync 1, lfo1.division 1/4 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "halve the lfo 1 rate" from lfo1.sync 1, lfo1.division 1/4 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "lfo 1 rate up by half" from lfo1.sync 1, lfo1.division 1/4 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/4. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "double the lfo 1 rate" from lfo1.sync 1, lfo1.division 1/32 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/32. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "halve the lfo 1 rate" from lfo1.sync 1, lfo1.division 1/32 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/32. One step faster, one step slower, or which note value? |
| Relative amounts: synced division | "lfo 1 rate up by half" from lfo1.sync 1, lfo1.division 1/32 gives one question, nothing changed | PASS | LFO 1 division moves in note values and is at 1/32. One step faster, one step slower, or which note value? |
| Relative amounts: toggle | "double lfo 1 sync" from lfo1.sync 0 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: toggle | "halve lfo 1 sync" from lfo1.sync 0 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: toggle | "lfo 1 sync up by half" from lfo1.sync 0 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: toggle | "double lfo 1 sync" from lfo1.sync 1 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: toggle | "halve lfo 1 sync" from lfo1.sync 1 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: toggle | "lfo 1 sync up by half" from lfo1.sync 1 gives one question, nothing changed | PASS | LFO 1 sync is a switch. On or off? |
| Relative amounts: enum | "double the voice mode" from voice.mode mono gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: enum | "halve the voice mode" from voice.mode mono gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: enum | "voice mode up by half" from voice.mode mono gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: enum | "double the voice mode" from voice.mode legato gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: enum | "halve the voice mode" from voice.mode legato gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: enum | "voice mode up by half" from voice.mode legato gives one question, nothing changed | PASS | Voice mode is a choice (poly, mono, legato). Which one? |
| Relative amounts: multiplier forms | "longer attack by half" from env1.attack 100 gives 150 | PASS | Envelope 1 attack: 100 ms to 150 ms |
| Relative amounts: multiplier forms | "shorter attack by half" from env1.attack 1000 gives 500 | PASS | Envelope 1 attack: 1000 ms to 500 ms |
| Relative amounts: multiplier forms | "cut the attack in half" from env1.attack 1000 gives 500 | PASS | Envelope 1 attack: 1000 ms to 500 ms |
| Relative amounts: multiplier forms | "half the attack" from env1.attack 1000 gives 500 | PASS | Envelope 1 attack: 1000 ms to 500 ms |
| Relative amounts: multiplier forms | "make the attack twice as long" from env1.attack 1000 gives 2000 | PASS | Envelope 1 attack: 1000 ms to 2000 ms |
| Relative amounts: multiplier forms | "make the attack half as long" from env1.attack 1000 gives 500 | PASS | Envelope 1 attack: 1000 ms to 500 ms |
| Relative amounts: multiplier forms | "triple the attack" from env1.attack 1000 gives 3000 | PASS | Envelope 1 attack: 1000 ms to 3000 ms |
| Relative amounts: multiplier forms | "twice the attack" from env1.attack 1000 gives 2000 | PASS | Envelope 1 attack: 1000 ms to 2000 ms |
| Relative amounts: multiplier forms | "attack up by a third" from env1.attack 900 gives 1200 | PASS | Envelope 1 attack: 900 ms to 1200 ms |
| Relative amounts: multiplier forms | "attack down by a quarter" from env1.attack 1000 gives 750 | PASS | Envelope 1 attack: 1000 ms to 750 ms |
| Relative amounts: multiplier forms | "make the lfo 1 rate twice as fast" from lfo1.sync 0, lfo1.rate 2 gives 4 | PASS | LFO 1 rate: 2 Hz to 4 Hz · LFO 1 is not modulating anything yet |
| Relative amounts: multiplier forms | "double the reverb" from reverb {"mix":0.3} gives 0.6 | PASS | Reverb mix: 0.3 to 0.6 |
| Relative amounts: multiplier forms | "halve the reverb" from reverb {"mix":0.3} gives 0.15 | PASS | Reverb mix: 0.3 to 0.15 |
| Relative amounts: multiplier forms | "pitch up by a third" from oscA.semi 0, oscB.on 0 gives 4 | PASS | Oscillator A semitones: 0 semitones to 4 semitones |
| Bare & add rack modules | covers all 16 rack module types | PASS | 16 types |
| Bare & add rack modules | "distortion" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add distortion" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "distort" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add distort" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "dist" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add dist" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "saturation" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add saturation" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "saturate" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add saturate" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "saturator" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add saturator" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "drive" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add drive" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "overdrive" -> distortion | PASS | Distortion added, overdrive |
| Bare & add rack modules | "add overdrive" -> distortion | PASS | Distortion added, overdrive |
| Bare & add rack modules | "fuzz" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add fuzz" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "crunch" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add crunch" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "grit" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add grit" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "dirt" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "add dirt" -> distortion | PASS | Distortion added |
| Bare & add rack modules | "bitcrush" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "add bitcrush" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "bitcrusher" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "add bitcrusher" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "crush" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "add crush" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "decimate" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "add decimate" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "lofi" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "add lofi" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "lo-fi" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "add lo-fi" -> distortion | PASS | Distortion added, downsample (bitcrush) |
| Bare & add rack modules | "wavefold" -> distortion | PASS | Distortion added, sine fold |
| Bare & add rack modules | "add wavefold" -> distortion | PASS | Distortion added, sine fold |
| Bare & add rack modules | "wavefolder" -> distortion | PASS | Distortion added, sine fold |
| Bare & add rack modules | "add wavefolder" -> distortion | PASS | Distortion added, sine fold |
| Bare & add rack modules | "hard clip" -> distortion | PASS | Distortion added, hard clip |
| Bare & add rack modules | "add hard clip" -> distortion | PASS | Distortion added, hard clip |
| Bare & add rack modules | "soft clip" -> distortion | PASS | Distortion added, soft clip |
| Bare & add rack modules | "add soft clip" -> distortion | PASS | Distortion added, soft clip |
| Bare & add rack modules | "clipper" -> distortion | PASS | Distortion added, soft clip |
| Bare & add rack modules | "add clipper" -> distortion | PASS | Distortion added, soft clip |
| Bare & add rack modules | "tube distortion" -> distortion | PASS | Distortion added, tube |
| Bare & add rack modules | "add tube distortion" -> distortion | PASS | Distortion added, tube |
| Bare & add rack modules | repeat bare "distortion" when distortion is already in rack | PASS | Distortion drive: 0.35 to 0.5 |
| Bare & add rack modules | "filter fx" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "add filter fx" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "filter effect" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "add filter effect" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "fx filter" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "add fx filter" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "filter module" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "add filter module" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "rack filter" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | "add rack filter" -> filter | PASS | Filter FX cutoff: 632 Hz to 1004 Hz |
| Bare & add rack modules | repeat bare "filter fx" when filter is already in rack | PASS | Filter FX cutoff: 1004 Hz to 1594 Hz |
| Bare & add rack modules | "hyper" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add hyper" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "hyper/dimension" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add hyper/dimension" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "dimension" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add dimension" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "hyper dimension" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add hyper dimension" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "widener" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add widener" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "stereo widener" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add stereo widener" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "dimension expander" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add dimension expander" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "super saw" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add super saw" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "supersaw" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add supersaw" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "thicken" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | "add thicken" -> hyper | PASS | Hyper/Dimension dimMix: 0 to 0.15 |
| Bare & add rack modules | repeat bare "hyper" when hyper is already in rack | PASS | Hyper/Dimension dimMix: 0.15 to 0.3 |
| Bare & add rack modules | "delay" -> delay | PASS | Delay added |
| Bare & add rack modules | "add delay" -> delay | PASS | Delay added |
| Bare & add rack modules | "echo" -> delay | PASS | Delay added |
| Bare & add rack modules | "add echo" -> delay | PASS | Delay added |
| Bare & add rack modules | "ping pong" -> delay | PASS | Delay added, ping pong |
| Bare & add rack modules | "add ping pong" -> delay | PASS | Delay added, ping pong |
| Bare & add rack modules | "pingpong" -> delay | PASS | Delay added, ping pong |
| Bare & add rack modules | "add pingpong" -> delay | PASS | Delay added, ping pong |
| Bare & add rack modules | "slapback" -> delay | PASS | Delay added |
| Bare & add rack modules | "add slapback" -> delay | PASS | Delay added |
| Bare & add rack modules | "ping pong delay" -> delay | PASS | Delay added, ping pong |
| Bare & add rack modules | "add ping pong delay" -> delay | PASS | Delay added, ping pong |
| Bare & add rack modules | "slapback delay" -> delay | PASS | Delay added |
| Bare & add rack modules | "add slapback delay" -> delay | PASS | Delay added |
| Bare & add rack modules | repeat bare "delay" when delay is already in rack | PASS | Delay mix: 0.3 to 0.45 |
| Bare & add rack modules | "reverb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add reverb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "verb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add verb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "room" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add room" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "hall" -> reverb | PASS | Reverb mode: plate to hall · Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add hall" -> reverb | PASS | Reverb mode: plate to hall · Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "plate" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add plate" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "space" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add space" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "ambience" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add ambience" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "wash" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add wash" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "plate reverb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add plate reverb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "hall reverb" -> reverb | PASS | Reverb mode: plate to hall · Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add hall reverb" -> reverb | PASS | Reverb mode: plate to hall · Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "room reverb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | "add room reverb" -> reverb | PASS | Reverb mix: 0 to 0.15 |
| Bare & add rack modules | repeat bare "reverb" when reverb is already in rack | PASS | Reverb mix: 0.15 to 0.3 |
| Bare & add rack modules | "compressor" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "add compressor" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "compression" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "add compression" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "compress" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "add compress" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "comp" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "add comp" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "ott" -> compressor | PASS | Compressor added, multiband on |
| Bare & add rack modules | "add ott" -> compressor | PASS | Compressor added, multiband on |
| Bare & add rack modules | "multiband" -> compressor | PASS | Compressor added, multiband on |
| Bare & add rack modules | "add multiband" -> compressor | PASS | Compressor added, multiband on |
| Bare & add rack modules | "multiband compressor" -> compressor | PASS | Compressor added, multiband on |
| Bare & add rack modules | "add multiband compressor" -> compressor | PASS | Compressor added, multiband on |
| Bare & add rack modules | "squash" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "add squash" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "glue" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "add glue" -> compressor | PASS | Compressor added |
| Bare & add rack modules | "limiter" -> compressor | PASS | Compressor added, ratio 20 |
| Bare & add rack modules | "add limiter" -> compressor | PASS | Compressor added, ratio 20 |
| Bare & add rack modules | repeat bare "compressor" when compressor is already in rack | PASS | Compressor threshold: -18 dB to -21 dB |
| Bare & add rack modules | "eq" -> eq | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| Bare & add rack modules | "add eq" -> eq | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| Bare & add rack modules | "equalizer" -> eq | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| Bare & add rack modules | "add equalizer" -> eq | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| Bare & add rack modules | "equaliser" -> eq | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| Bare & add rack modules | "add equaliser" -> eq | PASS | Equalizer added · The Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut |
| Bare & add rack modules | repeat bare "eq" when eq is already in rack | PASS | Equalizer is already in the rack |
| Bare & add rack modules | "utility" -> utility | PASS | Utility added |
| Bare & add rack modules | "add utility" -> utility | PASS | Utility added |
| Bare & add rack modules | "mono bass" -> utility | PASS | Utility added |
| Bare & add rack modules | "add mono bass" -> utility | PASS | Utility added |
| Bare & add rack modules | "bass mono" -> utility | PASS | Utility added |
| Bare & add rack modules | "add bass mono" -> utility | PASS | Utility added |
| Bare & add rack modules | "polarity" -> utility | PASS | Utility added |
| Bare & add rack modules | "add polarity" -> utility | PASS | Utility added |
| Bare & add rack modules | "invert" -> utility | PASS | Utility added |
| Bare & add rack modules | "add invert" -> utility | PASS | Utility added |
| Bare & add rack modules | repeat bare "utility" when utility is already in rack | PASS | Utility is already in the rack |
| Bare & add rack modules | "chorus" -> chorus | PASS | Chorus added |
| Bare & add rack modules | "add chorus" -> chorus | PASS | Chorus added |
| Bare & add rack modules | "ensemble" -> chorus | PASS | Chorus added |
| Bare & add rack modules | "add ensemble" -> chorus | PASS | Chorus added |
| Bare & add rack modules | repeat bare "chorus" when chorus is already in rack | PASS | Chorus mix: 0.5 to 0.65 |
| Bare & add rack modules | "phaser" -> phaser | PASS | Phaser added |
| Bare & add rack modules | "add phaser" -> phaser | PASS | Phaser added |
| Bare & add rack modules | "phase shifter" -> phaser | PASS | Phaser added |
| Bare & add rack modules | "add phase shifter" -> phaser | PASS | Phaser added |
| Bare & add rack modules | repeat bare "phaser" when phaser is already in rack | PASS | Phaser mix: 0.5 to 0.65 |
| Bare & add rack modules | "flanger" -> flanger | PASS | Flanger added |
| Bare & add rack modules | "add flanger" -> flanger | PASS | Flanger added |
| Bare & add rack modules | "flange" -> flanger | PASS | Flanger added |
| Bare & add rack modules | "add flange" -> flanger | PASS | Flanger added |
| Bare & add rack modules | "flanging" -> flanger | PASS | Flanger added |
| Bare & add rack modules | "add flanging" -> flanger | PASS | Flanger added |
| Bare & add rack modules | repeat bare "flanger" when flanger is already in rack | PASS | Flanger mix: 0.5 to 0.65 |
| Bare & add rack modules | "bode" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add bode" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "bode frequency shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add bode frequency shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "bode shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add bode shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "frequency shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add frequency shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "freq shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add freq shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "freq shift" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add freq shift" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | "add shifter" -> bode | PASS | Bode frequency shifter added |
| Bare & add rack modules | repeat bare "bode" when bode is already in rack | PASS | Bode frequency shifter mix: 0.5 to 0.65 |
| Bare & add rack modules | "convolve" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add convolve" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "convolver" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add convolver" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "convolution" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add convolution" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "convolution reverb" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add convolution reverb" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "ir reverb" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add ir reverb" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "spring reverb" -> convolve | PASS | Convolve added, ir spring_tank |
| Bare & add rack modules | "add spring reverb" -> convolve | PASS | Convolve added, ir spring_tank |
| Bare & add rack modules | "impulse" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add impulse" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "ir" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "add ir" -> convolve | PASS | Convolve added |
| Bare & add rack modules | "cabinet" -> convolve | PASS | Convolve added, ir analog_cab |
| Bare & add rack modules | "add cabinet" -> convolve | PASS | Convolve added, ir analog_cab |
| Bare & add rack modules | "cab" -> convolve | PASS | Convolve added, ir analog_cab |
| Bare & add rack modules | "add cab" -> convolve | PASS | Convolve added, ir analog_cab |
| Bare & add rack modules | "cab sim" -> convolve | PASS | Convolve added, ir analog_cab |
| Bare & add rack modules | "add cab sim" -> convolve | PASS | Convolve added, ir analog_cab |
| Bare & add rack modules | repeat bare "convolve" when convolve is already in rack | PASS | Convolve mix: 0.3 to 0.45 |
| Bare & add rack modules | "splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "splitter l/h" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add splitter l/h" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "2 band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add 2 band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "two band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add two band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "2-band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add 2-band splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "low high splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add low high splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "low/high splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add low/high splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "l/h splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add l/h splitter" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "2 band split" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add 2 band split" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "low high split" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add low high split" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "split lows highs" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | "add split lows highs" -> splitter_lh | PASS | Splitter L/H added |
| Bare & add rack modules | repeat bare "splitter" when splitter_lh is already in rack | PASS | Splitter L/H is already in the rack |
| Bare & add rack modules | "splitter l/m/h" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add splitter l/m/h" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "3 band splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add 3 band splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "three band splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add three band splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "3-band splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add 3-band splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "3 band split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add 3 band split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "three band split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add three band split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "low mid high splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add low mid high splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "l/m/h splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add l/m/h splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "multiband splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add multiband splitter" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "multiband split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add multiband split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "low mid high split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | "add low mid high split" -> splitter_lmh | PASS | Splitter L/M/H added |
| Bare & add rack modules | repeat bare "splitter l/m/h" when splitter_lmh is already in rack | PASS | Splitter L/M/H is already in the rack |
| Bare & add rack modules | "splitter m/s" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add splitter m/s" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "mid side splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add mid side splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "mid-side splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add mid-side splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "mid/side splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add mid/side splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "m/s splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add m/s splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "ms splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add ms splitter" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "ms split" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add ms split" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "mid side split" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add mid side split" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "m/s split" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add m/s split" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "mid side" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | "add mid side" -> splitter_ms | PASS | Splitter M/S added |
| Bare & add rack modules | repeat bare "splitter m/s" when splitter_ms is already in rack | PASS | Splitter M/S is already in the rack |
| Bare & add filter forms | "filter" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add filter" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "low pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add low pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "low-pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add low-pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB low pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "high pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB high pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add high pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB high pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "high-pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB high pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add high-pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a 12 dB high pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "band pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a band pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add band pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a band pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "band-pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a band pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |
| Bare & add filter forms | "add band-pass" switches Filter 1 on and feeds it (or asks) | PASS | Filter 1 on as a band pass · Oscillator A into Filter 1 · Oscillator B into Filter 1 |

**809 passed, 0 failed.**
