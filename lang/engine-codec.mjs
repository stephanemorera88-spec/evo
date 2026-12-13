// Single source of truth for encoding patches, single edits, Session results, and
// offline S / K / R wire specs into the DSP engine's numeric contract (dsp/EvoCore.h,
// dsp/ParamIds.h). Pure ES module. Runs identically in Node and WKWebView.

export const ENGINE_BUSES = Object.freeze(['main', 'bus1', 'bus2']);
export const MAX_SLOTS = 24;
export const MAX_ROWS = 32;

const SLOT_RE = /^fx\.(main|bus1|bus2)\[(\d+)\]\.(.+)$/;
const MATRIX_RE = /^matrix\[/;
const NOOP = () => {};

const metaCache = new WeakMap();

function getMeta(schema) {
  let meta = metaCache.get(schema);
  if (meta) return meta;
  const params = schema?.params ?? [];
  const paramIndexMap = new Map();
  for (let i = 0; i < params.length; i++) paramIndexMap.set(params[i].id, i);

  const templates = schema?.templates ?? {};
  const types = Object.freeze(Object.keys(templates).filter((k) => templates[k]?.kind !== 'matrix'));
  const fxTypeIndex = new Map(types.map((k, i) => [k, i]));
  const fxParamKeys = new Map();
  const fxParamIndex = new Map();
  let maxSlot = 0;
  for (const k of types) {
    const keys = Object.freeze(Object.keys(templates[k].params ?? {}));
    fxParamKeys.set(k, keys);
    fxParamIndex.set(k, new Map(keys.map((pk, i) => [pk, i])));
    if (keys.length > maxSlot) maxSlot = keys.length;
  }

  const mods = schema?.catalogs?.modSources ?? [];
  const modSourceIndex = new Map(mods.map((s, i) => [s, i]));

  meta = {
    numParams: params.length,
    paramIndexMap,
    fxTypes: types,
    fxTypeIndex,
    fxParamKeys,
    fxParamIndex,
    maxSlotParams: maxSlot,
    modSourceIndex,
  };
  metaCache.set(schema, meta);
  return meta;
}

function readPath(obj, id) {
  return id.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function maxSlotParams(schema) {
  return getMeta(schema).maxSlotParams;
}

export function fxTypes(schema) {
  return getMeta(schema).fxTypes;
}

export function paramIndex(schema, id) {
  if (typeof id !== 'string') return -1;
  const i = getMeta(schema).paramIndexMap.get(id);
  return i == null ? -1 : i;
}

// Flat slot index across buses in ENGINE_BUSES order, or -1 if bus/index is out of bounds.
export function flatSlotIndex(patch, busName, localIdx) {
  if (!Number.isInteger(localIdx) || localIdx < 0) return -1;
  let offset = 0;
  for (const bus of ENGINE_BUSES) {
    const list = patch?.fx?.[bus] ?? [];
    if (bus === busName) return localIdx < list.length ? offset + localIdx : -1;
    offset += list.length;
  }
  return -1;
}

// Engine target index for a static parameter or a rack slot parameter (fx.<bus>[<i>].<param>),
// or -1 when unknown or past MAX_SLOTS.
export function targetIndex(schema, patch, id) {
  if (typeof id !== 'string') return -1;
  const meta = getMeta(schema);
  const m = SLOT_RE.exec(id);
  if (m) {
    const bus = m[1];
    const localIdx = Number(m[2]);
    const paramKey = m[3];
    const slot = patch?.fx?.[bus]?.[localIdx];
    if (!slot) return -1;
    const f = flatSlotIndex(patch, bus, localIdx);
    if (f < 0 || f >= MAX_SLOTS) return -1;
    const k = meta.fxParamIndex.get(slot.type)?.get(paramKey);
    if (k == null) return -1;
    return meta.numParams + f * meta.maxSlotParams + k;
  }
  const i = meta.paramIndexMap.get(id);
  return i == null ? -1 : i;
}

// The number the engine receives for a patch value, or null when the engine has no such value:
// an unknown name, a number outside the parameter's range, or anything not on/off for a switch.
export function engineValue(schema, def, v) {
  if (!def) return null;
  switch (def.type) {
    case 'enum': {
      const i = (def.enum ?? []).indexOf(v);
      return i >= 0 ? i : null;
    }
    case 'catalog': {
      const list = schema?.catalogs?.[def.catalog] ?? [];
      const i = list.findIndex((c) => (typeof c === 'string' ? c : c.id) === v);
      return i >= 0 ? i : null;
    }
    case 'bool': {
      if (v === true || v === 1 || v === '1' || v === 'true' || v === 'on') return 1;
      if (v === false || v === 0 || v === '0' || v === 'false' || v === 'off') return 0;
      return null;
    }
    case 'float':
    case 'int': {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < def.min - 1e-9 || v > def.max + 1e-9) return null;
      return def.type === 'int' ? Math.round(v) : v;
    }
    default:
      return null;
  }
}

// Fill missing buses, matrix array, and schema defaults on a restored or freshly loaded patch.
export function ensurePatchShape(schema, patch) {
  if (!patch || typeof patch !== 'object') return patch;
  if (!patch.fx || typeof patch.fx !== 'object') patch.fx = {};
  for (const bus of ENGINE_BUSES) {
    if (!Array.isArray(patch.fx[bus])) patch.fx[bus] = [];
  }
  if (!Array.isArray(patch.matrix)) patch.matrix = [];
  for (const q of schema?.params ?? []) {
    const ks = q.id.split('.');
    let o = patch;
    for (let i = 0; i < ks.length - 1; i++) {
      if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = {};
      o = o[ks[i]];
    }
    const leaf = ks[ks.length - 1];
    if (o[leaf] === undefined || o[leaf] === null) {
      o[leaf] = q.def;
    } else if ((q.type === 'float' || q.type === 'int') && (typeof o[leaf] !== 'number' || !Number.isFinite(o[leaf]))) {
      o[leaf] = q.def;
    }
  }
  return patch;
}

// Encode a single parameter edit into { index, value, rampMs }, or null if ignored/refused.
export function writeFor(schema, patch, id, value, rampMs = 0, onRefused = NOOP) {
  if (typeof id !== 'string' || MATRIX_RE.test(id)) return null;
  const meta = getMeta(schema);
  const m = SLOT_RE.exec(id);
  if (m) {
    const bus = m[1];
    const localIdx = Number(m[2]);
    const paramKey = m[3];
    const slot = patch?.fx?.[bus]?.[localIdx];
    if (!slot) return null;
    const flatIdx = flatSlotIndex(patch, bus, localIdx);
    if (flatIdx < 0 || flatIdx >= MAX_SLOTS) return null;
    const tpl = schema?.templates?.[slot.type];
    if (!tpl) return null;
    const k = meta.fxParamIndex.get(slot.type)?.get(paramKey);
    if (k == null) return null;
    const sv = engineValue(schema, tpl.params[paramKey], value);
    if (sv == null) { onRefused(id, value, 'write'); return null; }
    return { index: meta.numParams + flatIdx * meta.maxSlotParams + k, value: sv, rampMs };
  }
  const i = meta.paramIndexMap.get(id);
  if (i == null) return null;
  const def = schema.params[i];
  if (def.type === 'string') return null;
  const v = engineValue(schema, def, value);
  if (v == null) { onRefused(id, value, 'write'); return null; }
  return { index: i, value: v, rampMs };
}

// Encode every static parameter and rack slot parameter in the patch for a full resync.
export function allWrites(schema, patch, rampMs = 0, onRefused = NOOP) {
  const out = [];
  for (const q of schema?.params ?? []) {
    if (q.type === 'string') continue;
    const v = readPath(patch, q.id);
    if (v === undefined) continue;
    const w = writeFor(schema, patch, q.id, v, rampMs, onRefused);
    if (w) out.push(w);
  }
  const meta = getMeta(schema);
  for (const bus of ENGINE_BUSES) {
    const list = patch?.fx?.[bus] ?? [];
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      const keys = meta.fxParamKeys.get(slot?.type);
      if (!keys) continue;
      for (const k of keys) {
        const w = writeFor(schema, patch, `fx.${bus}[${i}].${k}`, slot.params?.[k], rampMs, onRefused);
        if (w) out.push(w);
      }
    }
  }
  return out;
}

