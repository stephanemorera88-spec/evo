import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ENGINE_BUSES,
  MAX_SLOTS,
  MAX_ROWS,
  maxSlotParams,
  fxTypes,
  paramIndex,
  flatSlotIndex,
  targetIndex,
  engineValue,
  ensurePatchShape,
  writeFor,
  allWrites,
  engineRack,
  engineStatics,
  encodeResync,
  encodeSessionResult,
  formatSpecLines,
  createEngineCodec,
} from '../../lang/engine-codec.mjs';
import * as validate from '../../lang/validate.mjs';
import { createSession, say, applyDirect } from '../../lang/session.mjs';
import { initFreshPatch } from '../../lang/fresh.mjs';

const schema = JSON.parse(
  readFileSync(new URL('../../lang/schema/params.json', import.meta.url), 'utf8'),
);
const codec = createEngineCodec(schema);

function makeSlot(type, overrides = {}) {
  const tpl = schema.templates[type];
  const params = Object.fromEntries(Object.entries(tpl.params).map(([k, d]) => [k, d.def]));
  return { type, params: { ...params, ...overrides } };
}

test('constants, schema metadata, and validate.mjs backward-compatible re-exports', () => {
  assert.deepEqual(ENGINE_BUSES, ['main', 'bus1', 'bus2']);
  assert.equal(MAX_SLOTS, 24);
  assert.equal(MAX_ROWS, 32);

  const expectedTypes = Object.keys(schema.templates).filter((k) => schema.templates[k].kind !== 'matrix');
  const expectedMax = Math.max(...expectedTypes.map((k) => Object.keys(schema.templates[k].params).length));
  assert.deepEqual(codec.fxTypes, expectedTypes);
  assert.deepEqual(fxTypes(schema), expectedTypes);
  assert.equal(codec.MAX_SLOT_PARAMS, expectedMax);
  assert.equal(maxSlotParams(schema), expectedMax);
  assert.equal(codec.numParams, schema.params.length);

  // Backward-compatible re-exports from lang/validate.mjs
  assert.equal(validate.ENGINE_BUSES, ENGINE_BUSES);
  assert.equal(validate.MAX_SLOTS, MAX_SLOTS);
  assert.equal(validate.MAX_ROWS, MAX_ROWS);
  assert.equal(validate.engineValue, engineValue);
  assert.equal(validate.engineRack, engineRack);
  assert.equal(validate.engineStatics, engineStatics);
  assert.equal(validate.targetIndex, targetIndex);
});

test('engineValue strictly encodes floats, ints, bools, enums, catalogs, and rejects invalid inputs', () => {
  const byId = (id) => schema.params.find((q) => q.id === id);

  // Float
  const levelDef = byId('oscA.level');
  assert.equal(codec.engineValue(levelDef, 0), 0);
  assert.equal(codec.engineValue(levelDef, 0.75), 0.75);
  assert.equal(codec.engineValue(levelDef, 1), 1);
  assert.equal(codec.engineValue(levelDef, -0.1), null);
  assert.equal(codec.engineValue(levelDef, 1.5), null);
  assert.equal(codec.engineValue(levelDef, Number.NaN), null);
  assert.equal(codec.engineValue(levelDef, Number.POSITIVE_INFINITY), null);
  assert.equal(codec.engineValue(levelDef, '0.5'), null);

  // Int
  const semiDef = byId('oscA.semi');
  assert.equal(codec.engineValue(semiDef, 7), 7);
  assert.equal(codec.engineValue(semiDef, 6.6), 7);
  assert.equal(codec.engineValue(semiDef, -13), null);

  // Bool
  const onDef = byId('filter1.on');
  for (const truthy of [true, 1, '1', 'true', 'on']) assert.equal(codec.engineValue(onDef, truthy), 1);
  for (const falsy of [false, 0, '0', 'false', 'off']) assert.equal(codec.engineValue(onDef, falsy), 0);
  for (const bad of ['yes', 'maybe', 2, null, undefined]) assert.equal(codec.engineValue(onDef, bad), null);

  // Enum
  const routeDef = byId('oscA.route');
  assert.equal(codec.engineValue(routeDef, 'filter1'), routeDef.enum.indexOf('filter1'));
  assert.equal(codec.engineValue(routeDef, 'nonexistent'), null);

  // Catalog
  const f1TypeDef = byId('filter1.type');
  assert.equal(
    codec.engineValue(f1TypeDef, 'ladder'),
    schema.catalogs.filterTypes.findIndex((c) => c.id === 'ladder'),
  );
  assert.equal(codec.engineValue(f1TypeDef, 'bogus_filter'), null);

  // String & null def
  assert.equal(codec.engineValue(byId('macro1.name'), 'Warmth'), null);
  assert.equal(codec.engineValue(null, 1), null);
});

