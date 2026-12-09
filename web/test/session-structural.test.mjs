import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_SLOTS,
  MAX_ROWS,
  isSplitterType,
  modTargets,
} from '../../lang/validate.mjs';
import {
  createSession,
  applyDirect,
  applyConsoleEdit,
  undo,
  redo,
  exportSession,
  importSession,
} from '../../lang/session.mjs';
import { createEngineCodec } from '../../lang/engine-codec.mjs';

const schema = JSON.parse(
  readFileSync(new URL('../../lang/schema/params.json', import.meta.url), 'utf8'),
);
const codec = createEngineCodec(schema);

function newSession() {
  return createSession(schema, { tempo: 120 });
}

test('Rack insert: defaults, overrides, multi-bus, splitter bands, and 24-slot limit', () => {
  const s = newSession();

  // Basic insert with defaults + override
  const r1 = applyDirect(s, [{ op: 'insert', module: 'distortion', bus: 'main', with: { drive: 0.65 } }]);
  assert.equal(r1.kind, 'applied');
  assert.equal(r1.structural, true);
  assert.equal(r1.resync, false);
  assert.equal(r1.accepted[0].structural.insert.index, 0);
  assert.equal(s.patch.fx.main.length, 1);
  assert.equal(s.patch.fx.main[0].params.drive, 0.65);
  assert.equal(s.patch.fx.main[0].params.mix, schema.templates.distortion.params.mix.def);
  assert.equal(s.history.length, 1);

  // Engine codec encodes structural insert with rack payload
  const enc = codec.encodeSessionResult(s.patch, r1);
  assert.ok(enc.rack !== null);
  assert.equal(enc.rack.slots.length, 1);

  // Splitter + band child insertion after contiguous band children
  const rSp = applyDirect(s, [{ op: 'insert', module: 'splitter_lh', bus: 'main' }]);
  assert.equal(rSp.kind, 'applied');
  assert.equal(rSp.accepted[0].structural.insert.index, 1);
  assert.equal(isSplitterType(s.patch.fx.main[1].type, schema), true);

  // Insert another full-bus slot after splitter to verify band children insert BEFORE it
  applyDirect(s, [{ op: 'insert', module: 'reverb', bus: 'main' }]);
  assert.equal(s.patch.fx.main.map((x) => x.type).join(','), 'distortion,splitter_lh,reverb');

  const rB1 = applyDirect(s, [{ op: 'insert', module: 'eq', bus: 'main', band: 1, splitterIndex: 1 }]);
  assert.equal(rB1.kind, 'applied');
  assert.equal(rB1.accepted[0].structural.insert.index, 2);
  assert.equal(s.patch.fx.main[2].band, 1);

  const rB2 = applyDirect(s, [{ op: 'insert', module: 'chorus', bus: 'main', band: 2, splitterIndex: 1 }]);
  assert.equal(rB2.kind, 'applied');
  assert.equal(rB2.accepted[0].structural.insert.index, 3);
  assert.equal(s.patch.fx.main[3].band, 2);
  assert.deepEqual(
    s.patch.fx.main.map((x) => [x.type, x.band ?? 0]),
    [['distortion', 0], ['splitter_lh', 0], ['eq', 1], ['chorus', 2], ['reverb', 0]],
  );

  // Invalid band insertions are refused without mutating patch or history
  const histBefore = s.history.length;
  const badNest = applyDirect(s, [{ op: 'insert', module: 'splitter_ms', bus: 'main', band: 1, splitterIndex: 1 }]);
  assert.equal(badNest.kind, 'nothing');
  assert.match(badNest.rejected[0].reason, /cannot be placed inside a splitter band/);

  const badBandNum = applyDirect(s, [{ op: 'insert', module: 'delay', bus: 'main', band: 3, splitterIndex: 1 }]);
  assert.equal(badBandNum.kind, 'nothing');
  assert.match(badBandNum.rejected[0].reason, /bands 1 to 2/);

  const badOwner = applyDirect(s, [{ op: 'insert', module: 'delay', bus: 'main', band: 1, splitterIndex: 0 }]);
  assert.equal(badOwner.kind, 'nothing');
  assert.match(badOwner.rejected[0].reason, /no splitter/);

  const badNoOwner = applyDirect(s, [{ op: 'insert', module: 'delay', bus: 'bus1', band: 1 }]);
  assert.equal(badNoOwner.kind, 'nothing');
  assert.match(badNoOwner.rejected[0].reason, /requires a splitter/);

  const badUnbuilt = applyDirect(s, [{ op: 'insert', module: 'filter', bus: 'main', with: { type: 'pz_svf' } }]);
  assert.equal(badUnbuilt.kind, 'nothing');
  assert.match(badUnbuilt.rejected[0].reason, /not built yet/);

  assert.equal(s.history.length, histBefore);

  // 24-slot limit across main, bus1, bus2
  const sCap = newSession();
  for (let i = 0; i < 10; i++) {
    const r = applyDirect(sCap, [{ op: 'insert', module: 'reverb', bus: 'main' }]);
    assert.equal(r.kind, 'applied');
  }
  for (let i = 0; i < 8; i++) {
    const r = applyDirect(sCap, [{ op: 'insert', module: 'delay', bus: 'bus1' }]);
    assert.equal(r.kind, 'applied');
  }
  for (let i = 0; i < 6; i++) {
    const r = applyDirect(sCap, [{ op: 'insert', module: 'chorus', bus: 'bus2' }]);
    assert.equal(r.kind, 'applied');
  }
  assert.equal(
    sCap.patch.fx.main.length + sCap.patch.fx.bus1.length + sCap.patch.fx.bus2.length,
    MAX_SLOTS,
  );
  const histAtCap = sCap.history.length;
  const over = applyDirect(sCap, [{ op: 'insert', module: 'distortion', bus: 'main' }]);
  assert.equal(over.kind, 'nothing');
  assert.match(over.rejected[0].reason, /24 slots/);
  assert.equal(sCap.history.length, histAtCap);
});

