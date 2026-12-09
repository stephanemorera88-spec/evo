import test from "node:test";
import assert from "node:assert/strict";
import { computeSignals, createActivity } from "../signals.mjs";
import createGlassCreature from "../../creatures/glass/creature.js";
import { makeStubCanvas } from "./stub-canvas.mjs";

const SILENT = { rms: 0, peak: 0 };

// Runs the glass creature at 60 frames per second from `from` to `to` seconds, with `clockAt(t)`
// supplying the rest of the clock, and returns the uniforms seen on each frame.
function run(creature, uniforms, state, from, to, clockAt) {
  const seen = [];
  for (let i = Math.round(from * 60); i < Math.round(to * 60); i++) {
    const time = i / 60;
    state.prev = computeSignals(SILENT, {}, { time, ...clockAt(time) }, state.prev);
    creature.draw(state.prev);
    seen.push({ time, heartbeat: uniforms.u_heartbeat, awake: uniforms.u_awake, camRot: uniforms.u_camRot });
  }
  return seen;
}

test("at rest with awake 0 the heartbeat keeps breathing across the dormant range 0.10 to 0.30", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const seen = run(creature, uniforms, { prev: null }, 0, 10, () => ({ active: false }));
  const beats = seen.map((f) => f.heartbeat);
  assert.ok(seen.every((f) => f.awake === 0));
  assert.ok(Math.min(...beats) >= 0.10 && Math.max(...beats) <= 0.30, `range ${Math.min(...beats)} to ${Math.max(...beats)}`);
  assert.ok(Math.max(...beats) - Math.min(...beats) > 0.15, `swing ${Math.max(...beats) - Math.min(...beats)}`);
});

test("awake rises by 4% of the distance per frame after input and falls back once the hold ends", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const activity = createActivity();
  activity.input(0);
  const seen = run(creature, uniforms, { prev: null }, 0, 6, (t) => ({ active: activity.activeAt(t, SILENT) }));
  const at = (t) => seen[Math.round(t * 60)].awake;
  // 4% of the remaining distance per frame at 60 frames per second is 1 - 0.96^120 after two seconds.
  assert.ok(Math.abs(at(2) - (1 - 0.96 ** 120)) < 1e-9, `awake at 2 s ${at(2)}`);
  assert.ok(at(3) > 0.99);
  assert.ok(at(5.5) < 0.01, `awake at 5.5 s ${at(5.5)}`);
});

test("hover tilt follows the pointer and returns to neutral when the pointer leaves the canvas", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const state = { prev: null };
  const close = (got, want) => Math.abs(got[0] - want[0]) < 1e-3 && Math.abs(got[1] - want[1]) < 1e-3;

  let seen = run(creature, uniforms, state, 0, 2, () => ({ pointerX: 1, pointerY: 0 }));
  assert.ok(close(seen.at(-1).camRot, [0.28, -0.22]), `top right ${seen.at(-1).camRot}`);
  seen = run(creature, uniforms, state, 2, 4, () => ({ pointerX: 0, pointerY: 1 }));
  assert.ok(close(seen.at(-1).camRot, [-0.28, 0.22]), `bottom left ${seen.at(-1).camRot}`);
  seen = run(creature, uniforms, state, 4, 6, () => ({ pointerX: -1, pointerY: -1 }));
  assert.ok(close(seen.at(-1).camRot, [0, 0.06]), `outside ${seen.at(-1).camRot}`);
});
