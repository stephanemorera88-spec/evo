// Verified 20-patch starter factory preset bank for EVO.
// Pure ES module (no Node I/O) so both offline verification scripts and the
// WKWebView UI can build, inspect, and validate presets against params.json.
//
// Starts from the 8 sounding showcase patches in creatures/tracks/*.patch.json
// and adds 12 original stage-ready patches spanning the full sonic and visual
// trait space of alive-3d across six categories:
//   Bass, Wobble, Pad, Pluck, Lead, Texture.

import {
  defaultPatch,
  validateAndResolve,
  lookup,
  getPath,
  perVoiceMismatch,
  macroRowsOf,
  isSplitterType,
} from './validate.mjs';
import {
  ensurePatchShape,
  createEngineCodec,
  ENGINE_BUSES,
  MAX_SLOTS,
  MAX_ROWS,
} from './engine-codec.mjs';

export const FACTORY_PRESET_CATEGORIES = Object.freeze([
  'Bass',
  'Wobble',
  'Pad',
  'Pluck',
  'Lead',
  'Texture',
]);

const PRESET_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SPLITTER_MAX_BAND = Object.freeze({ splitter_lh: 2, splitter_lmh: 3, splitter_ms: 2 });

// Declarative helper constructors converted into validated Operations.
const set = (entries) =>
  Object.entries(entries).map(([target, value]) => ({ op: 'set', target, value }));

const fx = (module, withParams = {}, extra = {}) => ({
  op: 'insert',
  module,
  bus: extra.bus ?? 'main',
  ...(extra.band != null ? { band: extra.band } : {}),
  ...(extra.splitterIndex != null ? { splitterIndex: extra.splitterIndex } : {}),
  with: withParams,
});

const mod = (source, target, amount, extra = {}) => ({
  op: 'addRow',
  source,
  target,
  amount,
  curve: extra.curve ?? 0,
  aux: extra.aux ?? 'none',
  bypass: extra.bypass ?? 0,
});

const macros = (defs) =>
  defs.flatMap(([num, label, rows]) => [
    {
      op: 'macro',
      macro: `macro${num}`,
      label,
      rows: rows.map(([target, amount, source]) =>
        source ? { source, target, amount } : { target, amount },
      ),
    },
  ]);

