// Probe 3: twenty sentences through Tier 1, the rejects through Tier 2, every
// operation validated. Prints a table and writes lang/PROBE3-RESULTS.md.
//
//   node lang/probe3.mjs             run everything (Tier 2 only if GEMINI_API_KEY is set)
//   node lang/probe3.mjs --tier1     skip Tier 2 even if a key is present
//   node lang/probe3.mjs --only 3,5  run selected sentences (state still accumulates in order)

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from './grammar.mjs';
import { validateAndResolve, applyWrites, defaultPatch, getPath } from './validate.mjs';
import { askModel } from './tier2-gemini.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, 'schema', 'params.json'), 'utf8'));
const args = process.argv.slice(2);
const tier1Only = args.includes('--tier1');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',').map(Number) : null;
const maxStage = 3;

export const SENTENCES = [
  'add distortion',
  'add a low-pass filter',
  'FM from B',
  'change the saw wave',
  'up 7 semitones',
  'B down an octave',
  'change the saw to a square',
  'a bit more drive',
  'cutoff to 800 Hz',
  'turn off the sub',
  'set unison on A to 7 voices',
  'slow attack, long release',
  'put a plate reverb on it, 30 percent',
  'route osc A to filter 2',
  'modulate the cutoff with LFO 1',
  'more resonance on filter 1',
  'warmer',
  'undo',
  'make it sit better in the mix',
  'give it that neuro growl',
];

// Probe patch: A on a saw (Default Shapes frame), B on the FM bell table, sub on, both filters off, empty rack.
const patch = defaultPatch(schema);
patch.oscB.wavetable = 'fm_bell'; patch.oscB.wtPos = 0.4;
const ctx = { schema, patch, focus: { osc: null, filter: null, env: null, lfo: null }, maxStage };

const fmtOp = (o) => {
  const k = Object.entries(o).filter(([key, v]) => v !== undefined && v !== null && key !== 'op' && !(key === 'with' && Object.keys(v).length === 0)).map(([key, v]) => `${key}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' ');
  return `${o.op}${k ? ' ' + k : ''}`;
};
const esc = (s) => String(s).replace(/\|/g, '\\|');

const rows = []; const stats = { tier1: 0, tier2: 0, ask: 0, blocked: 0, accepted: 0, rejected: 0 };
const history = [];
for (let i = 0; i < SENTENCES.length; i++) {
  if (only && !only.includes(i + 1)) continue;
  const s = SENTENCES[i];
  const before = JSON.stringify(patch);
  const g = parse(s, ctx);
  let tier = 'Tier 1'; let ops = g.ops; let ask = g.ask; let say = null; let extra = '';
  if (g.unparsed.length && !ask) {
    if (ops.length === 0) {
      tier = 'Tier 2';
      if (tier1Only || !process.env.GEMINI_API_KEY) { tier = 'Tier 2 (blocked: no key in shell)'; stats.blocked++; rows.push({ n: i + 1, s, tier, ops: '', result: 'grammar: unparsed, needs the model' }); continue; }
      const r = await askModel(s, ctx);
      if (r.error) { rows.push({ n: i + 1, s, tier, ops: '', result: `model error: ${r.error}` }); stats.blocked++; continue; }
      ops = r.ops; ask = r.ask; say = r.say; extra = ` (model ${r.model}, ${r.config})`;
    } else extra = ` (unparsed clause: ${g.unparsed.join(' / ')})`;
  }
  if (ask) { stats.ask++; rows.push({ n: i + 1, s, tier, ops: ops.length ? ops.map(fmtOp).join('; ') : '', result: `ASK: ${ask}` }); continue; }
  if (ops.length === 1 && ops[0].op === 'undo') {
    const last = history.pop();
    if (last) { Object.assign(patch, JSON.parse(last)); rows.push({ n: i + 1, s, tier, ops: 'undo', result: 'restored the patch from before the previous sentence' }); }
    else rows.push({ n: i + 1, s, tier, ops: 'undo', result: 'nothing to undo' });
    stats.tier1++; stats.accepted++; continue;
  }
  const v = validateAndResolve(ops, schema, patch, { maxStage });
  applyWrites(patch, v.accepted);
  history.push(before);
  stats[tier.startsWith('Tier 1') ? 'tier1' : 'tier2']++; stats.accepted += v.accepted.length; stats.rejected += v.rejected.length;
  const result = [...v.accepted.map((a) => `OK ${a.note}${a.stage > 1 ? ' [stage ' + a.stage + ']' : ''}`), ...v.rejected.map((r) => `REJECTED ${r.reason}`)].join(' · ') + (say ? ` · say: "${say}"` : '') + extra;
  rows.push({ n: i + 1, s, tier, ops: ops.map(fmtOp).join('; '), result });
}

const table = ['| # | sentence | tier | operations | result |', '|---|---|---|---|---|', ...rows.map((r) => `| ${r.n} | ${esc(r.s)} | ${esc(r.tier)} | ${esc(r.ops)} | ${esc(r.result)} |`)].join('\n');
console.log(table);
console.log('\nstats', stats);
const finalRack = ['main', 'bus1', 'bus2'].map((b) => `${b}: [${patch.fx[b].map((s) => s.type).join(', ')}]`).join('  ');
console.log('rack', finalRack, '\nmatrix', patch.matrix.map((r) => `${r.source}->${r.target} ${r.amount}`).join('; ') || '(empty)');

const keyState = process.env.GEMINI_API_KEY ? 'present' : 'absent';
const md = `# Probe 3 results

Run ${new Date().toISOString()} on ${process.platform}, node ${process.version}. Gemini key in shell: ${keyState}. maxStage ${maxStage} (every stage allowed; stage is reported per operation).

Schema: ${schema.params.length} static parameters, ${Object.keys(schema.templates).length} templates. Grammar: Tier 1, no network. Sentences run in order and the patch carries state from one to the next (so "a bit more drive" sees the distortion inserted by sentence 1).

${table}

Stats: ${JSON.stringify(stats)}

Final rack: ${finalRack}
Final matrix: ${patch.matrix.map((r) => `${r.source} -> ${r.target} ${r.amount}`).join('; ') || '(empty)'}
`;
writeFileSync(join(here, 'PROBE3-RESULTS.md'), md);
console.log('\nwritten lang/PROBE3-RESULTS.md');
