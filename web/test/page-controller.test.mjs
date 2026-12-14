import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FLAW_THRESHOLDS,
  createPageController,
  evaluateFlaws,
  macroNamesFromPatch,
} from '../page-controller.mjs';
import { toConsoleNorm, fromConsoleNorm, mountAnalogConsole } from '../analog-console.js';
import { computeSignals } from '../signals.mjs';
import { createSession, say, exportSession } from '../../lang/session.mjs';
import { defaultPatch, lookup } from '../../lang/validate.mjs';
import { initFreshPatch } from '../../lang/fresh.mjs';

const schema = JSON.parse(
  readFileSync(new URL('../../lang/schema/params.json', import.meta.url), 'utf8'),
);

function createFakeHost(overrides = {}) {
  const calls = {
    edits: [],
    savedSessions: [],
    macroNames: [],
    notesOn: [],
    notesOff: [],
    logs: [],
  };
  let savedSessionJson = overrides.savedSession ?? null;
  let savedPatchJson = overrides.savedPatch ?? null;
  let hostParams = overrides.hostParams ?? null;
  const timers = [];
  let nowMs = overrides.initialNowMs ?? 1000;

  const host = {
    async applyEdits(writes, rack, patchJson, sessionJson) {
      calls.edits.push({ writes, rack, patchJson, sessionJson });
      if (typeof patchJson === 'string') savedPatchJson = patchJson;
      if (typeof sessionJson === 'string') savedSessionJson = sessionJson;
      return Array.isArray(writes) ? writes.length : 0;
    },
    async saveSession(sessionJson, patchJson) {
      calls.savedSessions.push({ sessionJson, patchJson });
      savedSessionJson = sessionJson;
      savedPatchJson = patchJson;
    },
    async getSession() {
      return savedSessionJson;
    },
    async getPatch() {
      return savedPatchJson;
    },
    async getHostParams() {
      return hostParams;
    },
    setMacroNames(names) {
      calls.macroNames.push([...names]);
    },
    noteOn(note, velocity) {
      calls.notesOn.push({ note, velocity });
    },
    noteOff(note) {
      calls.notesOff.push({ note });
    },
    log(msg) {
      calls.logs.push(msg);
    },
  };

  return {
    host,
    calls,
    timers,
    now: () => nowMs,
    advanceMs(ms) {
      nowMs += ms;
      return nowMs;
    },
    setTimer(fn, delayMs) {
      const entry = { fn, due: nowMs + delayMs, cleared: false };
      timers.push(entry);
      return entry;
    },
    clearTimer(entry) {
      if (entry) entry.cleared = true;
    },
    flushDueTimers() {
      for (const t of timers) {
        if (!t.cleared && t.due <= nowMs) {
          t.cleared = true;
          t.fn();
        }
      }
    },
    getSavedSession: () => savedSessionJson,
    getSavedPatch: () => savedPatchJson,
    setHostParams: (hp) => { hostParams = hp; },
  };
}

function makeController(env, extraOpts = {}) {
  return createPageController(schema, {
    host: env.host,
    creatures: ['glass', 'alive', 'example', 'alive-glow'],
    now: env.now,
    setTimer: env.setTimer,
    clearTimer: env.clearTimer,
    ...extraOpts,
  });
}

test('fresh instance restore pushes full resync and syncs default macro names', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  const res = await ctl.restore();

  assert.equal(res.restored, false);
  assert.equal(res.creature, 'glass');
  assert.equal(env.calls.edits.length, 1);
  assert.ok(env.calls.edits[0].writes.length > 100, 'fresh resync encodes all static + slot params');
  assert.ok(env.calls.edits[0].rack !== null, 'fresh resync includes initial rack and matrix');
  assert.ok(typeof env.calls.edits[0].sessionJson === 'string');

  assert.deepEqual(ctl.getMacroNames(), [
    'Cutoff',
    'Resonance',
    'Drive',
    'Wobble Rate',
    'Wobble',
    'Width',
    'Space',
    'Growl',
  ]);
  assert.equal(env.calls.macroNames.length, 1);
  assert.deepEqual(env.calls.macroNames[0], ctl.getMacroNames());
});

test('fresh instance defaults to alive-3d when available while saved sessions keep their creature choice', async () => {
  const env = createFakeHost();
  const ctl = makeController(env, { creatures: ['glass', 'alive-3d', 'example'] });
  const res = await ctl.restore();
  assert.equal(res.restored, false);
  assert.equal(res.creature, 'alive-3d');
  assert.equal(ctl.selectedCreature, 'alive-3d');

  const prior = createSession(schema, { init: (p) => initFreshPatch(p, schema) });
  const snapObj = JSON.parse(exportSession(prior));
  snapObj.creature = 'glass';
  const envSaved = createFakeHost({ savedSession: JSON.stringify(snapObj) });
  const ctlSaved = makeController(envSaved, { creatures: ['glass', 'alive-3d', 'example'] });
  const resSaved = await ctlSaved.restore();
  assert.equal(resSaved.restored, true);
  assert.equal(resSaved.creature, 'glass');
});

test('saved session and fallback patch restore preserve undo history, creature choice, pre-release names, and live host automation', async () => {
  // Build a session with an undo entry, conversational focus, and custom creature choice
  const prior = createSession(schema, { init: (p) => initFreshPatch(p, schema) });
  say(prior, 'set filter 1 cutoff to 950 hz');
  const snapObj = JSON.parse(exportSession(prior));
  snapObj.creature = 'alive-glow';

  const env = createFakeHost({
    savedSession: JSON.stringify(snapObj),
    hostParams: { macros: [0.25, 0.5, 0, 0, 0, 0, 0, 0.75], level: 0.62 },
  });
  const ctl = makeController(env);
  const res = await ctl.restore();

  assert.equal(res.restored, true);
  assert.equal(ctl.selectedCreature, 'alive-glow');
  assert.equal(env.calls.edits.length, 0, 'restored session must not overwrite host automation with defaults');
  assert.equal(ctl.getPatch().filter1.cutoff, 950);
  assert.equal(ctl.getPatch().macro1.value, 0.25);
  assert.equal(ctl.getPatch().macro2.value, 0.5);
  assert.equal(ctl.getPatch().macro8.value, 0.75);
  assert.equal(ctl.getPatch().master.level, 0.62);

  // Restored undo history works immediately across reopen
  const undone = await ctl.undo({ skipAudition: true });
  assert.equal(undone.resync, true);
  assert.equal(ctl.getPatch().filter1.cutoff, 2000);

  // Fallback getPatch restore with pre-release filter type migration ("mg_ladder" -> "ladder")
  const legacyPatch = defaultPatch(schema);
  legacyPatch.filter1.type = 'mg_ladder';
  legacyPatch.analog = { drift: 'corrupt', warmth: 0.4 };
  const env2 = createFakeHost({ savedPatch: JSON.stringify(legacyPatch) });
  const ctl2 = makeController(env2);
  const res2 = await ctl2.restore();
  assert.equal(res2.restored, true);
  assert.equal(ctl2.getPatch().filter1.type, 'ladder');
  assert.equal(ctl2.getPatch().analog.drift, 0.15, 'ensurePatchShape repairs non-finite floats');
  assert.equal(ctl2.getPatch().analog.warmth, 0.4);
});

test('sentence submission encodes static writes, structural rack/matrix edits, string macro renames, tier-2 fallback, and audition notes', async () => {
  const env = createFakeHost();
  const ctl = makeController(env, {
    createModelAdapter: () => async () => ({
      ops: [{ op: 'set', target: 'analog.warmth', value: 0.77 }],
      say: 'Warmed analog bus',
      ramp_ms: 260,
    }),
  });
  await ctl.restore();
  env.calls.edits.length = 0;

  const echoes = [];
  ctl.onEcho((m) => echoes.push(m));

  // 1. Static parameter sentence
  const r1 = await ctl.submitSentence('attack to 60 ms');
  assert.equal(r1.kind, 'applied');
  assert.equal(env.calls.edits.length, 1);
  assert.equal(env.calls.edits[0].rack, null);
  assert.deepEqual(env.calls.edits[0].writes, [
    { index: ctl.codec.paramIndex('env1.attack'), value: 60, rampMs: 180 },
  ]);
  assert.equal(env.calls.notesOn.length, 1, 'accepted sentence triggers audition note');

  // Duplicate submit within 600 ms is ignored
  env.advanceMs(200);
  const dup = await ctl.submitSentence('attack to 60 ms');
  assert.equal(dup, null);
  assert.equal(env.calls.edits.length, 1);

  // Audition timer releases note after hold duration
  env.advanceMs(2000);
  env.flushDueTimers();
  assert.equal(env.calls.notesOff.length, 1, 'audition timer releases note cleanly');

  // 2. Structural sentence adding rack module on bus1 and mapping macro 2
  env.advanceMs(700);
  env.calls.edits.length = 0;
  const r2 = await ctl.submitSentence('add a delay on bus 1, macro 2 controls delay mix');
  assert.equal(r2.structural, true);
  assert.equal(env.calls.edits.length, 1);
  assert.ok(env.calls.edits[0].rack !== null);
  assert.ok(env.calls.edits[0].rack.slots.some((s) => s.bus === 1 && s.type === ctl.codec.fxTypes.indexOf('delay')));
  assert.ok(
    env.calls.edits[0].rack.rows.some((row) => row.target === ctl.codec.targetIndex(ctl.getPatch(), 'fx.bus1[0].mix')),
  );

  // 3. String-only macro rename still persists patchJson & sessionJson and updates host macro names
  env.advanceMs(700);
  env.calls.edits.length = 0;
  const macroBefore = env.calls.macroNames.length;
  await ctl.submitSentence('call macro 1 Shimmer');
  assert.equal(ctl.getMacroNames()[0], 'Shimmer');
  assert.equal(env.calls.macroNames.length, macroBefore + 1);
  assert.equal(env.calls.edits.length, 1, 'string-only macro rename must still persist patchJson/sessionJson');
  assert.deepEqual(env.calls.edits[0].writes, []);
  assert.match(env.calls.edits[0].patchJson, /"Shimmer"/);

  // 4. Open-ended Tier-2 fallback with key active uses model ops and custom rampMs
  ctl.setGeminiKey('AIzaSyFakeKeyLongEnoughForAdapter12345');
  env.advanceMs(700);
  env.calls.edits.length = 0;
  await ctl.submitSentence('give it cozy tape glow');
  assert.equal(ctl.getPatch().analog.warmth, 0.77);
  assert.equal(env.calls.edits[0].writes[0].rampMs, 260);
  assert.match(echoes.at(-1), /Warmed analog bus/);
});

