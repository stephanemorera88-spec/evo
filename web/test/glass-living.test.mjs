import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeSignals } from "../signals.mjs";
import { parseTrack, playTrack } from "../tracks.mjs";
import createGlassCreature from "../../creatures/glass/creature.js";
import { makeStubCanvas } from "./stub-canvas.mjs";

function stepFrames(creature, uniforms, state, count, featAt, patch = {}) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const time = (state.frame++) / 60;
    const feat = typeof featAt === "function" ? featAt(i, time) : featAt;
    const active = (feat.rms || 0) > 0.002 || (feat.peak || 0) > 0.005;
    state.prev = computeSignals(feat, patch, { time, active }, state.prev);
    creature.draw(state.prev);
    out.push({ ...uniforms });
  }
  return out;
}

test("breathing rises with env[0] shaped by level and settles back to 0 in silence", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const state = { frame: 0, prev: null };

  const rest = stepFrames(creature, uniforms, state, 10, { rms: 0, peak: 0, envOut: [0, 0, 0, 0] });
  assert.equal(rest[0].u_breath, 0);
  assert.equal(rest.at(-1).u_breath, 0);

  // Soft note: env[0] = 0.5, level = 0.2 -> target 0.35; rising at 0.5 per frame, the first frame is 0.175.
  const soft = stepFrames(creature, uniforms, state, 60, { rms: 0.2, peak: 0.35, envOut: [0.5, 0, 0, 0] });
  assert.ok(Math.abs(soft[0].u_breath - 0.175) < 1e-6, `first soft frame ${soft[0].u_breath}`);
  assert.ok(Math.abs(soft.at(-1).u_breath - 0.35) < 1e-3, `settled soft breath ${soft.at(-1).u_breath}`);

  // Full note: env[0] = 1.0, level = 0.32 -> target clamped to 1.0.
  const loud = stepFrames(creature, uniforms, state, 60, { rms: 0.32, peak: 0.55, envOut: [1.0, 0, 0, 0] });
  assert.ok(loud.at(-1).u_breath > 0.999, `settled loud breath ${loud.at(-1).u_breath}`);
  assert.ok(loud.at(-1).u_breath > soft.at(-1).u_breath);

  // Release falls at 0.06 per frame: 1.0 -> 0.94 on the first silent frame, under 1e-5 after 200 frames (0.94^200 is 4.2e-6).
  const rel = stepFrames(creature, uniforms, state, 200, { rms: 0, peak: 0, envOut: [0, 0, 0, 0] });
  assert.ok(Math.abs(rel[0].u_breath - 0.94) < 1e-3, `first released frame ${rel[0].u_breath}`);
  assert.ok(rel.at(-1).u_breath < 1e-5, `released breath ${rel.at(-1).u_breath}`);

  creature.dispose();
});

const TRACK_DIR = new URL("../../creatures/tracks/", import.meta.url);

function loadTrack(name) {
  const patch = JSON.parse(readFileSync(new URL(`${name}.patch.json`, TRACK_DIR), "utf8"));
  const feats = parseTrack(readFileSync(new URL(`${name}.jsonl`, TRACK_DIR), "utf8"));
  return { patch, feats, signals: playTrack(feats, patch) };
}

