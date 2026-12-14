// One conversation with the synth: a sentence in, validated writes and an echo out.
// Shared by the plugin WebUI and lang/regress.mjs so tests cross the exact runtime seam.
//
//   const s = createSession(schema, { tempo: 120, model });
//   const r = say(s, 'add a multiband compressor');          // Tier 1 offline, synchronous
//   const r2 = await sayAsync(s, 'make it sit better');      // Tier 1 + optional Tier 2 port fallback
//   const r3 = applyDirect(s, ops, { label: 'Sculpted' });   // validated non-text gestures (1 undo step)
//   const r4 = applyConsoleEdit(s, 'filter1.cutoff', 900);   // one console control, same validation
//   exportSession(s) / importSession(s, snapshot)            // preserves undo history, focus, pending

import { parse } from './grammar.mjs';
import { validateAndResolve, defaultPatch, getPath } from './validate.mjs';

const MAX_HISTORY = 50;
const pendingModels = new WeakMap();

export function createSession(schema, opts = {}) {
  const init = opts.init ?? (() => {});
  const patch = opts.patch ?? defaultPatch(schema); if (!opts.patch) init(patch);
  return {
    schema, patch, init,
    model: opts.model ?? null,
    focus: { osc: null, filter: null, env: null, lfo: null, param: null, lastStep: null },
    pending: null, history: [], future: [], tempo: opts.tempo ?? 120,
    allowUnbuilt: !!opts.allowUnbuilt, maxStage: opts.maxStage ?? 3,
  };
}

function pushHistory(s, snapshot) {
  s.history.push(snapshot);
  if (s.history.length > MAX_HISTORY) s.history.splice(0, s.history.length - MAX_HISTORY);
  s.future = [];
}

export function undo(s) {
  const prev = s.history.pop();
  if (!prev) return { ...blank(), kind: 'undo', echo: 'Nothing to undo' };
  s.future = s.future ?? [];
  s.future.push(JSON.stringify(s.patch));
  if (s.future.length > MAX_HISTORY) s.future.splice(0, s.future.length - MAX_HISTORY);
  s.patch = JSON.parse(prev);
  s.focus.lastStep = null;
  return { ...blank(), kind: 'undo', echo: 'Undone', resync: true };
}

export function redo(s) {
  const next = (s.future ?? []).pop();
  if (!next) return { ...blank(), kind: 'redo', echo: 'Nothing to redo' };
  s.history.push(JSON.stringify(s.patch));
  if (s.history.length > MAX_HISTORY) s.history.splice(0, s.history.length - MAX_HISTORY);
  s.patch = JSON.parse(next);
  s.focus.lastStep = null;
  return { ...blank(), kind: 'redo', echo: 'Redone', resync: true };
}

// Replaces the whole patch with a validated preset as one undo step.
export function loadPatch(s, nextPatch, opts = {}) {
  pendingModels.get(s)?.abort();
  pendingModels.delete(s);
  pushHistory(s, JSON.stringify(s.patch));
  s.patch = JSON.parse(JSON.stringify(nextPatch));
  s.focus = { osc: null, filter: null, env: null, lfo: null, param: null, lastStep: null };
  s.pending = null;
  const label = opts.name ? `Loaded preset: ${opts.name}` : 'Loaded preset';
  return { ...blank(), kind: 'applied', echo: `${label} (undo takes it back)`, resync: true };
}

