import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  builtCapabilities,
  schemaDigest,
  patchDigest,
  buildPrompt,
  opsSchema,
  normalizeModelOps,
} from '../../lang/tier2-prompt.mjs';
import {
  schemaDigest as reExportedSchemaDigest,
  patchDigest as reExportedPatchDigest,
  buildPrompt as reExportedBuildPrompt,
  opsSchema as reExportedOpsSchema,
  askModel,
  createGeminiAdapter,
} from '../../lang/tier2-gemini.mjs';
import { defaultPatch, getPath } from '../../lang/validate.mjs';
import { createSession, sayAsync } from '../../lang/session.mjs';

const REPO = new URL('../../', import.meta.url);
const schema = JSON.parse(readFileSync(new URL('lang/schema/params.json', REPO), 'utf8'));

// Minimal JSON Schema validator for the subset emitted by opsSchema (type, enum, required, bounds, items, properties).
function validateAgainstJsonSchema(value, node, path = '$') {
  const errors = [];
  if (!node || typeof node !== 'object') return errors;

  if (node.type) {
    const ok = node.type === 'object' ? (value !== null && typeof value === 'object' && !Array.isArray(value))
      : node.type === 'array' ? Array.isArray(value)
        : node.type === 'integer' ? (typeof value === 'number' && Number.isInteger(value))
          : node.type === 'number' ? (typeof value === 'number' && Number.isFinite(value))
            : typeof value === node.type;
    if (!ok) {
      errors.push(`${path}: expected ${node.type}, got ${Array.isArray(value) ? 'array' : typeof value}`);
      return errors;
    }
  }

  if (Array.isArray(node.enum) && !node.enum.includes(value)) {
    errors.push(`${path}: value ${JSON.stringify(value)} not in enum [${node.enum.join(', ')}]`);
  }

  if (typeof value === 'number') {
    if (node.minimum !== undefined && value < node.minimum) errors.push(`${path}: ${value} < minimum ${node.minimum}`);
    if (node.maximum !== undefined && value > node.maximum) errors.push(`${path}: ${value} > maximum ${node.maximum}`);
  }

  if (Array.isArray(value)) {
    if (node.minItems !== undefined && value.length < node.minItems) errors.push(`${path}: length ${value.length} < minItems ${node.minItems}`);
    if (node.maxItems !== undefined && value.length > node.maxItems) errors.push(`${path}: length ${value.length} > maxItems ${node.maxItems}`);
    if (node.items) {
      value.forEach((el, i) => errors.push(...validateAgainstJsonSchema(el, node.items, `${path}[${i}]`)));
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const req of node.required ?? []) {
      if (!(req in value)) errors.push(`${path}: missing required property "${req}"`);
    }
    if (node.properties) {
      for (const [k, v] of Object.entries(value)) {
        if (!(k in node.properties)) {
          errors.push(`${path}.${k}: unexpected property not declared in opsSchema`);
        } else {
          errors.push(...validateAgainstJsonSchema(v, node.properties[k], `${path}.${k}`));
        }
      }
    }
  }
  return errors;
}

function mockGeminiResponse(payload, { status = 200, modelVersion = 'gemini-test-model', usageMetadata = { totalTokenCount: 42 } } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      if (typeof payload === 'string') return payload;
      return JSON.stringify({
        modelVersion,
        usageMetadata,
        candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
      });
    },
  };
}

test('tier2-gemini re-exports prompt and schema helpers for backward compatibility', () => {
  assert.equal(reExportedSchemaDigest, schemaDigest);
  assert.equal(reExportedPatchDigest, patchDigest);
  assert.equal(reExportedBuildPrompt, buildPrompt);
  assert.equal(reExportedOpsSchema, opsSchema);
});

