import test from "node:test";
import assert from "node:assert/strict";
import { computeSignals, createActivity, hasSound } from "../signals.mjs";

const EXPECTED_KEYS = [
  "time", "dt", "awake", "level", "peak", "bands", "brightness", "width",
  "warmth", "drift", "detune", "rackCutoff", "wobble", "lfoRate",
  "notes", "env", "lfo", "lfoPhase", "lfoLead", "tempo",
  "drive", "cutoff", "resonance", "warp", "space", "squeeze",
  "mud", "phase", "strain", "edge", "formant", "spread", "pointerX", "pointerY"
].sort();

test("edge, formant and spread follow the engine edge feature, a formant Filter 1 and the hyper slot's dimMix", () => {
  const off = computeSignals({}, {}, 0, null);
  assert.equal(off.edge, 0);
  assert.equal(off.formant, 0);
  assert.equal(off.spread, 0);

  assert.equal(computeSignals({ edge: 0.462 }, {}, 0, null).edge, 0.462);
  assert.equal(computeSignals({ edge: 1.7 }, {}, 0, null).edge, 1);

  assert.equal(computeSignals({}, { filter1: { on: 1, type: "formant" } }, 0, null).formant, 1);
  assert.equal(computeSignals({}, { filter1: { on: 0, type: "formant" } }, 0, null).formant, 0);
  assert.equal(computeSignals({}, { filter1: { on: 1, type: "lp_12" } }, 0, null).formant, 0);

  const hyper = (dimMix, bypass) => ({ type: "hyper", params: { dimMix, bypass } });
  assert.equal(computeSignals({}, { fx: { main: [], bus1: [hyper(0.6, 0)], bus2: [] } }, 0, null).spread, 0.6);
  assert.equal(computeSignals({}, { fx: { main: [hyper(0.9, 1)], bus1: [], bus2: [] } }, 0, null).spread, 0);
});

test("signals exposes exact v1 keys, frozen object and arrays, and dt from the clock", () => {
  const s0 = computeSignals({ rms: 0.2, peak: 0.4, voices: 2 }, {}, 1.0, null);
  assert.deepEqual(Object.keys(s0).sort(), EXPECTED_KEYS);
  assert.equal(Object.isFrozen(s0), true);
  for (const k of ["bands", "env", "lfo", "lfoPhase"]) assert.equal(Object.isFrozen(s0[k]), true);
  assert.equal(s0.bands.length, 6);
  assert.equal(s0.env.length, 4);
  assert.equal(s0.lfo.length, 10);
  assert.equal(s0.lfoPhase.length, 10);
  assert.equal(s0.time, 1.0);
  assert.equal(s0.dt, 0);

  const s1 = computeSignals({}, {}, 1.25, s0);
  assert.equal(s1.time, 1.25);
  assert.ok(Math.abs(s1.dt - 0.25) < 1e-9);
});

test("awake eases by 0.04 per frame at 60 frames per second, up while active and down at rest", () => {
  let s = null;
  for (let i = 0; i <= 60; i++) s = computeSignals({}, {}, { time: i / 60, active: true }, s);
  assert.ok(Math.abs(s.awake - (1 - 0.96 ** 60)) < 1e-9, `after one second ${s.awake}`);

  const half = computeSignals({}, {}, { time: 1.5, active: false }, s);
  assert.ok(Math.abs(half.awake - s.awake * 0.96 ** 30) < 1e-9, `half a second at rest ${half.awake}`);
  assert.equal(computeSignals({}, {}, { time: 0, active: true }, null).awake, 0);
});

test("activity holds for three seconds after the last input or the last frame with sound", () => {
  const silent = { rms: 0, peak: 0 };
  const a = createActivity();
  assert.equal(a.activeAt(0, silent), false);
  a.input(1);
  assert.equal(a.activeAt(1.5, silent), true);
  assert.equal(a.activeAt(3.99, silent), true);
  assert.equal(a.activeAt(4.01, silent), false);

  const b = createActivity();
  assert.equal(b.activeAt(10, { rms: 0.0015, peak: 0.004 }), false, "below the sound floor");
  assert.equal(b.activeAt(10, { rms: 0.01, peak: 0.03 }), true);
  assert.equal(b.activeAt(12.9, silent), true);
  assert.equal(b.activeAt(13.1, silent), false);
  assert.equal(b.activeAt(14, { rms: 0, peak: 0.02 }), true, "a peak alone counts as sound");
});