export function say(s, text) {
  const t = String(text ?? '').trim();
  if (!t) return blank();
  pendingModels.get(s)?.abort();
  pendingModels.delete(s);
  const focusBefore = JSON.parse(JSON.stringify(s.focus));
  let g = parse(t, s);
  // An answer to the last question: "a square" after "to what?", "the LFO" after "1/16 for what?".
  if (s.pending && !g.ask && (g.ops.length === 0 || g.unparsed.length)) {
    const g2 = parse(s.pending.template.replace('{answer}', t), s);
    if (g2.ops.length || g2.ask) g = g2;
  }
  s.pending = g.ask ? (g.pending ?? null) : null;
  if (g.ops.length === 1 && g.ops[0].op === 'undo') return undo(s);
  if (g.ops.length === 1 && g.ops[0].op === 'redo') return redo(s);
  if (g.ops.length === 1 && g.ops[0].op === 'reset') { // "start over": the initial patch, as one undo step
    pushHistory(s, JSON.stringify(s.patch)); s.patch = defaultPatch(s.schema); s.init(s.patch);
    s.focus = { osc: null, filter: null, env: null, lfo: null, param: null, lastStep: null };
    return { ...blank(), kind: 'undo', echo: 'Started over from the initial patch (undo brings the old one back)', resync: true };
  }
  const r = finish(s, g.ops, { info: g.info, unparsed: g.unparsed, ask: g.ask });
  // The focus follows what landed: a refused "add a comb filter" must not make the next "less" act on Filter 1.
  if (r.accepted.length === 0 && !g.ask) s.focus = focusBefore;
  return r;
}

