// Validator and resolver. Turns a list of operations into concrete writes against a
// patch, or rejects each one with a reason. Nothing is clamped silently and
// nothing is randomised.
//
// Operation shape (all paths produce this):
//   { op: 'set'|'nudge'|'enable'|'disable'|'insert'|'remove'|'moveSlot'|'route'|'modulate'|'addRow'|'updateRow'|'removeRow'|'move'|'undo',
//     target, value, amount, unit, with, module, bus, toBus, position, band, splitterIndex, index, source, aux, curve, bypass, from, to, name, strength }
//
// validateAndResolve(ops, schema, patch, { maxStage }) ->
//   { accepted: [{ op, writes: [{ id, from, to }], structural, stage, note }], rejected: [{ op, reason }] }
// applyWrites(patch, accepted) mutates the patch (the probe runs sentences in sequence).

import { ENGINE_BUSES, MAX_SLOTS, MAX_ROWS } from './engine-codec.mjs';
export { engineValue, engineRack, engineStatics, ENGINE_BUSES, MAX_SLOTS, MAX_ROWS, targetIndex } from './engine-codec.mjs';

const SLOT_RE = /^fx\.(main|bus1|bus2)\[(\d+)\]\.(.+)$/;
const SLOT_ID_RE = /^fx\.(main|bus1|bus2)\[(\d+)\]$/;
const SLOT_BY_TYPE = /^fx\.(main|bus1|bus2)\[([a-z_]+)\]\.(.+)$/; // fx.main[compressor].ratio: the first compressor on main, resolved now
const ROW_RE = /^matrix\[(\d+)\]\.(.+)$/;
const ROW_ID_RE = /^matrix\[(\d+)\]$/;
const SPLITTER_MAX_BAND = { splitter_lh: 2, splitter_lmh: 3, splitter_ms: 2 };

export function isSplitterType(type, schema) {
  return type in SPLITTER_MAX_BAND || schema?.templates?.[type]?.kind === 'splitter';
}
function maxBandForSplitter(type) {
  return SPLITTER_MAX_BAND[type] ?? 0;
}
function totalSlots(patch) {
  return ENGINE_BUSES.reduce((n, b) => n + (patch?.fx?.[b]?.length ?? 0), 0);
}
function findOwningSplitter(list, idx, schema) {
  for (let j = idx - 1; j >= 0; j--) {
    if ((Number(list[j]?.band) || 0) > 0) continue;
    return isSplitterType(list[j]?.type, schema) ? list[j] : null;
  }
  return null;
}

export function defaultPatch(schema) {
  const patch = { fx: { main: [], bus1: [], bus2: [] }, matrix: [] };
  for (const q of schema.params) setPath(patch, q.id, q.def);
  return patch;
}

export function getPath(obj, id) {
  return id.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
export function setPath(obj, id, v) {
  const ks = id.split('.'); let o = obj;
  for (const k of ks.slice(0, -1)) { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  o[ks.at(-1)] = v;
}

// Find the schema definition for an id, static or slot/row template.
export function lookup(schema, id, patch) {
  const t = SLOT_BY_TYPE.exec(id);
  if (t) { const i = patch.fx[t[1]].findIndex((x) => x.type === t[2]); if (i < 0) return { error: `no ${t[2]} on ${t[1]}` }; id = `fx.${t[1]}[${i}].${t[3]}`; }
  let m = SLOT_RE.exec(id);
  if (m) {
    const slot = patch.fx[m[1]][Number(m[2])];
    if (!slot) return { error: `no module in ${m[1]} slot ${m[2]}` };
    const tpl = schema.templates[slot.type];
    const def = tpl?.params[m[3]];
    if (!def) return { error: `${slot.type} has no parameter ${m[3]}` };
    return { def: { ...def, id, name: `${tpl.name} ${m[3]}`, module: `fx.${m[1]}[${m[2]}]`, stage: tpl.stage, modulatable: def.type === 'float' || def.type === 'int' }, slot, read: () => slot.params[m[3]], write: (v) => { slot.params[m[3]] = v; } };
  }
  m = ROW_RE.exec(id);
  if (m) {
    const row = patch.matrix[Number(m[1])];
    if (!row) return { error: `no matrix row ${m[1]}` };
    const def = schema.templates.matrixRow.params[m[2]];
    if (!def) return { error: `matrix rows have no field ${m[2]}` };
    return { def: { ...def, id, name: `matrix row ${m[1]} ${m[2]}`, module: `matrix[${m[1]}]`, stage: 1, modulatable: false }, read: () => row[m[2]], write: (v) => { row[m[2]] = v; } };
  }
  const def = schema.params.find((q) => q.id === id);
  if (!def) return { error: `unknown parameter ${id}` };
  return { def, read: () => getPath(patch, id), write: (v) => setPath(patch, id, v) };
}

function num(v) { if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/[^0-9.+\-eE]/g, '')); return Number.isFinite(n) ? n : null; }
export function toNorm(def, x) {
  const { min, max, scale } = def;
  if (scale === 'log') return (Math.log(x) - Math.log(min)) / (Math.log(max) - Math.log(min));
  if (scale === 'fourthRoot') return Math.pow((x - min) / (max - min), 0.25);
  return (x - min) / (max - min);
}
export function fromNorm(def, t) {
  const { min, max, scale } = def;
  if (scale === 'log') return Math.exp(Math.log(min) + t * (Math.log(max) - Math.log(min)));
  if (scale === 'fourthRoot') return min + Math.pow(t, 4) * (max - min);
  return min + t * (max - min);
}
function coerceValue(def, v, schema) {
  switch (def.type) {
    case 'bool': {
      if (typeof v === 'boolean') return v ? 1 : 0;
      const s = String(v).toLowerCase();
      if (['1', 'true', 'on', 'yes'].includes(s)) return 1;
      if (['0', 'false', 'off', 'no'].includes(s)) return 0;
      return { error: `${def.id} wants on or off, got ${v}` };
    }
    case 'enum': {
      const s = String(v).toLowerCase().replace(/[\s-]+/g, '_');
      const hit = def.enum.find((e) => String(e).toLowerCase() === s);
      return hit ?? { error: `${def.id} must be one of ${def.enum.join(', ')}, got ${v}` };
    }
    case 'catalog': {
      const cat = schema.catalogs[def.catalog] ?? [];
      const s = String(v).toLowerCase().trim();
      const hit = cat.find((c) => c.id === s.replace(/[\s-]+/g, '_') || (c.aliases ?? []).includes(s) || (c.name ?? '').toLowerCase() === s);
      return hit ? hit.id : { error: `${def.id}: no ${def.catalog} entry called ${v}` };
    }
    case 'string': return String(v);
    case 'paramRef': return String(v);
    case 'int': { const n = num(v); if (n == null) return { error: `${def.id} wants a number, got ${v}` }; return Math.round(n); }
    default: { const n = num(v); if (n == null) return { error: `${def.id} wants a number, got ${v}` }; return n; }
  }
}
function inRange(def, n) {
  if (['bool', 'enum', 'catalog', 'string', 'paramRef'].includes(def.type)) return true;
  return n >= def.min - 1e-9 && n <= def.max + 1e-9;
}
const UNIT_SHOWN = { hz: 'Hz', db: 'dB', ms: 'ms', semitones: 'semitones', octaves: 'octaves', cents: 'cents', voices: 'voices', degrees: 'degrees', grains: 'grains' };
const VALUE_SHOWN = { lp_12: '12 dB low pass', lp_24: '24 dB low pass', hp_12: '12 dB high pass', hp_24: '24 dB high pass', bp_12: 'band pass', ladder: 'ladder', acid_ladder: 'acid-style diode ladder', diode_ladder: 'diode ladder', ladder_dirty: 'dirty ladder', cmos: 'CMOS filter', comb: 'comb', comb_2: 'comb 2', diffusor: 'diffusor', dj_mixer: 'DJ filter', exp_mm: 'Exp multimode', exp_bpf: 'Exp bandpass', formant: 'formant',
  soft_clip: 'soft clip', hard_clip: 'hard clip', diode1: 'silicon diode', diode2: 'germanium diode', lin_fold: 'linear fold', sin_fold: 'sine fold', zero_square: 'zero square', asym: 'asymmetric', x_shaper: 'X shaper', x_shaper2: 'X shaper 2', sine_shaper: 'sine shaper', downsample: 'downsample (bitcrush)', pingpong: 'ping pong', tap_tap: 'tap tap', default_shapes: 'Default Shapes', fm_bell: 'FM Bell', vocal_formant: 'Vocal Formant', analog_saw_pwm: 'Analog Saw PWM', sub_chest: 'Sub Chest', saw_up: 'saw up', saw_down: 'saw down', drawn: '8-step wonky', lorenz: 'Lorenz chaos', rossler: 'Rossler chaos', path: '2D path', direct: 'straight out', main: 'Main', bus1: 'Bus 1', bus2: 'Bus 2' };
