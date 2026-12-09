import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeSignals } from "../signals.mjs";
import { parseTrack, playTrack } from "../tracks.mjs";
import { TRACKS } from "../../creatures/tracks/tracks.mjs";
import createAliveCreature from "../../creatures/alive/creature.js";
import createGlassCreature from "../../creatures/glass/creature.js";
import { makeStubCanvas } from "./stub-canvas.mjs";

const TRACK_DIR = new URL("../../creatures/tracks/", import.meta.url);

function loadTrack(name) {
  const patch = JSON.parse(readFileSync(new URL(`${name}.patch.json`, TRACK_DIR), "utf8"));
  const feats = parseTrack(readFileSync(new URL(`${name}.jsonl`, TRACK_DIR), "utf8"));
  return { patch, feats, signals: playTrack(feats, patch) };
}

function makeMockVideoEnv(opts = {}) {
  const videos = [];
  const createdUrls = [];
  const revokedUrls = [];
  let fetchCalls = 0;

  const document = {
    createElement(tag) {
      assert.equal(tag, "video");
      let time = 0;
      let srcVal = "";
      let throwNextSeek = false;
      const v = {
        muted: false,
        playsInline: false,
        preload: "none",
        readyState: opts.initialReadyState ?? 4,
        seeking: false,
        paused: true,
        playbackRate: 1,
        playCalls: 0,
        pauseCalls: 0,
        loadCalls: 0,
        get src() {
          return srcVal;
        },
        set src(val) {
          srcVal = String(val);
        },
        get currentTime() {
          return time;
        },
        set currentTime(val) {
          if (throwNextSeek || v.throwOnSeek) {
            throwNextSeek = false;
            throw new Error("InvalidStateError: media not ready to seek");
          }
          time = Number(val);
          if (v.seekHoldFrames > 0) {
            v.seeking = true;
          }
        },
        seekHoldFrames: 0,
        throwOnSeek: false,
        failNextSeekOnce() {
          throwNextSeek = true;
        },
        play() {
          v.paused = false;
          v.playCalls += 1;
          return Promise.resolve();
        },
        pause() {
          v.paused = true;
          v.pauseCalls += 1;
        },
        removeAttribute(attr) {
          if (attr === "src") srcVal = "";
        },
        load() {
          v.loadCalls += 1;
        },
        advanceWallClock(dtSec) {
          if (v.seeking && v.seekHoldFrames > 0) {
            v.seekHoldFrames -= 1;
            if (v.seekHoldFrames === 0) v.seeking = false;
          }
          if (!v.paused && !v.seeking && dtSec > 0) {
            time += dtSec * v.playbackRate;
          }
        },
      };
      videos.push(v);
      return v;
    },
  };

  const fetch = opts.fetch || (async () => {
    fetchCalls += 1;
    return {
      ok: true,
      status: 200,
      blob: async () => ({ size: 1024, type: "video/mp4" }),
    };
  });

  const createObjectURL = (blob) => {
    assert.ok(blob);
    const url = `blob:evo-states-${createdUrls.length + 1}`;
    createdUrls.push(url);
    return url;
  };

  const revokeObjectURL = (url) => {
    revokedUrls.push(url);
  };

  return {
    env: { document, fetch, createObjectURL, revokeObjectURL },
    videos,
    createdUrls,
    revokedUrls,
    getFetchCalls: () => fetchCalls,
  };
}

async function flushMicrotasks() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function makeSignals(overrides = {}) {
  return Object.freeze({
    time: 1.0,
    dt: 1 / 60,
    awake: 1.0,
    level: 0.0,
    peak: 0.0,
    bands: Object.freeze([0, 0, 0, 0, 0, 0]),
    brightness: 0.0,
    width: 0.0,
    notes: 0,
    env: Object.freeze([0, 0, 0, 0]),
    lfo: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    lfoPhase: Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    lfoLead: -1,
    tempo: 120,
    drive: 0.0,
    cutoff: 0.5,
    resonance: 0.0,
    warp: 0.0,
    space: 0.0,
    squeeze: 0.0,
    edge: 0.0,
    formant: 0,
    spread: 0.0,
    pointerX: -1,
    pointerY: -1,
    mud: 0.0,
    phase: 0.0,
    strain: 0.0,
    ...overrides,
  });
}