test('sculpting drag enforces 8px threshold, opens Filter 1 fully to 20000 Hz, keeps Core vertical drag to warmth only, and commits as 1 undo step', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  env.calls.edits.length = 0;
  env.calls.notesOn.length = 0;
  env.calls.notesOff.length = 0;

  // 1. Sub-8px click plays & releases region audition note without sculpting or adding undo history
  const startHistory = ctl.session.history.length;
  const downClick = ctl.beginSculpt({ pointerId: 1, clientX: 560, clientY: 350, width: 1120, height: 700 });
  assert.equal(downClick.zone, 'core');
  assert.equal(downClick.midiNote, 48);
  assert.equal(env.calls.notesOn.length, 1);
  ctl.moveSculpt({ pointerId: 1, clientX: 564, clientY: 347, width: 1120, height: 700 });
  const endClick = await ctl.endSculpt({ pointerId: 1 });
  assert.equal(endClick.sculpted, false);
  assert.equal(ctl.session.history.length, startHistory);
  assert.equal(env.calls.notesOff.length, 1);

  // 2. Crown vertical drag opens Filter 1 ALL THE WAY to 20000 Hz (not capped at 18000 Hz)
  // First close Filter 1 down to 600 Hz so we verify sweeping from dark all the way to fully open
  await ctl.submitSentence('turn on filter 1, set filter 1 cutoff to 600 hz', { skipAudition: true });
  const historyBeforeCrown = ctl.session.history.length;
  env.calls.edits.length = 0;

  const crownDown = ctl.beginSculpt({ pointerId: 2, clientX: 560, clientY: 160, width: 1120, height: 700 });
  assert.equal(crownDown.zone, 'crown');
  // Multiple live drag frames upward
  ctl.moveSculpt({ pointerId: 2, clientX: 560, clientY: 120, width: 1120, height: 700 });
  ctl.stepFrame(env.advanceMs(16));
  ctl.moveSculpt({ pointerId: 2, clientX: 560, clientY: 10, width: 1120, height: 700 });
  ctl.stepFrame(env.advanceMs(16));
  assert.ok(
    env.calls.edits.every((c) => c.sessionJson === null),
    'live sculpt preview frames do not serialize full session history',
  );
  assert.equal(ctl.session.history.length, historyBeforeCrown, 'live frames add zero history steps');

  const crownEnd = await ctl.endSculpt({ pointerId: 2 });
  assert.equal(crownEnd.sculpted, true);
  assert.equal(ctl.getPatch().filter1.on, 1);
  assert.equal(ctl.getPatch().filter1.cutoff, 20000, 'Filter 1 opens fully to 20000 Hz');
  assert.equal(ctl.session.history.length, historyBeforeCrown + 1, 'entire drag commits as 1 undo step');

  // 1-step undo restores exact pre-drag cutoff (600 Hz)
  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.getPatch().filter1.cutoff, 600);

  // Also verify Crown vertical drag starting with Filter 1 OFF enables Filter 1, routes oscs, and opens to 20000 Hz
  await ctl.undo({ skipAudition: true }); // undo 'turn on filter 1, set filter 1 cutoff to 600 hz'
  assert.equal(ctl.getPatch().filter1.on, 0);
  const offBefore = ctl.session.history.length;
  ctl.beginSculpt({ pointerId: 3, clientX: 560, clientY: 150, width: 1120, height: 700 });
  ctl.moveSculpt({ pointerId: 3, clientX: 560, clientY: 20, width: 1120, height: 700 });
  await ctl.endSculpt({ pointerId: 3 });
  assert.equal(ctl.getPatch().filter1.on, 1);
  assert.equal(ctl.getPatch().filter1.cutoff, 20000);
  assert.equal(ctl.getPatch().oscA.route, 'filter1');
  assert.equal(ctl.getPatch().oscB.route, 'filter1');
  assert.equal(ctl.session.history.length, offBefore + 1);
  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.getPatch().filter1.on, 0);

  // 3. Core vertical drag edits analog.warmth ONLY and never lowers sub.level (Settled Q3)
  ctl.editParam('sub.on', 1);
  ctl.editParam('sub.level', 0.82);
  const subLevelBefore = ctl.getPatch().sub.level;
  const warmthBefore = ctl.getPatch().analog.warmth;
  const histBeforeCore = ctl.session.history.length;

  ctl.beginSculpt({ pointerId: 4, clientX: 560, clientY: 350, width: 1120, height: 700 });
  // Drag down and up on Core
  ctl.moveSculpt({ pointerId: 4, clientX: 560, clientY: 520, width: 1120, height: 700 });
  assert.equal(ctl.getPatch().sub.level, subLevelBefore, 'Core downward drag must never lower sub.level');
  ctl.moveSculpt({ pointerId: 4, clientX: 560, clientY: 200, width: 1120, height: 700 });
  await ctl.endSculpt({ pointerId: 4 });

  assert.ok(ctl.getPatch().analog.warmth > warmthBefore, 'Core upward drag increases analog.warmth');
  assert.equal(ctl.getPatch().sub.level, subLevelBefore, 'Core vertical drag leaves sub.level untouched');
  assert.equal(ctl.getPatch().sub.on, 1, 'Core vertical drag leaves sub.on untouched');
  assert.equal(ctl.session.history.length, histBeforeCore + 1);

  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.getPatch().analog.warmth, warmthBefore);

  // 4. Wings horizontal drag sets unison >= 3, width, and detune as 1 undo step
  const histBeforeWings = ctl.session.history.length;
  ctl.beginSculpt({ pointerId: 5, clientX: 280, clientY: 350, width: 1120, height: 700 });
  ctl.moveSculpt({ pointerId: 5, clientX: 440, clientY: 352, width: 1120, height: 700 });
  await ctl.endSculpt({ pointerId: 5 });
  assert.equal(ctl.getPatch().oscA.unison.count, 3);
  assert.equal(ctl.session.history.length, histBeforeWings + 1);
});

test('unified Flaw evaluation uses identical Signals thresholds (0.35 / 0.35 / 0.42) for heal chips and console badges', async () => {
  assert.deepEqual(FLAW_THRESHOLDS, { mud: 0.35, phase: 0.35, strain: 0.42 });

  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  ctl.awaken(true);

  const flawEvents = [];
  let latestConsoleFlaws = null;
  ctl.onFlawsChange((flaws) => flawEvents.push(flaws));
  ctl.onFeatures((_f, sig, flaws) => {
    // Analog console uses evaluateFlaws(signals) / flaws from onFeatures
    assert.deepEqual(flaws, evaluateFlaws(sig));
    latestConsoleFlaws = flaws;
  });

  // Case 1: Values that used to trigger the conflicting raw-features cutoffs in analog-console.js
  // (lowMidRatioDb = -1.9 > -2, correlationLow = 0.20 < 0.25, crest = 4.2 < 4.5),
  // yet stay BELOW Signals thresholds (mud = 0.342 <= 0.35, phase = 0.189 <= 0.35, strain = 0.294 <= 0.42).
  // Both heal chips AND console badges must stay OFF.
  const subThresholdFeatures = {
    rms: 0.08,
    peak: 0.2,
    sub: 0.05,
    bass: 0.05,
    lowMidRatioDb: -1.9,
    correlationLow: 0.20,
    crest: 4.2,
  };
  const subSig = computeSignals(subThresholdFeatures, ctl.getPatch(), 1, null);
  assert.ok(subSig.mud > 0 && subSig.mud <= 0.35);
  assert.ok(subSig.phase > 0 && subSig.phase <= 0.35);
  assert.ok(subSig.strain > 0 && subSig.strain <= 0.42);

  ctl.receiveFeatures(subThresholdFeatures, 1.0);
  assert.equal(ctl.getFlaws().chips.length, 0);
  assert.equal(latestConsoleFlaws.mud, false);
  assert.equal(latestConsoleFlaws.phase, false);
  assert.equal(latestConsoleFlaws.strain, false);

  // Case 2: Crossing Signals thresholds (mud > 0.35, phase > 0.35, strain > 0.42) turns ON both chips & badges
  const flawFeatures = {
    rms: 0.12,
    peak: 0.35,
    sub: 0.08,
    bass: 0.08,
    lowMidRatioDb: 1.5,    // mud = (1.5 + 6) / 12 = 0.625 > 0.35
    correlationLow: -0.25, // phase = (0.38 + 0.25) / 0.95 = 0.663 > 0.35
    crest: 3.0,            // strain = (5.2 - 3.0) / 3.4 = 0.647 > 0.42
  };
  ctl.receiveFeatures(flawFeatures, 2.0);
  assert.deepEqual(
    ctl.getFlaws().chips.map((c) => c.key),
    ['mud', 'phase', 'strain'],
  );
  assert.equal(latestConsoleFlaws.mud, true);
  assert.equal(latestConsoleFlaws.phase, true);
  assert.equal(latestConsoleFlaws.strain, true);
  assert.deepEqual(flawEvents.at(-1).chips.map((c) => c.cmd), [
    'cleaner low end',
    'heartbeat centred',
    'warmer, less compression',
  ]);

  // Clicking a heal chip runs its move through the session as 1 undo step
  const histBefore = ctl.session.history.length;
  await ctl.submitSentence(ctl.getFlaws().chips[0].cmd, { skipAudition: true });
  assert.equal(ctl.session.history.length, histBefore + 1);
  assert.equal(ctl.getPatch().sub.shape, 'sine');
});

