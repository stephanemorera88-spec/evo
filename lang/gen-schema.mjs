// EVO parameter schema generator. Writes schema/params.json.
//
// This is the contract between the DSP core, the page, the Tier 1 grammar, the
// Tier 2 model prompt and the validator. Inventory follows the feature set of a modern wavetable synth:
// three oscillators, sub, noise, two filters, four envelopes, ten LFOs, eight macros
// and an effect rack on three buses.
//
// stage: 1 = first engine build, 2 = second wave, 3 = later (sample family, arp, clip).
// implemented: what the engine renders, set from the BUILT block below.
//
// Run: node lang/gen-schema.mjs

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOVE_CLAUSES } from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const params = [];
const templates = {};
const catalogs = {};

const pretty = (id) => { const s = id.replace(/^osc([ABC])\./, 'Oscillator $1 ').replace(/^filter(\d)\./, 'Filter $1 ').replace(/^env(\d)\./, 'Envelope $1 ').replace(/^lfo(\d+)\./, 'LFO $1 ').replace(/^(sub|noise|voice|kb|arp|clip|mix|filters)\./, (m, g) => ({ sub: 'Sub ', noise: 'Noise ', voice: 'Voice ', kb: 'Keyboard ', arp: 'Arp ', clip: 'Clip ', mix: 'Mixer ', filters: 'Filter ' })[g]).replace(/\./g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1).replace(/oscillator ([abc])/, (m, l) => `Oscillator ${l.toUpperCase()}`).replace(/\blfo\b/, 'LFO'); };
function p(id, o) {
  const def = {
    id, name: o.name ?? pretty(id), module: o.module ?? id.split('.')[0], type: o.type ?? 'float',
    min: o.min ?? 0, max: o.max ?? 1, def: o.def ?? 0, unit: o.unit ?? null,
    scale: o.scale ?? 'linear', enum: o.enum ?? null, catalog: o.catalog ?? null,
    aliases: o.aliases ?? [], meaning: o.meaning ?? '', stage: o.stage ?? 1,
    implemented: o.implemented ?? false, modulatable: o.modulatable ?? (o.type === 'float' || o.type === 'int' || o.type === undefined),
  };
  if (def.type === 'bool') { def.min = 0; def.max = 1; def.modulatable = false; }
  if (def.type === 'enum' || def.type === 'catalog') { def.modulatable = false; }
  params.push(def);
  return def;
}

// Catalogs: things with names the language layer must be able to address.
// Frame semantics are ours (our engine defines the frame positions).
catalogs.wavetables = [
  { id: 'default_shapes', name: 'Default Shapes', frames: { sine: 0.0, triangle: 0.33, saw: 0.66, square: 1.0 },
    aliases: ['basic shapes', 'default shapes', 'basic'] },
  { id: 'analog_saw_pwm', name: 'Analog Saw PWM', frames: { saw: 0.0, pulse: 0.5, 'narrow pulse': 1.0 }, aliases: ['pwm', 'pulse table'] },
  { id: 'vocal_formant', name: 'Vocal Formant', frames: { aa: 0.0, eh: 0.25, ii: 0.5, oo: 0.75, uu: 1.0 }, aliases: ['vocal', 'formant', 'choir', 'vowel'] },
  { id: 'fm_bell', name: 'FM Bell', frames: {}, aliases: ['bell', 'crystal', 'glass'] },
  { id: 'growl', name: 'Growl', frames: {}, aliases: ['growl', 'throat', 'neuro'] },
  { id: 'brass', name: 'Warm Brass', frames: {}, aliases: ['brass', 'warm analog', 'analog'] },
  { id: 'sub_chest', name: 'Sub Chest', frames: {}, aliases: ['sub table', 'chest'] },
];
catalogs.filterTypes = [
  // The common filter types first, then the character models.
  { id: 'lp_12', aliases: ['low-pass', 'lowpass', 'low pass', 'lpf', 'lp', 'low-pass filter', 'lowpass filter', 'low pass filter'], stage: 1 },
  { id: 'lp_24', aliases: ['lp 24', 'lowpass 24', '24 db lowpass', 'ladder lowpass'], stage: 1 },
  { id: 'hp_12', aliases: ['high-pass', 'highpass', 'high pass', 'hpf', 'hp', 'high-pass filter', 'highpass filter'], stage: 1 },
  { id: 'hp_24', aliases: ['hp 24', 'highpass 24'], stage: 1 },
  { id: 'bp_12', aliases: ['band-pass', 'bandpass', 'band pass', 'bpf', 'bp'], stage: 1 },
  { id: 'notch', aliases: ['notch'], stage: 1 },
  { id: 'peak', aliases: ['peak', 'peaking'], stage: 1 },
  { id: 'comb', aliases: ['comb'], stage: 2 },
  { id: 'comb_2', aliases: ['comb 2'], stage: 2 },
  { id: 'ladder', aliases: ['ladder', 'mg ladder', 'moog ladder'], stage: 1 },
  { id: 'acid_ladder', aliases: ['acid ladder', 'acid'], stage: 2 },
  { id: 'diode_ladder', aliases: ['diode ladder', 'ems ladder', 'ems'], stage: 2 },
  { id: 'ladder_dirty', aliases: ['dirty ladder', 'ladder dirty', 'mg dirty'], stage: 2 },
  { id: 'pz_svf', aliases: ['pz svf', 'drawn filter'], stage: 2 },
  { id: 'diffusor', aliases: ['diffusor', 'diffuser', 'disperser'], stage: 2 },
  { id: 'cmos', aliases: ['cmos', 'wasp', 'wsp'], stage: 2 },
  { id: 'dj_mixer', aliases: ['dj mixer', 'dj filter'], stage: 2 },
  { id: 'exp_mm', aliases: ['exp mm'], stage: 2 },
  { id: 'exp_bpf', aliases: ['exp bpf'], stage: 2 },
  { id: 'formant', aliases: ['formant filter', 'vowel filter'], stage: 1 },
];
catalogs.warpModes = [
  { id: 'off', aliases: ['off', 'none'] },
  { id: 'sync', aliases: ['sync', 'hard sync', 'windowed sync'] },
  { id: 'alt_warp', aliases: ['alt warp', 'bend', 'bend plus', 'bend minus', 'asym', 'mirror', 'quantize', 'flip', 'remap'] },
  { id: 'filter', aliases: ['filter warp'] },
  { id: 'distortion', aliases: ['warp distortion', 'osc distortion', 'wavefold', 'fold'] },
  { id: 'fm', aliases: ['fm', 'frequency modulation', 'fm from', 'freq mod'] },
  { id: 'pd', aliases: ['pd', 'phase distortion', 'pd from'] },
  { id: 'am', aliases: ['am', 'amplitude modulation', 'am from'] },
  { id: 'rm', aliases: ['rm', 'ring mod', 'ring modulation', 'rm from'] },
];
catalogs.modSources = [
  'env1', 'env2', 'env3', 'env4',
  'lfo1', 'lfo2', 'lfo3', 'lfo4', 'lfo5', 'lfo6', 'lfo7', 'lfo8', 'lfo9', 'lfo10',
  'macro1', 'macro2', 'macro3', 'macro4', 'macro5', 'macro6', 'macro7', 'macro8',
  'velocity', 'note', 'modwheel', 'aftertouch', 'pitchbend', 'random', 'voices',
  'oscA', 'oscB', 'oscC', 'filter1', 'filter2',
];