test('static parameter indices, writeFor, and engineStatics', () => {
  const patch = validate.defaultPatch(schema);
  const cutoffIdx = schema.params.findIndex((q) => q.id === 'filter1.cutoff');
  assert.equal(codec.paramIndex('filter1.cutoff'), cutoffIdx);
  assert.equal(paramIndex(schema, 'filter1.cutoff'), cutoffIdx);
  assert.equal(codec.targetIndex(patch, 'filter1.cutoff'), cutoffIdx);
  assert.equal(codec.paramIndex('no.such.param'), -1);

  assert.deepEqual(codec.writeFor(patch, 'filter1.cutoff', 1200, 40), {
    index: cutoffIdx,
    value: 1200,
    rampMs: 40,
  });

  // Strings and matrix paths return null without calling onRefused
  const refused = [];
  assert.equal(codec.writeFor(patch, 'macro1.name', 'Shimmer', 20, (id, v) => refused.push([id, v])), null);
  assert.equal(codec.writeFor(patch, 'matrix[0].amount', 0.5, 20, (id, v) => refused.push([id, v])), null);
  assert.equal(codec.targetIndex(patch, 'matrix[0].amount'), -1);
  assert.equal(refused.length, 0);

  // Refused value notifies callback and returns null
  assert.equal(codec.writeFor(patch, 'oscA.level', 99, 20, (id, v, ctx) => refused.push([id, v, ctx])), null);
  assert.deepEqual(refused, [['oscA.level', 99, 'write']]);

  // engineStatics excludes string params and refused params
  patch.oscA.level = 999;
  const staticRefused = [];
  const statics = codec.engineStatics(patch, (id, v, ctx) => staticRefused.push([id, v, ctx]));
  assert.deepEqual(staticRefused, [['oscA.level', 999, 'static']]);
  const stringCount = schema.params.filter((q) => q.type === 'string').length;
  assert.equal(statics.length, schema.params.length - stringCount - 1);
  assert.equal(statics.some(([i]) => i === codec.paramIndex('macro1.name')), false);
});