test("spine pulse follows lfoPhase[lfoLead], wraps forward, scales brightness by abs(lfo) and awake, and is absent when lfoLead is -1", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const state = { frame: 0, prev: null };

  // Absent when lfoLead is -1 even if lfo arrays carry non-zero values.
  const noLead = stepFrames(creature, uniforms, state, 10, {
    rms: 0.25, peak: 0.45, lfoOut: [0.9, -0.8], lfoPh: [0.4, 0.7],
  }, {});
  assert.deepEqual(noLead[0].u_spinePulse, [0, 0]);
  assert.deepEqual(noLead.at(-1).u_spinePulse, [0, 0]);

  // 2 Hz wobble on lfo2 (index 1) for 3 seconds (180 frames = 6 cycles).
  const patchLfo2 = { matrix: [{ source: "lfo2", target: "filter1.cutoff", amount: 0.6 }] };
  const active = stepFrames(creature, uniforms, state, 180, (i) => {
    const ph = ((i + 1) * 2 / 60) % 1;
    return {
      rms: 0.25, peak: 0.45,
      lfoOut: [0, Math.sin(2 * Math.PI * ph)],
      lfoPh: [0, ph],
    };
  }, patchLfo2);

  let wraps = 0;
  for (let i = 1; i < active.length; i++) {
    const prevPos = active[i - 1].u_spinePulse[0];
    const currPos = active[i].u_spinePulse[0];
    const forwardStep = (currPos - prevPos + 1) % 1;
    assert.ok(forwardStep > 0 && forwardStep < 0.25, `frame ${i} moved backward or jumped: ${prevPos} -> ${currPos}`);
    if (currPos < prevPos - 0.5) wraps++;
  }
  // 6 cycles over 3 seconds at 2 Hz: 5 interior wraps (6th cycle wraps at end).
  assert.ok(wraps >= 5 && wraps <= 6, `2 Hz over 3 s wraps: ${wraps}`);
  assert.ok(active.at(-1).u_spinePulse[1] > 0.2, `glow active ${active.at(-1).u_spinePulse[1]}`);

  // Zero LFO amplitude eases brightness down while phase keeps advancing.
  const zeroAmp = stepFrames(creature, uniforms, state, 60, (i) => ({
    rms: 0.25, peak: 0.45, lfoOut: [0, 0], lfoPh: [0, ((i + 1) * 2 / 60) % 1],
  }), patchLfo2);
  assert.ok(zeroAmp.at(-1).u_spinePulse[1] < 1e-3, `glow with zero lfo output ${zeroAmp.at(-1).u_spinePulse[1]}`);

  // Switching back to lfoLead -1 removes the pulse immediately.
  const cleared = stepFrames(creature, uniforms, state, 1, { rms: 0.25, peak: 0.45 }, {});
  assert.deepEqual(cleared[0].u_spinePulse, [0, 0]);

  creature.dispose();
});

test("spine pulse stays dark at rest while its LFO runs, and lights once awake rises", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const state = { frame: 0, prev: null };
  const patchLfo2 = { matrix: [{ source: "lfo2", target: "filter1.cutoff", amount: 0.6 }] };
  const lfoAt = (ph) => ({ lfoOut: [0, Math.sin(2 * Math.PI * ph)], lfoPh: [0, ph] });

  // No sound and no input: awake stays 0 while the LFO swings to full output.
  const resting = stepFrames(creature, uniforms, state, 60, (i) => ({ rms: 0, peak: 0, ...lfoAt(((i + 1) / 60) % 1) }), patchLfo2);
  for (const f of resting) assert.equal(f.u_spinePulse[1], 0);

  const sounding = stepFrames(creature, uniforms, state, 60, (i) => ({ rms: 0.25, peak: 0.45, ...lfoAt(((i + 1) / 60) % 1) }), patchLfo2);
  assert.ok(Math.max(...sounding.map((f) => f.u_spinePulse[1])) > 0.2, "pulse lights once awake rises");

  creature.dispose();
});

test("a restarted LFO puts the spine pulse at the restarted phase at once instead of easing it backward", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);
  const state = { frame: 0, prev: null };
  const patchLfo2 = { matrix: [{ source: "lfo2", target: "filter1.cutoff", amount: 0.6 }] };

  // 1 Hz on lfo2 for 30 frames reaches phase 0.5, then a note restarts it at 0.02 and it runs on at 1 Hz.
  const phaseAt = (i) => (i < 30 ? (i + 1) / 60 : 0.02 + (i - 30) / 60);
  const frames = stepFrames(creature, uniforms, state, 60, (i) => ({
    rms: 0.25, peak: 0.45, lfoOut: [0, Math.sin(2 * Math.PI * phaseAt(i))], lfoPh: [0, phaseAt(i)],
  }), patchLfo2);

  assert.ok(frames[29].u_spinePulse[0] > 0.4, `pulse before the restart ${frames[29].u_spinePulse[0]}`);
  assert.equal(frames[30].u_spinePulse[0], 0.02);
  for (let i = 31; i < frames.length; i++) {
    const forwardStep = (frames[i].u_spinePulse[0] - frames[i - 1].u_spinePulse[0] + 1) % 1;
    assert.ok(forwardStep > 0 && forwardStep < 0.25, `frame ${i} after the restart: ${frames[i - 1].u_spinePulse[0]} -> ${frames[i].u_spinePulse[0]}`);
  }

  creature.dispose();
});