// Oscillators A, B, C
for (const [L, stage, on] of [['A', 1, true], ['B', 1, true], ['C', 2, false]]) {
  const m = `osc${L}`;
  const n = `Oscillator ${L}`;
  p(`${m}.on`, { name: `${n} on`, type: 'bool', def: on ? 1 : 0, aliases: ['on', 'enabled'], stage, meaning: `${n} enabled` });
  p(`${m}.mode`, { name: `${n} mode`, type: 'enum', enum: ['wavetable', 'multisample', 'sample', 'granular', 'spectral'], def: 'wavetable',
    aliases: ['mode', 'oscillator mode', 'engine'], stage, meaning: 'Synthesis mode. Only wavetable is in stage 1; the sample family is stage 3.' });
  p(`${m}.wavetable`, { name: `${n} wavetable`, type: 'catalog', catalog: 'wavetables', def: 'default_shapes',
    aliases: ['wavetable', 'table', 'wt', 'wave'], stage, meaning: 'Which wavetable is loaded.' });
  p(`${m}.wtPos`, { name: `${n} WT position`, aliases: ['wt pos', 'wavetable position', 'position', 'frame', 'morph'], def: 0.66, stage,
    meaning: 'Position across the wavetable frames, 0 to 1. Frame names (saw, square) resolve through the wavetable catalog.' });
  p(`${m}.oct`, { name: `${n} octave`, type: 'int', min: -4, max: 4, def: 0, unit: 'octaves', aliases: ['octave', 'oct'], stage, meaning: 'Octave transpose.' });
  p(`${m}.semi`, { name: `${n} semitones`, type: 'int', min: -12, max: 12, def: 0, unit: 'semitones', aliases: ['semitone', 'semitones', 'semi', 'sem', 'st', 'pitch'], stage, meaning: 'Semitone transpose.' });
  p(`${m}.fine`, { name: `${n} fine`, type: 'int', min: -100, max: 100, def: 0, unit: 'cents', aliases: ['fine', 'fine tune', 'cents'], stage, meaning: 'Fine tune in cents.' });
  p(`${m}.coarse`, { name: `${n} coarse`, type: 'int', min: -64, max: 64, def: 0, unit: 'semitones', aliases: ['coarse', 'crs', 'coarse pitch'], stage, meaning: 'Coarse pitch, modulation-friendly semitone offset.' });
  p(`${m}.tuningMode`, { name: `${n} tuning mode`, type: 'enum', enum: ['semitone', 'harmonic', 'ratio', 'step'], def: 'semitone', aliases: ['tuning mode'], stage: 2, meaning: 'How OCT and SEM are interpreted.' });
  p(`${m}.unison.count`, { name: `${n} unison voices`, type: 'int', min: 1, max: 16, def: 1, unit: 'voices', aliases: ['unison', 'unison voices', 'voices', 'unison count', 'stack'], stage, meaning: 'Number of unison voices.' });
  p(`${m}.unison.detune`, { name: `${n} unison detune`, def: 0.25, aliases: ['detune', 'unison detune', 'spread'], stage, meaning: 'Unison detune amount.' });
  p(`${m}.unison.blend`, { name: `${n} unison blend`, def: 0.75, aliases: ['blend', 'unison blend'], stage, meaning: 'Level of outer unison voices against the centre.' });
  p(`${m}.unison.width`, { name: `${n} unison width`, def: 0.8, aliases: ['width', 'unison width', 'stereo width', 'stereo'], stage, meaning: 'Stereo spread of unison voices.' });
  p(`${m}.phase`, { name: `${n} phase`, min: 0, max: 360, def: 0, unit: 'degrees', aliases: ['phase', 'start phase'], stage, meaning: 'Start phase for new notes.' });
  p(`${m}.rand`, { name: `${n} phase random`, def: 1, aliases: ['rand', 'random phase', 'phase random'], stage, meaning: 'Phase randomisation per note.' });
  p(`${m}.pan`, { name: `${n} pan`, min: -1, max: 1, def: 0, aliases: ['pan', 'panning'], stage, meaning: 'Pan.' });
  p(`${m}.level`, { name: `${n} level`, def: L === 'A' ? 0.8 : 0.6, aliases: ['level', 'volume', 'gain', 'loud'], stage, meaning: 'Oscillator level.' });
  for (const w of [1, 2]) {
    p(`${m}.warp${w}.mode`, { name: `${n} warp ${w} mode`, type: 'catalog', catalog: 'warpModes', def: 'off',
      aliases: w === 1 ? ['warp', 'warp mode', 'warp 1'] : ['warp 2', 'second warp'], stage: w === 1 ? stage : Math.max(stage, 2), meaning: `Warp slot ${w} mode (Sync, Alt Warp, Filter, Distortion, FM, PD, AM, RM).` });
    p(`${m}.warp${w}.amount`, { name: `${n} warp ${w} amount`, def: 0, aliases: w === 1 ? ['warp amount', 'warp depth', 'fm amount', 'fm depth', 'sync amount'] : ['warp 2 amount'], stage: w === 1 ? stage : Math.max(stage, 2), meaning: `Warp slot ${w} amount.` });
    p(`${m}.warp${w}.source`, { name: `${n} warp ${w} source`, type: 'enum', enum: ['oscA', 'oscB', 'oscC', 'sub', 'noise'], def: L === 'A' ? 'oscB' : 'oscA',
      aliases: w === 1 ? ['warp source', 'fm source', 'modulator'] : ['warp 2 source'], stage: w === 1 ? stage : Math.max(stage, 2), meaning: `Source oscillator for FM, PD, AM, RM in warp slot ${w}.` });
  }
  p(`${m}.route`, { name: `${n} routing`, type: 'enum', enum: ['filter1', 'filter2', 'both', 'direct'], def: 'direct', aliases: ['route', 'routing', 'filter routing'], stage, meaning: 'Where the oscillator goes: Filter 1, Filter 2, both, or straight to the mixer.' });
  // Mode-specific (stage 3)
  for (const [id, name, min, max, def, unit] of [
    ['sample.start', 'sample start', 0, 1, 0, null], ['sample.end', 'sample end', 0, 1, 1, null],
    ['sample.loopStart', 'loop start', 0, 1, 0, null], ['sample.loopEnd', 'loop end', 0, 1, 1, null],
    ['sample.crossfade', 'loop crossfade', 0, 1, 0, null], ['sample.rate', 'playback rate', -2, 2, 1, null],
    ['granular.scan', 'grain scan', 0, 1, 0, null], ['granular.density', 'grain density', 1, 256, 16, 'grains'],
    ['granular.length', 'grain length', 0, 1, 0.3, null], ['granular.offset', 'grain offset', 0, 1, 0, null],
    ['granular.pitch', 'grain pitch', -24, 24, 0, 'semitones'], ['granular.rand', 'grain random', 0, 1, 0, null],
    ['spectral.scanRate', 'spectral scan rate', -2, 2, 1, null],
  ]) p(`${m}.${id}`, { name: `${n} ${name}`, min, max, def, unit, aliases: [name], stage: 3, meaning: `${name} (sample family modes only).` });
  p(`${m}.sample.loopMode`, { name: `${n} loop mode`, type: 'enum', enum: ['off', 'forward', 'pingpong', 'oneshot'], def: 'off', aliases: ['loop mode', 'loop'], stage: 3, meaning: 'Sample loop mode.' });
}