test('flat slot indexing and writes across main, bus1, and bus2 plus MAX_SLOTS cap', () => {
  const patch = validate.defaultPatch(schema);
  patch.fx.main.push(makeSlot('distortion', { drive: 0.5 }), makeSlot('eq', { g1: 3 }));
  patch.fx.bus1.push(makeSlot('chorus', { mix: 0.4 }), makeSlot('delay', { feedback: 0.3 }));
  patch.fx.bus2.push(makeSlot('reverb', { mix: 0.6 }));

  // Flat indices follow ENGINE_BUSES order: main (0, 1), bus1 (2, 3), bus2 (4)
  assert.equal(flatSlotIndex(patch, 'main', 0), 0);
  assert.equal(flatSlotIndex(patch, 'main', 1), 1);
  assert.equal(flatSlotIndex(patch, 'bus1', 0), 2);
  assert.equal(flatSlotIndex(patch, 'bus1', 1), 3);
  assert.equal(flatSlotIndex(patch, 'bus2', 0), 4);
  assert.equal(flatSlotIndex(patch, 'bus2', 1), -1);
  assert.equal(flatSlotIndex(patch, 'main', -1), -1);
  assert.equal(flatSlotIndex(patch, 'bus9', 0), -1);

  const chorusMixOffset = Object.keys(schema.templates.chorus.params).indexOf('mix');
  const delayFbOffset = Object.keys(schema.templates.delay.params).indexOf('feedback');
  const reverbMixOffset = Object.keys(schema.templates.reverb.params).indexOf('mix');

  const expectedBus1Chorus = schema.params.length + 2 * codec.MAX_SLOT_PARAMS + chorusMixOffset;
  const expectedBus1Delay = schema.params.length + 3 * codec.MAX_SLOT_PARAMS + delayFbOffset;
  const expectedBus2Reverb = schema.params.length + 4 * codec.MAX_SLOT_PARAMS + reverbMixOffset;

  assert.equal(codec.targetIndex(patch, 'fx.bus1[0].mix'), expectedBus1Chorus);
  assert.equal(codec.targetIndex(patch, 'fx.bus1[1].feedback'), expectedBus1Delay);
  assert.equal(codec.targetIndex(patch, 'fx.bus2[0].mix'), expectedBus2Reverb);
  assert.equal(codec.targetIndex(patch, 'fx.bus2[0].noSuchParam'), -1);

  assert.deepEqual(codec.writeFor(patch, 'fx.bus1[0].mix', 0.7, 25), {
    index: expectedBus1Chorus,
    value: 0.7,
    rampMs: 25,
  });
  assert.deepEqual(codec.writeFor(patch, 'fx.bus2[0].mix', 0.25, 60), {
    index: expectedBus2Reverb,
    value: 0.25,
    rampMs: 60,
  });

  // Rack slots record bus indices 0, 1, 2
  const rack = codec.engineRack(patch);
  assert.deepEqual(rack.slots.map((s) => s.bus), [0, 0, 1, 1, 2]);

  // Slots beyond MAX_SLOTS are truncated in engineRack and rejected by targetIndex/writeFor
  const fullPatch = validate.defaultPatch(schema);
  for (let i = 0; i < MAX_SLOTS; i++) fullPatch.fx.main.push(makeSlot('reverb'));
  fullPatch.fx.bus1.push(makeSlot('distortion'));
  assert.equal(flatSlotIndex(fullPatch, 'bus1', 0), MAX_SLOTS);
  assert.equal(codec.targetIndex(fullPatch, 'fx.bus1[0].drive'), -1);
  assert.equal(codec.writeFor(fullPatch, 'fx.bus1[0].drive', 0.5, 10), null);
  assert.equal(codec.engineRack(fullPatch).slots.length, MAX_SLOTS);
});

test('engineRack encodes matrix rows across buses, aux sources, defaults on refusal, and MAX_ROWS cap', () => {
  const patch = validate.defaultPatch(schema);
  patch.fx.main.push(makeSlot('distortion', { drive: 999 })); // invalid drive -> refused, default sent
  patch.fx.bus2.push(makeSlot('reverb', { mix: 0.4 }));
  patch.matrix.push(
    { source: 'lfo1', target: 'filter1.cutoff', amount: 0.5, curve: 0.2, aux: 'macro1', bypass: 0 },
    { source: 'macro2', target: 'fx.bus2[0].mix', amount: -0.35, curve: 0, aux: 'none', bypass: 1 },
  );

  const refused = [];
  const rack = codec.engineRack(patch, (label, v, ctx) => refused.push([label, v, ctx]));
  assert.deepEqual(refused, [['distortion.drive', 999, 'rack']]);

  const driveKeyIdx = Object.keys(schema.templates.distortion.params).indexOf('drive');
  assert.equal(rack.slots[0].p[driveKeyIdx], schema.templates.distortion.params.drive.def);

  const mods = schema.catalogs.modSources;
  assert.deepEqual(rack.rows[0], {
    source: mods.indexOf('lfo1'),
    target: codec.targetIndex(patch, 'filter1.cutoff'),
    amount: 0.5,
    curve: 0.2,
    aux: mods.indexOf('macro1') + 1,
    bypass: false,
  });
  assert.deepEqual(rack.rows[1], {
    source: mods.indexOf('macro2'),
    target: codec.targetIndex(patch, 'fx.bus2[0].mix'),
    amount: -0.35,
    curve: 0,
    aux: 0,
    bypass: true,
  });

  // MAX_ROWS cap
  for (let i = 0; i < MAX_ROWS + 5; i++) {
    patch.matrix.push({ source: 'lfo1', target: 'oscA.level', amount: 0.1, curve: 0, aux: 'none', bypass: 0 });
  }
  assert.equal(codec.engineRack(patch).rows.length, MAX_ROWS);
});

