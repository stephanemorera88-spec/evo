// Page Controller: owns Session lifecycle, saved-session restore, Engine Codec dispatch,
// Sculpting gesture state and validated Operation generation, unified Flaw evaluation from
// Signals, activity/wake tracking, audition notes, and Macro name sync behind an injected
// host bridge adapter. Pure ES module with zero DOM dependencies.

import {
  createSession,
  sayAsync,
  applyDirect,
  applyConsoleEdit,
  undo as sessionUndo,
  redo as sessionRedo,
  loadPatch as sessionLoadPatch,
  syncHostParams,
  exportSession,
  importSession,
  migrateSavedJson,
} from '../lang/session.mjs';
import {
  FACTORY_PRESET_CATEGORIES,
  FACTORY_PRESET_SPECS,
  buildFactoryPatch,
} from '../lang/factory-presets.mjs';
import {
  findSlot,
  lookup,
  getPath,
  toNorm,
  fromNorm,
  builtChoices,
  perVoiceMismatch,
  modTargets,
} from '../lang/validate.mjs';
import { createEngineCodec } from '../lang/engine-codec.mjs';
import { initFreshPatch } from '../lang/fresh.mjs';
import { computeSignals, createActivity, hasSound } from './signals.mjs';
import { screenZoneAt } from './zones.mjs';

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const clamp01 = (x) => clamp(x, 0, 1);
const round2 = (x) => Math.round(x * 100) / 100;

export const SCULPT_THRESHOLD_PX = 8;

// Single Flaw thresholds from CREATURE-TRAITS.md, shared by the Creature heal chips and
// the Analog Console telemetry badges.
export const FLAW_THRESHOLDS = Object.freeze({
  mud: 0.35,
  phase: 0.35,
  strain: 0.42,
});

export const FLAW_DEFINITIONS = Object.freeze([
  Object.freeze({
    key: 'mud',
    threshold: FLAW_THRESHOLDS.mud,
    label: 'Mud Fog \u00b7 Clean low end',
    cmd: 'cleaner low end',
  }),
  Object.freeze({
    key: 'phase',
    threshold: FLAW_THRESHOLDS.phase,
    label: 'Sub Phase \u00b7 Center low end',
    cmd: 'heartbeat centred',
  }),
  Object.freeze({
    key: 'strain',
    threshold: FLAW_THRESHOLDS.strain,
    label: 'Brittle Strain \u00b7 Soften & warm',
    cmd: 'warmer, less compression',
  }),
]);

export const ZONE_HINTS = Object.freeze({
  core: 'CORE \u00b7 Vertical: Analog Warmth \u00b7 Horizontal: Analog Drift',
  crown: 'CROWN \u00b7 Vertical: Filter Cutoff \u00b7 Horizontal: Resonance & Drive',
  wings: 'WINGS \u00b7 Vertical: Osc A FM Warp \u00b7 Horizontal: Unison Width & Detune',
  halo: 'HALO \u00b7 Vertical: Reverb / Bode Mix \u00b7 Horizontal: LFO 1 Rate',
});

export const WAKE_ECHO =
  'EVO awake \u00b7 type a sentence (add tube distortion, add formant filter, add delay, undo), sculpt anatomy, or click Hold C2';

export function evaluateFlaws(signals) {
  const s = signals && typeof signals === 'object' ? signals : {};
  const mud = (Number(s.mud) || 0) > FLAW_THRESHOLDS.mud;
  const phase = (Number(s.phase) || 0) > FLAW_THRESHOLDS.phase;
  const strain = (Number(s.strain) || 0) > FLAW_THRESHOLDS.strain;
  const chips = Object.freeze(FLAW_DEFINITIONS.filter((d) => (Number(s[d.key]) || 0) > d.threshold));
  return Object.freeze({ mud, phase, strain, chips });
}

export function sculptZoneFromCreatureZone(z) {
  if (z === 'core' || z === 'crown') return z;
  return z === 'left' || z === 'right' ? 'wings' : 'halo';
}

export function macroNamesFromPatch(patch) {
  const out = [];
  for (let i = 1; i <= 8; i++) {
    const raw = getPath(patch, `macro${i}.name`);
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    out.push(trimmed || `Macro ${i}`);
  }
  return Object.freeze(out);
}

const isSlotBypassed = (v) => v === true || v === 1;

function findActiveFxSlot(patch, type) {
  for (const bus of ['main', 'bus1', 'bus2']) {
    const list = patch?.fx?.[bus];
    if (!Array.isArray(list)) continue;
    const idx = list.findIndex((s) => s && s.type === type && !isSlotBypassed(s.params?.bypass));
    if (idx >= 0) return `fx.${bus}[${idx}]`;
  }
  return null;
}

function hasAudibleLfo1Route(patch) {
  const rows = Array.isArray(patch?.matrix) ? patch.matrix : [];
  for (const r of rows) {
    if (!r || isSlotBypassed(r.bypass) || r.source !== 'lfo1') continue;
    if (Math.abs(Number(r.amount) || 0) <= 1e-3) continue;
    if (r.aux && r.aux !== 'none') {
      if (/^macro[1-8]$/.test(r.aux) && Math.abs(Number(patch?.[r.aux]?.value) || 0) <= 1e-3) {
        continue;
      }
    }
    if (/^filter([12])\./.test(r.target) && !patch?.[r.target.slice(0, 7)]?.on) {
      continue;
    }
    const slotMatch = /^fx\.(main|bus1|bus2)\[(\d+)\]\./.exec(String(r.target || ''));
    if (slotMatch) {
      const slot = patch?.fx?.[slotMatch[1]]?.[Number(slotMatch[2])];
      if (!slot || isSlotBypassed(slot.params?.bypass)) continue;
    }
    return true;
  }
  return false;
}

function enableAndFeedFilter1Ops(startPatch) {
  const ops = [];
  if (!startPatch?.filter1?.on) {
    ops.push({ op: 'enable', target: 'filter1' });
    for (const osc of ['oscA', 'oscB', 'oscC']) {
      if (startPatch?.[osc]?.on && startPatch?.[osc]?.route === 'direct') {
        ops.push({ op: 'route', from: osc, to: 'filter1' });
      }
    }
  }
  return ops;
}

function filterCutoffSweep(schema, startPatch, totalDy, sensitivity) {
  const cutoffDef = lookup(schema, 'filter1.cutoff', startPatch).def;
  const minHz = cutoffDef?.min ?? 20;
  const maxHz = cutoffDef?.max ?? 20000;
  const defSpec = cutoffDef ?? { min: minHz, max: maxHz, scale: 'log' };
  const baseHz = clamp(Number(startPatch?.filter1?.cutoff) || 2000, minHz, maxHz);
  const startNorm = clamp01(toNorm(defSpec, baseHz));
  const nextNorm = clamp01(startNorm - totalDy * sensitivity);
  return Math.round(clamp(fromNorm(defSpec, nextNorm), minHz, maxHz));
}