test('Rack remove & splitter orphan-band cleanup preserve Matrix Row slot targets', () => {
  const s = newSession();

  // Build rack: [0: splitter_ms, 1: phaser(band 1), 2: splitter_lh, 3: distortion(band 1), 4: reverb(band 2), 5: delay(band 0)]
  applyDirect(s, [{ op: 'insert', module: 'splitter_ms', bus: 'main' }]);
  applyDirect(s, [{ op: 'insert', module: 'phaser', bus: 'main', band: 1, splitterIndex: 0 }]);
  applyDirect(s, [{ op: 'insert', module: 'splitter_lh', bus: 'main' }]);
  applyDirect(s, [{ op: 'insert', module: 'distortion', bus: 'main', band: 1, splitterIndex: 2 }]);
  applyDirect(s, [{ op: 'insert', module: 'reverb', bus: 'main', band: 2, splitterIndex: 2 }]);
  applyDirect(s, [{ op: 'insert', module: 'delay', bus: 'main' }]);
  applyDirect(s, [{ op: 'insert', module: 'chorus', bus: 'bus1' }]);

  // Modulate distortion drive (slot 3), reverb mix (slot 4), delay feedback (slot 5), chorus mix (bus1[0])
  applyDirect(s, [{ op: 'modulate', source: 'macro1', target: 'fx.main[3].drive', amount: 0.5 }]);
  applyDirect(s, [{ op: 'modulate', source: 'macro2', target: 'fx.main[4].mix', amount: 0.4 }]);
  applyDirect(s, [{ op: 'modulate', source: 'lfo1', target: 'fx.main[5].feedback', amount: 0.3 }]);
  applyDirect(s, [{ op: 'modulate', source: 'macro3', target: 'fx.bus1[0].mix', amount: 0.6 }]);

  // Remove splitter_lh at main[2]:
  // - distortion & reverb shift to main[2], main[3] AND their orphan band tags clear to 0
  // - phaser (main[1], belonging to splitter_ms) KEEPS band = 1
  // - delay shifts to main[4]
  // - all matrix row slot targets remap accurately
  const rRmSp = applyDirect(s, [{ op: 'remove', bus: 'main', index: 2 }]);
  assert.equal(rRmSp.kind, 'applied');
  assert.equal(rRmSp.structural, true);
  assert.deepEqual(
    s.patch.fx.main.map((x) => [x.type, x.band ?? 0]),
    [['splitter_ms', 0], ['phaser', 1], ['distortion', 0], ['reverb', 0], ['delay', 0]],
  );
  assert.deepEqual(
    s.patch.matrix.map((r) => r.target),
    ['fx.main[2].drive', 'fx.main[3].mix', 'fx.main[4].feedback', 'fx.bus1[0].mix'],
  );
  // Every matrix row resolves to a valid engine target index
  const rackAfterSp = codec.engineRack(s.patch);
  assert.ok(rackAfterSp.rows.every((r) => r.target >= 0));
  assert.equal(rackAfterSp.rows[0].target, codec.targetIndex(s.patch, 'fx.main[2].drive'));

  // Remove reverb at fx.main[3] using target string form:
  // - macro2 row targeting fx.main[3].mix is dropped
  // - lfo1 row targeting fx.main[4].feedback shifts to fx.main[3].feedback
  // - macro1 row on fx.main[2].drive and macro3 row on fx.bus1[0].mix stay intact
  const rRmRev = applyDirect(s, [{ op: 'remove', target: 'fx.main[3]' }]);
  assert.equal(rRmRev.kind, 'applied');
  assert.equal(rRmRev.structural, true);
  assert.deepEqual(
    s.patch.matrix.map((r) => [r.source, r.target]),
    [
      ['macro1', 'fx.main[2].drive'],
      ['lfo1', 'fx.main[3].feedback'],
      ['macro3', 'fx.bus1[0].mix'],
    ],
  );

  // Undo & redo restore both splitter band tags and matrix row targets cleanly
  const u1 = undo(s);
  assert.equal(u1.resync, true);
  assert.equal(s.patch.matrix.length, 4);
  assert.equal(s.patch.matrix[1].target, 'fx.main[3].mix');

  const u2 = undo(s);
  assert.equal(u2.resync, true);
  assert.deepEqual(
    s.patch.fx.main.map((x) => [x.type, x.band ?? 0]),
    [['splitter_ms', 0], ['phaser', 1], ['splitter_lh', 0], ['distortion', 1], ['reverb', 2], ['delay', 0]],
  );
  assert.deepEqual(
    s.patch.matrix.map((r) => r.target),
    ['fx.main[3].drive', 'fx.main[4].mix', 'fx.main[5].feedback', 'fx.bus1[0].mix'],
  );

  const rd1 = redo(s);
  assert.equal(rd1.resync, true);
  assert.deepEqual(
    s.patch.fx.main.map((x) => [x.type, x.band ?? 0]),
    [['splitter_ms', 0], ['phaser', 1], ['distortion', 0], ['reverb', 0], ['delay', 0]],
  );
  assert.equal(s.patch.matrix[0].target, 'fx.main[2].drive');

  // Out-of-bounds remove is rejected cleanly
  const bad = applyDirect(s, [{ op: 'remove', bus: 'main', index: 99 }]);
  assert.equal(bad.kind, 'nothing');
  assert.equal(bad.rejected.length, 1);
});

