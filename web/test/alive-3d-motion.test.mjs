import assert from 'node:assert/strict';
import test from 'node:test';
import { createMotion } from '../../creatures/alive-3d/creature.js';

const held = { awake: 1, dt: 1 / 60, notes: 1, peak: 0.18, level: 0.1 };

test('sustained controls reshape the glass without triggering liquid tips', () => {
  const step = createMotion();
  const fresh = { ...step(held) };
  let state;
  for (let i = 0; i < 180; ++i) {
    state = step({
      ...held, notes: 5, drive: 1, warp: 1, formant: 1, space: 1,
      brightness: 0.8, spread: 1, width: 1, drift: 1, detune: 1,
    });
    assert.equal(state.curl, 0);
  }
  for (const key of ['foldDepth', 'chord', 'heat', 'droplets', 'facets', 'wingSpan', 'bend']) {
    assert.ok(state[key] > fresh[key] + 0.5, key);
    assert.ok(state[key] <= 1, key);
  }
  assert.ok(state.fieldGlow <= 0.16);
});

test('bass, width, chords and brightness have independent shape responses', () => {
  const pose = signal => createMotion()({ ...held, ...signal });
  const bass = pose({ bands: [0.12, 0.1, 0, 0, 0, 0] });
  const wide = pose({ spread: 1, width: 1 });
  const chord = pose({ notes: 4 });
  const bright = pose({ brightness: 0.75 });
  assert.equal(bass.roundness, 1);
  assert.equal(bass.wingSpan, 0);
  assert.equal(wide.wingSpan, 1);
  assert.equal(wide.roundness, 0);
  assert.equal(chord.chord, 0.75);
  assert.equal(chord.foldDepth, 0);
  assert.equal(bright.facets, 1);
  assert.equal(bright.chord, 0);
  assert.equal(bright.heat, 0);
});

test('only a sharp attack raises the tips, then they retract even on a sustained peak', () => {
  for (const fps of [30, 60, 120]) {
    const step = createMotion();
    const frame = peak => step({ ...held, dt: 1 / fps, peak });
    frame(0);
    for (let i = 0; i < fps; ++i) assert.equal(frame(i / fps).curl, 0);
    for (let i = 0; i < fps * 2; ++i) frame(0);
    let max = 0;
    for (let i = 0; i < fps; ++i) {
      const { curl } = frame(1);
      max = Math.max(max, curl);
      if (i >= fps / 2) assert.equal(curl, 0);
      if (i === 3) assert.equal(step({ ...held, dt: 0 }).curl, curl);
    }
    assert.ok(max > 0.95 && max <= 1);
  }
});

test('the measured filter opening drives the eye even when the lead points at another LFO', () => {
  for (const hz of [2, 8, 10, 12]) {
    for (const rack of [false, true]) {
      const step = createMotion();
      let power = 0, inPhase = 0, quadrature = 0;
      for (let i = 0; i < 180; i++) {
        const cycle = i * hz / 60;
        const wave = Math.sin(2 * Math.PI * cycle);
        const cutoff = 0.5 + 0.2 * wave;
        const state = step({
          ...held, rackCutoff: rack ? cutoff : 1, cutoff: rack ? 1 : cutoff,
          wobble: rack ? 0.6 : 0, lfoLead: i < 120 ? 0 : 1,
          lfoPhase: [(i / 30) % 1, cycle % 1],
        });
        assert.equal(state.aperture, cutoff);
        assert.ok(Math.abs(state.eyeOpen - (0.54 + 0.22 * cutoff + 0.14 * state.heartbeat)) < 1e-6);
        if (i < 60) continue;
        power += wave * wave;
        inPhase += state.filterPulse * wave;
        quadrature += state.filterPulse * Math.cos(2 * Math.PI * cycle);
      }
      assert.ok(inPhase / power > 0.72);
      assert.ok(Math.abs(Math.atan2(quadrature, inPhase)) < 0.2);
    }
  }
});

test('stationary filters have no pulse and rack depth switches off immediately', () => {
  const step = createMotion();
  for (let i = 0; i < 60; i++) {
    const state = step({ ...held, cutoff: 0.65, lfoLead: 0, lfoPhase: [(i / 30) % 1],
      lfoRate: 0.55, wobble: i === 0 ? 1 : 0 });
    assert.equal(state.filterPulse, 0);
    assert.equal(state.wobble, i === 0 ? 1 : 0);
  }
});