test('console knob drags, presets, and structural Rack & Matrix Row ops validate, remap slot targets, and undo/redo cleanly', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();

  // Shared norm helpers imported by analog-console.js round ints and clamp logs safely
  const uniDef = lookup(schema, 'oscA.unison.count', ctl.getPatch()).def;
  assert.equal(fromConsoleNorm(uniDef, 0.33), Math.round(1 + 0.33 * 15));
  const cutDef = lookup(schema, 'filter1.cutoff', ctl.getPatch()).def;
  assert.ok(Math.abs(fromConsoleNorm(cutDef, toConsoleNorm(cutDef, 2000)) - 2000) < 1e-6);

  // 1. Continuous console knob drag: multiple history:false frames + commitParam = 1 undo step
  const beforeKnob = ctl.snapshotPatch();
  const hist0 = ctl.session.history.length;
  ctl.editParam('oscA.wtPos', 0.25, { history: false });
  ctl.editParam('oscA.wtPos', 0.55, { history: false });
  ctl.flushPreview(18);
  ctl.editParam('oscA.wtPos', 0.8, { history: false });
  assert.equal(ctl.session.history.length, hist0);
  ctl.commitParam('oscA.wtPos', 0.8, { beforeSnapshot: beforeKnob });
  assert.equal(ctl.getPatch().oscA.wtPos, 0.8);
  assert.equal(ctl.session.history.length, hist0 + 1);

  // Clicking a knob without moving it adds 0 undo steps
  const snapUnchanged = ctl.snapshotPatch();
  ctl.commitParam('oscA.wtPos', 0.8, { beforeSnapshot: snapUnchanged });
  assert.equal(ctl.session.history.length, hist0 + 1);

  // 2. Multi-op Analog profile preset commits atomically as 1 undo step
  const rPreset = ctl.applyOps(
    [
      { op: 'set', target: 'analog.drift', value: 0.42 },
      { op: 'set', target: 'analog.warmth', value: 0.62 },
      { op: 'set', target: 'analog.envCurve', value: 0.85 },
    ],
    { label: 'Analog profile: Vintage 70s', echoText: 'Analog profile: Vintage 70s' },
  );
  assert.equal(rPreset.kind, 'applied');
  assert.equal(ctl.getPatch().analog.drift, 0.42);
  assert.equal(ctl.getPatch().analog.warmth, 0.62);
  assert.equal(ctl.getPatch().analog.envCurve, 0.85);
  assert.equal(ctl.session.history.length, hist0 + 2);

  // 3. Rack structural ops: insert splitter + band children on bus1, modulate Rack slot target, reorder, remove splitter
  const rSplit = ctl.applyOps([{ op: 'insert', module: 'splitter_lmh', bus: 'bus1' }]);
  assert.equal(rSplit.accepted[0].structural.insert.index, 0);

  const rBandLow = ctl.applyOps([{ op: 'insert', module: 'distortion', bus: 'bus1', band: 1, splitterIndex: 0 }]);
  const rBandHigh = ctl.applyOps([{ op: 'insert', module: 'chorus', bus: 'bus1', band: 3, splitterIndex: 0 }]);
  assert.equal(rBandLow.accepted[0].structural.insert.index, 1);
  assert.equal(rBandHigh.accepted[0].structural.insert.index, 2);
  assert.equal(ctl.getPatch().fx.bus1[1].band, 1);
  assert.equal(ctl.getPatch().fx.bus1[2].band, 3);

  // Active Rack slot targets appear in controller.modTargets() for the Matrix UI
  const targets = ctl.modTargets();
  assert.ok(targets.some((t) => t.id === 'fx.bus1[1].drive'));
  assert.ok(targets.some((t) => t.id === 'fx.bus1[2].mix'));

  // Per-voice source into shared Rack slot is refused by both canModulate and applyOps
  assert.match(ctl.canModulate('env2', 'none', 'fx.bus1[2].mix') ?? '', /works per note/);
  const rBadMod = ctl.applyOps([{ op: 'modulate', source: 'env2', target: 'fx.bus1[2].mix', amount: 0.4 }]);
  assert.equal(rBadMod.accepted.length, 0);
  assert.equal(rBadMod.rejected.length, 1);

  // Global LFO source into Rack slot target succeeds and encodes into engineRack
  env.calls.edits.length = 0;
  const rGoodMod = ctl.applyOps([
    { op: 'modulate', source: 'lfo2', target: 'fx.bus1[2].mix', amount: 0.45, minAmount: 0.05, unbypass: true },
  ]);
  assert.equal(rGoodMod.accepted.length, 1);
  assert.ok(env.calls.edits.at(-1).rack !== null);

  // Moving slot 2 -> slot 1 on bus1 automatically remaps the matrix row target from fx.bus1[2].mix to fx.bus1[1].mix
  const rMove = ctl.applyOps([{ op: 'moveSlot', bus: 'bus1', from: 2, to: 1 }]);
  assert.equal(rMove.accepted.length, 1);
  assert.equal(ctl.getPatch().fx.bus1[1].type, 'chorus');
  const chorusRowIdx = ctl.getPatch().matrix.findIndex((r) => r.source === 'lfo2');
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].target, 'fx.bus1[1].mix');

  // Matrix row updateRow (curve, aux, bypass) and modBadge drag commit
  const rUpd = ctl.applyOps([{ op: 'updateRow', index: chorusRowIdx, curve: 0.3, aux: 'macro1', bypass: 1 }]);
  assert.equal(rUpd.accepted.length, 1);
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].curve, 0.3);
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].aux, 'macro1');
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].bypass, 1);

  // Removing the splitter at bus1[0] clears orphan band tags on remaining children and remaps chorus row to fx.bus1[0].mix
  const rRemSplit = ctl.applyOps([{ op: 'remove', bus: 'bus1', index: 0 }]);
  assert.equal(rRemSplit.accepted.length, 1);
  assert.equal(ctl.getPatch().fx.bus1[0].type, 'chorus');
  assert.equal(ctl.getPatch().fx.bus1[0].band ?? 0, 0);
  assert.equal(ctl.getPatch().fx.bus1[1].band ?? 0, 0);
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].target, 'fx.bus1[0].mix');

  // Undo & redo walk cleanly backward and forward through structural Rack/Matrix edits
  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.getPatch().fx.bus1[0].type, 'splitter_lmh');
  assert.equal(ctl.getPatch().fx.bus1[1].band, 3);
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].target, 'fx.bus1[1].mix');

  await ctl.redo({ skipAudition: true });
  assert.equal(ctl.getPatch().fx.bus1[0].type, 'chorus');
  assert.equal(ctl.getPatch().matrix[chorusRowIdx].target, 'fx.bus1[0].mix');

  // Removing the row via removeRow cleans up the matrix entry and undoes cleanly
  const rowsBeforeRemove = ctl.getPatch().matrix.length;
  ctl.applyOps([{ op: 'removeRow', index: chorusRowIdx }]);
  assert.equal(ctl.getPatch().matrix.length, rowsBeforeRemove - 1);
  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.getPatch().matrix.length, rowsBeforeRemove);

  // macroNamesFromPatch falls back to "Macro N" when blank
  assert.equal(macroNamesFromPatch({ macro1: { name: '   ' } })[0], 'Macro 1');
});