test('opsSchema accepts every built bus, rack module, modulation source, and validator op advertised by schemaDigest', () => {
  const digest = schemaDigest(schema);
  const jsonSchema = opsSchema(schema);
  const opProps = jsonSchema.properties.ops.items.properties;

  // 1. Built buses advertised in digest match opsSchema bus enum (main, bus1, bus2).
  const busLine = /^## rack modules \(insert on ([^;]+);/m.exec(digest);
  assert.ok(busLine, 'schemaDigest must advertise rack module buses');
  const digestBuses = busLine[1].split('|');
  assert.deepEqual(digestBuses, ['main', 'bus1', 'bus2']);
  assert.deepEqual(opProps.bus.enum, digestBuses);
  for (const bus of digestBuses) {
    const errs = validateAgainstJsonSchema(
      { ops: [{ op: 'insert', module: 'reverb', bus }], say: `Added reverb on ${bus}` },
      jsonSchema,
    );
    assert.deepEqual(errs, [], `expected bus "${bus}" to validate against opsSchema`);
  }

  // 2. Every built rack module listed in schemaDigest is accepted by opsSchema.
  const rackSection = digest.slice(digest.indexOf('## rack modules'), digest.indexOf('## modulation sources:'));
  const digestModules = rackSection
    .split('\n')
    .slice(1)
    .filter(Boolean)
    .map((line) => line.split(':')[0].trim());
  assert.equal(digestModules.length, 16, 'expected all 16 built rack modules in digest');
  assert.deepEqual(opProps.module.enum, digestModules);
  for (const mod of digestModules) {
    const errs = validateAgainstJsonSchema(
      { ops: [{ op: 'insert', module: mod, bus: 'bus1' }], say: `Added ${mod}` },
      jsonSchema,
    );
    assert.deepEqual(errs, [], `expected rack module "${mod}" to validate against opsSchema`);
  }

  // 3. Every built modulation source listed in schemaDigest is accepted by opsSchema (both modulate and macro aux).
  const modLine = /^## modulation sources: (.+)$/m.exec(digest);
  assert.ok(modLine, 'schemaDigest must advertise modulation sources');
  const digestModSources = modLine[1].split(',').map((s) => s.trim());
  assert.equal(digestModSources.length, 34, 'expected all 34 built modulation sources in digest');
  assert.deepEqual(opProps.source.enum, digestModSources);
  assert.deepEqual(opProps.rows.items.properties.source.enum, digestModSources);
  for (const source of digestModSources) {
    const errs = validateAgainstJsonSchema(
      { ops: [{ op: 'modulate', source, target: 'filter1.cutoff', amount: 0.4 }], say: `${source} to cutoff` },
      jsonSchema,
    );
    assert.deepEqual(errs, [], `expected mod source "${source}" to validate against opsSchema`);
  }

  // 4. All validator-supported op types are accepted, including macro, clearMacro, nameMacro, route, insert, remove.
  const expectedOps = [
    'set', 'nudge', 'enable', 'disable', 'insert', 'remove',
    'route', 'modulate', 'macro', 'clearMacro', 'nameMacro', 'move', 'undo',
  ];
  assert.deepEqual(opProps.op.enum, expectedOps);

  const sampleReply = {
    ops: [
      { op: 'set', target: 'oscC.wavetable', value: 'growl' },
      { op: 'nudge', target: 'filter1.cutoff', amount: -0.5, unit: 'octaves' },
      { op: 'enable', target: 'oscC', with: [{ key: 'level', value: '0.6' }] },
      { op: 'disable', target: 'sub' },
      { op: 'insert', module: 'convolve', bus: 'bus2', position: 'end', with: [{ key: 'ir', value: 'spring_tank' }] },
      { op: 'remove', module: 'convolve', bus: 'bus2' },
      { op: 'route', from: 'oscC', to: 'filter2' },
      { op: 'route', from: 'filter1', to: 'bus1' },
      { op: 'modulate', source: 'lfo10', target: 'analog.drift', amount: 0.25 },
      {
        op: 'macro',
        macro: 'macro3',
        also: false,
        label: 'Neuro Space',
        rows: [
          { target: 'filter1.cutoff', amount: 0.5 },
          { target: 'filter1.res', amount: 0.35, source: 'lfo5' },
        ],
      },
      { op: 'nameMacro', macro: 'macro3', name: 'Deep Morph' },
      { op: 'clearMacro', macro: 'macro4' },
    ],
    say: 'Exercised every built op type',
    ramp_ms: 250,
  };
  assert.deepEqual(validateAgainstJsonSchema(sampleReply, jsonSchema), []);

  // Also check move and undo ops independently (within maxItems 12).
  assert.deepEqual(
    validateAgainstJsonSchema(
      { ops: [{ op: 'move', name: 'more analog', strength: 1.2 }, { op: 'undo' }], say: 'Analog move then undo' },
      jsonSchema,
    ),
    [],
  );

  // Unbuilt Stage 3 units/modules must not leak into opsSchema.
  assert.equal(opProps.unit.enum.includes('grains'), false, 'unbuilt granular unit "grains" must not be in unit enum');
  assert.equal(/\bclip\b/.test(opProps.target.description), false, 'unbuilt module "clip" must not be listed in target description');
});