test('Rack moveSlot (same-bus & cross-bus) remaps Matrix Row targets and supports undo/redo', () => {
  const s = newSession();
  applyDirect(s, [{ op: 'insert', module: 'distortion', bus: 'main' }]);
  applyDirect(s, [{ op: 'insert', module: 'eq', bus: 'main' }]);
  applyDirect(s, [{ op: 'insert', module: 'reverb', bus: 'main' }]);
  applyDirect(s, [{ op: 'modulate', source: 'macro1', target: 'fx.main[0].drive', amount: 0.5 }]);
  applyDirect(s, [{ op: 'modulate', source: 'macro2', target: 'fx.main[2].mix', amount: 0.4 }]);

  // Move distortion from main[0] -> main[2]
  const rMove = applyDirect(s, [{ op: 'moveSlot', bus: 'main', from: 0, to: 2 }]);
  assert.equal(rMove.kind, 'applied');
  assert.equal(rMove.structural, true);
  assert.deepEqual(s.patch.fx.main.map((x) => x.type), ['eq', 'reverb', 'distortion']);
  assert.deepEqual(
    s.patch.matrix.map((r) => [r.source, r.target]),
    [['macro1', 'fx.main[2].drive'], ['macro2', 'fx.main[1].mix']],
  );
  assert.equal(codec.engineRack(s.patch).rows[0].target, codec.targetIndex(s.patch, 'fx.main[2].drive'));

  // Same-position move is a no-op with no history push
  const histBeforeNoop = s.history.length;
  const rSame = applyDirect(s, [{ op: 'moveSlot', bus: 'main', from: 1, to: 1 }]);
  assert.equal(rSame.kind, 'nothing');
  assert.equal(s.history.length, histBeforeNoop);

  // Cross-bus move: reverb from main[1] -> bus1[0]
  const rCross = applyDirect(s, [{ op: 'moveSlot', bus: 'main', from: 1, toBus: 'bus1', to: 0 }]);
  assert.equal(rCross.kind, 'applied');
  assert.equal(rCross.structural, true);
  assert.deepEqual(s.patch.fx.main.map((x) => x.type), ['eq', 'distortion']);
  assert.deepEqual(s.patch.fx.bus1.map((x) => x.type), ['reverb']);
  assert.deepEqual(
    s.patch.matrix.map((r) => [r.source, r.target]),
    [['macro1', 'fx.main[1].drive'], ['macro2', 'fx.bus1[0].mix']],
  );

  // Undo & redo cross-bus and same-bus moves
  undo(s);
  assert.deepEqual(s.patch.fx.main.map((x) => x.type), ['eq', 'reverb', 'distortion']);
  assert.equal(s.patch.matrix[1].target, 'fx.main[1].mix');
  undo(s);
  assert.deepEqual(s.patch.fx.main.map((x) => x.type), ['distortion', 'eq', 'reverb']);
  assert.equal(s.patch.matrix[0].target, 'fx.main[0].drive');
  redo(s);
  assert.deepEqual(s.patch.fx.main.map((x) => x.type), ['eq', 'reverb', 'distortion']);
  assert.equal(s.patch.matrix[0].target, 'fx.main[2].drive');

  // Invalid indices refused
  const bad = applyDirect(s, [{ op: 'moveSlot', bus: 'main', from: 0, to: 10 }]);
  assert.equal(bad.kind, 'nothing');
  assert.equal(bad.rejected.length, 1);
});

