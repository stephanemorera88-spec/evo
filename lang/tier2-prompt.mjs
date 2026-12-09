// Tier 2 prompt builder and dynamic JSON response schema, derived from params.json.
// Single source of truth for what Tier 2 advertises and accepts (ADR 0003, ADR 0004).
// Pure ES module with no Node-only dependencies so it runs in Node and the plugin WebView.

const BASE_RELATIVE_UNITS = ['percent', 'by percent', 'steps', 'x', 'ratio', ''];

function normalizeOpts(opts = {}) {
  const maxStage = typeof opts === 'number' ? opts : (opts?.maxStage ?? 3);
  const onlyBuilt = typeof opts === 'object' && opts !== null ? (opts.onlyBuilt ?? true) : true;
  return { maxStage, onlyBuilt };
}

function builtParamValues(schema, q, maxStage, onlyBuilt) {
  if (q.type === 'enum') {
    return onlyBuilt && Array.isArray(q.builtValues) ? q.builtValues : (q.enum ?? []);
  }
  if (q.type === 'catalog') {
    const entries = (schema?.catalogs?.[q.catalog] ?? []).filter((c) => (c.stage ?? 1) <= maxStage);
    const ids = entries.map((c) => c.id);
    if (onlyBuilt && Array.isArray(q.builtValues)) {
      return q.builtValues.filter((v) => ids.includes(v));
    }
    return ids;
  }
  return null;
}

function modSourceStage(src) {
  if (src === 'oscC') return 2;
  const m = /^lfo(\d+)$/.exec(src);
  if (m && Number(m[1]) > 4) return 2;
  return 1;
}

// Computes the exact built capability surface from params.json so schemaDigest and opsSchema never drift.
export function builtCapabilities(schema, opts = {}) {
  const { maxStage, onlyBuilt } = normalizeOpts(opts);
  const allParams = Array.isArray(schema?.params) ? schema.params : [];
  const params = allParams.filter((q) => (q.stage ?? 1) <= maxStage && (!onlyBuilt || q.implemented));

  const buses = onlyBuilt && Array.isArray(schema?.busesBuilt)
    ? [...schema.busesBuilt]
    : [...(schema?.buses ?? ['main'])];

  const rackEntries = Object.entries(schema?.templates ?? {}).filter(([, tpl]) => {
    if (!tpl || tpl.kind === 'matrix') return false;
    if ((tpl.stage ?? 1) > maxStage) return false;
    if (onlyBuilt && !tpl.implemented) return false;
    return true;
  });
  const rackModules = rackEntries.map(([type]) => type);

  const rawModSources = onlyBuilt && Array.isArray(schema?.catalogs?.modSourcesBuilt)
    ? schema.catalogs.modSourcesBuilt
    : (schema?.catalogs?.modSources ?? []);
  const modSources = rawModSources.filter((src) => modSourceStage(src) <= maxStage);
  const modSourcesPerVoice = (schema?.catalogs?.modSourcesPerVoice ?? []).filter((src) => modSources.includes(src));

  const macros = params
    .map((q) => /^macro(\d+)\.value$/.exec(q.id))
    .filter(Boolean)
    .map((m) => `macro${m[1]}`);

  const switchableModules = params
    .map((q) => /^([^.]+)\.on$/.exec(q.id))
    .filter(Boolean)
    .map((m) => m[1]);

  const routeFrom = [];
  const routeToSet = new Set();
  for (const q of params) {
    const oscMatch = /^([^.]+)\.route$/.exec(q.id);
    const fltMatch = /^mix\.(filter[12])\.route$/.exec(q.id);
    if (!oscMatch && !fltMatch) continue;
    const from = oscMatch ? oscMatch[1] : fltMatch[1];
    if (!routeFrom.includes(from)) routeFrom.push(from);
    const vals = builtParamValues(schema, q, maxStage, onlyBuilt) ?? [];
    for (const v of vals) {
      if (fltMatch && onlyBuilt && v !== 'direct' && !buses.includes(v)) continue;
      routeToSet.add(v);
    }
  }
  const routeTo = [...routeToSet];

  const unitSet = new Set(['percent', 'by percent']);
  for (const q of params) {
    if (q.unit) unitSet.add(q.unit);
  }
  for (const [, tpl] of rackEntries) {
    for (const d of Object.values(tpl.params ?? {})) {
      if (onlyBuilt && d.implemented === false) continue;
      if (d.unit) unitSet.add(d.unit);
    }
  }
  for (const u of BASE_RELATIVE_UNITS) unitSet.add(u);
  const units = [...unitSet];

  const moves = Object.keys(schema?.moves ?? {});

  const ops = ['set', 'nudge'];
  if (switchableModules.length) ops.push('enable', 'disable');
  if (rackModules.length) ops.push('insert', 'remove');
  if (routeFrom.length) ops.push('route');
  if (modSources.length) ops.push('modulate');
  if (macros.length) ops.push('macro', 'clearMacro', 'nameMacro');
  if (moves.length) ops.push('move');
  ops.push('undo');

  return {
    maxStage,
    onlyBuilt,
    params,
    buses,
    rackEntries,
    rackModules,
    modSources,
    modSourcesPerVoice,
    macros,
    switchableModules,
    routeFrom,
    routeTo,
    units,
    moves,
    ops,
  };
}