function installMinimalDom() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const ctx2d = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'measureText') return () => ({ width: 10 });
        return () => {};
      },
      set() {
        return true;
      },
    },
  );

  function makeClassList(el) {
    const getSet = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
    const sync = (s) => { el.className = [...s].join(' '); };
    return {
      add(...names) { const s = getSet(); names.forEach((n) => n && s.add(n)); sync(s); },
      remove(...names) { const s = getSet(); names.forEach((n) => s.delete(n)); sync(s); },
      toggle(name, force) {
        const s = getSet();
        const on = force === undefined ? !s.has(name) : !!force;
        if (on) s.add(name); else s.delete(name);
        sync(s);
        return on;
      },
      contains(name) { return getSet().has(name); },
    };
  }

  function matchesSimple(el, sel) {
    if (!el || !el.tagName) return false;
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('[data-fx-idx="')) {
      const want = sel.slice('[data-fx-idx="'.length, -2);
      return el.getAttribute('data-fx-idx') === want;
    }
    const parts = sel.split('.').filter(Boolean);
    let idx = 0;
    if (!sel.startsWith('.')) {
      if (el.tagName.toLowerCase() !== parts[0].toLowerCase()) return false;
      idx = 1;
    }
    for (let i = idx; i < parts.length; i++) {
      if (!el.classList.contains(parts[i])) return false;
    }
    return true;
  }

  function walkAll(root, pred, out = []) {
    for (const ch of root.children || []) {
      if (pred(ch)) out.push(ch);
      walkAll(ch, pred, out);
    }
    return out;
  }

  function createEl(tag) {
    let inner = '';
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      parentElement: null,
      value: '',
      type: '',
      title: '',
      disabled: false,
      width: 200,
      height: 60,
      clientWidth: 200,
      clientHeight: 60,
      textContent: '',
      get innerHTML() { return inner; },
      set innerHTML(v) {
        inner = String(v);
        if (v === '') el.children = [];
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      appendChild(child) {
        if (child && typeof child === 'object') {
          child.parentElement = el;
          el.children.push(child);
        }
        return child;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, props = {}) {
        const ev = {
          type,
          button: 0,
          pointerId: 1,
          clientX: 50,
          clientY: 50,
          target: el,
          preventDefault() {},
          stopPropagation() {},
          ...props,
        };
        for (const fn of listeners.get(type) || []) fn(ev);
      },
      setPointerCapture() {},
      scrollIntoView() {},
      getBoundingClientRect() {
        return { left: 0, top: 0, right: 200, bottom: 80, width: 200, height: 80 };
      },
      getContext() { return ctx2d; },
      querySelector(sel) { return walkAll(el, (n) => matchesSimple(n, sel))[0] || null; },
      querySelectorAll(sel) { return walkAll(el, (n) => matchesSimple(n, sel)); },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matchesSimple(cur, sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
    };
    el.classList = makeClassList(el);
    return el;
  }

  const body = createEl('body');
  const winListeners = new Map();
  globalThis.document = {
    body,
    createElement: (t) => createEl(t),
    createElementNS: (_ns, t) => createEl(t),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt), children: [] }),
    elementFromPoint: () => null,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
  };
  globalThis.window = {
    innerWidth: 1120,
    innerHeight: 700,
    devicePixelRatio: 1,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };
  let rafId = 0;
  globalThis.requestAnimationFrame = () => ++rafId;
  globalThis.cancelAnimationFrame = () => {};

  return {
    body,
    walkAll,
    dispatchWindow(type, event = {}) { for (const fn of winListeners.get(type) ?? []) fn(event); },
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.requestAnimationFrame = prevRaf;
      globalThis.cancelAnimationFrame = prevCaf;
    },
  };
}

test('mountAnalogConsole wires FX rack UI, Matrix Row UI (with Rack slot targets), presets, modBadge drag, and Signals flaw badges', async () => {
  const dom = installMinimalDom();
  try {
    const env = createFakeHost();
    const ctl = makeController(env);
    await ctl.restore();

    const ui = mountAnalogConsole(ctl);
    ui.setViewMode('console');
    assert.equal(ui.isConsoleActive(), true);

    // 1. Switch to RACK tab, add a Delay via the "+ Add Rack Module..." dropdown, reorder, and remove
    const tabBtns = dom.walkAll(dom.body, (n) => n.classList?.contains('ac-tab-btn'));
    const fxTabBtn = tabBtns.find((b) => b.textContent === 'RACK');
    const matrixTabBtn = tabBtns.find((b) => b.textContent === 'ROUTES');
    const globalTabBtn = tabBtns.find((b) => b.textContent === 'SYSTEM');

    fxTabBtn.dispatch('click');
    const fxPane = dom.walkAll(dom.body, (n) => n.id === 'ac-pane-fx')[0];
    const addFxSel = dom.walkAll(fxPane, (n) => n.tagName === 'SELECT')[0];
    const mainCountBefore = ctl.getPatch().fx.main.length;
    addFxSel.value = 'delay';
    addFxSel.dispatch('change');
    assert.equal(ctl.getPatch().fx.main.length, mainCountBefore + 1);
    assert.equal(ctl.getPatch().fx.main.at(-1).type, 'delay');

    // Click Move Up ('^') on the newly added Delay slot in the FX sidebar
    const chainItems = dom.walkAll(fxPane, (n) => n.classList?.contains('ac-fx-chain-item'));
    const moveUpBtn = dom.walkAll(chainItems.at(-1), (n) => n.tagName === 'BUTTON' && n.textContent === '^')[0];
    moveUpBtn.dispatch('click');
    assert.equal(ctl.getPatch().fx.main.at(-2).type, 'delay');

    // 2. Switch to MATRIX tab: verify active Rack slot targets (including new delay) appear in Destination <select>
    matrixTabBtn.dispatch('click');
    const matrixPane = dom.walkAll(dom.body, (n) => n.id === 'ac-pane-matrix')[0];
    const addRowBtn = dom.walkAll(matrixPane, (n) => n.tagName === 'BUTTON' && n.textContent === '+ Add Mod Row')[0];
    const rowsBefore = ctl.getPatch().matrix.length;
    addRowBtn.dispatch('click');
    assert.equal(ctl.getPatch().matrix.length, rowsBefore + 1);

    const trList = dom.walkAll(matrixPane, (n) => n.tagName === 'TR');
    const lastRowSelects = dom.walkAll(trList.at(-1), (n) => n.tagName === 'SELECT');
    const destSelect = lastRowSelects[1];
    const destValues = destSelect.children.map((o) => o.value);
    assert.ok(
      destValues.some((v) => /^fx\.main\[\d+\]\.mix$/.test(v)),
      'Matrix Destination dropdown offers active Rack slot targets',
    );
    const delayMixTarget = destValues.find((v) => v === `fx.main[${mainCountBefore - 1}].mix`);
    assert.ok(delayMixTarget);
    destSelect.value = delayMixTarget;
    destSelect.dispatch('change');
    assert.equal(ctl.getPatch().matrix.at(-1).target, delayMixTarget);

    // 3. Drag modBadge on a modulated knob and verify 1 undo step
    const modBadges = dom.walkAll(dom.body, (n) => n.classList?.contains('ac-mod-badge') && n.classList.contains('show'));
    assert.ok(modBadges.length > 0, 'modulated knobs render visible mod badges');
    const histBeforeBadge = ctl.session.history.length;
    modBadges[0].dispatch('pointerdown', { pointerId: 9, clientY: 100 });
    modBadges[0].dispatch('pointermove', { pointerId: 9, clientY: 45 });
    modBadges[0].dispatch('pointerup', { pointerId: 9, clientY: 45 });
    assert.equal(ctl.session.history.length, histBeforeBadge + 1);

    // 4. Switch to GLOBAL tab: test preset button & Signals-driven Flaw warning badges
    globalTabBtn.dispatch('click');
    const globalPane = dom.walkAll(dom.body, (n) => n.id === 'ac-pane-global')[0];
    const vintageBtn = dom.walkAll(globalPane, (n) => n.tagName === 'BUTTON' && n.textContent === 'Vintage 70s')[0];
    vintageBtn.dispatch('click');
    assert.equal(ctl.getPatch().analog.warmth, 0.62);

    const diagBoxes = dom.walkAll(globalPane, (n) => n.classList?.contains('ac-diag-box'));
    assert.equal(diagBoxes.length, 6);
    const [mudBox, phaseBox, crestBox] = diagBoxes;

    // Advance performance.now()-based throttle by waiting 45 ms wall-clock once so telemetry runs
    await new Promise((r) => setTimeout(r, 45));
    ctl.receiveFeatures({
      rms: 0.08, peak: 0.2, sub: 0.05, bass: 0.05,
      lowMidRatioDb: -1.9, correlationLow: 0.20, crest: 4.2,
    });
    assert.equal(mudBox.classList.contains('warn'), false);
    assert.equal(phaseBox.classList.contains('warn'), false);
    assert.equal(crestBox.classList.contains('warn'), false);

    await new Promise((r) => setTimeout(r, 45));
    ctl.receiveFeatures({
      rms: 0.12, peak: 0.35, sub: 0.08, bass: 0.08,
      lowMidRatioDb: 2.0, correlationLow: -0.3, crest: 2.8,
    });
    assert.equal(mudBox.classList.contains('warn'), true);
    assert.equal(phaseBox.classList.contains('warn'), true);
    assert.equal(crestBox.classList.contains('warn'), true);
  } finally {
    dom.restore();
  }
});


test('rejected sentence restores fresh history without an audition or a saved session', async () => {
  const env = createFakeHost();
  env.host.applyEdits = async () => -1;
  const ctl = makeController(env);
  const before = ctl.serializeSession();
  const messages = [];
  ctl.onEcho(m => messages.push(m));
  const result = await ctl.submitSentence('attack to 60 ms');
  assert.equal(result.kind, 'nothing');
  assert.equal(ctl.serializeSession(), before);
  assert.match(messages.at(-1), /rejected/);
  assert.equal(env.calls.savedSessions.length, 0);
  assert.equal(env.calls.notesOn.length, 0);
});

test('a late failed preview cannot undo a newer accepted commit', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  const apply = env.host.applyEdits;
  let reject;
  env.host.applyEdits = () => new Promise((_, fail) => { reject = fail; });
  ctl.editParam('env1.attack', 45, { history: false, immediate: true });
  env.host.applyEdits = apply;
  await ctl.submitSentence('attack to 60 ms', { skipAudition: true });
  reject(new Error('late failure'));
  await Promise.resolve();
  assert.equal(ctl.session.patch.env1.attack, 60);
});