export const NICE = (m) => String(m).replace(/^filter(\d)$/, 'Filter $1').replace(/^lfo(\d+)$/, 'LFO $1').replace(/^env(\d)$/, 'Envelope $1').replace(/^osc([ABC])$/, 'Oscillator $1').replace(/^macro(\d)$/, 'Macro $1').replace(/^sub$/, 'the sub').replace(/^noise$/, 'the noise').replace(/^arp$/, 'Arp').replace(/^clip$/, 'Clip');
export function shown(def, v) {
  if (def?.type === 'bool') return v ? 'on' : 'off';
  if (typeof v === 'string') return VALUE_SHOWN[v] ?? NICE(v);
  return fmt(def, v);
}
export function fmt(def, v) {
  if (typeof v !== 'number') return String(v);
  const r = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100;
  return def.unit ? `${r} ${UNIT_SHOWN[def.unit] ?? def.unit}` : String(r);
}

// What "by N percent" and "double" can mean for a parameter. 'scale': a time, frequency, count or ratio, changed in
// proportion to its value. 'points': a 0 to 1 (or -1 to 1) amount, moved by N hundredths.
// 'additive': dB, pitch and angles, where a percentage has no size. 'choice' and 'switch' move in steps or not at all.
const ADDITIVE = ['db', 'semitones', 'octaves', 'cents', 'degrees'];
export function relativeKind(def) {
  if (def.type === 'bool') return 'switch';
  if (def.type !== 'float' && def.type !== 'int') return 'choice';
  if (ADDITIVE.includes(def.unit)) return 'additive';
  if (def.unit == null && def.min >= -1 && def.max <= 1) return 'points';
  return 'scale';
}

// A range end in round words: 32000 ms is "32 s", 20000 Hz is "20 kHz".
function limitShown(def, v) {
  if (def.unit === 'ms' && v >= 1000) return `${Math.round(v / 10) / 100} s`;
  if (def.unit === 'hz' && v >= 1000) return `${Math.round(v / 10) / 100} kHz`;
  return fmt(def, v);
}

// Relative amount -> absolute target value.
function resolveNudge(def, cur, amount, unit, minStep) {
  const a = num(amount); if (a == null) return { error: `nudge amount is not a number: ${amount}` };
  const u = (unit ?? '').toLowerCase();
  // "by N percent" said by the user; 'percent' below is the step unit of the grammar and the moves.
  if (u === 'by percent') {
    const kind = relativeKind(def);
    if (kind === 'scale') return { to: cur * (1 + a / 100) };
    if (kind === 'points') return { to: cur + a / 100 };
    return { error: `${def.name ?? def.id} cannot change by a percentage${def.unit ? `; give the amount in ${UNIT_SHOWN[def.unit] ?? def.unit}` : ''}` };
  }
  if (def.type === 'enum') {
    const i = def.enum.indexOf(cur); const j = Math.max(0, Math.min(def.enum.length - 1, i + Math.round(a)));
    return { to: def.enum[j] };
  }
  if (['catalog', 'bool', 'string', 'paramRef'].includes(def.type)) return { error: `${def.id} cannot be nudged` };
  if (u === 'percent' || u === '%') return { to: fromNorm(def, Math.min(1, Math.max(0, toNorm(def, cur) + a / 100))) };
  if (u === 'octaves' || u === 'octave') {
    if (def.unit === 'octaves') return { to: cur + a };
    if (def.unit === 'semitones') return { to: cur + a * 12 };
    if (def.unit === 'hz') return { to: cur * Math.pow(2, a) };
    return { error: `${def.id} is not in octaves, semitones or Hz` };
  }
  if (u === 'semitones' || u === 'semitone' || u === 'st') {
    if (def.unit === 'semitones') return { to: cur + a };
    if (def.unit === 'octaves') return { to: cur + a / 12 };
    if (def.unit === 'hz') return { to: cur * Math.pow(2, a / 12) };
    return { error: `${def.id} is not a pitch parameter` };
  }
  if (u === 'cents') { if (def.unit === 'cents') return { to: cur + a }; return { error: `${def.id} is not in cents` }; }
  if (u === 'x' || u === 'ratio') {
    if (a <= 0) return { error: `ratio must be positive, got ${a}` };
    let to = cur * a;
    if (a > 1 && minStep) to = Math.max(to, cur + minStep);
    return { to };
  }
  if (u === 'db') {
    if (def.unit === 'db') return { to: cur + a };
    if (def.unit == null && def.max === 1 && def.min === 0) return { to: Math.min(1, Math.max(0, cur * Math.pow(10, a / 20))) };
    return { error: `${def.id} is not in dB` };
  }
  if (u === '' || u === 'steps' || u === def.unit) return { to: cur + a };
  return { error: `${def.id} is in ${def.unit ?? 'plain units'}, not ${u}` };
}

// The engine's truth, from the built flags in params.json (gen-schema.mjs BUILT block). A sentence
// that reaches for something unbuilt is answered "not built yet", never echoed as a change.
function unbuilt(def, value, opts) {
  if (opts.allowUnbuilt) return null;
  if (def.implemented === false) return `${def.name ?? def.id} is not built yet`;
  if (value !== undefined && Array.isArray(def.builtValues) && !def.builtValues.includes(value)) return `${def.name ?? def.id} "${value}" is not built yet (built: ${def.builtValues.join(', ')})`;
  return null;
}

// Runs a change to the rack (insert, remove, reorder) and keeps every matrix row on the module it moved before:
// its target follows the module to its new index, and a row whose module is gone is removed.
export function keepRowsOnSlots(patch, change) {
  const held = (patch.matrix ?? []).map((r) => { const m = SLOT_RE.exec(String(r.target)); return m ? { row: r, slot: patch.fx[m[1]]?.[Number(m[2])], key: m[3] } : null; });
  change();
  const gone = new Set();
  held.forEach((h) => {
    if (!h) return;
    for (const b of ENGINE_BUSES) { const i = (patch.fx[b] ?? []).indexOf(h.slot); if (i >= 0) { h.row.target = `fx.${b}[${i}].${h.key}`; return; } }
    gone.add(h.row);
  });
  if (gone.size) patch.matrix = patch.matrix.filter((r) => !gone.has(r));
}

// The values a choice control may offer for an enum or catalog definition: the built ones only.
export function builtChoices(schema, def) {
  if (!def) return [];
  const all = def.type === 'catalog' ? (schema.catalogs[def.catalog] ?? []).map((c) => c.id) : (def.enum ?? []);
  return Array.isArray(def.builtValues) ? all.filter((v) => def.builtValues.includes(v)) : all;
}

// A source the engine evaluates per voice (envelopes, velocity, note...) reaches only targets it reads per
// voice (modPerVoice, generated from gen-schema.mjs). Into any other target the row would do nothing.
export function perVoiceMismatch(schema, sources, def) {
  const perVoice = schema.catalogs.modSourcesPerVoice ?? [];
  const src = sources.find((x) => x && x !== 'none' && perVoice.includes(x));
  if (!src || !def?.modTarget || def.modPerVoice) return null;
  return `${NICE(src)} works per note, and ${def.name ?? def.id} is shared by all notes, so ${NICE(src)} cannot move ${def.name ?? def.id}`;
}