test('Rack slot bypass toggle and slot parameter edits go through validation with undo/redo', () => {
  const s = newSession();
  applyDirect(s, [{ op: 'insert', module: 'distortion', bus: 'main' }]);

  const rBypass = applyConsoleEdit(s, 'fx.main[0].bypass', 1);
  assert.equal(rBypass.kind, 'applied');
  assert.equal(rBypass.structural, false);
  assert.equal(s.patch.fx.main[0].params.bypass, 1);
  const encBypass = codec.encodeSessionResult(s.patch, rBypass, { rampMs: 20 });
  assert.equal(encBypass.rack, null);
  assert.equal(encBypass.writes.length, 1);
  assert.equal(encBypass.writes[0].value, 1);

  const rDrive = applyConsoleEdit(s, 'fx.main[0].drive', 0.85);
  assert.equal(rDrive.kind, 'applied');
  assert.equal(s.patch.fx.main[0].params.drive, 0.85);

  const rBad = applyConsoleEdit(s, 'fx.main[0].drive', 5);
  assert.equal(rBad.kind, 'nothing');
  assert.equal(s.patch.fx.main[0].params.drive, 0.85);

  undo(s);
  assert.equal(s.patch.fx.main[0].params.drive, schema.templates.distortion.params.drive.def);
  undo(s);
  assert.equal(s.patch.fx.main[0].params.bypass, 0);
  redo(s);
  assert.equal(s.patch.fx.main[0].params.bypass, 1);
});

