import test from "node:test";
import assert from "node:assert/strict";
import { createCreatureHost } from "../creature-host.mjs";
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