// All modulatable targets in the current patch: built static parameters plus built float parameters
// on active rack slots (across main, bus1, bus2 up to MAX_SLOTS).
export function modTargets(schema, patch, opts = {}) {
  const out = [];
  for (const q of schema?.params ?? []) {
    if (opts.allowUnbuilt ? !q.modulatable : q.modTarget !== true) continue;
    out.push({ id: q.id, name: q.name ?? q.id, module: q.module, modPerVoice: !!q.modPerVoice, def: q });
  }
  let flat = 0;
  for (const bus of ENGINE_BUSES) {
    const list = patch?.fx?.[bus] ?? [];
    for (let i = 0; i < list.length && flat < MAX_SLOTS; i++, flat++) {
      const slot = list[i];
      const tpl = schema?.templates?.[slot?.type];
      if (!tpl || tpl.kind === 'matrix') continue;
      for (const [key, d] of Object.entries(tpl.params ?? {})) {
        const ok = opts.allowUnbuilt ? (d.type === 'float' || d.type === 'int') : d.modTarget === true;
        if (!ok) continue;
        const id = `fx.${bus}[${i}].${key}`;
        const name = `${tpl.name} ${key}`;
        out.push({
          id, name, module: `fx.${bus}[${i}]`, bus, slotIndex: i, slotType: slot.type, paramKey: key,
          modPerVoice: false, def: { ...d, id, name, stage: tpl.stage, modulatable: true },
        });
      }
    }
  }
  return out;
}

function resolveModSource(schema, raw, opts, allowNone = false) {
  const s = String(raw ?? '').replace(/\s+/g, '').toLowerCase();
  if (allowNone && (s === '' || s === 'none')) return { id: 'none' };
  const hit = (schema.catalogs?.modSources ?? []).find((x) => x.toLowerCase() === s);
  if (!hit) return { error: `no modulation source ${raw}` };
  if (!opts.allowUnbuilt && schema.catalogs?.modSourcesBuilt && !schema.catalogs.modSourcesBuilt.includes(hit)) {
    return { error: `${hit} as a modulation source is not built yet` };
  }
  return { id: hit };
}
function resolveModTarget(schema, patch, target, opts, maxStage) {
  const L = lookup(schema, target, patch);
  if (L.error) return { error: L.error };
  if (!L.def.modulatable) return { error: `${L.def.id} cannot be modulated` };
  if (!opts.allowUnbuilt && L.def.modTarget !== true) return { error: `modulating ${L.def.name ?? L.def.id} is not built yet` };
  if (L.def.stage > maxStage) return { error: `${L.def.id} is stage ${L.def.stage}` };
  return { L };
}
function parseMatrixFloat(raw, fieldName, fallback) {
  const v = raw == null ? fallback : num(raw);
  if (v == null || !Number.isFinite(v) || v < -1 || v > 1) return { error: `modulation ${fieldName} must be -1 to 1, got ${raw}` };
  return { value: v };
}
function parseMatrixBool(raw, fallback) {
  if (raw == null) return { value: fallback };
  const c = coerceValue({ id: 'matrix.bypass', type: 'bool' }, raw, null);
  return c?.error ? { error: c.error } : { value: c };
}