export const FACTORY_PRESET_SPECS = Object.freeze([
  // =========================================================================
  // BASS (3 originals: deep obsidian sub, molten reese, multiband fold bass)
  // =========================================================================
  Object.freeze({
    id: 'obsidian-sub',
    name: 'Deep Obsidian Sub',
    category: 'Bass',
    sourceTrack: null,
    auditionNotes: Object.freeze([36]),
    description:
      'Dark club sub and warm overtone body under a 290 Hz ladder filter; closes the glass into amber-lit obsidian.',
    ops: [
      ...set({
        'voice.mode': 'mono',
        'voice.porta.time': 35,
        'oscA.wavetable': 'sub_chest',
        'oscA.wtPos': 0.65,
        'oscA.oct': -1,
        'oscA.unison.count': 2,
        'oscA.unison.detune': 0.08,
        'oscA.unison.width': 0,
        'oscA.level': 0.82,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0.08,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'default_shapes',
        'oscB.wtPos': 0.66,
        'oscB.oct': 0,
        'oscB.level': 0.44,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.62,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'ladder',
        'filter1.cutoff': 290,
        'filter1.res': 0.24,
        'filter1.drive': 0.22,
        'filter1.fat': 0.6,
        'env1.attack': 4,
        'env1.decay': 480,
        'env1.sustain': 0.8,
        'env1.release': 170,
        'env2.attack': 2,
        'env2.decay': 160,
        'env2.sustain': 0,
        'env2.release': 110,
        'lfo1.sync': 0,
        'lfo1.rate': 1.2,
        'analog.warmth': 0.46,
        'analog.drift': 0.08,
        'analog.envCurve': 0.65,
        'master.level': 0.74,
      }),
      fx('distortion', { mode: 'tube', drive: 0.18, mix: 0.42 }),
      fx('utility', { monoBassFreq: 180, width: 0 }),
      fx('reverb', { mode: 'plate', size: 0.38, lowCut: 280, mix: 0 }),
      mod('env2', 'filter1.cutoff', 0.24),
      ...macros([
        [1, 'Sub Weight', [['sub.level', 0.28], ['filter1.fat', 0.35]]],
        [2, 'Aperture', [['filter1.cutoff', 0.38]]],
        [3, 'Tube Harmonics', [['fx.main[0].drive', 0.52], ['filter1.drive', 0.35]]],
        [4, 'Transient Knock', [['env2.decay', 0.25], ['oscB.level', 0.32]]],
        [5, 'Sub Pulse', [['filter1.cutoff', 0.28, 'lfo1']]],
        [6, 'Pulse Speed', [['lfo1.rate', 0.28]]],
        [7, 'Dark Room', [['fx.main[2].mix', 0.24], ['analog.warmth', 0.35]]],
        [8, 'FM Growl', [['oscA.warp1.amount', 0.42]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'molten-reese',
    name: 'Molten Reese',
    category: 'Bass',
    sourceTrack: null,
    auditionNotes: Object.freeze([36]),
    description:
      'Seven-voice detuned brass Reese driven through dirty ladder heat with rock-solid mono sub anchor.',
    ops: [
      ...set({
        'voice.mode': 'legato',
        'voice.porta.time': 65,
        'oscA.wavetable': 'brass',
        'oscA.wtPos': 0.58,
        'oscA.oct': -1,
        'oscA.unison.count': 7,
        'oscA.unison.detune': 0.34,
        'oscA.unison.width': 0.82,
        'oscA.level': 0.78,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0.14,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'analog_saw_pwm',
        'oscB.wtPos': 0.22,
        'oscB.oct': -1,
        'oscB.fine': 9,
        'oscB.unison.count': 5,
        'oscB.unison.detune': 0.28,
        'oscB.unison.width': 0.75,
        'oscB.level': 0.66,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.62,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'ladder_dirty',
        'filter1.cutoff': 1050,
        'filter1.res': 0.36,
        'filter1.drive': 0.56,
        'filter1.fat': 0.55,
        'filter2.on': 1,
        'filter2.type': 'hp_12',
        'filter2.cutoff': 62,
        'env1.attack': 12,
        'env1.decay': 900,
        'env1.sustain': 0.9,
        'env1.release': 240,
        'lfo1.sync': 0,
        'lfo1.rate': 0.65,
        'analog.warmth': 0.62,
        'analog.drift': 0.28,
        'master.level': 0.74,
      }),
      fx('distortion', { mode: 'tube', drive: 0.76, mix: 0.82 }),
      fx('hyper', { rate: 0.35, detune: 0.32, unison: 4, hyperMix: 0.35, dimSize: 0.48, dimMix: 0.45 }),
      fx('utility', { monoBassFreq: 160, width: 1.12 }),
      fx('reverb', { mode: 'plate', size: 0.42, lowCut: 260, mix: 0 }),
      mod('lfo1', 'filter1.cutoff', 0.14),
      ...macros([
        [1, 'Cutoff', [['filter1.cutoff', 0.36]]],
        [2, 'Molten Heat', [['fx.main[0].drive', 0.22], ['filter1.drive', 0.35]]],
        [3, 'Reese Spread', [['oscA.unison.detune', 0.35], ['oscB.unison.detune', 0.35]]],
        [4, 'Analog Slop', [['analog.drift', 0.48], ['analog.warmth', 0.3]]],
        [5, 'Surge Rate', [['lfo1.rate', 0.25]]],
        [6, 'Wing Width', [['fx.main[1].dimMix', 0.45], ['oscA.unison.width', 0.18]]],
        [7, 'Dark Plate', [['fx.main[3].mix', 0.28]]],
        [8, 'FM Tear', [['oscA.warp1.amount', 0.42]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'multiband-fold-bass',
    name: 'Multiband Fold Bass',
    category: 'Bass',
    sourceTrack: null,
    auditionNotes: Object.freeze([36]),
    description:
      'Low/high crossover bass keeping clean sub weight below 190 Hz while sine-folding and chorusing upper harmonics.',
    ops: [
      ...set({
        'voice.mode': 'mono',
        'voice.porta.time': 25,
        'oscA.wavetable': 'growl',
        'oscA.wtPos': 0.36,
        'oscA.oct': -1,
        'oscA.unison.count': 3,
        'oscA.unison.detune': 0.2,
        'oscA.unison.width': 0.65,
        'oscA.level': 0.85,
        'oscA.warp1.mode': 'distortion',
        'oscA.warp1.amount': 0.18,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'analog_saw_pwm',
        'oscB.wtPos': 0.35,
        'oscB.oct': 0,
        'oscB.semi': 7,
        'oscB.level': 0.42,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.55,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'lp_24',
        'filter1.cutoff': 2400,
        'filter1.res': 0.32,
        'filter1.drive': 0.22,
        'env1.attack': 3,
        'env1.decay': 420,
        'env1.sustain': 0.78,
        'env1.release': 140,
        'env2.attack': 2,
        'env2.decay': 210,
        'env2.sustain': 0,
        'env2.release': 100,
        'lfo1.sync': 0,
        'lfo1.rate': 2.4,
        'master.level': 0.74,
      }),
      fx('splitter_lh', { crossover: 190 }),
      fx('compressor', { threshold: -16, ratio: 2.8, attack: 18, release: 90, mix: 0.55 }, { band: 1, splitterIndex: 0 }),
      fx('distortion', { mode: 'sin_fold', drive: 0.44, mix: 0.72 }, { band: 2, splitterIndex: 0 }),
      fx('chorus', { rate: 0.55, depth: 0.38, mix: 0.42 }, { band: 2, splitterIndex: 0 }),
      fx('utility', { monoBassFreq: 190, width: 1.15 }),
      mod('env2', 'oscA.wtPos', 0.38),
      mod('env2', 'filter1.cutoff', 0.24),
      ...macros([
        [1, 'Cutoff', [['filter1.cutoff', 0.32]]],
        [2, 'Fold Drive', [['fx.main[2].drive', 0.38], ['oscA.warp1.amount', 0.35]]],
        [3, 'Filter Bite', [['filter1.res', 0.42], ['filter1.drive', 0.4]]],
        [4, 'Growl Morph', [['oscA.wtPos', 0.45]]],
        [5, 'Ripples', [['oscA.wtPos', 0.32, 'lfo1']]],
        [6, 'Upper Chorus', [['fx.main[3].mix', 0.45], ['fx.main[3].depth', 0.3]]],
        [7, 'Low Glue', [['fx.main[1].ratio', 0.35], ['sub.level', 0.22]]],
        [8, 'Fifth Harmonic', [['oscB.level', 0.42]]],
      ]),
    ],
  }),

  // =========================================================================
  // WOBBLE (1 track showcase: bass-lfo + 2 originals: formant growl, triplet)
  // =========================================================================
  Object.freeze({
    id: 'emerald-wobble',
    name: 'Emerald Pulse Wobble',
    category: 'Wobble',
    sourceTrack: 'bass-lfo',
    auditionNotes: Object.freeze([36]),
    description:
      'Resonant 24 dB low-pass bass pulsed by a 1.4 Hz LFO; lights the emerald quartz crown and spine veins.',
    ops: [
      ...set({
        'oscA.unison.count': 3,
        'oscA.unison.detune': 0.16,
        'oscA.unison.width': 0.45,
        'oscA.level': 0.88,
        'oscA.route': 'filter1',
        'oscB.fine': 7,
        'oscB.level': 0.68,
        'oscB.route': 'filter1',
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'oscA.warp2.mode': 'distortion',
        'oscA.warp2.amount': 0,
        'sub.level': 0.62,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'lp_24',
        'filter1.cutoff': 420,
        'filter1.res': 0.48,
        'lfo1.sync': 0,
        'lfo1.rate': 1.4,
        'master.level': 0.74,
      }),
      fx('hyper', { hyperMix: 0, dimMix: 0 }),
      fx('reverb', { mode: 'plate', lowCut: 220, mix: 0 }),
      fx('utility', { monoBassFreq: 150 }),
      mod('lfo1', 'filter1.cutoff', 0.45),
      ...macros([
        [1, 'Cutoff', [['filter1.cutoff', 0.36]]],
        [2, 'Resonance', [['filter1.res', 0.38]]],
        [3, 'Warp Grit', [['oscA.warp2.amount', 0.58], ['filter1.drive', 0.45]]],
        [4, 'Wobble Rate', [['lfo1.rate', 0.28]]],
        [5, 'Wobble Depth', [['filter1.cutoff', 0.25, 'lfo1']]],
        [6, 'Wing Spread', [['fx.main[0].dimMix', 0.65]]],
        [7, 'Plate Tail', [['fx.main[1].mix', 0.3]]],
        [8, 'FM Growl', [['oscA.warp1.amount', 0.48]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'formant-throat-growl',
    name: 'Formant Throat Growl',
    category: 'Wobble',
    sourceTrack: null,
    auditionNotes: Object.freeze([36]),
    description:
      'Synced eighth-note formant bass with FM throat modulation, cyan viscosity waves, and spiral petals.',
    ops: [
      ...set({
        'oscA.wavetable': 'growl',
        'oscA.wtPos': 0.42,
        'oscA.oct': -1,
        'oscA.unison.count': 4,
        'oscA.unison.detune': 0.22,
        'oscA.unison.width': 0.68,
        'oscA.level': 0.84,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0.32,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'vocal_formant',
        'oscB.wtPos': 0.5,
        'oscB.oct': 0,
        'oscB.level': 0.48,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.56,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'formant',
        'filter1.cutoff': 1050,
        'filter1.res': 0.54,
        'filter1.drive': 0.32,
        'lfo1.shape': 'saw_down',
        'lfo1.sync': 1,
        'lfo1.division': '1/8',
        'lfo2.sync': 0,
        'lfo2.rate': 3.2,
        'master.level': 0.74,
      }),
      fx('distortion', { mode: 'tube', drive: 0.42, mix: 0.68 }),
      fx('chorus', { rate: 0.45, depth: 0.28, mix: 0.24 }),
      fx('utility', { monoBassFreq: 155, width: 1.15 }),
      mod('lfo1', 'filter1.cutoff', 0.42),
      mod('lfo1', 'oscA.wtPos', 0.32),
      ...macros([
        [1, 'Vowel Shift', [['filter1.cutoff', 0.35], ['oscB.wtPos', 0.4]]],
        [2, 'Throat Res', [['filter1.res', 0.35]]],
        [3, 'FM Bite', [['oscA.warp1.amount', 0.42]]],
        [4, 'Tube Drive', [['fx.main[0].drive', 0.42]]],
        [5, 'Flutter LFO', [['oscB.wtPos', 0.38, 'lfo2']]],
        [6, 'Flutter Speed', [['lfo2.rate', 0.26]]],
        [7, 'Chorus Jaw', [['fx.main[1].mix', 0.42], ['fx.main[1].depth', 0.35]]],
        [8, 'Stereo Spread', [['oscA.unison.width', 0.3], ['fx.main[2].width', 0.25]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'triplet-cmos-wobble',
    name: 'Triplet CMOS Wobble',
    category: 'Wobble',
    sourceTrack: null,
    auditionNotes: Object.freeze([38]),
    description:
      'Hard-synced PWM oscillator chopping through a gritty CMOS filter on 1/8T triplets with stereo phaser.',
    ops: [
      ...set({
        'oscA.wavetable': 'analog_saw_pwm',
        'oscA.wtPos': 0.48,
        'oscA.oct': -1,
        'oscA.unison.count': 5,
        'oscA.unison.detune': 0.25,
        'oscA.unison.width': 0.76,
        'oscA.level': 0.84,
        'oscA.warp1.mode': 'sync',
        'oscA.warp1.amount': 0.36,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'default_shapes',
        'oscB.wtPos': 0.66,
        'oscB.oct': 0,
        'oscB.fine': -8,
        'oscB.level': 0.42,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.52,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'cmos',
        'filter1.cutoff': 620,
        'filter1.res': 0.58,
        'filter1.drive': 0.36,
        'lfo1.shape': 'triangle',
        'lfo1.sync': 1,
        'lfo1.division': '1/8T',
        'lfo2.sync': 0,
        'lfo2.rate': 0.45,
        'master.level': 0.72,
      }),
      fx('phaser', { rate: 0.35, depth: 0.52, freq: 920, feedback: 0.42, stages: 6, mix: 0.38 }),
      fx('distortion', { mode: 'tube', drive: 0.28, mix: 0.52 }),
      fx('utility', { monoBassFreq: 155 }),
      mod('lfo1', 'filter1.cutoff', 0.48),
      mod('lfo1', 'oscA.warp1.amount', 0.24),
      ...macros([
        [1, 'CMOS Cutoff', [['filter1.cutoff', 0.36]]],
        [2, 'CMOS Scream', [['filter1.res', 0.32], ['filter1.drive', 0.35]]],
        [3, 'Sync Sweep', [['oscA.warp1.amount', 0.45]]],
        [4, 'Pulse Width', [['oscA.wtPos', 0.42]]],
        [5, 'Phaser Swirl', [['fx.main[0].mix', 0.45], ['fx.main[0].feedback', 0.3]]],
        [6, 'Swirl Speed', [['fx.main[0].rate', 0.35], ['lfo2.rate', 0.25]]],
        [7, 'Tube Grit', [['fx.main[1].drive', 0.48]]],
        [8, 'Octave Layer', [['oscB.level', 0.42]]],
      ]),
    ],
  }),

  // =========================================================================
  // PAD (1 track showcase: chord-reverb + 3 originals: shimmer, brass, opal)
  // =========================================================================
  Object.freeze({
    id: 'twin-mandala-pad',
    name: 'Twin Mandala Pad',
    category: 'Pad',
    sourceTrack: 'chord-reverb',
    auditionNotes: Object.freeze([48, 52, 55, 59]),
    description:
      'Slow-blooming unison chord pad in a deep hall; unfolds the two-note opal ring into twelve-fold mandala symmetry.',
    ops: [
      ...set({
        'oscA.unison.count': 4,
        'oscA.unison.detune': 0.22,
        'oscA.unison.width': 0.75,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'oscA.route': 'filter1',
        'oscB.route': 'filter1',
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.cutoff': 3400,
        'filter1.res': 0.2,
        'env1.attack': 1800,
        'env1.decay': 1500,
        'env1.sustain': 0.72,
        'env1.release': 2200,
        'lfo1.sync': 0,
        'lfo1.rate': 0.35,
        'master.level': 0.64,
      }),
      fx('reverb', { mode: 'hall', size: 0.78, mix: 0.45 }),
      fx('chorus', { rate: 0.28, depth: 0.35, mix: 0 }),
      fx('utility', { monoBassFreq: 145 }),
      ...macros([
        [1, 'Glass Veil', [['filter1.cutoff', -0.34]]],
        [2, 'Petal Resonance', [['filter1.res', 0.48]]],
        [3, 'Analog Warmth', [['analog.warmth', 0.55], ['analog.drift', 0.35]]],
        [4, 'Slow Breath', [['filter1.cutoff', 0.22, 'lfo1']]],
        [5, 'Breath Rate', [['lfo1.rate', 0.22]]],
        [6, 'Ensemble', [['fx.main[1].mix', 0.48], ['oscA.unison.width', 0.2]]],
        [7, 'Cathedral Size', [['fx.main[0].mix', 0.32], ['fx.main[0].size', 0.18]]],
        [8, 'Crystal Harmonics', [['oscA.warp1.amount', 0.36]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'wide-hyper-shimmer',
    name: 'Wide Hyper Shimmer',
    category: 'Pad',
    sourceTrack: null,
    auditionNotes: Object.freeze([48, 55, 60, 64]),
    description:
      'Three-oscillator choir, bell, and brass pad stretched wide by Hyper/Dimension, Bode shimmer, and nitrous hall.',
    ops: [
      ...set({
        'oscA.wavetable': 'vocal_formant',
        'oscA.wtPos': 0.32,
        'oscA.unison.count': 5,
        'oscA.unison.detune': 0.24,
        'oscA.unison.width': 0.9,
        'oscA.level': 0.72,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'fm_bell',
        'oscB.wtPos': 0.45,
        'oscB.oct': 1,
        'oscB.unison.count': 3,
        'oscB.unison.detune': 0.18,
        'oscB.unison.width': 0.85,
        'oscB.level': 0.42,
        'oscB.route': 'filter1',
        'oscC.on': 1,
        'oscC.wavetable': 'brass',
        'oscC.wtPos': 0.4,
        'oscC.oct': -1,
        'oscC.level': 0.5,
        'oscC.route': 'filter1',
        'sub.on': 0,
        'filter1.on': 1,
        'filter1.type': 'lp_12',
        'filter1.cutoff': 6200,
        'filter1.res': 0.18,
        'env1.attack': 620,
        'env1.decay': 1400,
        'env1.sustain': 0.84,
        'env1.release': 1900,
        'lfo1.sync': 0,
        'lfo1.rate': 0.22,
        'analog.warmth': 0.32,
        'analog.drift': 0.22,
        'master.level': 0.68,
      }),
      fx('hyper', { rate: 0.42, detune: 0.36, unison: 5, hyperMix: 0.52, dimSize: 0.68, dimMix: 0.78 }),
      fx('bode', { range: '10', direction: 'both', shift: 0.16, width: 0.85, blur: 0.55, mix: 0.26 }),
      fx('reverb', { mode: 'nitrous', size: 0.86, preDelay: 24, damp: 0.22, lowCut: 180, width: 1, mix: 0.48 }),
      fx('utility', { monoBassFreq: 150, width: 1.2 }),
      mod('lfo1', 'oscA.wtPos', 0.28),
      ...macros([
        [1, 'Horizon Cutoff', [['filter1.cutoff', 0.28]]],
        [2, 'Choir Morph', [['oscA.wtPos', 0.45]]],
        [3, 'Bell Octave', [['oscB.level', 0.38], ['oscB.wtPos', 0.35]]],
        [4, 'Bode Detune', [['fx.main[1].mix', 0.38], ['fx.main[1].shift', 0.25]]],
        [5, 'Tide Rate', [['lfo1.rate', 0.22]]],
        [6, 'Hyper Wings', [['fx.main[0].dimMix', 0.2], ['fx.main[0].hyperMix', 0.32]]],
        [7, 'Nitrous Space', [['fx.main[2].mix', 0.32], ['fx.main[2].size', 0.12]]],
        [8, 'Low Foundation', [['oscC.level', 0.36]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'vintage-analog-brass',
    name: 'Vintage Analog Brass',
    category: 'Pad',
    sourceTrack: null,
    auditionNotes: Object.freeze([48, 52, 55, 60]),
    description:
      'Warm VCO drift, RC capacitor swell, and fat ladder brass bathed in ensemble chorus and vintage plate.',
    ops: [
      ...set({
        'oscA.wavetable': 'brass',
        'oscA.wtPos': 0.62,
        'oscA.unison.count': 4,
        'oscA.unison.detune': 0.19,
        'oscA.unison.width': 0.65,
        'oscA.level': 0.76,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'analog_saw_pwm',
        'oscB.wtPos': 0.35,
        'oscB.fine': -7,
        'oscB.unison.count': 2,
        'oscB.unison.detune': 0.14,
        'oscB.unison.width': 0.55,
        'oscB.level': 0.62,
        'oscB.route': 'filter1',
        'sub.on': 0,
        'noise.on': 1,
        'noise.sample': 'pink',
        'noise.level': 0.04,
        'filter1.on': 1,
        'filter1.type': 'ladder',
        'filter1.cutoff': 1550,
        'filter1.res': 0.26,
        'filter1.drive': 0.24,
        'filter1.fat': 0.58,
        'env1.attack': 240,
        'env1.decay': 1100,
        'env1.sustain': 0.78,
        'env1.release': 1250,
        'env2.attack': 320,
        'env2.decay': 950,
        'env2.sustain': 0.35,
        'env2.release': 900,
        'lfo1.sync': 0,
        'lfo1.rate': 4.8,
        'lfo1.delay': 350,
        'lfo1.rise': 450,
        'analog.warmth': 0.74,
        'analog.drift': 0.52,
        'analog.envCurve': 0.88,
        'master.level': 0.68,
      }),
      fx('distortion', { mode: 'tube', drive: 0.24, mix: 0.48 }),
      fx('chorus', { rate: 0.36, delay1: 8, delay2: 13, depth: 0.42, lp: 9500, mix: 0.42 }),
      fx('reverb', { mode: 'vintage', size: 0.64, preDelay: 18, damp: 0.48, lowCut: 160, mix: 0.32 }),
      fx('utility', { monoBassFreq: 145 }),
      mod('env2', 'filter1.cutoff', 0.28),
      mod('lfo1', 'oscA.fine', 0.08),
      mod('lfo1', 'oscB.fine', 0.08),
      ...macros([
        [1, 'Brass Brilliance', [['filter1.cutoff', 0.36]]],
        [2, 'Ladder Fat', [['filter1.res', 0.32], ['filter1.fat', 0.35]]],
        [3, 'Tape Saturation', [['analog.warmth', 0.25], ['fx.main[0].drive', 0.38]]],
        [4, 'VCO Drift', [['analog.drift', 0.42]]],
        [5, 'Vibrato Depth', [['oscA.fine', 0.14, 'lfo1'], ['oscB.fine', 0.14, 'lfo1']]],
        [6, 'Ensemble Chorus', [['fx.main[1].mix', 0.38], ['fx.main[1].depth', 0.3]]],
        [7, 'Vintage Hall', [['fx.main[2].mix', 0.35]]],
        [8, 'Swell Attack', [['env1.attack', 0.24], ['env2.attack', 0.24]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'opal-vortex-veil',
    name: 'Opal Vortex Veil',
    category: 'Pad',
    sourceTrack: null,
    auditionNotes: Object.freeze([48, 55]),
    description:
      'Phase-distorted duet pad tuned to 50 percent warp; illuminates the opal dome spiral arms with Lorenz motion.',
    ops: [
      ...set({
        'oscA.wavetable': 'vocal_formant',
        'oscA.wtPos': 0.42,
        'oscA.unison.count': 4,
        'oscA.unison.detune': 0.18,
        'oscA.unison.width': 0.82,
        'oscA.level': 0.78,
        'oscA.warp1.mode': 'pd',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0.5,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'fm_bell',
        'oscB.wtPos': 0.55,
        'oscB.oct': 1,
        'oscB.level': 0.52,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.34,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'diffusor',
        'filter1.cutoff': 3800,
        'filter1.res': 0.44,
        'env1.attack': 420,
        'env1.decay': 1300,
        'env1.sustain': 0.8,
        'env1.release': 1750,
        'lfo1.mode': 'lorenz',
        'lfo1.sync': 0,
        'lfo1.rate': 0.85,
        'master.level': 0.72,
      }),
      fx('delay', { mode: 'pingpong', sync: 1, divL: '1/4D', divR: '1/8', feedback: 0.4, freq: 3200, mix: 0.24 }),
      fx('reverb', { mode: 'basin', size: 0.82, preDelay: 22, damp: 0.26, lowCut: 190, mix: 0.46 }),
      fx('utility', { monoBassFreq: 150 }),
      mod('lfo1', 'oscA.wtPos', 0.32),
      mod('lfo1', 'filter1.cutoff', 0.18),
      ...macros([
        [1, 'Diffusor Focus', [['filter1.cutoff', 0.34]]],
        [2, 'Dispersion Res', [['filter1.res', 0.38]]],
        [3, 'Vortex Twist', [['oscA.warp1.amount', 0.35]]],
        [4, 'Lorenz Speed', [['lfo1.rate', 0.28]]],
        [5, 'Bell Overtone', [['oscB.level', 0.36], ['oscB.wtPos', 0.35]]],
        [6, 'Ping-Pong Echo', [['fx.main[0].mix', 0.34], ['fx.main[0].feedback', 0.25]]],
        [7, 'Basin Depth', [['fx.main[1].mix', 0.32], ['fx.main[1].size', 0.15]]],
        [8, 'Opal Width', [['oscA.unison.width', 0.18], ['oscA.unison.detune', 0.28]]],
      ]),
    ],
  }),

  // =========================================================================
  // PLUCK (2 track showcases: plucked-breath, driven-skin + 1 FM pluck)
  // =========================================================================
  Object.freeze({
    id: 'plucked-breath',
    name: 'Plucked Breath',
    category: 'Pluck',
    sourceTrack: 'plucked-breath',
    auditionNotes: Object.freeze([60]),
    description:
      'Snappy 215 ms decay glass pluck that expands the organism shell on each transient and settles cleanly.',
    ops: [
      ...set({
        'oscA.route': 'filter1',
        'oscB.route': 'filter1',
        'oscA.level': 0.92,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'filter1.on': 1,
        'filter1.cutoff': 2800,
        'filter1.res': 0.25,
        'env1.attack': 9,
        'env1.decay': 215,
        'env1.sustain': 0,
        'env1.release': 140,
        'lfo1.sync': 0,
        'lfo1.rate': 3.5,
        'master.level': 0.78,
      }),
      fx('delay', { mode: 'pingpong', sync: 1, divL: '1/8D', divR: '1/8', feedback: 0.32, mix: 0 }),
      fx('reverb', { mode: 'plate', size: 0.56, mix: 0 }),
      ...macros([
        [1, 'Brightness', [['filter1.cutoff', 0.36]]],
        [2, 'Resonance', [['filter1.res', 0.45]]],
        [3, 'Body Decay', [['env1.decay', 0.28], ['env1.release', 0.22]]],
        [4, 'FM Chime', [['oscA.warp1.amount', 0.42]]],
        [5, 'Shimmer Mod', [['filter1.cutoff', 0.24, 'lfo1']]],
        [6, 'Warmth', [['analog.warmth', 0.55]]],
        [7, 'Dotted Echo', [['fx.main[0].mix', 0.35]]],
        [8, 'Plate Halo', [['fx.main[1].mix', 0.36]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'crystalline-fm-pluck',
    name: 'Crystalline FM Pluck',
    category: 'Pluck',
    sourceTrack: null,
    auditionNotes: Object.freeze([60]),
    description:
      'Glassy FM bell pluck with snappy envelope strike, ice-blue crystal facets, ping-pong echo, and plate bloom.',
    ops: [
      ...set({
        'oscA.wavetable': 'default_shapes',
        'oscA.wtPos': 0.33,
        'oscA.unison.count': 3,
        'oscA.unison.detune': 0.14,
        'oscA.unison.width': 0.76,
        'oscA.level': 0.88,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0.46,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'fm_bell',
        'oscB.wtPos': 0.55,
        'oscB.oct': 1,
        'oscB.semi': 7,
        'oscB.level': 0.68,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.32,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'lp_12',
        'filter1.cutoff': 9200,
        'filter1.res': 0.32,
        'env1.attack': 2,
        'env1.decay': 420,
        'env1.sustain': 0,
        'env1.release': 280,
        'env2.attack': 1,
        'env2.decay': 140,
        'env2.sustain': 0,
        'env2.release': 90,
        'lfo1.sync': 0,
        'lfo1.rate': 2.2,
        'analog.envCurve': 0.25,
        'master.level': 0.78,
      }),
      fx('delay', { mode: 'pingpong', sync: 1, divL: '1/8D', divR: '1/4', feedback: 0.38, freq: 4200, mix: 0.28 }),
      fx('reverb', { mode: 'plate', size: 0.66, preDelay: 14, damp: 0.2, lowCut: 240, mix: 0.34 }),
      fx('utility', { monoBassFreq: 150 }),
      mod('env2', 'filter1.cutoff', 0.28),
      mod('env2', 'oscA.warp1.amount', 0.28),
      ...macros([
        [1, 'Crystal Tone', [['filter1.cutoff', 0.24]]],
        [2, 'Quartz Strike', [['oscA.warp1.amount', 0.38]]],
        [3, 'Bell Frame', [['oscA.wtPos', 0.42], ['oscB.wtPos', 0.4]]],
        [4, 'Ring Sustain', [['env1.decay', 0.3], ['env1.release', 0.28]]],
        [5, 'Prism Vibrato', [['oscA.fine', 0.16, 'lfo1']]],
        [6, 'Stereo Facets', [['oscA.unison.width', 0.24], ['oscA.unison.detune', 0.24]]],
        [7, 'Ping-Pong Mix', [['fx.main[0].mix', 0.34], ['fx.main[0].feedback', 0.25]]],
        [8, 'Plate Shimmer', [['fx.main[1].mix', 0.36], ['fx.main[1].size', 0.22]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'driven-skin-pluck',
    name: 'Driven Skin Pluck',
    category: 'Pluck',
    sourceTrack: 'driven-skin',
    auditionNotes: Object.freeze([72]),
    description:
      'High-passed six-voice unison and noise transient into hot overdrive; flashes ruby veins with zero brittle strain.',
    ops: [
      ...set({
        'oscA.level': 0.58,
        'oscA.unison.count': 6,
        'oscA.unison.detune': 0.35,
        'oscA.unison.width': 0.28,
        'oscA.warp1.mode': 'sync',
        'oscA.warp1.amount': 0,
        'oscA.route': 'filter1',
        'oscB.on': 0,
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -2,
        'sub.level': 0.24,
        'sub.directOut': 1,
        'noise.on': 1,
        'noise.level': 0.34,
        'filter1.on': 1,
        'filter1.type': 'hp_12',
        'filter1.cutoff': 1550,
        'filter1.res': 0.22,
        'env1.attack': 1,
        'env1.decay': 175,
        'env1.sustain': 0,
        'env1.release': 105,
        'lfo1.sync': 0,
        'lfo1.rate': 4.5,
        'master.level': 0.8,
      }),
      fx('distortion', { mode: 'overdrive', drive: 0.85, mix: 1 }),
      fx('reverb', { mode: 'vintage', size: 0.42, lowCut: 320, mix: 0 }),
      fx('eq', { f1: 360, g1: -14, q1: 1.1, f2: 5200, g2: 3.5, q2: 0.8 }),
      ...macros([
        [1, 'High-Pass Cut', [['filter1.cutoff', -0.28]]],
        [2, 'Ember Drive', [['fx.main[0].drive', 0.15], ['filter1.drive', 0.45]]],
        [3, 'Breath Noise', [['noise.level', 0.42]]],
        [4, 'Snap Length', [['env1.decay', 0.26], ['env1.release', 0.22]]],
        [5, 'Sync Bite', [['oscA.warp1.amount', 0.45]]],
        [6, 'Unison Spread', [['oscA.unison.width', 0.65], ['oscA.unison.detune', 0.25]]],
        [7, 'Flutter Cut', [['filter1.cutoff', 0.25, 'lfo1']]],
        [8, 'Room Slap', [['fx.main[1].mix', 0.34]]],
      ]),
    ],
  }),

  // =========================================================================
  // LEAD (1 original: acid-diode-lead + 3 track showcases: formant, hyper, dry)
  // =========================================================================
  Object.freeze({
    id: 'acid-diode-lead',
    name: 'Acid Diode Lead',
    category: 'Lead',
    sourceTrack: null,
    auditionNotes: Object.freeze([48]),
    description:
      'Squelchy legato PWM saw through an acid diode ladder and silicon clipper; blooms spectral resonance rings.',
    ops: [
      ...set({
        'voice.mode': 'legato',
        'voice.porta.time': 48,
        'voice.porta.always': 1,
        'oscA.wavetable': 'analog_saw_pwm',
        'oscA.wtPos': 0.16,
        'oscA.oct': -1,
        'oscA.unison.count': 2,
        'oscA.unison.detune': 0.08,
        'oscA.unison.width': 0.22,
        'oscA.level': 0.86,
        'oscA.warp1.mode': 'sync',
        'oscA.warp1.amount': 0,
        'oscA.route': 'filter1',
        'oscB.on': 0,
        'sub.on': 0,
        'filter1.on': 1,
        'filter1.type': 'acid_ladder',
        'filter1.cutoff': 560,
        'filter1.res': 0.78,
        'filter1.drive': 0.48,
        'filter1.fat': 0.52,
        'env1.attack': 2,
        'env1.decay': 480,
        'env1.sustain': 0.68,
        'env1.release': 140,
        'env2.attack': 2,
        'env2.decay': 210,
        'env2.sustain': 0,
        'env2.release': 110,
        'lfo1.sync': 1,
        'lfo1.division': '1/16',
        'analog.warmth': 0.44,
        'analog.drift': 0.2,
        'analog.envCurve': 0.78,
        'master.level': 0.72,
      }),
      fx('distortion', { mode: 'diode1', drive: 0.32, mix: 0.52 }),
      fx('delay', { mode: 'pingpong', sync: 1, divL: '1/8D', divR: '1/8', feedback: 0.36, freq: 2600, mix: 0.24 }),
      fx('utility', { monoBassFreq: 145 }),
      mod('env2', 'filter1.cutoff', 0.48),
      ...macros([
        [1, 'Acid Cutoff', [['filter1.cutoff', 0.38]]],
        [2, 'Diode Squelch', [['filter1.res', 0.2], ['filter1.drive', 0.35]]],
        [3, 'Accent Decay', [['env2.decay', 0.25]]],
        [4, 'PWM Morph', [['oscA.wtPos', 0.65]]],
        [5, 'Clip Bite', [['fx.main[0].drive', 0.45]]],
        [6, '16th Ripple', [['filter1.cutoff', 0.26, 'lfo1']]],
        [7, 'Sync Scream', [['oscA.warp1.amount', 0.45]]],
        [8, 'Ping-Pong Delay', [['fx.main[1].mix', 0.36], ['fx.main[1].feedback', 0.24]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'vocal-formant-lead',
    name: 'Vocal Formant Lead',
    category: 'Lead',
    sourceTrack: 'formant-filter',
    auditionNotes: Object.freeze([48]),
    description:
      'Expressive singing lead routed through Filter 1 formant resonances; carves cyan cavern folds and angular facets.',
    ops: [
      ...set({
        'oscA.route': 'filter1',
        'oscB.wavetable': 'vocal_formant',
        'oscB.wtPos': 0.35,
        'oscB.route': 'filter1',
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'filter1.on': 1,
        'filter1.type': 'formant',
        'filter1.cutoff': 1750,
        'filter1.res': 0.34,
        'lfo1.sync': 0,
        'lfo1.rate': 5.2,
        'lfo1.delay': 180,
        'lfo1.rise': 260,
        'master.level': 0.72,
      }),
      fx('delay', { mode: 'normal', sync: 1, divL: '1/4', divR: '1/4', feedback: 0.3, mix: 0 }),
      fx('reverb', { mode: 'hall', size: 0.62, lowCut: 200, mix: 0.18 }),
      mod('lfo1', 'filter1.cutoff', 0.08),
      ...macros([
        [1, 'Vowel Position', [['filter1.cutoff', 0.36], ['oscB.wtPos', 0.45]]],
        [2, 'Formant Peak', [['filter1.res', 0.46]]],
        [3, 'Throat Drive', [['filter1.drive', 0.55]]],
        [4, 'Vibrato Depth', [['oscA.fine', 0.18, 'lfo1'], ['oscB.fine', 0.18, 'lfo1']]],
        [5, 'Vibrato Speed', [['lfo1.rate', 0.22]]],
        [6, 'FM Edge', [['oscA.warp1.amount', 0.42]]],
        [7, 'Quarter Echo', [['fx.main[0].mix', 0.34]]],
        [8, 'Hall Space', [['fx.main[1].mix', 0.34]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'hyper-prism-lead',
    name: 'Hyper Prism Lead',
    category: 'Lead',
    sourceTrack: 'hyper-spread',
    auditionNotes: Object.freeze([60]),
    description:
      'Wide festival synth lead through the Hyper/Dimension expander; stretches aqua crystal wings across the stage.',
    ops: [
      ...set({
        'oscA.unison.count': 3,
        'oscA.unison.detune': 0.2,
        'oscA.unison.width': 0.78,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'oscA.route': 'filter1',
        'oscB.semi': 7,
        'oscB.level': 0.42,
        'oscB.route': 'filter1',
        'sub.level': 0.45,
        'sub.directOut': 1,
        'filter1.on': 1,
        'filter1.type': 'lp_24',
        'filter1.cutoff': 7800,
        'filter1.res': 0.22,
        'lfo1.sync': 0,
        'lfo1.rate': 3.2,
        'master.level': 0.68,
      }),
      fx('hyper', { dimMix: 0.6 }),
      fx('reverb', { mode: 'plate', size: 0.58, lowCut: 220, mix: 0.16 }),
      fx('utility', { monoBassFreq: 145 }),
      ...macros([
        [1, 'Prism Cutoff', [['filter1.cutoff', -0.34]]],
        [2, 'Resonance', [['filter1.res', 0.45]]],
        [3, 'Hyper Width', [['fx.main[0].dimMix', 0.38], ['fx.main[0].hyperMix', 0.35]]],
        [4, 'Unison Detune', [['oscA.unison.detune', 0.38]]],
        [5, 'FM Harmonics', [['oscA.warp1.amount', 0.44]]],
        [6, 'Fifth Blend', [['oscB.level', 0.38]]],
        [7, 'Shimmer LFO', [['filter1.cutoff', 0.22, 'lfo1']]],
        [8, 'Plate Tail', [['fx.main[1].mix', 0.36]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'pure-glass-console',
    name: 'Pure Glass Console',
    category: 'Lead',
    sourceTrack: 'bypassed-reverb',
    auditionNotes: Object.freeze([60]),
    description:
      'Articulate dry reference voice with FM bell harmonic blend and bypassed reverb; clean slate for live sculpting.',
    ops: [
      ...set({
        'oscA.wtPos': 0.66,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'oscA.warp2.mode': 'distortion',
        'oscA.warp2.amount': 0,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'fm_bell',
        'oscB.wtPos': 0.4,
        'oscB.level': 0.42,
        'oscB.route': 'filter1',
        'sub.level': 0.55,
        'filter1.on': 1,
        'filter1.type': 'lp_12',
        'filter1.cutoff': 11500,
        'filter1.res': 0.15,
        'lfo1.sync': 0,
        'lfo1.rate': 2.5,
        'analog.warmth': 0.3,
        'master.level': 0.72,
      }),
      fx('reverb', { mix: 0.6, bypass: 1 }),
      fx('hyper', { hyperMix: 0, dimMix: 0 }),
      fx('delay', { mode: 'pingpong', sync: 1, divL: '1/8', divR: '1/4', feedback: 0.3, mix: 0 }),
      ...macros([
        [1, 'Tone Cutoff', [['filter1.cutoff', -0.42]]],
        [2, 'Resonance', [['filter1.res', 0.52]]],
        [3, 'Harmonic Drive', [['oscA.warp2.amount', 0.55], ['analog.warmth', 0.4]]],
        [4, 'Wobble Rate', [['lfo1.rate', 0.25]]],
        [5, 'Wobble Depth', [['filter1.cutoff', -0.28, 'lfo1']]],
        [6, 'Dimension Width', [['fx.main[1].dimMix', 0.75]]],
        [7, 'Studio Echo', [['fx.main[2].mix', 0.35]]],
        [8, 'Bell FM', [['oscA.warp1.amount', 0.48]]],
      ]),
    ],
  }),

  // =========================================================================
  // TEXTURE (1 track showcase: distorted-flaws + 2 originals: comb, phase)
  // =========================================================================
  Object.freeze({
    id: 'crushed-iron-flaws',
    name: 'Crushed Iron Flaws',
    category: 'Texture',
    sourceTrack: 'distorted-flaws',
    auditionNotes: Object.freeze([69, 76]),
    description:
      'Deliberately over-compressed hard-clipped industrial texture that trips Mud Fog and Brittle Strain heal chips.',
    ops: [
      ...set({
        'oscA.wtPos': 0,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0,
        'oscA.route': 'filter1',
        'oscB.wtPos': 0,
        'oscB.semi': 3,
        'oscB.route': 'filter1',
        'sub.on': 0,
        'filter1.on': 1,
        'filter1.type': 'lp_24',
        'filter1.cutoff': 520,
        'filter1.res': 0.25,
        'lfo1.sync': 0,
        'lfo1.rate': 1.8,
        'master.level': 0.56,
      }),
      fx('eq', { f1: 320, g1: 14, q1: 1.2, f2: 3500, g2: -12, q2: 0.8 }),
      fx('distortion', { mode: 'hard_clip', drive: 0.95 }),
      fx('compressor', { multiband: 0, threshold: -36, ratio: 18 }),
      fx('reverb', { mode: 'plate', size: 0.55, lowCut: 250, mix: 0 }),
      ...macros([
        [1, 'Clear Mud', [['fx.main[0].g1', -0.45], ['fx.main[0].g2', 0.35]]],
        [2, 'Ease Strain', [['fx.main[2].mix', -0.75], ['fx.main[1].drive', -0.45]]],
        [3, 'Iron Cutoff', [['filter1.cutoff', 0.38]]],
        [4, 'Filter Peak', [['filter1.res', 0.48]]],
        [5, 'Metallic FM', [['oscA.warp1.amount', 0.45]]],
        [6, 'Tremor LFO', [['filter1.cutoff', 0.26, 'lfo1']]],
        [7, 'Tremor Speed', [['lfo1.rate', 0.28]]],
        [8, 'Industrial Room', [['fx.main[3].mix', 0.34]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'metallic-comb-shifter',
    name: 'Metallic Comb Shifter',
    category: 'Texture',
    sourceTrack: null,
    auditionNotes: Object.freeze([48]),
    description:
      'FM bell partials and key-tracked pink noise exciting a resonant comb filter, spring tank, and Bode shifter.',
    ops: [
      ...set({
        'oscA.wavetable': 'analog_saw_pwm',
        'oscA.wtPos': 0.24,
        'oscA.unison.count': 3,
        'oscA.unison.detune': 0.16,
        'oscA.unison.width': 0.72,
        'oscA.level': 0.9,
        'oscA.warp1.mode': 'fm',
        'oscA.warp1.source': 'oscB',
        'oscA.warp1.amount': 0.42,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'fm_bell',
        'oscB.wtPos': 0.5,
        'oscB.oct': 1,
        'oscB.semi': 7,
        'oscB.level': 0.65,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.3,
        'sub.directOut': 1,
        'noise.on': 1,
        'noise.sample': 'pink',
        'noise.keyTrack': 1,
        'noise.level': 0.22,
        'filter1.on': 1,
        'filter1.type': 'comb',
        'filter1.cutoff': 523.25,
        'filter1.res': 0.78,
        'filter1.drive': 0.35,
        'env1.attack': 18,
        'env1.decay': 950,
        'env1.sustain': 0.78,
        'env1.release': 1100,
        'lfo1.mode': 'rossler',
        'lfo1.sync': 0,
        'lfo1.rate': 1.1,
        'master.level': 0.76,
      }),
      fx('convolve', { ir: 'spring_tank', size: 0.62, tone: 0.28, damp: 0.2, decay: 0.85, irGain: 4, mix: 0.34 }),
      fx('bode', { range: '100', direction: 'both', shift: 0.28, width: 0.9, feed: 0.32, blur: 0.42, mix: 0.34 }),
      fx('reverb', { mode: 'nitrous', size: 0.76, lowCut: 260, mix: 0.28 }),
      fx('utility', { monoBassFreq: 145 }),
      mod('lfo1', 'filter1.cutoff', 0.22),
      ...macros([
        [1, 'Comb Pitch', [['filter1.cutoff', 0.32]]],
        [2, 'Comb Decay', [['filter1.res', 0.2]]],
        [3, 'FM Inharmonic', [['oscA.warp1.amount', 0.42]]],
        [4, 'Bode Shift', [['fx.main[1].shift', 0.45], ['fx.main[1].feed', 0.3]]],
        [5, 'Spring Tank', [['fx.main[0].mix', 0.38], ['fx.main[0].size', 0.28]]],
        [6, 'Pink Breath', [['noise.level', 0.38]]],
        [7, 'Rossler Chaos', [['lfo1.rate', 0.3]]],
        [8, 'Cavern Wash', [['fx.main[2].mix', 0.38]]],
      ]),
    ],
  }),

  Object.freeze({
    id: 'phase-drift-horizon',
    name: 'Phase Drift Horizon',
    category: 'Texture',
    sourceTrack: null,
    auditionNotes: Object.freeze([41]),
    description:
      'Inverted-right stereo drone with chaos LFOs and flanger; showcases Sub Phase slouch and heals via Macro 1.',
    ops: [
      ...set({
        'oscA.wavetable': 'brass',
        'oscA.wtPos': 0.58,
        'oscA.oct': -1,
        'oscA.unison.count': 6,
        'oscA.unison.detune': 0.32,
        'oscA.unison.width': 1,
        'oscA.level': 0.78,
        'oscA.route': 'filter1',
        'oscB.wavetable': 'vocal_formant',
        'oscB.wtPos': 0.45,
        'oscB.oct': 0,
        'oscB.unison.count': 4,
        'oscB.unison.detune': 0.26,
        'oscB.unison.width': 0.95,
        'oscB.level': 0.58,
        'oscB.route': 'filter1',
        'sub.on': 1,
        'sub.shape': 'sine',
        'sub.oct': -1,
        'sub.level': 0.52,
        'sub.directOut': 0,
        'filter1.on': 1,
        'filter1.type': 'lp_12',
        'filter1.cutoff': 2400,
        'filter1.res': 0.28,
        'env1.attack': 260,
        'env1.decay': 1200,
        'env1.sustain': 0.85,
        'env1.release': 1400,
        'lfo1.mode': 'lorenz',
        'lfo1.sync': 0,
        'lfo1.rate': 0.75,
        'analog.drift': 0.48,
        'master.level': 0.68,
      }),
      fx('flanger', { rate: 0.18, depth: 0.55, feedback: 0.42, phase: 140, mix: 0.38 }),
      fx('utility', { polarityR: 1, monoBassFreq: 0, width: 1.35 }),
      fx('reverb', { mode: 'hall', size: 0.74, lowCut: 140, mix: 0.3 }),
      mod('lfo1', 'oscA.wtPos', 0.3),
      ...macros([
        [1, 'Center Low End', [['fx.main[1].monoBassFreq', 0.36], ['fx.main[1].width', -0.35]]],
        [2, 'Horizon Cutoff', [['filter1.cutoff', 0.34]]],
        [3, 'Flange Feedback', [['fx.main[0].feedback', 0.35], ['fx.main[0].mix', 0.3]]],
        [4, 'Flange Speed', [['fx.main[0].rate', 0.32]]],
        [5, 'Chaos Drift', [['analog.drift', 0.42], ['lfo1.rate', 0.26]]],
        [6, 'Formant Sweep', [['oscB.wtPos', 0.45]]],
        [7, 'Sub Presence', [['sub.level', 0.24]]],
        [8, 'Deep Hall', [['fx.main[2].mix', 0.36]]],
      ]),
    ],
  }),
]);

export function buildFactoryPatch(schema, specOrId) {
  const spec =
    typeof specOrId === 'string'
      ? FACTORY_PRESET_SPECS.find((s) => s.id === specOrId)
      : specOrId;
  if (!spec) {
    throw new Error(`Unknown factory preset "${specOrId}"`);
  }
  const patch = defaultPatch(schema);
  const res = validateAndResolve(spec.ops, schema, patch, { maxStage: 3, allowUnbuilt: false });
  if (res.rejected.length > 0) {
    const reasons = res.rejected.map((r) => r.reason).join('; ');
    throw new Error(`Factory preset "${spec.id}" failed validation: ${reasons}`);
  }
  return ensurePatchShape(schema, patch);
}

export function buildFactoryPresets(schema) {
  return FACTORY_PRESET_SPECS.map((spec) => ({
    id: spec.id,
    name: spec.name,
    category: spec.category,
    description: spec.description,
    sourceTrack: spec.sourceTrack,
    auditionNotes: [...spec.auditionNotes],
    patch: buildFactoryPatch(schema, spec),
  }));
}

export function getFactoryPreset(schema, id) {
  const spec = FACTORY_PRESET_SPECS.find((s) => s.id === id);
  if (!spec) return null;
  return {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    description: spec.description,
    sourceTrack: spec.sourceTrack,
    auditionNotes: [...spec.auditionNotes],
    patch: buildFactoryPatch(schema, spec),
  };
}

// Strict structural, schema, built-flag, macro-assignment, and engine-codec check.
export function validateFactoryPreset(schema, preset) {
  const errors = [];
  if (!preset || typeof preset !== 'object') {
    return { ok: false, errors: ['preset must be an object'] };
  }
  if (typeof preset.id !== 'string' || !PRESET_ID_RE.test(preset.id)) {
    errors.push(`invalid preset id "${preset.id}"`);
  }
  if (typeof preset.name !== 'string' || preset.name.trim().length < 3 || preset.name.length > 36) {
    errors.push(`preset "${preset.id}": invalid name "${preset.name}"`);
  }
  if (!FACTORY_PRESET_CATEGORIES.includes(preset.category)) {
    errors.push(`preset "${preset.id}": unknown category "${preset.category}"`);
  }
  if (
    typeof preset.description !== 'string' ||
    preset.description.trim().length < 20 ||
    preset.description.length > 160
  ) {
    errors.push(`preset "${preset.id}": description must be 20..160 chars`);
  }
  if (typeof preset.description === 'string' && preset.description.includes('\u2014')) {
    errors.push(`preset "${preset.id}": description must not contain em-dash`);
  }

  const patch = preset.patch;
  if (!patch || typeof patch !== 'object') {
    return { ok: false, errors: [...errors, `preset "${preset.id}": missing patch`] };
  }

  const shaped = ensurePatchShape(schema, JSON.parse(JSON.stringify(patch)));
  if (JSON.stringify(shaped) !== JSON.stringify(patch)) {
    errors.push(`preset "${preset.id}": patch is missing schema fields filled by ensurePatchShape`);
  }

  const codec = createEngineCodec(schema);

  // Verify all static parameters.
  for (const def of schema.params ?? []) {
    const val = getPath(patch, def.id);
    if (val === undefined) {
      errors.push(`preset "${preset.id}": missing static parameter ${def.id}`);
      continue;
    }
    if (def.type === 'string') {
      if (typeof val !== 'string') errors.push(`preset "${preset.id}": ${def.id} must be string`);
      continue;
    }
    const ev = codec.engineValue(def, val);
    if (ev == null) {
      errors.push(`preset "${preset.id}": invalid value ${JSON.stringify(val)} for ${def.id}`);
      continue;
    }
    if (val !== def.def) {
      if (def.implemented === false) {
        errors.push(`preset "${preset.id}": sets unbuilt parameter ${def.id}`);
      } else if (Array.isArray(def.builtValues) && !def.builtValues.includes(val)) {
        errors.push(`preset "${preset.id}": sets unbuilt value "${val}" on ${def.id}`);
      }
    }
  }

  // Verify FX rack slots and splitter band ownership.
  let totalSlots = 0;
  for (const bus of ENGINE_BUSES) {
    const list = patch.fx?.[bus];
    if (!Array.isArray(list)) {
      errors.push(`preset "${preset.id}": missing fx.${bus} array`);
      continue;
    }
    totalSlots += list.length;
    let activeSplitter = null;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      const tpl = schema.templates?.[slot?.type];
      if (!tpl || tpl.kind === 'matrix' || tpl.implemented === false) {
        errors.push(`preset "${preset.id}": invalid or unbuilt FX module "${slot?.type}" at fx.${bus}[${i}]`);
        continue;
      }
      const band = Number(slot.band) || 0;
      if (isSplitterType(slot.type, schema)) {
        if (band !== 0) errors.push(`preset "${preset.id}": splitter at fx.${bus}[${i}] cannot have band ${band}`);
        activeSplitter = slot.type;
      } else if (band > 0) {
        const maxB = SPLITTER_MAX_BAND[activeSplitter] ?? 0;
        if (!activeSplitter || band > maxB) {
          errors.push(`preset "${preset.id}": invalid band ${band} at fx.${bus}[${i}]`);
        }
      } else {
        activeSplitter = null;
      }
      for (const [k, pDef] of Object.entries(tpl.params ?? {})) {
        const sv = slot.params?.[k];
        if (codec.engineValue(pDef, sv) == null) {
          errors.push(`preset "${preset.id}": invalid fx.${bus}[${i}].${k} = ${JSON.stringify(sv)}`);
        } else if (sv !== pDef.def && Array.isArray(pDef.builtValues) && !pDef.builtValues.includes(sv)) {
          errors.push(`preset "${preset.id}": unbuilt value "${sv}" at fx.${bus}[${i}].${k}`);
        }
      }
    }
  }
  if (totalSlots > MAX_SLOTS) {
    errors.push(`preset "${preset.id}": total FX slots ${totalSlots} exceeds ${MAX_SLOTS}`);
  }

  // Verify modulation matrix rows.
  if (!Array.isArray(patch.matrix)) {
    errors.push(`preset "${preset.id}": missing matrix array`);
  } else {
    if (patch.matrix.length > MAX_ROWS) {
      errors.push(`preset "${preset.id}": matrix length ${patch.matrix.length} exceeds ${MAX_ROWS}`);
    }
    const builtSources = new Set(schema.catalogs?.modSourcesBuilt ?? schema.catalogs?.modSources ?? []);
    for (let i = 0; i < patch.matrix.length; i++) {
      const r = patch.matrix[i];
      if (!builtSources.has(r.source)) {
        errors.push(`preset "${preset.id}": matrix[${i}] invalid source "${r.source}"`);
      }
      if (r.aux && r.aux !== 'none' && !builtSources.has(r.aux)) {
        errors.push(`preset "${preset.id}": matrix[${i}] invalid aux "${r.aux}"`);
      }
      const L = lookup(schema, r.target, patch);
      if (L.error) {
        errors.push(`preset "${preset.id}": matrix[${i}] target error: ${L.error}`);
      } else {
        if (!L.def.modulatable || L.def.modTarget !== true) {
          errors.push(`preset "${preset.id}": matrix[${i}] target "${r.target}" is not a built modTarget`);
        }
        const mismatch = perVoiceMismatch(schema, [r.source, r.aux ?? 'none'], L.def);
        if (mismatch) errors.push(`preset "${preset.id}": matrix[${i}] ${mismatch}`);
      }
      if (codec.targetIndex(patch, r.target) < 0) {
        errors.push(`preset "${preset.id}": matrix[${i}] unresolved engine target "${r.target}"`);
      }
      if (typeof r.amount !== 'number' || !Number.isFinite(r.amount) || r.amount < -1 || r.amount > 1) {
        errors.push(`preset "${preset.id}": matrix[${i}] invalid amount ${r.amount}`);
      }
    }
  }

  // Verify macro1..macro8 meaningful names and active assignments.
  for (let m = 1; m <= 8; m++) {
    const macroId = `macro${m}`;
    const name = String(getPath(patch, `${macroId}.name`) ?? '').trim();
    const val = getPath(patch, `${macroId}.value`);
    if (!name || name === `Macro ${m}`) {
      errors.push(`preset "${preset.id}": ${macroId} must have a descriptive name (got "${name}")`);
    }
    if (typeof val !== 'number' || val < 0 || val > 1) {
      errors.push(`preset "${preset.id}": ${macroId}.value out of range (${val})`);
    }
    const rows = macroRowsOf(patch, macroId).filter((r) => !r.bypass && Math.abs(Number(r.amount) || 0) > 1e-4);
    if (rows.length === 0) {
      errors.push(`preset "${preset.id}": ${macroId} has no active modulation rows`);
    }
  }

  // Verify zero refusals through full Engine Codec resync and wire spec serialization.
  const refused = [];
  codec.encodeResync(patch, 0, (id, v, where) => refused.push(`${where}:${id}=${v}`));
  if (refused.length > 0) {
    errors.push(`preset "${preset.id}": engine codec refused ${refused.join(', ')}`);
  }
  try {
    codec.formatSpecLines(patch, { label: preset.id });
  } catch (err) {
    errors.push(`preset "${preset.id}": formatSpecLines failed: ${err.message}`);
  }

  return { ok: errors.length === 0, errors };
}