test('a paused frame freezes the full pose and the cutoff history', () => {
  const step = createMotion(), reference = createMotion();
  const start = { ...held, dt: 0, cutoff: 0.75, space: 1 };
  const pose = { ...step(start) };
  reference(start);
  assert.deepEqual(step({ dt: 0, time: 3, awake: 0, cutoff: 0, lfoPhase: [0.7], wobble: 1 }), pose);
  assert.deepEqual(step(held), reference(held));
});

test('cool folds are independent of voice count, brightness, edge and loudness', () => {
  const pose = signals => createMotion()({ ...held, ...signals });
  assert.equal(pose({ notes: 5, level: 1, brightness: 1, edge: 1 }).foldDepth, 0);
  const fm = pose({ warp: 0.5 });
  assert.ok(fm.foldDepth > 0.6 && fm.spiral > 0.6);
  assert.equal(fm.chord, 0);
  assert.equal(fm.facets, 0);
  assert.equal(pose({ formant: 1 }).foldDepth, 0.78);
  assert.equal(pose({ spread: 0.8 }).wingSpan, 1);
  assert.ok(pose({ space: 0.2975 }).droplets > 0.98);
  assert.equal(pose({ space: 0 }).fieldGlow, 0);
});

test('awake silence holds dry motion clocks, then sound, warp and space wake their own clocks', () => {
  const step = createMotion();
  const advance = (signals) => {
    for (let i = 0; i < 60; ++i) step({ ...held, ...signals });
    return { ...step({ ...held, ...signals }) };
  };
  const dry = advance({ level: 0, peak: 0, notes: 0, lfoLead: 0, lfo: [1] });
  for (const clock of ['flowPh', 'spiralPh', 'twist', 'beadPh']) assert.equal(dry[clock], 0);
  const sounding = advance({});
  assert.ok(sounding.flowPh > 0);
  assert.equal(sounding.spiralPh, 0);
  assert.ok(sounding.beadPh > 0, 'resting crystal beads follow the sounding eye');
  const still = advance({ level: 0, peak: 0, notes: 0 });
  assert.equal(still.beadPh, sounding.beadPh);
  const wet = advance({ warp: 0.5, space: 0.3 });
  assert.ok(wet.spiralPh > 0 && wet.beadPh > 0);
});

test('full heat retains the original molten geometry targets', () => {
  const pose = createMotion()({ ...held, drive: 1, resonance: 1, spread: 0.8, space: 0.30 });
  assert.equal(pose.cool, 0);
  assert.equal(pose.droplets, 0.30);
  assert.equal(pose.wingSpan, 0.40);
  assert.ok(Math.abs(pose.foldDepth - 0.182) < 1e-9);
  assert.equal(pose.spiral, 0.78);
});

test('a silent dry patch has no residual spin at any drive setting', () => {
  for (const drive of [0, 0.25, 0.5, 1]) {
    const step = createMotion();
    const silent = { dt: 1 / 60, awake: 1, drive, level: 0, notes: 0 };
    step(silent);
    const state = step(silent);
    for (const key of ['flowPh', 'spiralPh', 'beadPh', 'twist']) assert.equal(state[key], 0);
  }
});

test('the resting crystal yields to any fully travelled glass control', () => {
  const reveal = extra => createMotion()({ ...held, brightness: 0.05, ...extra }).reveal;
  assert.equal(reveal({}), 0);
  assert.equal(reveal({ awake: 0, notes: 0, level: 0, peak: 0 }), 0);
  for (const control of [
    { warp: 1 }, { formant: 1 }, { notes: 4 }, { resonance: 1 }, { brightness: 0.85 },
    { spread: 0.8 }, { width: 1 }, { space: 0.30 }, { cutoff: 0.08 }, { rackCutoff: 0.08 },
  ]) assert.equal(reveal(control), 1, JSON.stringify(control));
  assert.equal(reveal({ warp: 0.5, resonance: 0.25 }), 0.5);
  assert.ok(reveal({ notes: 2 }) < reveal({ notes: 3 }));
});

