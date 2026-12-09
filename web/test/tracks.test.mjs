import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseTrack, playTrack } from "../tracks.mjs";
import { TRACKS } from "../../creatures/tracks/tracks.mjs";

const TRACK_DIR = new URL("../../creatures/tracks/", import.meta.url);

function loadTrack(name) {
  const jsonlUrl = new URL(`${name}.jsonl`, TRACK_DIR);
  const bytes = statSync(jsonlUrl).size;
  assert.ok(bytes > 0 && bytes < 400 * 1024, `${name}.jsonl size ${bytes} must be under 400 KB`);
  const patch = JSON.parse(readFileSync(new URL(`${name}.patch.json`, TRACK_DIR), "utf8"));
  const feats = parseTrack(readFileSync(jsonlUrl, "utf8"));
  assert.ok(feats.length >= 360 && feats.length <= 600, `${name} frame count ${feats.length} must be 6..10 s at 60 Hz`);
  const sigs = playTrack(feats, patch);
  return { patch, frames: feats.map((feat, i) => ({ feat, sig: sigs[i] })) };
}

test("recorded tracks exist, stay under 400 KB, and produce acoustic signals matching each brief scenario", () => {
  const loaded = Object.fromEntries(TRACKS.map(({ name }) => [name, loadTrack(name)]));

  for (const { sig } of loaded["silence"].frames) {
    assert.equal(sig.level, 0);
    assert.equal(sig.peak, 0);
    assert.equal(sig.notes, 0);
    assert.equal(sig.awake, 0);
  }

  const bass = loaded["bass-lfo"].frames;
  assert.equal(bass[0].sig.lfoLead, 0);
  assert.ok(bass.some(({ sig }) => sig.notes >= 1 && sig.bands[0] + sig.bands[1] > 0.05));
  const lfoVals = bass.map(({ sig }) => sig.lfo[sig.lfoLead]);
  assert.ok(Math.min(...lfoVals) < -0.5 && Math.max(...lfoVals) > 0.5);

  const chord = loaded["chord-reverb"].frames;
  assert.ok(chord[0].sig.space > 0.2);
  assert.ok(chord.some(({ sig }) => sig.notes >= 3));
  assert.ok(chord[10].sig.env[0] > 0 && chord[10].sig.env[0] < chord[90].sig.env[0]);

  const dist = loaded["distorted-flaws"].frames;
  assert.ok(dist.some(({ sig }) => sig.drive > 0.5));
  assert.ok(dist.some(({ sig }) => sig.strain > 0.42), "distorted track must trip strain flaw (> 0.42)");
  assert.ok(dist.some(({ sig }) => sig.mud > 0.35), "distorted track must trip mud flaw (> 0.35)");

  assert.ok(loaded["formant-filter"].frames.every(({ sig }) => sig.formant === 1));
  assert.ok(loaded["hyper-spread"].frames.every(({ sig }) => sig.spread === 0.6));
  assert.ok(loaded["bypassed-reverb"].frames.every(({ sig }) => sig.space === 0));
  assert.ok(bass.some(({ sig }) => sig.awake > 0.9), "a held note wakes the creature");
});

const hasClang = (() => {
  try { execFileSync("clang++", ["--version"], { stdio: "ignore" }); return true; } catch { return false; }
})();

test("every committed track equals its rebuild from creatures/tracks/tracks.mjs byte for byte", { skip: hasClang ? false : "clang++ is not installed" }, () => {
  const script = fileURLToPath(new URL("build.mjs", TRACK_DIR));
  const result = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^\d+ tracks match their rebuild/);
});