test('opsSchema dynamically reflects schema changes and maxStage filtering', () => {
  const stage1Schema = opsSchema(schema, { maxStage: 1 });
  const stage1Props = stage1Schema.properties.ops.items.properties;
  assert.equal(stage1Props.module.enum.includes('distortion'), true);
  assert.equal(stage1Props.module.enum.includes('convolve'), false, 'stage-2 convolve should be omitted at maxStage 1');
  assert.equal(stage1Props.source.enum.includes('lfo4'), true);
  assert.equal(stage1Props.source.enum.includes('lfo5'), false, 'stage-2 lfo5 should be omitted at maxStage 1');
  assert.equal(stage1Props.from.enum.includes('oscC'), false, 'stage-2 oscC should be omitted at maxStage 1');

  // Synthetic trimmed schema with only bus1 disabled and chorus unbuilt.
  const trimmed = structuredClone(schema);
  trimmed.busesBuilt = ['main', 'bus1'];
  trimmed.templates.chorus.implemented = false;
  const trimmedOps = opsSchema(trimmed);
  const trimmedProps = trimmedOps.properties.ops.items.properties;
  assert.deepEqual(trimmedProps.bus.enum, ['main', 'bus1']);
  assert.equal(trimmedProps.module.enum.includes('chorus'), false);
  assert.equal(trimmedProps.to.enum.includes('bus2'), false);
  assert.equal(builtCapabilities(trimmed).rackModules.includes('chorus'), false);
});

test('buildPrompt includes built capabilities and current patch context while excluding unbuilt Stage 2/3 items', () => {
  const patch = defaultPatch(schema);
  patch.oscC.on = 1;
  patch.filter1.on = 1;
  patch.filter1.cutoff = 650;
  patch.fx.bus1.push({ type: 'bode', params: { shift: 0.25, mix: 0.5 } });
  patch.matrix.push({ source: 'lfo1', target: 'filter1.cutoff', amount: 0.4, aux: 'macro4', bypass: 0 });

  const prompt = buildPrompt('make the midrange breathe with macro 2', {
    schema,
    patch,
    focus: { filter: 'filter1' },
    features: { brightness: 0.32, rms: 0.18 },
  });

  // Built capabilities are advertised.
  assert.match(prompt, /\boscC\.on\b/);
  assert.match(prompt, /\blfo10\b/);
  assert.match(prompt, /\bbus1\b/);
  assert.match(prompt, /\bbus2\b/);
  assert.match(prompt, /^bode:/m);
  assert.match(prompt, /^convolve:/m);
  assert.match(prompt, /^splitter_lh:/m);
  assert.match(prompt, /\banalog\.drift\b/);
  assert.match(prompt, /\bmacro1\.value\b/);
  assert.match(prompt, /macro, clearMacro, and nameMacro/);

  // Current patch context, focus, audio features, and sentence are included.
  assert.match(prompt, /oscC\.on=1/);
  assert.match(prompt, /filter1\.cutoff=650/);
  assert.match(prompt, /fx\.bus1\[0\]=bode\{shift:0\.25,mix:0\.5\}/);
  assert.match(prompt, /matrix\[0\]=lfo1->filter1\.cutoff 0\.4 \(aux:macro4\)/);
  assert.match(prompt, /Latest audio features:/);
  assert.match(prompt, /Focus \(last touched\):/);
  assert.match(prompt, /Sentence: "make the midrange breathe with macro 2"/);

  // Unbuilt Stage 2/3 items are NOT advertised.
  assert.doesNotMatch(prompt, /\bclip\.on\b/);
  assert.doesNotMatch(prompt, /\bclip\.slot\b/);
  assert.doesNotMatch(prompt, /\boscA\.mode\b/);
  assert.doesNotMatch(prompt, /\boscA\.tuningMode\b/);
  assert.doesNotMatch(prompt, /\bgranular\b/);
  assert.doesNotMatch(prompt, /\bspectral\b/);
  assert.doesNotMatch(prompt, /\bsample\.loopMode\b/);
  assert.doesNotMatch(prompt, /\bpz_svf\b/);
});

