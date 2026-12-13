const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const clamp01 = (x) => clamp(x, 0, 1);
const finite = (x, fallback) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
const BUSES = ["main", "bus1", "bus2"];
const OSCS = ["oscA", "oscB", "oscC"];

// Patch switches are 0 or 1. Only true or 1 counts as set, so a stray string such as "0" is off.
const isSet = (v) => v === true || v === 1;

// The first slot of `type` across main, bus1, bus2 that is not bypassed, or null. A bypassed
// slot contributes nothing.
function findActiveSlot(patch, type) {
  const fx = patch && patch.fx;
  if (!fx || typeof fx !== "object") return null;
  for (let b = 0; b < BUSES.length; b++) {
    const list = fx[BUSES[b]];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      if (slot && slot.type === type && slot.params && !isSet(slot.params.bypass)) return slot;
    }
  }
  return null;
}

const slotParam = (patch, type, key) => {
  const slot = findActiveSlot(patch, type);
  return slot ? clamp01(finite(slot.params[key], 0)) : 0;
};

function readLfoLead(patch) {
  const rows = patch && Array.isArray(patch.matrix) ? patch.matrix : [];
  let bestIdx = -1;
  let bestAmt = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r || isSet(r.bypass)) continue;
    const m = /^lfo(\d+)$/.exec(String(r.source || ""));
    if (!m) continue;
    const idx = Number(m[1]) - 1;
    if (idx < 0 || idx >= 10) continue;
    const amt = Math.abs(finite(r.amount, 0));
    if (amt > bestAmt) {
      bestAmt = amt;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

function readWarp(patch) {
  if (!patch || typeof patch !== "object") return 0;
  let w = 0;
  for (let i = 0; i < OSCS.length; i++) {
    const osc = patch[OSCS[i]];
    if (!osc || !isSet(osc.on)) continue;
    if (osc.warp1 && osc.warp1.mode && osc.warp1.mode !== "off") {
      w = Math.max(w, clamp01(finite(osc.warp1.amount, 0)));
    }
    if (osc.warp2 && osc.warp2.mode && osc.warp2.mode !== "off") {
      w = Math.max(w, clamp01(finite(osc.warp2.amount, 0)));
    }
  }
  return w;
}

function readSqueeze(patch) {
  const comp = findActiveSlot(patch, "compressor");
  if (!comp) return 0;
  const ratio = finite(comp.params.ratio, 1);
  if (ratio <= 1) return 0;
  const mix = clamp01(finite(comp.params.mix, 1));
  const ratioNorm = clamp01((ratio - 1) / 19);
  const threshNorm = clamp01(-finite(comp.params.threshold, 0) / 60);
  const mb = isSet(comp.params.multiband) ? 0.25 : 0;
  return clamp01(mix * (ratioNorm * 0.6 + threshNorm * 0.4 + mb));
}

const AWAKE_HOLD_SECONDS = 3;
const SOUND_RMS = 0.002;
const SOUND_PEAK = 0.005;
// awake moves 4% of the remaining distance per frame at 60 frames per second, at any frame rate.
const AWAKE_KEEP_PER_SECOND = 0.96 ** 60;

// Whether a features frame carries sound: the test the activity clock applies, and the page's wake on sound.
export function hasSound(features) {
  const f = features || {};
  return finite(f.rms, 0) > SOUND_RMS || finite(f.peak, 0) > SOUND_PEAK;
}

// Whether EVO counts as active at `time` (seconds): sound now or within AWAKE_HOLD_SECONDS, or an
// input (pointer move, key, sentence, a host parameter moved from the DAW) within AWAKE_HOLD_SECONDS.
// The page and the lab both pass activeAt(...) to computeSignals as clock.active.
export function createActivity() {
  let last = -Infinity;
  let host = null;
  const input = (time) => { if (Number.isFinite(time)) last = Math.max(last, time); };
  return {
    input,
    // The eight macros and the master level as the host reports them. Returns true, and counts as input,
    // when any differs from the values seen last; the first values are only recorded.
    hostParams(time, macros, level) {
      const now = [...(Array.isArray(macros) ? macros : []), level].map((v) => finite(v, 0));
      const moved = host !== null && (now.length !== host.length || now.some((v, i) => Math.abs(v - host[i]) > 1e-6));
      host = now;
      if (moved) input(time);
      return moved;
    },
    activeAt(time, features) {
      if (hasSound(features)) last = Math.max(last, time);
      return time - last <= AWAKE_HOLD_SECONDS;
    },
  };
}

const pointerPair = (c) => {
  const x = c ? c.pointerX : undefined;
  const y = c ? c.pointerY : undefined;
  const inside = (v) => typeof v === "number" && v >= 0 && v <= 1;
  return inside(x) && inside(y) ? [x, y] : [-1, -1];
};

export function computeSignals(features, patch, clock, prev) {
  const f = features && typeof features === "object" ? features : {};
  const p = patch && typeof patch === "object" ? patch : {};
  const c = typeof clock === "object" && clock !== null ? clock : null;
  const rawTime = c ? c.time : clock;
  const time = Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : 0;
  const dt = prev && Number.isFinite(prev.time) ? clamp01(time - prev.time) : 0;

  const rms = Math.max(0, finite(f.rms, 0));
  const level = clamp01(rms);
  const peak = clamp01(finite(f.peak, 0));
  const notes = clamp(Math.round(finite(f.voices, 0)), 0, 64);

  const prevAwake = prev && Number.isFinite(prev.awake) ? clamp01(prev.awake) : 0;
  const awakeTarget = c && c.active === true ? 1 : 0;
  const awake = clamp01(awakeTarget + (prevAwake - awakeTarget) * AWAKE_KEEP_PER_SECOND ** dt);
  const [pointerX, pointerY] = pointerPair(c);

  const sub = Math.max(0, finite(f.sub, 0));
  const bass = Math.max(0, finite(f.bass, 0));
  const bands = Object.freeze([
    clamp01(sub),
    clamp01(bass),
    clamp01(finite(f.lowMid, 0)),
    clamp01(finite(f.mid, 0)),
    clamp01(finite(f.presence, 0)),
    clamp01(finite(f.air, 0)),
  ]);
  const envOut = Array.isArray(f.envOut) ? f.envOut : null;
  const lfoOut = Array.isArray(f.lfoOut) ? f.lfoOut : null;
  const lfoPh = Array.isArray(f.lfoPh) ? f.lfoPh : null;

  const env = Object.freeze([0, 1, 2, 3].map((i) => clamp01(finite(envOut ? envOut[i] : 0, 0))));
  const lfo = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => clamp(finite(lfoOut ? lfoOut[i] : 0, 0), -1, 1)));
  const lfoPhase = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => clamp01(finite(lfoPh ? lfoPh[i] : 0, 0))));

  const rawTempo = finite(f.tempo, 120);
  const tempo = rawTempo > 0 ? clamp(rawTempo, 20, 300) : 120;

  const filter1On = !!p.filter1 && isSet(p.filter1.on);
  const res1 = filter1On ? clamp01(finite(p.filter1.res, 0)) : 0;
  const res2 = p.filter2 && isSet(p.filter2.on) ? clamp01(finite(p.filter2.res, 0)) : 0;

  // Thresholds match CREATURE-TRAITS.md; defaults (lowMidRatioDb -20, correlationLow 1, crest 10) keep NaN silent.
  const lowMidRatioDb = finite(f.lowMidRatioDb, -20);
  const correlationLow = finite(f.correlationLow, 1);
  const crest = finite(f.crest, 10);
  const mud = rms > 0.01 ? clamp01((lowMidRatioDb + 6) / 12) : 0;
  const phase = sub + bass > 0.005 ? clamp01((0.38 - correlationLow) / 0.95) : 0;
  const strain = rms > 0.015 ? clamp01((5.2 - crest) / 3.4) : 0;

  return Object.freeze({
    time,
    dt,
    awake,
    level,
    peak,
    bands,
    brightness: clamp01(finite(f.brightness, 0)),
    width: clamp01(finite(f.widthNorm, 0)),
    notes,
    env,
    lfo,
    lfoPhase,
    lfoLead: readLfoLead(p),
    tempo,
    drive: clamp01(finite(f.drive, 0)),
    cutoff: clamp01(finite(f.cutoffNorm, 1)),
    resonance: clamp01(finite(f.resonance, Math.max(res1, res2))),
    warp: clamp01(finite(f.warp, readWarp(p))),
    warmth: clamp01(finite(f.warmth, finite(p.analog?.warmth, 0))),
    drift: clamp01(finite(f.drift, finite(p.analog?.drift, 0))),
    detune: clamp01(finite(f.detune, 0)),
    rackCutoff: clamp01(finite(f.rackCutoff, 1)),
    wobble: clamp01(4 * finite(f.wobble, 0)),
    lfoRate: clamp01(Math.log(Math.max(0.1, finite(f.lfoRate, finite(p.lfo1?.rate, 2))) / 0.1) / Math.log(240)),
    space: clamp01(finite(f.space, slotParam(p, "reverb", "mix") * 0.85
      + slotParam(p, "delay", "mix") * 0.65 + slotParam(p, "bode", "mix"))),
    squeeze: readSqueeze(p),
    edge: clamp01(finite(f.edge, 0)),
    formant: filter1On && p.filter1.type === "formant" ? 1 : 0,
    spread: clamp01(finite(f.spread, slotParam(p, "hyper", "dimMix"))),
    pointerX,
    pointerY,
    mud,
    phase,
    strain,
  });
}