// Rack slots by bus and matrix rows in the engine's numeric form.
// onRefused(label, value, 'rack') is called for a value the engine has no meaning for; the default value goes in its place.
export function engineRack(schema, patch, onRefused = NOOP, keepUnresolved = false) {
  const meta = getMeta(schema);
  const slots = [];
  for (let b = 0; b < ENGINE_BUSES.length; b++) {
    if (slots.length >= MAX_SLOTS) break;
    for (const s of patch?.fx?.[ENGINE_BUSES[b]] ?? []) {
      if (slots.length >= MAX_SLOTS) break;
      const tpl = schema?.templates?.[s.type];
      if (!tpl) continue;
      const keys = meta.fxParamKeys.get(s.type) ?? [];
      slots.push({
        type: meta.fxTypeIndex.get(s.type) ?? -1,
        bus: b,
        band: Number(s.band) || 0,
        p: keys.map((k) => {
          const d = tpl.params[k];
          const v = engineValue(schema, d, s.params?.[k]);
          if (v != null) return v;
          onRefused(`${s.type}.${k}`, s.params?.[k], 'rack');
          return engineValue(schema, d, d.def) ?? 0;
        }),
      });
    }
  }
  const rows = (patch?.matrix ?? []).slice(0, MAX_ROWS).map((r) => {
    let ai = 0;
    if (typeof r.aux === 'number') {
      ai = r.aux;
    } else if (r.aux && r.aux !== 'none') {
      const idx = meta.modSourceIndex.get(r.aux);
      ai = idx != null ? idx + 1 : 0;
    }
    const srcIdx = meta.modSourceIndex.get(r.source);
    return {
      source: srcIdx != null ? srcIdx : 0,
      target: targetIndex(schema, patch, r.target),
      amount: Number(r.amount) || 0,
      curve: Number(r.curve) || 0,
      aux: Math.max(0, ai),
      bypass: !!r.bypass,
    };
  });
  // Keep orphaned rows editable in the patch. A negative target rejects the entire native batch.
  if (keepUnresolved) return { slots, rows };
  return { slots, rows: rows.filter((row, i) => {
    if (row.target >= 0) return true;
    onRefused(`matrix[${i}].target`, patch.matrix[i].target, 'matrix');
    return false;
  }) };
}