// Pure mapping from initial patch + sculpt zone + active axis ('v' | 'h' | 'xy') + normalized drag
// displacement to validated Operations and HUD readout. Never mutates `startPatch`.
export function buildSculptOps(schema, startPatch, zone, axis, totalDx, totalDy) {
  const z = zone || 'crown';
  const doV = axis === 'v' || axis === 'xy';
  const doH = axis === 'h' || axis === 'xy' || !doV;

  if (z === 'core') {
    const ops = [];
    const hudParts = [];
    if (doV) {
      const warmth = round2(clamp01((startPatch?.analog?.warmth ?? 0.25) - totalDy * 2.2));
      ops.push({ op: 'set', target: 'analog.warmth', value: warmth });
      hudParts.push(`Warmth ${Math.round(warmth * 100)}%`);
    }
    if (doH) {
      const drift = round2(clamp01((startPatch?.analog?.drift ?? 0.15) + totalDx * 2.2));
      ops.push({ op: 'set', target: 'analog.drift', value: drift });
      hudParts.push(`${doV ? 'Drift' : 'Analog Drift'} ${Math.round(drift * 100)}%`);
    }
    return {
      ops,
      hud: `CORE \u00b7 ${hudParts.join(' \u00b7 ')}`,
    };
  }

  if (z === 'wings') {
    const ops = [];
    const hudParts = [];
    if (doV) {
      if (startPatch?.oscA?.warp1?.mode === 'off') {
        ops.push(
          { op: 'set', target: 'oscA.warp1.mode', value: 'fm' },
          { op: 'set', target: 'oscA.warp1.source', value: 'oscB' },
        );
      }
      const amt = round2(clamp01((startPatch?.oscA?.warp1?.amount ?? 0) - totalDy * 2.0));
      ops.push({ op: 'set', target: 'oscA.warp1.amount', value: amt });
      hudParts.push(`${doH ? 'Warp' : 'Osc A Warp'} ${Math.round(amt * 100)}%`);
    }
    if (doH) {
      if ((startPatch?.oscA?.unison?.count ?? 1) < 3) {
        ops.push({ op: 'set', target: 'oscA.unison.count', value: 3 });
      }
      const width = round2(clamp01((startPatch?.oscA?.unison?.width ?? 0.8) + totalDx * 1.8));
      const detune = round2(clamp01((startPatch?.oscA?.unison?.detune ?? 0.25) + totalDx * 1.3));
      ops.push(
        { op: 'set', target: 'oscA.unison.width', value: width },
        { op: 'set', target: 'oscA.unison.detune', value: detune },
      );
      if (totalDx > 0) {
        const utilSlot = findActiveFxSlot(startPatch, 'utility');
        if (utilSlot) {
          const uL = lookup(schema, `${utilSlot}.width`, startPatch);
          const curUtilWidth = uL.error ? 1 : (uL.read() ?? 1);
          if (curUtilWidth < 1) {
            const nextUtilWidth = round2(clamp(curUtilWidth + totalDx * 1.8, 0, 1));
            ops.push({ op: 'set', target: `${utilSlot}.width`, value: nextUtilWidth });
          }
        }
      }
      hudParts.push(`Width ${Math.round(width * 100)}% \u00b7 Detune ${Math.round(detune * 100)}%`);
    }
    return {
      ops,
      hud: `WINGS \u00b7 ${hudParts.join(' \u00b7 ')}`,
    };
  }

  if (z === 'halo') {
    const ops = [];
    const hudParts = [];
    let filter1Queued = false;
    const ensureFilter1 = () => {
      if (!filter1Queued) {
        ops.push(...enableAndFeedFilter1Ops(startPatch));
        filter1Queued = true;
      }
    };
    if (doV) {
      const sp =
        findActiveFxSlot(startPatch, 'bode') ||
        findActiveFxSlot(startPatch, 'reverb') ||
        findActiveFxSlot(startPatch, 'delay') ||
        findSlot(startPatch, 'bode') ||
        findSlot(startPatch, 'reverb') ||
        findSlot(startPatch, 'delay');
      if (sp) {
        const bL = lookup(schema, `${sp}.bypass`, startPatch);
        if (!bL.error && isSlotBypassed(bL.read())) {
          ops.push({ op: 'set', target: `${sp}.bypass`, value: 0 });
        }
        const L = lookup(schema, `${sp}.mix`, startPatch);
        const curMix = L.error ? 0.25 : (L.read() ?? 0.25);
        const mix = round2(clamp01(curMix - totalDy * 2.0));
        const slotType = L.slot?.type ?? 'space';
        ops.push({ op: 'set', target: `${sp}.mix`, value: mix });
        hudParts.push(`${slotType.toUpperCase()} Mix ${Math.round(mix * 100)}%`);
      } else {
        ensureFilter1();
        const cutoff = filterCutoffSweep(schema, startPatch, totalDy, 2.0);
        ops.push({ op: 'set', target: 'filter1.cutoff', value: cutoff });
        hudParts.push(`Filter Cutoff ${cutoff} Hz`);
      }
    }
    if (doH) {
      if (startPatch?.lfo1?.sync !== 0) {
        ops.push({ op: 'set', target: 'lfo1.sync', value: 0 });
      }
      if (startPatch?.lfo1?.mode === 'envelope') {
        ops.push({ op: 'set', target: 'lfo1.mode', value: 'trigger' });
      }
      if (!hasAudibleLfo1Route(startPatch)) {
        const rackFilter = !startPatch?.filter1?.on && !filter1Queued ? findActiveFxSlot(startPatch, 'filter') : null;
        let modTarget = 'filter1.cutoff';
        let modAmount = 0.35;
        if (rackFilter) {
          modTarget = `${rackFilter}.cutoff`;
          modAmount = -0.32;
        } else {
          ensureFilter1();
        }
        const matrixRows = Array.isArray(startPatch?.matrix) ? startPatch.matrix : [];
        const hasGatedCopy = matrixRows.some((r) => r && r.source === 'lfo1' && r.target === modTarget);
        if (hasGatedCopy && matrixRows.length < 32) {
          ops.push({ op: 'addRow', source: 'lfo1', target: modTarget, amount: modAmount });
        } else {
          ops.push({ op: 'modulate', source: 'lfo1', target: modTarget, amount: modAmount, unbypass: true });
        }
      }
      const rateDef = lookup(schema, 'lfo1.rate', startPatch).def;
      const minRate = Math.max(rateDef?.min ?? 0.01, 0.1);
      const maxRate = Math.min(rateDef?.max ?? 1000, 24);
      const baseRate = clamp(Number(startPatch?.lfo1?.rate) || 2, minRate, maxRate);
      const rate = round2(clamp(baseRate * Math.exp(totalDx * 3.8), minRate, maxRate));
      ops.push({ op: 'set', target: 'lfo1.rate', value: rate });
      hudParts.push(`LFO 1 Rate ${rate.toFixed(2)} Hz`);
    }
    return {
      ops,
      hud: `HALO \u00b7 ${hudParts.join(' \u00b7 ')}`,
    };
  }

  // Default: Crown (Filter 1 cutoff vertically, Filter 1 resonance & drive horizontally).
  // Crown sits in the top third of the canvas, so 3.0x lets an upward stroke reach 20 kHz cleanly.
  const ops = [...enableAndFeedFilter1Ops(startPatch)];
  const hudParts = [];
  if (doV) {
    const cutoff = filterCutoffSweep(schema, startPatch, totalDy, 3.0);
    ops.push({ op: 'set', target: 'filter1.cutoff', value: cutoff });
    hudParts.push(`${doH ? 'Cutoff' : 'Filter 1 Cutoff'} ${cutoff} Hz`);
  }
  if (doH) {
    const res = round2(clamp01((startPatch?.filter1?.res ?? 0.15) + totalDx * 1.6));
    const drive = round2(clamp01((startPatch?.filter1?.drive ?? 0) + totalDx * 1.4));
    ops.push(
      { op: 'set', target: 'filter1.res', value: res },
      { op: 'set', target: 'filter1.drive', value: drive },
    );
    hudParts.push(`Res ${Math.round(res * 100)}% \u00b7 Drive ${Math.round(drive * 100)}%`);
  }
  return {
    ops,
    hud: `CROWN \u00b7 ${hudParts.join(' \u00b7 ')}`,
  };
}