test('ensurePatchShape fills missing buses, matrix, defaults, and repairs non-numeric floats', () => {
  const broken = {
    oscA: { level: 0.42 },
    analog: { drift: 'bad', warmth: Number.NaN },
    fx: { main: [makeSlot('reverb')] },
  };
  const shaped = codec.ensurePatchShape(broken);
  assert.equal(shaped, broken);
  assert.equal(shaped.oscA.level, 0.42);
  assert.equal(shaped.analog.drift, 0.15);
  assert.equal(shaped.analog.warmth, 0.25);
  assert.equal(shaped.analog.envCurve, 0.5);
  assert.equal(shaped.fx.main.length, 1);
  assert.deepEqual(shaped.fx.bus1, []);
  assert.deepEqual(shaped.fx.bus2, []);
  assert.deepEqual(shaped.matrix, []);
  assert.equal(shaped.filter1.cutoff, schema.params.find((q) => q.id === 'filter1.cutoff').def);
});

test('encodeSessionResult handles static writes, structural edits, resync, rampMs, and no-ops', () => {
  const session = createSession(schema, { tempo: 120, init: (p) => initFreshPatch(p, schema) });

  // 1. Static parameter edit -> incremental writes only, rack === null
  const rStatic = say(session, 'attack to 50 ms');
  assert.equal(rStatic.resync, false);
  assert.equal(rStatic.structural, false);
  const pStatic = codec.encodeSessionResult(session.patch, rStatic);
  assert.equal(pStatic.rack, null);
  assert.deepEqual(pStatic.writes, [
    { index: codec.paramIndex('env1.attack'), value: 50, rampMs: 180 },
  ]);

  // 2. Structural edit (insert rack module) -> rack included
  const rInsert = say(session, 'add a delay on bus 1');
  assert.equal(rInsert.structural, true);
  assert.equal(rInsert.resync, false);
  const pInsert = codec.encodeSessionResult(session.patch, rInsert);
  assert.ok(pInsert.rack !== null);
  assert.ok(pInsert.rack.slots.some((s) => s.bus === 1 && s.type === codec.fxTypes.indexOf('delay')));

  // 3. Direct gesture with explicit rampMs override
  const rDirect = applyDirect(session, [{ op: 'set', target: 'oscA.level', value: 0.5 }]);
  const pDirect = codec.encodeSessionResult(session.patch, rDirect, { rampMs: 40 });
  assert.equal(pDirect.rack, null);
  assert.deepEqual(pDirect.writes, [
    { index: codec.paramIndex('oscA.level'), value: 0.5, rampMs: 40 },
  ]);

  // 4. Tier-2 result.rampMs takes precedence over default opts.rampMs
  const pTier2 = codec.encodeSessionResult(session.patch, { ...rDirect, rampMs: 320 }, { rampMs: 40 });
  assert.equal(pTier2.writes[0].rampMs, 320);

  // 5. Resync (undo) -> full allWrites (at default 120 ms) + full rack
  const rUndo = say(session, 'undo');
  assert.equal(rUndo.resync, true);
  const pUndo = codec.encodeSessionResult(session.patch, rUndo);
  assert.ok(pUndo.rack !== null);
  assert.equal(pUndo.writes.length, allWrites(schema, session.patch, 120).length);
  assert.ok(pUndo.writes.every((w) => w.rampMs === 120));
  assert.deepEqual(
    codec.encodeSessionResult(session.patch, rUndo, { resyncRampMs: 0 }),
    encodeResync(schema, session.patch, 0),
  );

  // 6. String-only edit (macro rename) -> empty writes, rack === null, no refusal
  const refused = [];
  const rRename = say(session, 'name macro 1 Glow');
  const pRename = codec.encodeSessionResult(session.patch, rRename, {
    onRefused: (id, v) => refused.push([id, v]),
  });
  assert.deepEqual(pRename, { writes: [], rack: null });
  assert.equal(refused.length, 0);

  // 7. Ask / no-op / null result -> empty writes, rack === null
  const rAsk = say(session, 'pitch it up');
  assert.equal(rAsk.kind, 'ask');
  assert.deepEqual(codec.encodeSessionResult(session.patch, rAsk), { writes: [], rack: null });
  assert.deepEqual(codec.encodeSessionResult(session.patch, null), { writes: [], rack: null });
});