export function validateAndResolve(ops, schema, patch, opts = {}) {
  const maxStage = opts.maxStage ?? 3;
  const accepted = []; const rejected = [];
  const reject = (op, reason) => rejected.push({ op, reason });
  // Each accepted operation is applied to the patch at once (unless opts.apply === false),
  // so "wider, heartbeat centred" sees the Utility the first move inserted.
  const acceptedPush = accepted.push.bind(accepted);
  accepted.push = (entry) => { if (opts.apply !== false && !entry.applied) { applyWrites(patch, [entry]); entry.applied = true; } return acceptedPush(entry); };

  for (const op of ops) {
    try {
      switch (op.op) {
        case 'undo': accepted.push({ op, writes: [], structural: 'undo', stage: 1, note: 'one sentence back' }); break;

        case 'set': case 'nudge': {
          const L = lookup(schema, op.target, patch); if (L.error) { reject(op, L.error); break; }
          const def = L.def;
          if (def.stage > maxStage) { reject(op, `${def.id} is stage ${def.stage}, not in this build`); break; }
          const cur = L.read();
          let to;
          if (op.op === 'set') {
            const c = coerceValue(def, op.value, schema); if (c?.error) { reject(op, c.error); break; } to = c;
            const nb = unbuilt(def, to, opts); if (nb) { reject(op, nb); break; }
            const rm = ROW_RE.exec(def.id);
            if (rm) {
              const row = patch.matrix[Number(rm[1])];
              const field = rm[2];
              if (field === 'source') {
                const sr = resolveModSource(schema, to, opts, false); if (sr.error) { reject(op, sr.error); break; }
                to = sr.id;
                const tL = lookup(schema, row.target, patch);
                const why = perVoiceMismatch(schema, [to, row.aux], tL.error ? null : tL.def); if (why) { reject(op, why); break; }
              } else if (field === 'aux') {
                const ar = resolveModSource(schema, to, opts, true); if (ar.error) { reject(op, ar.error); break; }
                to = ar.id;
                const tL = lookup(schema, row.target, patch);
                const why = perVoiceMismatch(schema, [row.source, to], tL.error ? null : tL.def); if (why) { reject(op, why); break; }
              } else if (field === 'target') {
                const tr = resolveModTarget(schema, patch, to, opts, maxStage); if (tr.error) { reject(op, tr.error); break; }
                to = tr.L.def.id;
                const why = perVoiceMismatch(schema, [row.source, row.aux], tr.L.def); if (why) { reject(op, why); break; }
              }
            }
          } else {
            const nb = unbuilt(def, undefined, opts); if (nb) { reject(op, nb); break; }
            const r = resolveNudge(def, cur, op.amount, op.unit, num(op.minStep)); if (r.error) { reject(op, r.error); break; } to = r.to;
            if (def.type === 'int') to = Math.round(to);
          }
          let limit = '';
          if (op.op === 'nudge' && typeof to === 'number' && !inRange(def, to)) { to = Math.min(def.max, Math.max(def.min, to)); limit = ` (at its ${to >= def.max ? 'maximum' : 'minimum'} of ${limitShown(def, to)})`; }
          if (!inRange(def, to)) { reject(op, `${def.id} out of range: ${fmt(def, to)} (allowed ${def.min} to ${def.max}${def.unit ? ' ' + def.unit : ''})`); break; }
          if (op.op === 'nudge' && to === cur) { reject(op, `${def.name} is already at its ${to >= def.max ? 'maximum' : 'minimum'} (${fmt(def, cur)})`); break; }
          if (op.op === 'set' && to === cur) { accepted.push({ op, writes: [], stage: def.stage, same: true, note: `${def.name} is already ${shown(def, to)}` }); break; }
          accepted.push({ op, writes: [{ id: def.id, from: cur, to }], stage: def.stage, note: `${def.name}: ${shown(def, cur)} to ${shown(def, to)}${limit}` });
          break;
        }

        case 'enable': case 'disable': {
          const onId = `${op.target}.on`;
          const L = lookup(schema, onId, patch); if (L.error) { reject(op, `${op.target} is not a module that can be switched (${L.error})`); break; }
          if (L.def.stage > maxStage) { reject(op, `${op.target} is stage ${L.def.stage}`); break; }
          { const nb = unbuilt(L.def, undefined, opts); if (nb) { reject(op, nb.replace(' on is', ' is')); break; } }
          const writes = [{ id: onId, from: L.read(), to: op.op === 'enable' ? 1 : 0 }];
          let bad = null;
          for (const [k, v] of Object.entries(op.with ?? {})) {
            const W = lookup(schema, `${op.target}.${k}`, patch); if (W.error) { bad = W.error; break; }
            const c = coerceValue(W.def, v, schema); if (c?.error) { bad = c.error; break; }
            if (!inRange(W.def, c)) { bad = `${W.def.id} out of range`; break; }
            const nb = unbuilt(W.def, c, opts); if (nb) { bad = nb; break; }
            writes.push({ id: W.def.id, from: W.read(), to: c });
          }
          if (bad) { reject(op, bad); break; }
          const withNote = writes.slice(1).map((w) => { const d = lookup(schema, w.id, patch).def; return w.id.endsWith('.type') ? shown(d, w.to) : `${w.id.split('.').at(-1)} ${shown(d, w.to)}`; }).join(', ');
          const withJoin = writes[1]?.id.endsWith('.type') ? ' as a ' : ', ';
          accepted.push({ op, writes, structural: op.op, stage: L.def.stage, note: `${NICE(op.target)} ${op.op === 'enable' ? 'on' : 'off'}${withNote ? withJoin + withNote : ''}`.replace(/^the /, 'The ') });
          break;
        }

        case 'insert': {
          const tpl = schema.templates[op.module];
          if (!tpl || tpl.kind === 'matrix') { reject(op, `no rack module called ${op.module}`); break; }
          if (tpl.stage > maxStage) { reject(op, `${op.module} is stage ${tpl.stage}`); break; }
          if (!opts.allowUnbuilt && tpl.implemented === false) { reject(op, `${tpl.name} is not built yet`); break; }
          const bus = op.bus ?? 'main'; if (!schema.buses.includes(bus)) { reject(op, `no bus ${bus}`); break; }
          if (!opts.allowUnbuilt && schema.busesBuilt && !schema.busesBuilt.includes(bus)) { reject(op, `${bus} is not built yet (only main)`); break; }
          if (totalSlots(patch) >= MAX_SLOTS) { reject(op, `FX rack limit reached (${MAX_SLOTS} slots across all buses)`); break; }
          const list = patch.fx[bus];
          const band = op.band == null ? 0 : op.band;
          if (!Number.isInteger(band) || band < 0) { reject(op, `invalid band ${op.band}`); break; }
          if (band > 0) {
            if (isSplitterType(op.module, schema)) { reject(op, `${tpl.name} cannot be placed inside a splitter band`); break; }
            if (op.splitterIndex != null) {
              const sp = Number.isInteger(op.splitterIndex) ? list[op.splitterIndex] : null;
              if (!sp || !isSplitterType(sp.type, schema)) { reject(op, `no splitter in ${bus} slot ${op.splitterIndex}`); break; }
              const maxBand = maxBandForSplitter(sp.type);
              if (band > maxBand) { reject(op, `${sp.type} has bands 1 to ${maxBand}, got ${band}`); break; }
            }
          }
          let idx;
          if (op.position === 'start') {
            idx = 0;
          } else if (op.position === 'end') {
            idx = list.length;
          } else if (op.position != null) {
            if (!Number.isInteger(op.position) || op.position < 0 || op.position > list.length) { reject(op, `invalid rack position ${op.position} on ${bus}`); break; }
            idx = op.position;
          } else if (band > 0 && op.splitterIndex != null) {
            let ins = op.splitterIndex + 1;
            while (ins < list.length && (Number(list[ins].band) || 0) > 0) ins++;
            idx = ins;
          } else {
            idx = list.length;
          }
          if (band > 0 && op.splitterIndex == null) {
            const owner = findOwningSplitter(list, idx, schema);
            if (!owner) { reject(op, `band ${band} requires a splitter before ${bus} slot ${idx}`); break; }
            const maxBand = maxBandForSplitter(owner.type);
            if (band > maxBand) { reject(op, `${owner.type} has bands 1 to ${maxBand}, got ${band}`); break; }
          }
          const params = {}; let bad = null;
          for (const [k, d] of Object.entries(tpl.params)) params[k] = d.def;
          for (const [k, v] of Object.entries(op.with ?? {})) {
            const d = tpl.params[k]; if (!d) { bad = `${op.module} has no parameter ${k}`; break; }
            const c = coerceValue(d, v, schema); if (c?.error) { bad = c.error; break; }
            if (!inRange(d, c)) { bad = `${op.module}.${k} out of range: ${c}`; break; }
            const nb = unbuilt({ ...d, name: `${tpl.name} ${k}` }, c, opts); if (nb) { bad = nb; break; }
            params[k] = c;
          }
          if (bad) { reject(op, bad); break; }
          const slot = band > 0 ? { type: op.module, band, params } : { type: op.module, params };
          accepted.push({ op, writes: [], structural: { insert: { bus, index: idx, slot } }, stage: tpl.stage,
            note: `${tpl.name} added${bus === 'main' ? '' : ' on ' + bus}${band > 0 ? ` (band ${band})` : ''}${Object.keys(op.with ?? {}).length ? ', ' + Object.entries(params).filter(([k]) => k in (op.with ?? {})).map(([k, v]) => tpl.params[k].type === 'bool' ? `${k} ${v ? 'on' : 'off'}` : (tpl.params[k].type === 'enum' && ['mode', 'type'].includes(k) ? shown(tpl.params[k], v) : `${k} ${shown(tpl.params[k], v)}`)).join(', ') : ''}` });
          break;
        }

        case 'remove': {
          const rowM = op.target ? (ROW_ID_RE.exec(op.target) ?? ROW_RE.exec(op.target)) : null;
          if (rowM) {
            const i = Number(rowM[1]);
            if (!patch.matrix[i]) { reject(op, `no matrix row ${i}`); break; }
            accepted.push({ op, writes: [], structural: { removeRow: i }, stage: 1, note: `matrix row ${i} removed` });
            break;
          }
          const slotM = op.target ? SLOT_ID_RE.exec(op.target) : null;
          if (slotM || op.index != null) {
            const bus = slotM ? slotM[1] : (op.bus ?? 'main');
            const index = slotM ? Number(slotM[2]) : op.index;
            if (!schema.buses.includes(bus)) { reject(op, `no bus ${bus}`); break; }
            const list = patch.fx[bus] ?? [];
            if (!Number.isInteger(index) || index < 0 || index >= list.length) { reject(op, `no module in ${bus} slot ${index}`); break; }
            const slot = list[index];
            const tplName = schema.templates[slot.type]?.name ?? slot.type;
            accepted.push({ op, writes: [], structural: { remove: { bus, index, wasSplitter: isSplitterType(slot.type, schema) } }, stage: 1, note: `${tplName} removed from ${bus} slot ${index}` });
            break;
          }
          const bus = op.bus ?? null;
          if (bus && !schema.buses.includes(bus)) { reject(op, `no bus ${bus}`); break; }
          let found = null;
          for (const b of bus ? [bus] : schema.buses) { const i = patch.fx[b].findIndex((s) => s.type === op.module); if (i >= 0) { found = { bus: b, index: i, wasSplitter: isSplitterType(patch.fx[b][i].type, schema) }; break; } }
          if (!found) { reject(op, `no ${op.module} in the rack to remove`); break; }
          accepted.push({ op, writes: [], structural: { remove: found }, stage: 1, note: `${op.module} removed from ${found.bus} slot ${found.index}` });
          break;
        }

        case 'moveSlot': {
          const bus = op.bus ?? 'main';
          const toBus = op.toBus ?? bus;
          if (!schema.buses.includes(bus)) { reject(op, `no bus ${bus}`); break; }
          if (!schema.buses.includes(toBus)) { reject(op, `no bus ${toBus}`); break; }
          if (!opts.allowUnbuilt && schema.busesBuilt && !schema.busesBuilt.includes(toBus)) { reject(op, `${toBus} is not built yet`); break; }
          const list = patch.fx[bus] ?? [];
          if (!Number.isInteger(op.from) || op.from < 0 || op.from >= list.length) { reject(op, `no module in ${bus} slot ${op.from}`); break; }
          const destList = patch.fx[toBus] ?? [];
          const to = op.to == null && toBus !== bus ? destList.length : op.to;
          const maxTo = toBus === bus ? list.length - 1 : destList.length;
          if (!Number.isInteger(to) || to < 0 || to > maxTo) { reject(op, `invalid destination slot ${op.to} on ${toBus}`); break; }
          const slot = list[op.from];
          const tplName = schema.templates[slot.type]?.name ?? slot.type;
          if (toBus === bus && op.from === to) {
            accepted.push({ op, writes: [], stage: 1, same: true, note: `${tplName} is already in ${bus} slot ${to}` });
            break;
          }
          accepted.push({ op, writes: [], structural: { moveSlot: { bus, from: op.from, toBus, to, wasSplitter: isSplitterType(slot.type, schema) } }, stage: 1,
            note: `${tplName} moved ${toBus === bus ? `from ${bus} slot ${op.from} to ${to}` : `from ${bus} slot ${op.from} to ${toBus} slot ${to}`}` });
          break;
        }

        case 'route': {
          const from = op.from; const to = String(op.to).toLowerCase().replace(/\s+/g, '');
          let L = lookup(schema, `${from}.route`, patch);
          if (L.error && /^filter[12]$/.test(from)) L = lookup(schema, `mix.${from}.route`, patch);
          if (L.error) { reject(op, `${from} has no routing (${L.error})`); break; }
          const c = coerceValue(L.def, to, schema); if (c?.error) { reject(op, c.error); break; }
          { const nb = unbuilt(L.def, c, opts); if (nb) { reject(op, nb); break; } }
          if (L.read() === c) { accepted.push({ op, writes: [], same: true, stage: L.def.stage, note: `${NICE(from)} already goes to ${shown(L.def, c)}` }); break; }
          accepted.push({ op, writes: [{ id: L.def.id, from: L.read(), to: c }], structural: 'route', stage: L.def.stage, note: `${NICE(from)} into ${c === 'both' ? 'both filters' : shown(L.def, c)}` });
          break;
        }

        case 'modulate': {
          const sr = resolveModSource(schema, op.source, opts, false); if (sr.error) { reject(op, sr.error); break; }
          const srcId = sr.id;
          const ar = resolveModSource(schema, op.aux ?? 'none', opts, true); if (ar.error) { reject(op, ar.error); break; }
          const auxId = ar.id;
          const tr = resolveModTarget(schema, patch, op.target, opts, maxStage); if (tr.error) { reject(op, tr.error); break; }
          const L = tr.L;
          { const why = perVoiceMismatch(schema, [srcId, auxId], L.def); if (why) { reject(op, why); break; } }
          const amtR = parseMatrixFloat(op.amount, 'amount', 0.5); if (amtR.error) { reject(op, amtR.error); break; }
          const amount = amtR.value;
          const curveR = parseMatrixFloat(op.curve, 'curve', 0); if (curveR.error) { reject(op, curveR.error); break; }
          const curve = curveR.value;
          const bypassR = parseMatrixBool(op.bypass, 0); if (bypassR.error) { reject(op, bypassR.error); break; }
          const bypass = bypassR.value;
          const existingIdx = patch.matrix.findIndex((r) => r.source === srcId && r.target === L.def.id);
          if (existingIdx >= 0) {
            const row = patch.matrix[existingIdx];
            const prev = row.amount;
            const writes = [];
            const keepAmt = (op.atLeast && Math.abs(prev) >= Math.abs(amount)) || (op.minAmount != null && Math.abs(prev) >= op.minAmount);
            if (!keepAmt && amount !== prev) writes.push({ id: `matrix[${existingIdx}].amount`, from: prev, to: amount });
            const nextBypass = op.unbypass ? 0 : (op.bypass != null ? bypass : (row.bypass ? 1 : 0));
            if (nextBypass !== (row.bypass ? 1 : 0)) writes.push({ id: `matrix[${existingIdx}].bypass`, from: row.bypass ? 1 : 0, to: nextBypass });
            if (op.curve != null && curve !== (row.curve ?? 0)) writes.push({ id: `matrix[${existingIdx}].curve`, from: row.curve ?? 0, to: curve });
            if (op.aux != null && auxId !== (row.aux ?? 'none')) writes.push({ id: `matrix[${existingIdx}].aux`, from: row.aux ?? 'none', to: auxId });
            if (!writes.length) {
              accepted.push({ op, writes: [], same: true, stage: 1, note: `${NICE(srcId)} already moves ${L.def.name} by ${Math.round(prev * 100)} percent` });
              break;
            }
            const nextAmt = writes.find((w) => w.id.endsWith('.amount'))?.to ?? prev;
            accepted.push({ op, writes, stage: 1, note: `${NICE(srcId)} on ${L.def.name}: ${Math.round(prev * 100)} to ${Math.round(nextAmt * 100)} percent` });
            break;
          }
          if (patch.matrix.length >= MAX_ROWS) { reject(op, `Matrix row limit reached (${MAX_ROWS})`); break; }
          const srcStage = /^lfo(\d+)$/.test(srcId) && Number(srcId.slice(3)) > 4 ? 2 : 1;
          accepted.push({ op, writes: [], structural: { addRow: { source: srcId, target: L.def.id, amount, curve, aux: auxId, bypass } }, stage: Math.max(L.def.stage, srcStage),
            note: `${NICE(srcId)} moves ${L.def.name} by ${Math.round(amount * 100)} percent` });
          break;
        }

        case 'addRow': {
          if (patch.matrix.length >= MAX_ROWS) { reject(op, `Matrix row limit reached (${MAX_ROWS})`); break; }
          const sr = resolveModSource(schema, op.source ?? 'lfo1', opts, false); if (sr.error) { reject(op, sr.error); break; }
          const srcId = sr.id;
          const ar = resolveModSource(schema, op.aux ?? 'none', opts, true); if (ar.error) { reject(op, ar.error); break; }
          const auxId = ar.id;
          const tr = resolveModTarget(schema, patch, op.target ?? 'filter1.cutoff', opts, maxStage); if (tr.error) { reject(op, tr.error); break; }
          const L = tr.L;
          { const why = perVoiceMismatch(schema, [srcId, auxId], L.def); if (why) { reject(op, why); break; } }
          const amtR = parseMatrixFloat(op.amount, 'amount', 0.25); if (amtR.error) { reject(op, amtR.error); break; }
          const curveR = parseMatrixFloat(op.curve, 'curve', 0); if (curveR.error) { reject(op, curveR.error); break; }
          const bypassR = parseMatrixBool(op.bypass, 0); if (bypassR.error) { reject(op, bypassR.error); break; }
          const srcStage = /^lfo(\d+)$/.test(srcId) && Number(srcId.slice(3)) > 4 ? 2 : 1;
          accepted.push({ op, writes: [], structural: { addRow: { source: srcId, target: L.def.id, amount: amtR.value, curve: curveR.value, aux: auxId, bypass: bypassR.value } }, stage: Math.max(L.def.stage, srcStage),
            note: `${NICE(srcId)} moves ${L.def.name} by ${Math.round(amtR.value * 100)} percent` });
          break;
        }

        case 'updateRow': {
          if (!Number.isInteger(op.index) || op.index < 0 || op.index >= patch.matrix.length) { reject(op, `no matrix row ${op.index}`); break; }
          const row = patch.matrix[op.index];
          let nextSource = row.source;
          if (op.source !== undefined) {
            const sr = resolveModSource(schema, op.source, opts, false); if (sr.error) { reject(op, sr.error); break; }
            nextSource = sr.id;
          }
          let nextAux = row.aux ?? 'none';
          if (op.aux !== undefined) {
            const ar = resolveModSource(schema, op.aux, opts, true); if (ar.error) { reject(op, ar.error); break; }
            nextAux = ar.id;
          }
          let nextTarget = row.target;
          let targetDef = null;
          if (op.target !== undefined) {
            const tr = resolveModTarget(schema, patch, op.target, opts, maxStage); if (tr.error) { reject(op, tr.error); break; }
            nextTarget = tr.L.def.id;
            targetDef = tr.L.def;
          } else {
            const tL = lookup(schema, row.target, patch);
            targetDef = tL.error ? null : tL.def;
          }
          if (op.source !== undefined || op.aux !== undefined || op.target !== undefined) {
            const why = perVoiceMismatch(schema, [nextSource, nextAux], targetDef); if (why) { reject(op, why); break; }
          }
          const amtR = parseMatrixFloat(op.amount, 'amount', row.amount); if (amtR.error) { reject(op, amtR.error); break; }
          const curveR = parseMatrixFloat(op.curve, 'curve', row.curve ?? 0); if (curveR.error) { reject(op, curveR.error); break; }
          const bypassR = parseMatrixBool(op.bypass, row.bypass ? 1 : 0); if (bypassR.error) { reject(op, bypassR.error); break; }
          const writes = [];
          if (nextSource !== row.source) writes.push({ id: `matrix[${op.index}].source`, from: row.source, to: nextSource });
          if (nextTarget !== row.target) writes.push({ id: `matrix[${op.index}].target`, from: row.target, to: nextTarget });
          if (amtR.value !== row.amount) writes.push({ id: `matrix[${op.index}].amount`, from: row.amount, to: amtR.value });
          if (curveR.value !== (row.curve ?? 0)) writes.push({ id: `matrix[${op.index}].curve`, from: row.curve ?? 0, to: curveR.value });
          if (nextAux !== (row.aux ?? 'none')) writes.push({ id: `matrix[${op.index}].aux`, from: row.aux ?? 'none', to: nextAux });
          if (bypassR.value !== (row.bypass ? 1 : 0)) writes.push({ id: `matrix[${op.index}].bypass`, from: row.bypass ? 1 : 0, to: bypassR.value });
          if (!writes.length) {
            accepted.push({ op, writes: [], same: true, stage: 1, note: `matrix row ${op.index} unchanged` });
            break;
          }
          accepted.push({ op, writes, stage: 1, note: `matrix row ${op.index} updated (${NICE(nextSource)} to ${targetDef?.name ?? nextTarget})` });
          break;
        }

        case 'removeRow': {
          let idx = -1;
          if (op.index != null) {
            if (!Number.isInteger(op.index) || op.index < 0 || op.index >= patch.matrix.length) { reject(op, `no matrix row ${op.index}`); break; }
            idx = op.index;
          } else if (op.source != null && op.target != null) {
            const sNorm = String(op.source).replace(/\s+/g, '').toLowerCase();
            const srcId = (schema.catalogs?.modSources ?? []).find((x) => x.toLowerCase() === sNorm) ?? String(op.source);
            const tL = lookup(schema, op.target, patch);
            const tgtId = tL.error ? String(op.target) : tL.def.id;
            const auxFilter = op.aux != null ? ((schema.catalogs?.modSources ?? []).find((x) => x.toLowerCase() === String(op.aux).replace(/\s+/g, '').toLowerCase()) ?? String(op.aux)) : null;
            idx = patch.matrix.findIndex((r) => r.source === srcId && r.target === tgtId && (auxFilter == null || (r.aux ?? 'none') === auxFilter));
            if (idx < 0) { reject(op, `no matrix row from ${op.source} to ${op.target}`); break; }
          } else {
            reject(op, 'removeRow requires index or source and target'); break;
          }
          const gone = patch.matrix[idx];
          accepted.push({ op, writes: [], structural: { removeRow: idx }, stage: 1, note: `removed ${NICE(gone.source)} from ${targetName(schema, patch, gone.target)}` });
          break;
        }

        // A macro's job: rows from the macro (or an LFO row the macro scales, as aux) into numbers the engine modulates.
        // Without op.also the macro's earlier rows go, so the sentence describes everything the macro does afterwards.
        case 'macro': {
          const macro = String(op.macro);
          if (!/^macro[1-8]$/.test(macro)) { reject(op, `there is no ${op.macro}; the macros are 1 to 8`); break; }
          const rows = []; let bad = null;
          for (const r of op.rows ?? []) {
            const L = lookup(schema, r.target, patch); if (L.error) { bad = L.error; break; }
            const name = L.def.name ?? L.def.id;
            if (!L.def.modulatable || (!opts.allowUnbuilt && L.def.modTarget !== true)) { bad = `${name} cannot be a macro destination. ${macroRefusalReason(L.def)}`; break; }
            const source = r.source ?? macro; const aux = r.source ? macro : 'none';
            { const why = perVoiceMismatch(schema, [source, aux], L.def); if (why) { bad = why; break; } }
            const amount = num(r.amount);
            if (amount == null || amount < -1 || amount > 1) { bad = `a macro amount is -100 to 100 percent, got ${r.amount}`; break; }
            rows.push({ source, target: L.def.id, amount, curve: 0, aux, bypass: 0, name });
          }
          if (bad) { reject(op, bad); break; }
          const before = macroRowsOf(patch, macro);
          const kept = op.also ? before : [];
          const fresh = rows.filter((r) => !kept.some((k) => k.source === r.source && k.target === r.target && k.aux === r.aux && k.amount === r.amount));
          const gone = op.also ? [] : before.filter((b) => !rows.some((r) => r.source === b.source && r.target === b.target && r.aux === b.aux));
          if (!fresh.length && !gone.length) { accepted.push({ op, writes: [], same: true, stage: 1, note: `${NICE(macro)} already does that` }); break; }
          const after = patch.matrix.length - (op.also ? 0 : before.length) + rows.filter((r) => !patch.matrix.some((x) => x.source === r.source && x.target === r.target && x.aux === r.aux && (op.also || !before.includes(x)))).length;
          if (after > MAX_ROWS) { reject(op, `the modulation matrix holds ${MAX_ROWS} rows and this would need ${after}; clear a macro or remove a row first`); break; }
          const said = rowsWords(rows, macro);
          const was = gone.length ? `; it no longer moves ${[...new Set(gone.map((g) => targetName(schema, patch, g.target)))].join(' or ')}` : '';
          // A macro given a new job is named for it; "also" keeps the name it has.
          const label = String(op.label ?? (rows.length === 1 ? rows[0].name : '') ?? '').slice(0, 24);
          const curName = getPath(patch, `${macro}.name`);
          const rename = !op.also && label && label !== curName ? [{ id: `${macro}.name`, from: curName, to: label }] : [];
          accepted.push({ op, writes: rename, structural: { macroRows: { macro, replace: !op.also, rows: rows.map(({ name, ...r }) => r) } }, stage: 1, note: `${NICE(macro)} ${op.also ? 'also ' : ''}${said}${was}${rename.length ? ` (now called ${label})` : ''}` });
          break;
        }
        case 'clearMacro': {
          const macro = String(op.macro); const before = macroRowsOf(patch, macro);
          if (!before.length) { accepted.push({ op, writes: [], same: true, stage: 1, note: `${NICE(macro)} already moves nothing` }); break; }
          const curName = getPath(patch, `${macro}.name`);
          const rename = curName !== NICE(macro) ? [{ id: `${macro}.name`, from: curName, to: NICE(macro) }] : [];
          accepted.push({ op, writes: rename, structural: { macroRows: { macro, replace: true, rows: [] } }, stage: 1, note: `${NICE(macro)} cleared (it moved ${[...new Set(before.map((b) => targetName(schema, patch, b.target)))].join(' and ')})` });
          break;
        }
        // The name is text for the console and the host, so it is written without the engine's built check.
        case 'nameMacro': {
          const macro = String(op.macro); const name = String(op.name ?? '').trim().slice(0, 24);
          if (!/^macro[1-8]$/.test(macro) || !name) { reject(op, 'a macro name needs a macro from 1 to 8 and some words'); break; }
          const cur = getPath(patch, `${macro}.name`);
          if (cur === name) { accepted.push({ op, writes: [], same: true, stage: 1, note: `${NICE(macro)} is already called ${name}` }); break; }
          accepted.push({ op, writes: [{ id: `${macro}.name`, from: cur, to: name }], stage: 1, note: `${NICE(macro)} is now called ${name}` });
          break;
        }

        case 'move': {
          const name = String(op.name).toLowerCase();
          const expand = MOVES[name];
          if (!expand) { reject(op, `no move called ${op.name}`); break; }
          const strength = op.strength == null ? 1 : Math.max(0.1, Math.min(2, num(op.strength) ?? 1));
          const sub = expand(patch, strength);
          const inner = validateAndResolve(sub, schema, patch, opts);
          if (inner.accepted.length === 0) { reject(op, `move ${name} produced nothing valid: ${inner.rejected.map((r) => r.reason).join('; ')}`); break; }
          const changed = inner.accepted.filter((a) => !a.same);
          accepted.push({ op, applied: opts.apply !== false, writes: inner.accepted.flatMap((a) => a.writes), structural: inner.accepted.map((a) => a.structural).filter((s) => s && typeof s === 'object'), stage: Math.max(...inner.accepted.map((a) => a.stage)),
            note: `${name[0].toUpperCase()}${name.slice(1)}${strength !== 1 ? ` (${strength}x)` : ''}: ` + (changed.length ? changed.map((a) => a.note).join('; ') : 'already there') + (inner.rejected.length ? ` (skipped: ${inner.rejected.map((r) => r.reason).join('; ')})` : '') });
          break;
        }

        case 'skip': reject(op, op.reason); break; // a move clause that cannot apply to this patch, said plainly

        default: reject(op, `unknown op ${op.op}`);
      }
    } catch (e) { reject(op, `validator error: ${e.message}`); }
  }
  return { accepted, rejected };
}