// Sub and noise
p('sub.on', { type: 'bool', def: 1, aliases: ['sub', 'sub oscillator', 'heartbeat', 'the sub'], meaning: 'Sub oscillator enabled.' });
p('sub.shape', { type: 'enum', enum: ['sine', 'rounded_rect', 'triangle', 'saw', 'square', 'pulse'], def: 'sine', aliases: ['sub shape', 'shape', 'sub wave'], meaning: 'Sub oscillator waveform.' });
p('sub.oct', { type: 'int', min: -4, max: 0, def: -1, unit: 'octaves', aliases: ['sub octave', 'octave'], meaning: 'Sub octave below the played note.' });
p('sub.level', { def: 0.7, aliases: ['sub level', 'level', 'volume', 'sub amount'], meaning: 'Sub level.' });
p('sub.directOut', { type: 'bool', def: 1, aliases: ['direct out', 'sub direct', 'bypass filters'], meaning: 'Sub goes straight to the output, skipping filters and FX.' });
p('sub.pan', { min: -1, max: 1, def: 0, aliases: ['pan'], meaning: 'Sub pan.' });
p('noise.on', { type: 'bool', def: 0, aliases: ['noise', 'noise oscillator', 'breath'], meaning: 'Noise oscillator enabled.' });
p('noise.sample', { type: 'catalog', catalog: 'noises', def: 'white', aliases: ['noise sample', 'noise type'], meaning: 'Noise sample or colour.' });
p('noise.pitch', { type: 'int', min: -64, max: 64, def: 0, unit: 'semitones', aliases: ['noise pitch', 'pitch'], meaning: 'Noise sample pitch.' });
p('noise.level', { def: 0.2, aliases: ['noise level', 'level', 'amount'], meaning: 'Noise level.' });
p('noise.oneShot', { type: 'bool', def: 0, aliases: ['one shot', 'one-shot'], meaning: 'Play the noise sample once per note.' });
p('noise.keyTrack', { type: 'bool', def: 0, aliases: ['key track', 'keytrack', 'follow pitch'], meaning: 'Noise pitch follows the note.' });
p('noise.pan', { min: -1, max: 1, def: 0, aliases: ['pan'], meaning: 'Noise pan.' });
p('noise.phase', { min: 0, max: 360, def: 0, unit: 'degrees', aliases: ['phase'], meaning: 'Noise start position.' });
catalogs.noises = [{ id: 'white', aliases: ['white'] }, { id: 'pink', aliases: ['pink'] }, { id: 'brown', aliases: ['brown'] }, { id: 'geiger', aliases: ['geiger', 'crackle'], stage: 2 }];

// Filters
for (const n of [1, 2]) {
  const m = `filter${n}`; const name = `Filter ${n}`;
  p(`${m}.on`, { name: `${name} on`, type: 'bool', def: 0, aliases: ['filter', 'on'], meaning: `${name} enabled.` });
  p(`${m}.type`, { name: `${name} type`, type: 'catalog', catalog: 'filterTypes', def: 'lp_12', aliases: ['type', 'filter type', 'mode'], meaning: 'Filter model.' });
  p(`${m}.cutoff`, { name: `${name} cutoff`, min: 20, max: 20000, def: 2000, unit: 'hz', scale: 'log', aliases: ['cutoff', 'frequency', 'freq', 'cutoff frequency', 'brightness', 'tone'], meaning: 'Cutoff frequency in Hz.' });
  p(`${m}.res`, { name: `${name} resonance`, def: 0.15, aliases: ['resonance', 'res', 'q', 'peak'], meaning: 'Resonance.' });
  p(`${m}.drive`, { name: `${name} drive`, def: 0, aliases: ['filter drive'], meaning: 'Input drive into the filter.' });
  p(`${m}.driveClean`, { name: `${name} clean drive`, type: 'bool', def: 0, aliases: ['clean drive', 'clean mode'], stage: 2, meaning: 'Clean mode for the drive control.' });
  p(`${m}.fat`, { name: `${name} fat`, def: 0, aliases: ['fat'], meaning: 'Fat (low-end compensation at high resonance).' });
  p(`${m}.mix`, { name: `${name} mix`, def: 1, aliases: ['filter mix', 'wet', 'dry wet'], meaning: 'Wet/dry mix of the filter.' });
  p(`${m}.level`, { name: `${name} level`, def: 1, aliases: ['filter level'], meaning: 'Output level of the filter.' });
  p(`${m}.pan`, { name: `${name} pan`, min: -1, max: 1, def: 0, aliases: ['pan'], meaning: 'Filter pan.' });
}
p('filters.routing', { module: 'filters', type: 'enum', enum: ['series', 'parallel'], def: 'series', aliases: ['filter routing', 'series', 'parallel'], meaning: 'Filter 1 into Filter 2 (series) or side by side (parallel).' });

// Envelopes
for (const n of [1, 2, 3, 4]) {
  const m = `env${n}`; const name = `Envelope ${n}`;
  p(`${m}.attack`, { name: `${name} attack`, min: 0, max: 32000, def: n === 1 ? 2 : 2, unit: 'ms', scale: 'fourthRoot', aliases: ['attack', 'atk'], meaning: 'Attack time in ms.' });
  p(`${m}.hold`, { name: `${name} hold`, min: 0, max: 32000, def: 0, unit: 'ms', scale: 'fourthRoot', aliases: ['hold'], meaning: 'Hold time in ms.' });
  p(`${m}.decay`, { name: `${name} decay`, min: 0, max: 32000, def: 1000, unit: 'ms', scale: 'fourthRoot', aliases: ['decay', 'dec'], meaning: 'Decay time in ms.' });
  p(`${m}.sustain`, { name: `${name} sustain`, def: 1, aliases: ['sustain', 'sus'], meaning: 'Sustain level.' });
  p(`${m}.release`, { name: `${name} release`, min: 0, max: 32000, def: 300, unit: 'ms', scale: 'fourthRoot', aliases: ['release', 'rel', 'tail'], meaning: 'Release time in ms.' });
  p(`${m}.bpm`, { name: `${name} BPM mode`, type: 'bool', def: 0, aliases: ['bpm', 'tempo sync'], stage: 2, meaning: 'Envelope times follow host tempo.' });
  p(`${m}.invertLegato`, { name: `${name} invert legato`, type: 'bool', def: 0, aliases: ['invert legato', 'always retrigger'], stage: 2, meaning: 'Always retrigger at note-on even in legato.' });
}