// Generates the Gemini-compatible JSON response schema directly from params.json capabilities.
export function opsSchema(schema, opts = {}) {
  const caps = builtCapabilities(schema, opts);

  const opProps = {
    op: {
      type: 'string',
      enum: caps.ops,
      description: 'Operation kind supported by the validator',
    },
    target: {
      type: 'string',
      description: `Parameter id (e.g. filter1.cutoff, oscC.semi, fx.${caps.buses[0] ?? 'main'}[0].drive), matrix row field, or switchable module for enable/disable (${caps.switchableModules.join(', ')})`,
    },
    value: {
      type: 'string',
      description: 'For set: the new value as text (number, enum member, catalog id, on/off)',
    },
    amount: {
      type: 'number',
      description: 'For nudge: relative amount in unit; for modulate: bipolar depth from -1 to 1',
    },
    unit: {
      type: 'string',
      enum: caps.units,
      description: 'For nudge: relative unit (empty string for parameter native unit)',
    },
    with: {
      type: 'array',
      maxItems: 8,
      description: 'For enable/insert: initial parameter overrides as key/value pairs',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          value: { type: 'string' },
        },
        required: ['key', 'value'],
      },
    },
  };

  if (caps.rackModules.length) {
    opProps.module = {
      type: 'string',
      enum: caps.rackModules,
      description: `For insert/remove: a built rack module type (${caps.rackModules.join(', ')})`,
    };
    opProps.bus = {
      type: 'string',
      enum: caps.buses,
      description: `For insert/remove: target FX bus (${caps.buses.join(', ')})`,
    };
    opProps.position = {
      type: 'string',
      enum: ['start', 'end'],
      description: 'For insert: slot position on the bus (start or end; defaults to end)',
    };
  }

  if (caps.modSources.length) {
    opProps.source = {
      type: 'string',
      enum: caps.modSources,
      description: `For modulate: a built modulation source id (${caps.modSources.join(', ')})`,
    };
  }

  if (caps.routeFrom.length) {
    opProps.from = {
      type: 'string',
      enum: caps.routeFrom,
      description: `For route: source module to route (${caps.routeFrom.join(', ')})`,
    };
    opProps.to = {
      type: 'string',
      ...(caps.routeTo.length ? { enum: caps.routeTo } : {}),
      description: `For route: destination (${caps.routeTo.join(', ')})`,
    };
  }

  if (caps.macros.length) {
    opProps.macro = {
      type: 'string',
      enum: caps.macros,
      description: `For macro/clearMacro/nameMacro: macro id (${caps.macros.join(', ')})`,
    };
    opProps.rows = {
      type: 'array',
      maxItems: 8,
      description: 'For macro: modulation rows owned by the macro (omit source for direct macro control, or set source so the macro scales that source as aux)',
      items: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            description: `Modulatable built parameter id or rack slot parameter (e.g. filter1.cutoff, fx.${caps.buses[0] ?? 'main'}[0].mix)`,
          },
          amount: {
            type: 'number',
            minimum: -1,
            maximum: 1,
            description: 'Bipolar modulation amount from -1 to 1',
          },
          source: {
            type: 'string',
            ...(caps.modSources.length ? { enum: caps.modSources } : {}),
            description: 'Optional modulation source scaled by the macro as aux (omit for direct macro control)',
          },
        },
        required: ['target', 'amount'],
      },
    };
    opProps.also = {
      type: 'boolean',
      description: 'For macro: when true, append rows while keeping existing assignments on that macro',
    };
    opProps.label = {
      type: 'string',
      description: 'For macro: optional display name (up to 24 chars)',
    };
  }

  if (caps.moves.length || caps.macros.length) {
    const descParts = [];
    if (caps.moves.length) descParts.push(`For move: a named move (${caps.moves.join(', ')})`);
    if (caps.macros.length) descParts.push('for nameMacro: short display name (up to 24 chars)');
    opProps.name = {
      type: 'string',
      description: descParts.join('; '),
    };
  }

  if (caps.moves.length) {
    opProps.strength = {
      type: 'number',
      minimum: 0.1,
      maximum: 2,
      description: 'For move: strength multiplier (0.1 to 2, default 1)',
    };
  }

  return {
    type: 'object',
    properties: {
      ops: {
        type: 'array',
        minItems: 0,
        maxItems: 12,
        items: {
          type: 'object',
          properties: opProps,
          required: ['op'],
        },
      },
      say: { type: 'string', description: 'One short sentence in parameter words describing what changed' },
      ramp_ms: { type: 'integer', minimum: 0, maximum: 4000 },
      ask: { type: 'string', description: 'If the request is ambiguous, one short question instead of ops' },
    },
    required: ['ops', 'say'],
  };
}