export const macroRowsOf = (patch, macro) => (patch.matrix ?? []).filter((r) => r.source === macro || r.aux === macro);
function targetName(schema, patch, id) { const L = lookup(schema, id, patch); return L.error ? id : (L.def.name ?? id); }
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
// "moves Filter FX cutoff by 50 percent and Filter FX res by 50 percent and sets how far LFO 1 moves ..." for rows with names.
function rowsWords(rows, macro) {
  const pct = (a) => `${Math.round(a * 100)} percent`;
  const direct = rows.filter((r) => r.source === macro).map((r) => `${r.name} by ${pct(r.amount)}`);
  const scaled = rows.filter((r) => r.source !== macro).map((r) => `sets how far ${NICE(r.source)} moves ${r.name} (up to ${pct(r.amount)})`);
  return [...(direct.length ? [`moves ${andList(direct)}`] : []), ...scaled].join(' and ');
}
function macroRefusalReason(def) {
  if (def.type === 'bool') return 'It is a switch, and a macro turns a number.';
  if (def.type === 'enum' || def.type === 'catalog') return 'It is a choice from a list, and a macro turns a number.';
  if (def.type === 'int') return 'It steps in whole numbers, and the engine does not move it from the matrix.';
  return 'The engine does not move it from the matrix.';
}
// What a macro does, in parameter words, read from the patch.
export function describeMacro(schema, patch, macro) {
  const name = getPath(patch, `${macro}.name`);
  const label = `${NICE(macro)}${name && name !== NICE(macro) ? ` (${name})` : ''}`;
  const rows = macroRowsOf(patch, macro);
  if (!rows.length) return `${label} moves nothing yet`;
  return `${label} ${rowsWords(rows.map((r) => ({ ...r, name: targetName(schema, patch, r.target) })), macro)}`;
}

