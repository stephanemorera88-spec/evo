import test from "node:test";
import assert from "node:assert/strict";
import { createCreatureHost, MAX_RENDER_PIXELS, capRenderSize, startRenderLoop, selectableCreatures } from "../creature-host.mjs";
import { screenZoneAt } from "../zones.mjs";

function setup(factories) {
  const failures = [];
  let canvases = 0;
  const host = createCreatureHost({
    factories,
    fallback: "example",
    freshCanvas: () => ({ id: ++canvases }),
    onFailure: (name, err) => failures.push([name, err.message]),
  });
  return { host, failures, canvases: () => canvases };
}

const quiet = (log, name) => () => ({ draw: () => log.push(`${name} draw`), dispose: () => log.push(`${name} dispose`) });

test("choose mounts the creature on a fresh canvas and disposes the one before", () => {
  const log = [];
  const { host, canvases } = setup({ glass: quiet(log, "glass"), example: quiet(log, "example") });
  host.choose("glass");
  host.draw({});
  host.choose("example");
  assert.deepEqual(log, ["glass draw", "glass dispose"]);
  assert.equal(host.mounted, "example");
  assert.equal(host.chosen, "example");
  assert.equal(canvases(), 2);
  host.choose("missing");
  assert.equal(host.chosen, "example", "an unknown name falls back to the example");
});

test("a creature that throws is replaced by the example for the session while the user's choice is kept", () => {
  const log = [];
  const throwsInDraw = () => ({ draw() { throw new Error("planted draw error"); }, dispose: () => log.push("bad dispose") });
  const { host, failures } = setup({ bad: throwsInDraw, example: quiet(log, "example") });
  host.choose("bad");
  host.draw({});
  assert.equal(host.mounted, "example");
  assert.equal(host.chosen, "bad");
  assert.deepEqual(failures, [["bad", "planted draw error"]]);
  host.draw({});
  assert.deepEqual(log, ["bad dispose", "example draw"]);

  const throwsAtStart = () => { throw new Error("planted start error"); };
  const second = setup({ broken: throwsAtStart, example: quiet([], "example") });
  second.host.choose("broken");
  assert.equal(second.host.mounted, "example");
  assert.equal(second.host.chosen, "broken");
  assert.deepEqual(second.failures, [["broken", "planted start error"]]);
});

test("when the example itself throws the host draws nothing and does not loop", () => {
  const { host, failures } = setup({ example: () => ({ draw() { throw new Error("example broke"); }, dispose() {} }) });
  host.choose("example");
  host.draw({});
  host.draw({});
  assert.equal(host.mounted, null);
  assert.equal(failures.length, 1);
});

test("zoneAt asks the creature and falls back to the screen zones when it has none or it throws", () => {
  const { host } = setup({
    own: () => ({ draw() {}, dispose() {}, zoneAt: () => "crown" }),
    none: () => ({ draw() {}, dispose() {} }),
    example: () => ({ draw() {}, dispose() {}, zoneAt() { throw new Error("zone error"); } }),
  });
  host.choose("own");
  assert.equal(host.zoneAt(0.9, 0.9), "crown");
  host.choose("none");
  assert.equal(host.zoneAt(0.5, 0.5), screenZoneAt(0.5, 0.5));
  host.choose("example");
  assert.equal(host.zoneAt(0.25, 0.5), screenZoneAt(0.25, 0.5));
});

test("the screen zones split the canvas into core, crown, left, right and outside", () => {
  assert.equal(screenZoneAt(0.5, 0.5), "core");
  assert.equal(screenZoneAt(0.5, 0.2), "crown");
  assert.equal(screenZoneAt(0.25, 0.5), "left");
  assert.equal(screenZoneAt(0.75, 0.5), "right");
  assert.equal(screenZoneAt(0.05, 0.95), null);
});