function defaultFeatures() {
  return {
    rms: 0,
    peak: 0,
    voices: 0,
    sub: 0,
    bass: 0,
    lowMid: 0,
    mid: 0,
    presence: 0,
    air: 0,
    lowMidRatioDb: -20,
    crest: 10,
    correlationLow: 1,
    brightness: 0,
    drive: 0,
    cutoffNorm: 1,
    widthNorm: 0,
    edge: 0,
    tempo: 120,
    level: 0.8,
    macros: new Array(8).fill(0),
    lfoOut: new Array(10).fill(0),
    lfoPh: new Array(10).fill(0),
    envOut: new Array(4).fill(0),
  };
}

function defaultSetTimer(fn, ms) {
  const handle = setTimeout(fn, ms);
  if (handle && typeof handle.unref === 'function') handle.unref();
  return handle;
}

export function createPageController(schema, opts = {}) {
  const host = opts.host ?? {};
  const creatures = Array.isArray(opts.creatures) && opts.creatures.length
    ? [...opts.creatures]
    : ['glass', 'example'];
  const createModelAdapter = opts.createModelAdapter ?? null;
  const now = opts.now ?? (() => performance.now());
  const setTimer = opts.setTimer ?? defaultSetTimer;
  const clearTimer = opts.clearTimer ?? ((id) => clearTimeout(id));

  const plog = (msg) => {
    try { host.log?.(String(msg)); } catch {}
  };

  const codec = createEngineCodec(schema, {
    onRefused: (id, value, ctx) => {
      plog(ctx === 'rack'
        ? `write refused: ${id} = ${value}, default sent`
        : `write refused: ${id} = ${value}`);
    },
  });

  const session = createSession(schema, {
    tempo: 120,
    init: (p) => initFreshPatch(p, schema),
  });
  codec.ensurePatchShape(session.patch);

  const defaultCreature = creatures.includes('alive-3d') ? 'alive-3d' : creatures[0];
  let selectedCreature = defaultCreature;
  let geminiKey = String(opts.initialGeminiKey ?? '').trim();
  const refreshModelAdapter = () => {
    session.model = geminiKey.length > 15 && typeof createModelAdapter === 'function'
      ? createModelAdapter({ key: geminiKey })
      : null;
  };
  refreshModelAdapter();

  const patchListeners = new Set();
  const patchPreviewListeners = new Set();
  const featureListeners = new Set();
  const echoListeners = new Set();
  const awakeListeners = new Set();
  const flawListeners = new Set();
  const zoneHudListeners = new Set();
  const macroNameListeners = new Set();
  const presetListeners = new Set();

  const factoryPresets = Object.freeze(
    FACTORY_PRESET_SPECS.map((spec) =>
      Object.freeze({
        id: spec.id,
        name: spec.name,
        category: spec.category,
        description: spec.description,
        auditionNotes: spec.auditionNotes,
      }),
    ),
  );
  const presetSpecById = new Map(FACTORY_PRESET_SPECS.map((s) => [s.id, s]));
  const presetMetaById = new Map(factoryPresets.map((p) => [p.id, p]));
  const presetPatchCache = new Map();
  const presetJsonCache = new Map();

  let activePresetId = null;
  let presetDirty = false;

  function getCachedPresetPatch(id) {
    if (!presetPatchCache.has(id)) {
      const spec = presetSpecById.get(id);
      if (!spec) return null;
      const built = buildFactoryPatch(schema, spec);
      presetPatchCache.set(id, built);
      presetJsonCache.set(id, JSON.stringify(built));
    }
    return presetPatchCache.get(id);
  }

  function matchLoadedFactoryPresetId() {
    if (presetJsonCache.size === 0) return null;
    const cur = JSON.stringify(session.patch);
    for (const [id, json] of presetJsonCache) {
      if (json === cur) return id;
    }
    return null;
  }

  function currentPresetState() {
    return Object.freeze({
      id: activePresetId,
      preset: activePresetId ? (presetMetaById.get(activePresetId) ?? null) : null,
      dirty: presetDirty,
    });
  }

  function emitPresetState() {
    emit(presetListeners, 'preset listener', currentPresetState());
  }

  function markPresetDirty() {
    if (activePresetId && !presetDirty) {
      presetDirty = true;
      emitPresetState();
    }
  }

  const subscribe = (set, fn) => {
    if (typeof fn !== 'function') return () => {};
    set.add(fn);
    return () => { set.delete(fn); };
  };

  const emit = (set, label, ...args) => {
    for (const fn of set) {
      try { fn(...args); } catch (err) { plog(`${label}: ${err?.message ?? err}`); }
    }
  };

  let lastMacroNames = null;
  function syncMacroNames() {
    const names = macroNamesFromPatch(session.patch);
    const changed =
      !lastMacroNames ||
      names.length !== lastMacroNames.length ||
      names.some((n, i) => n !== lastMacroNames[i]);
    if (changed) {
      lastMacroNames = names;
      try { host.setMacroNames?.(names); } catch (err) { plog(`setMacroNames: ${err?.message ?? err}`); }
      emit(macroNameListeners, 'macro name listener', names);
    }
    return changed;
  }

  function serializeSession() {
    const snap = JSON.parse(exportSession(session));
    snap.creature = selectedCreature;
    snap.presetId = activePresetId;
    snap.presetDirty = presetDirty;
    return JSON.stringify(snap);
  }

  function snapshotPatch() {
    return JSON.stringify(session.patch);
  }

  let committed = serializeSession();
  let requestId = 0;
  let committedId = 0;
  let previewSent = false;

  async function pushToHost(writes, rack, includeSession = true) {
    const id = ++requestId;
    const patchJson = snapshotPatch();
    const sessionJson = includeSession ? serializeSession() : null;
    if (!includeSession) previewSent = true;
    try {
      const applied = typeof host.applyEdits === 'function'
        ? await host.applyEdits(writes, rack ?? null, patchJson, sessionJson)
        : writes.length;
      if (applied !== writes.length) throw new Error('Engine rejected the edit');
    } catch (err) {
      plog(`applyEdits: ${err?.message ?? err}`);
      if (id !== requestId) return -1;

      // The first edit can fail before the host has a saved session. Restore
      // history and focus too, so Undo never replays a refused transaction.
      let liveHost;
      try { liveHost = await host.getHostParams?.(); } catch {}
      if (id !== requestId) return -1;
      importSession(session, committed);
      if (liveHost) syncHostParams(session, liveHost);
      const prevSnap = JSON.parse(committed);
      selectedCreature = prevSnap.creature;
      activePresetId = typeof prevSnap.presetId === 'string' && presetMetaById.has(prevSnap.presetId)
        ? prevSnap.presetId
        : null;
      presetDirty = !!prevSnap.presetDirty && !!activePresetId;
      codec.ensurePatchShape(session.patch);
      pendingPreviewWrites.clear();
      pendingPreviewStructural = false;
      if (sculptDrag?.noteKey) releaseVoice(sculptDrag.noteKey);
      sculptDrag = null;
      syncMacroNames();
      emitPresetState();
      notifyPatchChange('');
      emitEcho('Engine rejected the edit. Restored the last accepted patch.');
      // A previous preview may have landed even though its final commit failed.
      if (previewSent) {
        previewSent = false;
        await resync(0);
      }
      return -1;
    }
    if (includeSession && id > committedId) {
      committedId = id;
      committed = sessionJson;
      if (id === requestId) previewSent = false;
      if (typeof host.saveSession === 'function') {
        try { await host.saveSession(sessionJson, patchJson); } catch (err) { plog(`saveSession: ${err?.message ?? err}`); }
      }
    }
    return writes.length;
  }

  async function resync(rampMs = 0) {
    const payload = codec.encodeResync(session.patch, rampMs);
    syncMacroNames();
    return pushToHost(payload.writes, payload.rack, true);
  }

  const activity = createActivity();
  const pointer = { x: -1, y: -1 };
  const feat = defaultFeatures();
  const activeVoices = new Map();

  let isAwake = false;
  let holdLatchEnabled = false;
  const holdListeners = new Set();
  let qwertyPianoMode = false;
  let octaveShift = -1;
  let auditionTimerId = null;

  let currentSignals = null;
  let currentFlaws = evaluateFlaws(null);
  let lastFlawSig = null;

  const pendingPreviewWrites = new Map();
  let pendingPreviewStructural = false;
  let pendingPreviewRampMs = 20;

  let sculptDrag = null;
  let lastSentence = '';
  let lastSentenceAt = -Infinity;

  const isPreview = key => key === 'audition_one_shot' || key.startsWith('ptr_');
  // Native hosts arbitrate against live MIDI on the audio thread. Older
  // hosts can only use the last meter frame.
  const canPreview = () => !holdLatchEnabled && !activeVoices.size && (!!host.previewOn || !(feat.voices > 0));

  function triggerVoice(noteId, midiNote, velocity = 0.85) {
    releaseVoice(noteId);
    const automatic = isPreview(noteId);
    if (!automatic && host.previewOn) {
      // A native preview may have been suppressed by MIDI. Always send the
      // explicit attack, and never let a timer or pointer release it later.
      for (const [key, pitch] of activeVoices) {
        if (!isPreview(key)) continue;
        if (pitch === midiNote) activeVoices.delete(key);
        else releaseVoice(key);
        if (key === 'audition_one_shot') {
          clearTimer(auditionTimerId);
          auditionTimerId = null;
        }
      }
    }
    const sounding = [...activeVoices.values()].includes(midiNote);
    activeVoices.set(noteId, midiNote);
    if (sounding) return;
    try {
      if (automatic && host.previewOn) host.previewOn(midiNote, velocity);
      else host.noteOn?.(midiNote, velocity);
    } catch {}
  }

  function releaseVoice(noteId) {
    if (!activeVoices.has(noteId)) return;
    const midi = activeVoices.get(noteId);
    activeVoices.delete(noteId);
    if ([...activeVoices.values()].includes(midi)) return;
    try { host.noteOff?.(midi); } catch {}
  }

  function releaseAllVoices() {
    holdLatchEnabled = false;
    for (const key of [...activeVoices.keys()]) releaseVoice(key);
    emit(holdListeners, 'hold listener', false);
  }

  function updateSingleNoteLatch() {
    if (!isAwake) return;
    if (holdLatchEnabled) triggerVoice('latch_c2', 36, 0.88);
    else releaseVoice('latch_c2');
  }

  function triggerAuditionPreview(explicitNote = null) {
    if (canPreview()) {
      if (auditionTimerId != null) {
        clearTimer(auditionTimerId);
        auditionTimerId = null;
      }
      const p = session.patch;
      const isHighPatch = (p?.oscB?.oct ?? 0) >= 1 && (p?.sub?.on ? p.sub.level : 0) < 0.55;
      const refNote = Number.isFinite(explicitNote) ? explicitNote : (isHighPatch ? 48 : 36);
      const holdMs = (p?.env1?.decay ?? 1000) / 1000 < 0.35 && (p?.env1?.sustain ?? 1) < 0.3 ? 420 : 1650;
      triggerVoice('audition_one_shot', refNote, 0.88);
      auditionTimerId = setTimer(() => {
        auditionTimerId = null;
        releaseVoice('audition_one_shot');
      }, holdMs);
    }
  }

  function emitEcho(msg) {
    emit(echoListeners, 'ui echo listener', msg);
  }

  function notifyPatchChange(echoMsg, result = null) {
    emit(patchListeners, 'ui patch listener', echoMsg, result);
  }

  function notifyPatchPreview(hudText = null) {
    emit(patchPreviewListeners, 'ui patch preview listener', hudText);
  }

  function emitZoneHud(textOrNull) {
    emit(zoneHudListeners, 'zone hud listener', textOrNull);
  }

  function updateFlawState(signals) {
    const flaws = evaluateFlaws(signals);
    currentFlaws = flaws;
    if (!isAwake) return flaws;
    const sig = flaws.chips.map((c) => c.key).join(',');
    if (sig !== lastFlawSig) {
      lastFlawSig = sig;
      emit(flawListeners, 'flaw listener', flaws, signals);
    }
    return flaws;
  }

  function computeSnapshotSignals(timeSec) {
    const t = Number.isFinite(timeSec) ? timeSec : now() * 0.001;
    return computeSignals(
      feat,
      session.patch,
      {
        time: t,
        active: activity.activeAt(t, feat),
        pointerX: pointer.x,
        pointerY: pointer.y,
      },
      currentSignals,
    );
  }

  function awaken(skipAudition = false) {
    const tSec = now() * 0.001;
    activity.input(tSec);
    if (!isAwake) {
      isAwake = true;
      if (!skipAudition) triggerAuditionPreview();
      emitEcho(WAKE_ECHO);
      emit(awakeListeners, 'awake listener', { skipAudition: !!skipAudition });
      const snap = currentSignals ?? computeSnapshotSignals(tSec);
      updateFlawState(snap);
    }
  }

  async function restore() {
    let restored = false;
    try {
      const savedSession = await host.getSession?.();
      if (typeof savedSession === 'string' && savedSession.length > 2 && importSession(session, savedSession)) {
        codec.ensurePatchShape(session.patch);
        restored = true;
        try {
          const parsed = JSON.parse(migrateSavedJson(savedSession));
          if (parsed && typeof parsed.creature === 'string' && creatures.includes(parsed.creature)) {
            selectedCreature = parsed.creature;
          }
          if (parsed && typeof parsed.presetId === 'string' && presetMetaById.has(parsed.presetId)) {
            activePresetId = parsed.presetId;
            presetDirty = !!parsed.presetDirty;
          } else {
            activePresetId = null;
            presetDirty = false;
          }
        } catch {}
      } else {
        const savedPatch = await host.getPatch?.();
        if (typeof savedPatch === 'string' && savedPatch.length > 2) {
          const p = JSON.parse(migrateSavedJson(savedPatch));
          if (p && p.fx && p.matrix) {
            session.patch = codec.ensurePatchShape(p);
            restored = true;
          }
        }
      }
      const liveHost = await host.getHostParams?.();
      if (liveHost && typeof liveHost === 'object') {
        syncHostParams(session, liveHost);
      }
    } catch (err) {
      plog(`session restore: ${err?.message ?? err}`);
    }

    committed = serializeSession();
    if (!restored) {
      await resync(0);
    } else {
      syncMacroNames();
    }
    emitPresetState();
    notifyPatchChange('');
    return { restored, creature: selectedCreature, patch: session.patch, presetId: activePresetId };
  }

  function flushPreview(rampMs = pendingPreviewRampMs) {
    if (pendingPreviewWrites.size === 0 && !pendingPreviewStructural) return 0;
    const writes = [];
    for (const [id, val] of pendingPreviewWrites) {
      const w = codec.writeFor(session.patch, id, val, rampMs);
      if (w) writes.push(w);
    }
    const rack = pendingPreviewStructural ? codec.engineRack(session.patch) : null;
    pendingPreviewWrites.clear();
    pendingPreviewStructural = false;
    if (writes.length || rack) {
      pushToHost(writes, rack, false);
    }
    return writes.length;
  }

  async function applySessionTurnResult(r, opts = {}) {
    codec.ensurePatchShape(session.patch);
    const macroChanged = syncMacroNames();
    const payload = codec.encodeSessionResult(session.patch, r, {
      rampMs: opts.rampMs,
      resyncRampMs: opts.resyncRampMs,
    });
    const shouldPersist =
      r.resync ||
      payload.writes.length > 0 ||
      payload.rack !== null ||
      (r.accepted && r.accepted.length > 0) ||
      (r.asks && r.asks.length > 0) ||
      !!session.pending ||
      macroChanged;

    if (shouldPersist) {
      const applied = await pushToHost(payload.writes, payload.rack, true);
      if (applied < 0) return { kind: 'nothing', accepted: [], rejected: [{ reason: 'Engine rejected the edit' }], writes: [] };
      if (payload.writes.length || payload.rack) {
        plog(`applied ${applied} writes${payload.rack ? ' + rack' : ''}`);
      }
    }

    const msg = r.echo || 'Nothing changed';
    plog(`echo: ${msg}`);
    emitEcho(msg);
    notifyPatchChange(msg, r);
    const audiblyChanged = r.resync || (r.accepted && r.accepted.some((a) => !a.same));
    if (audiblyChanged && !opts.skipAudition) {
      triggerAuditionPreview(opts.auditionNote);
    }
    return r;
  }

  async function submitSentence(promptText, callOpts = {}) {
    if (!promptText || !String(promptText).trim()) return null;
    const text = String(promptText).trim();
    const nowMs = now();
    const isMetaCmd = /^(undo|redo|start over|reset|init)\b/i.test(text);
    if (!callOpts.force && !isMetaCmd && text === lastSentence && nowMs - lastSentenceAt < 600) {
      plog(`duplicate submit ignored: ${text}`);
      return null;
    }
    lastSentence = text;
    lastSentenceAt = nowMs;
    // A queued drag frame must reach the engine before a newer sentence
    // can supersede it, even when both arrive within one animation frame.
    flushPreview();

    const p = session.patch;
    plog(
      `sentence: ${text} | rack ${(p.fx?.main ?? []).map((x) => x.type).join(',')} | f1 ${
        p.filter1?.on ? 'on ' + Math.round(p.filter1.cutoff) : 'off'
      } | rows ${(p.matrix ?? []).map((r) => `${r.source}>${r.target} ${r.amount}`).join(',')}`,
    );

    awaken(true);
    session.tempo = feat.tempo || 120;

    const r = await sayAsync(session, text, {
      features: {
        rms: feat.rms,
        lowMidRatioDb: feat.lowMidRatioDb,
        crest: feat.crest,
        correlationLow: feat.correlationLow,
        brightness: feat.brightness,
      },
      onThinking: (msg) => emitEcho(msg),
    });

    if (r.discarded) return null;
    if (r.unparsed.length && !session.model) {
      r.echo += ' \u00b7 (open-ended requests need a model key: Cmd-K)';
    }
    plog(
      `ops: ${JSON.stringify(r.ops)} | accepted ${r.accepted.length} rejected ${r.rejected.length}${
        r.unparsed.length ? ' | unparsed ' + JSON.stringify(r.unparsed) : ''
      }${r.asks.length ? ' | ask' : ''}`,
    );

    if (r.resync && /^(start over|reset|init)\b/i.test(text)) {
      activePresetId = null;
      presetDirty = false;
      emitPresetState();
    } else if (r.resync && /^(undo|redo)\b/i.test(text)) {
      activePresetId = matchLoadedFactoryPresetId();
      presetDirty = false;
      emitPresetState();
    } else if (r.accepted && r.accepted.some((a) => !a.same)) {
      markPresetDirty();
    }

    return applySessionTurnResult(r, { skipAudition: callOpts.skipAudition });
  }

  async function loadPreset(idOrIndex, callOpts = {}) {
    let spec = null;
    if (typeof idOrIndex === 'number' && Number.isInteger(idOrIndex)) {
      spec = FACTORY_PRESET_SPECS[idOrIndex] ?? null;
    } else if (typeof idOrIndex === 'string') {
      spec = presetSpecById.get(idOrIndex) ?? null;
    }
    if (!spec) return null;

    const patch = getCachedPresetPatch(spec.id);
    if (!patch) return null;

    awaken(true);
    flushPreview(0);
    lastSentence = '';
    const r = sessionLoadPatch(session, patch, { name: spec.name });
    activePresetId = spec.id;
    presetDirty = false;
    emitPresetState();
    return applySessionTurnResult(r, {
      skipAudition: callOpts.skipAudition,
      auditionNote: spec.auditionNotes?.[0],
      resyncRampMs: callOpts.rampMs ?? 12,
    });
  }

  async function stepPreset(delta = 1, callOpts = {}) {
    const len = FACTORY_PRESET_SPECS.length;
    if (!len) return null;
    const step = delta >= 0 ? 1 : -1;
    const curIdx = activePresetId ? FACTORY_PRESET_SPECS.findIndex((s) => s.id === activePresetId) : -1;
    const nextIdx = curIdx < 0
      ? (step > 0 ? 0 : len - 1)
      : (curIdx + step + len) % len;
    return loadPreset(FACTORY_PRESET_SPECS[nextIdx].id, callOpts);
  }

  async function undo(callOpts = {}) {
    awaken(true);
    lastSentence = '';
    const r = sessionUndo(session);
    if (r.resync) {
      activePresetId = matchLoadedFactoryPresetId();
      presetDirty = false;
      emitPresetState();
    }
    return applySessionTurnResult(r, { skipAudition: callOpts.skipAudition });
  }

  async function redo(callOpts = {}) {
    awaken(true);
    lastSentence = '';
    const r = sessionRedo(session);
    if (r.resync) {
      activePresetId = matchLoadedFactoryPresetId();
      presetDirty = false;
      emitPresetState();
    }
    return applySessionTurnResult(r, { skipAudition: callOpts.skipAudition });
  }

  // JUCE posts these calls in order with applyEdits. Send the end only after the final write.
  const hostGestures = new Map();
  function beginHostGesture(id) {
    if (!/^(macro[1-8]\.value|master\.level)$/.test(id) || hostGestures.has(id)) return false;
    const index = codec.writeFor(session.patch, id, 0)?.index;
    if (index == null) return false;
    hostGestures.set(id, index);
    host.beginHostGesture?.(index);
    return true;
  }

  function endHostGesture(id) {
    const index = hostGestures.get(id);
    if (index == null) return;
    hostGestures.delete(id);
    host.endHostGesture?.(index);
  }

  // Single-parameter console edit. `history: false` queues live preview frames without undo entries;
  // instant controls (selects, toggles, double-click resets) omit `history: false` to record 1 undo step.
  function editParam(id, value, editOpts = {}) {
    const live = editOpts.history === false;
    const r = applyConsoleEdit(session, id, value, {
      history: !live,
      label: editOpts.label,
      beforeSnapshot: editOpts.beforeSnapshot,
    });
    codec.ensurePatchShape(session.patch);
    const macroChanged = syncMacroNames();

    if (r.rejected.length) {
      emitEcho(r.echo);
      return r;
    }

    if (live) {
      for (const w of r.writes) {
        if (!/^matrix\[/.test(w.id)) pendingPreviewWrites.set(w.id, w.to);
      }
      if (r.structural) pendingPreviewStructural = true;
      pendingPreviewRampMs = editOpts.rampMs ?? 18;
      if (editOpts.immediate) flushPreview(editOpts.rampMs ?? 20);
      return r;
    }

    if (r.kind === 'applied' || macroChanged) {
      if (r.kind === 'applied') markPresetDirty();
      const payload = codec.encodeSessionResult(session.patch, r, { rampMs: editOpts.rampMs ?? 20 });
      pushToHost(payload.writes, payload.rack, true);
      if (editOpts.echo) emitEcho(editOpts.echoText ?? r.echo);
    }
    return r;
  }

  // Finalizes a continuous single-parameter drag as 1 undo step against `beforeSnapshot`.
  function commitParam(id, value, commitOpts = {}) {
    pendingPreviewWrites.delete(id);
    flushPreview(commitOpts.rampMs ?? 15);
    const r = applyConsoleEdit(session, id, value, {
      beforeSnapshot: commitOpts.beforeSnapshot,
      label: commitOpts.label,
    });
    codec.ensurePatchShape(session.patch);
    const macroChanged = syncMacroNames();

    if (r.rejected.length) {
      emitEcho(r.echo);
      return r;
    }

    if (r.kind === 'applied' || macroChanged) {
      if (r.kind === 'applied') markPresetDirty();
      const rampMs = commitOpts.rampMs ?? 15;
      const payload = codec.encodeSessionResult(session.patch, r, { rampMs });
      if (!payload.writes.length && !/^matrix\[/.test(id)) {
        const L = lookup(schema, id, session.patch);
        if (!L.error) {
          const w = codec.writeFor(session.patch, L.def.id, L.read(), rampMs);
          if (w) payload.writes.push(w);
        }
      }
      pushToHost(payload.writes, payload.rack, true);
      if (commitOpts.echo) emitEcho(commitOpts.echoText ?? r.echo);
    }
    return r;
  }

  // Validated structural Rack/Matrix edits and atomic multi-op gestures/presets through session.applyDirect.
  function applyOps(ops, opOpts = {}) {
    const live = opOpts.history === false;
    if (!live) flushPreview(opOpts.rampMs ?? 20);
    const r = applyDirect(session, ops, {
      beforeSnapshot: opOpts.beforeSnapshot,
      label: opOpts.label,
      history: opOpts.history,
      partial: opOpts.partial,
    });
    codec.ensurePatchShape(session.patch);
    const macroChanged = syncMacroNames();

    if (r.rejected.length && r.kind === 'nothing') {
      if (opOpts.echo !== false) emitEcho(r.echo);
      return r;
    }

    if (live) {
      for (const w of r.writes) {
        if (!/^matrix\[/.test(w.id)) pendingPreviewWrites.set(w.id, w.to);
      }
      if (r.structural) pendingPreviewStructural = true;
      pendingPreviewRampMs = opOpts.rampMs ?? 20;
      return r;
    }

    if (r.kind === 'applied' || macroChanged) {
      if (r.kind === 'applied') markPresetDirty();
      const rampMs = opOpts.rampMs ?? 30;
      const payload = codec.encodeSessionResult(session.patch, r, { rampMs });
      if (!payload.writes.length && opOpts.beforeSnapshot != null) {
        for (const op of ops ?? []) {
          if (op?.op === 'set' && op.target && !/^matrix\[/.test(op.target)) {
            const L = lookup(schema, op.target, session.patch);
            if (!L.error) {
              const w = codec.writeFor(session.patch, L.def.id, L.read(), rampMs);
              if (w) payload.writes.push(w);
            }
          }
        }
      }
      pushToHost(payload.writes, payload.rack, true);
      if (opOpts.echo !== false) emitEcho(opOpts.echoText ?? r.echo);
      if (opOpts.notifyPatchChange) notifyPatchChange(opOpts.echoText ?? r.echo, r);
    }
    return r;
  }

  function receiveFeatures(f, timeSec) {
    if (f && typeof f === 'object') Object.assign(feat, f);
    // A delayed meter frame must not replace the last pointer value before commit.
    const macros = hostGestures.size && Array.isArray(feat.macros)
      ? feat.macros.map((v, i) => hostGestures.has(`macro${i + 1}.value`) ? undefined : v)
      : feat.macros;
    syncHostParams(session, { macros, level: hostGestures.has('master.level') ? undefined : feat.level });
    const tSec = Number.isFinite(timeSec) ? timeSec : now() * 0.001;
    activity.hostParams(tSec, feat.macros, feat.level);
    if (!isAwake && hasSound(feat)) awaken(true);

    const sig = computeSnapshotSignals(tSec);
    const flaws = updateFlawState(sig);
    emit(featureListeners, 'ui feature listener', feat, sig, flaws);
    return { signals: sig, flaws };
  }

  function stepFrame(nowMs) {
    const tSec = (Number.isFinite(nowMs) ? nowMs : now()) * 0.001;
    if (isAwake) flushPreview();
    currentSignals = computeSignals(
      feat,
      session.patch,
      {
        time: tSec,
        active: activity.activeAt(tSec, feat),
        pointerX: pointer.x,
        pointerY: pointer.y,
      },
      currentSignals,
    );
    updateFlawState(currentSignals);
    return currentSignals;
  }

  function resolveCanvasSpan(width, height, canvasRect) {
    if (canvasRect && canvasRect.width > 0 && canvasRect.height > 0) {
      return {
        w: Math.max(1, canvasRect.width),
        h: Math.max(1, canvasRect.height),
      };
    }
    return {
      w: Math.max(1, width),
      h: Math.max(1, height),
    };
  }

  function resolveCanvasCoords(clientX, clientY, width, height, canvasRect) {
    if (canvasRect && canvasRect.width > 0 && canvasRect.height > 0) {
      return {
        x: (clientX - canvasRect.left) / Math.max(1, canvasRect.width),
        y: (clientY - canvasRect.top) / Math.max(1, canvasRect.height),
      };
    }
    return {
      x: clientX / Math.max(1, width),
      y: clientY / Math.max(1, height),
    };
  }

  function beginSculpt({ pointerId = 1, clientX = 0, clientY = 0, width = 1120, height = 700, canvasRect = null, zoneAt = null } = {}) {
    awaken(true);
    const viewW = Math.max(1, width);
    const viewH = Math.max(1, height);
    const span = resolveCanvasSpan(viewW, viewH, canvasRect);
    const pt = resolveCanvasCoords(clientX, clientY, viewW, viewH, canvasRect);
    const nx = clamp01(pt.x);
    const ny = clamp01(1.0 - pt.y);

    // Single-note sound audition by canvas region: left = C2, center = C3, right = C4.
    const midiNote = nx < 0.38 ? 36 : nx < 0.68 ? 48 : 60;
    const noteKey = canPreview() ? `ptr_${pointerId}` : null;
    if (noteKey) triggerVoice(noteKey, midiNote, 0.72 + 0.25 * ny);

    const rawZone = typeof zoneAt === 'function' ? zoneAt(pt.x, pt.y) : screenZoneAt(pt.x, pt.y);
    const zone = sculptZoneFromCreatureZone(rawZone);

    sculptDrag = {
      id: pointerId,
      noteKey,
      x0: clientX,
      y0: clientY,
      width: span.w,
      height: span.h,
      zone,
      sculpting: false,
      axis: null,
      beforeSnapshot: null,
      startPatch: null,
      lastOps: [],
      previewedIds: new Set(),
      previewedStructural: false,
    };
    return { zone, midiNote, noteKey };
  }

  function moveSculpt({
    pointerId = 1,
    clientX = 0,
    clientY = 0,
    width = sculptDrag?.width ?? 1120,
    height = sculptDrag?.height ?? 700,
    canvasRect = null,
    zoneAt = null,
    consoleActive = false,
  } = {}) {
    const viewW = Math.max(1, width);
    const viewH = Math.max(1, height);
    const pt = resolveCanvasCoords(clientX, clientY, viewW, viewH, canvasRect);
    const activeDrag = sculptDrag && sculptDrag.id === pointerId;
    pointer.x = activeDrag ? clamp01(pt.x) : pt.x;
    pointer.y = activeDrag ? clamp01(pt.y) : pt.y;
    activity.input(now() * 0.001);

    const nearBottom = !consoleActive && isAwake && clientY > viewH * 0.84;

    if (!consoleActive && isAwake && (!sculptDrag || !sculptDrag.sculpting)) {
      const rawZ = typeof zoneAt === 'function' ? zoneAt(pt.x, pt.y) : screenZoneAt(pt.x, pt.y);
      const hz = sculptZoneFromCreatureZone(rawZ);
      emitZoneHud(ZONE_HINTS[hz]);
    }

    if (!activeDrag) {
      return { sculpting: false, nearBottom };
    }

    const dxPx = clientX - sculptDrag.x0;
    const dyPx = clientY - sculptDrag.y0;
    if (!sculptDrag.sculpting) {
      if (Math.hypot(dxPx, dyPx) < SCULPT_THRESHOLD_PX) {
        return { sculpting: false, nearBottom };
      }
      sculptDrag.sculpting = true;
      sculptDrag.axis = Math.abs(dxPx) > Math.abs(dyPx) ? 'h' : 'v';
      sculptDrag.beforeSnapshot = snapshotPatch();
      sculptDrag.startPatch = JSON.parse(sculptDrag.beforeSnapshot);
    }

    const hasH = Math.abs(dxPx) >= SCULPT_THRESHOLD_PX;
    const hasV = Math.abs(dyPx) >= SCULPT_THRESHOLD_PX;
    if (hasH && hasV) sculptDrag.axis = 'xy';
    else if (hasH) sculptDrag.axis = 'h';
    else if (hasV) sculptDrag.axis = 'v';

    const span = resolveCanvasSpan(sculptDrag.width, sculptDrag.height, canvasRect);
    const totalDx = dxPx / span.w;
    const totalDy = dyPx / span.h;
    const inOrigin = Math.hypot(dxPx, dyPx) < SCULPT_THRESHOLD_PX;
    const { ops, hud } = inOrigin
      ? { ops: [], hud: ZONE_HINTS[sculptDrag.zone] }
      : buildSculptOps(
          schema,
          sculptDrag.startPatch,
          sculptDrag.zone,
          sculptDrag.axis,
          totalDx,
          totalDy,
        );
    sculptDrag.lastOps = ops;

    // Preview against the clean pre-drag snapshot so reversing direction never accumulates drift.
    session.patch = JSON.parse(sculptDrag.beforeSnapshot);
    const preview = applyDirect(session, ops, { history: false });
    codec.ensurePatchShape(session.patch);
    const writtenNow = new Set();
    for (const wr of preview.writes) {
      if (!/^matrix\[/.test(wr.id)) {
        pendingPreviewWrites.set(wr.id, wr.to);
        sculptDrag.previewedIds.add(wr.id);
        writtenNow.add(wr.id);
      }
    }
    // Reversing back to beforeSnapshot yields same === true (no write in preview.writes);
    // restore any previously previewed engine target to its exact current patch value.
    for (const id of sculptDrag.previewedIds) {
      if (writtenNow.has(id)) continue;
      const L = lookup(schema, id, session.patch);
      if (!L.error) pendingPreviewWrites.set(L.def.id, L.read());
    }
    if (preview.structural) sculptDrag.previewedStructural = true;
    if (preview.structural || sculptDrag.previewedStructural) pendingPreviewStructural = true;
    pendingPreviewRampMs = 18;

    if (hud) emitZoneHud(hud);
    notifyPatchPreview(hud);
    return { sculpting: true, zone: sculptDrag.zone, axis: sculptDrag.axis, ops, hud, nearBottom };
  }

  async function endSculpt({ pointerId = 1 } = {}) {
    if (!sculptDrag || sculptDrag.id !== pointerId) return null;
    const drag = sculptDrag;
    sculptDrag = null;
    if (drag.noteKey) releaseVoice(drag.noteKey);

    if (!drag.sculpting) return { sculpted: false };

    pendingPreviewWrites.clear();
    pendingPreviewStructural = false;

    // Restore exact pre-drag patch and commit through session.applyDirect as one atomic undo step.
    session.patch = JSON.parse(drag.beforeSnapshot);
    const dr = applyDirect(session, drag.lastOps, {
      beforeSnapshot: drag.beforeSnapshot,
      label: `Sculpted ${drag.zone}`,
    });
    codec.ensurePatchShape(session.patch);
    syncMacroNames();
    if (dr.kind === 'applied') markPresetDirty();

    const payload = codec.encodeSessionResult(session.patch, dr, { rampMs: 25 });
    if (drag.previewedIds.size > 0) {
      const seen = new Set(payload.writes.map((w) => w.index));
      for (const id of drag.previewedIds) {
        const L = lookup(schema, id, session.patch);
        if (!L.error) {
          const w = codec.writeFor(session.patch, L.def.id, L.read(), 25);
          if (w && !seen.has(w.index)) {
            seen.add(w.index);
            payload.writes.push(w);
          }
        }
      }
    }
    if (drag.previewedStructural && !payload.rack) {
      payload.rack = codec.engineRack(session.patch);
    }
    if (await pushToHost(payload.writes, payload.rack, true) < 0) return { sculpted: false };
    plog(`drag: ${dr.echo}`);
    emitEcho(dr.echo);
    notifyPatchChange(dr.echo, dr);
    return { sculpted: true, result: dr };
  }

  function cancelSculpt() {
    if (!sculptDrag) return;
    const drag = sculptDrag;
    sculptDrag = null;
    if (drag.noteKey) releaseVoice(drag.noteKey);
    if (drag.sculpting && drag.beforeSnapshot) {
      pendingPreviewWrites.clear();
      pendingPreviewStructural = false;
      session.patch = codec.ensurePatchShape(JSON.parse(drag.beforeSnapshot));
      notifyPatchPreview(null);
      if (previewSent) return resync(0);
    }
  }

  function leaveCanvas() {
    if (sculptDrag) return;
    pointer.x = -1;
    pointer.y = -1;
    emitZoneHud(null);
  }

  async function selectCreature(name) {
    selectedCreature = creatures.includes(name) ? name : defaultCreature;
    if (await pushToHost([], null, true) < 0) return selectedCreature;
    emitEcho(`Creature: ${selectedCreature}`);
    return selectedCreature;
  }

  function setGeminiKey(nextKey) {
    geminiKey = String(nextKey ?? '').trim();
    refreshModelAdapter();
    emitEcho(
      session.model
        ? 'EVO model bridge active for open-ended sentences'
        : 'EVO local grammar active (no key)',
    );
    return !!session.model;
  }

  function toggleHoldLatch() {
    awaken(true);
    holdLatchEnabled = !holdLatchEnabled;
    updateSingleNoteLatch();
    emit(holdListeners, 'hold listener', holdLatchEnabled);
    emitEcho(
      holdLatchEnabled
        ? 'Sustaining pure C2 reference note for hands-free sound design'
        : 'C2 latch released \u00b7 Click the creature or play a MIDI note',
    );
    return holdLatchEnabled;
  }

  function togglePianoMode() {
    awaken();
    qwertyPianoMode = !qwertyPianoMode;
    emitEcho(
      qwertyPianoMode
        ? 'QWERTY Piano active (A-L plays notes \u00b7 press / to prompt)'
        : 'Direct Prompt active (start typing anywhere to morph)',
    );
    return qwertyPianoMode;
  }

  function shiftOctave(delta) {
    octaveShift = clamp(octaveShift + Math.sign(delta), -2, 2);
    emitEcho(`Octave: C${octaveShift + 2}`);
    return octaveShift;
  }

  function canModulate(source, aux, target) {
    const L = lookup(schema, target, session.patch);
    if (L.error || !L.def) return L.error || 'unknown parameter';
    if (!L.def.modulatable || L.def.modTarget !== true) {
      return `${L.def.name ?? L.def.id} cannot be modulated`;
    }
    return perVoiceMismatch(schema, [source, aux ?? 'none'], L.def);
  }

  function choicesFor(id) {
    const L = lookup(schema, id, session.patch);
    return L.error ? null : builtChoices(schema, L.def);
  }

  function dispose() {
    if (auditionTimerId != null) {
      clearTimer(auditionTimerId);
      auditionTimerId = null;
    }
    releaseAllVoices();
  }

  return Object.freeze({
    schema,
    codec,
    get session() { return session; },
    get isAwake() { return isAwake; },
    get selectedCreature() { return selectedCreature; },
    get activePresetId() { return activePresetId; },
    get presetDirty() { return presetDirty; },
    factoryPresets,
    factoryPresetCategories: FACTORY_PRESET_CATEGORIES,
    get holdLatchEnabled() { return holdLatchEnabled; },
    get qwertyPianoMode() { return qwertyPianoMode; },
    get octaveShift() { return octaveShift; },
    get geminiKey() { return geminiKey; },
    get hasModel() { return !!session.model; },
    get pointer() { return { x: pointer.x, y: pointer.y }; },

    getPatch: () => session.patch,
    getFeatures: () => feat,
    getSignals: () => currentSignals ?? computeSnapshotSignals(),
    getFlaws: () => evaluateFlaws(currentSignals ?? computeSnapshotSignals()),
    getMacroNames: () => macroNamesFromPatch(session.patch),
    snapshotPatch,
    serializeSession,

    restore,
    resync,
    awaken,
    showEcho: emitEcho,
    submitSentence,
    loadPreset,
    stepPreset,
    undo,
    redo,

    editParam,
    beginHostGesture,
    endHostGesture,
    commitParam,
    applyOps,
    flushPreview,

    canModulate,
    builtChoices: choicesFor,
    modTargets: () => modTargets(schema, session.patch),

    receiveFeatures,
    stepFrame,

    beginSculpt,
    moveSculpt,
    endSculpt,
    cancelSculpt,
    leaveCanvas,

    triggerVoice,
    releaseVoice,
    releaseAllVoices,
    toggleHoldLatch,
    togglePianoMode,
    shiftOctave,
    selectCreature,
    setGeminiKey,

    onPatchChange: (fn) => subscribe(patchListeners, fn),
    onPatchPreview: (fn) => subscribe(patchPreviewListeners, fn),
    onFeatures: (fn) => subscribe(featureListeners, fn),
    onEcho: (fn) => subscribe(echoListeners, fn),
    onHoldChange: (fn) => subscribe(holdListeners, fn),
    onAwake: (fn) => subscribe(awakeListeners, fn),
    onFlawsChange: (fn) => subscribe(flawListeners, fn),
    onZoneHud: (fn) => subscribe(zoneHudListeners, fn),
    onMacroNamesChange: (fn) => subscribe(macroNameListeners, fn),
    onPresetChange: (fn) => subscribe(presetListeners, fn),

    dispose,
  });
}