// Named compound moves (Tier 1 vocabulary). Each returns operations scaled by strength. Every operation carries
// the index of the clause it belongs to in MOVE_CLAUSES, so lang/move-cases.mjs can render the move with and
// without each clause and dsp/test/move_render_test.cpp can prove every clause is heard. gen-schema.mjs writes
// the descriptions in params.json from MOVE_CLAUSES.
export const MOVE_CLAUSES = {
  warmer: ['Filter 1 on with the oscillators routed into it when it was off', 'cutoff down a little', 'low EQ up when there is an EQ', 'distortion toward tube when there is one'],
  wider: ['unison detune and width up', 'hyper dimension up', 'bass stays mono'],
  tighter: ['release down', 'sub centred', 'mono below 150 Hz', 'low-mid dip (EQ band 1 at 300 Hz down 3 dB)', 'compressor ratio up (one is added when there is none)'],
  'more growl': ['wavetable toward growl', 'formant filter on Filter 1 with the oscillators routed into it', 'LFO 1 on the cutoff', 'drive up (a tube distortion is added when there is none)'],
  'cleaner low end': ['sub a pure sine', 'main oscillators high-passed at 60 Hz through Filter 2 while the sub skips it', 'mono below 150 Hz'],
  'heartbeat centred': ['sub mono and direct', 'width zero below 150 Hz'],
  brighter: ['Filter 1 cutoff up when Filter 1 is on as a low-pass', 'EQ high band (g2) up 3 dB when Filter 1 is off or is not a low-pass, adding an EQ when there is none and never switching the filter on'],
  darker: ['Filter 1 on with the oscillators routed into it when it was off', 'cutoff down'],
  louder: ['master up'],
  quieter: ['master down'],
  'more analog': ['analog drift and warmth up', 'ladder filter with fat bass compensation', 'RC env curve up'],
  vintage: ['analog drift and warmth up', 'RC envelope curve', 'dirty ladder filter on Filter 1 with the oscillators routed into it', 'subtle pink noise', 'tube saturation'],
};
const tag = (k, ...ops) => ops.map((o) => ({ ...o, clause: k }));
const OSCS = ['oscA', 'oscB', 'oscC'];
// Filter 1 on, with every playing oscillator that goes straight out routed into it.
function feedFilter1(patch, k) {
  const ops = [];
  if (!getPath(patch, 'filter1.on')) ops.push({ op: 'set', target: 'filter1.on', value: 1, clause: k });
  for (const o of OSCS) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: 'filter1', clause: k });
  return ops;
}
// Filter types whose cutoff going up lets more top through.
const LOWPASS = /^(lp_12|lp_24|ladder|acid_ladder|diode_ladder|ladder_dirty)$/;
const cutoffMove = (octaves) => (patch, s) => [...(getPath(patch, 'filter1.on') ? [] : feedFilter1(patch, 0)), ...tag(1, { op: 'nudge', target: 'filter1.cutoff', amount: octaves * s, unit: 'octaves' })];