// Every static parameter the engine reads, as [index, value]; strings and refused values are left out.
export function engineStatics(schema, patch, onRefused = NOOP) {
  const out = [];
  const params = schema?.params ?? [];
  for (let i = 0; i < params.length; i++) {
    const q = params[i];
    if (q.type === 'string') continue;
    const raw = readPath(patch, q.id);
    if (raw === undefined) continue;
    const v = engineValue(schema, q, raw);
    if (v == null) { onRefused(q.id, raw, 'static'); continue; }
    out.push([i, v]);
  }
  return out;
}

// Full-patch { writes, rack } payload for applyEdits (initial sync, undo, start over).
export function encodeResync(schema, patch, rampMs = 0, onRefused = NOOP) {
  return {
    writes: allWrites(schema, patch, rampMs, onRefused),
    rack: engineRack(schema, patch, onRefused),
  };
}

// Encode a Session result ({ writes, structural, resync, rampMs }) + current patch
// directly into the { writes, rack } payload expected by applyEdits.
export function encodeSessionResult(schema, patch, result, opts = {}) {
  if (!result) return { writes: [], rack: null };
  const onRefused = opts.onRefused ?? NOOP;
  if (result.resync) {
    const resyncRamp = opts.resyncRampMs ?? result.rampMs ?? 120;
    return encodeResync(schema, patch, resyncRamp, onRefused);
  }
  const ramp = result.rampMs ?? opts.rampMs ?? 180;
  const writes = (result.writes ?? [])
    .map((w) => writeFor(schema, patch, w.id, w.to, ramp, onRefused))
    .filter(Boolean);
  const rack = result.structural ? engineRack(schema, patch, onRefused) : null;
  return { writes, rack };
}

// Format a patch as S / K / R wire lines shared by record_track, move_render_test, and macro_test.
export function formatSpecLines(schema, patch, opts = {}) {
  const prefix = opts.label ? `${opts.label}: ` : '';
  const onRefused = opts.onRefused ?? ((id, v) => { throw new Error(`${prefix}engine refuses ${id} = ${v}`); });
  const lines = [];
  for (const [i, v] of engineStatics(schema, patch, onRefused)) {
    lines.push(`S ${i} ${v}`);
  }
  const rack = engineRack(schema, patch, onRefused, true);
  for (const s of rack.slots) {
    lines.push(`K ${s.type} ${s.bus} ${s.band} ${s.p.length}${s.p.length ? ' ' + s.p.join(' ') : ''}`);
  }
  for (let i = 0; i < rack.rows.length; i++) {
    const r = rack.rows[i];
    if (!opts.allowUnresolvedTargets && r.target < 0) {
      throw new Error(`${prefix}matrix row ${i} has no engine target`);
    }
    lines.push(`R ${r.source} ${r.target} ${r.amount} ${r.curve} ${r.aux} ${r.bypass ? 1 : 0}`);
  }
  return lines;
}

// Schema-parameterized codec instance for Page Controller and scripts.
export function createEngineCodec(schema, opts = {}) {
  const meta = getMeta(schema);
  const defaultRefused = opts.onRefused ?? NOOP;
  return Object.freeze({
    schema,
    ENGINE_BUSES,
    MAX_SLOTS,
    MAX_ROWS,
    MAX_SLOT_PARAMS: meta.maxSlotParams,
    numParams: meta.numParams,
    fxTypes: meta.fxTypes,
    paramIndex: (id) => paramIndex(schema, id),
    flatSlotIndex: (patch, busName, localIdx) => flatSlotIndex(patch, busName, localIdx),
    targetIndex: (patch, id) => targetIndex(schema, patch, id),
    engineValue: (def, v) => engineValue(schema, def, v),
    ensurePatchShape: (patch) => ensurePatchShape(schema, patch),
    writeFor: (patch, id, value, rampMs = 0, onRefused = defaultRefused) =>
      writeFor(schema, patch, id, value, rampMs, onRefused),
    allWrites: (patch, rampMs = 0, onRefused = defaultRefused) =>
      allWrites(schema, patch, rampMs, onRefused),
    engineRack: (patch, onRefused = defaultRefused) =>
      engineRack(schema, patch, onRefused),
    engineStatics: (patch, onRefused = defaultRefused) =>
      engineStatics(schema, patch, onRefused),
    encodeResync: (patch, rampMs = 0, onRefused = defaultRefused) =>
      encodeResync(schema, patch, rampMs, onRefused),
    encodeSessionResult: (patch, result, callOpts = {}) =>
      encodeSessionResult(schema, patch, result, { onRefused: defaultRefused, ...callOpts }),
    formatSpecLines: (patch, callOpts = {}) =>
      formatSpecLines(schema, patch, callOpts),
  });
}