test('cancelling a sent sculpt preview restores the audio patch and releases its note', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  const before = ctl.snapshotPatch();
  const pos = { pointerId: 3, clientX: 560, width: 1120, height: 700 };
  ctl.beginSculpt({ ...pos, clientY: 350 });
  ctl.moveSculpt({ ...pos, clientY: 200 });
  ctl.flushPreview();
  assert.notEqual(env.calls.edits.at(-1).patchJson, before);
  await ctl.cancelSculpt();
  assert.equal(env.calls.edits.at(-1).patchJson, before);
  assert.equal(env.calls.notesOff.length, 1);
});

test('Hold C2 survives the release of an overlapping page audition', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.submitSentence('attack to 60 ms');
  assert.equal(env.calls.notesOn[0].note, 36);
  ctl.toggleHoldLatch();
  env.advanceMs(1650);
  env.flushDueTimers();
  assert.deepEqual(env.calls.notesOff, []);
  ctl.toggleHoldLatch();
  assert.deepEqual(env.calls.notesOff, [{ note: 36 }]);
});

test('blur releases Hold C2 and the next click turns it on', () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  assert.equal(ctl.toggleHoldLatch(), true);
  ctl.releaseAllVoices();
  assert.deepEqual(env.calls.notesOff, [{ note: 36 }]);
  assert.equal(ctl.holdLatchEnabled, false);
  assert.equal(ctl.toggleHoldLatch(), true);
  assert.equal(env.calls.notesOn.length, 2);
});

test('a session saved with example still selects it on restore', async () => {
  const savedSession = JSON.stringify({ ...JSON.parse(exportSession(createSession(schema))), creature: 'example' });
  const ctl = makeController(createFakeHost({ savedSession }));
  assert.equal((await ctl.restore()).creature, 'example');
  assert.equal(ctl.selectedCreature, 'example');
});

test('external engine voices suppress audition on awaken and typed sentences', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  ctl.receiveFeatures({ voices: 1, rms: 0 });
  ctl.awaken(false);
  assert.deepEqual(env.calls.notesOn, []);
  assert.deepEqual(env.calls.notesOff, []);

  const r = await ctl.submitSentence('attack to 60 ms');
  assert.equal(r.kind, 'applied');
  assert.equal(ctl.session.patch.env1.attack, 60);
  env.advanceMs(2000);
  env.flushDueTimers();
  assert.deepEqual(env.calls.notesOn, []);
  assert.deepEqual(env.calls.notesOff, []);
});

test('typed sentence auditions normally when engine voices are zero', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  ctl.receiveFeatures({ voices: 1, rms: 0.1 });
  await ctl.submitSentence('attack to 60 ms');
  assert.deepEqual(env.calls.notesOn, []);

  ctl.receiveFeatures({ voices: 0, rms: 0 });
  const r = await ctl.submitSentence('attack to 80 ms');
  assert.equal(r.kind, 'applied');
  assert.equal(env.calls.notesOn.length, 1);
  env.advanceMs(1650);
  env.flushDueTimers();
  assert.equal(env.calls.notesOff.length, 1);
});

test('one C2 latch across both views, edits and blur', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installMinimalDom();
  try {
    const env = createFakeHost();
    const ctl = makeController(env);
    await ctl.restore();
    const ui = mountAnalogConsole(ctl);
    ui.setViewMode('console');
    const hold = dom.walkAll(dom.body, n => (n.textContent || '').trim().toLowerCase() === 'hold c2')[0];
    hold.dispatch('click');
    assert.equal(ctl.holdLatchEnabled, true);
    ui.setViewMode('creature');
    ctl.receiveFeatures({ voices: 1, rms: 0.1 });
    await ctl.submitSentence('attack to 60 ms');
    assert.equal(env.calls.notesOn.length, 1);
    assert.deepEqual(env.calls.notesOff, []);
    ctl.releaseAllVoices();
    ui.setViewMode('console');
    assert.equal(hold.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(env.calls.notesOff, [{ note: 36 }]);
    ctl.toggleHoldLatch();
    assert.equal(hold.getAttribute('aria-pressed'), 'true');
    hold.dispatch('click');
    assert.equal(ctl.holdLatchEnabled, false);
  } finally {
    dom.restore();
  }
});

test('native preview gets a separate attack and explicit C2 can take over', async () => {
  const env = createFakeHost();
  const previews = [];
  env.host.previewOn = n => previews.push(n);
  const ctl = makeController(env);
  ctl.receiveFeatures({ voices: 1, rms: 0.0001 });
  await ctl.submitSentence('attack to 60 ms');
  assert.deepEqual(previews, [36]);
  ctl.toggleHoldLatch();
  assert.deepEqual(env.calls.notesOn.map(e => e.note), [36]);
  ctl.toggleHoldLatch();
  assert.deepEqual(env.calls.notesOff, [{ note: 36 }]);
  env.advanceMs(1700);
  env.flushDueTimers();
  assert.deepEqual(env.calls.notesOff, [{ note: 36 }]);
});

test('macro drag brackets previews and the final write, ignoring stale host telemetry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installMinimalDom();
  try {
    const env = createFakeHost();
    const ctl = makeController(env);
    await ctl.restore();
    const events = [];
    const index = schema.params.findIndex(p => p.id === 'macro1.value');
    env.host.beginHostGesture = i => events.push(['begin', i]);
    env.host.endHostGesture = i => events.push(['end', i]);
    env.host.applyEdits = (writes, _rack, _patch, session) => {
      for (const w of writes) events.push([session ? 'commit' : 'preview', w.index, w.value]);
      return writes.length;
    };
    const ui = mountAnalogConsole(ctl);
    ui.setViewMode('console');
    const knob = dom.body.querySelector('.ac-macro-grid').querySelector('.ac-knob-wrap');
    const before = ctl.session.history.length;
    knob.dispatch('pointerdown');
    knob.dispatch('pointermove', { clientY: 20 });
    ctl.flushPreview();
    knob.dispatch('pointermove', { clientY: 0 });
    const last = ctl.getPatch().macro1.value;
    ctl.receiveFeatures({ macros: [0.1, 0.75] });
    assert.equal(ctl.getPatch().macro1.value, last);
    assert.equal(ctl.getPatch().macro2.value, 0.75);
    knob.dispatch('pointerup');
    knob.dispatch('lostpointercapture');
    assert.deepEqual(events.map(e => e[0]), ['begin', 'preview', 'preview', 'commit', 'end']);
    assert.ok(events.every(e => e[1] === index));
    assert.equal(events.at(-2)[2], last);
    assert.equal(ctl.session.history.length, before + 1);
    ctl.receiveFeatures({ macros: [0.25] });
    assert.equal(ctl.getPatch().macro1.value, 0.25);
    events.length = 0;
    knob.dispatch('dblclick');
    assert.deepEqual(events.map(e => e[0]), ['commit']);
  } finally {
    dom.restore();
  }
});

test('gesture cleanup handles cancellation, capture loss, blur, view change and page close', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installMinimalDom();
  try {
    const env = createFakeHost();
    const events = [];
    env.host.beginHostGesture = i => events.push(['begin', i]);
    env.host.endHostGesture = i => events.push(['end', i]);
    const ctl = makeController(env);
    await ctl.restore();
    const ui = mountAnalogConsole(ctl);
    ui.setViewMode('console');
    const knobs = dom.body.querySelector('.ac-macro-grid').querySelectorAll('.ac-knob-wrap');
    assert.equal(knobs.length, 8);
    for (const [i, knob] of knobs.entries()) {
      const index = schema.params.findIndex(p => p.id === `macro${i + 1}.value`);
      knob.dispatch('pointerdown');
      knob.dispatch('pointerup', { pointerId: 2 });
      assert.deepEqual(events, [['begin', index]]);
      knob.dispatch(i % 2 ? 'lostpointercapture' : 'pointercancel');
      knob.dispatch('pointerup');
      assert.deepEqual(events, [['begin', index], ['end', index]]);
      events.length = 0;
    }
    const master = dom.body.querySelector('.ac-channel-strip.master').querySelector('.ac-fader-track');
    const index = schema.params.findIndex(p => p.id === 'master.level');
    for (const event of ['blur', 'pagehide', 'view']) {
      master.dispatch('pointerdown');
      if (event === 'view') ui.setViewMode('creature');
      else dom.dispatchWindow(event);
      master.dispatch('lostpointercapture');
      assert.deepEqual(events, [['begin', index], ['end', index]]);
      events.length = 0;
    }
    assert.equal(ctl.beginHostGesture('filter1.cutoff'), false);
    assert.deepEqual(events, []);
  } finally {
    dom.restore();
  }
});