// Advertises only built capabilities by default (ADR 0003) so Tier 2 never proposes unbuilt Stage 2/3 ops.
export function schemaDigest(schema, opts = {}) {
  const caps = builtCapabilities(schema, opts);
  const lines = [];
  const byModule = new Map();
  for (const q of caps.params) {
    if (!byModule.has(q.module)) byModule.set(q.module, []);
    byModule.get(q.module).push(q);
  }
  const formatParam = (q) => {
    const vals = builtParamValues(schema, q, caps.maxStage, caps.onlyBuilt);
    const range = q.type === 'enum' ? `enum ${vals.join('|')}`
      : q.type === 'catalog' ? `catalog ${q.catalog}: ${vals.join('|')}`
        : q.type === 'bool' ? 'on|off'
          : `${q.min}..${q.max}${q.unit ? ' ' + q.unit : ''}${q.scale !== 'linear' ? ' (' + q.scale + ')' : ''}`;
    return `${q.id}: ${range}. ${q.meaning}`;
  };
  // Group repeated families only when their built parameter signatures match.
  const emitted = new Set();
  for (const [mod, list] of byModule) {
    if (emitted.has(mod)) continue;
    const fam = mod.replace(/[ABC]$|\d+$/, '');
    const sig = (xs) => xs.map((q) => q.id.slice(q.id.indexOf('.') + 1) + ':' + JSON.stringify(q.builtValues ?? null)).join(',');
    const peers = ['env', 'lfo', 'macro'].includes(fam)
      ? [...byModule.keys()].filter((m) => m.replace(/\d+$/, '') === fam && sig(byModule.get(m)) === sig(list))
      : [mod];
    for (const m of peers) emitted.add(m);
    const label = peers.length > 1 ? `${peers[0]} (same for ${peers.slice(1).join(', ')})` : mod;
    lines.push(`## ${label}`);
    for (const q of list) lines.push(formatParam(q));
  }
  lines.push(`## rack modules (insert on ${caps.buses.join('|')}; address a slot as fx.<bus>[<index>].<param>; a number in a slot can be a modulate target for a source that is the same for every note, such as macro1..macro8 or an LFO)`);
  for (const [type, tpl] of caps.rackEntries) {
    const paramText = Object.entries(tpl.params ?? {})
      .filter(([, d]) => !caps.onlyBuilt || d.implemented !== false)
      .map(([k, d]) => {
        const enumVals = d.type === 'enum' ? (caps.onlyBuilt && Array.isArray(d.builtValues) ? d.builtValues : d.enum) : null;
        return `${k}${enumVals ? '(' + enumVals.join('|') + ')' : d.unit ? '(' + d.min + '..' + d.max + ' ' + d.unit + ')' : d.type === 'bool' ? '(on|off)' : '(' + d.min + '..' + d.max + ')'}`;
      }).join(', ');
    lines.push(`${type}: ${paramText}`);
  }
  lines.push('## modulation sources: ' + caps.modSources.join(', '));
  lines.push('## named moves: ' + Object.entries(schema?.moves ?? {}).map(([k, v]) => `${k} = ${v}`).join('; '));
  return lines.join('\n');
}