test('formatSpecLines produces exact S / K / R wire lines and enforces strict checks', () => {
  const patch = validate.defaultPatch(schema);
  patch.fx.main.push(makeSlot('distortion', { drive: 0.4 }));
  patch.fx.bus1.push(makeSlot('reverb', { mix: 0.35 }));
  patch.matrix.push({
    source: 'macro1',
    target: 'fx.bus1[0].mix',
    amount: 0.5,
    curve: 0,
    aux: 'none',
    bypass: 0,
  });

  const lines = codec.formatSpecLines(patch, { label: 'smoke' });
  const sLines = lines.filter((l) => l.startsWith('S '));
  const kLines = lines.filter((l) => l.startsWith('K '));
  const rLines = lines.filter((l) => l.startsWith('R '));

  const statics = codec.engineStatics(patch);
  const rack = codec.engineRack(patch);
  assert.equal(lines.length, sLines.length + kLines.length + rLines.length);
  assert.equal(sLines.length, statics.length);
  assert.equal(kLines.length, 2);
  assert.equal(rLines.length, 1);

  assert.equal(sLines[0], `S ${statics[0][0]} ${statics[0][1]}`);
  assert.equal(
    kLines[1],
    `K ${rack.slots[1].type} 1 ${rack.slots[1].band} ${rack.slots[1].p.length} ${rack.slots[1].p.join(' ')}`,
  );
  assert.equal(
    rLines[0],
    `R ${rack.rows[0].source} ${rack.rows[0].target} 0.5 0 0 0`,
  );

  // Refused static value throws with label
  const badStatic = validate.defaultPatch(schema);
  badStatic.oscA.level = 5;
  assert.throws(() => formatSpecLines(schema, badStatic, { label: 'bad-case' }), /bad-case: engine refuses oscA\.level = 5/);

  // Unresolved matrix target throws by default, allowed with allowUnresolvedTargets
  const badRow = validate.defaultPatch(schema);
  badRow.matrix.push({ source: 'lfo1', target: 'fx.main[9].mix', amount: 0.2, curve: 0, aux: 'none', bypass: 0 });
  assert.throws(() => codec.formatSpecLines(badRow, { label: 'orphan' }), /orphan: matrix row 0 has no engine target/);
  const relaxed = codec.formatSpecLines(badRow, { label: 'orphan', allowUnresolvedTargets: true });
  assert.ok(relaxed.some((l) => l.startsWith('R ') && l.includes(' -1 ')));
});

test('createEngineCodec is fully parameterized by any schema without hardcoded constants', () => {
  const miniSchema = {
    params: [
      { id: 'gain', type: 'float', min: 0, max: 1, def: 0.5 },
      { id: 'mode', type: 'enum', enum: ['clean', 'warm'], def: 'clean' },
    ],
    catalogs: { modSources: ['lfo1', 'macro1'] },
    templates: {
      clipper: {
        kind: 'fx',
        params: {
          drive: { type: 'float', min: 0, max: 1, def: 0.2 },
          tone: { type: 'float', min: 0, max: 1, def: 0.5 },
          mix: { type: 'float', min: 0, max: 1, def: 1 },
        },
      },
      matrixRow: { kind: 'matrix', params: {} },
    },
  };
  const mini = createEngineCodec(miniSchema);
  assert.equal(mini.numParams, 2);
  assert.equal(mini.MAX_SLOT_PARAMS, 3);
  assert.deepEqual(mini.fxTypes, ['clipper']);

  const p = mini.ensurePatchShape({ fx: { bus2: [{ type: 'clipper', params: { drive: 0.8, tone: 0.5, mix: 1 } }] } });
  assert.equal(mini.targetIndex(p, 'fx.bus2[0].tone'), 2 + 0 * 3 + 1);
  assert.deepEqual(mini.writeFor(p, 'mode', 'warm', 15), { index: 1, value: 1, rampMs: 15 });

  // Empty templates schema yields MAX_SLOT_PARAMS === 0 (never -Infinity)
  const emptyFx = createEngineCodec({ params: [], catalogs: { modSources: [] }, templates: {} });
  assert.equal(emptyFx.MAX_SLOT_PARAMS, 0);
});

test('unresolved matrix rows cannot block subsequent structural edits', () => {
  const patch = validate.defaultPatch(schema);
  patch.matrix.push(
    { source: 'lfo1', target: 'fx.main[9].mix', amount: 0.2 },
    { source: 'macro2', target: 'oscA.level', amount: 0.4 },
  );
  const valid = paramIndex(schema, 'oscA.level');
  for (const payload of [encodeResync(schema, patch), encodeSessionResult(schema, patch, { structural: true })]) {
    assert.deepEqual(payload.rack.rows.map(row => row.target), [valid]);
  }
  assert.equal(patch.matrix.length, 2);
});
