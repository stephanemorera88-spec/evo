import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseTrack, playTrack } from "../tracks.mjs";
import { makeStubCanvas } from "./stub-canvas.mjs";
import CREATURES from "../../creatures/list.mjs";
import { TRACKS } from "../../creatures/tracks/tracks.mjs";

const CREATURES_DIR = new URL("../../creatures/", import.meta.url);
const TRACKS_DIR = new URL("../../creatures/tracks/", import.meta.url);
const FIXTURES_DIR = new URL("./fixtures/", import.meta.url);

const SIGNALS_V1_KEYS = new Set([
  "time", "dt", "awake", "level", "peak", "bands", "brightness", "width",
  "warmth", "drift", "detune", "rackCutoff", "wobble", "lfoRate",
  "notes", "env", "lfo", "lfoPhase", "lfoLead", "tempo",
  "drive", "cutoff", "resonance", "warp", "space", "squeeze",
  "mud", "phase", "strain", "edge", "formant", "spread", "pointerX", "pointerY",
]);

function loadAllTracks() {
  return TRACKS.map(({ name }) => {
    const patch = JSON.parse(readFileSync(new URL(`${name}.patch.json`, TRACKS_DIR), "utf8"));
    return { name, frames: playTrack(parseTrack(readFileSync(new URL(`${name}.jsonl`, TRACKS_DIR), "utf8")), patch) };
  });
}

async function verifyCreatureModule(moduleUrl, tracks) {
  const mod = await import(moduleUrl);
  assert.equal(typeof mod.default, "function", `${moduleUrl} must default-export createCreature(canvas)`);
  const { canvas, getDrawCalls } = makeStubCanvas();
  const creature = mod.default(canvas);
  assert.ok(creature && typeof creature.draw === "function", `${moduleUrl} must return draw(signals)`);
  assert.equal(typeof creature.dispose, "function", `${moduleUrl} must return dispose()`);
  if (creature.zoneAt !== undefined) {
    assert.equal(typeof creature.zoneAt, "function");
  }

  const readKeys = new Set();
  const badKeys = new Set();

  for (const track of tracks) {
    for (const rawSig of track.frames) {
      const proxied = new Proxy(rawSig, {
        get(target, prop, receiver) {
          if (typeof prop === "string") {
            readKeys.add(prop);
            if (!SIGNALS_V1_KEYS.has(prop)) badKeys.add(prop);
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      creature.draw(proxied);
    }
  }

  if (badKeys.size > 0) {
    throw new Error(`read unknown signal key(s): ${[...badKeys].join(", ")}`);
  }
  if (getDrawCalls() === 0) {
    throw new Error("creature never drew on canvas across all tracks");
  }

  if (typeof creature.zoneAt === "function") {
    const validZones = new Set(["crown", "core", "left", "right", null]);
    for (const [x, y] of [[0.5, 0.5], [0.5, 0.15], [0.2, 0.5], [0.8, 0.5], [0.02, 0.98]]) {
      const z = creature.zoneAt(x, y);
      assert.ok(validZones.has(z), `invalid zoneAt(${x}, ${y}) result: ${z}`);
    }
  }

  creature.dispose();
  return { readKeys, drawCalls: getDrawCalls() };
}

test("every creature in creatures/list.mjs satisfies the creature contract on every recorded track", async () => {
  const tracks = loadAllTracks();
  assert.ok(CREATURES.includes("glass") && CREATURES.includes("example"), "glass and example must ship");

  for (const name of CREATURES) {
    const res = await verifyCreatureModule(new URL(`${name}/creature.js`, CREATURES_DIR).href, tracks);
    if (name === "example") {
      for (const req of ["level", "bands", "lfo", "lfoLead", "drive", "mud", "phase", "strain"]) {
        assert.ok(res.readKeys.has(req), `example creature must read ${req}`);
      }
    }
  }
});

test("contract verifier catches planted fixtures: throws in draw, reads unknown signal key, and never draws", async () => {
  const tracks = loadAllTracks();
  await assert.rejects(
    () => verifyCreatureModule(new URL("throws-in-draw.js", FIXTURES_DIR).href, tracks),
    /planted draw error/
  );
  await assert.rejects(
    () => verifyCreatureModule(new URL("reads-unknown-signal.js", FIXTURES_DIR).href, tracks),
    /read unknown signal key\(s\): nonContractKey/
  );
  await assert.rejects(
    () => verifyCreatureModule(new URL("never-draws.js", FIXTURES_DIR).href, tracks),
    /creature never drew on canvas/
  );
});