export const MOVES = {
  warmer: (patch, s) => {
    const ops = cutoffMove(-0.75)(patch, s);
    const e = findSlot(patch, 'eq'); if (e) ops.push(...tag(2, { op: 'nudge', target: `${e}.g1`, amount: 2 * s, unit: 'db' }));
    const d = findSlot(patch, 'distortion'); if (d) ops.push(...tag(3, { op: 'set', target: `${d}.mode`, value: 'tube' }));
    return ops;
  },
  wider: (patch, s) => {
    const ops = [];
    for (const o of OSCS) if (getPath(patch, `${o}.on`)) ops.push(...tag(0, { op: 'nudge', target: `${o}.unison.detune`, amount: 10 * s, unit: 'percent' }, { op: 'nudge', target: `${o}.unison.width`, amount: 15 * s, unit: 'percent' }));
    const h = findSlot(patch, 'hyper'); ops.push(...tag(1, h ? { op: 'nudge', target: `${h}.dimMix`, amount: 15 * s, unit: 'percent' } : { op: 'insert', module: 'hyper', bus: 'main', with: { dimMix: Math.min(1, 0.35 * s) } }));
    const u = findSlot(patch, 'utility'); if (!u) ops.push(...tag(2, { op: 'insert', module: 'utility', bus: 'main', with: { monoBassFreq: 150 } }));
    return ops;
  },
  tighter: (patch, s) => {
    const rel = getPath(patch, 'env1.release'); // 0.6x per step, never below 30 ms, where a release starts to click
    const ops = tag(0, { op: 'set', target: 'env1.release', value: Math.max(Math.min(rel, 30), rel * Math.pow(0.6, s)) });
    ops.push(...tag(1, { op: 'set', target: 'sub.pan', value: 0 }));
    const u = findSlot(patch, 'utility'); ops.push(...tag(2, u ? { op: 'set', target: `${u}.monoBassFreq`, value: 150 } : { op: 'insert', module: 'utility', bus: 'main', with: { monoBassFreq: 150 } }));
    const e = findSlot(patch, 'eq'); ops.push(...tag(3, ...(e ? [{ op: 'set', target: `${e}.f1`, value: 300 }, { op: 'nudge', target: `${e}.g1`, amount: -3 * s, unit: 'db' }] : [{ op: 'insert', module: 'eq', bus: 'main', with: { f1: 300, g1: Math.max(-24, -3 * s), q1: 1 } }])));
    const c = findSlot(patch, 'compressor'); ops.push(...tag(4, c ? { op: 'nudge', target: `${c}.ratio`, amount: 1.5 * s } : { op: 'insert', module: 'compressor', bus: 'main', with: { ratio: 4, threshold: -18 } }));
    return ops;
  },
  'more growl': (patch, s) => {
    const o = getPath(patch, 'oscA.on') ? 'oscA' : 'oscB';
    const ops = tag(0, { op: 'set', target: `${o}.wavetable`, value: 'growl' });
    ops.push(...feedFilter1(patch, 1), ...tag(1, { op: 'set', target: 'filter1.type', value: 'formant' }));
    ops.push(...tag(2, { op: 'modulate', source: 'lfo1', target: 'filter1.cutoff', amount: 0.35 * s, atLeast: true }));
    const d = findSlot(patch, 'distortion'); ops.push(...tag(3, d ? { op: 'nudge', target: `${d}.drive`, amount: 15 * s, unit: 'percent' } : { op: 'insert', module: 'distortion', bus: 'main', with: { mode: 'tube', drive: 0.4 } }));
    return ops;
  },
  'cleaner low end': (patch, s) => {
    const ops = tag(0, { op: 'set', target: 'sub.shape', value: 'sine' }, { op: 'set', target: 'sub.directOut', value: 1 });
    // The sub's direct out skips both filters, so Filter 2 as a 60 Hz high-pass reaches the oscillators and not the sub.
    // In series mode Filter 1's output runs through Filter 2 as well.
    const f2Type = String(getPath(patch, 'filter2.type'));
    if (getPath(patch, 'filters.routing') === 'parallel' && OSCS.some((x) => getPath(patch, `${x}.on`) && getPath(patch, `${x}.route`) === 'filter1')) ops.push({ op: 'skip', reason: 'the filters run in parallel, so the oscillators on Filter 1 were not high-passed', clause: 1 });
    else if (getPath(patch, 'filter2.on') && !/^hp_/.test(f2Type)) ops.push({ op: 'skip', reason: 'Filter 2 is in use, so the oscillators were not high-passed', clause: 1 });
    else {
      ops.push(...tag(1, { op: 'set', target: 'filter2.on', value: 1 }, { op: 'set', target: 'filter2.type', value: /^hp_/.test(f2Type) ? f2Type : 'hp_12' }, { op: 'set', target: 'filter2.cutoff', value: 60 }));
      for (const o of OSCS) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: 'filter2', clause: 1 });
    }
    const u = findSlot(patch, 'utility'); ops.push(...tag(2, u ? { op: 'set', target: `${u}.monoBassFreq`, value: 150 } : { op: 'insert', module: 'utility', bus: 'main', with: { monoBassFreq: 150 } }));
    return ops;
  },
  'heartbeat centred': (patch, s) => {
    const ops = tag(0, { op: 'set', target: 'sub.directOut', value: 1 }, { op: 'set', target: 'sub.pan', value: 0 });
    const u = findSlot(patch, 'utility'); ops.push(...tag(1, u ? { op: 'set', target: `${u}.monoBassFreq`, value: 150 } : { op: 'insert', module: 'utility', bus: 'main', with: { monoBassFreq: 150 } }));
    return ops;
  },
  brighter: (patch, s) => {
    if (getPath(patch, 'filter1.on') && LOWPASS.test(String(getPath(patch, 'filter1.type')))) return tag(0, { op: 'nudge', target: 'filter1.cutoff', amount: 0.75 * s, unit: 'octaves' });
    // Switching a low-pass on, or raising a high-pass or band filter, would darken or thin the sound; the EQ's high band adds top.
    const e = findSlot(patch, 'eq');
    return tag(1, e ? { op: 'nudge', target: `${e}.g2`, amount: 3 * s, unit: 'db' } : { op: 'insert', module: 'eq', bus: 'main', with: { g2: Math.min(24, 3 * s) } });
  },
  darker: cutoffMove(-0.75),
  louder: (patch, s) => tag(0, { op: 'nudge', target: 'master.level', amount: 2 * s, unit: 'db' }),
  quieter: (patch, s) => tag(0, { op: 'nudge', target: 'master.level', amount: -2 * s, unit: 'db' }),
  'more analog': (patch, s) => {
    const ops = tag(0, { op: 'nudge', target: 'analog.drift', amount: 25 * s, unit: 'percent' }, { op: 'nudge', target: 'analog.warmth', amount: 25 * s, unit: 'percent' });
    ops.push(...tag(1, { op: 'set', target: 'filter1.on', value: 1 }, { op: 'set', target: 'filter1.type', value: 'ladder' }, { op: 'set', target: 'filter1.fat', value: Math.min(1, 0.45 * s) }));
    for (const o of ['oscA', 'oscB']) if (getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: 'filter1', clause: 1 });
    ops.push(...tag(2, { op: 'set', target: 'analog.envCurve', value: 0.85 }));
    return ops;
  },
  vintage: (patch, s) => {
    const ops = tag(0, { op: 'nudge', target: 'analog.drift', amount: 30 * s, unit: 'percent' }, { op: 'nudge', target: 'analog.warmth', amount: 30 * s, unit: 'percent' });
    ops.push(...tag(1, { op: 'set', target: 'analog.envCurve', value: 0.9 }));
    ops.push(...feedFilter1(patch, 2), ...tag(2, { op: 'set', target: 'filter1.type', value: 'ladder_dirty' }, { op: 'set', target: 'filter1.fat', value: Math.min(1, 0.5 * s) }));
    ops.push(...tag(3, { op: 'set', target: 'noise.on', value: 1 }, { op: 'set', target: 'noise.sample', value: 'pink' }, { op: 'set', target: 'noise.level', value: Math.min(0.2, 0.06 * s) }));
    const d = findSlot(patch, 'distortion'); ops.push(...tag(4, d ? { op: 'set', target: `${d}.mode`, value: 'tube' } : { op: 'insert', module: 'distortion', bus: 'main', with: { mode: 'tube', drive: Math.min(1, 0.3 * s) } }));
    return ops;
  },
};
MOVES['heartbeat centered'] = MOVES['heartbeat centred'];
MOVES.growlier = MOVES['more growl'];
MOVES.analog = MOVES['more analog'];

