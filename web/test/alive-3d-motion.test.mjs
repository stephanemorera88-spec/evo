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
  assert.equal(sounding.beadPh, 0);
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