test('Matrix Row ops: addRow, modulate, updateRow, set matrix[i].*, removeRow, rack targets, per-voice refusal, and 32-row limit', () => {
  const s = newSession();
  applyDirect(s, [{ op: 'insert', module: 'reverb', bus: 'main' }]);
  applyDirect(s, [{ op: 'insert', module: 'splitter_lh', bus: 'main' }]);

  // modTargets exposes both static targets and active rack slot float targets (not splitters/bools)
  const targets = modTargets(schema, s.patch);
  assert.ok(targets.some((t) => t.id === 'filter1.cutoff' && t.modPerVoice === true));
  assert.ok(targets.some((t) => t.id === 'lfo1.rate' && t.modPerVoice === false));
  assert.ok(targets.some((t) => t.id === 'fx.main[0].mix' && t.modPerVoice === false));
  assert.equal(targets.some((t) => t.id === 'fx.main[0].bypass'), false);
  assert.equal(targets.some((t) => t.id === 'fx.main[1].crossover'), false);

  // addRow appends with defaults (and allows multiple rows with same source+target)
  const rAdd1 = applyDirect(s, [{ op: 'addRow' }]);
  assert.equal(rAdd1.kind, 'applied');
  assert.equal(rAdd1.structural, true);
  assert.deepEqual(s.patch.matrix[0], {
    source: 'lfo1', target: 'filter1.cutoff', amount: 0.25, curve: 0, aux: 'none', bypass: 0,
  });

  const rAdd2 = applyDirect(s, [{ op: 'addRow', source: 'macro1', target: 'fx.main[0].mix', amount: -0.4, curve: 0.25, aux: 'modwheel', bypass: 0 }]);
  assert.equal(rAdd2.kind, 'applied');
  assert.equal(rAdd2.structural, true);
  assert.deepEqual(s.patch.matrix[1], {
    source: 'macro1', target: 'fx.main[0].mix', amount: -0.4, curve: 0.25, aux: 'modwheel', bypass: 0,
  });

  // Per-voice mismatch refused on addRow, modulate, updateRow, and set matrix[i].*
  const pv1 = applyDirect(s, [{ op: 'addRow', source: 'env2', target: 'fx.main[0].mix', amount: 0.5 }]);
  assert.equal(pv1.kind, 'nothing');
  assert.match(pv1.rejected[0].reason, /Envelope 2 works per note/);

  const pv2 = applyDirect(s, [{ op: 'modulate', source: 'lfo1', aux: 'velocity', target: 'fx.main[0].mix', amount: 0.5 }]);
  assert.equal(pv2.kind, 'nothing');
  assert.match(pv2.rejected[0].reason, /velocity works per note/i);

  const pv3 = applyConsoleEdit(s, 'matrix[1].source', 'env3');
  assert.equal(pv3.kind, 'nothing');
  assert.equal(s.patch.matrix[1].source, 'macro1');

  const pv4 = applyConsoleEdit(s, 'matrix[1].aux', 'velocity');
  assert.equal(pv4.kind, 'nothing');
  assert.equal(s.patch.matrix[1].aux, 'modwheel');

  // Set matrix[0].source to per-voice env2 (valid on filter1.cutoff), then try switching target to global lfo2.rate -> refused
  const okSrc = applyConsoleEdit(s, 'matrix[0].source', 'env2');
  assert.equal(okSrc.kind, 'applied');
  assert.equal(okSrc.structural, true);
  assert.equal(s.patch.matrix[0].source, 'env2');

  const badTgt = applyConsoleEdit(s, 'matrix[0].target', 'lfo2.rate');
  assert.equal(badTgt.kind, 'nothing');
  assert.equal(s.patch.matrix[0].target, 'filter1.cutoff');

  const badNonMod = applyConsoleEdit(s, 'matrix[0].target', 'filter1.type');
  assert.equal(badNonMod.kind, 'nothing');
  assert.equal(s.patch.matrix[0].target, 'filter1.cutoff');

  // updateRow atomically changes BOTH source & target together (global -> global rack target) + bipolar amount, curve, aux, bypass
  const rUpd = applyDirect(s, [{
    op: 'updateRow',
    index: 0,
    source: 'lfo2',
    target: 'fx.main[0].size',
    amount: -0.75,
    curve: -0.5,
    aux: 'macro2',
    bypass: 1,
  }]);
  assert.equal(rUpd.kind, 'applied');
  assert.equal(rUpd.structural, true);
  assert.deepEqual(s.patch.matrix[0], {
    source: 'lfo2', target: 'fx.main[0].size', amount: -0.75, curve: -0.5, aux: 'macro2', bypass: 1,
  });

  // Console assignModRoute pattern: modulate with unbypass + minAmount unbypasses without clobbering existing depth
  const rUnb = applyDirect(s, [{ op: 'modulate', source: 'lfo2', target: 'fx.main[0].size', amount: 0.45, minAmount: 0.05, unbypass: true }]);
  assert.equal(rUnb.kind, 'applied');
  assert.equal(rUnb.structural, true);
  assert.equal(s.patch.matrix[0].bypass, 0);
  assert.equal(s.patch.matrix[0].amount, -0.75);

  // Live drag of matrix amount with history:false + commit with beforeSnapshot pushes exactly 1 undo step
  const beforeDrag = JSON.stringify(s.patch);
  const histBeforeDrag = s.history.length;
  const f1 = applyConsoleEdit(s, 'matrix[0].amount', -0.5, { history: false });
  assert.equal(f1.structural, true);
  const f2 = applyConsoleEdit(s, 'matrix[0].amount', 0.35, { history: false });
  assert.equal(f2.structural, true);
  assert.equal(s.history.length, histBeforeDrag);
  const commitDrag = applyConsoleEdit(s, 'matrix[0].amount', 0.35, { beforeSnapshot: beforeDrag });
  assert.equal(commitDrag.kind, 'applied');
  assert.equal(commitDrag.structural, true);
  assert.equal(s.history.length, histBeforeDrag + 1);
  assert.equal(s.patch.matrix[0].amount, 0.35);

  // Undo drag restores -0.75 in one step; redo brings back 0.35
  undo(s);
  assert.equal(s.patch.matrix[0].amount, -0.75);
  redo(s);
  assert.equal(s.patch.matrix[0].amount, 0.35);

  // removeRow by source+target, removeRow by index, and remove target:'matrix[0]'
  const rRmByPair = applyDirect(s, [{ op: 'removeRow', source: 'macro1', target: 'fx.main[0].mix' }]);
  assert.equal(rRmByPair.kind, 'applied');
  assert.equal(rRmByPair.structural, true);
  assert.equal(s.patch.matrix.length, 1);

  const rRmByTarget = applyDirect(s, [{ op: 'remove', target: 'matrix[0]' }]);
  assert.equal(rRmByTarget.kind, 'applied');
  assert.equal(rRmByTarget.structural, true);
  assert.equal(s.patch.matrix.length, 0);

  // Undo brings row back, then removeRow by index removes it again
  undo(s);
  assert.equal(s.patch.matrix.length, 1);
  const rRmByIdx = applyDirect(s, [{ op: 'removeRow', index: 0 }]);
  assert.equal(rRmByIdx.kind, 'applied');
  assert.equal(s.patch.matrix.length, 0);
  undo(s);
  assert.equal(s.patch.matrix.length, 1);
  redo(s);
  assert.equal(s.patch.matrix.length, 0);

  // MAX_ROWS (32) limit enforced on addRow and modulate
  const sCap = newSession();
  for (let i = 0; i < MAX_ROWS; i++) {
    const r = applyDirect(sCap, [{ op: 'addRow', source: 'lfo1', target: 'filter1.cutoff', amount: 0.1 }]);
    assert.equal(r.kind, 'applied');
  }
  assert.equal(sCap.patch.matrix.length, MAX_ROWS);
  const overAdd = applyDirect(sCap, [{ op: 'addRow', source: 'lfo2', target: 'oscA.level', amount: 0.2 }]);
  assert.equal(overAdd.kind, 'nothing');
  assert.match(overAdd.rejected[0].reason, new RegExp(`${MAX_ROWS}`));

  const overMod = applyDirect(sCap, [{ op: 'modulate', source: 'lfo2', target: 'oscA.level', amount: 0.2 }]);
  assert.equal(overMod.kind, 'nothing');
  assert.match(overMod.rejected[0].reason, new RegExp(`${MAX_ROWS}`));

  // Updating an EXISTING row at MAX_ROWS via modulate still succeeds
  const updAtCap = applyDirect(sCap, [{ op: 'modulate', source: 'lfo1', target: 'filter1.cutoff', amount: 0.8 }]);
  assert.equal(updAtCap.kind, 'applied');
  assert.equal(sCap.patch.matrix.length, MAX_ROWS);
  assert.equal(sCap.patch.matrix[0].amount, 0.8);
});