const stripUnparsedEcho = (echo) => echo.replace(/(?: · )?Didn't catch: .*$/, '');
function isRackReindex(entry) {
  const structs = Array.isArray(entry.structural) ? entry.structural : [entry.structural];
  return structs.some((st) => st && typeof st === 'object' && (st.insert || st.remove || st.moveSlot));
}
function extractWritesAndStructural(accepted) {
  let lastReindex = -1;
  for (let i = 0; i < accepted.length; i++) if (isRackReindex(accepted[i])) lastReindex = i;
  const writes = [];
  for (let i = 0; i < accepted.length; i++) {
    for (const w of accepted[i].writes) {
      // Any fx.<bus>[<i>].<param> write before a later rack reindex has a stale slot index;
      // structural: true already pushes the full post-reindex engineRack.
      if (i < lastReindex && /^fx\./.test(w.id)) continue;
      writes.push({ id: w.id, to: w.to });
    }
  }
  const structural = accepted.some((a) => a.writes.some((w) => /^matrix\[/.test(w.id))) || accepted.some((a) => a.structural && typeof a.structural === 'object' && (!Array.isArray(a.structural) || a.structural.length > 0));
  return { writes, structural };
}

// Tier 1 + optional Tier 2 model port fallback (ADR 0003).
export async function sayAsync(s, text, opts = {}) {
  const r = say(s, text);
  const model = opts.model ?? s.model;
  if (!r.unparsed.length || typeof model !== 'function') return r;

  const kept = stripUnparsedEcho(r.echo);
  if (typeof opts.onThinking === 'function') {
    opts.onThinking((kept ? kept + ' · ' : '') + `Asking the model about "${r.unparsed.join('", "')}"...`);
  }
  const request = new AbortController();
  pendingModels.set(s, request);
  const timeoutMs = opts.timeoutMs ?? 8000;
  const deadline = performance.now() + timeoutMs;
  const timer = setTimeout(() => request.abort(), timeoutMs);
  let m;
  try {
    const cancelled = new Promise(resolve => request.signal.addEventListener('abort', () => resolve(null), { once: true }));
    m = await Promise.race([cancelled, model(r.unparsed.join('; '), {
      schema: s.schema, patch: s.patch, focus: s.focus,
      maxStage: s.maxStage, allowUnbuilt: s.allowUnbuilt,
      features: opts.features ?? null, signal: request.signal,
    })]);
  } catch (error) {
    m = { error: error?.message ?? String(error) };
  } finally {
    clearTimeout(timer);
  }
  if (pendingModels.get(s) !== request) return { ...blank(), discarded: true };
  pendingModels.delete(s);
  if (request.signal.aborted || performance.now() >= deadline) m = { error: 'Request timed out' };
  if (m?.error) return { ...r, echo: (kept ? kept + ' · ' : '') + 'Model: ' + m.error };
  if (m?.ask) return { ...r, kind: r.accepted.length ? 'applied' : 'ask', asks: [...r.asks, m.ask], echo: (kept ? kept + ' · ' : '') + m.ask };
  const r2 = applyOps(s, m?.ops ?? [], { say: m?.say ?? null });
  return {
    ...r,
    kind: (r.accepted.length || r2.accepted.length) ? 'applied' : r2.kind,
    ops: [...r.ops, ...r2.ops],
    accepted: [...r.accepted, ...r2.accepted],
    rejected: [...r.rejected, ...r2.rejected],
    writes: [...r.writes, ...r2.writes],
    structural: r.structural || r2.structural,
    unparsed: [],
    info: [...r.info, ...r2.info],
    asks: [...r.asks, ...r2.asks],
    rampMs: m?.ramp_ms ?? r.rampMs,
    echo: (kept ? kept + ' · ' : '') + r2.echo,
  };
}

// Operations from the model (Tier 2) take the same validated road as the grammar's.
export function applyOps(s, ops, opts = {}) {
  return finish(s, ops ?? [], { info: [], unparsed: [], ask: opts.ask ?? null, say: opts.say ?? null });
}

// Non-text direct gestures and structural console edits enter through the same validation and undo seam.
// Multi-op batches are atomic (all-or-nothing unless opts.partial === true) and record one undo step.
export function applyDirect(s, ops, opts = {}) {
  const o = typeof opts === 'string' ? { label: opts } : (opts ?? {});
  const list = Array.isArray(ops) ? ops : [];
  const before = o.history === false ? null : (o.beforeSnapshot ?? JSON.stringify(s.patch));
  const vopts = { maxStage: s.maxStage, allowUnbuilt: s.allowUnbuilt };
  if (list.length > 1 && o.partial !== true) {
    const dry = validateAndResolve(list, s.schema, JSON.parse(JSON.stringify(s.patch)), vopts);
    if (dry.rejected.length) {
      const prefix = o.label ? `${o.label}: ` : '';
      const refused = dry.rejected.map((r) => r.reason).join('; ');
      return {
        kind: 'nothing',
        echo: `${prefix}${refused}`, ops: list, accepted: [], rejected: dry.rejected,
        writes: [], structural: false, resync: false, unparsed: [], info: [], asks: [],
      };
    }
  }
  const v = validateAndResolve(list, s.schema, s.patch, vopts);
  const changed = v.accepted.filter((a) => !a.same);
  const movedFromSnapshot = o.beforeSnapshot != null && o.history !== false && v.rejected.length === 0 && JSON.stringify(s.patch) !== o.beforeSnapshot;
  const applied = changed.length > 0 || movedFromSnapshot;
  if (applied && o.history !== false) pushHistory(s, before);
  const extracted = extractWritesAndStructural(v.accepted);
  const structural = extracted.structural || (movedFromSnapshot && list.some((op) => /^matrix\[/.test(op?.target ?? '') || op?.op === 'updateRow'));
  const summary = changed.map((a) => a.note).join(' · ');
  const prefix = o.label ? `${o.label}: ` : '';
  const refused = v.rejected.map((r) => r.reason).join('; ');
  const echo = changed.length
    ? `${prefix}${summary}${o.history !== false ? ' (undo takes it back)' : ''}${refused ? ' · ' + refused : ''}`
    : (movedFromSnapshot ? `${prefix}${v.accepted.map((a) => a.note).join(' · ') || 'updated'} (undo takes it back)` : `${prefix}${refused || 'no change'}`);
  return {
    kind: applied ? 'applied' : 'nothing',
    echo, ops: list, accepted: v.accepted, rejected: v.rejected, writes: extracted.writes, structural,
    resync: false, unparsed: [], info: [], asks: [],
  };
}

// A console control (knob, select, toggle) edits one parameter through the same validation as a sentence.
// history: false validates one frame of a drag without an undo step; the gesture adds its one step when it ends.
export function applyConsoleEdit(s, id, value, opts = {}) {
  return applyDirect(s, [{ op: 'set', target: id, value }], { label: opts.label, history: opts.history, beforeSnapshot: opts.beforeSnapshot });
}

// Sync host-automated parameters (macro1..8, master.level) into session.patch without touching undo history.
export function syncHostParams(s, { macros, level } = {}) {
  if (Array.isArray(macros)) {
    for (let i = 0; i < 8 && i < macros.length; i++) {
      const m = s.patch[`macro${i + 1}`];
      if (m && typeof macros[i] === 'number') m.value = macros[i];
    }
  }
  if (typeof level === 'number' && s.patch.master) s.patch.master.level = level;
}

// Serialize/restore full session state so closing and reopening the plugin window preserves undo & focus.
export function exportSession(s) {
  return JSON.stringify({
    version: 1,
    patch: s.patch,
    history: s.history.slice(-MAX_HISTORY),
    future: (s.future ?? []).slice(-MAX_HISTORY),
    focus: s.focus,
    pending: s.pending,
  });
}

// Maps pre-release filter type names to the current ids, so a patch saved before the rename loads with the same sound.
const PRE_RELEASE_NAMES = { mg_ladder: 'ladder', mg_dirty: 'ladder_dirty', ems_ladder: 'diode_ladder', wasp: 'cmos' };
const PRE_RELEASE_RE = new RegExp(`(\\\\*)"(${Object.keys(PRE_RELEASE_NAMES).join('|')})\\1"`, 'g');

// Rewrites those names in saved JSON text, including the patch snapshots nested as strings in the undo history.
export function migrateSavedJson(text) {
  return text.replace(PRE_RELEASE_RE, (_, esc, old) => `${esc}"${PRE_RELEASE_NAMES[old]}${esc}"`);
}

export function importSession(s, raw) {
  if (!raw) return false;
  let data;
  try { data = JSON.parse(migrateSavedJson(typeof raw === 'string' ? raw : JSON.stringify(raw))); } catch { return false; }
  if (!data || typeof data !== 'object' || !data.patch || !data.patch.fx || !data.patch.matrix) return false;
  s.patch = data.patch;
  if (Array.isArray(data.history)) s.history = data.history.slice(-MAX_HISTORY);
  s.future = Array.isArray(data.future) ? data.future.slice(-MAX_HISTORY) : [];
  if (data.focus && typeof data.focus === 'object') s.focus = { osc: null, filter: null, env: null, lfo: null, param: null, lastStep: null, ...data.focus };
  s.pending = data.pending ?? null;
  return true;
}

function finish(s, ops, { info, unparsed, ask, say: lead }) {
  const before = JSON.stringify(s.patch);
  const vopts = { maxStage: s.maxStage, allowUnbuilt: s.allowUnbuilt };
  // A clause lands whole or not at all: "add a comb filter" must not route the oscillators to a filter
  // that was refused. Each clause is tried on a copy first; operations without a clause (the model's)
  // stand alone.
  const groups = []; for (const op of ops) { const last = groups.at(-1); if (last && op.clause != null && last[0].clause === op.clause) last.push(op); else groups.push([op]); }
  const v = { accepted: [], rejected: [] };
  for (const group of groups) {
    if (group.length > 1) {
      const dry = validateAndResolve(group, s.schema, JSON.parse(JSON.stringify(s.patch)), vopts);
      if (dry.rejected.length) { v.rejected.push(...dry.rejected); continue; }
    }
    const real = validateAndResolve(group, s.schema, s.patch, vopts);
    v.accepted.push(...real.accepted); v.rejected.push(...real.rejected);
  }
  if (v.accepted.length) pushHistory(s, before);
  const notes = consequences(s.patch, v.accepted, s.schema);
  const { writes, structural } = extractWritesAndStructural(v.accepted);
  const parts = [];
  if (lead) parts.push(lead);
  const changed = v.accepted.filter((a) => !a.same); // "already" notes only when nothing else moved
  if (v.accepted.length) parts.push((changed.length ? changed : v.accepted).map((a) => a.note).join(' · '));
  parts.push(...info, ...notes);
  if (v.rejected.length) parts.push(v.rejected.map((r) => r.reason).join('; '));
  if (unparsed.length) parts.push(`Didn't catch: "${unparsed.join('", "')}"`);
  if (ask) parts.push(ask);
  return {
    kind: v.accepted.length ? 'applied' : (ask ? 'ask' : 'nothing'),
    echo: parts.filter(Boolean).join(' · ') || 'Nothing changed',
    ops, accepted: v.accepted, rejected: v.rejected, writes, structural, resync: false,
    unparsed, info: [...info, ...notes], asks: ask ? [ask] : [],
  };
}

function blank() { return { kind: 'nothing', echo: '', ops: [], accepted: [], rejected: [], writes: [], structural: false, resync: false, unparsed: [], info: [], asks: [] }; }

const OSC_NAMES = ['oscA', 'oscB', 'oscC'];
// Whether any signal reaches a bus: through Filter 1 (off passes its input), Filter 2, or Filter 1 into Filter 2 in series.
function busFed(p, bus) {
  const g = (id) => getPath(p, id);
  const series = g('filters.routing') !== 'parallel';
  const into = (f) => OSC_NAMES.some((o) => g(`${o}.on`) && (g(`${o}.route`) === f || g(`${o}.route`) === 'both'));
  const f1In = into('filter1') || !!g('noise.on') || (!!g('sub.on') && !g('sub.directOut'));
  const f1ToF2 = series && !!g('filter2.on');
  const f2In = into('filter2') || (f1ToF2 && f1In);
  return (f1In && !f1ToF2 && g('mix.filter1.route') === bus) || (f2In && g('mix.filter2.route') === bus);
}
const BUS_SHOWN = { bus1: 'Bus 1', bus2: 'Bus 2' };

// What a producer would want to know about a change that will not be heard yet.
function consequences(p, accepted, schema) {
  const out = [];
  for (const a of accepted) for (const st of [].concat(a.structural ?? [])) {
    if (!st?.insert) continue;
    const { bus, slot } = st.insert;
    const name = schema?.templates[slot.type]?.name ?? slot.type;
    if (bus !== 'main' && !busFed(p, bus)) out.push(`Nothing is routed to ${BUS_SHOWN[bus] ?? bus} yet, so the ${name} there is not heard`);
    if (slot.type === 'eq' && slot.params.g1 === 0 && slot.params.g2 === 0) out.push(`The ${name} gains are at 0 dB, so it changes nothing until a band is raised or cut`);
  }
  for (const id of new Set(accepted.flatMap((a) => a.writes.map((w) => w.id)))) {
    let m;
    if ((m = /^env([1-4])\.(decay|hold)$/.exec(id)) && getPath(p, `env${m[1]}.sustain`) >= 0.99) out.push(`Envelope ${m[1]} sustain is at 100 percent, so its ${m[2]} is not audible until sustain comes down`);
    if ((m = /^env([2-4])\./.exec(id)) && !p.matrix.some((r) => r.source === `env${m[1]}`)) out.push(`Envelope ${m[1]} is not modulating anything yet`);
    if ((m = /^lfo([1-4])\./.exec(id)) && !p.matrix.some((r) => r.source === `lfo${m[1]}`)) out.push(`LFO ${m[1]} is not modulating anything yet`);
    if ((m = /^osc([AB])\.unison\.(detune|width|blend)$/.exec(id)) && getPath(p, `osc${m[1]}.unison.count`) <= 1) out.push(`Oscillator ${m[1]} has one unison voice, so ${m[2]} does nothing until it has more`);
    if ((m = /^filter([12])\.(cutoff|res|type|drive)$/.exec(id)) && !getPath(p, `filter${m[1]}.on`)) out.push(`Filter ${m[1]} is off, so this is not heard until it is on`);
    if ((m = /^osc([ABC])\.route$/.exec(id)) && getPath(p, `osc${m[1]}.on`)) {
      const r = getPath(p, id);
      for (const f of ['filter1', 'filter2']) if ((r === f || r === 'both') && !getPath(p, `${f}.on`)) out.push(`Filter ${f.slice(-1)} is off, so Oscillator ${m[1]} passes through it unfiltered`);
    }
  }
  return [...new Set(out)];
}
