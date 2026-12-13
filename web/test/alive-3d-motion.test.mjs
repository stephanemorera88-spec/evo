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
  assert.ok(chord.foldDepth > wide.foldDepth);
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
