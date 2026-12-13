// The recorded tracks, rebuilt by `node creatures/tracks/build.mjs`. Each patch starts from the
// schema defaults; `set` changes static parameters by id, `fx` adds rack slots (schema defaults plus
// the listed params), `matrix` adds modulation rows. Notes are [on seconds, off seconds, MIDI note, velocity].
export const TRACKS = [
  {
    name: "bass-lfo",
    title: "Held bass note with LFO on cutoff",
    seconds: 8, tempo: 120,
    notes: [[0.1, 7.0, 36, 0.85]],
    set: {
      "oscA.route": "filter1", "oscB.route": "filter1", "sub.level": 0.85,
      "filter1.on": 1, "filter1.type": "lp_24", "filter1.cutoff": 420, "filter1.res": 0.48,
      "lfo1.sync": 0, "lfo1.rate": 1.4,
    },
    matrix: [{ source: "lfo1", target: "filter1.cutoff", amount: 0.45 }],
  },
  {
    name: "chord-reverb",
    title: "Chord with reverb and slow envelope",
    seconds: 8.5, tempo: 110,
    notes: [[0.05, 7.5, 48, 0.75], [0.05, 7.5, 52, 0.75], [0.05, 7.5, 55, 0.75], [0.05, 7.5, 59, 0.75]],
    set: {
      "oscA.unison.count": 4, "oscA.unison.detune": 0.22, "oscA.unison.width": 0.75,
      "oscA.route": "filter1", "oscB.route": "filter1",
      "filter1.on": 1, "filter1.cutoff": 3400, "filter1.res": 0.2,
      "env1.attack": 1800, "env1.decay": 1500, "env1.sustain": 0.72, "env1.release": 2200,
    },
    fx: { main: [{ type: "reverb", params: { mode: "hall", size: 0.78, mix: 0.45 } }] },
  },
  {
    name: "distorted-flaws",
    title: "Hard distorted patch with strain and mud flaws",
    seconds: 7.5, tempo: 128,
    // A4 and E5 concentrate energy near the low-mid band. Broadband
    // compression preserves the clipped waveform's low crest factor.
    notes: [[0.1, 7.2, 69, 0.9], [0.1, 7.2, 76, 0.9]],
    set: {
      "oscA.wtPos": 0, "oscA.route": "filter1", "oscB.wtPos": 0, "oscB.semi": 3, "oscB.route": "filter1",
      "sub.on": 0, "filter1.on": 1, "filter1.type": "lp_24", "filter1.cutoff": 520, "filter1.res": 0.25,
    },
    fx: {
      main: [
        { type: "eq", params: { f1: 320, g1: 14, q1: 1.2, f2: 3500, g2: -12, q2: 0.8 } },
        { type: "distortion", params: { mode: "hard_clip", drive: 0.95 } },
        { type: "compressor", params: { multiband: 0, threshold: -36, ratio: 18 } },
      ],
    },
  },
  {
    name: "formant-filter",
    title: "Held note through a formant Filter 1",
    seconds: 6.5, tempo: 120,
    notes: [[0.1, 6.0, 48, 0.8]],
    set: { "oscA.route": "filter1", "oscB.route": "filter1", "filter1.on": 1, "filter1.type": "formant" },
  },
  {
    name: "hyper-spread",
    title: "Held note through a hyper widener",
    seconds: 6.5, tempo: 120,
    notes: [[0.1, 6.0, 48, 0.8]],
    fx: { main: [{ type: "hyper", params: { dimMix: 0.6 } }] },
  },
  {
    name: "bypassed-reverb",
    title: "Held note with the reverb bypassed",
    seconds: 6.5, tempo: 120,
    notes: [[0.1, 6.0, 48, 0.8]],
    fx: { main: [{ type: "reverb", params: { mix: 0.6, bypass: 1 } }] },
  },
  {
    name: "silence",
    title: "Silence (at rest)",
    seconds: 6.5, tempo: 120,
    notes: [],
  },
  {
    name: "plucked-breath",
    title: "Short plucked notes for envelope breathing",
    seconds: 6.5, tempo: 120,
    notes: [[0.2, 0.32, 60, 0.92], [2.2, 2.32, 64, 0.92], [4.2, 4.32, 67, 0.92]],
    set: {
      "oscA.route": "filter1", "oscB.route": "filter1",
      "filter1.on": 1, "filter1.cutoff": 2800, "filter1.res": 0.25,
      "master.level": 1, "oscA.level": 1, "env1.attack": 9, "env1.decay": 215, "env1.sustain": 0, "env1.release": 140,
    },
  },
  {
    name: "driven-skin",
    title: "High drive transients without strain",
    seconds: 6.5, tempo: 120,
    notes: [
      [0.15, 0.18, 72, 0.9], [0.60, 0.63, 76, 0.9], [1.05, 1.08, 79, 0.9], [1.50, 1.53, 84, 0.9],
      [1.95, 1.98, 79, 0.9], [2.40, 2.43, 76, 0.9], [2.85, 2.88, 72, 0.9], [3.30, 3.33, 76, 0.9],
      [3.75, 3.78, 79, 0.9], [4.20, 4.23, 84, 0.9], [4.65, 4.68, 79, 0.9], [5.10, 5.13, 76, 0.9],
      [5.55, 5.58, 72, 0.9],
    ],
    set: {
      "oscA.level": 0.45, "oscA.unison.count": 6, "oscA.unison.detune": 0.35, "oscA.unison.width": 0.2,
      "oscA.route": "filter1", "oscB.on": 0, "sub.on": 0, "noise.on": 1, "noise.level": 0.35,
      "filter1.on": 1, "filter1.type": "hp_12", "filter1.cutoff": 900, "filter1.res": 0.2,
      "env1.attack": 1, "env1.decay": 24, "env1.sustain": 0, "env1.release": 22,
    },
    fx: {
      main: [{ type: "distortion", params: { mode: "overdrive", drive: 0.85, mix: 1 } }],
    },
  },
];
