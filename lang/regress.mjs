// Regression corpus for the language layer, run through lang/session.mjs (the code the plugin runs).
// The first conversation is the author's live session of 2026-11-03 replayed sentence by sentence from
// ~/Library/Logs/EVO/page.log; the expectations are what the author meant.
//
//   node lang/regress.mjs            run everything, print the table, write lang/REGRESS-RESULTS.md
//   node lang/regress.mjs --verbose  also print every echo line

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSession, say, sayAsync, applyDirect, applyConsoleEdit, exportSession, importSession } from './session.mjs';
import { getPath, findSlot, builtChoices, engineValue, engineRack } from './validate.mjs';
import { schemaDigest } from './tier2-gemini.mjs';
import { initFreshPatch } from './fresh.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, 'schema', 'params.json'), 'utf8'));
const verbose = process.argv.includes('--verbose');

const P = (s, id) => getPath(s.patch, id);
const slot = (s, type) => { const k = findSlot(s.patch, type); return k ? s.patch.fx[k.split('[')[0].split('.')[1]][Number(/\[(\d+)\]/.exec(k)[1])] : null; };
const row = (s, src, tgt) => s.patch.matrix.find((r) => (src ? r.source === src : /^lfo/.test(r.source)) && r.target === tgt) ?? null;
const between = (x, a, b) => typeof x === 'number' && x >= a && x <= b;
const clean = (r) => r.unparsed.length === 0 && r.rejected.length === 0;
const slotId = (s, type, key) => { const k = findSlot(s.patch, type); return k ? `${k}.${key}` : null; };
const macroRows = (s, n) => s.patch.matrix.filter((x) => x.source === `macro${n}` || x.aux === `macro${n}`);
const pagePatch = (s) => { s.patch.oscB.wavetable = 'fm_bell'; s.patch.oscB.wtPos = 0.4; s.patch.oscB.level = 0.4; }; // what the page starts from