export function findSlot(patch, type, bus) {
  for (const b of bus ? [bus] : ['main', 'bus1', 'bus2']) { const i = patch.fx[b].findIndex((s) => s.type === type); if (i >= 0) return `fx.${b}[${i}]`; }
  return null;
}

export function applyWrites(patch, accepted) {
  for (const a of accepted) {
    if (a.applied) continue;
    const structs = Array.isArray(a.structural) ? a.structural : [a.structural];
    for (const s of structs) {
      if (!s || typeof s !== 'object') continue;
      if (s.insert) keepRowsOnSlots(patch, () => patch.fx[s.insert.bus].splice(s.insert.index, 0, s.insert.slot));
      if (s.remove) {
        const list = patch.fx[s.remove.bus];
        const removed = list[s.remove.index];
        const wasSplitter = s.remove.wasSplitter || isSplitterType(removed?.type);
        keepRowsOnSlots(patch, () => list.splice(s.remove.index, 1));
        if (wasSplitter) {
          for (let j = s.remove.index; j < list.length && (Number(list[j].band) || 0) > 0; j++) {
            list[j].band = 0;
          }
        }
      }
      if (s.moveSlot) {
        const { bus, from, toBus = bus, to } = s.moveSlot;
        const moving = patch.fx[bus][from];
        const wasSplitter = s.moveSlot.wasSplitter || isSplitterType(moving?.type);
        keepRowsOnSlots(patch, () => {
          const [slot] = patch.fx[bus].splice(from, 1);
          if (toBus !== bus && (Number(slot.band) || 0) > 0) slot.band = 0;
          patch.fx[toBus].splice(to, 0, slot);
        });
        if (toBus !== bus && wasSplitter) {
          const oldList = patch.fx[bus];
          for (let j = from; j < oldList.length && (Number(oldList[j].band) || 0) > 0; j++) {
            oldList[j].band = 0;
          }
        }
      }
      if (s.addRow) patch.matrix.push(s.addRow);
      if (s.macroRows) {
        const { macro, replace, rows } = s.macroRows;
        if (replace) patch.matrix = patch.matrix.filter((r) => r.source !== macro && r.aux !== macro);
        for (const r of rows) {
          const same = patch.matrix.find((x) => x.source === r.source && x.target === r.target && x.aux === r.aux);
          if (same) same.amount = r.amount; else patch.matrix.push({ ...r });
        }
      }
      if (s.removeRow != null) patch.matrix.splice(s.removeRow, 1);
    }
    for (const w of a.writes) {
      const m = SLOT_RE.exec(w.id);
      if (m) { patch.fx[m[1]][Number(m[2])].params[m[3]] = w.to; continue; }
      const r = ROW_RE.exec(w.id);
      if (r) { patch.matrix[Number(r[1])][r[2]] = w.to; continue; }
      setPath(patch, w.id, w.to);
    }
  }
}