test('patchDigest supports both (patch, schema) and (schema, patch) argument orders', () => {
  const cleanPatch = defaultPatch(schema);
  assert.equal(patchDigest(cleanPatch, schema), '(all defaults)');
  assert.equal(patchDigest(schema, cleanPatch), '(all defaults)');

  cleanPatch.analog.warmth = 0.7;
  cleanPatch.fx.bus2.push({ type: 'chorus', params: { depth: 0.6, mix: 0.4 } });
  const a = patchDigest(cleanPatch, schema);
  const b = patchDigest(schema, cleanPatch);
  assert.equal(a, b);
  assert.match(a, /analog\.warmth=0\.7/);
  assert.match(a, /fx\.bus2\[0\]=chorus\{depth:0\.6,mix:0\.4\}/);
});

test('createGeminiAdapter sends dynamic opsSchema, normalizes ops, and flows cleanly through sayAsync', async () => {
  const requests = [];
  const mockFetch = async (url, init) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return mockGeminiResponse({
      ops: [
        { op: 'insert', module: 'chorus', bus: 'bus2', with: [{ key: 'depth', value: '0.6' }, { key: 'mix', value: '0.45' }] },
        { op: 'modulate', source: 'lfo10', target: 'analog.drift', amount: 0.2 },
        { op: 'macro', macro: 'macro2', label: 'Lush Chorus', rows: [{ target: 'fx.bus2[0].mix', amount: 0.4 }] },
        { op: 'nameMacro', macro: 'macro2', name: 'Lush' },
      ],
      say: 'Added chorus on bus 2, modulated drift with LFO 10, and mapped Macro 2 to chorus mix.',
      ramp_ms: 150,
    });
  };

  const adapter = createGeminiAdapter({ key: 'fake-unit-test-key', model: 'gemini-test', fetch: mockFetch });
  const session = createSession(schema, { tempo: 120, model: adapter });

  const result = await sayAsync(session, 'give it a lush drifting shimmer bus');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
  assert.equal(requests[0].headers['x-goog-api-key'], 'fake-unit-test-key');

  const sentSchema = requests[0].body.generationConfig.responseJsonSchema;
  assert.deepEqual(sentSchema, opsSchema(schema));
  assert.deepEqual(sentSchema.properties.ops.items.properties.bus.enum, ['main', 'bus1', 'bus2']);
  assert.equal(sentSchema.properties.ops.items.properties.op.enum.includes('macro'), true);

  assert.equal(result.rejected.length, 0, `unexpected rejections: ${JSON.stringify(result.rejected)}`);
  assert.equal(result.accepted.length, 4);
  assert.equal(session.patch.fx.bus2.length, 1);
  assert.equal(session.patch.fx.bus2[0].type, 'chorus');
  assert.equal(session.patch.fx.bus2[0].params.depth, 0.6);
  assert.equal(session.patch.fx.bus2[0].params.mix, 0.45);
  assert.ok(session.patch.matrix.some((r) => r.source === 'lfo10' && r.target === 'analog.drift' && r.amount === 0.2));
  assert.ok(session.patch.matrix.some((r) => r.source === 'macro2' && r.target === 'fx.bus2[0].mix' && r.amount === 0.4));
  assert.equal(getPath(session.patch, 'macro2.name'), 'Lush');
  assert.equal(result.rampMs, 150);
});

test('createGeminiAdapter falls back from responseJsonSchema to responseSchema on HTTP 400', async () => {
  const configsSeen = [];
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    configsSeen.push(Object.keys(body.generationConfig));
    if (configsSeen.length === 1) {
      return mockGeminiResponse('Unknown name "responseJsonSchema"', { status: 400 });
    }
    return mockGeminiResponse({
      ops: [{ op: 'set', target: 'analog.warmth', value: '0.6' }],
      say: 'Warmed up the analog stage',
    });
  };

  const adapter = createGeminiAdapter({ key: 'fake-unit-test-key', fetch: mockFetch });
  const r = await adapter('warmer analog console', { schema, patch: defaultPatch(schema) });
  assert.equal(r.error, undefined);
  assert.equal(configsSeen.length, 2);
  assert.equal(configsSeen[0].includes('responseJsonSchema'), true);
  assert.equal(configsSeen[1].includes('responseSchema'), true);
  assert.equal(r.config, 'responseSchema');
  assert.equal(r.ops.length, 1);
  assert.equal(r.ops[0].target, 'analog.warmth');
});