// LFOs
const lfoShapes = ['sine', 'triangle', 'saw_up', 'saw_down', 'square', 'random', 'drawn'];
for (let n = 1; n <= 10; n++) {
  const m = `lfo${n}`; const name = `LFO ${n}`; const stage = n <= 4 ? 1 : 2;
  p(`${m}.shape`, { name: `${name} shape`, type: 'enum', enum: lfoShapes, def: 'sine', aliases: ['shape', 'lfo shape', 'waveform'], stage, meaning: 'LFO shape; drawn shapes come from the editor.' });
  p(`${m}.sync`, { name: `${name} sync`, type: 'bool', def: 1, aliases: ['sync', 'tempo sync', 'bpm'], stage, meaning: 'Rate follows host tempo.' });
  p(`${m}.division`, { name: `${name} division`, type: 'enum', enum: ['4/1', '2/1', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/4T', '1/8T', '1/16T', '1/4D', '1/8D'], def: '1/4', aliases: ['division', 'note value', 'beat'], stage, meaning: 'Synced rate as a note division.' });
  p(`${m}.rate`, { name: `${name} rate`, min: 0.01, max: 1000, def: 2, unit: 'hz', scale: 'log', aliases: ['rate', 'speed', 'lfo rate'], stage, meaning: 'Free-running rate in Hz (used when sync is off).' });
  p(`${m}.mode`, { name: `${name} mode`, type: 'enum', enum: ['trigger', 'envelope', 'off', 'lorenz', 'rossler', 'path'], def: 'trigger', aliases: ['lfo mode', 'trigger mode', 'chaos'], stage, meaning: 'Trigger, envelope (one shot), free (off), or chaos and path modes.' });
  p(`${m}.rise`, { name: `${name} rise`, min: 0, max: 32000, def: 0, unit: 'ms', scale: 'fourthRoot', aliases: ['rise', 'fade in'], stage, meaning: 'Fade-in time.' });
  p(`${m}.delay`, { name: `${name} delay`, min: 0, max: 32000, def: 0, unit: 'ms', scale: 'fourthRoot', aliases: ['lfo delay', 'onset'], stage, meaning: 'Delay before the LFO starts.' });
  p(`${m}.smooth`, { name: `${name} smooth`, def: 0, aliases: ['smooth', 'smoothing'], stage, meaning: 'Smoothing of the shape.' });
  p(`${m}.phase`, { name: `${name} phase`, min: 0, max: 360, def: 0, unit: 'degrees', aliases: ['phase', 'lfo phase'], stage, meaning: 'Start phase.' });
}

// Macros
for (let n = 1; n <= 8; n++) {
  p(`macro${n}.value`, { name: `Macro ${n}`, def: 0, aliases: ['macro', `macro ${n}`], meaning: `Macro ${n} value, a modulation source and destination.` });
  p(`macro${n}.name`, { name: `Macro ${n} name`, type: 'string', def: `Macro ${n}`, aliases: ['macro name'], meaning: 'Display name.' });
}

// Mixer
for (const ch of ['oscA', 'oscB', 'oscC', 'sub', 'noise']) {
  const stage = ch === 'oscC' ? 2 : 1;
  p(`mix.${ch}.level`, { module: 'mix', name: `Mixer ${ch} level`, def: 1, aliases: ['mixer level'], stage, meaning: `Mixer channel level for ${ch}.` });
  p(`mix.${ch}.pan`, { module: 'mix', name: `Mixer ${ch} pan`, min: -1, max: 1, def: 0, aliases: ['mixer pan'], stage, meaning: `Mixer channel pan for ${ch}.` });
}
for (const f of ['filter1', 'filter2']) {
  p(`mix.${f}.route`, { module: 'mix', name: `Mixer ${f} route`, type: 'enum', enum: ['main', 'bus1', 'bus2', 'direct'], def: 'main', aliases: ['filter output', 'filter bus'], meaning: `Where ${f} output goes (Main FX, Bus 1, Bus 2, or Direct).` });
  p(`mix.${f}.level`, { module: 'mix', name: `Mixer ${f} level`, def: 1, aliases: [], meaning: `Mixer channel level for ${f}.` });
}
for (const b of ['main', 'bus1', 'bus2', 'direct']) p(`mix.${b}.level`, { module: 'mix', name: `Mixer ${b} level`, def: 1, aliases: [`${b} level`], meaning: `Level of the ${b} channel.` });
p('master.level', { module: 'master', name: 'Master volume', def: 0.8, aliases: ['master', 'volume', 'master volume', 'output', 'louder', 'quieter', 'overall level'], implemented: true, meaning: 'Main output volume.' });

// Voicing
p('voice.poly', { module: 'voice', type: 'int', min: 1, max: 16, def: 16, unit: 'voices', aliases: ['polyphony', 'poly', 'max voices'], meaning: 'Polyphony.' });
p('voice.mode', { module: 'voice', type: 'enum', enum: ['poly', 'mono', 'legato'], def: 'poly', aliases: ['voice mode', 'mono', 'legato', 'polyphonic'], meaning: 'Poly, mono or legato.' });
p('voice.porta.time', { module: 'voice', min: 0, max: 10000, def: 0, unit: 'ms', scale: 'fourthRoot', aliases: ['portamento', 'glide', 'porta', 'glide time'], meaning: 'Portamento time.' });
p('voice.porta.curve', { module: 'voice', min: -1, max: 1, def: 0, aliases: ['glide curve', 'porta curve'], meaning: 'Portamento curve.' });
p('voice.porta.always', { module: 'voice', type: 'bool', def: 0, aliases: ['always glide'], meaning: 'Glide on every note, not only legato.' });

// Keyboard and global
p('kb.transpose', { module: 'kb', type: 'int', min: -24, max: 24, def: 0, unit: 'semitones', aliases: ['transpose', 'global transpose', 'keyboard transpose'], stage: 2, meaning: 'Global transpose in semitones.' });
p('kb.key', { module: 'kb', type: 'enum', enum: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], def: 'C', aliases: ['key', 'root'], stage: 2, meaning: 'Key for scale quantisation.' });
p('kb.scale', { module: 'kb', type: 'enum', enum: ['chromatic', 'major', 'minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'pentatonic_major', 'pentatonic_minor', 'blues'], def: 'chromatic', aliases: ['scale'], stage: 2, meaning: 'Scale for note quantisation.' });
p('kb.swing', { module: 'kb', def: 0, aliases: ['swing'], stage: 3, meaning: 'Swing applied to arp and clip output.' });

// Arpeggiator (stage 3) and clip (stage 3)
p('arp.on', { module: 'arp', type: 'bool', def: 0, aliases: ['arp', 'arpeggiator', 'arpeggio'], stage: 3, meaning: 'Arpeggiator enabled.' });
p('arp.shape', { module: 'arp', type: 'enum', enum: ['up', 'down', 'updown', 'downup', 'random', 'order', 'pattern'], def: 'up', aliases: ['arp shape', 'arp direction'], stage: 3, meaning: 'Arp direction or pattern mode.' });
p('arp.division', { module: 'arp', type: 'enum', enum: ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/8T', '1/16T'], def: '1/16', aliases: ['arp rate', 'arp speed'], stage: 3, meaning: 'Arp step length.' });
p('arp.transposeShift', { module: 'arp', type: 'int', min: -24, max: 24, def: 0, unit: 'semitones', aliases: ['arp transpose'], stage: 3, meaning: 'Transpose per repeat.' });
p('arp.range', { module: 'arp', type: 'int', min: 1, max: 4, def: 1, unit: 'octaves', aliases: ['arp range', 'arp octaves'], stage: 3, meaning: 'Octave range.' });
p('arp.latch', { module: 'arp', type: 'bool', def: 0, aliases: ['latch', 'hold arp'], stage: 3, meaning: 'Latch held notes.' });
p('arp.gate', { module: 'arp', def: 0.8, aliases: ['arp gate', 'gate'], stage: 3, meaning: 'Note length as a fraction of the step.' });
p('arp.chance', { module: 'arp', def: 1, aliases: ['chance', 'probability'], stage: 3, meaning: 'Probability a step plays.' });
p('arp.repeats', { module: 'arp', type: 'int', min: 1, max: 8, def: 1, aliases: ['repeats'], stage: 3, meaning: 'Repeats per note.' });
p('arp.offset', { module: 'arp', type: 'int', min: 0, max: 16, def: 0, aliases: ['arp offset'], stage: 3, meaning: 'Pattern start offset.' });
p('arp.velocityDecay', { module: 'arp', min: -1, max: 1, def: 0, aliases: ['velocity decay'], stage: 3, meaning: 'Velocity ramp over time.' });
p('clip.on', { module: 'clip', type: 'bool', def: 0, aliases: ['clip', 'clip sequencer', 'sequencer'], stage: 3, meaning: 'Clip sequencer enabled.' });
p('clip.slot', { module: 'clip', type: 'int', min: 1, max: 12, def: 1, aliases: ['clip slot'], stage: 3, meaning: 'Active clip slot.' });

// Analog character: drift, warmth and envelope curve
p('analog.drift', { module: 'analog', name: 'Analog drift', def: 0.15, aliases: ['analog drift', 'drift', 'pitch drift', 'vintage drift', 'slop'], stage: 1, meaning: 'Per-voice analog VCO thermal pitch drift and component tolerance.' });
p('analog.warmth', { module: 'analog', name: 'Analog warmth', def: 0.25, aliases: ['analog warmth', 'analog', 'warmth', 'vintage', 'tape warmth', 'console warmth'], stage: 1, meaning: 'Analog voice-bus console saturation and warm soft-clip character.' });
p('analog.envCurve', { module: 'analog', name: 'Analog env curve', def: 0.5, aliases: ['analog env', 'env curve', 'rc curve'], stage: 1, meaning: 'Analog RC capacitor envelope curvature (0 linear, 1 vintage RC).' });

// Templates: FX rack modules (dynamic slots fx.<bus>[n]) and matrix rows.
function t(type, o) {
  templates[type] = { type, name: o.name, aliases: o.aliases, stage: o.stage ?? 1, kind: o.kind ?? 'fx',
    params: Object.fromEntries(Object.entries(o.params).map(([k, v]) => [k, { id: k, type: v.type ?? 'float', min: v.min ?? 0, max: v.max ?? 1, def: v.def ?? 0, unit: v.unit ?? null, scale: v.scale ?? 'linear', enum: v.enum ?? null, aliases: v.aliases ?? [], meaning: v.meaning ?? '' }])) };
}
const mix = { def: 1, aliases: ['mix', 'wet', 'amount', 'dry wet'], meaning: 'Wet/dry mix.' };
const bypass = { type: 'bool', def: 0, aliases: ['bypass'], meaning: 'Module bypassed.' };
t('distortion', { name: 'Distortion', aliases: ['distortion', 'distort', 'dist', 'saturation', 'saturate', 'drive', 'overdrive', 'fuzz', 'crunch', 'grit', 'dirt'], params: {
  mode: { type: 'enum', enum: ['tube', 'soft_clip', 'hard_clip', 'diode1', 'diode2', 'lin_fold', 'sin_fold', 'zero_square', 'downsample', 'asym', 'rectify', 'x_shaper', 'x_shaper2', 'sine_shaper', 'overdrive'], def: 'tube', aliases: ['mode', 'type', 'tube', 'fold', 'clip', 'downsample', 'overdrive'], meaning: 'Distortion algorithm.' },
  drive: { def: 0.35, aliases: ['drive', 'amount', 'gain', 'intensity'], meaning: 'Drive into the shaper.' },
  preFilter: { type: 'enum', enum: ['off', 'pre', 'post'], def: 'off', aliases: ['pre filter', 'post filter', 'filter position'], meaning: 'Filter before or after the shaper.' },
  freq: { min: 20, max: 20000, def: 425, unit: 'hz', scale: 'log', aliases: ['filter freq', 'frequency'], meaning: 'Distortion filter frequency.' },
  q: { min: 0.1, max: 10, def: 1, aliases: ['q', 'resonance'], meaning: 'Distortion filter Q.' },
  dcBias: { min: -1, max: 1, def: 0, aliases: ['dc bias', 'bias'], meaning: 'DC offset into the shaper.' },
  mix, bypass } });
t('filter', { name: 'Filter FX', aliases: ['filter effect', 'fx filter', 'filter module'], params: {
  type: { type: 'enum', enum: catalogs.filterTypes.map(f => f.id), def: 'lp_12', aliases: ['type'], meaning: 'Filter model.' },
  cutoff: { min: 20, max: 20000, def: 2000, unit: 'hz', scale: 'log', aliases: ['cutoff', 'frequency'], meaning: 'Cutoff.' },
  res: { def: 0.15, aliases: ['resonance', 'res'], meaning: 'Resonance.' }, drive: { def: 0, aliases: ['drive'], meaning: 'Drive.' },
  fat: { def: 0, aliases: ['fat'], meaning: 'Fat.' }, pan: { min: -1, max: 1, def: 0, aliases: ['pan'], meaning: 'Pan.' }, mix, bypass } });
t('hyper', { name: 'Hyper/Dimension', aliases: ['hyper', 'dimension', 'hyper dimension', 'hyper/dimension', 'widener', 'super saw', 'supersaw', 'thicken'], params: {
  rate: { min: 0.01, max: 20, def: 0.5, unit: 'hz', scale: 'log', aliases: ['rate'], meaning: 'Hyper detune rate.' },
  detune: { def: 0.3, aliases: ['detune', 'hyper detune'], meaning: 'Hyper detune depth.' },
  unison: { type: 'int', min: 1, max: 7, def: 3, unit: 'voices', aliases: ['hyper unison', 'voices'], meaning: 'Hyper voices.' },
  retrig: { type: 'bool', def: 0, aliases: ['retrig'], meaning: 'Retrigger per note.' },
  hyperMix: { def: 0.5, aliases: ['hyper mix'], meaning: 'Hyper wet.' },
  dimSize: { def: 0.5, aliases: ['dimension size', 'size'], meaning: 'Dimension expander size.' },
  dimMix: { def: 0.5, aliases: ['dimension mix', 'width', 'stereo'], meaning: 'Dimension wet.' }, bypass } });
t('delay', { name: 'Delay', aliases: ['delay', 'echo', 'ping pong', 'pingpong', 'slapback'], params: {
  mode: { type: 'enum', enum: ['normal', 'pingpong', 'tap_tap'], def: 'normal', aliases: ['delay mode', 'ping pong'], meaning: 'Delay mode.' },
  sync: { type: 'bool', def: 1, aliases: ['sync'], meaning: 'Times follow tempo.' },
  divL: { type: 'enum', enum: ['1/2', '1/4', '1/8', '1/16', '1/4D', '1/8D', '1/4T', '1/8T'], def: '1/4', aliases: ['left time', 'time'], meaning: 'Left delay division.' },
  divR: { type: 'enum', enum: ['1/2', '1/4', '1/8', '1/16', '1/4D', '1/8D', '1/4T', '1/8T'], def: '1/4', aliases: ['right time'], meaning: 'Right delay division.' },
  timeMs: { min: 1, max: 2000, def: 350, unit: 'ms', scale: 'log', aliases: ['delay time', 'ms'], meaning: 'Free time in ms.' },
  feedback: { def: 0.35, aliases: ['feedback', 'repeats', 'regen'], meaning: 'Feedback.' },
  freq: { min: 20, max: 20000, def: 1200, unit: 'hz', scale: 'log', aliases: ['delay filter', 'tone'], meaning: 'Feedback path filter frequency.' },
  mix: { def: 0.3, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('reverb', { name: 'Reverb', aliases: ['reverb', 'verb', 'room', 'hall', 'plate', 'space', 'ambience', 'wash'], params: {
  mode: { type: 'enum', enum: ['plate', 'hall', 'vintage', 'nitrous', 'basin'], def: 'plate', aliases: ['reverb mode', 'type', 'plate', 'hall', 'vintage', 'nitrous', 'basin'], meaning: 'Reverb algorithm.' },
  size: { def: 0.5, aliases: ['size', 'room size', 'decay', 'length', 'tail'], meaning: 'Size and decay.' },
  preDelay: { min: 0, max: 500, def: 10, unit: 'ms', aliases: ['pre delay', 'predelay'], meaning: 'Pre-delay in ms.' },
  damp: { def: 0.4, aliases: ['damp', 'damping', 'darkness'], meaning: 'High frequency damping.' },
  lowCut: { min: 20, max: 2000, def: 100, unit: 'hz', scale: 'log', aliases: ['low cut', 'lo cut'], meaning: 'Low cut into the reverb.' },
  highCut: { min: 1000, max: 20000, def: 12000, unit: 'hz', scale: 'log', aliases: ['high cut', 'hi cut'], meaning: 'High cut into the reverb.' },
  width: { def: 1, aliases: ['width', 'stereo'], meaning: 'Stereo width.' },
  mix: { def: 0.25, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('compressor', { name: 'Compressor', aliases: ['compressor', 'compression', 'compress', 'ott', 'multiband', 'squash', 'glue'], params: {
  multiband: { type: 'bool', def: 0, aliases: ['multiband', 'ott'], meaning: 'Three-band mode.' },
  threshold: { min: -60, max: 0, def: -18, unit: 'db', aliases: ['threshold', 'thresh'], meaning: 'Threshold in dB.' },
  ratio: { min: 1, max: 20, def: 4, aliases: ['ratio'], meaning: 'Ratio.' },
  attack: { min: 0.1, max: 200, def: 10, unit: 'ms', scale: 'log', aliases: ['attack'], meaning: 'Attack ms.' },
  release: { min: 10, max: 2000, def: 100, unit: 'ms', scale: 'log', aliases: ['release'], meaning: 'Release ms.' },
  gain: { min: -24, max: 24, def: 0, unit: 'db', aliases: ['makeup', 'makeup gain', 'gain'], meaning: 'Makeup gain dB.' },
  mix, bypass } });
t('eq', { name: 'Equalizer', aliases: ['eq', 'equalizer', 'equaliser'], params: {
  f1: { min: 20, max: 20000, def: 200, unit: 'hz', scale: 'log', aliases: ['band 1 frequency', 'low frequency'], meaning: 'Band 1 frequency.' },
  g1: { min: -24, max: 24, def: 0, unit: 'db', aliases: ['band 1 gain', 'low gain', 'lows'], meaning: 'Band 1 gain dB.' },
  q1: { min: 0.1, max: 10, def: 1, aliases: ['band 1 q'], meaning: 'Band 1 Q.' },
  f2: { min: 20, max: 20000, def: 3000, unit: 'hz', scale: 'log', aliases: ['band 2 frequency', 'high frequency'], meaning: 'Band 2 frequency.' },
  g2: { min: -24, max: 24, def: 0, unit: 'db', aliases: ['band 2 gain', 'high gain', 'highs'], meaning: 'Band 2 gain dB.' },
  q2: { min: 0.1, max: 10, def: 1, aliases: ['band 2 q'], meaning: 'Band 2 Q.' }, bypass } });
t('utility', { name: 'Utility', aliases: ['utility', 'mono bass', 'bass mono', 'polarity', 'invert'], params: {
  polarityL: { type: 'bool', def: 0, aliases: ['invert left', 'polarity left'], meaning: 'Invert left.' },
  polarityR: { type: 'bool', def: 0, aliases: ['invert right', 'polarity right'], meaning: 'Invert right.' },
  lpf: { min: 20, max: 20000, def: 20000, unit: 'hz', scale: 'log', aliases: ['utility lpf', 'low pass'], meaning: 'Utility low pass.' },
  hpf: { min: 20, max: 20000, def: 20, unit: 'hz', scale: 'log', aliases: ['utility hpf', 'high pass', 'rumble filter'], meaning: 'Utility high pass.' },
  monoBassFreq: { min: 0, max: 500, def: 120, unit: 'hz', aliases: ['mono bass', 'mono below', 'bass mono'], meaning: 'Frequency below which the signal is mono; 0 is off.' },
  width: { min: 0, max: 2, def: 1, aliases: ['width', 'stereo width'], meaning: 'Stereo width.' },
  pan: { min: -1, max: 1, def: 0, aliases: ['pan'], meaning: 'Pan.' }, mix, bypass } });
t('chorus', { name: 'Chorus', aliases: ['chorus', 'ensemble'], stage: 2, params: {
  rate: { min: 0.01, max: 20, def: 0.4, unit: 'hz', scale: 'log', aliases: ['rate'], meaning: 'Rate.' },
  delay1: { min: 0.1, max: 50, def: 7, unit: 'ms', aliases: ['delay 1'], meaning: 'Delay 1 ms.' },
  delay2: { min: 0.1, max: 50, def: 11, unit: 'ms', aliases: ['delay 2'], meaning: 'Delay 2 ms.' },
  depth: { def: 0.3, aliases: ['depth'], meaning: 'Depth.' }, feedback: { def: 0, aliases: ['feedback'], meaning: 'Feedback.' },
  lp: { min: 200, max: 20000, def: 12000, unit: 'hz', scale: 'log', aliases: ['lp', 'tone'], meaning: 'Low pass.' }, mix: { def: 0.5, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('phaser', { name: 'Phaser', aliases: ['phaser'], stage: 2, params: {
  rate: { min: 0.01, max: 20, def: 0.3, unit: 'hz', scale: 'log', aliases: ['rate'], meaning: 'Rate.' }, depth: { def: 0.5, aliases: ['depth'], meaning: 'Depth.' },
  freq: { min: 20, max: 20000, def: 1000, unit: 'hz', scale: 'log', aliases: ['frequency', 'center'], meaning: 'Centre frequency.' },
  feedback: { def: 0.3, aliases: ['feedback'], meaning: 'Feedback.' }, stages: { type: 'int', min: 2, max: 16, def: 6, aliases: ['stages'], meaning: 'All-pass stages.' },
  mix: { def: 0.5, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('flanger', { name: 'Flanger', aliases: ['flanger', 'flange'], stage: 2, params: {
  rate: { min: 0.01, max: 20, def: 0.25, unit: 'hz', scale: 'log', aliases: ['rate'], meaning: 'Rate.' }, depth: { def: 0.5, aliases: ['depth'], meaning: 'Depth.' },
  feedback: { min: -1, max: 1, def: 0.4, aliases: ['feedback'], meaning: 'Feedback.' }, phase: { min: 0, max: 360, def: 90, unit: 'degrees', aliases: ['phase'], meaning: 'Stereo phase.' },
  mix: { def: 0.5, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('bode', { name: 'Bode frequency shifter', aliases: ['bode', 'frequency shifter', 'freq shifter', 'shifter'], stage: 2, params: {
  shift: { min: -1, max: 1, def: 0, aliases: ['shift'], meaning: 'Shift amount within range.' },
  range: { type: 'enum', enum: ['10', '100', '1000', '10000'], def: '100', aliases: ['range'], meaning: 'Shift range in Hz.' },
  direction: { type: 'enum', enum: ['up', 'down', 'both'], def: 'up', aliases: ['direction'], meaning: 'Shift direction.' },
  width: { def: 0.5, aliases: ['width'], meaning: 'Stereo.' },
  delayDiv: { type: 'enum', enum: ['off', '1/16', '1/8', '1/4'], def: 'off', aliases: ['bode delay'], meaning: 'Feedback delay.' },
  feed: { def: 0, aliases: ['feed', 'feedback'], meaning: 'Feedback.' }, balance: { min: -1, max: 1, def: 0, aliases: ['balance'], meaning: 'Balance.' },
  blur: { def: 0, aliases: ['blur', 'diffusion'], meaning: 'Blur diffusion.' }, mix: { def: 0.5, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('convolve', { name: 'Convolve', aliases: ['convolve', 'convolution', 'impulse', 'ir', 'cabinet', 'cab'], stage: 2, params: {
  ir: { type: 'enum', enum: ['default_hall', 'vintage_plate', 'spring_tank', 'analog_cab'], def: 'default_hall', aliases: ['impulse', 'ir', 'impulse response'], meaning: 'Tap and decay voicing of the 16-tap network: hall, plate, spring or cabinet.' },
  size: { def: 0.5, aliases: ['size'], meaning: 'Stretch.' }, tone: { min: -1, max: 1, def: 0, aliases: ['tone'], meaning: 'Tone tilt.' },
  preDelay: { min: 0, max: 500, def: 0, unit: 'ms', aliases: ['pre delay'], meaning: 'Pre-delay.' }, attack: { def: 0, aliases: ['attack'], meaning: 'IR attack.' },
  damp: { def: 0.3, aliases: ['damp'], meaning: 'Damping.' }, decay: { def: 1, aliases: ['decay'], meaning: 'IR decay.' },
  irGain: { min: -24, max: 24, def: 0, unit: 'db', aliases: ['ir gain'], meaning: 'IR gain dB.' }, mix: { def: 0.3, aliases: mix.aliases, meaning: mix.meaning }, bypass } });
t('splitter_lh', { name: 'Splitter L/H', aliases: ['split lows highs', 'low high split', 'splitter'], stage: 2, kind: 'splitter', params: {
  crossover: { min: 20, max: 20000, def: 210, unit: 'hz', scale: 'log', aliases: ['crossover', 'split frequency'], meaning: 'Low/high crossover.' }, bypass } });
t('splitter_lmh', { name: 'Splitter L/M/H', aliases: ['three band split', 'low mid high split', 'multiband split'], stage: 2, kind: 'splitter', params: {
  low: { min: 20, max: 20000, def: 210, unit: 'hz', scale: 'log', aliases: ['low crossover'], meaning: 'Low/mid crossover.' },
  high: { min: 20, max: 20000, def: 1000, unit: 'hz', scale: 'log', aliases: ['high crossover'], meaning: 'Mid/high crossover.' }, bypass } });
t('splitter_ms', { name: 'Splitter M/S', aliases: ['mid side split', 'm/s split', 'mid side'], stage: 2, kind: 'splitter', params: { bypass } });

templates.matrixRow = { type: 'matrixRow', name: 'Modulation row', kind: 'matrix', stage: 1, params: {
  source: { id: 'source', type: 'enum', enum: catalogs.modSources, def: 'lfo1', aliases: ['source'], meaning: 'Modulation source.' },
  target: { id: 'target', type: 'paramRef', def: null, aliases: ['destination', 'target'], meaning: 'A modulatable parameter id.' },
  amount: { id: 'amount', type: 'float', min: -1, max: 1, def: 0.5, aliases: ['amount', 'depth'], meaning: 'Bipolar amount.' },
  curve: { id: 'curve', type: 'float', min: -1, max: 1, def: 0, aliases: ['curve'], meaning: 'Response curve.' },
  aux: { id: 'aux', type: 'enum', enum: ['none', ...catalogs.modSources], def: 'none', aliases: ['aux', 'aux source'], meaning: 'Aux source scaling the row.' },
  bypass: { id: 'bypass', type: 'bool', min: 0, max: 1, def: 0, aliases: ['bypass'], meaning: 'Row bypassed.' },
} };

const buses = ['main', 'bus1', 'bus2'];

// What dsp/EvoCore.h renders. The validator answers "not built yet" for everything else,
// so a sentence can never report a change the engine ignores. dsp/test/render_test.cpp
// sweeps every built id and every built enum value and fails if the change leaves the
// sound unchanged. Edit this block in the same commit as the engine.
const filterTypesBuilt = [
  'lp_12', 'lp_24', 'hp_12', 'hp_24', 'bp_12', 'notch', 'peak',
  'comb', 'comb_2', 'ladder', 'acid_ladder', 'diode_ladder', 'ladder_dirty',
  'diffusor', 'cmos', 'dj_mixer', 'exp_mm', 'exp_bpf', 'formant',
];
const warpModesBuilt = ['off', 'sync', 'alt_warp', 'filter', 'distortion', 'fm', 'pd', 'am', 'rm'];
const warpSourcesBuilt = ['oscA', 'oscB', 'oscC', 'sub', 'noise'];
const BUILT = {
  ids: [
    /^osc[ABC]\.(on|wavetable|wtPos|oct|semi|fine|coarse|unison\.(count|detune|blend|width)|phase|rand|pan|level|route|warp[12]\.(mode|amount|source))$/,
    /^sub\.(on|shape|oct|level|directOut|pan)$/,
    /^noise\.(on|sample|pitch|level|oneShot|keyTrack|pan|phase)$/,
    /^filter[12]\.(on|type|cutoff|res|drive|driveClean|fat|mix|level|pan)$/, /^filters\.routing$/,
    /^env[1-4]\.(attack|hold|decay|sustain|release|bpm|invertLegato)$/,
    /^lfo([1-9]|10)\.(shape|sync|division|rate|mode|rise|delay|smooth|phase)$/,
    /^macro[1-8]\.value$/,
    /^mix\.(osc[ABC]|sub|noise)\.(level|pan)$/,
    /^mix\.filter[12]\.(route|level)$/,
    /^mix\.(main|bus1|bus2|direct)\.level$/,
    /^master\.level$/,
    /^voice\.(poly|mode|porta\.(time|curve|always))$/,
    /^kb\.(transpose|key|scale|swing)$/,
    /^arp\.(on|shape|division|transposeShift|range|latch|gate|chance|repeats|offset|velocityDecay)$/,
    /^analog\.(drift|warmth|envCurve)$/,
  ],
  values: {
    ...Object.fromEntries(['A', 'B', 'C'].flatMap((L) => [
      [`osc${L}.warp1.mode`, warpModesBuilt], [`osc${L}.warp1.source`, warpSourcesBuilt],
      [`osc${L}.warp2.mode`, warpModesBuilt], [`osc${L}.warp2.source`, warpSourcesBuilt],
    ])),
    'noise.sample': ['white', 'pink', 'brown', 'geiger'],
    'filter1.type': filterTypesBuilt, 'filter2.type': filterTypesBuilt,
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((n) => [
      [`lfo${n}.shape`, ['sine', 'triangle', 'saw_up', 'saw_down', 'square', 'random', 'drawn']],
      [`lfo${n}.mode`, ['trigger', 'envelope', 'off', 'lorenz', 'rossler', 'path']],
    ])),
  },
  // Parameters the engine reads through the modulation matrix (vp or eff), and the sources it computes.
  modTargets: [
    /^osc[ABC]\.(wtPos|oct|semi|fine|coarse|unison\.(detune|blend|width)|pan|level|warp[12]\.amount)$/,
    /^sub\.(level|pan)$/, /^noise\.(level|pitch|pan)$/,
    /^filter[12]\.(cutoff|res|drive|fat|mix|level|pan)$/,
    /^mix\.(osc[ABC]|sub|noise)\.(level|pan)$/, /^mix\.(filter[12]|main|bus1|bus2|direct)\.level$/,
    /^master\.level$/, /^env[1-4]\.(attack|decay|sustain|release)$/,
    /^lfo([1-9]|10)\.(rate|smooth|phase)$/,
    /^analog\.(drift|warmth|envCurve)$/,
  ],
  modSources: [...catalogs.modSources],
  // The engine evaluates these sources once per voice and applies their rows only to targets it reads
  // per voice (EvoCore.h vp()). Every other modTarget is read once for all voices, so a row from a
  // per-voice source into it would do nothing; the validator refuses that pairing. render_test.cpp
  // renders routes in both classes and fails if an accepted one is silent.
  modSourcesPerVoice: ['env1', 'env2', 'env3', 'env4', 'velocity', 'note', 'random', 'voices', 'oscA', 'oscB', 'oscC', 'filter1', 'filter2'],
  modTargetsPerVoice: [
    /^osc[ABC]\.(wtPos|oct|semi|fine|coarse|unison\.(detune|blend|width)|pan|level|warp[12]\.amount)$/,
    /^sub\.(level|pan)$/, /^noise\.(level|pitch|pan)$/,
    /^filter[12]\.(cutoff|res|drive|fat|mix|level|pan)$/,
    /^mix\.(osc[ABC]|sub|noise)\.(level|pan)$/, /^mix\.filter[12]\.level$/,
    /^analog\.(drift|envCurve)$/,
  ],
  templates: {
    distortion: {},
    filter: { values: { type: filterTypesBuilt } },
    hyper: {},
    delay: {},
    reverb: {},
    compressor: {},
    eq: {},
    utility: {},
    chorus: {},
    phaser: {},
    flanger: {},
    bode: {},
    convolve: {},
    splitter_lh: {},
    splitter_lmh: {},
    splitter_ms: {},
  },
  buses: ['main', 'bus1', 'bus2'],
};
for (const q of params) {
  q.implemented = BUILT.ids.some((re) => re.test(q.id));
  q.builtValues = q.implemented && BUILT.values[q.id] ? BUILT.values[q.id] : null;
  q.modTarget = q.implemented && BUILT.modTargets.some((re) => re.test(q.id));
  q.modPerVoice = q.modTarget && BUILT.modTargetsPerVoice.some((re) => re.test(q.id));
}
for (const re of BUILT.modTargetsPerVoice) if (!params.some((q) => q.modPerVoice && re.test(q.id))) throw new Error(`modTargetsPerVoice ${re} matches no built modTarget`);
for (const [type, tpl] of Object.entries(templates)) {
  const b = BUILT.templates[type];
  tpl.implemented = tpl.kind === 'matrix' ? true : !!b;
  for (const [k, d] of Object.entries(tpl.params)) {
    d.implemented = tpl.kind === 'matrix' ? true : !!b && !(b.except ?? []).includes(k);
    d.builtValues = d.implemented && b?.values?.[k] ? b.values[k] : null;
    // The engine moves every number of an effect module through the matrix (EvoCore.h smoothFxSlot) from a source
    // that is the same for all notes; rack_sweep_test.cpp renders a macro route into each one.
    if (tpl.kind === 'fx') d.modTarget = d.implemented && d.type === 'float';
  }
}
catalogs.modSourcesBuilt = BUILT.modSources;
catalogs.modSourcesPerVoice = BUILT.modSourcesPerVoice;
const busesBuilt = BUILT.buses;

// The macro assignments a new instance and "Start over" give (lang/fresh.mjs applies them, lang/gen-cpp.mjs writes them
// for the plugin). Every module added here is neutral with the macros at 0, so the fresh patch sounds as it did
// without them; dsp/test/macro_test.cpp renders that, and each macro alone and all eight at full.
// The filter is the effect rack's DJ filter at its centre (632 Hz), where it passes the signal unchanged; below the
// centre it is a low-pass. Warp 1 on A is FM from B and warp 2 on A and B is distortion, both at amount 0, which
// the engine skips. LFO 1 runs free so its rate can move, and moves nothing until a wobble macro turns up.
const FRESH = {
  statics: {
    'oscA.warp1.mode': 'fm', 'oscA.warp1.source': 'oscB',
    'oscA.warp2.mode': 'distortion', 'oscB.warp2.mode': 'distortion',
    'lfo1.sync': 0,
    'macro1.name': 'Cutoff', 'macro2.name': 'Resonance', 'macro3.name': 'Drive', 'macro4.name': 'Wobble Rate',
    'macro5.name': 'Wobble', 'macro6.name': 'Width', 'macro7.name': 'Space', 'macro8.name': 'Growl',
  },
  fx: { main: [
    { type: 'filter', params: { type: 'dj_mixer', cutoff: 20 * Math.sqrt(1000) } },
    { type: 'hyper', params: { hyperMix: 0, dimMix: 0 } },
    { type: 'reverb', params: { mix: 0 } },
  ] },
  matrix: [
    { source: 'macro1', target: 'fx.main[filter].cutoff', amount: -0.35 },
    { source: 'macro2', target: 'fx.main[filter].res', amount: 0.6 },
    { source: 'macro2', target: 'fx.main[filter].cutoff', amount: -0.15 },
    { source: 'macro3', target: 'oscA.warp2.amount', amount: 0.6 },
    { source: 'macro3', target: 'oscB.warp2.amount', amount: 0.6 },
    { source: 'macro4', target: 'lfo1.rate', amount: 0.15 },
    { source: 'macro4', target: 'fx.main[filter].cutoff', amount: -0.15 },
    { source: 'lfo1', target: 'fx.main[filter].cutoff', amount: -0.1, aux: 'macro4' },
    { source: 'macro5', target: 'fx.main[filter].cutoff', amount: -0.2 },
    { source: 'lfo1', target: 'fx.main[filter].cutoff', amount: -0.15, aux: 'macro5' },
    { source: 'macro6', target: 'fx.main[hyper].dimMix', amount: 0.8 },
    { source: 'macro7', target: 'fx.main[reverb].mix', amount: 0.35 },
    { source: 'macro8', target: 'oscA.warp1.amount', amount: 0.5 },
  ],
};

// Move descriptions come from the clause list the moves themselves carry (validate.mjs MOVE_CLAUSES).
const moves = Object.fromEntries(Object.entries(MOVE_CLAUSES).map(([name, clauses]) => [name, clauses.join(', ')]));

const out = {
  schemaVersion: '2026-11-03', source: 'EVO parameter inventory, wavetable synth feature set',
  stages: { 1: 'first engine build', 2: 'second wave', 3: 'later (sample family, arp, clip)' },
  buses, busesBuilt, params, templates, catalogs, moves, fresh: FRESH,
};
mkdirSync(join(here, 'schema'), { recursive: true });
writeFileSync(join(here, 'schema', 'params.json'), JSON.stringify(out, null, 1));

const byStage = {}; const byModule = {};
for (const q of params) { byStage[q.stage] = (byStage[q.stage] ?? 0) + 1; byModule[q.module] = (byModule[q.module] ?? 0) + 1; }
const tplCount = Object.values(templates).reduce((a, tpl) => a + Object.keys(tpl.params).length, 0);
console.log(`params.json written: ${params.length} static parameters, ${Object.keys(templates).length} templates holding ${tplCount} slot parameters`);
console.log('by stage', byStage);
console.log('by module', byModule);
const built = params.filter((q) => q.implemented).length;
const builtTpl = Object.values(templates).filter((tpl) => tpl.kind !== 'matrix' && tpl.implemented).length;
console.log(`built in the engine: ${built} of ${params.length} static parameters, ${builtTpl} of ${Object.keys(templates).length - 1} rack modules, buses ${busesBuilt.join(', ')}, ${BUILT.modSources.length} of ${catalogs.modSources.length} modulation sources`);