test("failed loading falls back, while a stale failure cannot replace the current creature", async () => {
  const log = [];
  const pending = [];
  const { host, failures } = setup({
    loading: () => ({
      ready: new Promise((_, reject) => pending.push(reject)),
      dispose: () => log.push("disposed"),
    }),
    glass: quiet(log, "glass"),
    example: quiet(log, "example"),
  });
  for (let i = 0; i < 5; ++i) {
    host.choose("loading");
    host.choose("glass");
    pending[i](new Error("late load"));
    await Promise.resolve();
    assert.equal(host.mounted, "glass");
  }
  host.choose("loading");
  pending.at(-1)(new Error("failed asset"));
  await Promise.resolve();
  assert.equal(host.mounted, "example");
  assert.deepEqual(failures, [["loading", "failed asset"]]);
  assert.equal(log.filter(x => x === "disposed").length, 6);
});

test("a lost Alive 3D context switches once to a fresh fallback canvas", async () => {
  const { default: alive } = await import("../../creatures/alive-3d/creature.js");
  const { host, failures, canvases } = setup({
    alive: () => alive({ getContext: () => ({ isContextLost: () => true }) }),
    example: quiet([], "example"),
  });
  host.choose("alive");
  host.draw({});
  host.draw({});
  assert.equal(host.mounted, "example");
  assert.equal(canvases(), 2);
  assert.deepEqual(failures, [["alive", "WebGL context lost"]]);
});

test("paused motion holds its phases and spiral harmonics stay continuous through wraps", async () => {
  const { createMotion } = await import("../../creatures/alive-3d/creature.js");
  const advance = createMotion();
  const input = { dt: 1 / 60, awake: 1, warp: 1, drive: 1, level: 0.4, space: 1 };
  const first = { ...advance(input) };
  assert.deepEqual(advance({ ...input, dt: 0 }), first);
  let prev = first;
  let wraps = 0;
  for (let i = 0; i < 1200; ++i) {
    const next = advance(input);
    for (const k of [2.2, 4.4]) {
      assert.ok(Math.abs(Math.cos(next.spiralPh * k) - Math.cos(prev.spiralPh * k)) < 0.42);
    }
    if (next.spiralPh < prev.spiralPh) ++wraps;
    assert.ok(Math.abs(Math.sin(next.twist) - Math.sin(prev.twist)) < 0.05);
    prev = { ...next };
  }
  assert.ok(wraps >= 3);
});

test("capRenderSize keeps backing sizes within MAX_RENDER_PIXELS while preserving aspect ratio", () => {
  assert.equal(MAX_RENDER_PIXELS, 2_200_000);
  assert.deepEqual(capRenderSize(1120, 700), { width: 1120, height: 700 });
  assert.deepEqual(capRenderSize(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(capRenderSize(0, -4), { width: 1, height: 1 });

  const retina = capRenderSize(2748, 1752);
  assert.deepEqual(retina, { width: 1857, height: 1184 });
  assert.ok(retina.width * retina.height <= MAX_RENDER_PIXELS);
  assert.ok(Math.abs(retina.width / retina.height - 2748 / 1752) < 0.001);

  const stage5k = capRenderSize(5120, 1670);
  assert.ok(stage5k.width * stage5k.height <= MAX_RENDER_PIXELS);
  assert.ok(Math.abs(stage5k.width / stage5k.height - 5120 / 1670) < 0.002);
});

test("a failing frame logs once and never stops the render loop", () => {
  const frames = [], errors = [], draws = [];
  startRenderLoop((time) => {
    if (time < 3) throw new Error("step failed");
    draws.push(time);
  }, (error) => errors.push(error.message), (callback) => frames.push(callback));
  for (const time of [1, 2, 3]) {
    assert.equal(frames.length, 1);
    frames.shift()(time);
  }
  assert.deepEqual(errors, ["step failed"]);
  assert.deepEqual(draws, [3]);
  assert.equal(frames.length, 1);
});

test("example stays available to saved sessions and fallback but is absent from the menu", () => {
  const factories = {
    glass: quiet([], "glass"),
    example: quiet([], "example"),
    broken: () => { throw Error("broken"); },
  };
  assert.deepEqual(selectableCreatures(factories), ["glass", "broken"]);
  const { host } = setup(factories);
  host.choose("example");
  assert.equal(host.mounted, "example");
  host.choose("broken");
  assert.equal(host.mounted, "example");
  assert.equal(host.chosen, "broken");
});
