import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FACTORY_PRESET_CATEGORIES,
  FACTORY_PRESET_SPECS,
  buildFactoryPatch,
  buildFactoryPresets,
  getFactoryPreset,
  validateFactoryPreset,
} from '../../lang/factory-presets.mjs';
import { ensurePatchShape, createEngineCodec } from '../../lang/engine-codec.mjs';
import { describeMacro, macroRowsOf, getPath } from '../../lang/validate.mjs';
import { createSession, say, undo, exportSession, importSession } from '../../lang/session.mjs';
import { createPageController } from '../page-controller.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const schema = JSON.parse(readFileSync(join(REPO_ROOT, 'lang/schema/params.json'), 'utf8'));
const codec = createEngineCodec(schema);

test('factory preset bank defines 20 unique stage-ready presets across all 6 categories', () => {
  assert.deepEqual(
    [...FACTORY_PRESET_CATEGORIES],
    ['Bass', 'Wobble', 'Pad', 'Pluck', 'Lead', 'Texture'],
  );

  const presets = buildFactoryPresets(schema);
  assert.equal(presets.length, 20);
  assert.equal(FACTORY_PRESET_SPECS.length, 20);

  const ids = new Set();
  const names = new Set();
  const countsByCategory = Object.fromEntries(FACTORY_PRESET_CATEGORIES.map((c) => [c, 0]));

  for (const preset of presets) {
    assert.equal(ids.has(preset.id), false, `duplicate preset id: ${preset.id}`);
    assert.equal(names.has(preset.name), false, `duplicate preset name: ${preset.name}`);
    ids.add(preset.id);
    names.add(preset.name);
    countsByCategory[preset.category] += 1;

    assert.ok(Array.isArray(preset.auditionNotes) && preset.auditionNotes.length >= 1);
    for (const midi of preset.auditionNotes) {
      assert.ok(Number.isInteger(midi) && midi >= 24 && midi <= 96, `${preset.id}: bad MIDI note ${midi}`);
    }

    const single = getFactoryPreset(schema, preset.id);
    assert.deepEqual(single, preset);
  }

  for (const cat of FACTORY_PRESET_CATEGORIES) {
    assert.ok(countsByCategory[cat] >= 3, `expected >= 3 presets in ${cat}, got ${countsByCategory[cat]}`);
  }
  assert.equal(getFactoryPreset(schema, 'nonexistent-preset'), null);
  assert.throws(() => buildFactoryPatch(schema, 'nonexistent-preset'), /Unknown factory preset/);
});

test('all 8 sounding showcase tracks from creatures/tracks/*.patch.json are represented alongside 12 originals', () => {
  const trackFiles = readdirSync(join(REPO_ROOT, 'creatures/tracks'))
    .filter((f) => f.endsWith('.patch.json'))
    .map((f) => f.replace(/\.patch\.json$/, ''))
    .filter((name) => name !== 'silence')
    .sort();

  assert.equal(trackFiles.length, 8);

  const presets = buildFactoryPresets(schema);
  const fromTracks = presets.filter((p) => p.sourceTrack !== null);
  const originals = presets.filter((p) => p.sourceTrack === null);

  assert.equal(fromTracks.length, 8);
  assert.equal(originals.length, 12);
  assert.deepEqual(
    fromTracks.map((p) => p.sourceTrack).sort(),
    trackFiles,
  );

  // Verify each track-derived preset preserves the core sonic signature of its showcase track.
  for (const preset of fromTracks) {
    const rawTrackPatch = JSON.parse(
      readFileSync(join(REPO_ROOT, 'creatures/tracks', `${preset.sourceTrack}.patch.json`), 'utf8'),
    );
    assert.equal(preset.patch.filter1.on, 1, `${preset.id} keeps Filter 1 active`);
    if (rawTrackPatch.filter1.on) {
      assert.equal(
        preset.patch.filter1.type,
        rawTrackPatch.filter1.type,
        `${preset.id} preserves showcase filter1.type (${rawTrackPatch.filter1.type})`,
      );
    }
  }
});