// Accepts either patchDigest(patch, schema) or patchDigest(schema, patch).
export function patchDigest(a, b) {
  const firstIsSchema = Array.isArray(a?.params);
  const schema = firstIsSchema ? a : b;
  const patch = firstIsSchema ? b : a;
  if (!schema || !patch) return '(all defaults)';
  const diff = [];
  for (const q of schema.params ?? []) {
    const v = q.id.split('.').reduce((o, k) => (o == null ? undefined : o[k]), patch);
    if (v !== q.def && v !== undefined) diff.push(`${q.id}=${typeof v === 'number' ? Math.round(v * 1000) / 1000 : v}`);
  }
  const buses = Array.isArray(schema.buses) ? schema.buses : ['main', 'bus1', 'bus2'];
  for (const bus of buses) {
    const slots = patch.fx?.[bus] ?? [];
    slots.forEach((s, i) => {
      const entries = Object.entries(s.params ?? {}).map(([k, v]) => `${k}:${typeof v === 'number' ? Math.round(v * 1000) / 1000 : v}`);
      diff.push(`fx.${bus}[${i}]=${s.type}{${entries.join(',')}}`);
    });
  }
  (patch.matrix ?? []).forEach((r, i) => {
    const aux = r.aux && r.aux !== 'none' ? ` (aux:${r.aux})` : '';
    const bypass = r.bypass ? ' [bypass]' : '';
    diff.push(`matrix[${i}]=${r.source}->${r.target} ${r.amount}${aux}${bypass}`);
  });
  return diff.join('\n') || '(all defaults)';
}

export function buildPrompt(sentence, ctx) {
  const schemaOpts = { maxStage: ctx?.maxStage ?? 3, onlyBuilt: !ctx?.allowUnbuilt };
  return [
    'You are the language bridge of EVO, a wavetable synthesizer with a living-organism interface. Turn the producer\'s sentence into a short list of parameter operations.',
    'Rules. Use only parameter ids, enum values, rack modules, buses, and modulation sources listed in the schema below. Use relative nudges when the sentence is relative ("a bit more", "up 7 semitones"). Use set for absolute values. Use insert for a rack module not yet in the patch, and nudge its main control when it already is. Use modulate for a matrix row. Use macro, clearMacro, and nameMacro to assign, clear, or rename macros. Use move for a named move when it fits. Never return a preset bundle, never touch parameters the sentence did not ask about, never invent ids. If the sentence is ambiguous between two readings, fill "ask" with one short question and return no ops. If it asks for something not in the schema, say so in "say" and return no ops.',
    'Built parameter schema (ids, ranges, meaning):', schemaDigest(ctx.schema, schemaOpts),
    'Current patch (non-default values only):', patchDigest(ctx.patch, ctx.schema),
    ctx.features ? 'Latest audio features: ' + JSON.stringify(ctx.features) : '',
    ctx.focus ? 'Focus (last touched): ' + JSON.stringify(ctx.focus) : '',
    `Sentence: "${sentence}"`,
  ].filter(Boolean).join('\n\n');
}

// Normalizes structured model ops (converting Gemini key/value `with` arrays to plain objects).
export function normalizeModelOps(ops) {
  if (!Array.isArray(ops)) return [];
  return ops.map((o) => {
    if (!o || typeof o !== 'object') return o;
    if (Array.isArray(o.with)) {
      const pairs = o.with
        .filter((kv) => kv && typeof kv.key === 'string' && kv.value !== undefined)
        .map((kv) => [kv.key, kv.value]);
      return { ...o, with: Object.fromEntries(pairs) };
    }
    return { ...o };
  });
}