test('createGeminiAdapter handles missing key, HTTP errors, network errors, and malformed JSON cleanly', async () => {
  const ctx = { schema, patch: defaultPatch(schema) };

  // Missing explicit key must fail without invoking fetch.
  let fetchCalled = false;
  const noKey = await askModel('darker', ctx, {
    key: '',
    fetch: async () => { fetchCalled = true; return mockGeminiResponse({}); },
  });
  assert.match(noKey.error, /GEMINI_API_KEY is not set/);
  assert.equal(fetchCalled, false);

  // Non-400 HTTP error does not retry and does not leak the API key.
  let attempts = 0;
  const secretKey = 'super-secret-sentinel-value';
  const httpErr = await createGeminiAdapter({
    key: secretKey,
    fetch: async () => {
      attempts++;
      return mockGeminiResponse('Service overloaded', { status: 503 });
    },
  })('darker', ctx);
  assert.equal(attempts, 1);
  assert.match(httpErr.error, /^HTTP 503: Service overloaded/);
  assert.equal(httpErr.error.includes(secretKey), false);

  // Network rejection.
  const netErr = await createGeminiAdapter({
    key: 'fake-key',
    fetch: async () => { throw new Error('ECONNRESET'); },
  })('darker', ctx);
  assert.match(netErr.error, /^network: ECONNRESET/);

  // Non-JSON HTTP response body.
  const badHttpBody = await createGeminiAdapter({
    key: 'fake-key',
    fetch: async () => mockGeminiResponse('<html>502 Bad Gateway</html>', { status: 200 }),
  })('darker', ctx);
  assert.equal(badHttpBody.error, 'non-JSON response body');

  // Valid Gemini envelope whose model text is malformed JSON.
  const badModelJson = await createGeminiAdapter({
    key: 'fake-key',
    fetch: async () => ({
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ candidates: [{ content: { parts: [{ text: '{not valid json' }] } }] });
      },
    }),
  })('darker', ctx);
  assert.equal(badModelJson.error, 'model returned non-JSON text');
  assert.equal(badModelJson.raw, '{not valid json');

  // Valid JSON that is not an object / has non-array ops.
  const badOpsType = await createGeminiAdapter({
    key: 'fake-key',
    fetch: async () => mockGeminiResponse({ ops: 'not-an-array', say: 'oops' }),
  })('darker', ctx);
  assert.equal(badOpsType.error, 'model returned non-array ops');

  // normalizeModelOps leaves input immutable and converts key/value arrays.
  const rawOps = [{ op: 'insert', module: 'eq', bus: 'main', with: [{ key: 'g1', value: '-3' }] }];
  const norm = normalizeModelOps(rawOps);
  assert.deepEqual(norm[0].with, { g1: '-3' });
  assert.ok(Array.isArray(rawOps[0].with), 'normalizeModelOps must not mutate caller array');
});

test('a newer sentence supersedes an outstanding model request', async () => {
  let finish;
  const session = createSession(schema, { model: () => new Promise(resolve => { finish = resolve; }) });
  const pending = sayAsync(session, 'give it cozy tape glow');
  await sayAsync(session, 'attack to 60 ms');
  finish({ ops: [{ op: 'set', target: 'env1.attack', value: 700 }] });
  const result = await pending;
  assert.equal(session.patch.env1.attack, 60);
  assert.equal(session.history.length, 1);
  assert.equal(result.discarded, true);
});

test('a model that ignores abort cannot apply after the deadline', async () => {
  let finish, signal;
  const session = createSession(schema, { model: (_, ctx) => new Promise(resolve => {
    finish = resolve;
    signal = ctx.signal;
  }) });
  const pending = sayAsync(session, 'give it cozy tape glow', { timeoutMs: 5 });
  await new Promise(resolve => setTimeout(resolve, 25));
  finish({ ops: [{ op: 'set', target: 'env1.attack', value: 700 }] });
  const result = await pending;
  assert.match(result.echo, /timed out/i);
  assert.equal(signal.aborted, true);
  assert.equal(session.history.length, 0);
});