test("spine pulse makes one pass per LFO cycle on the recorded bass-lfo track", () => {
  const { patch, signals } = loadTrack("bass-lfo");
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);

  const positions = [];
  for (let i = 0; i < signals.length; i++) {
    creature.draw(signals[i]);
    positions.push(uniforms.u_spinePulse[0]);
  }

  // Note-on restarts LFO 1 at 0.1 s (frame 6, phase 0.14 -> 0.0233). The pulse jumps to the restarted phase on
  // that frame and moves forward on every other frame; 7.9 s at 1.4 Hz is 11.06 cycles, so 11 passes.
  let passes = 0;
  const restarts = [];
  for (let i = 1; i < positions.length; i++) {
    const phase = signals[i].lfoPhase[0];
    const drop = signals[i - 1].lfoPhase[0] - phase;
    if (drop > 0 && drop < 0.5) {
      restarts.push(i);
      assert.equal(positions[i], phase, `bass-lfo frame ${i} restart: pulse at ${positions[i]}, phase ${phase}`);
      continue;
    }
    const forwardStep = (positions[i] - positions[i - 1] + 1) % 1;
    assert.ok(forwardStep > 0 && forwardStep < 0.2, `bass-lfo frame ${i} moved backward: ${positions[i - 1]} -> ${positions[i]}`);
    if (positions[i] < positions[i - 1] - 0.5) passes++;
  }
  assert.deepEqual(restarts, [6]);
  const expectedPasses = Math.floor((8.0 - 0.1) * patch.lfo1.rate);
  assert.equal(passes, expectedPasses);

  creature.dispose();
});

test("skin is 0 at drive 0, rises monotonically with drive, is readable at 0.3, and reaches full at 1", () => {
  const drives = [0, 0.15, 0.3, 0.6, 1.0];
  const settled = drives.map((drive) => {
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createGlassCreature(canvas);
    const state = { frame: 0, prev: null };
    const frames = stepFrames(creature, uniforms, state, 80, { rms: 0.2, peak: 0.45, drive });
    creature.dispose();
    return { first: frames[0].u_skin, last: frames.at(-1).u_skin };
  });

  assert.equal(settled[0].first, 0);
  assert.equal(settled[0].last, 0);
  for (let i = 1; i < settled.length; i++) {
    assert.ok(settled[i].last > settled[i - 1].last, `drive ${drives[i]} (${settled[i].last}) not above drive ${drives[i - 1]} (${settled[i - 1].last})`);
  }
  // At drive 0.3 target is 0.3^0.75 (~0.4054), readable well above 0.35.
  assert.ok(settled[2].last > 0.38 && settled[2].last < 0.43, `skin at drive 0.3: ${settled[2].last}`);
  assert.ok(settled[4].last > 0.999, `skin at drive 1.0: ${settled[4].last}`);
});

test("with env all zero, lfoLead -1 and drive 0 the three living uniforms sit at exact neutral values", () => {
  const { signals } = loadTrack("silence");
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);

  for (let i = 0; i < signals.length; i++) {
    creature.draw(signals[i]);
    assert.equal(uniforms.u_breath, 0, `silence frame ${i} u_breath`);
    assert.deepEqual(uniforms.u_spinePulse, [0, 0], `silence frame ${i} u_spinePulse`);
    assert.equal(uniforms.u_skin, 0, `silence frame ${i} u_skin`);
  }

  // Even when audio bands and level are active, keeping env all zero, lfoLead -1 and drive 0 holds all three at neutral.
  const state = { frame: 0, prev: null };
  const frames = stepFrames(creature, uniforms, state, 30, {
    rms: 0.25, peak: 0.5, sub: 0.2, bass: 0.2, mid: 0.15, brightness: 0.4,
    envOut: [0, 0, 0, 0], drive: 0,
  }, {});
  for (const f of frames) {
    assert.equal(f.u_breath, 0);
    assert.deepEqual(f.u_spinePulse, [0, 0]);
    assert.equal(f.u_skin, 0);
  }

  creature.dispose();
});