test("alive shader compiles cleanly without global g_pull/g_w state, declares all uniforms, uses 0.62..1.06 awake dimming and 0.5x strain, and frees GL resources on dispose", () => {
  const { canvas, uniforms, getDrawCalls, getDeletes } = makeStubCanvas({ width: 960, height: 540 });
  const gl = canvas.getContext("webgl2");
  const shaderSources = [];
  gl.shaderSource = (_sh, code) => { shaderSources.push(code); };

  const creature = createAliveCreature(canvas);
  assert.equal(typeof creature.zoneAt, "function");
  assert.equal(creature.zoneAt(0.5, 0.5), "core");
  assert.equal(shaderSources.length, 2, "VERT_SRC and FRAG_SRC compiled");

  const [vert, frag] = shaderSources;
  assert.ok(vert.startsWith("#version 300 es\n"));
  assert.ok(frag.startsWith("#version 300 es\n"));
  assert.equal(/\bg_pull\b|\bg_w\b/.test(frag), false, "shader must not use mutable globals g_pull or g_w");
  assert.match(frag, /AWAKE_GAIN_RANGE\s*=\s*vec2\(0\.62,\s*1\.06\)/);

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

  for (let i = 0; i < 80; i++) {
    creature.draw(makeSignals({ time: (i + 1) / 60, dt: 1 / 60, level: 0.25, peak: 0.5, strain: 1.0 }));
  }
  assert.equal(getDrawCalls(), 80);
  assert.ok(Math.abs(uniforms.u_strain - 0.5) < 1e-3, `brittleStrain runs at 0.5 * strain, got ${uniforms.u_strain}`);

  for (const name of ["u_fade", "u_morph", "u_flinch", "u_breath", "u_spinePulse", "u_skin", ...Object.keys(uniforms)]) {
    assert.ok(name in uniforms, `uniform ${name} set during draw`);
    const decl = new RegExp(`\\buniform\\s+\\w+\\s+${name}\\s*;`);
    assert.ok(decl.test(frag), `FRAG_SRC declares ${name}`);
  }

  creature.dispose();
  assert.equal(getDeletes(), 6, "dispose deletes 2 textures, quad buffer, program, vertex shader, and fragment shader");
  creature.draw(makeSignals({ time: 2.0 }));
  assert.equal(getDrawCalls(), 80, "draw after dispose is a no-op");

  if (existsSync("/opt/homebrew/bin/glslc")) {
    const dir = mkdtempSync(join(tmpdir(), "evo-alive-glsl-"));
    try {
      const vertFile = join(dir, "alive.vert");
      const fragFile = join(dir, "alive.frag");
      writeFileSync(vertFile, vert.replace(/^#version 300 es/, "#version 310 es"));
      writeFileSync(fragFile, frag.replace(/^#version 300 es/, "#version 310 es"));
      execFileSync("/opt/homebrew/bin/glslc", ["--target-env=opengl", "-fauto-bind-uniforms", "-fauto-map-locations", "-fshader-stage=vert", vertFile, "-o", join(dir, "vert.spv")]);
      execFileSync("/opt/homebrew/bin/glslc", ["--target-env=opengl", "-fauto-bind-uniforms", "-fauto-map-locations", "-fshader-stage=frag", fragFile, "-o", join(dir, "frag.spv")]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("dispose() revokes blob URLs via refcounting, revokes in-flight loads when disposed early, and never caches failed fetches", async () => {
  // 1. Failed fetch (network error and HTTP 500) is never permanently cached.
  let attempt = 0;
  const flakyMock = makeMockVideoEnv({
    fetch: async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("network down");
      if (attempt === 2) return { ok: false, status: 500, blob: async () => ({}) };
      return { ok: true, status: 200, blob: async () => ({ size: 512 }) };
    },
  });

  const cFail1 = createAliveCreature(makeStubCanvas().canvas, flakyMock.env);
  await flushMicrotasks();
  assert.equal(flakyMock.createdUrls.length, 0);
  cFail1.dispose();

  const cFail2 = createAliveCreature(makeStubCanvas().canvas, flakyMock.env);
  await flushMicrotasks();
  assert.equal(flakyMock.createdUrls.length, 0);
  cFail2.dispose();

  const cRecovered = createAliveCreature(makeStubCanvas().canvas, flakyMock.env);
  await flushMicrotasks();
  assert.equal(attempt, 3, "retried fetch after failures");
  assert.equal(flakyMock.createdUrls.length, 1);
  assert.equal(flakyMock.revokedUrls.length, 0);
  cRecovered.dispose();
  cRecovered.dispose(); // idempotent second dispose
  assert.deepEqual(flakyMock.revokedUrls, [flakyMock.createdUrls[0]], "revoked exactly once on dispose");

  // 2. Concurrent instances share the blob URL and revoke only when the last instance disposes.
  const sharedMock = makeMockVideoEnv();
  const cA = createAliveCreature(makeStubCanvas().canvas, sharedMock.env);
  const cB = createAliveCreature(makeStubCanvas().canvas, sharedMock.env);
  await flushMicrotasks();
  assert.equal(sharedMock.getFetchCalls(), 1, "concurrent instances share one fetch");
  assert.equal(sharedMock.createdUrls.length, 1);
  assert.equal(sharedMock.videos[0].src, sharedMock.createdUrls[0]);
  assert.equal(sharedMock.videos[2].src, sharedMock.createdUrls[0]);

  cA.dispose();
  assert.equal(sharedMock.revokedUrls.length, 0, "blob URL kept alive while second instance is active");
  assert.equal(sharedMock.videos[0].src, "", "disposed instance cleared its video src");
  assert.equal(sharedMock.videos[2].src, sharedMock.createdUrls[0], "remaining instance still has its video src");

  cB.dispose();
  assert.deepEqual(sharedMock.revokedUrls, [sharedMock.createdUrls[0]], "revoked once last instance disposes");

  // 3. Disposing before fetch resolves revokes the blob URL immediately when it settles.
  let resolveFetch;
  const slowMock = makeMockVideoEnv({
    fetch: () => new Promise((resolve) => { resolveFetch = resolve; }),
  });
  const cEarly = createAliveCreature(makeStubCanvas().canvas, slowMock.env);
  cEarly.dispose();
  resolveFetch({ ok: true, status: 200, blob: async () => ({ size: 256 }) });
  await flushMicrotasks();
  assert.equal(slowMock.createdUrls.length, 1);
  assert.deepEqual(slowMock.revokedUrls, [slowMock.createdUrls[0]], "in-flight blob URL revoked immediately after early dispose");
  assert.equal(slowMock.videos[0].src, "");
});

test("single-video upload when idle or seeking, dual-video upload only during active decoded cross-fade/morph", async () => {
  const { canvas, uniforms } = makeStubCanvas();
  const gl = canvas.getContext("webgl2");
  let frameUploads = [];
  gl.texImage2D = (...args) => {
    const src = args.at(-1);
    if (src && typeof src === "object" && "readyState" in src) {
      frameUploads.push(src);
    }
  };

  const mock = makeMockVideoEnv();
  const creature = createAliveCreature(canvas, mock.env);
  await flushMicrotasks();

  const stepFrame = (i, overrides) => {
    frameUploads = [];
    const dt = 1 / 60;
    creature.draw(makeSignals({ time: (i + 1) * dt, dt, ...overrides }));
    for (const v of mock.videos) v.advanceWallClock(dt);
    return frameUploads.length;
  };

  // Idle in calm state (with dormant awake = 0 so playback runs): strictly 1 video upload per frame.
  for (let i = 0; i < 30; i++) {
    const count = stepFrame(i, { awake: 0, level: 0 });
    assert.equal(count, 1, `idle frame ${i} must upload only the active video`);
    assert.equal(uniforms.u_fade, 0);
    assert.equal(uniforms.u_morph, 0);
  }

  // Hold incoming seek for 5 frames when transitioning to spiked: while seeking, fade stays 0 and only 1 upload runs.
  mock.videos[1].seekHoldFrames = 5;
  let sawSeekingSingleUpload = false;
  let sawDualUploadDuringMorph = false;
  let tIdx = 30;
  for (; tIdx < 160; tIdx++) {
    const count = stepFrame(tIdx, { awake: 1, level: 0.35, drive: 0.8 });
    if (mock.videos[1].seeking) {
      sawSeekingSingleUpload = true;
      assert.equal(count, 1, "while incoming video is still seeking, upload only primary video");
      assert.equal(uniforms.u_fade, 0);
    } else if (uniforms.u_fade > 0 && uniforms.u_fade < 1) {
      sawDualUploadDuringMorph = true;
      assert.equal(count, 2, "while morph blend is active, upload both outgoing and incoming videos");
      assert.equal(uniforms.u_morph, 1);
    }
  }
  assert.equal(sawSeekingSingleUpload, true, "exercised slow-seek hold before morph blend");
  assert.equal(sawDualUploadDuringMorph, true, "exercised dual-upload morph blend");

  // Continue until the 1.3s morph finishes; uploads must drop back to 1 per frame.
  for (; tIdx < 260; tIdx++) {
    stepFrame(tIdx, { awake: 1, level: 0.35, drive: 0.8 });
  }
  const postMorphUploads = stepFrame(tIdx++, { awake: 1, level: 0.35, drive: 0.8 });
  assert.equal(postMorphUploads, 1, "after morph completes, returns to single-video upload");
  assert.equal(uniforms.u_fade, 0);
  assert.equal(uniforms.u_morph, 0);

  creature.dispose();
});

test("state machine picks all 6 states by priority, enforces MIN_DWELL, guards slow seeks from bleeding past state end, and preserves state on failed seek", async () => {
  const { canvas, uniforms } = makeStubCanvas();
  const mock = makeMockVideoEnv();
  const creature = createAliveCreature(canvas, mock.env);
  await flushMicrotasks();

  let frame = 0;
  const runFor = (seconds, sigOverrides) => {
    const steps = Math.round(seconds * 60);
    let sawMorph = false;
    let sawLoopFade = false;
    for (let i = 0; i < steps; i++) {
      frame += 1;
      const dt = 1 / 60;
      creature.draw(makeSignals({ time: frame * dt, dt, ...sigOverrides }));
      if (uniforms.u_fade > 0 && uniforms.u_morph === 1) sawMorph = true;
      if (uniforms.u_fade > 0 && uniforms.u_morph === 0) sawLoopFade = true;
      for (const v of mock.videos) v.advanceWallClock(dt);
    }
    const playingVid = mock.videos.find((v) => !v.paused) || mock.videos[0];
    return { sawMorph, sawLoopFade, currentTime: playingVid.currentTime };
  };

  // Starts at calm (0.05..9.36).
  assert.ok(Math.abs(mock.videos[0].currentTime - 0.05) < 1e-6);

  // Before MIN_DWELL (1.6 s), high energy does not switch out of calm yet.
  const early = runFor(1.0, { awake: 1, level: 0.25, drive: 0 });
  assert.equal(early.sawMorph, false, "must dwell at least 1.6 s before morphing");

  // Past MIN_DWELL, clean active sound morphs into reach (9.47..21.78).
  const toReach = runFor(2.2, { awake: 1, level: 0.25, drive: 0 });
  assert.equal(toReach.sawMorph, true);
  assert.ok(toReach.currentTime >= 9.47 && toReach.currentTime < 21.78, `expected reach segment, got ${toReach.currentTime}`);

  // Failed seek on incoming video must NOT mutate state or reset dwell: if next seek fails once, the very next frame succeeds.
  const incomingBeforeRibbons = mock.videos.find((v) => v.paused);
  incomingBeforeRibbons.failNextSeekOnce();
  runFor(1 / 60, { awake: 1, level: 0.25, lfoLead: 0, lfo: [0.9, 0, 0, 0, 0, 0, 0, 0, 0, 0], lfoPhase: [0.2, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  // Advance past dwell with strong LFO to morph into ribbons (48.13..67.60); inject another single seek throw right at transition.
  const toRibbons = runFor(3.2, { awake: 1, level: 0.25, lfoLead: 0, lfo: [0.9, 0, 0, 0, 0, 0, 0, 0, 0, 0], lfoPhase: [0.2, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
  assert.equal(toRibbons.sawMorph, true);
  assert.ok(toRibbons.currentTime >= 48.13 && toRibbons.currentTime < 67.60, `expected ribbons segment, got ${toRibbons.currentTime}`);

  // Moderate drive (0.35) morphs into molten (32.97..38.45).
  const toMolten = runFor(3.2, { awake: 1, level: 0.25, drive: 0.35 });
  assert.equal(toMolten.sawMorph, true);
  assert.ok(toMolten.currentTime >= 32.97 && toMolten.currentTime < 38.45, `expected molten segment, got ${toMolten.currentTime}`);

  // Heavy drive (0.8) morphs into spiked (38.55..48.03).
  const toSpiked = runFor(3.2, { awake: 1, level: 0.25, drive: 0.8 });
  assert.equal(toSpiked.sawMorph, true);
  assert.ok(toSpiked.currentTime >= 38.55 && toSpiked.currentTime < 48.03, `expected spiked segment, got ${toSpiked.currentTime}`);

  // Silence with high static patch drive (level = 0, drive = 0.85) must morph back to calm (0.05..9.36), never stay spiked.
  const backToCalm = runFor(3.5, { awake: 0.5, level: 0, drive: 0.85 });
  assert.equal(backToCalm.sawMorph, true);
  assert.ok(backToCalm.currentTime >= 0.05 && backToCalm.currentTime <= 9.36, `expected calm segment in silence, got ${backToCalm.currentTime}`);

  // Gentle bright sound (0.05 < energy <= 0.12, warmth > 0.45, drive <= 0.2) morphs into warm (21.89..32.86).
  const toWarm = runFor(3.5, { awake: 1, level: 0.024, drive: 0, brightness: 0.85, cutoff: 0.9 });
  assert.equal(toWarm.sawMorph, true);
  assert.ok(toWarm.currentTime >= 21.89 && toWarm.currentTime < 32.86, `expected warm segment, got ${toWarm.currentTime}`);

  // Slow-seek boundary guard: jump active warm deck near warm.end (32.86) while incoming deck is stuck seeking for 150 frames.
  const activeWarm = mock.videos.find((v) => !v.paused);
  const incomingLoop = mock.videos.find((v) => v.paused);
  activeWarm.currentTime = 32.75;
  incomingLoop.seekHoldFrames = 150;
  for (let i = 0; i < 120; i++) {
    frame += 1;
    const dt = 1 / 60;
    creature.draw(makeSignals({ time: frame * dt, dt, awake: 1, level: 0.024, drive: 0, brightness: 0.85, cutoff: 0.9 }));
    for (const v of mock.videos) v.advanceWallClock(dt);
    assert.ok(activeWarm.currentTime <= 32.86, `outgoing video bled past warm.end (32.86) into molten: ${activeWarm.currentTime}`);
  }
  assert.equal(activeWarm.paused, true, "outgoing deck paused cleanly at clip end while waiting on slow seek");

  // Let incoming finish seeking and complete same-state loop fade (u_morph = 0).
  const finishLoop = runFor(1.5, { awake: 1, level: 0.024, drive: 0, brightness: 0.85, cutoff: 0.9 });
  assert.equal(finishLoop.sawLoopFade, true, "same-state loop uses cross-fade with u_morph = 0");

  creature.dispose();

  // Explicit failed-seek mutation-order check on a fresh creature:
  const m2 = makeMockVideoEnv();
  const c2 = createAliveCreature(makeStubCanvas().canvas, m2.env);
  await flushMicrotasks();
  // Stay in calm for 1.75s so dwell > 1.6s.
  for (let i = 0; i < 105; i++) {
    const dt = 1 / 60;
    c2.draw(makeSignals({ time: (i + 1) * dt, dt, awake: 0.5, level: 0 }));
    for (const v of m2.videos) v.advanceWallClock(dt);
  }
  // Make incoming throw on currentTime assignment for 1 frame when reach (9.47s) is requested.
  m2.videos[1].failNextSeekOnce();
  c2.draw(makeSignals({ time: 106 / 60, dt: 1 / 60, awake: 1, level: 0.35, drive: 0 }));
  assert.equal(m2.videos[1].paused, true, "failed seek did not start incoming video");
  assert.equal(uniforms.u_fade, 0);
  // Next frame (only 1/60s later) must immediately start the reach transition because state and dwell were NOT mutated.
  c2.draw(makeSignals({ time: 107 / 60, dt: 1 / 60, awake: 1, level: 0.35, drive: 0 }));
  assert.equal(m2.videos[1].paused, false, "subsequent frame immediately started transition without losing dwell");
  assert.ok(Math.abs(m2.videos[1].currentTime - 9.47) < 1e-6, `expected reach start 9.47, got ${m2.videos[1].currentTime}`);
  c2.dispose();
});

test("dt <= 0 pauses video elements and holds eased state still; high awake in silence pauses video honestly", async () => {
  const { canvas, uniforms } = makeStubCanvas();
  const mock = makeMockVideoEnv();
  const creature = createAliveCreature(canvas, mock.env);
  await flushMicrotasks();

  // 1. Dormant (awake = 0, silence) plays slow idle at 0.30x.
  creature.draw(makeSignals({ time: 1 / 60, dt: 1 / 60, awake: 0, level: 0 }));
  assert.equal(mock.videos[0].paused, false);
  assert.ok(Math.abs(mock.videos[0].playbackRate - 0.30) < 1e-6, `dormant rate ${mock.videos[0].playbackRate}`);

  // 2. Active sound speeds playback up with energy and drive.
  for (let i = 2; i <= 40; i++) {
    creature.draw(makeSignals({ time: i / 60, dt: 1 / 60, awake: 1, level: 0.25, peak: 0.4, env: [0.8, 0, 0, 0], drive: 0.5, pointerX: 0.8, pointerY: 0.2 }));
  }
  assert.equal(mock.videos[0].paused, false);
  assert.ok(mock.videos[0].playbackRate > 1.8, `active sound playbackRate ${mock.videos[0].playbackRate}`);

  // 3. dt <= 0 (lab pause / scrub) immediately pauses video elements and freezes all eased uniforms.
  const snapBeforePause = structuredClone(uniforms);
  const pauseCountBefore = mock.videos[0].pauseCalls;
  creature.draw(makeSignals({ time: 40 / 60, dt: 0, awake: 1, level: 0.9, peak: 1.0, env: [1, 0, 0, 0], drive: 1.0, mud: 1.0, pointerX: 0.1, pointerY: 0.9 }));
  assert.equal(mock.videos[0].paused, true, "dt = 0 must pause active video");
  assert.ok(mock.videos[0].pauseCalls > pauseCountBefore);
  for (const key of [
    "u_heartbeat", "u_viscosity", "u_crystals", "u_wingSpan", "u_droplets",
    "u_mudFog", "u_phaseSlouch", "u_strain", "u_harmony", "u_breath",
    "u_spinePulse", "u_skin", "u_camRot", "u_flinch", "u_fade",
  ]) {
    assert.deepEqual(uniforms[key], snapBeforePause[key], `${key} must not advance when dt = 0`);
  }

  // Resuming dt > 0 with sound resumes video playback.
  creature.draw(makeSignals({ time: 41 / 60, dt: 1 / 60, awake: 1, level: 0.25, drive: 0.5 }));
  assert.equal(mock.videos[0].paused, false, "resuming dt > 0 with sound resumes video");

  // 4. High awake in silence (e.g. pointer hover or 3s post-note hold after energy decays) pauses video even if patch drive is high.
  for (let i = 42; i <= 260; i++) {
    creature.draw(makeSignals({ time: i / 60, dt: 1 / 60, awake: 1.0, level: 0, peak: 0, drive: 0.85 }));
    for (const v of mock.videos) v.advanceWallClock(1 / 60);
  }
  assert.equal(mock.videos[0].paused, true, "video deck 0 paused when awake is 1 in silence");
  assert.equal(mock.videos[1].paused, true, "video deck 1 paused when awake is 1 in silence");

  creature.dispose();
});

test("u_flinch kicks a damped spring on peak onset, recoils negative, ignores held-note steady peaks, and settles within 40 frames", () => {
  const runHits = (count, peakAt) => {
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createAliveCreature(canvas);
    const vals = [];
    for (let i = 0; i < count; i++) {
      const p = peakAt(i);
      creature.draw(makeSignals({
        time: i / 60,
        dt: i === 0 ? 0 : 1 / 60,
        awake: 1,
        level: p * 0.6,
        peak: p,
      }));
      vals.push(uniforms.u_flinch);
    }
    creature.dispose();
    return vals;
  };

  const soft = runHits(85, (i) => (i === 1 ? 0.35 : 0));
  const loud = runHits(85, (i) => (i === 1 ? 0.90 : 0));
  assert.equal(soft[0], 0);
  assert.ok(Math.max(...soft) > 0.08, `soft onset kicks spring: ${Math.max(...soft)}`);
  assert.ok(Math.min(...loud) < -0.02, `damped spring recoils past 0: ${Math.min(...loud)}`);
  assert.ok(Math.max(...loud) > Math.max(...soft) * 2.2, "louder hit kicks proportionally harder");
  assert.ok(Math.abs(soft[40]) < 0.003 && Math.abs(loud[40]) < 0.003, `settled within 40 frames: ${loud[40]}`);
  assert.equal(soft.at(-1), 0, `soft hit snapped to exact 0: ${soft.at(-1)}`);
  assert.equal(loud.at(-1), 0, `loud hit snapped to exact 0: ${loud.at(-1)}`);

  // Sustained loud note kicks once on attack and does not keep kicking while held.
  const held = runHits(80, (i) => (i >= 1 ? 0.85 : 0));
  assert.ok(Math.max(...held.slice(1, 15)) > 0.25, "attack kicks spring");
  for (let i = 42; i < held.length; i++) {
    assert.ok(Math.abs(held[i]) < 0.003, `held note frame ${i} settled without re-kick: ${held[i]}`);
  }
});

test("120 Hz vs 60 Hz dt invariance holds across traits, breath, spine pulse, hover tilt, flinch spring, playbackRate, and glass core", async () => {
  const runAliveAtRate = async (fps) => {
    const { canvas, uniforms } = makeStubCanvas();
    const mock = makeMockVideoEnv();
    const creature = createAliveCreature(canvas, mock.env);
    await flushMicrotasks();

    const dt = 1 / fps;
    const totalSteps = Math.round(2.0 * fps);
    const snapshots = new Map();

    for (let stepIdx = 1; stepIdx <= totalSteps; stepIdx++) {
      const t = stepIdx / fps;
      const isKickWindow = t > 0.5 - 1e-9 && t <= 0.5 + 1 / 60 + 1e-9;
      const lfoPh = (t * 1.5) % 1.0;
      creature.draw(makeSignals({
        time: t,
        dt,
        awake: 1.0,
        level: 0.28,
        peak: isKickWindow ? 0.85 : 0.28,
        bands: [0.18, 0.14, 0.12, 0.10, 0.08, 0.06],
        brightness: 0.45,
        width: 0.5,
        env: [0.75, 0, 0, 0],
        lfo: [Math.sin(lfoPh * Math.PI * 2), 0, 0, 0, 0, 0, 0, 0, 0, 0],
        lfoPhase: [lfoPh, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        lfoLead: 0,
        drive: 0.45,
        cutoff: 0.7,
        space: 0.6,
        mud: 0.25,
        phase: 0.2,
        strain: 0.6,
        edge: 0.4,
        formant: 1,
        spread: 0.4,
        pointerX: 0.85,
        pointerY: 0.25,
      }));
      for (const v of mock.videos) v.advanceWallClock(dt);

      for (const mark of [0.25, 0.55, 1.0, 2.0]) {
        if (Math.abs(t - mark) < 1e-9) {
          snapshots.set(mark, {
            uniforms: structuredClone(uniforms),
            playbackRate: mock.videos[0].playbackRate,
          });
        }
      }
    }

    creature.dispose();
    return snapshots;
  };

  const at60 = await runAliveAtRate(60);
  const at120 = await runAliveAtRate(120);

  // Constant-target eased uniforms must match to floating-point precision (< 1e-12) at every checkpoint
  for (const mark of [0.25, 0.55, 1.0, 2.0]) {
    const u60 = at60.get(mark).uniforms;
    const u120 = at120.get(mark).uniforms;
    for (const exactKey of [
      "u_wingSpan", "u_droplets", "u_mudFog", "u_phaseSlouch",
      "u_strain", "u_harmony", "u_breath", "u_skin",
    ]) {
      const diff = Math.abs(u60[exactKey] - u120[exactKey]);
      assert.ok(diff < 1e-12, `t=${mark}s ${exactKey}: 60Hz=${u60[exactKey]} vs 120Hz=${u120[exactKey]} (diff ${diff})`);
    }
    assert.ok(Math.abs(u60.u_camRot[0] - u120.u_camRot[0]) < 1e-12);
    assert.ok(Math.abs(u60.u_camRot[1] - u120.u_camRot[1]) < 1e-12);
    assert.ok(Math.abs(at60.get(mark).playbackRate - at120.get(mark).playbackRate) < 1e-12, "playbackRate matches at 60Hz vs 120Hz");

    // Time-varying signals (LFO phase/sine and spring kick) remain tightly aligned across frame rates.
    assert.ok(Math.abs(u60.u_flinch - u120.u_flinch) < 0.015, `t=${mark}s u_flinch: 60Hz=${u60.u_flinch} vs 120Hz=${u120.u_flinch}`);
    assert.ok(Math.abs(u60.u_spinePulse[0] - u120.u_spinePulse[0]) < 0.02, `t=${mark}s spine pos: 60Hz=${u60.u_spinePulse[0]} vs 120Hz=${u120.u_spinePulse[0]}`);
  }
  assert.ok(at60.get(0.55).uniforms.u_flinch > 0.15 && at120.get(0.55).uniforms.u_flinch > 0.15, "spring active at t=0.55s at both rates");

  // Also verify glass creature 120 Hz vs 60 Hz exact parity on step response, plus non-finite/large-dt safety on alive.
  const runGlassStep = (fps) => {
    const { canvas, uniforms } = makeStubCanvas();
    const g = createGlassCreature(canvas);
    const steps = Math.round(0.5 * fps);
    for (let i = 1; i <= steps; i++) {
      g.draw(makeSignals({ time: i / fps, dt: 1 / fps, level: 0.25, env: [0.8, 0, 0, 0], drive: 0.5, space: 0.7 }));
    }
    g.dispose();
    return structuredClone(uniforms);
  };
  const g60 = runGlassStep(60);
  const g120 = runGlassStep(120);
  assert.ok(Math.abs(g60.u_breath - g120.u_breath) < 1e-12);
  assert.ok(Math.abs(g60.u_skin - g120.u_skin) < 1e-12);
  assert.ok(Math.abs(g60.u_droplets - g120.u_droplets) < 1e-12);

  // Torture check across recorded track + NaN/Infinity inputs + dt clamp at 0.1s.
  const { signals } = loadTrack("distorted-flaws");
  const runClampedDt = (dtVal) => {
    const { canvas, uniforms } = makeStubCanvas();
    const c = createAliveCreature(canvas);
    for (const sig of signals.slice(0, 60)) {
      c.draw({ ...sig, dt: dtVal });
    }
    c.dispose();
    return structuredClone(uniforms);
  };
  assert.deepEqual(runClampedDt(5.0), runClampedDt(0.1), "dt above 0.1 clamps to 0.1");

  const { canvas: nanCanvas, uniforms: nanUniforms } = makeStubCanvas();
  const nanCreature = createAliveCreature(nanCanvas);
  nanCreature.draw({
    time: NaN, dt: 0.05, awake: NaN, level: NaN, peak: Infinity,
    bands: [NaN, Infinity, -Infinity, NaN, 0, 0], brightness: NaN, width: NaN, notes: 0,
    env: [NaN, 0, 0, 0], lfo: [NaN], lfoPhase: [NaN], lfoLead: 0, tempo: NaN,
    drive: NaN, cutoff: NaN, resonance: 0, warp: 0, space: NaN, squeeze: 0,
    mud: NaN, phase: NaN, strain: NaN, edge: NaN, formant: NaN, spread: NaN, pointerX: NaN, pointerY: Infinity,
  });
  for (const [k, v] of Object.entries(nanUniforms)) {
    const arr = Array.isArray(v) ? v : [v];
    for (const n of arr) assert.ok(Number.isFinite(n), `non-finite ${k}: ${v}`);
  }
  nanCreature.dispose();
});