test('every preset passes validateFactoryPreset, ensurePatchShape, engineCodec, and macro1..macro8 checks', () => {
  const presets = buildFactoryPresets(schema);

  for (const preset of presets) {
    const v = validateFactoryPreset(schema, preset);
    assert.equal(v.ok, true, `${preset.id} failed validation: ${v.errors.join('; ')}`);

    // ensurePatchShape must be a pure no-op on already-built factory patches
    const before = JSON.stringify(preset.patch);
    const shaped = ensurePatchShape(schema, JSON.parse(before));
    assert.equal(JSON.stringify(shaped), before, `${preset.id}: ensurePatchShape mutated patch`);

    // Every macro1..macro8 must have a custom label, start at 0, and describe real modulation
    const macroLabels = new Set();
    for (let m = 1; m <= 8; m++) {
      const macroId = `macro${m}`;
      const label = getPath(preset.patch, `${macroId}.name`);
      assert.ok(typeof label === 'string' && label.length >= 3 && label.length <= 24);
      assert.notEqual(label, `Macro ${m}`, `${preset.id}: ${macroId} must have a custom name`);
      macroLabels.add(label);
      assert.equal(getPath(preset.patch, `${macroId}.value`), 0, `${preset.id}: ${macroId} starts at 0`);
      assert.ok(macroRowsOf(preset.patch, macroId).length >= 1, `${preset.id}: ${macroId} has rows`);
      const desc = describeMacro(schema, preset.patch, macroId);
      assert.equal(desc.includes('moves nothing yet'), false, `${preset.id}: ${desc}`);
    }
    assert.equal(macroLabels.size, 8, `${preset.id}: all 8 macro names must be distinct within the patch`);

    // Engine codec resync must accept every parameter without refusals
    const refused = [];
    const resync = codec.encodeResync(preset.patch, 0, (id, val, kind) =>
      refused.push(`${kind}:${id}=${val}`),
    );
    assert.deepEqual(refused, [], `${preset.id}: engine codec refused writes`);
    assert.ok(resync.writes.length > 50);
  }
});

test('every preset integrates cleanly with Session, PageController, undo/redo, and alive-3d signal traits', async () => {
  const presets = buildFactoryPresets(schema);
  const seenTraits = {
    formant: false,
    spread: false,
    space: false,
    warp: false,
    warmth: false,
    drift: false,
    wobble: false,
  };

  for (const preset of presets) {
    const session = createSession(schema, { patch: JSON.parse(JSON.stringify(preset.patch)) });
    const edit = say(session, 'warmer');
    assert.equal(edit.rejected.length, 0, `${preset.id}: "warmer" rejected: ${edit.echo}`);
    const snap = exportSession(session);

    const restored = createSession(schema);
    assert.equal(importSession(restored, snap), true);
    const undone = undo(restored);
    assert.equal(undone.kind, 'undo');
    assert.deepEqual(restored.patch, preset.patch, `${preset.id}: undo restores exact factory patch`);

    const syncedMacros = [];
    const ctl = createPageController(schema, {
      host: {
        getPatch: async () => JSON.stringify(preset.patch),
        setMacroNames: (names) => syncedMacros.push(names),
      },
    });
    await ctl.restore();
    assert.equal(ctl.getMacroNames().length, 8);
    assert.equal(ctl.getMacroNames()[0], preset.patch.macro1.name);
    assert.equal(syncedMacros.at(-1)[0], preset.patch.macro1.name);

    ctl.receiveFeatures({ rms: 0.12, peak: 0.35, voices: preset.auditionNotes.length }, 0.2);
    const sig = ctl.stepFrame(250);
    if (sig.formant > 0.5) seenTraits.formant = true;
    if (sig.spread > 0.5) seenTraits.spread = true;
    if (sig.space > 0.35) seenTraits.space = true;
    if (sig.warp > 0.35) seenTraits.warp = true;
    if (sig.warmth > 0.6) seenTraits.warmth = true;
    if (sig.drift > 0.4) seenTraits.drift = true;
    if ( preset.patch.matrix.some((r) => r.source === 'lfo1' && r.target === 'filter1.cutoff') ) {
      seenTraits.wobble = true;
    }
  }

  for (const [trait, covered] of Object.entries(seenTraits)) {
    assert.equal(covered, true, `expected 20-patch bank to exercise alive-3d trait "${trait}"`);
  }
});

const hasClang = (() => {
  try {
    execFileSync('clang++', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test(
  'offline clang++ 20-patch render check passes with 0 silent, 0 non-finite, 0 over 0 dBFS, and distinct profiles',
  { skip: hasClang ? false : 'clang++ is not installed' },
  () => {
    const work = mkdtempSync(join(tmpdir(), 'evo-factory-presets-'));
    try {
      const casesFile = join(work, 'factory_presets.txt');
      const binFile = join(work, 'factory_presets_test');
      const casesScript = join(REPO_ROOT, 'lang/factory-preset-cases.mjs');
      const cppFile = join(REPO_ROOT, 'dsp/test/factory_presets_test.cpp');
      assert.equal(existsSync(cppFile), true);

      const casesText = execFileSync(process.execPath, [casesScript], { encoding: 'utf8' });
      writeFileSync(casesFile, casesText, 'utf8');

      execFileSync('clang++', ['-std=c++20', '-O2', '-I', join(REPO_ROOT, 'dsp'), cppFile, '-o', binFile]);
      const run = spawnSync(binFile, [casesFile], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.match(
        run.stdout,
        /Summary: 20 presets \| 0 silent \| 0 non-finite \| 0 over 0 dBFS \| 0 silent-macros \| 0\/190 alike pairs/,
      );
      assert.match(run.stdout, /PASS\s*$/);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  },
);