test("glass shader source starts with #version 300 es, declares every uniform it sets, balances delimiters, and compiles", () => {
  const { canvas, uniforms } = makeStubCanvas();
  const gl = canvas.getContext("webgl2");
  const shaderSources = [];
  gl.shaderSource = (_sh, code) => { shaderSources.push(code); };

  const creature = createGlassCreature(canvas);
  assert.equal(shaderSources.length, 2, "VERT_SRC and FRAG_SRC compiled");
  const [vert, frag] = shaderSources;
  assert.ok(vert.startsWith("#version 300 es\n"), "VERT_SRC starts with #version 300 es");
  assert.ok(frag.startsWith("#version 300 es\n"), "FRAG_SRC starts with #version 300 es");

  const checkBalanced = (code, label) => {
    const clean = code.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const pairs = { "{": "}", "(": ")", "[": "]" };
    const closers = new Set(Object.values(pairs));
    const stack = [];
    for (const ch of clean) {
      if (pairs[ch]) stack.push(pairs[ch]);
      else if (closers.has(ch)) assert.equal(stack.pop(), ch, `unbalanced ${ch} in ${label}`);
    }
    assert.equal(stack.length, 0, `unclosed ${stack.join("")} in ${label}`);
  };
  checkBalanced(vert, "VERT_SRC");
  checkBalanced(frag, "FRAG_SRC");

  const sig = computeSignals({ rms: 0.2, peak: 0.4, envOut: [0.5, 0, 0, 0], drive: 0.4, lfoOut: [0.5], lfoPh: [0.25] }, {
    matrix: [{ source: "lfo1", target: "filter1.cutoff", amount: 0.5 }],
  }, { time: 0.5, active: true }, null);
  creature.draw(sig);
  creature.dispose();

  for (const name of ["u_breath", "u_spinePulse", "u_skin", ...Object.keys(uniforms)]) {
    assert.ok(name in uniforms, `uniform ${name} was set during draw`);
    const decl = new RegExp(`\\buniform\\s+\\w+\\s+${name}\\s*;`);
    assert.ok(decl.test(frag), `FRAG_SRC declares ${name}`);
  }

  if (existsSync("/opt/homebrew/bin/glslc")) {
    const dir = mkdtempSync(join(tmpdir(), "evo-glsl-"));
    try {
      const vertFile = join(dir, "glass.vert");
      const fragFile = join(dir, "glass.frag");
      writeFileSync(vertFile, vert.replace(/^#version 300 es/, "#version 310 es"));
      writeFileSync(fragFile, frag.replace(/^#version 300 es/, "#version 310 es"));
      execFileSync("/opt/homebrew/bin/glslc", ["--target-env=opengl", "-fauto-bind-uniforms", "-fauto-map-locations", "-fshader-stage=vert", vertFile, "-o", join(dir, "vert.spv")]);
      execFileSync("/opt/homebrew/bin/glslc", ["--target-env=opengl", "-fauto-bind-uniforms", "-fauto-map-locations", "-fshader-stage=frag", fragFile, "-o", join(dir, "frag.spv")]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("a plucked track gives a shorter breathing swell than a held note track", () => {
  const measureLongestSwell = (trackName, threshold) => {
    const { signals } = loadTrack(trackName);
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createGlassCreature(canvas);
    let current = 0;
    let longest = 0;
    let peak = 0;
    for (const sig of signals) {
      creature.draw(sig);
      peak = Math.max(peak, uniforms.u_breath);
      if (uniforms.u_breath > threshold) {
        current++;
        longest = Math.max(longest, current);
      } else {
        current = 0;
      }
    }
    creature.dispose();
    return { longest, peak };
  };

  const pluck = measureLongestSwell("plucked-breath", 0.08);
  const held = measureLongestSwell("formant-filter", 0.08);

  assert.ok(pluck.peak > 0.25, `plucked-breath peak u_breath ${pluck.peak}`);
  assert.ok(pluck.longest > 0 && pluck.longest < 45, `plucked-breath longest swell frames ${pluck.longest}`);
  assert.ok(held.longest > 300, `formant-filter longest swell frames ${held.longest}`);
  assert.ok(pluck.longest < held.longest * 0.2, `pluck (${pluck.longest}) vs held (${held.longest})`);
});

test("the driven-skin track roughens u_skin strongly without tripping u_strain", () => {
  const { signals } = loadTrack("driven-skin");
  const { canvas, uniforms } = makeStubCanvas();
  const creature = createGlassCreature(canvas);

  let maxSkin = 0;
  let maxStrain = 0;
  for (const sig of signals) {
    creature.draw(sig);
    maxSkin = Math.max(maxSkin, uniforms.u_skin);
    maxStrain = Math.max(maxStrain, uniforms.u_strain);
  }
  creature.dispose();

  assert.ok(maxSkin > 0.88, `driven-skin max u_skin ${maxSkin}`);
  assert.equal(maxStrain, 0, `driven-skin max u_strain ${maxStrain}`);
});