test('factory presets load with 1-step undo, dirty tracking, stepping, and session restore', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  assert.equal(ctl.factoryPresets.length, 20);
  assert.equal(ctl.activePresetId, null);

  const events = [];
  ctl.onPresetChange((s) => events.push({ id: s.id, dirty: s.dirty }));

  const r1 = await ctl.loadPreset('obsidian-sub', { skipAudition: true });
  assert.equal(r1.kind, 'applied');
  assert.equal(ctl.activePresetId, 'obsidian-sub');
  assert.equal(ctl.presetDirty, false);
  assert.equal(ctl.getPatch().filter1.type, 'ladder');
  assert.equal(ctl.getPatch().filter1.cutoff, 290);

  ctl.editParam('filter1.cutoff', 1200);
  assert.equal(ctl.activePresetId, 'obsidian-sub');
  assert.equal(ctl.presetDirty, true);

  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.activePresetId, 'obsidian-sub');
  assert.equal(ctl.presetDirty, false);
  assert.equal(ctl.getPatch().filter1.cutoff, 290);

  // Restore a fresh controller from saved host session preserves preset identity.
  const ctl2 = makeController(env);
  const restored = await ctl2.restore();
  assert.equal(restored.presetId, 'obsidian-sub');
  assert.equal(ctl2.activePresetId, 'obsidian-sub');

  // Step forward and wrap backward cleanly.
  await ctl.stepPreset(1, { skipAudition: true });
  assert.equal(ctl.activePresetId, ctl.factoryPresets[1].id);
  await ctl.stepPreset(-1, { skipAudition: true });
  assert.equal(ctl.activePresetId, 'obsidian-sub');
  await ctl.stepPreset(-1, { skipAudition: true });
  assert.equal(ctl.activePresetId, ctl.factoryPresets[19].id);

  await ctl.submitSentence('init patch', { force: true, skipAudition: true });
  assert.equal(ctl.activePresetId, null);
  assert.equal(ctl.presetDirty, false);
  assert.ok(events.length >= 5);
});

test('Stainless Console preset bar and category browser load presets live', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installMinimalDom();
  let ctl = null;
  try {
    const env = createFakeHost();
    ctl = makeController(env);
    await ctl.restore();
    const ui = mountAnalogConsole(ctl);
    ui.setViewMode('console');

    const label = dom.body.querySelector('.ac-preset-label');
    const trigger = dom.body.querySelector('.ac-preset-trigger');
    const popover = dom.body.querySelector('.ac-preset-popover');
    const stepBtns = dom.body.querySelectorAll('.ac-preset-step');
    assert.equal(label.textContent, 'INIT PATCH');
    assert.equal(stepBtns.length, 2);

    // Next step button loads first factory preset.
    stepBtns[1].dispatch('click');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(ctl.activePresetId, ctl.factoryPresets[0].id);
    assert.equal(label.textContent, ctl.factoryPresets[0].name);

    // Open popover, filter to Wobble, click Emerald Pulse Wobble.
    trigger.dispatch('click');
    assert.equal(popover.classList.contains('open'), true);
    const catBtns = dom.body.querySelectorAll('.ac-preset-cat');
    const wobbleBtn = catBtns.find((b) => b.textContent === 'Wobble');
    assert.ok(wobbleBtn);
    wobbleBtn.dispatch('click');
    const items = dom.body.querySelectorAll('.ac-preset-item');
    assert.equal(items.length, 3);
    items[0].dispatch('click');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(ctl.activePresetId, 'emerald-wobble');
    assert.equal(label.textContent, 'Emerald Pulse Wobble');

    // Editing a param marks the header readout dirty with '*'.
    ctl.editParam('filter1.cutoff', 800);
    assert.equal(label.textContent, 'Emerald Pulse Wobble *');

    // Switching to Creature view closes the popover cleanly.
    ui.setViewMode('creature');
    assert.equal(popover.classList.contains('open'), false);
  } finally {
    if (ctl) ctl.dispose();
    dom.restore();
  }
});

test('sculpt uses native preview and yields to an explicit held note', async () => {
  const env = createFakeHost();
  const previews = [];
  env.host.previewOn = note => previews.push(note);
  const ctl = makeController(env);
  const pos = { pointerId: 7, clientX: 560, clientY: 160, width: 1120, height: 700 };
  ctl.beginSculpt(pos);
  ctl.moveSculpt({ ...pos, clientY: 90 });
  await ctl.endSculpt(pos);
  assert.deepEqual(env.calls.notesOn, []);
  assert.equal(previews.length, 1);
  ctl.toggleHoldLatch();
  ctl.beginSculpt(pos);
  await ctl.endSculpt(pos);
  assert.equal(previews.length, 1);
  assert.equal(env.calls.notesOn.length, 1);
  assert.equal(env.calls.notesOff.length, 1);
});

test('the pointer that releases a knob cannot release a held console piano key', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installMinimalDom();
  try {
    const env = createFakeHost();
    const ctl = makeController(env);
    await ctl.restore();
    mountAnalogConsole(ctl).setViewMode('console');
    dom.body.querySelector('.ac-key-white').dispatch('pointerdown', { pointerId: 2 });
    const knob = dom.body.querySelector('.ac-macro-grid').querySelector('.ac-knob-wrap');
    knob.dispatch('pointerdown');
    knob.dispatch('pointermove', { clientY: 10 });
    knob.dispatch('pointerup');
    dom.dispatchWindow('pointerup', { pointerId: 1 });
    assert.deepEqual(env.calls.notesOff, []);
    assert.ok(env.calls.edits.at(-1).writes.some(w => schema.params[w.index]?.id === 'macro1.value'));
    dom.dispatchWindow('pointerup', { pointerId: 2 });
    assert.deepEqual(env.calls.notesOff, [{ note: env.calls.notesOn[0].note }]);
  } finally {
    dom.restore();
  }
});

test('MORPH creates audible wobble on Obsidian without changing the zeroed Sub Pulse macro', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.loadPreset('obsidian-sub', { skipAudition: true });
  ctl.toggleHoldLatch();
  const gated = structuredClone(ctl.getPatch().matrix[8]);
  assert.equal(gated.aux, 'macro5');
  assert.equal(ctl.getPatch().macro5.value, 0);
  await ctl.submitSentence('wobble');
  const audibleRows = () => ctl.getPatch().matrix.filter(r =>
    r.source === 'lfo1' && r.target === 'filter1.cutoff' && !r.bypass && r.aux === 'none');
  assert.equal(audibleRows().length, 1);
  assert.ok(env.calls.edits.at(-1).rack.rows.some(r => r.source === 4 && !r.aux && r.amount > 0));
  const depth = audibleRows()[0].amount;
  await ctl.submitSentence('less wobble');
  assert.ok(audibleRows()[0].amount < depth);
  await ctl.submitSentence('a bit more');
  assert.ok(audibleRows()[0].amount > depth - 0.1);
  assert.deepEqual(ctl.getPatch().matrix[8], gated);
  assert.equal(ctl.getPatch().macro5.value, 0);
  assert.deepEqual(env.calls.notesOff, []);
});

for (const [preset, pitch] of [['obsidian-sub', 43], ['emerald-wobble', 48]]) {
  test(`held MIDI through MORPH, sculpt, knob and preset changes on ${preset}`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const dom = installMinimalDom();
    try {
      const env = createFakeHost();
      const events = [];
      let step = preset;
      env.host.applyEdits = (writes, rack, patch, session) => {
        events.push({ step, args: [writes, rack, patch, session, 0] });
        return writes.length;
      };
      env.host.previewOn = (note, velocity) => events.push({ step, note, velocity, automatic: true });
      env.host.noteOff = note => events.push({ step, note, velocity: 0, automatic: false });
      const ctl = makeController(env);
      await ctl.loadPreset(preset, { skipAudition: true });
      mountAnalogConsole(ctl).setViewMode('console');
      ctl.receiveFeatures({ voices: 1, rms: 0.1 });
      const expirePreview = () => {
        step += ' release';
        env.advanceMs(2000);
        env.flushDueTimers();
      };

      for (const [i, text] of ['wobble', 'distortion', 'brighter', 'add delay', 'filter cutoff to 400'].entries()) {
        step = text;
        const input = dom.body.querySelector(i % 2 ? '.ac-whisper-input' : '.cw-input');
        input.value = text;
        input.closest('form').dispatch('submit');
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(input.value, '');
        assert.ok(events.some(e => e.step === text && (e.args?.[0].length || e.args?.[1])), text);
        expirePreview();
      }
      assert.equal(ctl.getPatch().filter1.cutoff, 400);

      step = 'pointer down';
      const pos = { pointerId: 1, clientX: 560, clientY: 160, width: 1120, height: 700 };
      ctl.beginSculpt(pos);
      assert.equal(events.at(-1).note, 48);
      assert.equal(events.at(-1).automatic, true);
      step = 'sculpt';
      ctl.moveSculpt({ ...pos, clientY: 90 });
      ctl.flushPreview();
      assert.ok((await ctl.endSculpt(pos)).sculpted);

      step = 'knob';
      const knob = dom.body.querySelector('.ac-macro-grid').querySelector('.ac-knob-wrap');
      knob.dispatch('pointerdown');
      knob.dispatch('pointermove', { clientY: 10 });
      ctl.flushPreview();
      knob.dispatch('pointerup');
      assert.ok(events.some(e => e.step === step && e.args?.[3]));

      if (preset !== 'obsidian-sub') {
        step = 'obsidian-sub';
        await ctl.loadPreset(step);
        expirePreview();
      }
      step = 'molten-reese';
      await ctl.stepPreset(1);
      assert.equal(ctl.activePresetId, step);
      expirePreview();
      step = 'emerald-wobble';
      await ctl.loadPreset(step);
      assert.equal(ctl.activePresetId, step);
      expirePreview();
      assert.deepEqual(env.calls.notesOn, []);
      assert.equal(events.filter(e => e.automatic).length, events.filter(e => e.velocity === 0).length);

      if (process.env.EVO_PROCESSOR_TEST) {
        const { spawnSync } = await import('node:child_process');
        const result = spawnSync(process.env.EVO_PROCESSOR_TEST, [], {
          input: JSON.stringify({ pitch, events }), encoding: 'utf8',
        });
        assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);
        t.diagnostic(result.stdout);
      }
    } finally {
      dom.restore();
    }
  });
}