const conversations = [
  { name: 'Live session, 2026-11-03 (page.log 03:02 to 03:07)', setup: pagePatch, turns: [
    ['add distortion', (s, r) => [['distortion inserted', !!slot(s, 'distortion')], ['clean', clean(r)]]],
    ['add a low-pass filter', (s, r) => [['filter 1 on as lp_12', P(s, 'filter1.on') === 1 && P(s, 'filter1.type') === 'lp_12'], ['A and B routed to filter 1', P(s, 'oscA.route') === 'filter1' && P(s, 'oscB.route') === 'filter1'], ['clean', clean(r)]]],
    ['FM from B', (s) => [['A warp 1 is FM from B at 0.3', P(s, 'oscA.warp1.mode') === 'fm' && P(s, 'oscA.warp1.source') === 'oscB' && P(s, 'oscA.warp1.amount') === 0.3]]],
    ['change the saw wave', (s, r) => [['asks to what', r.kind === 'ask' && /to what/.test(r.echo)], ['nothing changed', r.accepted.length === 0]]],
    ['change the saw to a square', (s) => [['A on the square frame', P(s, 'oscA.wtPos') === 1]]],
    ['up 7 semitones', (s) => [['A and B at +7', P(s, 'oscA.semi') === 7 && P(s, 'oscB.semi') === 7]]],
    ['warmer', (s) => [['cutoff down from 2 kHz', P(s, 'filter1.cutoff') < 2000]]],
    ['put a plate reverb on it, 30 percent', (s) => [['plate reverb at 30 percent', slot(s, 'reverb')?.params.mode === 'plate' && slot(s, 'reverb')?.params.mix === 0.3]]],
    ['undo', (s) => [['reverb gone', !slot(s, 'reverb')]]],
    // From here on, the author's own dictated sentences.
    ['Add tube distortion', (s) => [['drive up from 0.35, still one distortion', slot(s, 'distortion')?.params.drive > 0.4 && s.patch.fx.main.filter((x) => x.type === 'distortion').length === 1]]],
    ['increase attack', (s) => [['attack audibly longer, not a jump (15 to 60 ms)', between(P(s, 'env1.attack'), 15, 60)]]],
    ['add reverb', (s) => [['reverb in the rack', !!slot(s, 'reverb')]]],
    ['Add a multi-band compressor.', (s, r) => [['compressor in multiband mode', slot(s, 'compressor')?.params.multiband === 1], ['clean', clean(r)]]],
    ['Less', (s, r) => [['less compression: threshold up from -18 dB', slot(s, 'compressor')?.params.threshold > -18], ['said something', r.echo.length > 0 && r.kind === 'applied']]],
    ['Take it down two semitones.', (s) => [['A and B at +5 (down 2, not 4)', P(s, 'oscA.semi') === 5 && P(s, 'oscB.semi') === 5]]],
    ['Now add a low-pass filter with an LFO, giving it a lot of movement.', (s, r) => [['no second filter', P(s, 'filter2.on') === 0], ['an LFO on filter 1 cutoff, a lot (0.35+)', (row(s, null, 'filter1.cutoff')?.amount ?? 0) >= 0.35], ['says filter 1 is already a low pass', /already a low pass/.test(r.echo)], ['nothing dropped', r.unparsed.length === 0]]],
    ['Turn the decay all the way down and put it to 1/16 notes.', (s, r) => [['decay all the way down', P(s, 'env1.decay') === 0], ['asks which 1/16 is meant', r.asks.length === 1 && /1\/16/.test(r.asks[0])], ['notes that sustain hides the decay', /sustain is at 100 percent/.test(r.echo)]]],
    ['the LFO', (s) => [['LFO 1 synced at 1/16', P(s, 'lfo1.division') === '1/16' && P(s, 'lfo1.sync') === 1]]],
    ['more growl, FM from B, tighter', (s, r) => [['release tighter without clicking (100 to 250 ms)', between(P(s, 'env1.release'), 100, 250)], ['clean', clean(r)]]],
  ] },

  { name: 'pitch needs a number, and the answer completes it', turns: [
    ['pitch it up', (s, r) => [['asks how far', r.kind === 'ask' && /how much/.test(r.echo)], ['nothing moved', P(s, 'oscA.semi') === 0]]],
    ['two', (s) => [['A and B up 2', P(s, 'oscA.semi') === 2 && P(s, 'oscB.semi') === 2]]],
    ['B up a fifth', (s) => [['B at +9', P(s, 'oscB.semi') === 9]]],
    ['A down an octave', (s) => [['A octave -1, semitones untouched', P(s, 'oscA.oct') === -1 && P(s, 'oscA.semi') === 2]]],
  ] },

  { name: 'a percentage on a dB or synced control asks, and the answer lands', turns: [
    ['add eq', () => [['ok', true]]],
    ['increase the eq lows by 50 percent', (s, r) => [['asks for dB', r.kind === 'ask' && /Up by how many dB\?$/.test(r.echo)], ['nothing moved', slot(s, 'eq')?.params.g1 === 0]]],
    ['3', (s, r) => [['the answer raises the lows 3 dB', slot(s, 'eq')?.params.g1 === 3], ['clean', clean(r)]]],
    ['double the eq lows', (s, r) => [['asks up or down', r.kind === 'ask' && /Up or down, and by how many dB\?$/.test(r.echo)]]],
    ['down 2', (s, r) => [['the answer lowers the lows 2 dB', slot(s, 'eq')?.params.g1 === 1], ['clean', clean(r)]]],
    ['increase the lfo 1 rate by 50 percent', (s, r) => [['LFO 1 is synced, so it asks in note values', r.kind === 'ask' && /LFO 1 division moves in note values and is at 1\/4/.test(r.echo)], ['the free rate is untouched', P(s, 'lfo1.rate') === 2]]],
    ['faster', (s) => [['one step faster: 1/8', P(s, 'lfo1.division') === '1/8']]],
  ] },

  { name: 'movement and note values', turns: [
    ['wobble the filter at 1/8', (s, r) => [['filter 1 switched on and fed', P(s, 'filter1.on') === 1 && P(s, 'oscA.route') === 'filter1'], ['LFO 1 on the cutoff', !!row(s, 'lfo1', 'filter1.cutoff')], ['LFO 1 at 1/8', P(s, 'lfo1.division') === '1/8'], ['clean', clean(r)]]],
    ['faster', (s) => [['LFO 1 at 1/16', P(s, 'lfo1.division') === '1/16']]],
    ['less wobble', (s) => [['wobble depth down from 0.25', row(s, 'lfo1', 'filter1.cutoff')?.amount < 0.25]]],
    ['a bit more', (s) => [['depth back up a little', between(row(s, 'lfo1', 'filter1.cutoff')?.amount, 0.19, 0.21)]]],
    ['lfo 2 to eighth note triplets', (s, r) => [['LFO 2 at 1/8T', P(s, 'lfo2.division') === '1/8T'], ['notes LFO 2 moves nothing yet', /LFO 2 is not modulating anything/.test(r.echo)]]],
    ['add a dotted eighth delay', (s) => [['delay synced at 1/8D both sides', slot(s, 'delay')?.params.divL === '1/8D' && slot(s, 'delay')?.params.divR === '1/8D']]],
    ['release to a quarter note', (s, r) => [['release 500 ms at 120 BPM', P(s, 'env1.release') === 500], ['says the conversion', /500 ms/.test(r.echo)]]],
  ] },

  { name: 'steps, extremes and "it"', turns: [
    ['attack to 50 ms', (s) => [['attack 50', P(s, 'env1.attack') === 50]]],
    ['shorter release', (s) => [['release 300 to about 167', between(P(s, 'env1.release'), 160, 172)]]],
    ['too much', (s) => [['half the step back (about 224)', between(P(s, 'env1.release'), 215, 235)]]],
    ['slow attack, long release', (s) => [['attack at least 150 ms', P(s, 'env1.attack') >= 150], ['release about tripled', P(s, 'env1.release') > 600]]],
    ['add a low-pass filter', () => [['ok', true]]],
    ['close the filter', (s) => [['cutoff down 2/3 octave (about 1260)', between(P(s, 'filter1.cutoff'), 1200, 1320)]]],
    ['open the filter all the way', (s) => [['cutoff at 20 kHz', P(s, 'filter1.cutoff') === 20000]]],
    ['turn the sub up', (s) => [['sub +3 dB (0.7 to about 0.99)', between(P(s, 'sub.level'), 0.95, 1)]]],
    ['turn it down', (s) => [['the sub again, back down', between(P(s, 'sub.level'), 0.68, 0.72)]]],
  ] },

  { name: 'honesty: what the engine does not render is refused, never echoed as done', turns: [
    ['turn on clip', (s, r) => [['clip stays off', P(s, 'clip.on') === 0], ['says not built', /not built yet/.test(r.echo)]]],
    ['osc A mode granular', (s, r) => [['osc A stays wavetable', P(s, 'oscA.mode') === 'wavetable'], ['says not built', /not built yet/.test(r.echo)]]],
    ['filter 1 type pz svf', (s, r) => [['filter 1 stays lp_12', P(s, 'filter1.type') === 'lp_12'], ['says not built', /not built yet/.test(r.echo)]]],
    ['add a pz svf filter', (s, r) => [['filter 1 stays off', P(s, 'filter1.on') === 0], ['oscillators not rerouted to a refused filter (clause is all or nothing)', P(s, 'oscA.route') === 'direct' && P(s, 'oscB.route') === 'direct'], ['says not built', /not built yet/.test(r.echo)]]],
    ['make it sit better in the mix', (s, r) => [['nothing guessed', r.accepted.length === 0], ['reported for the model', r.unparsed.length === 1]]],
    ['Less', (s, r) => [['asks less of what (nothing touched yet)', r.kind === 'ask' && /Less of what/.test(r.echo)]]],
    ['add distortion', (s) => [['distortion in', !!slot(s, 'distortion')]]],
    ['start over', (s, r) => [['back to the initial patch', s.patch.fx.main.length === 0 && r.resync]]],
    ['undo', (s) => [['the distortion is back', !!slot(s, 'distortion')]]],
  ] },

  { name: 'newly built analog and wavetable features', setup: pagePatch, turns: [
    ['add a chorus', (s, r) => [['chorus inserted', !!slot(s, 'chorus')], ['clean', clean(r)]]],
    ['FM B from A', (s, r) => [['B warp 1 is FM from A at 0.3', P(s, 'oscB.warp1.mode') === 'fm' && P(s, 'oscB.warp1.source') === 'oscA' && P(s, 'oscB.warp1.amount') === 0.3], ['clean', clean(r)]]],
    ['add a comb filter', (s, r) => [['filter 1 on as comb', P(s, 'filter1.on') === 1 && P(s, 'filter1.type') === 'comb'], ['A and B routed to filter 1', P(s, 'oscA.route') === 'filter1' && P(s, 'oscB.route') === 'filter1'], ['clean', clean(r)]]],
    ['add an acid ladder', (s, r) => [['filter 2 on as acid_ladder', P(s, 'filter2.on') === 1 && P(s, 'filter2.type') === 'acid_ladder'], ['clean', clean(r)]]],
    ['more analog', (s, r) => [['analog drift and warmth up, envCurve 0.85, ladder', P(s, 'analog.drift') > 0.15 && P(s, 'analog.warmth') > 0.25 && P(s, 'analog.envCurve') === 0.85 && P(s, 'filter1.type') === 'ladder'], ['clean', clean(r)]]],
    ['vintage', (s, r) => [['vintage raises drift/warmth and sets ladder_dirty + tube dist', P(s, 'analog.drift') > 0.45 && P(s, 'analog.warmth') > 0.55 && P(s, 'filter1.type') === 'ladder_dirty' && !!slot(s, 'distortion')], ['clean', clean(r)]]],
    ['add analog drift', (s, r) => [['drift nudged up', P(s, 'analog.drift') > 0.7], ['clean', clean(r)]]],
    ['more analog warmth', (s, r) => [['warmth nudged up', P(s, 'analog.warmth') > 0.8], ['clean', clean(r)]]],
    ['analog drift to 50 percent', (s, r) => [['drift set to 0.5', P(s, 'analog.drift') === 0.5], ['clean', clean(r)]]],
    ['add a bode shifter', (s, r) => [['bode inserted', !!slot(s, 'bode')], ['clean', clean(r)]]],
    ['add frequency shifter', (s, r) => [['still one bode, mix nudged up', s.patch.fx.main.filter((x) => x.type === 'bode').length === 1 && slot(s, 'bode')?.params.mix > 0.5], ['clean', clean(r)]]],
    ['add a convolver', (s, r) => [['convolve inserted', !!slot(s, 'convolve')], ['clean', clean(r)]]],
    ['add a phaser', (s, r) => [['phaser inserted', !!slot(s, 'phaser')], ['clean', clean(r)]]],
    ['add a flanger', (s, r) => [['flanger inserted', !!slot(s, 'flanger')], ['clean', clean(r)]]],
    ['add a splitter', (s, r) => [['splitter_lh inserted', !!slot(s, 'splitter_lh')], ['clean', clean(r)]]],
    ['add a mid side splitter', (s, r) => [['splitter_ms inserted', !!slot(s, 'splitter_ms')], ['clean', clean(r)]]],
    ['add a 3 band splitter', (s, r) => [['splitter_lmh inserted', !!slot(s, 'splitter_lmh')], ['clean', clean(r)]]],
    ['add reverb on bus 1', (s, r) => [['reverb inserted on bus1', s.patch.fx.bus1.some((x) => x.type === 'reverb')], ['clean', clean(r)]]],
    ['add distortion on bus 2', (s, r) => [['distortion inserted on bus2', s.patch.fx.bus2.some((x) => x.type === 'distortion')], ['clean', clean(r)]]],
    ['route filter 1 to bus 1', (s, r) => [['filter 1 routed to bus1', P(s, 'mix.filter1.route') === 'bus1'], ['clean', clean(r)]]],
    ['route filter 2 to bus 2', (s, r) => [['filter 2 routed to bus2', P(s, 'mix.filter2.route') === 'bus2'], ['clean', clean(r)]]],
    ['turn on osc C', (s, r) => [['osc C enabled', P(s, 'oscC.on') === 1], ['clean', clean(r)]]],
    ['turn on the arp', (s, r) => [['arp enabled', P(s, 'arp.on') === 1], ['clean', clean(r)]]],
    ['arpeggiator at 1/16', (s, r) => [['arp division 1/16', P(s, 'arp.division') === '1/16'], ['clean', clean(r)]]],
    ['quantize to F minor', (s, r) => [['key F and scale minor', P(s, 'kb.key') === 'F' && P(s, 'kb.scale') === 'minor'], ['clean', clean(r)]]],
    ['key D, scale dorian', (s, r) => [['key D and scale dorian', P(s, 'kb.key') === 'D' && P(s, 'kb.scale') === 'dorian'], ['clean', clean(r)]]],
    ['key F, scale minor', (s, r) => [['key F and scale minor via comma clauses', P(s, 'kb.key') === 'F' && P(s, 'kb.scale') === 'minor'], ['clean', clean(r)]]],
    ['lfo 5 to filter 1 cutoff', (s, r) => [['lfo5 modulates filter1.cutoff', !!row(s, 'lfo5', 'filter1.cutoff')], ['clean', clean(r)]]],
    ['lfo 1 mode lorenz', (s, r) => [['lfo1 mode lorenz', P(s, 'lfo1.mode') === 'lorenz'], ['clean', clean(r)]]],
    ['lfo 1 shape drawn', (s, r) => [['lfo1 shape drawn', P(s, 'lfo1.shape') === 'drawn'], ['clean', clean(r)]]],
  ] },

  { name: 'newly built analog filter models and noise colours', turns: [
    ['add a dirty ladder', (s, r) => [['filter 1 on as ladder_dirty', P(s, 'filter1.on') === 1 && P(s, 'filter1.type') === 'ladder_dirty'], ['clean', clean(r)]]],
    ['add a cmos filter', (s, r) => [['filter 2 on as cmos', P(s, 'filter2.on') === 1 && P(s, 'filter2.type') === 'cmos'], ['clean', clean(r)]]],
    ['turn off filter 1, turn off filter 2', (s, r) => [['both filters off', P(s, 'filter1.on') === 0 && P(s, 'filter2.on') === 0], ['clean', clean(r)]]],
    ['add a diffusor', (s, r) => [['filter 1 on as diffusor', P(s, 'filter1.on') === 1 && P(s, 'filter1.type') === 'diffusor'], ['clean', clean(r)]]],
    ['add a dj filter', (s, r) => [['filter 2 on as dj_mixer', P(s, 'filter2.on') === 1 && P(s, 'filter2.type') === 'dj_mixer'], ['clean', clean(r)]]],
    ['pink noise', (s, r) => [['noise on and pink', P(s, 'noise.on') === 1 && P(s, 'noise.sample') === 'pink'], ['clean', clean(r)]]],
    ['brown noise', (s, r) => [['noise sample brown', P(s, 'noise.sample') === 'brown'], ['clean', clean(r)]]],
    ['geiger noise', (s, r) => [['noise sample geiger', P(s, 'noise.sample') === 'geiger'], ['clean', clean(r)]]],
  ] },
  { name: 'number words: hundreds, thousands, decimals, halves', turns: [
    ['set the cutoff to two thousand hertz', (s, r) => [['cutoff 2000 Hz', P(s, 'filter1.cutoff') === 2000], ['no refusal', r.rejected.length === 0]]],
    ['set the cutoff to one thousand five hundred hertz', (s) => [['cutoff 1500 Hz', P(s, 'filter1.cutoff') === 1500]]],
    ['cutoff to twelve hundred hz', (s) => [['cutoff 1200 Hz', P(s, 'filter1.cutoff') === 1200]]],
    ['cutoff to twenty five hundred', (s) => [['cutoff 2500 Hz', P(s, 'filter1.cutoff') === 2500]]],
    ['cutoff to one point five k', (s) => [['cutoff 1500 Hz', P(s, 'filter1.cutoff') === 1500]]],
    ['cutoff to 2k', (s) => [['cutoff 2000 Hz', P(s, 'filter1.cutoff') === 2000]]],
    ['set the attack to two hundred milliseconds', (s) => [['attack 200 ms', P(s, 'env1.attack') === 200]]],
    ['release to three hundred and fifty ms', (s) => [['release 350 ms', P(s, 'env1.release') === 350]]],
    ['attack to two and a half ms', (s) => [['attack 2.5 ms', P(s, 'env1.attack') === 2.5]]],
    ['decay to one point two seconds', (s) => [['decay 1200 ms', P(s, 'env1.decay') === 1200]]],
  ] },

  { name: 'known but unbuilt features answer "not built yet", and three audit sentences parse', setup: pagePatch, turns: [
    ['set oscillator A to granular', (s, r) => [['says not built', /not built yet/.test(r.echo)], ['not "Didn\'t catch"', r.unparsed.length === 0], ['A stays wavetable', P(s, 'oscA.mode') === 'wavetable']]],
    ['make oscillator B spectral', (s, r) => [['says not built', /not built yet/.test(r.echo)], ['not "Didn\'t catch"', r.unparsed.length === 0]]],
    ['set A to multisample', (s, r) => [['says not built', /not built yet/.test(r.echo)], ['not "Didn\'t catch"', r.unparsed.length === 0]]],
    ['pan the sub hard right', (s, r) => [['sub pan +1', P(s, 'sub.pan') === 1], ['clean', clean(r)]]],
    ['modulate lfo 1 rate with envelope 2', (s, r) => [['parsed', r.unparsed.length === 0], ['refused, naming both', s.patch.matrix.length === 0 && /Envelope 2 works per note/.test(r.echo) && /LFO 1 rate/.test(r.echo)]]],
    ['modulate filter 1 cutoff with envelope 2', (s, r) => [['envelope 2 on Filter 1 cutoff', !!row(s, 'env2', 'filter1.cutoff')], ['clean', clean(r)]]],
    ['add a convolver', () => [['ok', true]]],
    ['set the impulse to spring tank', (s, r) => [['convolve ir spring_tank', slot(s, 'convolve')?.params.ir === 'spring_tank'], ['clean', clean(r)]]],
  ] },

  { name: 'echo honesty: accepted but not heard because of the patch', setup: pagePatch, turns: [
    ['route osc A to filter 2', (s, r) => [['routed', P(s, 'oscA.route') === 'filter2'], ['says Filter 2 is off and passes it unfiltered', /Filter 2 is off, so Oscillator A passes through it unfiltered/.test(r.echo)]]],
    ['add a phaser on bus 1', (s, r) => [['phaser on bus1', s.patch.fx.bus1.some((x) => x.type === 'phaser')], ['says nothing reaches Bus 1', /Nothing is routed to Bus 1 yet, so the Phaser there is not heard/.test(r.echo)]]],
    ['add eq', (s, r) => [['EQ in', !!slot(s, 'eq')], ['says its gains are at 0 dB', /Equalizer gains are at 0 dB, so it changes nothing until a band is raised or cut/.test(r.echo)]]],
    ['eq lows to 6 db', (s, r) => [['no 0 dB note once a band moves', !/gains are at 0 dB/.test(r.echo)]]],
    ['route filter 1 to bus 1', (s, r) => [['no bus note once Bus 1 is fed', !/Nothing is routed to Bus 1/.test(r.echo)]]],
  ] },

  { name: 'moves from the page default: the first word is heard, and the echo says what was switched on', setup: pagePatch, turns: [
    ['warmer', (s, r) => [['Filter 1 on and fed by A and B', P(s, 'filter1.on') === 1 && P(s, 'oscA.route') === 'filter1' && P(s, 'oscB.route') === 'filter1'], ['echo says Filter 1 went on and the oscillators were routed', /Filter 1 on: off to on/.test(r.echo) && /Oscillator A into Filter 1/.test(r.echo)], ['cutoff down', P(s, 'filter1.cutoff') < 2000]]],
    ['start over', () => [['ok', true]]],
    ['brighter', (s, r) => [['Filter 1 stays off', P(s, 'filter1.on') === 0], ['an EQ with its high gain up 3 dB', slot(s, 'eq')?.params.g2 === 3], ['echo names the EQ and its high gain', /Equalizer added, g2 3 dB/.test(r.echo) && !/Filter 1/.test(r.echo)]]],
    ['brighter', (s, r) => [['the same EQ, high gain up again to 6 dB', s.patch.fx.main.filter((x) => x.type === 'eq').length === 1 && slot(s, 'eq')?.params.g2 === 6], ['echo says the gain change', /Equalizer g2: 3 dB to 6 dB/.test(r.echo)]]],
    ['start over', () => [['ok', true]]],
    ['more growl', (s, r) => [['formant filter fed by the oscillators', P(s, 'filter1.type') === 'formant' && P(s, 'oscA.route') === 'filter1'], ['LFO 1 on the cutoff', !!row(s, 'lfo1', 'filter1.cutoff')], ['clean', clean(r)]]],
    ['start over', () => [['ok', true]]],
    ['vintage', (s, r) => [['subtle pink noise', P(s, 'noise.on') === 1 && P(s, 'noise.sample') === 'pink' && P(s, 'noise.level') <= 0.1], ['dirty ladder fed by the oscillators', P(s, 'filter1.type') === 'ladder_dirty' && P(s, 'oscB.route') === 'filter1'], ['clean', clean(r)]]],
    ['start over', () => [['ok', true]]],
    ['tighter', (s, r) => [['low-mid dip: an EQ at 300 Hz, down 3 dB', slot(s, 'eq')?.params.f1 === 300 && slot(s, 'eq')?.params.g1 === -3], ['clean', clean(r)]]],
    ['start over', () => [['ok', true]]],
    ['cleaner low end', (s, r) => [['oscillators high-passed through Filter 2 at 60 Hz', P(s, 'filter2.on') === 1 && P(s, 'filter2.type') === 'hp_12' && P(s, 'filter2.cutoff') === 60 && P(s, 'oscA.route') === 'filter2'], ['sub stays direct and sine', P(s, 'sub.directOut') === 1 && P(s, 'sub.shape') === 'sine'], ['no high-pass on the utility', slot(s, 'utility')?.params.hpf === 20], ['clean', clean(r)]]],
    ['start over', () => [['ok', true]]],
    ['turn on filter 2', () => [['ok', true]]],
    ['cleaner low end', (s, r) => [['Filter 2 in use: says the oscillators were not high-passed', /Filter 2 is in use, so the oscillators were not high-passed/.test(r.echo)], ['Filter 2 left as it was', P(s, 'filter2.type') === 'lp_12']]],
  ] },

  { name: 'voicing, macros, and expressive MIDI', turns: [
    ['make it mono', (s, r) => [['voice mode mono', P(s, 'voice.mode') === 'mono'], ['clean', clean(r)]]],
    ['glide to 120 ms', (s, r) => [['portamento 120 ms', P(s, 'voice.porta.time') === 120], ['clean', clean(r)]]],
    ['switch to legato', (s, r) => [['voice mode legato', P(s, 'voice.mode') === 'legato'], ['clean', clean(r)]]],
    ['map macro 1 to filter cutoff', (s, r) => [['macro 1 modulates filter1.cutoff', !!row(s, 'macro1', 'filter1.cutoff')], ['clean', clean(r)]]],
    ['set macro 1 to 50 percent', (s, r) => [['macro 1 at 0.5', P(s, 'macro1.value') === 0.5], ['clean', clean(r)]]],
    ['mod wheel to filter cutoff', (s, r) => [['modwheel modulates filter1.cutoff', !!row(s, 'modwheel', 'filter1.cutoff')], ['clean', clean(r)]]],
    ['aftertouch to filter cutoff', (s, r) => [['aftertouch modulates filter1.cutoff', !!row(s, 'aftertouch', 'filter1.cutoff')], ['clean', clean(r)]]],
    ['pitch bend to osc A coarse', (s, r) => [['pitchbend modulates oscA.coarse', !!row(s, 'pitchbend', 'oscA.coarse')], ['clean', clean(r)]]],
  ] },

  { name: 'macro sentences on the fresh patch', setup: (s) => { initFreshPatch(s.patch, schema); s.init = (p) => initFreshPatch(p, schema); }, turns: [
    ['macro 2 controls distortion drive', (s, r) => [['macro 2 moves the distortion drive', !!row(s, 'macro2', slotId(s, 'distortion', 'drive'))], ['the distortion went in at mix 0 and macro 2 brings it in', slot(s, 'distortion')?.params.mix === 0 && !!row(s, 'macro2', slotId(s, 'distortion', 'mix'))], ['its old job (resonance) is gone', macroRows(s, 2).length === 2], ['echo in parameter words', /Macro 2 moves Distortion drive by 50 percent/.test(r.echo) && /Distortion added, mix 0/.test(r.echo)], ['clean', clean(r)]]],
    ['put the wobble rate on macro 3', (s, r) => [['macro 3 moves LFO 1 rate', !!row(s, 'macro3', 'lfo1.rate')], ['never oscillator playback rate', !macroRows(s, 3).some((x) => /sample\.rate/.test(x.target))], ['its old job (drive) is gone', macroRows(s, 3).length === 1], ['clean', clean(r)]]],
    ['map macro 4 to reverb mix', (s, r) => [['macro 4 moves the existing reverb mix', !!row(s, 'macro4', slotId(s, 'reverb', 'mix')) && s.patch.fx.main.filter((x) => x.type === 'reverb').length === 1], ['only that row', macroRows(s, 4).length === 1], ['clean', clean(r)]]],
    ['macro 5 to resonance', (s, r) => [['macro 5 moves the filter in use (the FX filter) resonance', !!row(s, 'macro5', slotId(s, 'filter', 'res'))], ['clean', clean(r)]]],
    ['assign macro 1 to the cutoff by 30 percent', (s, r) => [['macro 1 on the FX filter cutoff at 30 percent', row(s, 'macro1', slotId(s, 'filter', 'cutoff'))?.amount === 0.3], ['clean', clean(r)]]],
    ['route macro 1 to the cutoff', (s, r) => [['macro 1 on the cutoff at 50 percent', row(s, 'macro1', slotId(s, 'filter', 'cutoff'))?.amount === 0.5], ['clean', clean(r)]]],
    ['macro 6 closes the filter', (s, r) => [['macro 6 moves the cutoff down', row(s, 'macro6', slotId(s, 'filter', 'cutoff'))?.amount < 0], ['clean', clean(r)]]],
    ['knob 7 to drive fully', (s, r) => [['knob means macro: macro 7 on the distortion drive at 100 percent', row(s, 'macro7', slotId(s, 'distortion', 'drive'))?.amount === 1], ['clean', clean(r)]]],
    ['strip three to reverb mix a little', (s, r) => [['strip and a number word: macro 3 on the reverb mix a little', between(row(s, 'macro3', slotId(s, 'reverb', 'mix'))?.amount, 0.1, 0.2)], ['clean', clean(r)]]],
    ['macro 1 to cutoff and macro 2 to drive', (s, r) => [['both land', !!row(s, 'macro1', slotId(s, 'filter', 'cutoff')) && !!row(s, 'macro2', slotId(s, 'distortion', 'drive'))], ['one undo step', r.kind === 'applied' && s.history.length === 10], ['the distortion sits at mix 0, so macro 2 still brings it in', !!row(s, 'macro2', slotId(s, 'distortion', 'mix'))], ['clean', clean(r)]]],
    ['undo', (s) => [['one undo takes the whole sentence back', s.history.length === 9]]],
    ['clear macro 3', (s, r) => [['macro 3 moves nothing', macroRows(s, 3).length === 0], ['says what it moved', /Macro 3 cleared/.test(r.echo)]]],
    ['macro 4 controls nothing', (s, r) => [['macro 4 moves nothing', macroRows(s, 4).length === 0], ['clean', clean(r)]]],
    ['macro 1 also moves resonance', (s, r) => [['macro 1 keeps the cutoff and adds resonance', !!row(s, 'macro1', slotId(s, 'filter', 'cutoff')) && !!row(s, 'macro1', slotId(s, 'filter', 'res'))], ['clean', clean(r)]]],
    ['call macro 1 Growl', (s, r) => [['macro 1 is named Growl', P(s, 'macro1.name') === 'Growl'], ['echo says so', /Macro 1 is now called Growl/.test(r.echo)]]],
    ['what does macro 1 do', (s, r) => [['answers from the patch', /Macro 1 \(Growl\) moves Filter FX cutoff by 50 percent and Filter FX res by 50 percent/.test(r.echo)], ['changes nothing, no undo step', r.accepted.length === 0 && s.history.length === 13]]],
    ['macro 2 to the filter type', (s, r) => [['refused in a plain sentence naming it', /Filter 1 type cannot be a macro destination/.test(r.echo)], ['macro 2 unchanged', macroRows(s, 2).length === 2]]],
    ['put the wobble amount on macro 8', (s, r) => [['macro 8 sets how far LFO 1 moves the cutoff', s.patch.matrix.some((x) => x.source === 'lfo1' && x.aux === 'macro8' && x.target === slotId(s, 'filter', 'cutoff'))], ['clean', clean(r)]]],
  ] },

  { name: 'the macro sentences that failed on 2026-12-05, from the fresh patch', setup: (s) => initFreshPatch(s.patch, schema), turns: [
    ['macro 2 controls distortion drive', (s, r) => [['macro 2 moves the distortion drive', !!row(s, 'macro2', slotId(s, 'distortion', 'drive'))], ['clean', clean(r)]]],
    ['macro 4 to reverb mix', (s, r) => [['macro 4 moves the reverb mix', !!row(s, 'macro4', slotId(s, 'reverb', 'mix'))], ['clean', clean(r)]]],
    ['put the wobble rate on macro 3', (s, r) => [['macro 3 moves LFO 1 rate, not a playback rate', !!row(s, 'macro3', 'lfo1.rate') && !/playback/i.test(r.echo)], ['clean', clean(r)]]],
    ['assign macro 1 to the cutoff', (s, r) => [['macro 1 moves the cutoff', !!row(s, 'macro1', slotId(s, 'filter', 'cutoff'))], ['clean', clean(r)]]],
    ['macro 2 to unison voices', (s, r) => [['refused, naming the control', /unison voices cannot be a macro destination/.test(r.echo)], ['macro 2 keeps its job', !!row(s, 'macro2', slotId(s, 'distortion', 'drive'))]]],
  ] },

  { name: 'macro names follow their jobs', setup: (s) => initFreshPatch(s.patch, schema), turns: [
    ['macro 2 controls distortion drive', (s) => [['macro 2 is named for its new job', P(s, 'macro2.name') === 'Distortion Drive']]],
    ['put the wobble rate on macro 3', (s) => [['macro 3 is named Wobble Rate', P(s, 'macro3.name') === 'Wobble Rate']]],
    ['add a delay, macro 6 controls the delay mix', (s, r) => [['a delay added earlier in the sentence is the one macro 6 moves', !!row(s, 'macro6', slotId(s, 'delay', 'mix')) && s.patch.fx.main.filter((x) => x.type === 'delay').length === 1], ['macro 6 is named Delay Mix', P(s, 'macro6.name') === 'Delay Mix'], ['clean', clean(r)]]],
    ['call macro 1 Growl', () => [['ok', true]]],
    ['macro 1 also moves resonance', (s) => [['"also" keeps the name the user gave', P(s, 'macro1.name') === 'Growl']]],
    ['clear macro 3', (s) => [['a cleared macro goes back to its number', P(s, 'macro3.name') === 'Macro 3']]],
  ] },

  { name: 'macro sentences that need a module the patch does not have', turns: [
    ['map macro 4 to reverb mix', (s, r) => [['a reverb went in at mix 0', slot(s, 'reverb')?.params.mix === 0], ['macro 4 moves its mix', !!row(s, 'macro4', slotId(s, 'reverb', 'mix'))], ['echo says the reverb was added', /Reverb added, mix 0/.test(r.echo)], ['clean', clean(r)]]],
    ['macro 2 controls distortion drive', (s, r) => [['a distortion went in at mix 0, brought in by macro 2', slot(s, 'distortion')?.params.mix === 0 && !!row(s, 'macro2', slotId(s, 'distortion', 'mix')) && !!row(s, 'macro2', slotId(s, 'distortion', 'drive'))], ['clean', clean(r)]]],
    ['route macro 1 to the cutoff', (s, r) => [['Filter 1 on as a DJ filter at its centre, fed by A and B', P(s, 'filter1.on') === 1 && P(s, 'filter1.type') === 'dj_mixer' && Math.abs(P(s, 'filter1.cutoff') - 632.456) < 0.01 && P(s, 'oscA.route') === 'filter1'], ['macro 1 moves Filter 1 cutoff', !!row(s, 'macro1', 'filter1.cutoff')], ['echo says the filter went on', /Filter 1 switched on as a DJ filter at its centre/.test(r.echo)], ['clean', clean(r)]]],
    ['put the wobble rate on macro 3', (s, r) => [['LFO 1 runs free at the rate it had synced (1/4 at 120 BPM is 2 Hz)', P(s, 'lfo1.sync') === 0 && P(s, 'lfo1.rate') === 2], ['macro 3 moves LFO 1 rate', !!row(s, 'macro3', 'lfo1.rate')], ['clean', clean(r)]]],
    ['wobble depth on macro 5', (s, r) => [['macro 5 sets how far LFO 1 moves Filter 1 cutoff', s.patch.matrix.some((x) => x.source === 'lfo1' && x.aux === 'macro5' && x.target === 'filter1.cutoff')], ['clean', clean(r)]]],
    ['macro five to resonance', (s, r) => [['a number word names the macro: macro 5 on Filter 1 resonance', !!row(s, 'macro5', 'filter1.res')], ['clean', clean(r)]]],
  ] },

  { name: 'first-time bare words on the fresh patch (2026-12-13 recording)', setup: (s) => { initFreshPatch(s.patch, schema); s.init = (p) => initFreshPatch(p, schema); }, turns: [
    ['distortion', (s, r) => [['distortion added', !!slot(s, 'distortion')], ['clean', clean(r)]]],
    ['wobble', (s, r) => [['LFO 2 modulates oscA.wtPos (or filter1.cutoff when Filter 1 is on)', !!row(s, 'lfo2', P(s, 'filter1.on') ? 'filter1.cutoff' : 'oscA.wtPos')], ['clean', clean(r)]]],
    ['add delay', (s, r) => [['delay added', !!slot(s, 'delay')], ['clean', clean(r)]]],
    ['reverb', (s, r) => [['existing fresh-patch reverb raised above mix 0 without duplicating slot', slot(s, 'reverb')?.params.mix > 0 && s.patch.fx.main.filter((x) => x.type === 'reverb').length === 1], ['clean', clean(r)]]],
  ] },
];

