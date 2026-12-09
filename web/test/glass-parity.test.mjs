import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseTrack, playTrack } from "../tracks.mjs";
import { findSlot } from "../../lang/validate.mjs";
import createGlassCreature from "../../creatures/glass/creature.js";
import { makeStubCanvas } from "./stub-canvas.mjs";
import { TRACKS } from "../../creatures/tracks/tracks.mjs";

const TRACK_DIR = new URL("../../creatures/tracks/", import.meta.url);

// The one intended difference: a bypassed reverb or delay contributes nothing to the droplets, where
// the reference counts the bypassed slot's mix.
const INTENDED_TARGETS = { "bypassed-reverb": { dropletOrbit: 0 } };
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// The formulas the page used before creatures were modules: the awake page's `features` listener
// and its 0.14 per frame easing, copied from lang/build-page.mjs at 8c2900f. The rack lookups use
// lang/validate.mjs findSlot, the finder that page used, which does not skip a bypassed slot.
function makeReference(patch, intended = {}) {
  const slotAt = (type) => {
    const path = findSlot(patch, type);
    const m = path && /^fx\.(main|bus1|bus2)\[(\d+)\]$/.exec(path);
    return m ? patch.fx[m[1]][Number(m[2])] : null;
  };
  const hyperMix = () => { const s = slotAt("hyper"); return s ? s.params.dimMix : 0; };
  const telemetry = { coreHeartbeat: 0.22, fluidViscosity: 0.38, crystalSpikes: 0.30, wingSpan: 0.45, dropletOrbit: 0.32, mudFog: 0.0, phaseSlouch: 0.0, brittleStrain: 0.0, harmonyState: 0.72 };
  const smoothTelemetry = Object.assign({}, telemetry);
  return function step(feat, tSec, dt = 1 / 60) {
    const tot = feat.sub + feat.bass + feat.lowMid + feat.mid + feat.presence + feat.air + 1e-6;
    const idleBreath = 0.14 + 0.05 * Math.sin(tSec * 1.8);
    telemetry.coreHeartbeat = clamp01(Math.max(idleBreath, (feat.sub + feat.bass) * 4.2));
    telemetry.fluidViscosity = clamp01((feat.lowMid + feat.mid) / tot * 1.4 + (patch.filter1.on && patch.filter1.type === "formant" ? 0.3 : 0));
    telemetry.crystalSpikes = clamp01(feat.brightness * 2.6 + feat.edge * 0.25);
    telemetry.wingSpan = clamp01(feat.widthNorm * 0.75 + hyperMix() * 0.5);
    const rv = slotAt("reverb"), dl = slotAt("delay");
    telemetry.dropletOrbit = clamp01((rv ? rv.params.mix : 0) * 0.85 + (dl ? dl.params.mix : 0) * 0.65);
    telemetry.mudFog = clamp01((feat.lowMidRatioDb + 6) / 12) * (feat.rms > 0.01 ? 1 : 0);
    telemetry.phaseSlouch = (feat.sub + feat.bass) > 0.005 ? clamp01((0.38 - feat.correlationLow) / 0.95) : 0;
    telemetry.brittleStrain = feat.rms > 0.015 ? clamp01((5.2 - feat.crest) / 3.4) : 0;
    const activeSignal = Math.min(1, feat.rms * 5 + 0.35);
    telemetry.harmonyState = clamp01(activeSignal * (1 - telemetry.mudFog * 0.95) * (1 - telemetry.phaseSlouch * 0.95) * (1 - telemetry.brittleStrain * 0.85));
    Object.assign(telemetry, intended);
    if (dt > 0) {
      const alpha = 1 - (1 - 0.14) ** (dt * 60);
      Object.keys(telemetry).forEach(function (k) {
        smoothTelemetry[k] += (telemetry[k] - smoothTelemetry[k]) * alpha;
      });
    }
    return smoothTelemetry;
  };
}

const UNIFORM_OF = {
  coreHeartbeat: "u_heartbeat", fluidViscosity: "u_viscosity", crystalSpikes: "u_crystals",
  wingSpan: "u_wingSpan", dropletOrbit: "u_droplets", mudFog: "u_mudFog",
  phaseSlouch: "u_phaseSlouch", brittleStrain: "u_strain", harmonyState: "u_harmony",
};

function loadTrack(name) {
  const patch = JSON.parse(readFileSync(new URL(`${name}.patch.json`, TRACK_DIR), "utf8"));
  const feats = parseTrack(readFileSync(new URL(`${name}.jsonl`, TRACK_DIR), "utf8"));
  return { patch, feats, signals: playTrack(feats, patch) };
}

for (const { name } of TRACKS) {
  test(`glass creature uniforms equal the reference formulas to 1e-6 on every frame of ${name}`, () => {
    const { patch, feats, signals } = loadTrack(name);
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createGlassCreature(canvas);
    const reference = makeReference(patch, INTENDED_TARGETS[name]);
    for (let i = 0; i < feats.length; i++) {
      const tSec = i / 60;
      // The reference is the page once awake, so the creature sees awake at 1 throughout.
      creature.draw(Object.freeze({ ...signals[i], awake: 1 }));
      const ref = reference(feats[i], tSec, signals[i].dt);
      for (const [key, uniform] of Object.entries(UNIFORM_OF)) {
        const diff = Math.abs(uniforms[uniform] - ref[key]);
        assert.ok(diff <= 1e-6, `${name} frame ${i} ${uniform}: got ${uniforms[uniform]}, reference ${ref[key]} (diff ${diff})`);
      }
    }
    creature.dispose();
  });
}

test("the bypassed reverb track is the one intended difference: the reference droplets target is 0.51", () => {
  const { patch, feats } = loadTrack("bypassed-reverb");
  const reference = makeReference(patch);
  let smoothed;
  for (let i = 0; i < feats.length; i++) smoothed = reference(feats[i], i / 60);
  assert.ok(Math.abs(smoothed.dropletOrbit - 0.51) < 1e-3, `reference droplets ${smoothed.dropletOrbit}`);
});