test("sound above the activity threshold counts as sound and makes the activity active; silence does not", () => {
  assert.equal(hasSound({ rms: 0.01, peak: 0.03 }), true);
  assert.equal(hasSound({ rms: 0, peak: 0.02 }), true, "a peak alone counts as sound");
  assert.equal(hasSound({ rms: 0.0015, peak: 0.004 }), false, "below the sound floor");
  assert.equal(hasSound({ rms: 0, peak: 0 }), false);
  assert.equal(hasSound(undefined), false);
  const a = createActivity();
  assert.equal(a.activeAt(5, { rms: 0.01, peak: 0.03 }), hasSound({ rms: 0.01, peak: 0.03 }), "activeAt and hasSound apply the same test");
});

test("a host parameter that changes counts as input for the activity; the first values and unchanged values do not", () => {
  const silent = { rms: 0, peak: 0 };
  const a = createActivity();
  const still = [0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(a.hostParams(0, still, 0.8), false, "the first values are only recorded");
  assert.equal(a.activeAt(10, silent), false);
  assert.equal(a.hostParams(10, still, 0.8), false, "unchanged values are not input");
  assert.equal(a.activeAt(10, silent), false);
  assert.equal(a.hostParams(20, [0, 0.5, 0, 0, 0, 0, 0, 0], 0.8), true, "a macro moved by a controller");
  assert.equal(a.activeAt(21, silent), true);
  assert.equal(a.activeAt(23.5, silent), false);
  assert.equal(a.hostParams(30, [0, 0.5, 0, 0, 0, 0, 0, 0], 0.6), true, "the master level moved");
  assert.equal(a.activeAt(31, silent), true);
});

test("pointerX and pointerY pass through inside the canvas and are -1 outside it or when unknown", () => {
  const at = (pointerX, pointerY) => computeSignals({}, {}, { time: 0, pointerX, pointerY }, null);
  const inside = at(0.25, 0.75);
  assert.equal(inside.pointerX, 0.25);
  assert.equal(inside.pointerY, 0.75);
  for (const [x, y] of [[-1, -1], [1.2, 0.5], [0.5, -0.1], [NaN, 0.5], [undefined, undefined]]) {
    const s = at(x, y);
    assert.equal(s.pointerX, -1, `pointerX for ${x}, ${y}`);
    assert.equal(s.pointerY, -1, `pointerY for ${x}, ${y}`);
  }
  assert.equal(computeSignals({}, {}, 3, null).pointerX, -1);
});

function assertSignalsInBounds(s) {
  assert.deepEqual(Object.keys(s).sort(), EXPECTED_KEYS);
  assert.equal(Object.isFrozen(s), true);
  assert.ok(Number.isFinite(s.time) && s.time >= 0);
  assert.ok(Number.isFinite(s.dt) && s.dt >= 0 && s.dt <= 1);
  for (const k of ["awake", "level", "peak", "brightness", "width", "drive", "cutoff", "resonance", "warp", "space", "squeeze", "mud", "phase", "strain", "edge", "formant", "spread"]) {
    assert.ok(Number.isFinite(s[k]) && s[k] >= 0 && s[k] <= 1, `${k} out of [0,1]: ${s[k]}`);
  }
  for (const k of ["pointerX", "pointerY"]) assert.ok(s[k] === -1 || (s[k] >= 0 && s[k] <= 1), `${k} ${s[k]}`);
  assert.equal(Number.isInteger(s.notes), true);
  assert.ok(s.notes >= 0);
  assert.equal(Number.isInteger(s.lfoLead), true);
  assert.ok(s.lfoLead >= -1 && s.lfoLead <= 9);
  assert.ok(Number.isFinite(s.tempo) && s.tempo > 0);
  assert.equal(s.bands.length, 6);
  for (const v of s.bands) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
  assert.equal(s.env.length, 4);
  for (const v of s.env) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
  assert.equal(s.lfo.length, 10);
  for (const v of s.lfo) assert.ok(Number.isFinite(v) && v >= -1 && v <= 1);
  assert.equal(s.lfoPhase.length, 10);
  for (const v of s.lfoPhase) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
}

test("ranges hold for extreme inputs: all zeros, all ones, NaN, out of range, missing arrays, empty patch", () => {
  const zeros = {
    rms: 0, peak: 0, voices: 0, sub: 0, bass: 0, lowMid: 0, mid: 0, presence: 0, air: 0,
    lowMidRatioDb: 0, crest: 0, correlationLow: 0, brightness: 0, drive: 0, cutoffNorm: 0, widthNorm: 0, edge: 0, tempo: 0,
    lfoOut: new Array(10).fill(0), lfoPh: new Array(10).fill(0), envOut: new Array(4).fill(0),
  };
  assertSignalsInBounds(computeSignals(zeros, {}, 0, null));

  const ones = {
    rms: 1, peak: 1, voices: 1, sub: 1, bass: 1, lowMid: 1, mid: 1, presence: 1, air: 1,
    lowMidRatioDb: 1, crest: 1, correlationLow: 1, brightness: 1, drive: 1, cutoffNorm: 1, widthNorm: 1, edge: 1, tempo: 1,
    lfoOut: new Array(10).fill(1), lfoPh: new Array(10).fill(1), envOut: new Array(4).fill(1),
  };
  assertSignalsInBounds(computeSignals(ones, {}, 1, null));

  const nasty = {
    rms: NaN, peak: Infinity, voices: -3.7, sub: -2, bass: NaN, lowMid: 9, mid: -Infinity, presence: 5, air: NaN,
    lowMidRatioDb: NaN, crest: NaN, correlationLow: NaN, brightness: 4, drive: -1, cutoffNorm: NaN, widthNorm: 3, tempo: NaN,
    lfoOut: [-5, 5, NaN], lfoPh: [-1, 2, Infinity], envOut: null,
  };
  assertSignalsInBounds(computeSignals(nasty, null, NaN, { time: NaN, awake: 9 }));
  assertSignalsInBounds(computeSignals(undefined, undefined, -5, undefined));
});

test("lfoLead picks the non-bypassed LFO matrix row with largest absolute amount or -1", () => {
  assert.equal(computeSignals({}, { matrix: [] }, 0, null).lfoLead, -1);
  assert.equal(computeSignals({}, { matrix: [{ source: "env2", amount: 0.9, bypass: 0 }, { source: "lfo3", amount: -0.95, bypass: 1 }] }, 0, null).lfoLead, -1);
  assert.equal(computeSignals({}, {
    matrix: [
      { source: "lfo2", amount: 0.35, bypass: 0 },
      { source: "lfo7", amount: -0.65, bypass: 0 },
      { source: "lfo4", amount: 0.99, bypass: 1 },
    ],
  }, 0, null).lfoLead, 6);
  assert.equal(computeSignals({}, {
    matrix: [
      { source: "lfo1", amount: 0.5, bypass: 0 },
      { source: "lfo10", amount: -0.8, bypass: 0 },
    ],
  }, 0, null).lfoLead, 9);
});

test("patch-derived resonance, warp, space and squeeze match worked values", () => {
  const offPatch = {
    filter1: { on: 0, res: 0.8 },
    oscA: { on: 1, warp1: { mode: "off", amount: 0.9 } },
    fx: { main: [{ type: "compressor", params: { ratio: 1, threshold: -24, mix: 1, bypass: 0 } }], bus1: [], bus2: [] },
  };
  const sOff = computeSignals({}, offPatch, 0, null);
  assert.equal(sOff.resonance, 0);
  assert.equal(sOff.warp, 0);
  assert.equal(sOff.space, 0);
  assert.equal(sOff.squeeze, 0);

  const activePatch = {
    filter1: { on: 1, res: 0.62 },
    filter2: { on: 1, res: 0.78 },
    oscA: { on: 1, warp1: { mode: "fm", amount: 0.55 } },
    oscC: { on: 0, warp1: { mode: "fm", amount: 0.95 } },
    fx: {
      main: [
        { type: "reverb", params: { mix: 0.4, bypass: 0 } },
        { type: "compressor", params: { ratio: 10.5, threshold: -30, mix: 1, multiband: 0, bypass: 0 } },
      ],
      bus1: [{ type: "delay", params: { mix: 0.2, bypass: 0 } }],
      bus2: [],
    },
  };
  const sOn = computeSignals({}, activePatch, 0, null);
  assert.ok(Math.abs(sOn.resonance - 0.78) < 1e-9);
  assert.ok(Math.abs(sOn.warp - 0.55) < 1e-9);
  assert.ok(Math.abs(sOn.space - 0.47) < 1e-9);
  assert.ok(Math.abs(sOn.squeeze - 0.5) < 1e-9);
});

test("mud, phase and strain flaw formulas match hand-computed thresholds and gates", () => {
  assert.equal(computeSignals({ rms: 0.01, lowMidRatioDb: 6 }, {}, 0, null).mud, 0);
  assert.equal(computeSignals({ rms: 0.05, lowMidRatioDb: -6 }, {}, 0, null).mud, 0);
  assert.ok(Math.abs(computeSignals({ rms: 0.05, lowMidRatioDb: 0 }, {}, 0, null).mud - 0.5) < 1e-9);
  assert.ok(Math.abs(computeSignals({ rms: 0.05, lowMidRatioDb: 3 }, {}, 0, null).mud - 0.75) < 1e-9);
  assert.equal(computeSignals({ rms: 0.05, lowMidRatioDb: 9 }, {}, 0, null).mud, 1);

  assert.equal(computeSignals({ sub: 0.003, bass: 0.002, correlationLow: -1 }, {}, 0, null).phase, 0);
  assert.equal(computeSignals({ sub: 0.1, bass: 0.1, correlationLow: 0.38 }, {}, 0, null).phase, 0);
  assert.ok(Math.abs(computeSignals({ sub: 0.1, bass: 0.1, correlationLow: -0.095 }, {}, 0, null).phase - 0.5) < 1e-9);
  assert.ok(Math.abs(computeSignals({ sub: 0.1, bass: 0.1, correlationLow: -0.57 }, {}, 0, null).phase - 1) < 1e-9);

  assert.equal(computeSignals({ rms: 0.015, crest: 1.8 }, {}, 0, null).strain, 0);
  assert.equal(computeSignals({ rms: 0.1, crest: 5.2 }, {}, 0, null).strain, 0);
  assert.ok(Math.abs(computeSignals({ rms: 0.1, crest: 3.5 }, {}, 0, null).strain - 0.5) < 1e-9);
  assert.ok(Math.abs(computeSignals({ rms: 0.1, crest: 1.8 }, {}, 0, null).strain - 1) < 1e-9);
});

test("rack lookups use the first slot of a type that is not bypassed, and only true or 1 means bypassed", () => {
  const slot = (type, params) => ({ type, params });
  const patch = {
    fx: {
      main: [slot("reverb", { mix: 0.9, bypass: 1 }), slot("hyper", { dimMix: 0.9, bypass: true }), slot("compressor", { ratio: 20, threshold: -60, mix: 1, bypass: 1 })],
      bus1: [slot("reverb", { mix: 0.4, bypass: 0 }), slot("hyper", { dimMix: 0.3, bypass: "0" })],
      bus2: [slot("compressor", { ratio: 10.5, threshold: -30, mix: 1, multiband: 0, bypass: 0 }), slot("delay", { mix: 0.2, bypass: "1" })],
    },
  };
  const s = computeSignals({}, patch, 0, null);
  assert.ok(Math.abs(s.space - (0.4 * 0.85 + 0.2 * 0.65)) < 1e-9, `space ${s.space}`);
  assert.equal(s.spread, 0.3);
  assert.ok(Math.abs(s.squeeze - 0.5) < 1e-9, `squeeze ${s.squeeze}`);
  assert.equal(computeSignals({}, { matrix: [{ source: "lfo2", amount: 0.9, bypass: "0" }, { source: "lfo6", amount: 0.1, bypass: 0 }] }, 0, null).lfoLead, 1);
  assert.equal(computeSignals({}, { matrix: [{ source: "lfo2", amount: 0.9, bypass: true }, { source: "lfo6", amount: 0.1, bypass: 0 }] }, 0, null).lfoLead, 5);
});

test("notes is a whole number from 0 to 64", () => {
  assert.equal(computeSignals({ voices: 1e308 }, {}, 0, null).notes, 64);
  assert.equal(computeSignals({ voices: 65 }, {}, 0, null).notes, 64);
  assert.equal(computeSignals({ voices: 2.6 }, {}, 0, null).notes, 3);
  assert.equal(computeSignals({ voices: -4 }, {}, 0, null).notes, 0);
  assert.equal(computeSignals({ voices: "7" }, {}, 0, null).notes, 0);
});