test('reveal eases across note changes, holds on pause and releases at the same rate across frame rates', () => {
  const transition = fps => {
    const step = createMotion();
    const frame = notes => step({ ...held, dt: 1 / fps, notes }).reveal;
    assert.equal(frame(1), 0);
    const opening = frame(4);
    assert.ok(opening > 0 && opening < 1);
    assert.equal(step({ ...held, dt: 0 }).reveal, opening);
    for (let i = 1; i < fps / 3; i++) frame(4);
    const open = frame(1);
    for (let i = 1; i < fps / 6; i++) frame(1);
    const closing = step({ ...held, dt: 0 }).reveal;
    assert.ok(closing > 0 && closing < open);
    return closing;
  };
  assert.ok(Math.abs(transition(30) - transition(120)) < 1e-10);
});

test('bad signal values cannot poison this frame or later frames', () => {
  const sample = { ...held, time: 1, bands: Array(6).fill(0.04), env: [0.8],
    lfo: Array(10).fill(-0.5), lfoPhase: Array(10).fill(0.75), lfoLead: 0 };
  // Discover reads so a new signal is exercised automatically.
  const fields = new Set();
  createMotion()(new Proxy(sample, {
    get(target, key) { fields.add(key); return target[key]; },
  }));
  const check = (state, field) => {
    for (const [key, value] of Object.entries(state)) {
      assert.ok(Number.isFinite(value), field + ' corrupted ' + key);
    }
  };
  for (const key of fields) {
    for (const bad of [undefined, NaN, Infinity, -Infinity, -100, 100, Number.MAX_VALUE]) {
      const frame = { ...sample, [key]: bad };
      const run = input => {
        const step = createMotion();
        check(step(input), key);
        check(step(sample), key);
        check(step(input), key);
        check(step(sample), key);
      };
      run(frame);
      if (Array.isArray(sample[key])) {
        for (let i = 0; i < sample[key].length; i++) {
          run({ ...sample, [key]: sample[key].with(i, bad), lfoLead: i });
        }
      }
    }
  }
  check(createMotion()({}), 'empty track');
});

test('the first frame after a stall integrates at most 100 ms', () => {
  const stalled = createMotion(), normal = createMotion();
  stalled(held);
  normal(held);
  const next = { ...held, time: 10800, cutoff: 0.1, peak: 1, warp: 1 };
  assert.deepEqual(stalled({ ...next, dt: 10800 }), normal({ ...next, dt: 0.1 }));
});

test('the trait table names each motion value and shader uniform', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = path => readFile(new URL(path, import.meta.url), 'utf8');
  const traits = await read('../../creatures/alive-3d/TRAITS.md');
  const engine = await read('../../tools/3d-stack/alive3d-engine.mjs');
  const uniforms = new Set(engine.match(/\bu_\w+/g));
  const rows = traits.split('\n').filter(line => line.startsWith('| ')).map(line => line.split('|')[1]);
  for (const name of [...Object.keys(createMotion()(held)), ...uniforms]) {
    assert.ok(rows.some(row => row.includes('`' + name + '`') || row.includes('`' + name + '.')), name);
  }
});

test('iris light peaks halfway through warp and leaves the neighbouring poses alone', () => {
  const pose = warp => createMotion()({ ...held, warp }).warpLight;
  assert.deepEqual([0, 0.25, 0.375, 0.5, 0.625, 0.75, 1].map(pose), [0, 0, 0.5, 1, 0.5, 0, 0]);
  assert.equal(createMotion()({ ...held, awake: 0, warp: 0.5 }).warpLight, 0);
});

test('a second note starts the first ring and hands off to the three-note mandala', () => {
  const ring = notes => createMotion()({ ...held, notes }).firstRing;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(ring), [0, 0, 1, 0, 0, 0]);
  assert.equal(createMotion()({ ...held, awake: 0, notes: 2 }).firstRing, 0);
  const step = createMotion();
  step(held);
  const opening = step({ ...held, notes: 2 }).firstRing;
  assert.ok(opening > 0 && opening < 1);
  assert.equal(step({ ...held, dt: 0, notes: 3 }).firstRing, opening);
  assert.ok(step({ ...held, notes: 3 }).firstRing < opening);
});