test('a pending preview cannot undo a newer typed cutoff on the next frame', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  ctl.triggerVoice('key_a', 48);
  await ctl.loadPreset('obsidian-sub');
  ctl.editParam('filter1.cutoff', 915, { history: false });
  await ctl.submitSentence('filter cutoff to 400');
  ctl.stepFrame(env.now());
  const cutoff = schema.params.findIndex(p => p.id === 'filter1.cutoff');
  assert.equal(env.calls.edits.flatMap(e => e.writes).filter(w => w.index === cutoff).at(-1).value, 400);
  assert.deepEqual(env.calls.notesOff, []);
});

test('page keys take over a pending pointer preview and block further sculpt auditions', async () => {
  const env = createFakeHost();
  const previews = [];
  env.host.previewOn = note => previews.push(note);
  const ctl = makeController(env);
  const pos = { pointerId: 5, clientX: 560, clientY: 160, width: 1120, height: 700 };
  ctl.beginSculpt(pos);
  ctl.triggerVoice('key_a', 48);
  await ctl.endSculpt(pos);
  ctl.beginSculpt({ ...pos, clientX: 10 });
  await ctl.endSculpt(pos);
  assert.deepEqual(previews, [48]);
  assert.deepEqual(env.calls.notesOn.map(e => e.note), [48]);
  assert.deepEqual(env.calls.notesOff, []);
  ctl.releaseVoice('key_a');
  assert.deepEqual(env.calls.notesOff, [{ note: 48 }]);
});

test('sculpting direction reversal and return-to-origin push restored pre-drag values and rack to host while holding MIDI', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  ctl.receiveFeatures({ voices: 1, rms: 0.14 });
  env.calls.edits.length = 0;

  const pIdx = (id) => ctl.codec.paramIndex(id);
  const writeVal = (call, id) => call.writes.find((w) => w.index === pIdx(id))?.value;

  // 1. Halo horizontal drag on Init Patch wires an LFO 1 matrix row (structural) + changes lfo1.rate,
  // then returning inside < 8px origin restores the pre-drag lfo1.rate AND pre-drag matrix rack live!
  const startRate = ctl.getPatch().lfo1.rate;
  const startMatrixLen = ctl.getPatch().matrix.length;
  const haloStart = { pointerId: 11, clientX: 90, clientY: 90, width: 1120, height: 700, zoneAt: () => 'halo' };
  const down = ctl.beginSculpt(haloStart);
  assert.equal(down.noteKey, null, 'fallback host with held external MIDI voice suppresses pointer preview note');
  assert.deepEqual(env.calls.notesOn, []);

  ctl.moveSculpt({ ...haloStart, clientX: 310 });
  ctl.stepFrame(env.advanceMs(16));
  assert.equal(env.calls.edits.length, 1);
  assert.ok(writeVal(env.calls.edits[0], 'lfo1.rate') > startRate);
  assert.ok(env.calls.edits[0].rack !== null, 'live Halo preview pushes auto-wired LFO 1 matrix rack');
  assert.equal(ctl.getPatch().matrix.length, startMatrixLen + 1);

  // Drag back inside the 8px origin deadzone: must restore BOTH lfo1.rate and the pre-drag rack live
  ctl.moveSculpt({ ...haloStart, clientX: 92 });
  ctl.stepFrame(env.advanceMs(16));
  assert.equal(env.calls.edits.length, 2, 'returning to origin flushes restored preview writes instead of skipping');
  assert.equal(writeVal(env.calls.edits[1], 'lfo1.rate'), startRate);
  assert.ok(env.calls.edits[1].rack !== null, 'returning to origin re-pushes pre-drag rack after structural preview');
  assert.equal(ctl.getPatch().matrix.length, startMatrixLen);

  // Release at origin: endSculpt also guarantees restored engine state and adds 0 undo steps
  const endOrigin = await ctl.endSculpt({ pointerId: 11 });
  assert.equal(endOrigin.sculpted, true);
  assert.equal(endOrigin.result.kind, 'nothing');
  assert.equal(writeVal(env.calls.edits.at(-1), 'lfo1.rate'), startRate);
  assert.ok(env.calls.edits.at(-1).rack !== null);
  assert.equal(ctl.session.history.length, 0);

  // 2. Core drag out and back to exact pre-drag warmth (0.25 -> 0.8 -> 0.25) while displaced horizontally:
  // live preview and commit must explicitly write 0.25 back so the DSP engine never sticks at 0.8.
  env.calls.edits.length = 0;
  const coreStart = { pointerId: 12, clientX: 560, clientY: 350, width: 1120, height: 700 };
  ctl.beginSculpt(coreStart);
  ctl.moveSculpt({ ...coreStart, clientX: 660, clientY: 170 }); // warmth up + drift up
  ctl.stepFrame(env.advanceMs(16));
  assert.ok(writeVal(env.calls.edits.at(-1), 'analog.warmth') > 0.25);

  ctl.moveSculpt({ ...coreStart, clientX: 660, clientY: 350 }); // dy = 0 -> warmth back to 0.25, dx = +100 -> drift still > 0.15
  ctl.stepFrame(env.advanceMs(16));
  assert.equal(writeVal(env.calls.edits.at(-1), 'analog.warmth'), 0.25, 'reversing warmth to start value pushes 0.25 live');

  await ctl.endSculpt({ pointerId: 12 });
  assert.equal(writeVal(env.calls.edits.at(-1), 'analog.warmth'), 0.25, 'endSculpt includes restored warmth write');
  assert.deepEqual(env.calls.notesOff, []);
});

test('2D XY diagonal sculpting updates both axes without locking out when initial axis is at ceiling', async () => {
  const env = createFakeHost();
  const ctl = makeController(env);
  await ctl.restore();
  ctl.receiveFeatures({ voices: 1, rms: 0.12 });

  // Park Filter 1 ON at its 20000 Hz ceiling (the exact state seen repeatedly in live logs)
  await ctl.submitSentence('turn on filter 1, set filter 1 cutoff to 20000 hz', { skipAudition: true });
  const histBefore = ctl.session.history.length;
  const resBefore = ctl.getPatch().filter1.res;

  // Cross 8px threshold vertically upward first (hitting the 20 kHz ceiling), then sweep right + down
  const pos = { pointerId: 21, clientX: 560, clientY: 160, width: 1120, height: 700, zoneAt: () => 'crown' };
  ctl.beginSculpt(pos);
  const firstMove = ctl.moveSculpt({ ...pos, clientX: 562, clientY: 146 }); // dy = -14px, dx = +2px
  assert.equal(firstMove.axis, 'v');
  assert.equal(ctl.getPatch().filter1.res, resBefore, 'sub-8px X jitter keeps pure vertical drag on vertical axis');

  const diagMove = ctl.moveSculpt({ ...pos, clientX: 780, clientY: 260 }); // dx = +220px, dy = +100px
  assert.equal(diagMove.axis, 'xy');
  assert.ok(ctl.getPatch().filter1.cutoff < 20000, 'vertical sweep lowers cutoff from 20 kHz');
  assert.ok(ctl.getPatch().filter1.res > resBefore + 0.2, 'horizontal sweep increases resonance instead of locking out');
  assert.ok(ctl.getPatch().filter1.drive > 0.2, 'horizontal sweep increases filter drive simultaneously');

  const end = await ctl.endSculpt({ pointerId: 21 });
  assert.equal(end.sculpted, true);
  assert.equal(ctl.session.history.length, histBefore + 1, 'diagonal 2D drag commits as 1 atomic undo step');

  // Verify single-axis Core vertical drag with < 8px horizontal wobble still leaves drift untouched
  const driftBefore = ctl.getPatch().analog.drift;
  const corePos = { pointerId: 22, clientX: 560, clientY: 350, width: 1120, height: 700, zoneAt: () => 'core' };
  ctl.beginSculpt(corePos);
  const coreMove = ctl.moveSculpt({ ...corePos, clientX: 566, clientY: 210 }); // dx = +6px (< 8px), dy = -140px
  assert.equal(coreMove.axis, 'v');
  assert.equal(ctl.getPatch().analog.drift, driftBefore);
  await ctl.endSculpt({ pointerId: 22 });
  assert.equal(ctl.getPatch().analog.drift, driftBefore);
});

