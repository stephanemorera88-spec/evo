// Writes the render cases that prove each move's description: for every clause in MOVE_CLAUSES, the patch after
// the whole move (A) and after the move without that clause (B), in the engine's numeric form, plus the patch
// before and after the whole move. dsp/test/move_render_test.cpp renders each pair and fails if they match;
// a SAME case fails if they differ; an UP case fails if the spectral centroid of B is below A's, a DOWN case if it is above.
//
//   node lang/move-cases.mjs > build/move_cases.txt
//
// Every case starts from the page's default patch. A clause that only acts when something is present ("when
// there is an EQ") or that only changes something set otherwise ("sub a pure sine") gets that context first,
// listed in CONTEXT below and printed in the case name.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultPatch, validateAndResolve, MOVES, MOVE_CLAUSES } from './validate.mjs';
import { createEngineCodec } from './engine-codec.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, 'schema', 'params.json'), 'utf8'));
const codec = createEngineCodec(schema);

// The moves item 8 of the 2026-12-05 audit covers.
const TESTED = ['warmer', 'brighter', 'darker', 'tighter', 'more growl', 'cleaner low end', 'vintage'];
const stereo = [{ op: 'set', target: 'oscA.unison.count', value: 3 }, { op: 'set', target: 'oscB.unison.count', value: 3 }];
const CONTEXT = {
  'warmer#2': { label: 'with an EQ', ops: [{ op: 'insert', module: 'eq', bus: 'main' }] },
  'warmer#3': { label: 'with a hard clip distortion', ops: [{ op: 'insert', module: 'distortion', bus: 'main', with: { mode: 'hard_clip' } }] },
  'brighter#0': { label: 'with Filter 1 on as a low-pass, fed by A and B', ops: [{ op: 'enable', target: 'filter1', with: { type: 'lp_12' } }, { op: 'route', from: 'oscA', to: 'filter1' }, { op: 'route', from: 'oscB', to: 'filter1' }] },
  'tighter#1': { label: 'with the sub panned right', ops: [{ op: 'set', target: 'sub.pan', value: 0.6 }] },
  'tighter#2': { label: 'with 3-voice unison on A and B', ops: stereo },
  'cleaner low end#0': { label: 'with a square sub', ops: [{ op: 'set', target: 'sub.shape', value: 'square' }] },
  'cleaner low end#2': { label: 'with 3-voice unison on A and B', ops: stereo },
};

function pagePatch() {
  const p = defaultPatch(schema);
  p.oscB.wavetable = 'fm_bell'; p.oscB.wtPos = 0.4; p.oscB.level = 0.4;
  return p;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
function apply(patch, ops, what) {
  const r = validateAndResolve(ops, schema, patch);
  if (r.rejected.length) throw new Error(`${what}: ${r.rejected.map((x) => x.reason).join('; ')}`);
  return patch;
}
function emit(name, a, b, expect = 'CASE') {
  const lines = [
    `${expect} ${name}`,
    'A', ...codec.formatSpecLines(a, { label: name }),
    'B', ...codec.formatSpecLines(b, { label: name }),
    'END',
  ];
  console.log(lines.join('\n'));
}

for (const move of TESTED) {
  const before = pagePatch();
  emit(`${move} | whole move from the page default`, before, apply(clone(before), MOVES[move](clone(before), 1), move));
  MOVE_CLAUSES[move].forEach((clause, k) => {
    const ctx = CONTEXT[`${move}#${k}`];
    const start = ctx ? apply(pagePatch(), ctx.ops, `${move} context`) : pagePatch();
    const ops = MOVES[move](clone(start), 1);
    if (!ops.some((o) => o.clause === k)) throw new Error(`${move}: clause ${k} "${clause}" has no operation from this patch`);
    const full = apply(clone(start), ops, move);
    const without = apply(clone(start), ops.filter((o) => o.clause !== k), `${move} without clause ${k}`);
    emit(`${move} | clause ${k}: ${clause}${ctx ? ` (${ctx.label})` : ''}`, full, without);
  });
}

// "while the sub skips it": with the oscillators off, the sub alone renders the same before and after the move.
{
  const subOnly = apply(pagePatch(), [{ op: 'set', target: 'oscA.on', value: 0 }, { op: 'set', target: 'oscB.on', value: 0 }], 'sub only');
  emit('cleaner low end | the sub alone is not high-passed', subOnly, apply(clone(subOnly), MOVES['cleaner low end'](clone(subOnly), 1), 'cleaner low end'), 'SAME');
}

// brighter never lowers the spectral centroid and darker never raises it: from Filter 1 off, on as a low-pass, on as a high-pass.
const FILTER_STATES = [
  ['Filter 1 off', []],
  ['Filter 1 on as a low-pass', [{ op: 'enable', target: 'filter1', with: { type: 'lp_12' } }, { op: 'route', from: 'oscA', to: 'filter1' }, { op: 'route', from: 'oscB', to: 'filter1' }]],
  ['Filter 1 on as a high-pass', [{ op: 'enable', target: 'filter1', with: { type: 'hp_12', cutoff: 300 } }, { op: 'route', from: 'oscA', to: 'filter1' }, { op: 'route', from: 'oscB', to: 'filter1' }]],
];
for (const [label, ops] of FILTER_STATES) {
  for (const [move, expect] of [['brighter', 'UP'], ['darker', 'DOWN']]) {
    const before = apply(pagePatch(), ops, label);
    emit(`${move} | centroid from the page patch with ${label}`, before, apply(clone(before), MOVES[move](clone(before), 1), move), expect);
  }
}