// The seed pills on the page: each must parse completely and validate completely.
const SEEDS = ['A wavetable to vocal, wider, heartbeat centred', 'more growl, FM from B, tighter', 'A wavetable to bell, FM from B, short decay, short release, put a plate reverb on it, 40 percent',
  'A wavetable to brass, set unison on A to 7 voices, add distortion, warmer, add hyper', 'add eq, eq lows to 12 db, add utility, turn on invert right', 'cleaner low end, heartbeat centred, add compressor, more ratio'];
for (const seed of SEEDS) conversations.push({ name: `seed pill: ${seed}`, setup: pagePatch, turns: [[seed, (s, r) => [['every clause parsed and validated', clean(r) && r.accepted.length > 0]]]] });

// Probe 3's twenty sentences, in order: no regressions.
const PROBE = ['add distortion', 'add a low-pass filter', 'FM from B', 'change the saw wave', 'up 7 semitones', 'B down an octave', 'change the saw to a square', 'a bit more drive', 'cutoff to 800 Hz', 'turn off the sub',
  'set unison on A to 7 voices', 'slow attack, long release', 'put a plate reverb on it, 30 percent', 'route osc A to filter 2', 'modulate the cutoff with LFO 1', 'more resonance on filter 1', 'warmer', 'undo'];