test('held-MIDI sculpting across Init Patch, Warm Synthwave Reese, and Deep Obsidian Sub audibly engages all 4 zones', async (t) => {
  const env = createFakeHost();
  const events = [];
  let step = 'init';
  env.host.applyEdits = (writes, rack, patch, session) => {
    events.push({ step, args: [writes, rack, patch, session, 0] });
    return writes.length;
  };
  env.host.previewOn = (note, velocity) => events.push({ step, note, velocity, automatic: true });
  env.host.noteOff = (note) => events.push({ step, note, velocity: 0, automatic: false });

  const ctl = makeController(env);
  await ctl.restore();
  ctl.receiveFeatures({ voices: 1, rms: 0.14 });

  // 1. Init Patch: Crown horizontal enables Filter 1 at its 2000 Hz base cutoff (not 20000 Hz) so res & drive bite
  const crownPos = { pointerId: 31, clientX: 560, clientY: 150, width: 1120, height: 700, zoneAt: () => 'crown' };
  step = 'init crown down';
  ctl.beginSculpt(crownPos);
  step = 'init crown right';
  ctl.moveSculpt({ ...crownPos, clientX: 780, clientY: 152 });
  ctl.flushPreview();
  await ctl.endSculpt({ pointerId: 31 });
  assert.equal(ctl.getPatch().filter1.on, 1);
  assert.equal(ctl.getPatch().filter1.cutoff, 2000, 'Crown horizontal keeps 2000 Hz base cutoff instead of parking at 20 kHz');
  assert.equal(ctl.getPatch().oscA.route, 'filter1');
  assert.equal(ctl.getPatch().oscB.route, 'filter1');
  assert.ok(ctl.getPatch().filter1.res > 0.4);
  assert.ok(ctl.getPatch().filter1.drive > 0.2);

  // Undo restores exact pre-drag Init Patch state on the held MIDI voice
  step = 'init undo crown';
  await ctl.undo({ skipAudition: true });
  assert.equal(ctl.getPatch().filter1.on, 0);

  // 2. Init Patch: Halo horizontal auto-wires LFO 1 to active rack filter cutoff and sweeps rate
  const haloPos = { pointerId: 32, clientX: 100, clientY: 100, width: 1120, height: 700, zoneAt: () => 'halo' };
  step = 'init halo down';
  ctl.beginSculpt(haloPos);
  step = 'init halo right';
  ctl.moveSculpt({ ...haloPos, clientX: 320, clientY: 102 });
  ctl.flushPreview();
  await ctl.endSculpt({ pointerId: 32 });
  assert.ok(
    ctl.getPatch().matrix.some((r) => r.source === 'lfo1' && r.target === 'fx.main[0].cutoff' && !r.bypass),
    'Init Patch Halo horizontal wires lfo1 to active rack filter cutoff',
  );
  assert.ok(ctl.getPatch().lfo1.rate > 4);
  // Live signals reflect LFO 1 lead and wobble when EvoCore reports active wobble modulation
  ctl.receiveFeatures({ voices: 1, rms: 0.14, wobble: 0.25, lfoOut: [0.9, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, 1.0);
  const sigWob = ctl.stepFrame(1050);
  assert.equal(sigWob.lfoLead, 0, 'Halo horizontal sets lfo1 as lead modulator');
  assert.equal(sigWob.wobble, 1, 'Halo horizontal produces live wobble signal');

  // 3. Warm Synthwave Reese (seed pill from Init Patch): Halo horizontal wires ungated lfo1 -> filter1.cutoff
  step = 'reset init for reese';
  await ctl.submitSentence('init patch', { force: true, skipAudition: true });
  step = 'seed warm synthwave reese';
  await ctl.submitSentence('A wavetable to brass, set unison on A to 7 voices, add distortion, warmer, add hyper', {
    skipAudition: true,
  });
  assert.equal(ctl.getPatch().filter1.on, 1);
  assert.equal(
    ctl.getPatch().matrix.some((r) => r.source === 'lfo1' && r.aux === 'none' && !r.bypass),
    false,
    'Warm Synthwave Reese starts with only macro-gated (zeroed) lfo1 modulation',
  );
  step = 'reese halo down';
  ctl.beginSculpt(haloPos);
  step = 'reese halo right';
  ctl.moveSculpt({ ...haloPos, clientX: 320, clientY: 102 });
  ctl.flushPreview();
  await ctl.endSculpt({ pointerId: 32 });
  assert.ok(
    ctl.getPatch().matrix.some((r) => r.source === 'lfo1' && r.target === 'filter1.cutoff' && r.aux === 'none' && !r.bypass),
    'Warm Synthwave Reese Halo horizontal wires ungated lfo1 -> filter1.cutoff',
  );

  // 4. Deep Obsidian Sub: test all 4 zones (Halo macro-gated LFO row preserved, Wings lifts utility.width, Core warmth & drift)
  step = 'load obsidian-sub';
  await ctl.loadPreset('obsidian-sub', { skipAudition: true });
  const gatedObsidianRow = structuredClone(ctl.getPatch().matrix[8]);
  assert.equal(gatedObsidianRow.aux, 'macro5');
  assert.equal(ctl.getPatch().macro5.value, 0);
  assert.equal(ctl.getPatch().fx.main[1].type, 'utility');
  assert.equal(ctl.getPatch().fx.main[1].params.width, 0);

  step = 'obsidian halo down';
  ctl.beginSculpt(haloPos);
  step = 'obsidian halo right';
  ctl.moveSculpt({ ...haloPos, clientX: 340, clientY: 102 });
  ctl.flushPreview();
  await ctl.endSculpt({ pointerId: 32 });
  assert.deepEqual(ctl.getPatch().matrix[8], gatedObsidianRow, 'zeroed macro5 Sub Pulse row stays untouched');
  assert.equal(ctl.getPatch().macro5.value, 0);
  assert.ok(
    ctl.getPatch().matrix.some((r) => r.source === 'lfo1' && r.target === 'filter1.cutoff' && r.aux === 'none' && !r.bypass),
    'Deep Obsidian Sub Halo horizontal adds audible ungated lfo1 row',
  );

  const wingsPos = { pointerId: 33, clientX: 260, clientY: 350, width: 1120, height: 700, zoneAt: () => 'left' };
  step = 'obsidian wings down';
  ctl.beginSculpt(wingsPos);
  step = 'obsidian wings diag';
  ctl.moveSculpt({ ...wingsPos, clientX: 480, clientY: 210 });
  ctl.flushPreview();
  await ctl.endSculpt({ pointerId: 33 });
  assert.ok(ctl.getPatch().fx.main[1].params.width > 0.25, 'Wings horizontal lifts active utility.width above 0');
  assert.equal(ctl.getPatch().fx.main[1].params.monoBassFreq, 180, 'sub monoBassFreq stays anchored at 180 Hz');
  assert.ok(ctl.getPatch().oscA.warp1.amount > 0.3, 'Wings diagonal also engages FM warp');

  // Test live preview + direction reversal back to origin inside the processor trace too!
  const corePos = { pointerId: 34, clientX: 560, clientY: 350, width: 1120, height: 700, zoneAt: () => 'core' };
  step = 'obsidian core down';
  ctl.beginSculpt(corePos);
  step = 'obsidian core out';
  ctl.moveSculpt({ ...corePos, clientX: 780, clientY: 190 });
  ctl.flushPreview();
  assert.ok(ctl.getPatch().analog.warmth > 0.7);
  assert.ok(ctl.getPatch().analog.drift > 0.45);
  step = 'obsidian core return';
  ctl.moveSculpt({ ...corePos, clientX: 562, clientY: 348 });
  ctl.flushPreview();
  await ctl.endSculpt({ pointerId: 34 });
  assert.equal(ctl.getPatch().analog.warmth, 0.46);
  assert.equal(ctl.getPatch().analog.drift, 0.08);

  assert.deepEqual(env.calls.notesOn, []);
  assert.equal(events.filter((e) => e.automatic).length, events.filter((e) => e.velocity === 0).length);

  if (process.env.EVO_PROCESSOR_TEST) {
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync(process.env.EVO_PROCESSOR_TEST, [], {
      input: JSON.stringify({ pitch: 36, events }),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr);
    t.diagnostic(result.stdout);
  }
});

test('Stainless Console Specimen Porthole scales sculpt travel to canvasRect and live-syncs controls during moveSculpt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = installMinimalDom();
  let ctl = null;
  try {
    const env = createFakeHost();
    ctl = makeController(env);
    await ctl.restore();
    const ui = mountAnalogConsole(ctl);
    ui.setViewMode('console');
    ctl.receiveFeatures({ voices: 1, rms: 0.12 });

    // Porthole is 273x273 inside a 1120x700 window
    const portholeRect = { left: 420, top: 130, right: 693, bottom: 403, width: 273, height: 273 };
    const startX = 480;
    const startY = 270;

    ctl.beginSculpt({
      pointerId: 41,
      clientX: startX,
      clientY: startY,
      width: 1120,
      height: 700,
      canvasRect: portholeRect,
      zoneAt: () => 'left',
    });

    // Drag -90px Y (~33% of 273px porthole height) while in console mode
    const mv = ctl.moveSculpt({
      pointerId: 41,
      clientX: startX,
      clientY: startY - 90,
      width: 1120,
      height: 700,
      canvasRect: portholeRect,
      zoneAt: () => 'left',
      consoleActive: true,
    });
    assert.equal(mv.sculpting, true);
    assert.equal(ctl.getPatch().oscA.warp1.mode, 'fm');
    assert.ok(
      ctl.getPatch().oscA.warp1.amount >= 0.6,
      `expected porthole-scaled warp >= 0.6, got ${ctl.getPatch().oscA.warp1.amount}`,
    );

    // Console controls and Whisper echo must update LIVE during moveSculpt before pointerup
    const plateWings = dom.walkAll(dom.body, (n) => n.id === 'plateWings')[0];
    const selects = dom.walkAll(plateWings, (n) => n.tagName === 'SELECT');
    assert.ok(
      selects.some((s) => s.value === 'fm'),
      'Osc A Warp 1 mode select updates live to fm during porthole moveSculpt',
    );
    const whisperEcho = dom.body.querySelector('.ac-whisper-echo');
    assert.match(whisperEcho.textContent, /^WINGS \u00b7 Osc A Warp/);

    // leaveCanvas during an active captured drag must not reset pointer coordinates to (-1, -1)
    ctl.leaveCanvas();
    assert.ok(ctl.pointer.x >= 0 && ctl.pointer.y >= 0);

    const end = await ctl.endSculpt({ pointerId: 41 });
    assert.equal(end.sculpted, true);
    assert.deepEqual(env.calls.notesOn, []);
    assert.deepEqual(env.calls.notesOff, []);
  } finally {
    if (ctl) ctl.dispose();
    dom.restore();
  }
});
