// The patch a new instance and "Start over" give: the default patch with the page's starting sound and the
// default macro assignments from params.json (gen-schema.mjs FRESH). A saved session never passes through here.

import { setPath } from './validate.mjs';

export function initFreshPatch(patch, schema) {
  patch.oscB.wavetable = 'fm_bell'; patch.oscB.wtPos = 0.4; patch.oscB.level = 0.4;
  applyDefaultMacros(patch, schema);
}

// Adds the FRESH modules after any already on a bus and points their rows at them ("fx.main[filter].cutoff" names
// the module of that type this call added).
export function applyDefaultMacros(patch, schema) {
  const fresh = JSON.parse(JSON.stringify(schema.fresh ?? {}));
  for (const [id, v] of Object.entries(fresh.statics ?? {})) setPath(patch, id, v);
  const added = {};
  for (const [bus, slots] of Object.entries(fresh.fx ?? {})) for (const s of slots) {
    const params = Object.fromEntries(Object.entries(schema.templates[s.type].params).map(([k, d]) => [k, d.def]));
    patch.fx[bus].push({ type: s.type, params: { ...params, ...s.params } });
    added[`${bus}:${s.type}`] = patch.fx[bus].length - 1;
  }
  const slotRef = (id) => String(id).replace(/^fx\.(main|bus1|bus2)\[([a-z_]+)\]/, (m, bus, type) => `fx.${bus}[${added[`${bus}:${type}`]}]`);
  for (const r of fresh.matrix ?? []) patch.matrix.push({ curve: 0, aux: 'none', bypass: 0, ...r, target: slotRef(r.target) });
}