conversations.push({ name: 'probe 3 sentences 1 to 18 (19 and 20 are for the model)', setup: pagePatch, turns: PROBE.map((t) => [t, (s, r) => [[t === 'change the saw wave' ? 'asks' : 'parsed and validated', t === 'change the saw wave' ? r.kind === 'ask' : (t === 'undo' ? r.kind === 'undo' : clean(r) && r.accepted.length > 0)]]]) });

let pass = 0, fail = 0; const md = ['# Language regression results', '', `Run ${new Date().toISOString()} on node ${process.version}. Every sentence goes through lang/session.mjs, the same code the plugin page runs.`, ''];
for (const c of conversations) {
  const s = createSession(schema, { tempo: 120 }); c.setup?.(s);
  console.log(`\n## ${c.name}`); md.push(`## ${c.name}`, '', '| sentence | check | result | echo |', '|---|---|---|---|');
  for (const [text, expect] of c.turns) {
    const r = say(s, text);
    const checks = expect(s, r);
    for (const [label, ok] of checks) {
      ok ? ++pass : ++fail;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${text.padEnd(46).slice(0, 46)}  ${label}`);
      md.push(`| ${text} | ${label} | ${ok ? 'PASS' : '**FAIL**'} | ${r.echo.replace(/\|/g, '/')} |`);
    }
    if (verbose || checks.some(([, ok]) => !ok)) console.log(`      echo: ${r.echo}`);
  }
  md.push('');
}

// Programmatic seam checks: Tier 2 port, built-only schema digest, direct drag seam, session roundtrip.
{
  const extraChecks = [];
  const check = (section, label, ok, echo = '') => extraChecks.push({ section, label, ok: !!ok, echo });

  // 1. Built-only schemaDigest (ADR 0003)
  const digest = schemaDigest(schema);
  check('Tier 2 built-only digest', 'excludes still-unbuilt clip / oscA.mode / granular / pz_svf', !/\bclip\.on\b/.test(digest) && !/\boscA\.mode\b/.test(digest) && !/\bgranular\b/.test(digest) && !/\bpz_svf\b/.test(digest), 'checked digest');
  check('Tier 2 built-only digest', 'includes built voice.mode, macro1.value, distortion, modwheel', /\bvoice\.mode\b/.test(digest) && /\bmacro1\.value\b/.test(digest) && /^distortion:/m.test(digest) && /\bmodwheel\b/.test(digest), 'checked digest');
  check('Tier 2 built-only digest', 'includes newly built oscC, chorus, comb, bus1, lfo5, bode, convolve, analog.drift', /\boscC\.on\b/.test(digest) && /^chorus:/m.test(digest) && /\bcomb\b/.test(digest) && /\bbus1\b/.test(digest) && /\blfo5\b/.test(digest) && /^bode:/m.test(digest) && /^convolve:/m.test(digest) && /\banalog\.drift\b/.test(digest), 'checked digest');

  // 2. Tier 2 port via sayAsync with in-memory adapter
  const s2 = createSession(schema, { tempo: 120 });
  const fakeModel = async (unparsed) => {
    if (/sit better/.test(unparsed)) return { ops: [{ op: 'insert', module: 'eq', bus: 'main', with: { f1: 250, g1: -4 } }], say: 'Carved low-mid mud' };
    if (/shimmer/.test(unparsed)) return { ops: [{ op: 'set', target: 'oscA.mode', value: 'granular' }], say: 'Switched to granular' };
    return { ops: [], say: '' };
  };
  const rModel = await sayAsync(s2, 'make it sit better in the mix', { model: fakeModel });
  check('Tier 2 port (sayAsync)', 'routes unparsed clause to model and applies validated ops', rModel.accepted.length === 1 && !!slot(s2, 'eq') && /Carved low-mid mud/.test(rModel.echo), rModel.echo);
  const rRefused = await sayAsync(s2, 'dreamy shimmer cloud vibe', { model: fakeModel });
  check('Tier 2 port (sayAsync)', 'still rejects unbuilt ops returned by model', P(s2, 'oscA.mode') === 'wavetable' && /not built yet/.test(rRefused.echo), rRefused.echo);

  // 3. Direct gesture seam (applyDirect) goes through validator and pushes 1 undo step
  const s3 = createSession(schema, { tempo: 120 });
  const rDrag = applyDirect(s3, [
    { op: 'enable', target: 'filter1' },
    { op: 'set', target: 'filter1.cutoff', value: 900 },
  ], { label: 'Sculpted' });
  check('Direct gesture seam', 'applies validated ops with one undo step', rDrag.accepted.length === 2 && P(s3, 'filter1.cutoff') === 900 && s3.history.length === 1, rDrag.echo);
  say(s3, 'undo');
  check('Direct gesture seam', 'undo restores pre-gesture state', P(s3, 'filter1.on') === 0 && P(s3, 'filter1.cutoff') === 2000, 'undone');

  // 4. Session export/import preserves history and focus across editor reopen
  const s4 = createSession(schema, { tempo: 120 }); pagePatch(s4);
  say(s4, 'add distortion');
  say(s4, 'change the saw wave'); // sets pending question
  const snap = exportSession(s4);
  const s4b = createSession(schema, { tempo: 120 });
  importSession(s4b, snap);
  const rFollow = say(s4b, 'a square');
  check('Session persistence', 'restored session answers pending question and keeps undo history', P(s4b, 'oscA.wtPos') === 1 && !!slot(s4b, 'distortion') && s4b.history.length >= 2, rFollow.echo);

  // 5. A per-voice source cannot move a target the engine reads once for all voices.
  {
    const s5 = createSession(schema, { tempo: 120 });
    const r1 = applyDirect(s5, [{ op: 'modulate', source: 'env2', target: 'lfo1.rate', amount: 0.5 }]);
    check('Voice sources on global targets', 'envelope 2 on LFO 1 rate is refused, naming both', r1.accepted.length === 0 && s5.patch.matrix.length === 0 && /Envelope 2/.test(r1.rejected[0]?.reason ?? '') && /LFO 1 rate/.test(r1.rejected[0]?.reason ?? ''), r1.rejected[0]?.reason);
    const r2 = applyDirect(s5, [{ op: 'modulate', source: 'velocity', target: 'master.level', amount: 0.5 }]);
    check('Voice sources on global targets', 'velocity on master volume is refused', r2.accepted.length === 0 && /velocity/i.test(r2.rejected[0]?.reason ?? '') && /Master volume/i.test(r2.rejected[0]?.reason ?? ''), r2.rejected[0]?.reason);
    const r3 = applyDirect(s5, [{ op: 'modulate', source: 'velocity', target: 'filter1.cutoff', amount: 0.5 }]);
    check('Voice sources on global targets', 'velocity on Filter 1 cutoff (read per voice) is accepted', r3.accepted.length === 1 && !!row(s5, 'velocity', 'filter1.cutoff'), r3.echo);
    const r4 = applyDirect(s5, [{ op: 'modulate', source: 'lfo1', target: 'lfo2.rate', amount: 0.5 }]);
    check('Voice sources on global targets', 'LFO 1 on LFO 2 rate (both global) is accepted', r4.accepted.length === 1 && !!row(s5, 'lfo1', 'lfo2.rate'), r4.echo);
    const voiceSrc = schema.catalogs.modSourcesPerVoice ?? [];
    const globalOnly = schema.params.filter((q) => q.modTarget && !q.modPerVoice).map((q) => q.id);
    check('Voice sources on global targets', 'the schema names per-voice sources and global-only targets (generated, both lists non-empty)', voiceSrc.includes('env2') && voiceSrc.includes('velocity') && !voiceSrc.includes('lfo1') && globalOnly.includes('lfo1.rate') && globalOnly.includes('master.level') && !globalOnly.includes('filter1.cutoff'), `${voiceSrc.length} per-voice sources, ${globalOnly.length} global-only targets`);
  }

  // 6. The console's choice lists come from the schema's built values (the console calls builtChoices through the bridge).
  {
    const fxType = builtChoices(schema, schema.templates.filter.params.type);
    check('Console choice lists', 'FX filter type offers the built types and no pz_svf', !fxType.includes('pz_svf') && fxType.includes('ladder') && fxType.length === schema.templates.filter.params.type.builtValues.length, fxType.join(', '));
    const f1Type = builtChoices(schema, schema.params.find((q) => q.id === 'filter1.type'));
    check('Console choice lists', 'Filter 1 type offers the built types and no pz_svf', !f1Type.includes('pz_svf') && f1Type.includes('formant'), f1Type.join(', '));
    const ir = builtChoices(schema, schema.templates.convolve.params.ir);
    check('Console choice lists', 'convolve ir offers its four voicings', ir.length === 4 && ir.includes('spring_tank'), ir.join(', '));
  }

  // 7. Console edits cross the same validation as sentences (applyConsoleEdit), and the engine write is strict (engineValue).
  {
    const s7 = createSession(schema, { tempo: 120 });
    const before = JSON.stringify(s7.patch);
    const bad1 = applyConsoleEdit(s7, 'filter1.type', 'no_such_filter');
    check('Console write path', 'unknown filter type name is refused, patch and undo untouched', bad1.accepted.length === 0 && bad1.rejected.length === 1 && JSON.stringify(s7.patch) === before && s7.history.length === 0, bad1.echo);
    const bad2 = applyConsoleEdit(s7, 'oscA.level', 5);
    check('Console write path', 'oscA.level 5 (above its maximum of 1) is refused', bad2.accepted.length === 0 && P(s7, 'oscA.level') === 0.8 && s7.history.length === 0, bad2.echo);
    const str = applyConsoleEdit(s7, 'filter1.on', 'false');
    check('Console write path', 'the string "false" switches Filter 1 off, never on', P(s7, 'filter1.on') === 0, str.echo);
    const good = applyConsoleEdit(s7, 'filter1.cutoff', 900);
    check('Console write path', 'a valid edit lands with one undo step and its engine write', P(s7, 'filter1.cutoff') === 900 && s7.history.length === 1 && good.writes.length === 1 && good.writes[0].to === 900, good.echo);
    const live = applyConsoleEdit(s7, 'filter1.cutoff', 1200, { history: false });
    check('Console write path', 'a drag frame is validated without adding an undo step', P(s7, 'filter1.cutoff') === 1200 && s7.history.length === 1 && live.writes.length === 1, live.echo);
    const fxSet = applyConsoleEdit(s7, 'filter1.type', 'pz_svf');
    check('Console write path', 'an unbuilt value is refused the same way a sentence is', fxSet.accepted.length === 0 && /not built yet/.test(fxSet.echo), fxSet.echo);
    const d = (id) => schema.params.find((q) => q.id === id);
    check('Engine write is strict', 'unknown enum name sends nothing (null), not 0', engineValue(schema, d('filter1.type'), 'no_such_filter') === null, 'engineValue');
    check('Engine write is strict', 'out of range number sends nothing (null)', engineValue(schema, d('oscA.level'), 5) === null && engineValue(schema, d('oscA.level'), NaN) === null, 'engineValue');
    check('Engine write is strict', 'the string "false" sends 0, "true" sends 1', engineValue(schema, d('filter1.on'), 'false') === 0 && engineValue(schema, d('filter1.on'), 'true') === 1 && engineValue(schema, d('filter1.on'), 'maybe') === null, 'engineValue');
    check('Engine write is strict', 'a known enum name sends its index', engineValue(schema, d('filter1.type'), 'ladder') === schema.catalogs.filterTypes.findIndex((c) => c.id === 'ladder') && engineValue(schema, schema.templates.convolve.params.ir, 'spring_tank') === 2, 'engineValue');
  }

  // 8. Matrix rows into rack module parameters: the engine index, and rows that follow their module when slots move.
  {
    const s8 = createSession(schema, { tempo: 120 });
    applyDirect(s8, [{ op: 'insert', module: 'reverb', bus: 'main' }]);
    const r1 = applyDirect(s8, [{ op: 'modulate', source: 'macro4', target: 'fx.main[0].mix', amount: 0.4 }]);
    check('Rows into rack modules', 'macro 4 on the reverb mix is accepted as a row on fx.main[0].mix', r1.accepted.length === 1 && s8.patch.matrix[0]?.target === 'fx.main[0].mix', r1.echo);
    const fxTypes = Object.keys(schema.templates).filter((k) => schema.templates[k].kind !== 'matrix');
    const kMaxSlotParams = Math.max(...fxTypes.map((k) => Object.keys(schema.templates[k].params).length));
    const mixIndex = Object.keys(schema.templates.reverb.params).indexOf('mix');
    check('Rows into rack modules', 'the engine receives the slot parameter index (after the static parameters)', engineRack(schema, s8.patch).rows[0]?.target === schema.params.length + mixIndex, `target ${engineRack(schema, s8.patch).rows[0]?.target}`);
    applyDirect(s8, [{ op: 'insert', module: 'delay', bus: 'main', position: 'start' }]);
    check('Rows into rack modules', 'a module inserted before the reverb moves the row with it', s8.patch.matrix[0]?.target === 'fx.main[1].mix' && engineRack(schema, s8.patch).rows[0]?.target === schema.params.length + kMaxSlotParams + mixIndex, s8.patch.matrix[0]?.target);
    const r2 = applyDirect(s8, [{ op: 'modulate', source: 'env2', target: 'fx.main[1].mix', amount: 0.4 }]);
    check('Rows into rack modules', 'a per-note source into a rack module is refused', r2.accepted.length === 0 && /Envelope 2 works per note/.test(r2.echo), r2.echo);
    applyDirect(s8, [{ op: 'remove', module: 'reverb' }]);
    check('Rows into rack modules', 'removing the reverb removes the row that moved it', s8.patch.matrix.length === 0, JSON.stringify(s8.patch.matrix));
  }

  // 9. The fresh patch (a new instance, "start over") carries eight named macro assignments; a saved session does not.
  {
    const fresh = () => createSession(schema, { tempo: 120, init: (p) => initFreshPatch(p, schema) });
    const s9 = fresh();
    const names = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => P(s9, `macro${n}.name`));
    check('Fresh patch macros', 'the eight macros are named for their jobs', names.join(',') === 'Cutoff,Resonance,Drive,Wobble Rate,Wobble,Width,Space,Growl', names.join(', '));
    const used = (n) => s9.patch.matrix.some((r) => r.source === `macro${n}` || r.aux === `macro${n}`);
    check('Fresh patch macros', 'every macro moves something', [1, 2, 3, 4, 5, 6, 7, 8].every(used), `${s9.patch.matrix.length} rows`);
    check('Fresh patch macros', 'every row reaches the engine', engineRack(schema, s9.patch).rows.every((r) => r.target >= 0), 'engineRack');
    say(s9, 'add distortion'); say(s9, 'start over');
    check('Fresh patch macros', '"start over" gives the same fresh patch', JSON.stringify(s9.patch) === JSON.stringify(fresh().patch), 'start over');
    const saved = readFileSync(join(here, 'fixtures', 'session-before-default-macros.json'), 'utf8');
    const s9b = fresh(); importSession(s9b, saved);
    check('Fresh patch macros', 'a session saved before the default macros loads exactly as saved', JSON.stringify(s9b.patch) === JSON.stringify(JSON.parse(saved).patch) && s9b.patch.matrix.length === 1 && P(s9b, 'macro1.name') === 'Macro 1', `${s9b.patch.matrix.length} rows, macro 1 named ${P(s9b, 'macro1.name')}`);
  }

  // 10. Relative amounts. Each row starts a session at the named value, says one sentence, and expects the exact
  // resolved value (with an echo pattern) or one question that changes nothing.
  {
    const at = (values, rack = []) => Object.assign((s) => {
      for (const [type, params] of rack) applyDirect(s, [{ op: 'insert', module: type, bus: 'main', with: params }], { history: false });
      for (const [id, v] of Object.entries(values)) { const ks = id.split('.'); let o = s.patch; for (const k of ks.slice(0, -1)) o = o[k]; o[ks.at(-1)] = v; }
    }, { label: [...rack.map(([type, params]) => `${type} ${JSON.stringify(params)}`), ...Object.entries(values).map(([k, v]) => `${k} ${v}`)].join(', ') });
    const near = (x, y) => typeof x === 'number' && Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));
    // Three rows: "double <the X>", "halve <the X>", "<X> up by half"; an expected value is a number, [number, echo pattern] or { ask }.
    const multipliers = (section, start, theX, x, id, wants) => ['double ' + theX, 'halve ' + theX, x + ' up by half'].map((text, i) => {
      const w = wants[i]; return [section, start, text, id, Array.isArray(w) ? w[0] : w, Array.isArray(w) ? w[1] : null];
    });
    const CASES = [
      ['the owner\'s sentence, 2026-12-05', at({ 'env1.attack': 2777 }), 'Increase the attack by 50%', 'env1.attack', 4165.5, /Envelope 1 attack: 2777 ms to 4166 ms$/],
      // "by N percent" with a direction: in proportion on times, frequencies and rates, in hundredths on 0 to 1 amounts.
      ['time (ms)', at({ 'env1.attack': 1000 }), 'increase the attack by 50 percent', 'env1.attack', 1500, /1000 ms to 1500 ms$/],
      ['time (ms)', at({ 'env1.attack': 1000 }), 'decrease the attack by 25%', 'env1.attack', 750, /1000 ms to 750 ms$/],
      ['time (ms)', at({ 'env1.attack': 30000 }), 'increase the attack by 50 percent', 'env1.attack', 32000, /30000 ms to 32000 ms \(at its maximum of 32 s\)$/],
      ['time (ms)', at({ 'env1.attack': 30000 }), 'decrease the attack by 25%', 'env1.attack', 22500, /30000 ms to 22500 ms$/],
      ['frequency (Hz)', at({ 'filter1.on': 1, 'filter1.cutoff': 1000 }), 'increase the cutoff by 50 percent', 'filter1.cutoff', 1500, /1000 Hz to 1500 Hz$/],
      ['frequency (Hz)', at({ 'filter1.on': 1, 'filter1.cutoff': 1000 }), 'decrease the cutoff by 25%', 'filter1.cutoff', 750, /1000 Hz to 750 Hz$/],
      ['frequency (Hz)', at({ 'filter1.on': 1, 'filter1.cutoff': 15000 }), 'increase the cutoff by 50 percent', 'filter1.cutoff', 20000, /15000 Hz to 20000 Hz \(at its maximum of 20 kHz\)$/],
      ['frequency (Hz)', at({ 'filter1.on': 1, 'filter1.cutoff': 15000 }), 'decrease the cutoff by 25%', 'filter1.cutoff', 11250, /15000 Hz to 11250 Hz$/],
      ['rate (Hz)', at({ 'lfo1.sync': 0, 'lfo1.rate': 2 }), 'increase the lfo 1 rate by 50 percent', 'lfo1.rate', 3, /LFO 1 rate: 2 Hz to 3 Hz/],
      ['rate (Hz)', at({ 'lfo1.sync': 0, 'lfo1.rate': 2 }), 'decrease the lfo 1 rate by 25%', 'lfo1.rate', 1.5, /LFO 1 rate: 2 Hz to 1.5 Hz/],
      ['rate (Hz)', at({ 'lfo1.sync': 0, 'lfo1.rate': 800 }), 'increase the lfo 1 rate by 50 percent', 'lfo1.rate', 1000, /800 Hz to 1000 Hz \(at its maximum of 1 kHz\)/],
      ['rate (Hz)', at({ 'lfo1.sync': 0, 'lfo1.rate': 800 }), 'decrease the lfo 1 rate by 25%', 'lfo1.rate', 600, /800 Hz to 600 Hz/],
      ['bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.4 }), 'increase the resonance by 50 percent', 'filter1.res', 0.9, /resonance: 0.4 to 0.9$/],
      ['bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.4 }), 'decrease the resonance by 25%', 'filter1.res', 0.15, /resonance: 0.4 to 0.15$/],
      ['bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.9 }), 'increase the resonance by 50 percent', 'filter1.res', 1, /resonance: 0.9 to 1 \(at its maximum of 1\)$/],
      ['bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.9 }), 'decrease the resonance by 25%', 'filter1.res', 0.65, /resonance: 0.9 to 0.65$/],
      ['bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.4 }), 'raise the resonance by 20 percent', 'filter1.res', 0.6, /resonance: 0.4 to 0.6$/],
      ['bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0 }), 'more resonance by 20 percent', 'filter1.res', 0.2, /resonance: 0 to 0.2$/],
      ['percent-shown mix', at({}, [['reverb', { mix: 0.3 }]]), 'increase the reverb mix by 50 percent', 'fx.main[0].mix', 0.8, /Reverb mix: 0.3 to 0.8$/],
      ['percent-shown mix', at({}, [['reverb', { mix: 0.3 }]]), 'decrease the reverb mix by 25%', 'fx.main[0].mix', 0.05, /Reverb mix: 0.3 to 0.05$/],
      ['percent-shown mix', at({}, [['reverb', { mix: 0.95 }]]), 'increase the reverb mix by 50 percent', 'fx.main[0].mix', 1, /Reverb mix: 0.95 to 1 \(at its maximum of 1\)$/],
      ['percent-shown mix', at({}, [['reverb', { mix: 0.95 }]]), 'decrease the reverb mix by 25%', 'fx.main[0].mix', 0.7, /Reverb mix: 0.95 to 0.7$/],
      ['percent-shown mix', at({}, [['reverb', { mix: 0.8 }]]), 'set the reverb to 30 percent', 'fx.main[0].mix', 0.3, /Reverb mix: 0.8 to 0.3$/],
      ['percent-shown mix', at({}, [['reverb', { mix: 0.2 }]]), 'turn the reverb up to 30 percent', 'fx.main[0].mix', 0.3, /Reverb mix: 0.2 to 0.3$/],
      ['spoken forms', at({ 'env1.attack': 1000 }), 'increase the attack by fifty percent', 'env1.attack', 1500, /1000 ms to 1500 ms$/],
      ['spoken forms', at({ 'env1.attack': 1000 }), 'increase the attack by 50 per cent', 'env1.attack', 1500, /1000 ms to 1500 ms$/],
      ['spoken forms', at({ 'env1.attack': 1000 }), 'raise the attack by twenty five percent', 'env1.attack', 1250, /1000 ms to 1250 ms$/],
      ['spoken forms', at({ 'env1.attack': 1000 }), 'longer attack by 50 percent', 'env1.attack', 1500, /1000 ms to 1500 ms$/],
      ['spoken forms', at({ 'filter1.on': 1, 'filter1.cutoff': 1000 }), 'boost the cutoff by 50 percent', 'filter1.cutoff', 1500, /1000 Hz to 1500 Hz$/],
      ['spoken forms', at({ 'filter1.on': 1, 'filter1.cutoff': 1000 }), 'cut the cutoff by 25 percent', 'filter1.cutoff', 750, /1000 Hz to 750 Hz$/],
      ['spoken forms', at({ 'env1.release': 400 }), 'shorter release by 25 percent', 'env1.release', 300, /400 ms to 300 ms$/],
      ['spoken forms', at({ 'filter1.on': 1, 'filter1.res': 0.5 }), 'lower the resonance by 10 percent', 'filter1.res', 0.4, /resonance: 0.5 to 0.4$/],
      // Additive units have no percentage; steps and switches have no numbers.
      ['dB', at({}, [['eq', { g1: 0 }]]), 'increase the eq lows by 50 percent', 'fx.main[0].g1', { ask: /^Equalizer g1 is in dB\. Up by how many dB\?$/ }],
      ['dB', at({}, [['eq', { g1: 0 }]]), 'decrease the eq lows by 25%', 'fx.main[0].g1', { ask: /^Equalizer g1 is in dB\. Down by how many dB\?$/ }],
      ['dB', at({}, [['eq', { g1: 20 }]]), 'increase the eq lows by 50 percent', 'fx.main[0].g1', { ask: /^Equalizer g1 is in dB\. Up by how many dB\?$/ }],
      ['dB', at({}, [['eq', { g1: 20 }]]), 'decrease the eq lows by 25%', 'fx.main[0].g1', { ask: /^Equalizer g1 is in dB\. Down by how many dB\?$/ }],
      ['semitones', at({ 'oscA.semi': 0 }), 'increase osc A semitones by 50 percent', 'oscA.semi', { ask: /^Oscillator A semitones is in semitones\. Up by how many semitones\?$/ }],
      ['semitones', at({ 'oscA.semi': 0 }), 'decrease osc A semitones by 25%', 'oscA.semi', { ask: /^Oscillator A semitones is in semitones\. Down by how many semitones\?$/ }],
      ['semitones', at({ 'oscA.semi': 10 }), 'increase osc A semitones by 50 percent', 'oscA.semi', { ask: /^Oscillator A semitones is in semitones\. Up by how many semitones\?$/ }],
      ['semitones', at({ 'oscA.semi': 10 }), 'decrease osc A semitones by 25%', 'oscA.semi', { ask: /^Oscillator A semitones is in semitones\. Down by how many semitones\?$/ }],
      ['semitones', at({ 'oscA.semi': 0 }), 'Go up 4 semitones', 'oscA.semi', 4, /Oscillator A semitones: 0 semitones to 4 semitones/],
      ['semitones', at({ 'oscA.semi': 10 }), 'Go up 4 semitones', 'oscA.semi', 12, /Oscillator A semitones: 10 semitones to 12 semitones \(at its maximum of 12 semitones\)/],
      ['synced division', at({ 'lfo1.sync': 1, 'lfo1.division': '1/4' }), 'increase the lfo 1 rate by 50 percent', 'lfo1.division', { ask: /^LFO 1 division moves in note values and is at 1\/4\. One step faster, one step slower, or which note value\?$/ }],
      ['synced division', at({ 'lfo1.sync': 1, 'lfo1.division': '1/4' }), 'decrease the lfo 1 rate by 25%', 'lfo1.division', { ask: /^LFO 1 division moves in note values and is at 1\/4\./ }],
      ['synced division', at({ 'lfo1.sync': 1, 'lfo1.division': '1/32' }), 'increase the lfo 1 rate by 50 percent', 'lfo1.division', { ask: /^LFO 1 division moves in note values and is at 1\/32\./ }],
      ['synced division', at({ 'lfo1.sync': 1, 'lfo1.division': '1/32' }), 'increase the lfo 1 division by 50 percent', 'lfo1.division', { ask: /^LFO 1 division moves in note values and is at 1\/32\./ }],
      ['toggle', at({ 'lfo1.sync': 0 }), 'increase lfo 1 sync by 50 percent', 'lfo1.sync', { ask: /^LFO 1 sync is a switch\. On or off\?$/ }],
      ['toggle', at({ 'lfo1.sync': 1 }), 'decrease lfo 1 sync by 25%', 'lfo1.sync', { ask: /^LFO 1 sync is a switch\. On or off\?$/ }],
      ['enum', at({ 'voice.mode': 'mono' }), 'increase the voice mode by 50 percent', 'voice.mode', { ask: /^Voice mode is a choice \(poly, mono, legato\)\. Which one\?$/ }],
      ['enum', at({ 'voice.mode': 'legato' }), 'decrease the voice mode by 25%', 'voice.mode', { ask: /^Voice mode is a choice \(poly, mono, legato\)\. Which one\?$/ }],
      // Multipliers: "double X", "halve X", "X up by half", from a middle value and a value near the range edge.
      ...multipliers('time (ms)', at({ 'env1.attack': 1000 }), 'the attack', 'attack', 'env1.attack', [2000, 500, 1500]),
      ...multipliers('time (ms)', at({ 'env1.attack': 30000 }), 'the attack', 'attack', 'env1.attack', [[32000, /\(at its maximum of 32 s\)$/], 15000, [32000, /\(at its maximum of 32 s\)$/]]),
      ...multipliers('frequency (Hz)', at({ 'filter1.on': 1, 'filter1.cutoff': 1000 }), 'the cutoff', 'cutoff', 'filter1.cutoff', [2000, 500, 1500]),
      ...multipliers('frequency (Hz)', at({ 'filter1.on': 1, 'filter1.cutoff': 15000 }), 'the cutoff', 'cutoff', 'filter1.cutoff', [[20000, /\(at its maximum of 20 kHz\)$/], 7500, [20000, /\(at its maximum of 20 kHz\)$/]]),
      ...multipliers('rate (Hz)', at({ 'lfo1.sync': 0, 'lfo1.rate': 2 }), 'the lfo 1 rate', 'lfo 1 rate', 'lfo1.rate', [4, 1, 3]),
      ...multipliers('rate (Hz)', at({ 'lfo1.sync': 0, 'lfo1.rate': 800 }), 'the lfo 1 rate', 'lfo 1 rate', 'lfo1.rate', [[1000, /\(at its maximum of 1 kHz\)/], 400, [1000, /\(at its maximum of 1 kHz\)/]]),
      ...multipliers('bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.4 }), 'the resonance', 'resonance', 'filter1.res', [0.8, 0.2, 0.6]),
      ...multipliers('bounded amount (0 to 1)', at({ 'filter1.on': 1, 'filter1.res': 0.9 }), 'the resonance', 'resonance', 'filter1.res', [[1, /\(at its maximum of 1\)$/], 0.45, [1, /\(at its maximum of 1\)$/]]),
      ...multipliers('percent-shown mix', at({}, [['reverb', { mix: 0.3 }]]), 'the reverb mix', 'reverb mix', 'fx.main[0].mix', [0.6, 0.15, 0.45]),
      ...multipliers('percent-shown mix', at({}, [['reverb', { mix: 0.95 }]]), 'the reverb mix', 'reverb mix', 'fx.main[0].mix', [[1, /\(at its maximum of 1\)$/], 0.475, [1, /\(at its maximum of 1\)$/]]),
      ...multipliers('dB', at({}, [['eq', { g1: 0 }]]), 'the eq lows', 'eq lows', 'fx.main[0].g1', [{ ask: /^Equalizer g1 is in dB\. Up or down, and by how many dB\?$/ }, { ask: /^Equalizer g1 is in dB\. Up or down, and by how many dB\?$/ }, { ask: /^Equalizer g1 is in dB\. Up by how many dB\?$/ }]),
      ...multipliers('dB', at({}, [['eq', { g1: 20 }]]), 'the eq lows', 'eq lows', 'fx.main[0].g1', [{ ask: /Up or down, and by how many dB\?$/ }, { ask: /Up or down, and by how many dB\?$/ }, { ask: /Up by how many dB\?$/ }]),
      ...multipliers('semitones', at({ 'oscA.semi': 0 }), 'osc A semitones', 'osc A semitones', 'oscA.semi', [{ ask: /^Oscillator A semitones is in semitones\. Up or down, and by how many semitones\?$/ }, { ask: /Up or down, and by how many semitones\?$/ }, { ask: /^Oscillator A semitones is in semitones\. Up by how many semitones\?$/ }]),
      ...multipliers('semitones', at({ 'oscA.semi': 10 }), 'osc A semitones', 'osc A semitones', 'oscA.semi', [{ ask: /Up or down, and by how many semitones\?$/ }, { ask: /Up or down, and by how many semitones\?$/ }, { ask: /Up by how many semitones\?$/ }]),
      ...multipliers('synced division', at({ 'lfo1.sync': 1, 'lfo1.division': '1/4' }), 'the lfo 1 rate', 'lfo 1 rate', 'lfo1.division', Array(3).fill({ ask: /^LFO 1 division moves in note values and is at 1\/4\. One step faster, one step slower, or which note value\?$/ })),
      ...multipliers('synced division', at({ 'lfo1.sync': 1, 'lfo1.division': '1/32' }), 'the lfo 1 rate', 'lfo 1 rate', 'lfo1.division', Array(3).fill({ ask: /^LFO 1 division moves in note values and is at 1\/32\./ })),
      ...multipliers('toggle', at({ 'lfo1.sync': 0 }), 'lfo 1 sync', 'lfo 1 sync', 'lfo1.sync', Array(3).fill({ ask: /^LFO 1 sync is a switch\. On or off\?$/ })),
      ...multipliers('toggle', at({ 'lfo1.sync': 1 }), 'lfo 1 sync', 'lfo 1 sync', 'lfo1.sync', Array(3).fill({ ask: /^LFO 1 sync is a switch\. On or off\?$/ })),
      ...multipliers('enum', at({ 'voice.mode': 'mono' }), 'the voice mode', 'voice mode', 'voice.mode', Array(3).fill({ ask: /^Voice mode is a choice \(poly, mono, legato\)\. Which one\?$/ })),
      ...multipliers('enum', at({ 'voice.mode': 'legato' }), 'the voice mode', 'voice mode', 'voice.mode', Array(3).fill({ ask: /^Voice mode is a choice \(poly, mono, legato\)\. Which one\?$/ })),
      // The other multiplier forms.
      ['multiplier forms', at({ 'env1.attack': 100 }), 'longer attack by half', 'env1.attack', 150, /100 ms to 150 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'shorter attack by half', 'env1.attack', 500, /1000 ms to 500 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'cut the attack in half', 'env1.attack', 500, /1000 ms to 500 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'half the attack', 'env1.attack', 500, /1000 ms to 500 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'make the attack twice as long', 'env1.attack', 2000, /1000 ms to 2000 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'make the attack half as long', 'env1.attack', 500, /1000 ms to 500 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'triple the attack', 'env1.attack', 3000, /1000 ms to 3000 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'twice the attack', 'env1.attack', 2000, /1000 ms to 2000 ms$/],
      ['multiplier forms', at({ 'env1.attack': 900 }), 'attack up by a third', 'env1.attack', 1200, /900 ms to 1200 ms$/],
      ['multiplier forms', at({ 'env1.attack': 1000 }), 'attack down by a quarter', 'env1.attack', 750, /1000 ms to 750 ms$/],
      ['multiplier forms', at({ 'lfo1.sync': 0, 'lfo1.rate': 2 }), 'make the lfo 1 rate twice as fast', 'lfo1.rate', 4, /LFO 1 rate: 2 Hz to 4 Hz/],
      ['multiplier forms', at({}, [['reverb', { mix: 0.3 }]]), 'double the reverb', 'fx.main[0].mix', 0.6, /Reverb mix: 0.3 to 0.6$/],
      ['multiplier forms', at({}, [['reverb', { mix: 0.3 }]]), 'halve the reverb', 'fx.main[0].mix', 0.15, /Reverb mix: 0.3 to 0.15$/],
      ['multiplier forms', at({ 'oscA.semi': 0, 'oscB.on': 0 }), 'pitch up by a third', 'oscA.semi', 4, /Oscillator A semitones: 0 semitones to 4 semitones$/],
    ];
    for (const [section, start, text, id, want, echoRe] of CASES) {
      const s = createSession(schema, { tempo: 120 }); start(s);
      const before = JSON.stringify(s.patch);
      const r = say(s, text);
      const v = id.startsWith('fx.') ? getPath(s.patch, id.replace(/^fx\.(\w+)\[(\d+)\]\./, 'fx.$1.$2.params.')) : P(s, id);
      const ok = want?.ask
        ? r.kind === 'ask' && r.asks.length === 1 && want.ask.test(r.asks[0]) && JSON.stringify(s.patch) === before
        : near(v, want) && clean(r) && (!echoRe || echoRe.test(r.echo));
      check(`Relative amounts: ${section}`, `"${text}" from ${start.label} gives ${want?.ask ? 'one question, nothing changed' : want}`, ok, `${r.echo}${ok ? '' : ` [got ${v}]`}`);
    }
  }

  // 11. All 16 rack modules and common spoken forms as bare words and as "add X" on the fresh patch.
  {
    const RACK_SPOKEN = {
      distortion: ['distortion', 'distort', 'dist', 'saturation', 'saturate', 'saturator', 'drive', 'overdrive', 'fuzz', 'crunch', 'grit', 'dirt', 'bitcrush', 'bitcrusher', 'crush', 'decimate', 'lofi', 'lo-fi', 'wavefold', 'wavefolder', 'hard clip', 'soft clip', 'clipper', 'tube distortion'],
      filter: ['filter fx', 'filter effect', 'fx filter', 'filter module', 'rack filter'],
      hyper: ['hyper', 'hyper/dimension', 'dimension', 'hyper dimension', 'widener', 'stereo widener', 'dimension expander', 'super saw', 'supersaw', 'thicken'],
      delay: ['delay', 'echo', 'ping pong', 'pingpong', 'slapback', 'ping pong delay', 'slapback delay'],
      reverb: ['reverb', 'verb', 'room', 'hall', 'plate', 'space', 'ambience', 'wash', 'plate reverb', 'hall reverb', 'room reverb'],
      compressor: ['compressor', 'compression', 'compress', 'comp', 'ott', 'multiband', 'multiband compressor', 'squash', 'glue', 'limiter'],
      eq: ['eq', 'equalizer', 'equaliser'],
      utility: ['utility', 'mono bass', 'bass mono', 'polarity', 'invert'],
      chorus: ['chorus', 'ensemble'],
      phaser: ['phaser', 'phase shifter'],
      flanger: ['flanger', 'flange', 'flanging'],
      bode: ['bode', 'bode frequency shifter', 'bode shifter', 'frequency shifter', 'freq shifter', 'freq shift', 'shifter'],
      convolve: ['convolve', 'convolver', 'convolution', 'convolution reverb', 'ir reverb', 'spring reverb', 'impulse', 'ir', 'cabinet', 'cab', 'cab sim'],
      splitter_lh: ['splitter', 'splitter l/h', 'band splitter', '2 band splitter', 'two band splitter', '2-band splitter', 'low high splitter', 'low/high splitter', 'l/h splitter', '2 band split', 'low high split', 'split lows highs'],
      splitter_lmh: ['splitter l/m/h', '3 band splitter', 'three band splitter', '3-band splitter', '3 band split', 'three band split', 'low mid high splitter', 'l/m/h splitter', 'multiband splitter', 'multiband split', 'low mid high split'],
      splitter_ms: ['splitter m/s', 'mid side splitter', 'mid-side splitter', 'mid/side splitter', 'm/s splitter', 'ms splitter', 'ms split', 'mid side split', 'm/s split', 'mid side'],
    };
    const allRackTypes = Object.keys(schema.templates).filter((k) => schema.templates[k].kind !== 'matrix');
    check('Bare & add rack modules', 'covers all 16 rack module types', allRackTypes.length === 16 && allRackTypes.every((k) => Array.isArray(RACK_SPOKEN[k]) && RACK_SPOKEN[k].length > 0), `${allRackTypes.length} types`);

    for (const [type, words] of Object.entries(RACK_SPOKEN)) {
      for (const word of words) {
        for (const phrase of [word, `add ${word}`]) {
          const s = createSession(schema, { tempo: 120, init: (p) => initFreshPatch(p, schema) });
          const r = say(s, phrase);
          const hasSlot = !!slot(s, type);
          const audibleOrInfo = type === 'reverb'
            ? (slot(s, 'reverb')?.params.mix > 0 || r.kind === 'ask')
            : type === 'hyper'
              ? ((slot(s, 'hyper')?.params.dimMix > 0 || slot(s, 'hyper')?.params.hyperMix > 0) || r.kind === 'ask')
              : type === 'filter'
                ? (P(s, 'filter1.on') === 0 && Math.abs((slot(s, 'filter')?.params.cutoff ?? 0) - 20 * Math.sqrt(1000)) > 1)
                : (r.kind === 'applied' || r.kind === 'ask' || r.info.length > 0);
          const ok = clean(r) && hasSlot && audibleOrInfo;
          check('Bare & add rack modules', `"${phrase}" -> ${type}`, ok, r.echo);
        }
      }
      // Also verify typing the canonical bare word a second time when already in the rack never misses.
      const sRepeat = createSession(schema, { tempo: 120, init: (p) => initFreshPatch(p, schema) });
      say(sRepeat, words[0]);
      const rRepeat = say(sRepeat, words[0]);
      check('Bare & add rack modules', `repeat bare "${words[0]}" when ${type} is already in rack`, clean(rRepeat) && (rRepeat.kind === 'applied' || rRepeat.kind === 'ask' || rRepeat.info.length > 0), rRepeat.echo);
    }

    for (const word of ['filter', 'low pass', 'low-pass', 'high pass', 'high-pass', 'band pass', 'band-pass']) {
      for (const phrase of [word, `add ${word}`]) {
        const s = createSession(schema, { tempo: 120, init: (p) => initFreshPatch(p, schema) });
        const r = say(s, phrase);
        const ok = clean(r) && ((P(s, 'filter1.on') === 1 && P(s, 'oscA.route') === 'filter1') || r.kind === 'ask');
        check('Bare & add filter forms', `"${phrase}" switches Filter 1 on and feeds it (or asks)`, ok, r.echo);
      }
    }
  }

  md.push('## Seam & contract checks (Tier 2 port, digest, drag seam, session persistence)', '', '| area | check | result | echo |', '|---|---|---|---|');
  console.log('\n## Seam & contract checks');
  for (const c of extraChecks) {
    c.ok ? ++pass : ++fail;
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.section.padEnd(46).slice(0, 46)}  ${c.label}`);
    md.push(`| ${c.section} | ${c.label} | ${c.ok ? 'PASS' : '**FAIL**'} | ${String(c.echo).replace(/\|/g, '/')} |`);
  }
  md.push('');
}

md.push(`**${pass} passed, ${fail} failed.**`);
writeFileSync(join(here, 'REGRESS-RESULTS.md'), md.join('\n') + '\n');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