test('Multi-op atomic console batches: mixed scalar + structural, rollback on refusal, stale fx write filtering, and undo/redo', () => {
  const s = newSession();

  // 1. Multi-op scalar preset (Analog Profile) -> 1 undo step, structural: false
  const rPreset = applyDirect(s, [
    { op: 'set', target: 'analog.drift', value: 0.42 },
    { op: 'set', target: 'analog.warmth', value: 0.62 },
    { op: 'set', target: 'analog.envCurve', value: 0.85 },
  ], 'Analog profile: Vintage 70s');
  assert.equal(rPreset.kind, 'applied');
  assert.equal(rPreset.structural, false);
  assert.equal(rPreset.resync, false);
  assert.equal(s.history.length, 1);
  assert.equal(rPreset.writes.length, 3);
  const encPreset = codec.encodeSessionResult(s.patch, rPreset, { rampMs: 40 });
  assert.equal(encPreset.rack, null);
  assert.equal(encPreset.writes.length, 3);
  assert.ok(encPreset.writes.every((w) => w.rampMs === 40));

  // 2. Mixed scalar + structural batch -> 1 undo step, structural: true, codec emits both static write and rack
  const rMixed = applyDirect(s, [
    { op: 'set', target: 'filter1.cutoff', value: 1100 },
    { op: 'insert', module: 'reverb', bus: 'main', with: { mix: 0.4 } },
    { op: 'modulate', source: 'macro1', target: 'fx.main[0].mix', amount: 0.5 },
  ], { label: 'Space setup' });
  assert.equal(rMixed.kind, 'applied');
  assert.equal(rMixed.structural, true);
  assert.equal(rMixed.resync, false);
  assert.equal(s.history.length, 2);
  assert.equal(s.patch.filter1.cutoff, 1100);
  assert.equal(s.patch.fx.main.length, 1);
  assert.equal(s.patch.matrix.length, 1);

  const encMixed = codec.encodeSessionResult(s.patch, rMixed);
  assert.equal(encMixed.writes.length, 1);
  assert.equal(encMixed.writes[0].index, codec.paramIndex('filter1.cutoff'));
  assert.ok(encMixed.rack !== null);
  assert.equal(encMixed.rack.slots.length, 1);
  assert.equal(encMixed.rack.rows[0].target, codec.targetIndex(s.patch, 'fx.main[0].mix'));

  // 3. Atomic rollback: if ANY op in a multi-op batch is rejected, patch & history are untouched
  const beforeFail = JSON.stringify(s.patch);
  const histBeforeFail = s.history.length;
  const rFail = applyDirect(s, [
    { op: 'insert', module: 'distortion', bus: 'main' },
    { op: 'modulate', source: 'env2', target: 'fx.main[1].drive', amount: 0.5 }, // per-voice mismatch
  ], { label: 'Bad batch' });
  assert.equal(rFail.kind, 'nothing');
  assert.equal(rFail.accepted.length, 0);
  assert.equal(rFail.rejected.length, 1);
  assert.equal(rFail.structural, false);
  assert.equal(JSON.stringify(s.patch), beforeFail);
  assert.equal(s.history.length, histBeforeFail);

  // 4. Stale fx.* write before a later moveSlot in the same batch is filtered from writes while rack carries it
  applyDirect(s, [{ op: 'insert', module: 'distortion', bus: 'main' }]);
  // Now main is [0: reverb, 1: distortion]
  const rReorderWithEdit = applyDirect(s, [
    { op: 'set', target: 'fx.main[1].drive', value: 0.9 },
    { op: 'moveSlot', bus: 'main', from: 1, to: 0 },
  ]);
  assert.equal(rReorderWithEdit.kind, 'applied');
  assert.equal(rReorderWithEdit.structural, true);
  assert.equal(rReorderWithEdit.writes.some((w) => w.id === 'fx.main[1].drive'), false);
  assert.equal(s.patch.fx.main[0].type, 'distortion');
  assert.equal(s.patch.fx.main[0].params.drive, 0.9);
  const driveIdx = Object.keys(schema.templates.distortion.params).indexOf('drive');
  const encReordered = codec.encodeSessionResult(s.patch, rReorderWithEdit);
  assert.equal(encReordered.rack.slots[0].p[driveIdx], 0.9);

  // 5. Undo / redo & session export/import preserve both history and future
  const snapBeforeUndo = JSON.stringify(s.patch);
  const u = undo(s);
  assert.equal(u.kind, 'undo');
  assert.equal(u.resync, true);
  assert.equal(s.patch.fx.main[0].type, 'reverb');
  assert.equal(s.future.length, 1);

  const exported = exportSession(s);
  const sRestored = newSession();
  assert.equal(importSession(sRestored, exported), true);
  assert.equal(sRestored.future.length, 1);
  const rd = redo(sRestored);
  assert.equal(rd.kind, 'redo');
  assert.equal(rd.resync, true);
  assert.equal(JSON.stringify(sRestored.patch), snapBeforeUndo);

  // New edit clears future redo stack
  undo(sRestored);
  assert.equal(sRestored.future.length, 1);
  applyConsoleEdit(sRestored, 'oscA.level', 0.5);
  assert.equal(sRestored.future.length, 0);
  const noRedo = redo(sRestored);
  assert.equal(noRedo.resync, false);
  assert.equal(noRedo.echo, 'Nothing to redo');
});
