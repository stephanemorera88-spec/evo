// Analog Console view ES module. Renders and edits the patch through the Page Controller
// (all scalar, Rack, Matrix Row, gesture, and preset edits pass through lang/session.mjs).

import {
  getPath,
  lookup,
  toNorm as rawToNorm,
  fromNorm as rawFromNorm,
  modTargets,
  isSplitterType,
} from '../lang/validate.mjs';
import { evaluateFlaws } from './page-controller.mjs';
import {
  EB,
  EB_MID,
  EB_HOT,
  BLUE_PALETTE,
  getScopeAccentPalette,
  drawStainlessScopeGrid,
  strokeGlowingCurve,
  setSevenSeg,
  formatKnobSeg,
  buildKnobTicksMarkup,
  setKnobAtlasFrame,
  addCornerScrews,
  syncPortholeGeometry,
  hydrateStainlessHardware,
} from './console-hardware.mjs';

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function toConsoleNorm(def, x) {
  if (!def || def.max <= def.min) return 0;
  const clamped = Math.min(def.max, Math.max(def.min, Number(x)));
  if (def.scale === 'log') {
    const lo = Math.max(1e-6, def.min);
    const hi = Math.max(lo + 1e-6, def.max);
    return clamp01(rawToNorm({ ...def, min: lo, max: hi }, Math.max(lo, clamped)));
  }
  return clamp01(rawToNorm(def, clamped));
}

export function fromConsoleNorm(def, t) {
  const nt = clamp01(t);
  if (!def || def.max <= def.min) return def ? def.min : 0;
  const safeDef = def.scale === 'log'
    ? { ...def, min: Math.max(1e-6, def.min), max: Math.max(Math.max(1e-6, def.min) + 1e-6, def.max) }
    : def;
  const v = Math.min(def.max, Math.max(def.min, rawFromNorm(safeDef, nt)));
  return def.type === 'int' ? Math.round(v) : v;
}

const NICE_ENUM = {
  lp_12: 'LP 12', lp_24: 'LP 24', hp_12: 'HP 12', hp_24: 'HP 24', bp_12: 'BP 12',
  notch: 'Notch', peak: 'Peak', comb: 'Comb', comb_2: 'Comb 2',
  ladder: 'Ladder', acid_ladder: 'Acid Diode', diode_ladder: 'Diode Ladder',
  ladder_dirty: 'Dirty Ladder', diffusor: 'Diffusor', cmos: 'CMOS Filter',
  dj_mixer: 'DJ Mixer', exp_mm: 'Exp Multi', exp_bpf: 'Exp BP', formant: 'Formant',
  default_shapes: 'Default Shapes', analog_saw_pwm: 'Analog Saw PWM',
  vocal_formant: 'Vocal Formant', fm_bell: 'FM Bell', growl: 'Growl',
  brass: 'Warm Brass', sub_chest: 'Sub Chest',
  off: 'Off', sync: 'Sync', alt_warp: 'Alt Warp', filter: 'Filter',
  distortion: 'Distort', fm: 'FM', pd: 'PD', am: 'AM', rm: 'RM',
  oscA: 'Osc A', oscB: 'Osc B', oscC: 'Osc C', sub: 'Sub', noise: 'Noise',
  filter1: 'Flt 1', filter2: 'Flt 2', both: 'Both', direct: 'Raw',
  main: 'MAIN', bus1: 'BUS 1', bus2: 'BUS 2',
  sine: 'Sine', rounded_rect: 'Round', triangle: 'Tri', saw: 'Saw', square: 'Sqr', pulse: 'Pulse',
  saw_up: 'Saw +', saw_down: 'Saw -', random: 'Rand', drawn: '8-Step',
  trigger: 'Trig', envelope: 'Env', lorenz: 'Lorenz', rossler: 'Rossler', path: '2D Path',
  white: 'White', pink: 'Pink', brown: 'Brown', geiger: 'Geiger',
  tube: 'Tube', soft_clip: 'Soft Clip', hard_clip: 'Hard Clip', diode1: 'Diode Si',
  diode2: 'Diode Ge', lin_fold: 'Lin Fold', sin_fold: 'Sin Fold', zero_square: 'Zero Sqr',
  downsample: 'Bitcrush', asym: 'Asym', rectify: 'Rectify', x_shaper: 'X-Shaper',
  x_shaper2: 'X-Shaper 2', sine_shaper: 'Sine Shaper', overdrive: 'Overdrive',
  normal: 'Normal', pingpong: 'Ping Pong', tap_tap: 'Tap Tap',
  plate: 'Plate', hall: 'Hall', vintage: 'Vintage', nitrous: 'Nitrous', basin: 'Basin',
  pentatonic_major: 'Pent Maj', pentatonic_minor: 'Pent Min',
  chromatic: 'Chromatic', major: 'Major', minor: 'Minor',
  dorian: 'Dorian', phrygian: 'Phrygian', lydian: 'Lydian', mixolydian: 'Mixolyd',
  harmonic_minor: 'Harm Min', melodic_minor: 'Mel Min', blues: 'Blues', whole_tone: 'Whole',
  up: 'Up', down: 'Down', updown: 'Up/Dn', downup: 'Dn/Up', order: 'Order', pattern: 'Pattern',
  poly: 'Poly', mono: 'Mono', legato: 'Legato',
  series: 'Series', parallel: 'Parallel',
};

function prettyEnum(val) {
  return NICE_ENUM[val] || String(val).replace(/_/g, ' ');
}

function formatVal(def, v, id) {
  if (def.type === 'bool') return v ? 'ON' : 'OFF';
  if (typeof v !== 'number') return String(v);
  if (def.unit === 'hz') return v >= 1000 ? (v / 1000).toFixed(2) + ' kHz' : Math.round(v) + ' Hz';
  if (def.unit === 'ms') {
    if (v >= 1000) return (v / 1000).toFixed(2) + ' s';
    return (v < 10 ? v.toFixed(1) : Math.round(v)) + ' ms';
  }
  if (def.unit === 'db') return (v >= 0 ? '+' : '') + v.toFixed(1) + ' dB';
  if (def.unit === 'semitones') return (v > 0 ? '+' : '') + Math.round(v) + ' st';
  if (def.unit === 'octaves') return (v > 0 ? '+' : '') + Math.round(v) + ' oct';
  if (def.unit === 'cents') return (v > 0 ? '+' : '') + Math.round(v) + ' ct';
  if (def.unit === 'degrees') return Math.round(v) + ' deg';
  if (def.unit === 'voices') return Math.round(v) + ' v';
  if (id && /\.pan$|balance/.test(id)) {
    if (Math.abs(v) < 0.02) return 'C';
    return (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100);
  }
  if (def.min === -1 && def.max === 1 && !def.unit) {
    return (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
  }
  if (def.min === 0 && def.max === 1 && !def.unit) {
    return Math.round(v * 100) + '%';
  }
  if (def.type === 'int') return String(Math.round(v));
  return v.toFixed(2);
}

export function mountAnalogConsole(controller, opts = {}) {
  if (!controller || !controller.schema) return null;

  const schema = controller.schema;
  const paramMap = new Map(schema.params.map((q) => [q.id, q]));
  const fxModuleTypes = Object.keys(schema.templates).filter(
    (k) => schema.templates[k].kind !== 'matrix',
  );

  // UI local state
  let activeTab = 'osc';
  let activeFilter = 1;
  let activeEnv = 1;
  let activeLfo = 1;
  let activeFxBus = 'main';
  let selectedFxSlot = -1;
  let pianoOctave = 2; // C2 = 36
  const hostDrags = new Map();

  function startParamDrag(id, finish) {
    if (controller.beginHostGesture(id)) hostDrags.set(id, finish);
  }

  function finishParamDrag(id, commit) {
    try {
      flushPendingWrites();
      commit();
    } finally {
      hideTooltip();
      if (hostDrags.delete(id)) controller.endHostGesture(id);
    }
  }

  function finishHostDrags() {
    for (const finish of hostDrags.values()) finish();
  }
  window.addEventListener('blur', finishHostDrags);
  window.addEventListener('pagehide', finishHostDrags);

  function isConsoleActive() {
    return document.body.classList.contains('console-mode');
  }

  function getPatch() {
    return controller.getPatch();
  }

  function readParam(patch, id) {
    const L = lookup(schema, id, patch);
    return L.error ? getPath(patch, id) : L.read();
  }

  function defFor(id) {
    const L = lookup(schema, id, getPatch());
    return L.error ? null : L.def;
  }

  // Registry of live controls for fast bidirectional sync without full DOM rebuilds
  const controlBindings = [];
  let fxControlBindings = [];
  let fxLiveModKnobs = [];
  let bindingToFx = false;
  function registerBinding(b) {
    if (bindingToFx) fxControlBindings.push(b);
    else controlBindings.push(b);
  }

  const canvasDrawers = [];
  const liveModKnobs = [];
  const liveOscDrawers = {};
  const liveFilterDrawers = {};
  const liveLfoDrawers = {};
  const liveMod = {
    lfoOut: new Array(10).fill(0),
    lfoPh: new Array(10).fill(0),
    envOut: new Array(4).fill(0),
    macros: new Array(8).fill(0),
  };
  const meterRefs = { mixPeakL: null, mixPeakR: null, specBars: [], diag: {} };

  function applyModCurveJs(s, curve) {
    if (!curve || Math.abs(curve) < 1e-4) return s;
    const sign = s < 0 ? -1 : 1;
    const mag = clamp01(Math.abs(s));
    return sign * Math.pow(mag, Math.pow(4, Math.max(-1, Math.min(1, curve))));
  }

  function evalModSourceLive(src) {
    if (!src || src === 'none') return 0;
    if (/^lfo(\d+)$/.test(src)) {
      const idx = Number(src.slice(3)) - 1;
      return idx >= 0 && idx < 10 ? (liveMod.lfoOut[idx] || 0) : 0;
    }
    if (/^env(\d+)$/.test(src)) {
      const idx = Number(src.slice(3)) - 1;
      return idx >= 0 && idx < 4 ? (liveMod.envOut[idx] || 0) : 0;
    }
    if (/^macro(\d+)$/.test(src)) {
      const idx = Number(src.slice(5)) - 1;
      const mv = getPath(getPatch(), src + '.value');
      return typeof mv === 'number' ? mv : (idx >= 0 && idx < 8 ? (liveMod.macros[idx] || 0) : 0);
    }
    return 0;
  }

  function evalLiveModSummary(targetId) {
    const p = getPatch();
    const matrix = p.matrix || [];
    let count = 0;
    let delta = 0;
    let minD = 0;
    let maxD = 0;
    let firstSource = null;
    for (let i = 0; i < matrix.length; i++) {
      const r = matrix[i];
      if (!r || r.bypass || r.target !== targetId) continue;
      count++;
      if (!firstSource) firstSource = r.source;
      const amt = Number(r.amount) || 0;
      let sVal = applyModCurveJs(evalModSourceLive(r.source), Number(r.curve) || 0);
      if (r.aux && r.aux !== 'none') sVal *= evalModSourceLive(r.aux);
      delta += amt * sVal;
      const isLfo = /^lfo(\d+)$/.test(r.source);
      const isEnvMode = isLfo && p[r.source] && p[r.source].mode === 'envelope';
      if (isLfo && !isEnvMode) {
        minD -= Math.abs(amt);
        maxD += Math.abs(amt);
      } else if (amt < 0) {
        minD += amt;
      } else {
        maxD += amt;
      }
    }
    return { count, delta, minD, maxD, firstSource };
  }

  function evalLiveParamVal(id, defOverride) {
    const def = defOverride || defFor(id);
    const baseVal = readParam(getPatch(), id);
    if (!def) return baseVal;
    const v = baseVal === undefined ? def.def : baseVal;
    const m = evalLiveModSummary(id);
    if (!m.count) return v;
    return fromConsoleNorm(def, clamp01(toConsoleNorm(def, v) + m.delta));
  }

  // Batched parameter preview flush (60 Hz max during continuous knob/slider drags)
  let writeRaf = 0;
  function flushPendingWrites() {
    if (writeRaf) {
      cancelAnimationFrame(writeRaf);
      writeRaf = 0;
    }
    controller.flushPreview(18);
  }

  function queueParamChange(id, value, immediate) {
    const r = controller.editParam(id, value, {
      history: false,
      immediate: !!immediate,
      rampMs: 20,
    });
    if (!r.writes.length && !r.structural) return;
    if (!immediate && !writeRaf) {
      writeRaf = requestAnimationFrame(() => {
        writeRaf = 0;
        controller.flushPreview(18);
      });
    }
    redrawCanvases();
  }

  function commitInstantParam(id, value) {
    controller.editParam(id, value, { rampMs: 20 });
    syncControlsFromPatch();
    redrawCanvases();
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // Tooltip shown while dragging
  const tooltip = el('div');
  tooltip.id = 'acTooltip';
  document.body.appendChild(tooltip);

  function showTooltip(x, y, text) {
    tooltip.textContent = text;
    tooltip.style.left = x + 'px';
    tooltip.style.top = (y - 10) + 'px';
    tooltip.classList.add('show');
  }
  function hideTooltip() {
    tooltip.classList.remove('show');
  }

  // Drag-and-drop modulation and the right-click knob menu
  const modGhost = el('div');
  modGhost.id = 'acModGhost';
  document.body.appendChild(modGhost);

  const modMenu = el('div');
  modMenu.id = 'acModMenu';
  document.body.appendChild(modMenu);

  function closeModMenu() {
    modMenu.classList.remove('open');
  }
  window.addEventListener('pointerdown', (e) => {
    if (modMenu.classList.contains('open') && !modMenu.contains(e.target)) closeModMenu();
  });

  function shortModName(src) {
    if (/^lfo(\d+)$/.test(src)) return 'L' + src.slice(3);
    if (/^env(\d+)$/.test(src)) return 'E' + src.slice(3);
    if (/^macro(\d+)$/.test(src)) return 'M' + src.slice(5);
    return src.slice(0, 2).toUpperCase();
  }

  function assignModRoute(source, target, defaultAmt) {
    const r = controller.applyOps([
      {
        op: 'modulate',
        source,
        target,
        amount: defaultAmt != null ? defaultAmt : 0.45,
        minAmount: 0.05,
        unbypass: true,
      },
    ]);
    if (!r.accepted.length) return false;
    syncControlsFromPatch();
    renderMatrixTab();
    return true;
  }

  function removeModRoute(source, target) {
    const r = controller.applyOps([{ op: 'removeRow', source, target }]);
    if (!r.accepted.length) return false;
    syncControlsFromPatch();
    renderMatrixTab();
    return true;
  }

  function openModMenu(clientX, clientY, targetId, label) {
    const p = getPatch();
    const rows = (p.matrix || []).filter((r) => r.target === targetId);
    modMenu.innerHTML = '';
    modMenu.appendChild(el('div', 'ac-mod-menu-title', 'Modulate ' + (label || targetId)));
    if (rows.length) {
      rows.forEach((r) => {
        const line = el('div', 'ac-mod-menu-row');
        line.appendChild(el('span', '', r.source.toUpperCase() + '  ' + Math.round(r.amount * 100) + '%'));
        const xBtn = el('button', 'ac-mod-menu-x', '\u00d7');
        xBtn.type = 'button';
        xBtn.addEventListener('click', () => {
          removeModRoute(r.source, targetId);
          closeModMenu();
        });
        line.appendChild(xBtn);
        modMenu.appendChild(line);
      });
    }
    const grid = el('div', 'ac-mod-menu-grid');
    ['lfo1', 'lfo2', 'lfo3', 'lfo4', 'env2', 'env3', 'macro1', 'macro2', 'velocity', 'modwheel']
      .filter((src) => !controller.canModulate(src, 'none', targetId))
      .forEach((src) => {
        const b = el('button', 'ac-mod-menu-btn', '+ ' + src.toUpperCase());
        b.type = 'button';
        b.addEventListener('click', () => {
          assignModRoute(src, targetId, 0.45);
          closeModMenu();
        });
        grid.appendChild(b);
      });
    modMenu.appendChild(grid);
    const mw = 210;
    const mh = 220;
    const lx = Math.min(window.innerWidth - mw - 8, Math.max(8, clientX));
    const ly = Math.min(window.innerHeight - mh - 8, Math.max(8, clientY));
    modMenu.style.left = lx + 'px';
    modMenu.style.top = ly + 'px';
    modMenu.classList.add('open');
  }

  // Pointer-based drag-and-drop + click-to-assign fallback when clicking ASSIGN on ENV / LFO.
  let modDragState = null;
  let armedModSource = null;
  let armedModButton = null;

  function clearArmedMod() {
    if (armedModButton) armedModButton.classList.remove('armed');
    armedModSource = null;
    armedModButton = null;
    if (!modDragState || !modDragState.dragging) {
      document.body.classList.remove('ac-mod-dragging');
      modGhost.classList.remove('show');
    }
  }

  function findDropKnob(clientX, clientY) {
    const under = document.elementFromPoint(clientX, clientY);
    const direct = under && under.closest ? under.closest('.ac-knob-wrap.mod-target') : null;
    if (direct) return direct;
    const candidates = document.querySelectorAll('#analogConsole .ac-knob-wrap.mod-target');
    let best = null;
    let bestDist = 14;
    for (let i = 0; i < candidates.length; i++) {
      const r = candidates[i].getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const dx = Math.max(r.left - clientX, 0, clientX - r.right);
      const dy = Math.max(r.top - clientY, 0, clientY - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = candidates[i];
      }
    }
    return best;
  }

  window.addEventListener(
    'pointermove',
    (e) => {
      if (armedModSource && (!modDragState || !modDragState.dragging)) {
        modGhost.style.left = e.clientX + 'px';
        modGhost.style.top = e.clientY + 'px';
        return;
      }
      if (!modDragState || modDragState.pointerId !== e.pointerId) return;
      if (!modDragState.dragging) {
        if (Math.hypot(e.clientX - modDragState.x0, e.clientY - modDragState.y0) < 5) return;
        clearArmedMod();
        modDragState.dragging = true;
        document.body.classList.add('ac-mod-dragging');
        modGhost.textContent = modDragState.source.toUpperCase() + '  ->  DROP ON KNOB';
        modGhost.classList.add('show');
      }
      modGhost.style.left = e.clientX + 'px';
      modGhost.style.top = e.clientY + 'px';
      const targetWrap = findDropKnob(e.clientX, e.clientY);
      if (modDragState.hovered && modDragState.hovered !== targetWrap) {
        modDragState.hovered.classList.remove('mod-drop-hover');
      }
      modDragState.hovered = targetWrap;
      if (targetWrap) {
        targetWrap.classList.add('mod-drop-hover');
        modGhost.textContent =
          modDragState.source.toUpperCase() + '  ->  ' + (targetWrap.dataset.modLabel || targetWrap.dataset.modTarget);
      } else {
        modGhost.textContent = modDragState.source.toUpperCase() + '  ->  DROP ON KNOB';
      }
    },
    true,
  );

  function finishGlobalModDrag(e) {
    if (!modDragState || modDragState.pointerId !== e.pointerId) return;
    const st = modDragState;
    modDragState = null;
    if (st.hovered) st.hovered.classList.remove('mod-drop-hover');
    if (!armedModSource) {
      document.body.classList.remove('ac-mod-dragging');
      modGhost.classList.remove('show');
    }
    if (st.dragging) {
      const targetWrap = st.hovered || findDropKnob(e.clientX, e.clientY);
      if (targetWrap && targetWrap.dataset.modTarget) {
        assignModRoute(st.source, targetWrap.dataset.modTarget, 0.45);
      }
    } else if (st.onNormalClick) {
      st.onNormalClick(e);
    }
  }
  window.addEventListener('pointerup', finishGlobalModDrag, true);
  window.addEventListener('pointercancel', finishGlobalModDrag, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && armedModSource) clearArmedMod();
  });

  function attachModSourceDrag(handleEl, getSourceId, onNormalClick) {
    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const srcId = typeof getSourceId === 'function' ? getSourceId() : getSourceId;
      modDragState = {
        pointerId: e.pointerId,
        source: srcId,
        x0: e.clientX,
        y0: e.clientY,
        dragging: false,
        hovered: null,
        onNormalClick: onNormalClick || null,
      };
    });
  }

  function toggleArmModSource(btnEl, srcId, e) {
    if (armedModSource === srcId) {
      clearArmedMod();
      return;
    }
    clearArmedMod();
    armedModSource = srcId;
    armedModButton = btnEl;
    btnEl.classList.add('armed');
    document.body.classList.add('ac-mod-dragging');
    modGhost.textContent = srcId.toUpperCase() + '  ->  CLICK ANY KNOB (ESC cancels)';
    if (e) {
      modGhost.style.left = e.clientX + 'px';
      modGhost.style.top = e.clientY + 'px';
    }
    modGhost.classList.add('show');
    controller.showEcho('Click any glowing knob to assign ' + srcId.toUpperCase() + ' (or press Esc)');
  }

  // SVG rotary knob
  function polarToCartesian(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function arcPath(cx, cy, r, startDeg, endDeg) {
    if (Math.abs(endDeg - startDeg) < 0.5) return '';
    const s = polarToCartesian(cx, cy, r, startDeg);
    const e = polarToCartesian(cx, cy, r, endDeg);
    const diff = endDeg - startDeg;
    const sweep = diff >= 0 ? 1 : 0;
    const large = Math.abs(diff) > 180 ? 1 : 0;
    return (
      'M ' +
      s.x.toFixed(2) +
      ' ' +
      s.y.toFixed(2) +
      ' A ' +
      r +
      ' ' +
      r +
      ' 0 ' +
      large +
      ' ' +
      sweep +
      ' ' +
      e.x.toFixed(2) +
      ' ' +
      e.y.toFixed(2)
    );
  }

  function createKnob(kOpts) {
    const def = kOpts.defOverride || defFor(kOpts.id);
    if (!def) return el('div');
    const hero = !!kOpts.hero;
    const rawSize = kOpts.size || 21;
    const size = hero ? Math.max(32, rawSize) : Math.min(26, Math.max(16, rawSize > 26 ? Math.round(rawSize * 0.62) : rawSize));
    const pad = hero ? 16 : 10;
    const boxSz = size + pad;
    const cx = boxSz / 2;
    const cy = boxSz / 2;
    const imgSz = Math.round(size * (hero ? 1.64 : 1.70));
    const rMod = size * (hero ? 0.62 : 0.65);
    const isBipolar = def.min < 0 && def.max > 0;

    const wrap = el('div', 'ac-knob-wrap' + (hero ? ' hero' : ''));
    const dial = el('div', 'rk-dial');
    dial.style.width = boxSz + 'px';
    dial.style.height = boxSz + 'px';

    const ns = 'http://www.w3.org/2000/svg';
    const ticksSvg = document.createElementNS(ns, 'svg');
    ticksSvg.setAttribute('width', String(boxSz));
    ticksSvg.setAttribute('height', String(boxSz));
    ticksSvg.setAttribute('viewBox', '0 0 ' + boxSz + ' ' + boxSz);
    ticksSvg.classList.add('rk-ticks-svg');
    ticksSvg.innerHTML = buildKnobTicksMarkup(boxSz, size, hero);
    dial.appendChild(ticksSvg);

    const sprite = el('div', 'ac-knob-sprite');
    sprite.style.width = imgSz + 'px';
    sprite.style.height = imgSz + 'px';
    dial.appendChild(sprite);

    const modSvg = document.createElementNS(ns, 'svg');
    modSvg.setAttribute('width', String(boxSz));
    modSvg.setAttribute('height', String(boxSz));
    modSvg.setAttribute('viewBox', '0 0 ' + boxSz + ' ' + boxSz);
    modSvg.classList.add('rk-mod-svg');

    const valArc = document.createElementNS(ns, 'path');
    valArc.setAttribute('fill', 'none');
    valArc.setAttribute('stroke', hero ? 'rgba(94, 139, 255, 0.36)' : 'transparent');
    valArc.setAttribute('stroke-width', hero ? '0.8' : '0');
    valArc.setAttribute('stroke-linecap', 'round');
    modSvg.appendChild(valArc);

    const modArc = document.createElementNS(ns, 'path');
    modArc.setAttribute('fill', 'none');
    modArc.setAttribute('stroke', 'rgba(94, 139, 255, 0.38)');
    modArc.setAttribute('stroke-width', hero ? '2.2' : '1.7');
    modArc.setAttribute('stroke-linecap', 'round');
    modSvg.appendChild(modArc);

    const modLiveArc = document.createElementNS(ns, 'path');
    modLiveArc.setAttribute('fill', 'none');
    modLiveArc.setAttribute('stroke', EB_MID);
    modLiveArc.setAttribute('stroke-width', hero ? '2.4' : '1.9');
    modLiveArc.setAttribute('stroke-linecap', 'round');
    modSvg.appendChild(modLiveArc);

    const modLiveDot = document.createElementNS(ns, 'circle');
    modLiveDot.setAttribute('r', hero ? '2.6' : '2.0');
    modLiveDot.setAttribute('fill', EB_HOT);
    modLiveDot.setAttribute('stroke', EB);
    modLiveDot.setAttribute('stroke-width', '1.0');
    modLiveDot.style.display = 'none';
    modSvg.appendChild(modLiveDot);
    dial.appendChild(modSvg);
    wrap.appendChild(dial);

    const isModTarget = !!def.modTarget;
    let modBadge = null;
    if (isModTarget) {
      wrap.classList.add('mod-target');
      wrap.dataset.modTarget = kOpts.id;
      wrap.dataset.modLabel = kOpts.label || def.name || kOpts.id;
      modBadge = el('div', 'ac-mod-badge', '');
      modBadge.title = 'Drag up/down for mod depth \u00b7 Double-click to remove \u00b7 Right-click knob for menu';
      let badgeDrag = null;
      modBadge.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        const matrix = getPatch().matrix || [];
        const rowIndex = matrix.findIndex((r) => r && r.target === kOpts.id && !r.bypass);
        if (rowIndex < 0) return;
        const row = matrix[rowIndex];
        modBadge.setPointerCapture(e.pointerId);
        badgeDrag = {
          id: e.pointerId,
          y0: e.clientY,
          rowIndex,
          source: row.source,
          amt0: Number(row.amount) || 0,
          lastAmt: Number(row.amount) || 0,
          beforeSnapshot: controller.snapshotPatch(),
        };
        const rect = modBadge.getBoundingClientRect();
        showTooltip(
          rect.left + rect.width / 2,
          rect.top,
          row.source.toUpperCase() + ' depth: ' + Math.round(badgeDrag.amt0 * 100) + '%',
        );
      });
      modBadge.addEventListener('pointermove', (e) => {
        if (!badgeDrag || badgeDrag.id !== e.pointerId) return;
        e.stopPropagation();
        const dy = e.clientY - badgeDrag.y0;
        const nextAmt = Math.round(Math.max(-1, Math.min(1, badgeDrag.amt0 - dy / 110)) * 100) / 100;
        badgeDrag.lastAmt = nextAmt;
        queueParamChange(`matrix[${badgeDrag.rowIndex}].amount`, nextAmt, false);
        renderVal(readVal());
        const rect = modBadge.getBoundingClientRect();
        showTooltip(
          rect.left + rect.width / 2,
          rect.top,
          badgeDrag.source.toUpperCase() + ' depth: ' + Math.round(nextAmt * 100) + '%',
        );
      });
      function endBadgeDrag(e) {
        if (!badgeDrag || badgeDrag.id !== e.pointerId) return;
        e.stopPropagation();
        flushPendingWrites();
        controller.commitParam(`matrix[${badgeDrag.rowIndex}].amount`, badgeDrag.lastAmt, {
          beforeSnapshot: badgeDrag.beforeSnapshot,
        });
        renderMatrixTab();
        syncControlsFromPatch();
        badgeDrag = null;
        hideTooltip();
      }
      modBadge.addEventListener('pointerup', endBadgeDrag);
      modBadge.addEventListener('pointercancel', endBadgeDrag);
      modBadge.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const rows = (getPatch().matrix || []).filter((r) => r && r.target === kOpts.id && !r.bypass);
        if (rows.length) removeModRoute(rows[0].source, kOpts.id);
      });
      dial.appendChild(modBadge);

      wrap.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openModMenu(e.clientX, e.clientY, kOpts.id, kOpts.label || def.name);
      });
    }

    let segBox = null;
    if (!kOpts.noReadout) {
      segBox = el('span', 'disp-well seven-seg-box');
      wrap.appendChild(segBox);
    }
    if (kOpts.label) {
      wrap.appendChild(el('div', 'ac-knob-label', kOpts.label));
    }
    if (kOpts.trait) {
      wrap.appendChild(el('div', 'rk-trait', kOpts.trait));
    }

    function readVal() {
      if (kOpts.getVal) return kOpts.getVal();
      const v = readParam(getPatch(), kOpts.id);
      return v === undefined ? def.def : v;
    }

    let lastBaseNorm = 0;
    let lastModActive = false;

    function updateLiveModVisual() {
      if (!isModTarget) return;
      const m = evalLiveModSummary(kOpts.id);
      if (!m.count) {
        if (lastModActive) {
          modArc.setAttribute('d', '');
          modLiveArc.setAttribute('d', '');
          modLiveDot.style.display = 'none';
          lastModActive = false;
        }
        return;
      }
      lastModActive = true;
      const n = lastBaseNorm;
      const baseDeg = 135 + n * 270;
      const loDeg = 135 + clamp01(n + m.minD) * 270;
      const hiDeg = 135 + clamp01(n + m.maxD) * 270;
      modArc.setAttribute('d', arcPath(cx, cy, rMod, loDeg, hiDeg));
      const liveN = clamp01(n + m.delta);
      const liveDeg = 135 + liveN * 270;
      modLiveArc.setAttribute('d', arcPath(cx, cy, rMod, baseDeg, liveDeg));
      const pt = polarToCartesian(cx, cy, rMod, liveDeg);
      modLiveDot.setAttribute('cx', pt.x.toFixed(2));
      modLiveDot.setAttribute('cy', pt.y.toFixed(2));
      modLiveDot.style.display = '';
    }

    function renderVal(v) {
      const n = toConsoleNorm(def, v);
      lastBaseNorm = n;
      setKnobAtlasFrame(sprite, n);
      if (hero) {
        const deg = 135 + n * 270;
        const startDeg = isBipolar ? 135 + toConsoleNorm(def, 0) * 270 : 135;
        valArc.setAttribute('d', arcPath(cx, cy, size * 0.50, startDeg, deg));
      }
      if (segBox) {
        setSevenSeg(segBox, formatKnobSeg(def, v, n, kOpts.id, hero), {
          h: hero ? 10.5 : 8.6,
          slots: hero ? 4 : 3,
        });
      }
      if (isModTarget) {
        const m = evalLiveModSummary(kOpts.id);
        if (m.count) {
          if (modBadge) {
            modBadge.textContent =
              m.count > 1 ? shortModName(m.firstSource) + '+' + (m.count - 1) : shortModName(m.firstSource);
            modBadge.classList.add('show');
          }
        } else if (modBadge) {
          modBadge.classList.remove('show');
        }
        updateLiveModVisual();
      }
    }

    let dragState = null;
    wrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || dragState) return;
      if (armedModSource && isModTarget) {
        e.preventDefault();
        e.stopPropagation();
        const src = armedModSource;
        clearArmedMod();
        assignModRoute(src, kOpts.id, 0.45);
        return;
      }
      e.preventDefault();
      controller.awaken(true);
      wrap.setPointerCapture(e.pointerId);
      wrap.classList.add('dragging');
      const cur = readVal();
      dragState = {
        id: e.pointerId,
        startY: e.clientY,
        startNorm: toConsoleNorm(def, cur),
        beforeSnapshot: controller.snapshotPatch(),
      };
      startParamDrag(kOpts.id, finishDrag);
      const rect = wrap.getBoundingClientRect();
      showTooltip(
        rect.left + rect.width / 2,
        rect.top,
        (kOpts.label || def.name) + ': ' + formatVal(def, cur, kOpts.id),
      );
    });

    wrap.addEventListener('pointermove', (e) => {
      if (!dragState || dragState.id !== e.pointerId) return;
      const dy = e.clientY - dragState.startY;
      const sensitivity = e.shiftKey ? 520 : 140;
      const nextNorm = clamp01(dragState.startNorm - dy / sensitivity);
      const nextVal = fromConsoleNorm(def, nextNorm);
      renderVal(nextVal);
      if (kOpts.setVal) kOpts.setVal(nextVal, false);
      else queueParamChange(kOpts.id, nextVal, false);
      if (kOpts.onChange) kOpts.onChange(nextVal);
      const rect = wrap.getBoundingClientRect();
      showTooltip(
        rect.left + rect.width / 2,
        rect.top,
        (kOpts.label || def.name) + ': ' + formatVal(def, nextVal, kOpts.id),
      );
    });

    function finishDrag(e) {
      if (!dragState || (e && dragState.id !== e.pointerId)) return;
      const { beforeSnapshot } = dragState;
      dragState = null;
      wrap.classList.remove('dragging');
      finishParamDrag(kOpts.id, () => {
        const finalVal = readVal();
        if (kOpts.setVal) kOpts.setVal(finalVal, true, beforeSnapshot);
        else controller.commitParam(kOpts.id, finalVal, { beforeSnapshot, rampMs: 15 });
      });
    }
    wrap.addEventListener('pointerup', finishDrag);
    wrap.addEventListener('pointercancel', finishDrag);
    wrap.addEventListener('lostpointercapture', finishDrag);

    wrap.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (kOpts.setVal) {
        kOpts.setVal(def.def, true, controller.snapshotPatch());
        renderVal(def.def);
      } else {
        commitInstantParam(kOpts.id, def.def);
      }
      if (kOpts.onChange) kOpts.onChange(def.def);
    });

    renderVal(readVal());
    if (isModTarget) {
      if (bindingToFx) fxLiveModKnobs.push({ id: kOpts.id, update: updateLiveModVisual });
      else liveModKnobs.push({ id: kOpts.id, update: updateLiveModVisual });
    }
    registerBinding({
      id: kOpts.id,
      sync() {
        if (dragState) return;
        renderVal(readVal());
      },
    });
    return wrap;
  }

  // Draggable numeric readout pill (for OCT / SEMI / FINE / CRS / SUB OCT)
  function createNumPill(id, label, slots = 2) {
    const def = defFor(id);
    const box = el('div', 'ac-num-pill');
    const lbl = el('span', 'zone-pill sm', label);
    const seg = el('span', 'disp-well seven-seg-box');
    box.appendChild(lbl);
    box.appendChild(seg);

    function render() {
      const v = Math.round(Number(readParam(getPatch(), id)) || 0);
      setSevenSeg(seg, String(v), { h: 8.2, slots });
    }

    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      controller.awaken(true);
      box.setPointerCapture(e.pointerId);
      box.classList.add('dragging');
      drag = {
        id: e.pointerId,
        startY: e.clientY,
        startVal: Math.round(Number(readParam(getPatch(), id)) || 0),
        beforeSnapshot: controller.snapshotPatch(),
      };
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const range = def.max - def.min;
      const pxPerUnit = Math.max(2, Math.min(18, 130 / Math.max(1, range)));
      const delta = Math.round((drag.startY - e.clientY) / (e.shiftKey ? pxPerUnit * 3 : pxPerUnit));
      const next = Math.max(def.min, Math.min(def.max, drag.startVal + delta));
      queueParamChange(id, next, false);
      render();
      const rect = box.getBoundingClientRect();
      showTooltip(rect.left + rect.width / 2, rect.top, label + ': ' + formatVal(def, next, id));
    });
    function end(e) {
      if (!drag || drag.id !== e.pointerId) return;
      box.classList.remove('dragging');
      flushPendingWrites();
      controller.commitParam(id, readParam(getPatch(), id), {
        beforeSnapshot: drag.beforeSnapshot,
        rampMs: 12,
      });
      drag = null;
      hideTooltip();
    }
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    box.addEventListener('dblclick', () => {
      commitInstantParam(id, def.def);
    });

    render();
    controlBindings.push({ id, sync: render });
    return box;
  }

  // Vertical channel fader (MIX tab)
  function createFader(id, label) {
    const def = defFor(id);
    const track = el('div', 'ac-fader-track');
    const slot = el('div', 'ac-fader-slot');
    const fill = el('div', 'ac-fader-fill');
    const cap = el('div', 'ac-fader-cap');
    track.appendChild(slot);
    track.appendChild(fill);
    track.appendChild(cap);

    function render() {
      const v = Number(readParam(getPatch(), id));
      const n = toConsoleNorm(def, Number.isNaN(v) ? def.def : v);
      const pct = 8 + n * 84;
      cap.style.bottom = pct + '%';
      fill.style.height = n * 84 + '%';
    }

    let drag = null;
    function updateFromClientY(clientY) {
      const rect = track.getBoundingClientRect();
      const n = clamp01(1 - (clientY - rect.top - 10) / Math.max(1, rect.height - 20));
      const val = fromConsoleNorm(def, n);
      queueParamChange(id, val, false);
      render();
      showTooltip(rect.left + rect.width / 2, rect.top, label + ': ' + formatVal(def, val, id));
    }
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag) return;
      e.preventDefault();
      controller.awaken(true);
      track.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, beforeSnapshot: controller.snapshotPatch() };
      startParamDrag(id, end);
      updateFromClientY(e.clientY);
    });
    track.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      updateFromClientY(e.clientY);
    });
    function end(e) {
      if (!drag || (e && drag.id !== e.pointerId)) return;
      const { beforeSnapshot } = drag;
      drag = null;
      finishParamDrag(id, () => {
        controller.commitParam(id, readParam(getPatch(), id), { beforeSnapshot, rampMs: 15 });
      });
    }
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    track.addEventListener('lostpointercapture', end);
    track.addEventListener('dblclick', () => {
      commitInstantParam(id, def.def);
    });

    render();
    controlBindings.push({ id, sync: () => { if (!drag) render(); } });
    return track;
  }

  // Select bound to a parameter id
  function createSelect(id, options, onChange) {
    const sel = el('select', 'ac-select');
    const built = controller.builtChoices(id);
    if (built) {
      options = options.filter((opt) => built.includes(typeof opt === 'string' ? opt : opt.value));
    }
    options.forEach((opt) => {
      const o = document.createElement('option');
      if (typeof opt === 'string') {
        o.value = opt;
        o.textContent = prettyEnum(opt);
      } else {
        o.value = opt.value;
        o.textContent = opt.label;
      }
      sel.appendChild(o);
    });
    function render() {
      const v = readParam(getPatch(), id);
      if (v !== undefined) sel.value = String(v);
    }
    sel.addEventListener('change', () => {
      controller.awaken(true);
      commitInstantParam(id, sel.value);
      if (onChange) onChange(sel.value);
    });
    render();
    registerBinding({ id, sync: render });
    return sel;
  }

  // Toggle Button bound to a bool param id
  function createToggleBtn(id, text, cls, onChange) {
    const btn = el('button', 'ac-btn ' + (cls || ''), text);
    btn.type = 'button';
    function render() {
      const on = !!readParam(getPatch(), id);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    btn.addEventListener('click', () => {
      controller.awaken(true);
      const next = readParam(getPatch(), id) ? 0 : 1;
      commitInstantParam(id, next);
      if (onChange) onChange(next);
    });
    render();
    registerBinding({ id, sync: render });
    return btn;
  }

  // 3D Hardware Toggle Switch bound to a bool param id
  function createToggle3d(id, labelText, onChange) {
    const wrap = el('span', 'hw-toggle-wrap');
    const btn = el('button', 'ac-toggle-3d');
    btn.type = 'button';
    btn.title = (labelText ? labelText + ' ' : '') + 'on/off';
    const lbl = labelText ? el('span', 'engraved', labelText) : null;
    if (lbl) lbl.style.fontSize = '7.8px';
    wrap.appendChild(btn);
    if (lbl) wrap.appendChild(lbl);

    function render() {
      const on = !!readParam(getPatch(), id);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      controller.awaken(true);
      const next = readParam(getPatch(), id) ? 0 : 1;
      commitInstantParam(id, next);
      if (onChange) onChange(next);
    });
    render();
    registerBinding({ id, sync: render });
    return wrap;
  }

  // LED Power Button bound to a bool param id
  function createLedBtn(id, onChange, extraCls) {
    const btn = el('button', 'ac-led-btn ' + (extraCls || ''));
    btn.type = 'button';
    btn.title = 'Toggle on/off';
    function render() {
      const on = !!readParam(getPatch(), id);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      controller.awaken(true);
      const next = readParam(getPatch(), id) ? 0 : 1;
      commitInstantParam(id, next);
      if (onChange) onChange(next);
    });
    render();
    controlBindings.push({ id, sync: render });
    return btn;
  }

  // Canvas scopes
  function setupCanvas(cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = cv.getBoundingClientRect();
    const pRect = cv.parentElement ? cv.parentElement.getBoundingClientRect() : null;
    const cssW = Math.max(80, Math.round(rect.width || (pRect ? pRect.width : 0) || cv.clientWidth || 200));
    const cssH = Math.max(40, Math.round(rect.height || (pRect ? pRect.height : 0) || cv.clientHeight || 60));
    const bw = Math.floor(cssW * dpr);
    const bh = Math.floor(cssH * dpr);
    if (cv.width !== bw || cv.height !== bh) {
      cv.width = bw;
      cv.height = bh;
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: cssW, h: cssH };
  }

  function drawGrid(ctx, w, h, pal = BLUE_PALETTE) {
    drawStainlessScopeGrid(ctx, w, h, pal);
  }

  function evalWavetable(wtId, pos, ph) {
    const p = ((ph % 1) + 1) % 1;
    const t = p * Math.PI * 2;
    if (wtId === 'default_shapes') {
      const sSine = Math.sin(t);
      const sTri = 2 * Math.abs(2 * p - 1) - 1;
      const sSaw = 2 * p - 1;
      const sSqr = p < 0.5 ? 0.92 : -0.92;
      const f = clamp01(pos) * 3;
      if (f <= 1) return sSine + (sTri - sSine) * f;
      if (f <= 2) return sTri + (sSaw - sTri) * (f - 1);
      return sSaw + (sSqr - sSaw) * (f - 2);
    }
    if (wtId === 'analog_saw_pwm') {
      if (pos < 0.1) return 2 * p - 1;
      const pw = 0.5 - 0.4 * clamp01((pos - 0.1) / 0.9);
      return p < pw ? 0.88 : -0.88;
    }
    if (wtId === 'vocal_formant') {
      const f1 = 2 + pos * 4;
      const f2 = 6 + (1 - pos) * 7;
      return 0.52 * Math.sin(t) + 0.36 * Math.sin(t * f1) * Math.exp(-Math.abs(p - 0.5) * 1.4) + 0.24 * Math.sin(t * f2);
    }
    if (wtId === 'fm_bell') {
      const idx = 1.1 + pos * 4.8;
      return Math.sin(t + idx * Math.sin(t * 2.0) * 0.55) * 0.85;
    }
    if (wtId === 'growl') {
      const k = 3 + pos * 9;
      return Math.tanh((2 * p - 1) * 1.4 + 0.65 * Math.sin(t * k) * Math.sin(t)) * 0.92;
    }
    if (wtId === 'brass') {
      let s = 0;
      const roll = 1.45 - 0.65 * pos;
      for (let h = 1; h <= 12; h++) s += (Math.sin(t * h) / Math.pow(h, roll)) * (h === 2 ? 1.25 : 1);
      return s * 0.68;
    }
    if (wtId === 'sub_chest') {
      return (Math.sin(t) + 0.42 * pos * Math.sin(2 * t) + 0.22 * pos * Math.sin(3 * t)) / (1 + 0.5 * pos);
    }
    return 2 * p - 1;
  }

  function applyWarpPreview(sample, ph, mode, amt) {
    if (!mode || mode === 'off' || amt <= 0.005) return { s: sample, ph };
    if (mode === 'sync') return { s: sample, ph: ph * (1 + amt * 4.5) };
    if (mode === 'alt_warp') return { s: sample, ph: Math.pow(((ph % 1) + 1) % 1, 1 + amt * 2.2) };
    if (mode === 'fm') return { s: sample, ph: ph + amt * 0.42 * Math.sin(ph * Math.PI * 4) };
    if (mode === 'pd') return { s: sample, ph: ph + amt * 0.28 * Math.sin(ph * Math.PI * 2) };
    if (mode === 'distortion') return { s: Math.sin(sample * (1 + amt * 4.2)), ph };
    if (mode === 'am') return { s: sample * (1 - amt * 0.5 + amt * 0.5 * Math.sin(ph * Math.PI * 4)), ph };
    if (mode === 'rm') return { s: sample * (1 - amt + amt * Math.sin(ph * Math.PI * 4)), ph };
    if (mode === 'filter') return { s: sample * (0.4 + 0.6 * (1 - amt)) + 0.3 * amt * Math.sin(ph * Math.PI * 6), ph };
    return { s: sample, ph };
  }

  function drawOscCanvas(cv, oscKey) {
    const p = getPatch()[oscKey];
    if (!p) return;
    const g = setupCanvas(cv);
    const { ctx, w, h } = g;
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, BLUE_PALETTE);

    const on = !!p.on;
    const liveWtPos = evalLiveParamVal(oscKey + '.wtPos');
    const liveW1Amt = evalLiveParamVal(oscKey + '.warp1.amount');
    const liveW2Amt = evalLiveParamVal(oscKey + '.warp2.amount');
    const pts = [];
    const N = 128;
    for (let i = 0; i <= N; i++) {
      let ph = i / N;
      const w1 = p.warp1 || {};
      const w2 = p.warp2 || {};
      if (w1.mode === 'sync' || w1.mode === 'alt_warp' || w1.mode === 'fm' || w1.mode === 'pd') {
        ph = applyWarpPreview(0, ph, w1.mode, liveW1Amt || 0).ph;
      }
      if (w2.mode === 'sync' || w2.mode === 'alt_warp' || w2.mode === 'fm' || w2.mode === 'pd') {
        ph = applyWarpPreview(0, ph, w2.mode, liveW2Amt || 0).ph;
      }
      let s = evalWavetable(p.wavetable, liveWtPos || 0, ph);
      if (w1.mode === 'distortion' || w1.mode === 'am' || w1.mode === 'rm' || w1.mode === 'filter') {
        s = applyWarpPreview(s, i / N, w1.mode, liveW1Amt || 0).s;
      }
      if (w2.mode === 'distortion' || w2.mode === 'am' || w2.mode === 'rm' || w2.mode === 'filter') {
        s = applyWarpPreview(s, i / N, w2.mode, liveW2Amt || 0).s;
      }
      const x = 2 + (i / N) * (w - 4);
      const y = h * 0.52 - Math.max(-1, Math.min(1, s)) * (h * 0.36);
      pts.push([x, y]);
    }

    if (on && p.unison && p.unison.count > 1) {
      const uniPts = [];
      const spread = (p.unison.detune || 0.2) * 0.08;
      for (let i = 0; i <= 64; i++) {
        const ph = i / 64 + spread;
        const s = evalWavetable(p.wavetable, liveWtPos || 0, ph);
        uniPts.push([2 + (i / 64) * (w - 4), h * 0.52 - s * (h * 0.33)]);
      }
      strokeGlowingCurve(ctx, uniPts, { pal: BLUE_PALETTE, alpha: 0.34, width: 1.2 });
    }
    strokeGlowingCurve(ctx, pts, { pal: BLUE_PALETTE, alpha: on ? 1.0 : 0.42, width: 1.85, fillBottom: h - 1 });
  }

  const LOG_FREQ_DEF = { min: 20, max: 20000, scale: 'log' };

  function evalFilterMag(type, freq, cutoff, res, fat) {
    const r = freq / Math.max(20, cutoff);
    const q = 0.65 + res * 7.5;
    const is24 = /24|ladder|dirty/.test(type);
    const slope = is24 ? 4 : 2;
    if (/^lp|ladder|cmos|exp_mm/.test(type)) {
      const denom = Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
      let m = 1 / Math.pow(denom, slope / 2);
      if (fat > 0) m += fat * 0.38 * Math.exp(-Math.pow(Math.log2(r + 0.15) + 1.2, 2));
      return m;
    }
    if (/^hp/.test(type)) {
      const denom = Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
      return Math.pow((r * r) / denom, slope / 2);
    }
    if (/^bp|exp_bpf/.test(type)) {
      const denom = Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
      return ((r / q) / denom) * (1 + res * 1.4);
    }
    if (type === 'notch') {
      const denom = Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
      return Math.abs(1 - r * r) / denom;
    }
    if (type === 'peak') {
      const b = Math.exp(-Math.pow(Math.log2(r), 2) * (2 + q));
      return 1 + b * (0.6 + res * 2.5);
    }
    if (type === 'comb' || type === 'comb_2') {
      const cyc = (freq / Math.max(40, cutoff)) * Math.PI * (type === 'comb_2' ? 2 : 1);
      return 0.45 + 0.55 * (1 + res * 1.5) * Math.abs(Math.cos(cyc));
    }
    if (type === 'formant') {
      const f1 = Math.exp(-Math.pow(Math.log2(r), 2) * 8);
      const f2 = 0.85 * Math.exp(-Math.pow(Math.log2(freq / Math.min(18000, cutoff * 2.4)), 2) * 10);
      return 0.25 + (f1 + f2) * (0.8 + res * 1.4);
    }
    if (type === 'dj_mixer') {
      const normC = toConsoleNorm(LOG_FREQ_DEF, cutoff);
      if (normC < 0.48) return evalFilterMag('lp_12', freq, cutoff * 1.8, res * 0.5, 0);
      if (normC > 0.52) return evalFilterMag('hp_12', freq, cutoff * 0.5, res * 0.5, 0);
      return 1;
    }
    return 0.85 + 0.3 * Math.sin(Math.log2(r + 0.05) * 6) * (0.4 + res);
  }

  function buildFilterCurvePts(fltObj, modPrefix, w, h, shiftNorm = 0, ampGain = 1) {
    const baseCutoff = fltObj.cutoff || 2000;
    const cutoff = modPrefix ? evalLiveParamVal(modPrefix + '.cutoff') || baseCutoff : baseCutoff;
    const res = modPrefix && evalLiveParamVal(modPrefix + '.res') != null
      ? evalLiveParamVal(modPrefix + '.res')
      : fltObj.res || 0.15;
    const fat = modPrefix && evalLiveParamVal(modPrefix + '.fat') != null
      ? evalLiveParamVal(modPrefix + '.fat')
      : fltObj.fat || 0;
    const type = fltObj.type || 'lp_12';
    const pts = [];
    const N = 110;
    for (let i = 0; i <= N; i++) {
      const t = clamp01(i / N + shiftNorm);
      const freq = 20 * Math.pow(1000, t);
      const mag = Math.max(0.02, Math.min(5.5, evalFilterMag(type, freq, cutoff, res, fat) * ampGain));
      const db = 20 * Math.log10(mag);
      const yNorm = clamp01((db + 26) / 40);
      pts.push([3 + (i / N) * (w - 6), h - yNorm * (h - 14) - 6]);
    }
    return { pts, cutoff, baseCutoff, type };
  }

  function drawFilterCanvas(cv, fltObj, isOn, modPrefix) {
    const pal = getScopeAccentPalette();
    const { ctx, w, h } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, pal);
    const { pts, cutoff, baseCutoff } = buildFilterCurvePts(fltObj, modPrefix, w, h);
    if (Math.abs(cutoff - baseCutoff) > 0.5) {
      const liveX = toConsoleNorm(LOG_FREQ_DEF, cutoff) * w;
      ctx.strokeStyle = `rgba(${pal.midR}, ${pal.midG}, ${pal.midB}, 0.68)`;
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(liveX, 0); ctx.lineTo(liveX, h); ctx.stroke();
    }
    strokeGlowingCurve(ctx, pts, { pal, alpha: isOn ? 1.0 : 0.42, width: 2.0, fillBottom: h - 2 });
  }

  function drawDualFilterCanvas(cv) {
    const pal = getScopeAccentPalette();
    const { ctx, w, h } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, pal);

    const p = getPatch();
    const secIdx = activeFilter === 1 ? 2 : 1;
    const priKey = 'filter' + activeFilter;
    const secKey = 'filter' + secIdx;
    const priFlt = p[priKey] || { type: 'lp_24', cutoff: 2000, res: 0.25, on: 1 };
    const secFlt = p[secKey] || { type: 'formant', cutoff: 1400, res: 0.3, on: 0 };

    for (const [shift, amp, al] of [[-0.035, 0.84, 0.28], [0.03, 0.90, 0.22]]) {
      const sh = buildFilterCurvePts(priFlt, priKey, w, h, shift, amp);
      strokeGlowingCurve(ctx, sh.pts, { pal, alpha: al, width: 1.2 });
    }
    const sec = buildFilterCurvePts(secFlt, secKey, w, h);
    strokeGlowingCurve(ctx, sec.pts, { pal, alpha: secFlt.on ? 0.58 : 0.26, width: 1.5, fillBottom: secFlt.on ? h - 2 : null });

    const pri = buildFilterCurvePts(priFlt, priKey, w, h);
    strokeGlowingCurve(ctx, pri.pts, { pal, alpha: priFlt.on ? 1.0 : 0.50, width: 2.1, fillBottom: h - 2 });

    const peakPt = pri.pts.reduce((a, b) => (b[1] < a[1] ? b : a), pri.pts[0]);
    if (peakPt) {
      ctx.save();
      ctx.fillStyle = `rgb(${pal.hotR},${pal.hotG},${pal.hotB})`;
      ctx.shadowColor = pal.hex;
      ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(peakPt[0], peakPt[1], 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.font = '700 8px "SF Mono", Monaco, Menlo, monospace';
    ctx.fillStyle = `rgba(${pal.hotR}, ${pal.hotG}, ${pal.hotB}, 0.86)`;
    ctx.shadowColor = pal.hex;
    ctx.shadowBlur = 5;
    const lbl = (prettyEnum(p.filter1?.type || 'lp_12') + (p.filter2?.on ? ' + ' + prettyEnum(p.filter2?.type || 'lp_12') : '')).toUpperCase();
    ctx.fillText(lbl, 7, 12);
    ctx.restore();
  }

  function drawEnvCanvas(cv, envIdx) {
    const pal = getScopeAccentPalette();
    const p = getPatch();
    const env = p['env' + envIdx] || { attack: 2, hold: 0, decay: 1000, sustain: 1, release: 300 };
    const curve = p.analog && typeof p.analog.envCurve === 'number' ? p.analog.envCurve : 0.5;
    const { ctx, w, h } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, pal);

    const aW = Math.max(0.04, Math.pow(clamp01(env.attack / 32000), 0.25) * 0.26);
    const hW = Math.pow(clamp01(env.hold / 32000), 0.25) * 0.14;
    const dW = Math.max(0.05, Math.pow(clamp01(env.decay / 32000), 0.25) * 0.26);
    const rW = Math.max(0.05, Math.pow(clamp01(env.release / 32000), 0.25) * 0.22);
    const sW = Math.max(0.10, 1 - aW - hW - dW - rW);

    const padX = 6, padY = 14;
    const innerW = w - padX * 2;
    const innerH = h - padY - 6;
    const y0 = h - 5;
    const yTop = padY;
    const ySus = y0 - clamp01(env.sustain) * innerH;

    const x0 = padX;
    const xA = x0 + aW * innerW;
    const xH = xA + hW * innerW;
    const xD = xH + dW * innerW;
    const xS = xD + sW * innerW;
    const xR = Math.min(w - padX, xS + rW * innerW);

    const pts = [[x0, y0]];
    const steps = 20;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const rc = (1 - Math.exp(-3.4 * t)) / (1 - Math.exp(-3.4));
      pts.push([x0 + (xA - x0) * t, y0 - (t * (1 - curve) + rc * curve) * innerH]);
    }
    pts.push([xH, yTop]);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const rc = Math.exp(-3.6 * t);
      pts.push([xH + (xD - xH) * t, ySus + (yTop - ySus) * ((1 - t) * (1 - curve) + rc * curve)]);
    }
    pts.push([xS, ySus]);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const rc = Math.exp(-3.6 * t);
      pts.push([xS + (xR - xS) * t, y0 + (ySus - y0) * ((1 - t) * (1 - curve) + rc * curve)]);
    }
    strokeGlowingCurve(ctx, pts, { pal, alpha: 1.0, width: 1.9, fillBottom: y0 });

    [[xA, yTop], [xH, yTop], [xD, ySus], [xS, ySus], [xR, y0]].forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], 2.3, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${pal.hotR},${pal.hotG},${pal.hotB})`;
      ctx.fill();
    });

    ctx.save();
    ctx.font = '700 8px "SF Mono", Monaco, Menlo, monospace';
    ctx.fillStyle = `rgba(${pal.hotR}, ${pal.hotG}, ${pal.hotB}, 0.86)`;
    ctx.fillText(`ENV ${envIdx}: ADSR`, 7, 11);
    ctx.restore();
  }

  function drawLfoCanvas(cv, lfoIdx) {
    const pal = getScopeAccentPalette();
    const lfo = getPatch()['lfo' + lfoIdx] || { shape: 'sine', mode: 'trigger', phase: 0, smooth: 0 };
    const { ctx, w, h } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, pal);

    const mode = lfo.mode || 'trigger';
    const rateTxt = lfo.sync ? String(lfo.division || '1/4') : (Number(lfo.rate) || 2).toFixed(1) + 'HZ';

    if (mode === 'lorenz' || mode === 'rossler' || mode === 'path') {
      if (typeof ctx.createRadialGradient === 'function') {
        const rg = ctx.createRadialGradient(w * 0.52, h * 0.54, 4, w * 0.52, h * 0.54, w * 0.44);
        if (rg && typeof rg.addColorStop === 'function') {
          rg.addColorStop(0, `rgba(${pal.r}, ${pal.g}, ${pal.b}, 0.22)`);
          rg.addColorStop(1, `rgba(${pal.r}, ${pal.g}, ${pal.b}, 0)`);
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, w, h);
        }
      }
      if (mode === 'lorenz') {
        const seeds = [
          { x: 0.1, y: 0.0, z: 0.0, alpha: 0.36, lw: 1.1 },
          { x: 0.14, y: -0.2, z: 0.5, alpha: 0.55, lw: 1.35 },
          { x: -0.12, y: 0.15, z: 0.2, alpha: 0.95, lw: 1.75 },
        ];
        for (const s of seeds) {
          let lx = s.x, ly = s.y, lz = s.z;
          const pts = [];
          for (let i = 0; i < 1400; i++) {
            const dx = 10 * (ly - lx), dy = lx * (28 - lz) - ly, dz = lx * ly - (8 / 3) * lz;
            lx += dx * 0.0052; ly += dy * 0.0052; lz += dz * 0.0052;
            if (i > 100) {
              pts.push([
                w * 0.52 + ((lx * 0.82 + ly * 0.32) / 24.5) * (w * 0.42),
                h * 0.91 - ((lz - 4) / 45.0) * (h * 0.66),
              ]);
            }
          }
          strokeGlowingCurve(ctx, pts, { pal, alpha: s.alpha, width: s.lw });
        }
      } else if (mode === 'rossler') {
        let x = 0.1, y = 0.0, z = 0.0;
        const pts = [];
        for (let i = 0; i < 420; i++) {
          const dx = -y - z, dy = x + 0.2 * y, dz = 0.2 + z * (x - 5.7);
          x += dx * 0.032; y += dy * 0.032; z += dz * 0.032;
          pts.push([w * 0.5 + (x / 14) * (w * 0.4), h * 0.54 + (y / 14) * (h * 0.38)]);
        }
        strokeGlowingCurve(ctx, pts, { pal, alpha: 0.95, width: 1.7 });
      } else {
        const pts = [];
        for (let i = 0; i <= 220; i++) {
          const t = (i / 220) * Math.PI * 2;
          pts.push([
            w * 0.5 + Math.sin(t * 2 + (lfo.phase || 0) * 0.0174) * (w * 0.4),
            h * 0.54 + Math.sin(t * 3) * (h * 0.36),
          ]);
        }
        strokeGlowingCurve(ctx, pts, { pal, alpha: 0.95, width: 1.7 });
      }
      ctx.save();
      ctx.font = '700 8px "SF Mono", Monaco, Menlo, monospace';
      ctx.fillStyle = `rgba(${pal.hotR}, ${pal.hotG}, ${pal.hotB}, 0.86)`;
      ctx.shadowColor = pal.hex;
      ctx.shadowBlur = 5;
      ctx.fillText(`LFO${lfoIdx}: ${prettyEnum(mode).toUpperCase()} ${rateTxt}`, 7, 12);
      ctx.restore();
      return;
    }

    const drawnSteps = [1.0, 0.65, 0.9, 0.4, 0.72, 0.2, 0.5, 0.0];
    const phaseOff = ((lfo.phase || 0) / 360) % 1;
    const sm = clamp01(lfo.smooth || 0);
    let prevY = 0.5;
    const pts = [];
    const N = 128;
    for (let i = 0; i <= N; i++) {
      const ph = (i / N + phaseOff) % 1;
      let v = 0;
      switch (lfo.shape) {
        case 'sine': v = 0.5 + 0.5 * Math.sin(ph * Math.PI * 2); break;
        case 'triangle': v = 1 - Math.abs(2 * ph - 1); break;
        case 'saw_up': v = ph; break;
        case 'saw_down': v = 1 - ph; break;
        case 'square': v = ph < 0.5 ? 1 : 0; break;
        case 'random': {
          const idx = Math.floor(ph * 8);
          v = (((Math.sin(idx * 12.9898 + 1.2) * 43758.5453) % 1) + 1) % 1;
          break;
        }
        case 'drawn': v = drawnSteps[Math.min(7, Math.floor(ph * 8))]; break;
        default: v = 0.5 + 0.5 * Math.sin(ph * Math.PI * 2);
      }
      if (i === 0) prevY = v;
      else prevY = prevY + (v - prevY) * (1 - sm * 0.85);
      pts.push([3 + (i / N) * (w - 6), h - 6 - prevY * (h - 20)]);
    }
    strokeGlowingCurve(ctx, pts, { pal, alpha: 0.96, width: 1.9, fillBottom: h - 3 });

    const livePh = clamp01(liveMod.lfoPh[lfoIdx - 1] || 0);
    const rawOut = liveMod.lfoOut[lfoIdx - 1] || 0;
    const normOut = mode === 'envelope' ? clamp01(rawOut) : clamp01(0.5 + 0.5 * rawOut);
    const px = 3 + livePh * (w - 6);
    const py = h - 6 - normOut * (h - 20);
    ctx.strokeStyle = `rgba(${pal.midR}, ${pal.midG}, ${pal.midB}, 0.55)`;
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(px, 14); ctx.lineTo(px, h - 2); ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = `rgb(${pal.hotR},${pal.hotG},${pal.hotB})`;
    ctx.shadowColor = pal.hex;
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.font = '700 8px "SF Mono", Monaco, Menlo, monospace';
    ctx.fillText(`LFO${lfoIdx}: ${prettyEnum(lfo.shape || 'sine').toUpperCase()} ${rateTxt}`, 7, 12);
    ctx.restore();
  }

  function drawFxGraph(cv, slot, modPrefix) {
    const { ctx, w, h } = setupCanvas(cv);
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h, BLUE_PALETTE);
    const pr = slot.params || {};

    if (slot.type === 'distortion') {
      const drv = 1 + (pr.drive || 0.35) * 14;
      const bias = (pr.dcBias || 0) * 0.5;
      const mode = pr.mode || 'tube';
      const pts = [];
      for (let i = 0; i <= 100; i++) {
        const xNorm = (i / 100) * 2 - 1;
        const u = xNorm * drv + bias;
        let y;
        if (mode === 'hard_clip') y = Math.max(-1, Math.min(1, u));
        else if (mode === 'soft_clip') y = u / (1 + Math.abs(u));
        else if (mode === 'lin_fold') y = Math.abs((((u + 1) % 4) + 4) % 4 - 2) - 1;
        else if (mode === 'sin_fold' || mode === 'sine_shaper') y = Math.sin(u * 1.4);
        else if (mode === 'zero_square') y = u >= 0 ? 0.85 : -0.85;
        else if (mode === 'rectify') y = Math.abs(Math.tanh(u)) * 1.6 - 0.8;
        else if (mode === 'downsample') {
          const q = Math.max(2, Math.round(16 - (pr.drive || 0.35) * 13));
          y = Math.round(xNorm * q) / q;
        } else if (mode === 'asym' || mode === 'diode1' || mode === 'diode2') {
          y = u > 0 ? Math.tanh(u * 1.3) : Math.tanh(u * 0.65);
        } else {
          y = Math.tanh(u);
        }
        pts.push([(i / 100) * w, h * 0.5 - Math.max(-1, Math.min(1, y)) * (h * 0.4)]);
      }
      strokeGlowingCurve(ctx, pts, { pal: BLUE_PALETTE, alpha: 0.95, width: 1.8 });
      return;
    }

    if (slot.type === 'filter') {
      drawFilterCanvas(cv, pr, !pr.bypass, modPrefix);
      return;
    }

    if (slot.type === 'eq') {
      const pts = [];
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        const freq = 20 * Math.pow(1000, t);
        const b1 = (pr.g1 || 0) * Math.exp(-Math.pow(Math.log2(freq / Math.max(20, pr.f1 || 200)), 2) * (1.5 + (pr.q1 || 1)));
        const b2 = (pr.g2 || 0) * Math.exp(-Math.pow(Math.log2(freq / Math.max(20, pr.f2 || 3000)), 2) * (1.5 + (pr.q2 || 1)));
        const db = Math.max(-24, Math.min(24, b1 + b2));
        pts.push([t * w, h * 0.5 - (db / 26) * (h * 0.44)]);
      }
      strokeGlowingCurve(ctx, pts, { pal: BLUE_PALETTE, alpha: 0.95, width: 1.8, fillBottom: h * 0.5 });
      return;
    }

    if (slot.type === 'compressor') {
      const th = pr.threshold != null ? pr.threshold : -18;
      const ratio = Math.max(1, pr.ratio || 4);
      const pts = [];
      for (let i = 0; i <= 60; i++) {
        const inDb = -60 + i;
        const outDb = inDb <= th ? inDb : th + (inDb - th) / ratio;
        pts.push([((inDb + 60) / 60) * w, h - ((outDb + 60) / 60) * h]);
      }
      strokeGlowingCurve(ctx, pts, { pal: BLUE_PALETTE, alpha: 0.95, width: 1.8 });
      return;
    }

    if (slot.type === 'bode') {
      const hz = (pr.shift || 0) * Number(pr.range || 100);
      ctx.fillStyle = EB_HOT;
      ctx.font = '700 13px "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText((hz >= 0 ? '+' : '') + hz.toFixed(1) + ' Hz', w * 0.5, h * 0.46);
      ctx.fillStyle = EB_MID;
      ctx.font = '700 8.5px "SF Mono", Menlo, monospace';
      ctx.fillText(
        'SSB ' + String(pr.direction || 'up').toUpperCase() + '  |  DLY ' + String(pr.delayDiv || 'off').toUpperCase(),
        w * 0.5,
        h * 0.76,
      );
      return;
    }

    if (isSplitterType(slot.type, schema)) {
      ctx.font = '700 9px "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      if (slot.type === 'splitter_ms') {
        ctx.fillStyle = 'rgba(45, 91, 255, 0.22)';
        ctx.fillRect(4, 10, w * 0.46, h - 20);
        ctx.fillStyle = 'rgba(94, 139, 255, 0.16)';
        ctx.fillRect(w * 0.52, 10, w * 0.44, h - 20);
        ctx.fillStyle = EB_HOT;
        ctx.fillText('MID (L+R)', w * 0.27, h * 0.55);
        ctx.fillStyle = EB_MID;
        ctx.fillText('SIDE (L-R)', w * 0.74, h * 0.55);
      } else if (slot.type === 'splitter_lh') {
        const x = toConsoleNorm(LOG_FREQ_DEF, pr.crossover || 210) * w;
        ctx.fillStyle = 'rgba(45, 91, 255, 0.20)';
        ctx.fillRect(0, 6, x, h - 12);
        ctx.fillStyle = 'rgba(94, 139, 255, 0.14)';
        ctx.fillRect(x, 6, w - x, h - 12);
        ctx.strokeStyle = EB_MID;
        ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x, h - 4); ctx.stroke();
        ctx.fillStyle = EB_HOT;
        ctx.fillText('LOWS', x * 0.5, h * 0.55);
        ctx.fillStyle = EB_MID;
        ctx.fillText('HIGHS', x + (w - x) * 0.5, h * 0.55);
      } else {
        const x1 = toConsoleNorm(LOG_FREQ_DEF, pr.low || 210) * w;
        const x2 = Math.max(x1 + 10, toConsoleNorm(LOG_FREQ_DEF, pr.high || 1000) * w);
        ctx.fillStyle = 'rgba(45, 91, 255, 0.22)';
        ctx.fillRect(0, 6, x1, h - 12);
        ctx.fillStyle = 'rgba(94, 139, 255, 0.16)';
        ctx.fillRect(x1, 6, x2 - x1, h - 12);
        ctx.fillStyle = 'rgba(160, 192, 255, 0.14)';
        ctx.fillRect(x2, 6, w - x2, h - 12);
        ctx.strokeStyle = EB_MID;
        ctx.beginPath();
        ctx.moveTo(x1, 4); ctx.lineTo(x1, h - 4);
        ctx.moveTo(x2, 4); ctx.lineTo(x2, h - 4);
        ctx.stroke();
        ctx.fillStyle = EB_HOT;
        ctx.fillText('LOW', x1 * 0.5, h * 0.55);
        ctx.fillStyle = '#b8d0ff';
        ctx.fillText('MID', (x1 + x2) * 0.5, h * 0.55);
        ctx.fillStyle = EB_MID;
        ctx.fillText('HIGH', x2 + (w - x2) * 0.5, h * 0.55);
      }
    }
  }

  function redrawCanvases() {
    if (!isConsoleActive()) return;
    for (let i = 0; i < canvasDrawers.length; i++) {
      try { canvasDrawers[i](); } catch (e) { console.error('console canvas', e); }
    }
  }

  let redrawTimer = 0;
  function scheduleRedrawCanvases() {
    requestAnimationFrame(() => {
      redrawCanvases();
      requestAnimationFrame(redrawCanvases);
    });
    if (redrawTimer) clearTimeout(redrawTimer);
    redrawTimer = setTimeout(redrawCanvases, 80);
  }

  function syncControlsFromPatch() {
    for (let i = 0; i < controlBindings.length; i++) {
      try { controlBindings[i].sync(); } catch (e) { console.error('console control sync', e); }
    }
    for (let i = 0; i < fxControlBindings.length; i++) {
      try { fxControlBindings[i].sync(); } catch (e) { console.error('console fx control sync', e); }
    }
  }

  // Mode toggle and console shell
  const modeToggle = el('div');
  modeToggle.id = 'evoModeToggle';
  modeToggle.setAttribute('role', 'tablist');
  modeToggle.setAttribute('aria-label', 'EVO View Mode');

  const btnCreature = el('button', 'mode-btn active', 'CREATURE');
  btnCreature.type = 'button';
  const btnConsole = el('button', 'mode-btn', 'CONSOLE');
  btnConsole.type = 'button';
  modeToggle.appendChild(btnCreature);
  modeToggle.appendChild(btnConsole);
  document.body.appendChild(modeToggle);

  // Porthole Bezel Ring Overlay (z-index 43 above #glCanvas inside SYNTH center plate)
  const portholeBezel = el('div');
  portholeBezel.id = 'acPortholeBezel';
  portholeBezel.setAttribute('aria-hidden', 'true');
  portholeBezel.appendChild(el('div', 'porthole-ring-layer'));
  portholeBezel.appendChild(el('span', 'porthole-plaque-txt top', 'CROWN \u2197'));
  portholeBezel.appendChild(el('span', 'porthole-plaque-txt bot', '\u2199 CORE'));
  document.body.appendChild(portholeBezel);

  let portholeStageRef = null;
  let whisperDockRef = null;
  let hwSurface = null;

  function syncPortholeState() {
    const hidePorthole = activeTab !== 'osc';
    document.body.classList.toggle('console-porthole-hidden', hidePorthole);
    if (whisperDockRef) whisperDockRef.classList.toggle('visible', activeTab !== 'osc');
    if (isConsoleActive() && !hidePorthole && portholeStageRef) {
      syncPortholeGeometry(portholeStageRef);
    }
  }

  let hdrBtnCreature = null;
  let hdrBtnConsole = null;

  function setViewMode(mode) {
    const isCon = mode === 'console';
    if (!isCon) {
      finishHostDrags();
      if (typeof closePresetPopover === 'function') closePresetPopover();
    }
    document.body.classList.toggle('console-mode', isCon);
    btnCreature.classList.toggle('active', !isCon);
    btnConsole.classList.toggle('active', isCon);
    if (hdrBtnCreature) hdrBtnCreature.classList.toggle('active', !isCon);
    if (hdrBtnConsole) hdrBtnConsole.classList.toggle('active', isCon);
    syncPortholeState();
    if (isCon) {
      controller.awaken(true);
      syncControlsFromPatch();
      renderFxTab();
      renderMatrixTab();
      requestAnimationFrame(() => {
        if (portholeStageRef) syncPortholeGeometry(portholeStageRef);
        if (hwSurface) hwSurface.refreshButtons();
      });
      scheduleRedrawCanvases();
    }
  }
  btnCreature.addEventListener('click', () => setViewMode('creature'));
  btnConsole.addEventListener('click', () => setViewMode('console'));

  // Root Console Container
  const root = el('section');
  root.id = 'analogConsole';
  root.setAttribute('aria-label', 'EVO Analog Hardware Synthesizer Console');

  const defsSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  defsSvg.setAttribute('width', '0');
  defsSvg.setAttribute('height', '0');
  defsSvg.style.position = 'absolute';
  defsSvg.innerHTML =
    '<defs>' +
    '<filter id="segBloom" x="-150%" y="-150%" width="400%" height="400%">' +
    '<feGaussianBlur stdDeviation="1.9" result="b"/>' +
    '<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>' +
    '</filter>' +
    '</defs>';
  root.appendChild(defsSvg);

  function buildRackEar(id, side) {
    const ear = el('div', 'ac-rack-ear' + (side === 'right' ? ' right' : ''));
    ear.id = id;
    [['top', '18px'], ['top', '152px'], ['bottom', '152px'], ['bottom', '18px']].forEach(([edge, val]) => {
      const slot = el('span', 'ear-slot');
      slot.style[edge] = val;
      slot.appendChild(el('span', 'torx-screw ear'));
      ear.appendChild(slot);
    });
    return ear;
  }

  root.appendChild(buildRackEar('earL', 'left'));
  const chassis = el('div', 'ac-chassis');
  root.appendChild(chassis);
  root.appendChild(buildRackEar('earR', 'right'));
  document.body.appendChild(root);

  // Header bar (locked 38px Direction C Stainless + Carbon Trim)
  const header = el('header', 'ac-header carbon-trim');
  const brand = el('div', 'brand-plate');
  brand.appendChild(el('b', '', 'EVO'));
  header.appendChild(brand);

  const tabBar = el('nav', 'ac-tabs tabs-well');
  const tabDefs = [
    { id: 'osc', label: 'SYNTH' },
    { id: 'mix', label: 'LEVELS' },
    { id: 'fx', label: 'RACK' },
    { id: 'matrix', label: 'ROUTES' },
    { id: 'global', label: 'SYSTEM' },
  ];
  const tabButtons = {};
  const tabPanes = {};

  tabDefs.forEach((t) => {
    const b = el('button', 'ac-tab-btn hw-btn' + (t.id === activeTab ? ' active' : ''), t.label);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (activeTab !== t.id) finishHostDrags();
      activeTab = t.id;
      Object.keys(tabButtons).forEach((k) => {
        tabButtons[k].classList.toggle('active', k === activeTab);
        tabPanes[k].classList.toggle('active', k === activeTab);
      });
      syncPortholeState();
      if (activeTab === 'fx') renderFxTab();
      if (activeTab === 'matrix') renderMatrixTab();
      if (hwSurface) requestAnimationFrame(() => hwSurface.refreshButtons());
      scheduleRedrawCanvases();
    });
    tabButtons[t.id] = b;
    tabBar.appendChild(b);
  });
  header.appendChild(tabBar);

  // Factory Preset Bar & Dropdown Browser (20 verified patches across 6 categories)
  const factoryPresets = Array.isArray(controller.factoryPresets) ? controller.factoryPresets : [];
  const factoryPresetCategories = Array.isArray(controller.factoryPresetCategories)
    ? controller.factoryPresetCategories
    : [];
  let presetBrowserOpen = false;
  let activePresetCategory = 'All';

  const presetBar = el('div', 'ac-preset-bar');
  const presetPrevBtn = el('button', 'ac-preset-step', '\u25C2');
  presetPrevBtn.type = 'button';
  presetPrevBtn.title = 'Previous factory preset';
  presetPrevBtn.setAttribute('aria-label', 'Previous factory preset');

  const presetTrigger = el('button', 'ac-preset-trigger');
  presetTrigger.type = 'button';
  presetTrigger.title = 'Browse 20 factory presets';
  presetTrigger.setAttribute('aria-haspopup', 'listbox');
  presetTrigger.setAttribute('aria-expanded', 'false');
  const presetLabelEl = el('span', 'ac-preset-label', 'INIT PATCH');
  const presetCaretEl = el('span', 'ac-preset-caret', '\u25BE');
  presetTrigger.appendChild(presetLabelEl);
  presetTrigger.appendChild(presetCaretEl);

  const presetNextBtn = el('button', 'ac-preset-step', '\u25B8');
  presetNextBtn.type = 'button';
  presetNextBtn.title = 'Next factory preset';
  presetNextBtn.setAttribute('aria-label', 'Next factory preset');

  presetBar.appendChild(presetPrevBtn);
  presetBar.appendChild(presetTrigger);
  presetBar.appendChild(presetNextBtn);
  header.appendChild(presetBar);

  const presetPopover = el('div', 'ac-preset-popover');
  presetPopover.setAttribute('role', 'dialog');
  presetPopover.setAttribute('aria-label', 'Factory Preset Browser');

  const popHead = el('div', 'ac-preset-pop-head');
  popHead.appendChild(el('span', 'ac-preset-pop-title', `FACTORY BANK \u00B7 ${factoryPresets.length} PRESETS`));
  const popActions = el('div', 'ac-preset-pop-actions');
  const popInitBtn = el('button', 'ac-preset-pop-btn', 'INIT');
  popInitBtn.type = 'button';
  popInitBtn.title = 'Reset to Init Patch';
  popInitBtn.addEventListener('click', () => {
    controller.submitSentence('init patch', { force: true });
    closePresetPopover();
  });
  const popCloseBtn = el('button', 'ac-preset-pop-btn', '\u00D7');
  popCloseBtn.type = 'button';
  popCloseBtn.setAttribute('aria-label', 'Close preset browser');
  popCloseBtn.addEventListener('click', () => closePresetPopover());
  popActions.appendChild(popInitBtn);
  popActions.appendChild(popCloseBtn);
  popHead.appendChild(popActions);
  presetPopover.appendChild(popHead);

  const popCats = el('div', 'ac-preset-cats');
  const popCatButtons = new Map();
  ['All', ...factoryPresetCategories].forEach((cat) => {
    const cb = el('button', 'ac-preset-cat' + (cat === activePresetCategory ? ' active' : ''), cat);
    cb.type = 'button';
    cb.addEventListener('click', () => {
      activePresetCategory = cat;
      popCatButtons.forEach((btn, key) => btn.classList.toggle('active', key === activePresetCategory));
      renderPresetList();
    });
    popCatButtons.set(cat, cb);
    popCats.appendChild(cb);
  });
  presetPopover.appendChild(popCats);

  const popList = el('div', 'ac-preset-list');
  popList.setAttribute('role', 'listbox');
  presetPopover.appendChild(popList);

  const popFoot = el('div', 'ac-preset-pop-foot');
  popFoot.appendChild(el('span', '', 'Click to audition \u00B7 Double-click or Esc to close'));
  popFoot.appendChild(el('span', '', 'Cmd+Z undoes'));
  presetPopover.appendChild(popFoot);
  document.body.appendChild(presetPopover);

  function renderPresetList() {
    popList.innerHTML = '';
    const activeId = controller.activePresetId || null;
    const filtered = activePresetCategory === 'All'
      ? factoryPresets
      : factoryPresets.filter((p) => p.category === activePresetCategory);
    filtered.forEach((p) => {
      const item = el('button', 'ac-preset-item' + (p.id === activeId ? ' active' : ''));
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(p.id === activeId));
      item.setAttribute('data-preset-id', p.id);
      const top = el('div', 'ac-preset-item-top');
      top.appendChild(el('span', 'ac-preset-item-name', p.name));
      top.appendChild(el('span', 'ac-preset-item-cat', p.category));
      item.appendChild(top);
      item.appendChild(el('div', 'ac-preset-item-desc', p.description));
      item.addEventListener('click', () => {
        if (typeof controller.loadPreset === 'function') controller.loadPreset(p.id);
      });
      item.addEventListener('dblclick', () => {
        if (typeof controller.loadPreset === 'function') controller.loadPreset(p.id);
        closePresetPopover();
      });
      popList.appendChild(item);
    });
  }

  function syncPresetUi(state) {
    const id = state ? state.id : controller.activePresetId;
    const dirty = state ? !!state.dirty : !!controller.presetDirty;
    const meta = (state && state.preset) || factoryPresets.find((p) => p.id === id) || null;
    presetLabelEl.textContent = meta ? (meta.name + (dirty ? ' *' : '')) : 'INIT PATCH';
    if (presetBrowserOpen) renderPresetList();
  }

  function positionPresetPopover() {
    if (typeof presetBar.getBoundingClientRect !== 'function') return;
    const r = presetBar.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    const popW = 382;
    const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1120;
    // Dock cleanly over the left wing when wide enough so the live Creature porthole stays fully visible while browsing.
    const portholeEl = typeof document.querySelector === 'function' ? document.querySelector('.porthole-stage') : null;
    const pr = portholeEl && typeof portholeEl.getBoundingClientRect === 'function' ? portholeEl.getBoundingClientRect() : null;
    const left = pr && pr.left >= popW + 26
      ? Math.max(18, Math.round(pr.left - popW - 10))
      : Math.max(18, Math.min(vw - popW - 18, Math.round(r.left + r.width * 0.5 - popW * 0.5)));
    presetPopover.style.left = left + 'px';
    presetPopover.style.top = Math.round(r.bottom + 6) + 'px';
    presetPopover.style.transform = 'none';
  }

  function openPresetPopover() {
    if (!factoryPresets.length) return;
    presetBrowserOpen = true;
    renderPresetList();
    positionPresetPopover();
    presetBar.classList.add('open');
    presetPopover.classList.add('open');
    presetTrigger.setAttribute('aria-expanded', 'true');
  }

  function closePresetPopover() {
    if (!presetBrowserOpen) return;
    presetBrowserOpen = false;
    presetBar.classList.remove('open');
    presetPopover.classList.remove('open');
    presetTrigger.setAttribute('aria-expanded', 'false');
  }

  presetTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    if (presetBrowserOpen) closePresetPopover();
    else openPresetPopover();
  });
  presetPrevBtn.addEventListener('click', () => {
    if (typeof controller.stepPreset === 'function') controller.stepPreset(-1);
  });
  presetNextBtn.addEventListener('click', () => {
    if (typeof controller.stepPreset === 'function') controller.stepPreset(1);
  });

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pointerdown', (e) => {
      if (!presetBrowserOpen) return;
      const t = e && e.target;
      const insidePop = typeof presetPopover.contains === 'function' && t && presetPopover.contains(t);
      const insideBar = typeof presetBar.contains === 'function' && t && presetBar.contains(t);
      if (!insidePop && !insideBar) closePresetPopover();
    });
    window.addEventListener('keydown', (e) => {
      if (presetBrowserOpen && e && e.key === 'Escape') {
        e.preventDefault();
        closePresetPopover();
      }
    });
    window.addEventListener('resize', () => {
      if (presetBrowserOpen) positionPresetPopover();
    });
  }

  if (typeof controller.onPresetChange === 'function') {
    controller.onPresetChange(syncPresetUi);
  }
  syncPresetUi();

  const headerTools = el('div', 'ac-header-tools');

  const voxWrap = el('div', 'hdr-metric');
  voxWrap.appendChild(el('span', 'hdr-lbl', 'VOX'));
  const voicesPill = el('span', 'disp-well seven-seg-box');
  setSevenSeg(voicesPill, '00', { h: 10.5, slots: 2 });
  voxWrap.appendChild(voicesPill);

  const bpmWrap = el('div', 'hdr-metric');
  bpmWrap.appendChild(el('span', 'hdr-lbl', 'BPM'));
  const bpmPill = el('span', 'disp-well seven-seg-box');
  setSevenSeg(bpmPill, '120.0', { h: 10.5, slots: 4 });
  bpmWrap.appendChild(bpmPill);

  const holdBtn = el('button', 'hw-btn', 'HOLD C2');
  holdBtn.type = 'button';
  function syncConsoleHold(active) {
    holdBtn.classList.toggle('lit', active);
    holdBtn.classList.toggle('active', active);
    holdBtn.setAttribute('aria-pressed', String(active));
  }
  syncConsoleHold(controller.holdLatchEnabled);
  controller.onHoldChange(syncConsoleHold);
  holdBtn.addEventListener('click', () => controller.toggleHoldLatch());

  const undoBtn = el('button', 'hw-btn', 'UNDO');
  undoBtn.type = 'button';
  undoBtn.addEventListener('click', () => { controller.undo(); });

  const initBtn = el('button', 'hw-btn', 'INIT');
  initBtn.type = 'button';
  initBtn.title = 'Reset patch to starting sound';
  initBtn.addEventListener('click', () => { controller.submitSentence('init patch', { force: true }); });

  const hdrModeWell = el('div', 'tabs-well');
  hdrBtnCreature = el('button', 'hw-btn', 'CREATURE');
  hdrBtnCreature.type = 'button';
  hdrBtnCreature.addEventListener('click', () => setViewMode('creature'));
  hdrBtnConsole = el('button', 'hw-btn active', 'CONSOLE');
  hdrBtnConsole.type = 'button';
  hdrBtnConsole.addEventListener('click', () => setViewMode('console'));
  hdrModeWell.appendChild(hdrBtnCreature);
  hdrModeWell.appendChild(hdrBtnConsole);

  headerTools.appendChild(voxWrap);
  headerTools.appendChild(bpmWrap);
  headerTools.appendChild(holdBtn);
  headerTools.appendChild(undoBtn);
  headerTools.appendChild(initBtn);
  headerTools.appendChild(hdrModeWell);
  header.appendChild(headerTools);
  chassis.appendChild(header);

  const workspace = el('div', 'ac-workspace');
  chassis.appendChild(workspace);

  tabDefs.forEach((t) => {
    const pane = el('div', 'ac-tab-pane' + (t.id === activeTab ? ' active' : ''));
    pane.id = 'ac-pane-' + t.id;
    tabPanes[t.id] = pane;
    workspace.appendChild(pane);
  });

  let centerWhisperEcho = null;

  // Tab 1, SYNTH (Direction C 3-Column Dark Gunmetal Stainless Layout + Keybed Plate)
  function buildOscTab() {
    const pane = tabPanes.osc;
    const triGrid = el('div', 'tri-grid');

    // === LEFT WING: WINGS (Osc A/B/C Ribbons & Milled Deck) + CORE (Sub/Noise/Analog) ===
    const leftCol = el('div', 'wing-col');

    const plateWings = el('section', 'steel-plate');
    plateWings.id = 'plateWings';
    plateWings.style.flex = '1.44';
    addCornerScrews(plateWings);

    const wHd = el('div', 'q-hd');
    wHd.appendChild(el('span', 'zone-pill', 'WINGS'));
    wHd.appendChild(el('span', 'q-title', 'HARMONIC VOICES & WARP'));
    wHd.appendChild(el('span', 'q-groove'));
    const activeOscBadge = el('span', 'zone-pill sm', 'OSC A');
    wHd.appendChild(activeOscBadge);
    plateWings.appendChild(wHd);

    const wBd = el('div', 'q-bd');
    let activeOsc = 'A';
    const oscRibbons = {};
    const oscDecks = {};

    function selectOsc(letter) {
      activeOsc = letter;
      activeOscBadge.textContent = 'OSC ' + letter;
      ['A', 'B', 'C'].forEach((k) => {
        if (oscRibbons[k]) oscRibbons[k].classList.toggle('sel', k === activeOsc);
        if (oscDecks[k]) oscDecks[k].style.display = k === activeOsc ? 'flex' : 'none';
      });
    }

    ['A', 'B', 'C'].forEach((letter) => {
      const m = 'osc' + letter;
      const ribbon = el('div', 'v-ribbon' + (letter === activeOsc ? ' sel' : ''));
      ribbon.addEventListener('click', (e) => {
        if (e.target && e.target.tagName === 'SELECT') return;
        selectOsc(letter);
      });
      ribbon.appendChild(createToggle3d(m + '.on', '', (on) => { ribbon.classList.toggle('off', !on); }));
      const oscLbl = el('span', 'engraved v-osc-lbl', 'OSC ' + letter);
      oscLbl.style.fontSize = '8px';
      ribbon.appendChild(oscLbl);

      const wtSel = createSelect(
        m + '.wavetable',
        schema.catalogs.wavetables.map((w) => ({ value: w.id, label: w.name })),
      );
      wtSel.addEventListener('focus', () => selectOsc(letter));
      ribbon.appendChild(wtSel);

      const scopeWell = el('div', 'disp-well scope-glow');
      scopeWell.style.height = '23px';
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      ribbon.appendChild(scopeWell);
      const oscDraw = () => { if (activeTab === 'osc') drawOscCanvas(cv, m); };
      liveOscDrawers[m] = oscDraw;
      canvasDrawers.push(oscDraw);

      const syncOff = () => { ribbon.classList.toggle('off', !getPath(getPatch(), m + '.on')); };
      syncOff();
      controlBindings.push({ id: m + '.on.dim', sync: syncOff });
      oscRibbons[letter] = ribbon;
      wBd.appendChild(ribbon);
    });

    ['A', 'B', 'C'].forEach((letter) => {
      const m = 'osc' + letter;
      const deck = el('div', 'v-milled');
      deck.style.display = letter === activeOsc ? 'flex' : 'none';

      const pitchBar = el('div', 'v-pitch-bar');
      const pills = el('div', 'v-pitch-pills');
      pills.appendChild(createNumPill(m + '.oct', 'OCT', 1));
      pills.appendChild(createNumPill(m + '.semi', 'SEMI', 2));
      pills.appendChild(createNumPill(m + '.fine', 'FINE', 2));
      pills.appendChild(createNumPill(m + '.coarse', 'CRS', 2));
      pitchBar.appendChild(pills);
      const rtSel = createSelect(m + '.route', paramMap.get(m + '.route').enum);
      rtSel.style.width = '56px';
      pitchBar.appendChild(rtSel);
      deck.appendChild(pitchBar);

      const kRow = el('div', 'k-row');
      kRow.appendChild(createKnob({ id: m + '.wtPos', label: 'WAVE', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.unison.count', label: 'UNI', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.unison.detune', label: 'DET', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.unison.blend', label: 'MIX', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.unison.width', label: 'WDT', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.pan', label: 'PAN', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.level', label: 'LVL', size: 22 }));
      deck.appendChild(kRow);

      const warpGrid = el('div', 'v-warp-grid');
      [1, 2].forEach((wIdx) => {
        const cell = el('div', 'v-warp-cell');
        cell.appendChild(el('span', 'zone-pill sm', 'W' + wIdx));
        const modeSel = createSelect(m + '.warp' + wIdx + '.mode', schema.catalogs.warpModes.map((wm) => wm.id));
        modeSel.style.flex = '1.15';
        cell.appendChild(modeSel);
        const srcSel = createSelect(m + '.warp' + wIdx + '.source', paramMap.get(m + '.warp' + wIdx + '.source').enum);
        srcSel.style.flex = '0.85';
        cell.appendChild(srcSel);
        cell.appendChild(createKnob({ id: m + '.warp' + wIdx + '.amount', size: 17, noReadout: true }));
        warpGrid.appendChild(cell);
      });
      deck.appendChild(warpGrid);
      oscDecks[letter] = deck;
      wBd.appendChild(deck);
    });

    plateWings.appendChild(wBd);
    leftCol.appendChild(plateWings);

    // CORE Plate: Sub + Noise + Analog Stage
    const plateCore = el('section', 'steel-plate');
    plateCore.id = 'plateCore';
    plateCore.style.flex = '0.78';
    addCornerScrews(plateCore);

    const cHd = el('div', 'q-hd');
    cHd.appendChild(el('span', 'zone-pill', 'CORE'));
    cHd.appendChild(el('span', 'q-title', 'SUB \u00b7 NOISE \u00b7 ANALOG STAGE'));
    cHd.appendChild(el('span', 'q-groove'));
    plateCore.appendChild(cHd);

    const cBd = el('div', 'q-bd');
    const cTopRow = el('div');
    cTopRow.style.cssText = 'display:flex;gap:3px;align-items:center;justify-content:space-between;';
    cTopRow.appendChild(createToggle3d('sub.on', 'SUB'));
    const subShapeSel = createSelect('sub.shape', paramMap.get('sub.shape').enum);
    subShapeSel.style.width = '54px';
    cTopRow.appendChild(subShapeSel);
    cTopRow.appendChild(createNumPill('sub.oct', 'OCT', 1));
    const subRawBtn = createToggleBtn('sub.directOut', 'RAW', 'mini');
    subRawBtn.title = 'Route Sub straight to output, bypassing filters';
    cTopRow.appendChild(subRawBtn);
    cTopRow.appendChild(createToggle3d('noise.on', 'NS'));
    const noiseSel = createSelect('noise.sample', schema.catalogs.noises.map((n) => n.id));
    noiseSel.style.width = '60px';
    cTopRow.appendChild(noiseSel);
    const noiseTrackBtn = createToggleBtn('noise.keyTrack', 'KEY', 'mini');
    const noiseShotBtn = createToggleBtn('noise.oneShot', 'HIT', 'mini');
    cTopRow.appendChild(noiseTrackBtn);
    cTopRow.appendChild(noiseShotBtn);
    cBd.appendChild(cTopRow);

    const cKnobs = el('div', 'k-row');
    cKnobs.appendChild(createKnob({ id: 'sub.level', label: 'SUB LVL', size: 23 }));
    cKnobs.appendChild(createKnob({ id: 'noise.pitch', label: 'NS PITCH', size: 23 }));
    cKnobs.appendChild(createKnob({ id: 'noise.level', label: 'NS LVL', size: 23 }));
    cKnobs.appendChild(createKnob({ id: 'analog.drift', label: 'DRIFT', size: 23 }));
    cKnobs.appendChild(createKnob({ id: 'analog.warmth', label: 'WARMTH', size: 23 }));
    cKnobs.appendChild(createKnob({ id: 'analog.envCurve', label: 'RC ENV', size: 23 }));
    cBd.appendChild(cKnobs);
    plateCore.appendChild(cBd);
    leftCol.appendChild(plateCore);
    triGrid.appendChild(leftCol);

    // === CENTER SPECIMEN PORTHOLE + WHISPER + 8 MACRO PATCHBUS ===
    const plateCenter = el('section', 'steel-plate center-plate');
    plateCenter.id = 'plateCenter';
    addCornerScrews(plateCenter);

    const ctrHd = el('div', 'center-hd');
    ctrHd.appendChild(el('span', 'q-title', 'SPECIMEN PORTHOLE'));
    ctrHd.appendChild(el('span', 'q-groove'));
    ctrHd.appendChild(el('span', 'zone-pill sm', 'LIVE 3D'));
    plateCenter.appendChild(ctrHd);

    const portholeStage = el('div', 'porthole-stage');
    portholeStage.appendChild(el('div', 'porthole-aperture'));
    portholeStageRef = portholeStage;
    plateCenter.appendChild(portholeStage);

    const cWhisper = el('form', 'c-whisper');
    cWhisper.autocomplete = 'off';
    const cwLcd = el('div', 'disp-well scope-glow cw-lcd');
    const cwRow = el('div', 'cw-form');
    cwRow.appendChild(el('span', 'cw-prompt-glyph', '>'));
    const cwInput = el('input', 'cw-input');
    cwInput.type = 'text';
    cwInput.placeholder = 'RAISE CRYSTAL RESONANCE, WIDEN WINGS_';
    cwRow.appendChild(cwInput);
    cwLcd.appendChild(cwRow);
    centerWhisperEcho = el('div', 'cw-echo', 'SPECTRAL RINGS ACTIVE \u00b7 TOUCH PORTHOLE');
    cwLcd.appendChild(centerWhisperEcho);
    cWhisper.appendChild(cwLcd);
    const morphBtn = el('button', 'hw-btn morph', 'MORPH');
    morphBtn.type = 'submit';
    cWhisper.appendChild(morphBtn);
    cWhisper.addEventListener('submit', (e) => {
      e.preventDefault();
      const txt = cwInput.value.trim();
      if (!txt) return;
      cwInput.value = '';
      controller.submitSentence(txt);
    });
    plateCenter.appendChild(cWhisper);

    const macroMilled = el('div', 'macro-milled');
    const macHdr = el('div');
    macHdr.style.cssText = 'display:flex;align-items:center;gap:6px;padding:0 2px;';
    const macTitle = el('span', 'q-title', '8 MACRO PATCHBUS');
    macTitle.style.fontSize = '7.4px';
    macHdr.appendChild(macTitle);
    macHdr.appendChild(el('span', 'q-groove'));
    const hostSub = el('span', 'zone-pill sm', 'HOST 1\u20138');
    hostSub.style.fontSize = '6.6px';
    macHdr.appendChild(hostSub);
    macroMilled.appendChild(macHdr);

    const macroTraits = ['CROWN', 'CROWN', 'CORE', 'HALO', 'CROWN', 'WINGS', 'HALO', 'WINGS'];
    const macGrid = el('div', 'ac-macro-grid');
    for (let i = 1; i <= 8; i++) {
      const mk = createKnob({ id: 'macro' + i + '.value', label: 'M' + i, trait: macroTraits[i - 1], size: 21 });
      const mkLbl = mk.querySelector('.ac-knob-label');
      if (mkLbl) {
        mkLbl.style.cursor = 'grab';
        attachModSourceDrag(mkLbl, 'macro' + i);
        const syncName = () => {
          const name = getPath(getPatch(), 'macro' + i + '.name');
          mkLbl.textContent = typeof name === 'string' && name.trim() ? name : 'M' + i;
          mkLbl.title = 'Macro ' + i + ' (' + mkLbl.textContent + '). Drag onto any knob to map it';
        };
        syncName();
        controlBindings.push({ id: 'macro' + i + '.name', sync: syncName });
      }
      macGrid.appendChild(mk);
    }
    macroMilled.appendChild(macGrid);
    plateCenter.appendChild(macroMilled);
    triGrid.appendChild(plateCenter);

    // === RIGHT WING: CROWN (Dual Filter Aperture) + HALO (14 Modulators) ===
    const rightCol = el('div', 'wing-col');

    const plateCrown = el('section', 'steel-plate');
    plateCrown.id = 'plateCrown';
    plateCrown.style.flex = '1.03';
    addCornerScrews(plateCrown);

    const crHd = el('div', 'q-hd');
    crHd.appendChild(el('span', 'zone-pill', 'CROWN'));
    crHd.appendChild(el('span', 'q-title', 'DUAL FILTER APERTURE'));
    crHd.appendChild(el('span', 'q-groove'));

    const fltBodies = {};
    const fltPills = {};
    const fltSelects = {};
    const fltClnBtns = {};

    function focusFilter(n) {
      activeFilter = n;
      [1, 2].forEach((k) => {
        if (fltPills[k]) fltPills[k].classList.toggle('active', k === activeFilter);
        if (fltSelects[k]) fltSelects[k].classList.toggle('focused-flt', k === activeFilter);
        if (fltClnBtns[k]) fltClnBtns[k].style.display = k === activeFilter ? 'inline-flex' : 'none';
        if (fltBodies[k]) fltBodies[k].style.display = k === activeFilter ? 'grid' : 'none';
      });
      scheduleRedrawCanvases();
    }

    const crToggles = el('div');
    crToggles.style.cssText = 'display:flex;gap:4px;align-items:center;';
    [1, 2].forEach((n) => {
      crToggles.appendChild(createToggle3d('filter' + n + '.on', ''));
      const fp = el('button', 'zone-pill sm interactive' + (n === activeFilter ? ' active' : ''), 'F' + n);
      fp.type = 'button';
      fp.title = 'Focus Filter ' + n + ' controls';
      fp.addEventListener('click', () => focusFilter(n));
      fltPills[n] = fp;
      crToggles.appendChild(fp);
    });
    const serParBtn = el('button', 'hw-btn sm', 'SER');
    serParBtn.type = 'button';
    serParBtn.title = 'Toggle Series / Parallel filter routing';
    function syncSerPar() {
      const isPar = getPath(getPatch(), 'filters.routing') === 'parallel';
      serParBtn.textContent = isPar ? 'PAR' : 'SER';
      serParBtn.classList.toggle('active', isPar);
    }
    serParBtn.addEventListener('click', () => {
      const next = getPath(getPatch(), 'filters.routing') === 'parallel' ? 'series' : 'parallel';
      commitInstantParam('filters.routing', next);
    });
    syncSerPar();
    controlBindings.push({ id: 'filters.routing', sync: syncSerPar });
    crToggles.appendChild(serParBtn);
    crHd.appendChild(crToggles);
    plateCrown.appendChild(crHd);

    const crBd = el('div', 'q-bd');
    const builtFilterTypes =
      paramMap.get('filter1.type').builtValues || schema.catalogs.filterTypes.map((f) => f.id);
    const fTypeRow = el('div');
    fTypeRow.style.cssText = 'display:flex;gap:4px;align-items:center;';
    [1, 2].forEach((n) => {
      const tSel = createSelect(
        'filter' + n + '.type',
        builtFilterTypes.map((ft) => ({ value: ft, label: 'F' + n + ': ' + prettyEnum(ft) })),
      );
      tSel.style.flex = '1';
      if (n === activeFilter) tSel.classList.add('focused-flt');
      tSel.addEventListener('focus', () => focusFilter(n));
      fltSelects[n] = tSel;
      fTypeRow.appendChild(tSel);
    });
    [1, 2].forEach((n) => {
      const cln = createToggleBtn('filter' + n + '.driveClean', 'CLN', 'mini');
      cln.style.display = n === activeFilter ? 'inline-flex' : 'none';
      cln.title = 'Clean filter ' + n + ' drive';
      fltClnBtns[n] = cln;
      fTypeRow.appendChild(cln);
    });
    crBd.appendChild(fTypeRow);

    const fltScopeWell = el('div', 'disp-well scope-glow ac-scope-accent');
    fltScopeWell.style.height = '76px';
    const fltCv = document.createElement('canvas');
    fltScopeWell.appendChild(fltCv);
    crBd.appendChild(fltScopeWell);
    const dualFltDraw = () => { if (activeTab === 'osc') drawDualFilterCanvas(fltCv); };
    liveFilterDrawers[1] = dualFltDraw;
    liveFilterDrawers[2] = dualFltDraw;
    canvasDrawers.push(dualFltDraw);

    [1, 2].forEach((n) => {
      const m = 'filter' + n;
      const kDeck = el('div');
      kDeck.style.cssText = 'display:' + (n === activeFilter ? 'grid' : 'none') + ';grid-template-columns:76px minmax(0,1fr);gap:4px;align-items:center;';
      const heroWrap = el('div');
      heroWrap.style.cssText = 'display:flex;justify-content:center;';
      heroWrap.appendChild(createKnob({ id: m + '.cutoff', label: 'CUT KHZ', size: 38, hero: true }));
      kDeck.appendChild(heroWrap);

      const sRow = el('div', 'k-row');
      sRow.appendChild(createKnob({ id: m + '.res', label: 'RES', size: 22 }));
      sRow.appendChild(createKnob({ id: m + '.drive', label: 'DRV', size: 22 }));
      sRow.appendChild(createKnob({ id: m + '.fat', label: 'BODY', size: 22 }));
      sRow.appendChild(createKnob({ id: m + '.pan', label: 'PAN', size: 22 }));
      sRow.appendChild(createKnob({ id: m + '.mix', label: 'MIX', size: 22 }));
      sRow.appendChild(createKnob({ id: m + '.level', label: 'LVL', size: 22 }));
      kDeck.appendChild(sRow);
      fltBodies[n] = kDeck;
      crBd.appendChild(kDeck);
    });
    plateCrown.appendChild(crBd);
    rightCol.appendChild(plateCrown);

    // HALO Plate: 14 Modulator 3D Keycaps (E1..E4, L1..L10) + Scope + Controls
    const plateHalo = el('section', 'steel-plate');
    plateHalo.id = 'plateHalo';
    plateHalo.style.flex = '1.08';
    addCornerScrews(plateHalo);

    let activeModKind = 'lfo';
    const currentModSource = () => (activeModKind === 'env' ? 'env' + activeEnv : 'lfo' + activeLfo);

    const hHd = el('div', 'q-hd');
    hHd.appendChild(el('span', 'zone-pill', 'HALO'));
    hHd.appendChild(el('span', 'q-title', 'MODULATORS'));
    hHd.appendChild(el('span', 'q-groove'));
    const modAssignBtn = el('button', 'hw-btn sm ac-mod-drag-handle', 'ASSIGN');
    modAssignBtn.type = 'button';
    modAssignBtn.title = 'Drag active Modulator onto any knob (or click to arm and click any knob)';
    attachModSourceDrag(modAssignBtn, currentModSource, (e) => {
      toggleArmModSource(modAssignBtn, currentModSource(), e);
    });
    hHd.appendChild(modAssignBtn);
    plateHalo.appendChild(hHd);

    const hBd = el('div', 'q-bd');
    const modCapsGrid = el('div', 'mod-caps-grid');
    const envCapBtns = {};
    const lfoCapBtns = {};
    const envBodies = {};
    const lfoBodies = {};

    function syncHaloSelection() {
      for (let k = 1; k <= 4; k++) {
        const isSel = activeModKind === 'env' && activeEnv === k;
        if (envCapBtns[k]) envCapBtns[k].classList.toggle('active', isSel);
        if (envBodies[k]) envBodies[k].style.display = isSel ? 'flex' : 'none';
      }
      for (let k = 1; k <= 10; k++) {
        const isSel = activeModKind === 'lfo' && activeLfo === k;
        if (lfoCapBtns[k]) lfoCapBtns[k].classList.toggle('active', isSel);
        if (lfoBodies[k]) lfoBodies[k].style.display = isSel ? 'flex' : 'none';
      }
      scheduleRedrawCanvases();
    }

    [1, 2, 3, 4].forEach((n) => {
      const b = el('button', 'mod-cap-3d', 'E' + n);
      b.type = 'button';
      b.title = 'Click to view Envelope ' + n + ' \u00b7 Drag onto any knob to modulate';
      attachModSourceDrag(b, 'env' + n, () => {
        activeModKind = 'env';
        activeEnv = n;
        syncHaloSelection();
      });
      envCapBtns[n] = b;
      modCapsGrid.appendChild(b);
    });

    for (let idx = 1; idx <= 10; idx++) {
      const b = el('button', 'mod-cap-3d' + (idx === activeLfo ? ' active' : ''), 'L' + idx);
      b.type = 'button';
      b.title = 'Click to view LFO ' + idx + ' \u00b7 Drag onto any knob to modulate';
      attachModSourceDrag(b, 'lfo' + idx, () => {
        activeModKind = 'lfo';
        activeLfo = idx;
        syncHaloSelection();
      });
      lfoCapBtns[idx] = b;
      modCapsGrid.appendChild(b);
    }
    hBd.appendChild(modCapsGrid);

    [1, 2, 3, 4].forEach((n) => {
      const m = 'env' + n;
      const body = el('div');
      body.style.cssText = 'display:none;flex-direction:column;justify-content:space-between;gap:4px;flex:1;min-height:0;';

      const scopeRow = el('div');
      scopeRow.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) 68px;gap:5px;flex:1;min-height:0;';
      const scopeWell = el('div', 'disp-well scope-glow ac-scope-accent');
      scopeWell.style.cursor = 'crosshair';
      scopeWell.title = 'Drag to shape Attack, Decay, Sustain, Release';
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      scopeRow.appendChild(scopeWell);
      canvasDrawers.push(() => { if (activeTab === 'osc' && activeModKind === 'env' && activeEnv === n) drawEnvCanvas(cv, n); });

      let envDrag = null;
      scopeWell.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        controller.awaken(true);
        scopeWell.setPointerCapture(e.pointerId);
        const rect = scopeWell.getBoundingClientRect();
        const nx = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
        const zone = nx < 0.28 ? 'attack' : nx < 0.62 ? 'decay_sustain' : 'release';
        envDrag = {
          id: e.pointerId,
          zone,
          startX: e.clientX,
          startY: e.clientY,
          beforeSnapshot: controller.snapshotPatch(),
          a0: toConsoleNorm(defFor(m + '.attack'), getPath(getPatch(), m + '.attack')),
          d0: toConsoleNorm(defFor(m + '.decay'), getPath(getPatch(), m + '.decay')),
          s0: getPath(getPatch(), m + '.sustain'),
          r0: toConsoleNorm(defFor(m + '.release'), getPath(getPatch(), m + '.release')),
        };
      });
      scopeWell.addEventListener('pointermove', (e) => {
        if (!envDrag || envDrag.id !== e.pointerId) return;
        const dx = (e.clientX - envDrag.startX) / 140;
        const dy = (envDrag.startY - e.clientY) / 90;
        if (envDrag.zone === 'attack') {
          queueParamChange(m + '.attack', fromConsoleNorm(defFor(m + '.attack'), clamp01(envDrag.a0 + dx)), false);
        } else if (envDrag.zone === 'decay_sustain') {
          queueParamChange(m + '.decay', fromConsoleNorm(defFor(m + '.decay'), clamp01(envDrag.d0 + dx)), false);
          queueParamChange(m + '.sustain', clamp01(envDrag.s0 + dy), false);
        } else {
          queueParamChange(m + '.release', fromConsoleNorm(defFor(m + '.release'), clamp01(envDrag.r0 + dx)), false);
        }
        syncControlsFromPatch();
      });
      function endEnvDrag(e) {
        if (!envDrag || envDrag.id !== e.pointerId) return;
        flushPendingWrites();
        const curEnv = getPatch()[m];
        const ops = [];
        if (envDrag.zone === 'attack') ops.push({ op: 'set', target: m + '.attack', value: curEnv.attack });
        else if (envDrag.zone === 'decay_sustain') {
          ops.push({ op: 'set', target: m + '.decay', value: curEnv.decay }, { op: 'set', target: m + '.sustain', value: curEnv.sustain });
        } else ops.push({ op: 'set', target: m + '.release', value: curEnv.release });
        controller.applyOps(ops, { beforeSnapshot: envDrag.beforeSnapshot, echo: false, rampMs: 18 });
        envDrag = null;
      }
      scopeWell.addEventListener('pointerup', endEnvDrag);
      scopeWell.addEventListener('pointercancel', endEnvDrag);

      const optsCol = el('div');
      optsCol.style.cssText = 'display:flex;flex-direction:column;justify-content:center;gap:5px;';
      optsCol.appendChild(createToggleBtn(m + '.bpm', 'BPM', 'mini'));
      optsCol.appendChild(createToggleBtn(m + '.invertLegato', 'RTRG', 'mini'));
      scopeRow.appendChild(optsCol);
      body.appendChild(scopeRow);

      const kRow = el('div', 'k-row');
      kRow.appendChild(createKnob({ id: m + '.attack', label: 'ATK', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.hold', label: 'HLD', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.decay', label: 'DEC', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.sustain', label: 'SUS', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.release', label: 'REL', size: 22 }));
      body.appendChild(kRow);

      envBodies[n] = body;
      hBd.appendChild(body);
    });

    for (let idx = 1; idx <= 10; idx++) {
      const m = 'lfo' + idx;
      const body = el('div');
      body.style.cssText = 'display:' + (idx === activeLfo ? 'flex' : 'none') + ';flex-direction:column;justify-content:space-between;gap:4px;flex:1;min-height:0;';

      const scopeWrap = el('div');
      scopeWrap.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) 94px;gap:5px;flex:1;min-height:0;';
      const scopeWell = el('div', 'disp-well scope-glow ac-scope-accent');
      scopeWell.style.cursor = 'grab';
      scopeWell.title = 'Drag LFO ' + idx + ' directly onto any knob to modulate';
      attachModSourceDrag(scopeWell, 'lfo' + idx);
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      scopeWrap.appendChild(scopeWell);
      const lfoDraw = () => { if (activeTab === 'osc' && activeModKind === 'lfo' && activeLfo === idx) drawLfoCanvas(cv, idx); };
      liveLfoDrawers[idx] = lfoDraw;
      canvasDrawers.push(lfoDraw);

      const sideSel = el('div');
      sideSel.style.cssText = 'display:flex;flex-direction:column;gap:4px;justify-content:center;';
      sideSel.appendChild(createSelect(m + '.shape', paramMap.get(m + '.shape').enum));
      sideSel.appendChild(createSelect(m + '.mode', paramMap.get(m + '.mode').enum));
      const syncDivRow = el('div');
      syncDivRow.style.cssText = 'display:flex;gap:3px;align-items:center;';
      syncDivRow.appendChild(createToggle3d(m + '.sync', ''));
      const divSel = createSelect(m + '.division', paramMap.get(m + '.division').enum);
      divSel.style.flex = '1';
      syncDivRow.appendChild(divSel);
      sideSel.appendChild(syncDivRow);
      scopeWrap.appendChild(sideSel);
      body.appendChild(scopeWrap);

      const kRow = el('div', 'k-row');
      kRow.appendChild(createKnob({ id: m + '.rate', label: 'RATE', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.rise', label: 'FADE', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.delay', label: 'DLY', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.smooth', label: 'SMOOTH', size: 22 }));
      kRow.appendChild(createKnob({ id: m + '.phase', label: 'PHS', size: 22 }));
      body.appendChild(kRow);

      lfoBodies[idx] = body;
      hBd.appendChild(body);
    }

    plateHalo.appendChild(hBd);
    rightCol.appendChild(plateHalo);
    triGrid.appendChild(rightCol);
    pane.appendChild(triGrid);

    // === BOTTOM STEEL PLATE: Voice / Glide / Arp / Scale / LLM + 2-Octave Keyboard ===
    const footPlate = el('footer', 'steel-plate foot-plate');
    footPlate.id = 'plateFoot';
    addCornerScrews(footPlate);

    const footLeft = el('div', 'foot-left');
    const vModeSel = createSelect('voice.mode', paramMap.get('voice.mode').enum);
    vModeSel.style.width = '56px';
    footLeft.appendChild(vModeSel);

    const gldWrap = el('div');
    gldWrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px;';
    gldWrap.appendChild(el('span', 'zone-pill sm', 'GLD'));
    gldWrap.appendChild(createKnob({ id: 'voice.porta.time', size: 16, noReadout: true }));
    footLeft.appendChild(gldWrap);

    footLeft.appendChild(createToggle3d('arp.on', 'ARP'));
    const arpDivSel = createSelect('arp.division', paramMap.get('arp.division').enum);
    arpDivSel.style.width = '48px';
    footLeft.appendChild(arpDivSel);

    const keySel = createSelect('kb.key', paramMap.get('kb.key').enum);
    keySel.style.width = '36px';
    const sclSel = createSelect('kb.scale', paramMap.get('kb.scale').enum);
    sclSel.style.width = '74px';
    footLeft.appendChild(keySel);
    footLeft.appendChild(sclSel);

    const footLlmBtn = el('button', 'hw-btn sm', 'LLM');
    footLlmBtn.type = 'button';
    footLlmBtn.title = 'Open EVO Language Bridge';
    footLlmBtn.addEventListener('click', () => { opts.onOpenApiModal?.(); });
    footLeft.appendChild(footLlmBtn);
    footPlate.appendChild(footLeft);

    const keySurround = el('div', 'cf-key-surround carbon-trim');
    const octDown = el('button', 'hw-btn sm', 'OCT -');
    octDown.type = 'button';
    const keysWrap = el('div', 'ac-piano-keys');
    const octUp = el('button', 'hw-btn sm', 'OCT +');
    octUp.type = 'button';
    keySurround.appendChild(octDown);
    keySurround.appendChild(keysWrap);
    keySurround.appendChild(octUp);
    footPlate.appendChild(keySurround);

    let activePianoNote = null;
    let pianoPointerId = null;
    const whiteOffsets = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
    const blackDefs = [
      { off: 1, pos: 0.68 }, { off: 3, pos: 1.72 },
      { off: 6, pos: 3.68 }, { off: 8, pos: 4.70 }, { off: 10, pos: 5.72 },
      { off: 13, pos: 7.68 }, { off: 15, pos: 8.72 },
      { off: 18, pos: 10.68 }, { off: 20, pos: 11.70 }, { off: 22, pos: 12.72 },
    ];
    const keyEls = new Map();

    function releaseActivePianoKey() {
      if (activePianoNote != null) {
        controller.releaseVoice('ac_piano_' + activePianoNote);
        const kEl = keyEls.get(activePianoNote);
        if (kEl) kEl.classList.remove('pressed');
        activePianoNote = null;
      }
    }

    function pressPianoKey(midi, keyEl) {
      if (activePianoNote === midi) return;
      releaseActivePianoKey();
      controller.awaken(true);
      activePianoNote = midi;
      keyEl.classList.add('pressed');
      controller.triggerVoice('ac_piano_' + midi, midi, 0.86);
    }

    function bindPianoKey(k, midi) {
      k.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pianoPointerId != null) return;
        pianoPointerId = e.pointerId;
        pressPianoKey(midi, k);
      });
      k.addEventListener('pointerenter', (e) => {
        if (e.pointerId === pianoPointerId) pressPianoKey(midi, k);
      });
      keyEls.set(midi, k);
      keysWrap.appendChild(k);
    }

    function renderPianoKeys() {
      releaseActivePianoKey();
      keysWrap.innerHTML = '';
      keyEls.clear();
      const baseMidi = (pianoOctave + 1) * 12;

      whiteOffsets.forEach((off) => {
        const midi = baseMidi + off;
        const k = el('div', 'ac-key-white');
        k.appendChild(el('span', 'k-led'));
        let lbl = '';
        if (off === 0) lbl = 'C' + pianoOctave;
        else if (off === 5) lbl = 'F' + pianoOctave;
        else if (off === 12) lbl = 'C' + (pianoOctave + 1);
        else if (off === 17) lbl = 'F' + (pianoOctave + 1);
        else if (off === 24) lbl = 'C' + (pianoOctave + 2);
        if (lbl) k.appendChild(document.createTextNode(lbl));
        bindPianoKey(k, midi);
      });

      const totalWhites = whiteOffsets.length;
      blackDefs.forEach((bd) => {
        const midi = baseMidi + bd.off;
        const k = el('div', 'ac-key-black');
        k.style.left = ((bd.pos / totalWhites) * 100).toFixed(2) + '%';
        k.style.width = ((0.64 / totalWhites) * 100).toFixed(2) + '%';
        bindPianoKey(k, midi);
      });
    }

    function endPianoPointer(e) {
      if (e.type !== 'blur' && e.pointerId !== pianoPointerId) return;
      pianoPointerId = null;
      releaseActivePianoKey();
    }
    window.addEventListener('pointerup', endPianoPointer);
    window.addEventListener('pointercancel', endPianoPointer);
    window.addEventListener('blur', endPianoPointer);
    octDown.addEventListener('click', () => { pianoOctave = Math.max(0, pianoOctave - 1); renderPianoKeys(); });
    octUp.addEventListener('click', () => { pianoOctave = Math.min(5, pianoOctave + 1); renderPianoKeys(); });
    renderPianoKeys();

    pane.appendChild(footPlate);
  }

  // Tab 2, MIX
  function buildMixTab() {
    const pane = tabPanes.mix;
    const grid = el('div', 'ac-mix-grid');

    [
      { key: 'oscA', label: 'OSC A', onId: 'oscA.on' },
      { key: 'oscB', label: 'OSC B', onId: 'oscB.on' },
      { key: 'oscC', label: 'OSC C', onId: 'oscC.on' },
      { key: 'sub', label: 'SUB', onId: 'sub.on' },
      { key: 'noise', label: 'NOISE', onId: 'noise.on' },
    ].forEach((ch) => {
      const strip = el('div', 'ac-channel-strip');
      const top = el('div');
      top.style.cssText = 'display:flex;align-items:center;gap:4px;';
      top.appendChild(createLedBtn(ch.onId));
      top.appendChild(el('span', 'ac-ch-name', ch.label));
      strip.appendChild(top);
      strip.appendChild(createKnob({ id: 'mix.' + ch.key + '.pan', label: 'PAN', size: 32 }));
      strip.appendChild(createFader('mix.' + ch.key + '.level', ch.label + ' Mix'));
      const valLbl = el('div', 'ac-knob-val', '100%');
      function syncLvl() {
        const v = Number(getPath(getPatch(), 'mix.' + ch.key + '.level'));
        valLbl.textContent = Math.round((Number.isNaN(v) ? 1 : v) * 100) + '%';
      }
      syncLvl();
      controlBindings.push({ id: 'mix.' + ch.key + '.level.lbl', sync: syncLvl });
      strip.appendChild(valLbl);
      grid.appendChild(strip);
    });

    [1, 2].forEach((n) => {
      const strip = el('div', 'ac-channel-strip bus');
      const top = el('div');
      top.style.cssText = 'display:flex;align-items:center;gap:4px;';
      top.appendChild(createLedBtn('filter' + n + '.on', null, 'teal'));
      top.appendChild(el('span', 'ac-ch-name', 'FLT ' + n));
      strip.appendChild(top);
      strip.appendChild(createSelect('mix.filter' + n + '.route', paramMap.get('mix.filter' + n + '.route').enum));
      strip.appendChild(createFader('mix.filter' + n + '.level', 'Filter ' + n + ' Level'));
      const valLbl = el('div', 'ac-knob-val', '100%');
      function syncLvl() {
        const v = Number(getPath(getPatch(), 'mix.filter' + n + '.level'));
        valLbl.textContent = Math.round((Number.isNaN(v) ? 1 : v) * 100) + '%';
      }
      syncLvl();
      controlBindings.push({ id: 'mix.filter' + n + '.level.lbl', sync: syncLvl });
      strip.appendChild(valLbl);
      grid.appendChild(strip);
    });

    [
      { id: 'mix.main.level', label: 'MAIN' },
      { id: 'mix.bus1.level', label: 'BUS 1' },
      { id: 'mix.bus2.level', label: 'BUS 2' },
      { id: 'mix.direct.level', label: 'DIRECT' },
    ].forEach((b) => {
      const strip = el('div', 'ac-channel-strip bus');
      strip.appendChild(el('span', 'ac-ch-name', b.label));
      strip.appendChild(el('span', 'ac-band-tag', 'BUS'));
      strip.appendChild(createFader(b.id, b.label));
      const valLbl = el('div', 'ac-knob-val', '100%');
      function syncLvl() {
        const v = Number(getPath(getPatch(), b.id));
        valLbl.textContent = Math.round((Number.isNaN(v) ? 1 : v) * 100) + '%';
      }
      syncLvl();
      controlBindings.push({ id: b.id + '.lbl', sync: syncLvl });
      strip.appendChild(valLbl);
      grid.appendChild(strip);
    });

    const masterStrip = el('div', 'ac-channel-strip master');
    masterStrip.appendChild(el('span', 'ac-ch-name', 'MASTER'));
    const faderVuWrap = el('div');
    faderVuWrap.style.cssText = 'display:flex;gap:5px;flex:1 1 180px;align-items:stretch;min-height:140px;';
    faderVuWrap.appendChild(createFader('master.level', 'Master'));
    const vuPair = el('div', 'ac-vu-pair');
    const vuL = el('div', 'ac-vu-bar');
    const vuR = el('div', 'ac-vu-bar');
    vuPair.appendChild(vuL);
    vuPair.appendChild(vuR);
    meterRefs.mixPeakL = vuL;
    meterRefs.mixPeakR = vuR;
    faderVuWrap.appendChild(vuPair);
    masterStrip.appendChild(faderVuWrap);
    const mLbl = el('div', 'ac-knob-val', '80%');
    function syncMasterLbl() {
      const v = Number(getPath(getPatch(), 'master.level'));
      mLbl.textContent = Math.round((Number.isNaN(v) ? 0.8 : v) * 100) + '%';
    }
    syncMasterLbl();
    controlBindings.push({ id: 'master.level.lbl', sync: syncMasterLbl });
    masterStrip.appendChild(mLbl);
    grid.appendChild(masterStrip);

    pane.appendChild(grid);
  }

  // Tab 3, FX rack on main, bus1, and bus2, with splitter bands
  const fxTopBar = el('div', 'ac-fx-topbar');
  const fxLayout = el('div', 'ac-fx-layout');
  const fxSidebar = el('div', 'ac-fx-sidebar');
  const fxDeck = el('div', 'ac-fx-rack-deck');
  const fxBusTabBtns = {};
  const fxSlotCountBadge = el('span', 'ac-readout-pill');

  function totalSlotCount() {
    const fx = getPatch().fx || {};
    return (fx.main ? fx.main.length : 0) + (fx.bus1 ? fx.bus1.length : 0) + (fx.bus2 ? fx.bus2.length : 0);
  }

  function bandDefsFor(splitterType) {
    if (splitterType === 'splitter_lh') return [{ band: 1, label: 'LOWS' }, { band: 2, label: 'HIGHS' }];
    if (splitterType === 'splitter_lmh') return [{ band: 1, label: 'LOWS' }, { band: 2, label: 'MIDS' }, { band: 3, label: 'HIGHS' }];
    if (splitterType === 'splitter_ms') return [{ band: 1, label: 'MID' }, { band: 2, label: 'SIDE' }];
    return [];
  }

  function bandLabelFor(busList, idx) {
    const slot = busList[idx];
    const b = Number(slot && slot.band) || 0;
    if (b === 0) return '';
    for (let j = idx - 1; j >= 0; j--) {
      if (isSplitterType(busList[j].type, schema)) {
        const defs = bandDefsFor(busList[j].type);
        const hit = defs.find((d) => d.band === b);
        return hit ? hit.label : 'B' + b;
      }
      if ((Number(busList[j].band) || 0) === 0) break;
    }
    return 'B' + b;
  }

  function addFxToBus(type, band, splitterIdx) {
    const op = { op: 'insert', module: type, bus: activeFxBus };
    if (band > 0) {
      op.band = band;
      if (splitterIdx != null && splitterIdx >= 0) op.splitterIndex = splitterIdx;
    }
    const r = controller.applyOps([op]);
    if (!r.accepted.length) return;
    const inserted = r.accepted[0].structural && r.accepted[0].structural.insert;
    if (inserted && typeof inserted.index === 'number') {
      selectedFxSlot = inserted.index;
    }
    syncControlsFromPatch();
    renderFxTab();
    if (activeTab === 'matrix') renderMatrixTab();
  }

  function removeFxSlot(idx) {
    const r = controller.applyOps([{ op: 'remove', bus: activeFxBus, index: idx }]);
    if (!r.accepted.length) return;
    const len = (getPatch().fx[activeFxBus] || []).length;
    if (selectedFxSlot >= len) selectedFxSlot = len - 1;
    syncControlsFromPatch();
    renderFxTab();
    if (activeTab === 'matrix') renderMatrixTab();
  }

  function moveFxSlot(idx, dir) {
    const list = (getPatch().fx && getPatch().fx[activeFxBus]) || [];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const r = controller.applyOps([{ op: 'moveSlot', bus: activeFxBus, from: idx, to: target }]);
    if (!r.accepted.length) return;
    selectedFxSlot = target;
    syncControlsFromPatch();
    renderFxTab();
    if (activeTab === 'matrix') renderMatrixTab();
  }

  function buildFxTab() {
    const pane = tabPanes.fx;
    const busTabs = el('div', 'ac-bus-tabs');
    ['main', 'bus1', 'bus2'].forEach((b) => {
      const btn = el(
        'button',
        'ac-bus-tab' + (b === activeFxBus ? ' active' : ''),
        b === 'main' ? 'MAIN' : b.toUpperCase().replace('BUS', 'BUS '),
      );
      btn.type = 'button';
      btn.addEventListener('click', () => {
        activeFxBus = b;
        selectedFxSlot = -1;
        renderFxTab();
      });
      fxBusTabBtns[b] = btn;
      busTabs.appendChild(btn);
    });
    fxTopBar.appendChild(busTabs);
    fxTopBar.appendChild(fxSlotCountBadge);

    const hint = el('span');
    hint.style.cssText = 'margin-left:auto;font-size:10px;color:var(--ac-text-dim);';
    hint.textContent = 'Stackable rack modules (up to 24 slots) and multi-band splitters';
    fxTopBar.appendChild(hint);

    fxLayout.appendChild(fxSidebar);
    fxLayout.appendChild(fxDeck);
    pane.appendChild(fxTopBar);
    pane.appendChild(fxLayout);
  }

  let fxCanvasDrawers = [];
  canvasDrawers.push(() => {
    if (activeTab !== 'fx') return;
    for (let i = 0; i < fxCanvasDrawers.length; i++) fxCanvasDrawers[i]();
  });

  function renderFxTab() {
    const p = getPatch();
    const fx = p.fx || {};
    ['main', 'bus1', 'bus2'].forEach((b) => {
      const btn = fxBusTabBtns[b];
      if (btn) {
        btn.classList.toggle('active', b === activeFxBus);
        const label = b === 'main' ? 'MAIN' : b === 'bus1' ? 'BUS 1' : 'BUS 2';
        btn.textContent = label + ' (' + ((fx[b] && fx[b].length) || 0) + ')';
      }
    });
    fxSlotCountBadge.innerHTML = '<span>SLOTS</span>' + totalSlotCount() + '/24';

    const list = fx[activeFxBus] || [];
    fxSidebar.innerHTML = '';
    fxDeck.innerHTML = '';
    fxCanvasDrawers = [];
    fxControlBindings = [];
    fxLiveModKnobs = [];
    bindingToFx = true;

    const addRow = el('div', 'ac-fx-add-row');
    const addSel = el('select', 'ac-select');
    addSel.style.flex = '1';
    const phOpt = document.createElement('option');
    phOpt.value = '';
    phOpt.textContent = '+ Add Rack Module...';
    addSel.appendChild(phOpt);
    fxModuleTypes.forEach((t) => {
      const o = document.createElement('option');
      o.value = t;
      o.textContent = schema.templates[t].name;
      addSel.appendChild(o);
    });
    addSel.addEventListener('change', () => {
      if (!addSel.value) return;
      const chosen = addSel.value;
      addSel.value = '';
      addFxToBus(chosen, 0, -1);
    });
    addRow.appendChild(addSel);
    fxSidebar.appendChild(addRow);

    const chainList = el('div', 'ac-fx-chain-list');
    fxSidebar.appendChild(chainList);

    if (list.length === 0) {
      const emptySide = el('div');
      emptySide.style.cssText = 'color:var(--ac-text-dim);font-size:10px;padding:12px 4px;text-align:center;';
      emptySide.textContent = 'No modules on ' + activeFxBus.toUpperCase() + '. Use + Add Rack Module above.';
      chainList.appendChild(emptySide);

      const emptyDeck = el('div', 'ac-empty-rack');
      emptyDeck.innerHTML =
        '<div style="font-size:13px;font-weight:700;color:var(--ac-brass);letter-spacing:0.12em;">EMPTY ' +
        activeFxBus.toUpperCase() +
        ' RACK</div>' +
        '<div style="font-size:11px;max-width:380px;line-height:1.5;">Add stackable rack modules from the sidebar (Distortion, Bode Frequency Shifter, Convolve, Chorus, Phaser, Flanger, Equalizer, Reverb, Delay, Compressor, Utility, Hyper, or Multi-Band Splitters).</div>';
      const quickRow = el('div');
      quickRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:4px;';
      ['distortion', 'bode', 'chorus', 'delay', 'reverb', 'convolve', 'splitter_lmh'].forEach((qt) => {
        const qb = el('button', 'ac-btn', '+ ' + schema.templates[qt].name);
        qb.type = 'button';
        qb.addEventListener('click', () => { addFxToBus(qt, 0, -1); });
        quickRow.appendChild(qb);
      });
      emptyDeck.appendChild(quickRow);
      fxDeck.appendChild(emptyDeck);
      bindingToFx = false;
      return;
    }

    const nonSplitterTypes = fxModuleTypes.filter((t) => !isSplitterType(t, schema));

    list.forEach((slot, idx) => {
      const tpl = schema.templates[slot.type];
      if (!tpl) return;
      const isBandChild = (Number(slot.band) || 0) > 0;
      const bLbl = bandLabelFor(list, idx);
      const slotPrefix = `fx.${activeFxBus}[${idx}]`;

      const item = el(
        'div',
        'ac-fx-chain-item' + (isBandChild ? ' band-child' : '') + (idx === selectedFxSlot ? ' selected' : ''),
      );
      const led = el('button', 'ac-led-btn' + (slot.params.bypass ? '' : ' on'));
      led.type = 'button';
      led.title = 'Toggle Bypass';
      led.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextBypass = slot.params.bypass ? 0 : 1;
        commitInstantParam(`${slotPrefix}.bypass`, nextBypass);
        renderFxTab();
      });
      item.appendChild(led);

      if (bLbl) item.appendChild(el('span', 'ac-band-tag', bLbl));
      item.appendChild(el('span', 'ac-fx-chain-name', tpl.name));

      const upBtn = el('button', 'ac-btn compact-op', '^');
      upBtn.type = 'button';
      upBtn.title = 'Move up';
      upBtn.addEventListener('click', (e) => { e.stopPropagation(); moveFxSlot(idx, -1); });
      const dnBtn = el('button', 'ac-btn compact-op', 'v');
      dnBtn.type = 'button';
      dnBtn.title = 'Move down';
      dnBtn.addEventListener('click', (e) => { e.stopPropagation(); moveFxSlot(idx, 1); });
      const rmBtn = el('button', 'ac-btn compact-op danger', 'x');
      rmBtn.type = 'button';
      rmBtn.title = 'Remove module';
      rmBtn.addEventListener('click', (e) => { e.stopPropagation(); removeFxSlot(idx); });
      item.appendChild(upBtn);
      item.appendChild(dnBtn);
      item.appendChild(rmBtn);

      item.addEventListener('click', () => {
        selectedFxSlot = idx;
        const cardEl = fxDeck.querySelector('[data-fx-idx="' + idx + '"]');
        if (cardEl) cardEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      });
      chainList.appendChild(item);

      if (isSplitterType(slot.type, schema)) {
        const bandsBox = el('div', 'ac-splitter-bands');
        bandDefsFor(slot.type).forEach((bd) => {
          const row = el('div', 'ac-band-add-row');
          row.appendChild(el('span', 'ac-band-add-lbl', bd.label));
          const bSel = el('select', 'ac-select');
          bSel.style.flex = '1';
          const opt0 = document.createElement('option');
          opt0.value = '';
          opt0.textContent = '+ ' + bd.label + ' Module...';
          bSel.appendChild(opt0);
          nonSplitterTypes.forEach((nt) => {
            const o = document.createElement('option');
            o.value = nt;
            o.textContent = schema.templates[nt].name;
            bSel.appendChild(o);
          });
          bSel.addEventListener('change', () => {
            if (!bSel.value) return;
            const chosen = bSel.value;
            bSel.value = '';
            addFxToBus(chosen, bd.band, idx);
          });
          row.appendChild(bSel);
          bandsBox.appendChild(row);
        });
        chainList.appendChild(bandsBox);
      }

      const card = el(
        'div',
        'ac-fx-card' + (isSplitterType(slot.type, schema) ? ' splitter' : '') + (slot.params.bypass ? ' bypassed' : ''),
      );
      card.setAttribute('data-fx-idx', String(idx));

      const cHead = el('div', 'ac-card-head');
      const cLed = el('button', 'ac-led-btn' + (slot.params.bypass ? '' : ' on'));
      cLed.type = 'button';
      cLed.title = 'Toggle active/bypass';
      cLed.addEventListener('click', () => {
        const nextBypass = slot.params.bypass ? 0 : 1;
        commitInstantParam(`${slotPrefix}.bypass`, nextBypass);
        renderFxTab();
      });
      cHead.appendChild(cLed);
      cHead.appendChild(el('span', 'ac-card-title', tpl.name));
      if (bLbl) cHead.appendChild(el('span', 'ac-band-tag', bLbl));

      const cTools = el('div');
      cTools.style.cssText = 'margin-left:auto;display:flex;gap:2px;';
      const mvL = el('button', 'ac-btn compact-op', '<');
      mvL.type = 'button';
      mvL.addEventListener('click', () => { moveFxSlot(idx, -1); });
      const mvR = el('button', 'ac-btn compact-op', '>');
      mvR.type = 'button';
      mvR.addEventListener('click', () => { moveFxSlot(idx, 1); });
      const del = el('button', 'ac-btn compact-op danger', 'x');
      del.type = 'button';
      del.addEventListener('click', () => { removeFxSlot(idx); });
      cTools.appendChild(mvL);
      cTools.appendChild(mvR);
      cTools.appendChild(del);
      cHead.appendChild(cTools);
      card.appendChild(cHead);

      const cBody = el('div', 'ac-fx-card-body');

      if (['distortion', 'filter', 'eq', 'compressor', 'bode', 'splitter_lh', 'splitter_lmh', 'splitter_ms'].includes(slot.type)) {
        const gWell = el('div', 'ac-scope-well ac-fx-graph');
        const gCv = document.createElement('canvas');
        gWell.appendChild(gCv);
        cBody.appendChild(gWell);
        fxCanvasDrawers.push(() => { drawFxGraph(gCv, slot, slotPrefix); });
      }

      const ctrlRow = el('div', 'ac-fx-controls-row');
      const knobGrid = el('div', 'ac-fx-params-grid');
      let hasCtrlRow = false;

      Object.entries(tpl.params).forEach(([key, def]) => {
        if (key === 'bypass') return;
        const fullId = `${slotPrefix}.${key}`;

        if (def.type === 'enum') {
          hasCtrlRow = true;
          const wrap = el('div');
          wrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;flex:1 1 82px;min-width:74px;';
          wrap.appendChild(el('span', 'ac-knob-label', key));
          wrap.appendChild(createSelect(fullId, def.enum));
          ctrlRow.appendChild(wrap);
        } else if (def.type === 'bool') {
          hasCtrlRow = true;
          ctrlRow.appendChild(createToggleBtn(fullId, key, 'mini'));
        } else {
          knobGrid.appendChild(
            createKnob({
              id: fullId,
              label: key.replace(/([A-Z])/g, ' $1').slice(0, 9),
              size: 38,
              defOverride: defFor(fullId) || def,
              color: key === 'mix' || key === 'dimMix' || key === 'hyperMix' ? '#5eead4' : '#f59e0b',
            }),
          );
        }
      });

      if (hasCtrlRow) cBody.appendChild(ctrlRow);
      if (knobGrid.children.length) cBody.appendChild(knobGrid);

      if (isSplitterType(slot.type, schema)) {
        const spNote = el('div');
        spNote.style.cssText =
          'font-size:9.5px;color:var(--ac-teal);border-top:1px solid rgba(94,234,212,0.18);padding-top:6px;line-height:1.4;';
        spNote.textContent = 'Add band modules in the left sidebar under this splitter to process each band independently.';
        cBody.appendChild(spNote);
      }

      card.appendChild(cBody);
      fxDeck.appendChild(card);
    });

    bindingToFx = false;
    scheduleRedrawCanvases();
  }

  // Tab 4, modulation matrix (sources, built static + active Rack slot targets, curve, aux, bypass)
  const matrixWrap = el('div', 'ac-matrix-wrap');
  const matrixCountPill = el('span', 'ac-readout-pill');

  function buildMatrixTab() {
    const pane = tabPanes.matrix;
    const head = el('div', 'ac-matrix-head');
    const left = el('div');
    left.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const addBtn = el('button', 'ac-btn active', '+ Add Mod Row');
    addBtn.type = 'button';
    addBtn.addEventListener('click', () => {
      const r = controller.applyOps([{ op: 'addRow' }]);
      if (r.accepted.length) {
        syncControlsFromPatch();
        renderMatrixTab();
      }
    });
    left.appendChild(addBtn);
    left.appendChild(matrixCountPill);
    head.appendChild(left);
    const hint = el('span');
    hint.style.cssText = 'font-size:10px;color:var(--ac-text-dim);';
    hint.textContent = '34 modulation sources, static + rack slot targets, bipolar depth, curve, aux scaling, and bypass';
    head.appendChild(hint);

    pane.appendChild(head);
    pane.appendChild(matrixWrap);
  }

  function renderMatrixTab() {
    const p = getPatch();
    const rows = p.matrix || [];
    matrixCountPill.innerHTML = '<span>ROWS</span>' + rows.length + '/32';
    matrixWrap.innerHTML = '';

    if (rows.length === 0) {
      const empty = el('div', 'ac-empty-rack');
      empty.style.height = '100%';
      empty.innerHTML =
        '<div style="font-size:13px;font-weight:700;color:var(--ac-brass);letter-spacing:0.12em;">NO MODULATION ROUTES</div>' +
        '<div style="font-size:11px;max-width:380px;line-height:1.5;">Click "+ Add Mod Row" or type in the Whisper Bar (for example: "lfo 1 to filter 1 cutoff" or "macro 2 controls delay mix").</div>';
      matrixWrap.appendChild(empty);
      return;
    }

    const availableTargets = modTargets(schema, p);
    const targetIds = new Set(availableTargets.map((t) => t.id));
    const auxOptions = ['none'].concat(schema.catalogs.modSources);

    const table = el('table', 'ac-matrix-table');
    table.innerHTML =
      '<thead><tr>' +
      '<th style="width:28px;">#</th>' +
      '<th style="width:46px;">ON</th>' +
      '<th style="width:130px;">SOURCE</th>' +
      '<th style="width:185px;">AMOUNT</th>' +
      '<th>DESTINATION</th>' +
      '<th style="width:130px;">CURVE</th>' +
      '<th style="width:125px;">AUX SOURCE</th>' +
      '<th style="width:36px;"></th>' +
      '</tr></thead>';
    const tbody = document.createElement('tbody');

    rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      if (r.bypass) tr.classList.add('bypassed');

      const tdIdx = document.createElement('td');
      tdIdx.style.fontFamily = 'var(--ac-mono)';
      tdIdx.style.color = 'var(--ac-text-dim)';
      tdIdx.textContent = String(idx + 1);
      tr.appendChild(tdIdx);

      // Bypass LED
      const tdOn = document.createElement('td');
      const led = el('button', 'ac-led-btn' + (r.bypass ? '' : ' on'));
      led.type = 'button';
      led.addEventListener('click', () => {
        const res = controller.applyOps([{ op: 'updateRow', index: idx, bypass: r.bypass ? 0 : 1 }]);
        if (res.accepted.length) {
          syncControlsFromPatch();
          renderMatrixTab();
        }
      });
      tdOn.appendChild(led);
      tr.appendChild(tdOn);

      // Source
      const tdSrc = document.createElement('td');
      const srcSel = el('select', 'ac-select');
      srcSel.style.width = '100%';
      schema.catalogs.modSources.forEach((s) => {
        const o = document.createElement('option');
        o.value = s;
        o.textContent = s;
        o.disabled = !!controller.canModulate(s, r.aux, r.target);
        srcSel.appendChild(o);
      });
      srcSel.value = r.source || 'lfo1';
      srcSel.addEventListener('change', () => {
        const res = controller.applyOps([{ op: 'updateRow', index: idx, source: srcSel.value }]);
        if (!res.accepted.length) {
          srcSel.value = r.source;
          return;
        }
        syncControlsFromPatch();
        renderMatrixTab();
      });
      tdSrc.appendChild(srcSel);
      tr.appendChild(tdSrc);

      // Amount bipolar slider
      const tdAmt = document.createElement('td');
      const amtWrap = el('div', 'ac-bipolar-wrap');
      const amtSlider = document.createElement('input');
      amtSlider.type = 'range';
      amtSlider.min = '-1';
      amtSlider.max = '1';
      amtSlider.step = '0.01';
      amtSlider.value = String(Number(r.amount) || 0);
      amtSlider.className = 'ac-bipolar-slider';
      const amtVal = el('span', 'ac-knob-val', Math.round((Number(r.amount) || 0) * 100) + '%');
      amtVal.style.minWidth = '36px';
      let amtBefore = null;
      amtSlider.addEventListener('pointerdown', () => { amtBefore = controller.snapshotPatch(); });
      amtSlider.addEventListener('input', () => {
        if (!amtBefore) amtBefore = controller.snapshotPatch();
        const val = Number(amtSlider.value);
        amtVal.textContent = Math.round(val * 100) + '%';
        queueParamChange(`matrix[${idx}].amount`, val, false);
        syncControlsFromPatch();
      });
      amtSlider.addEventListener('change', () => {
        flushPendingWrites();
        controller.commitParam(`matrix[${idx}].amount`, Number(amtSlider.value), {
          beforeSnapshot: amtBefore,
        });
        amtBefore = null;
        syncControlsFromPatch();
      });
      amtSlider.addEventListener('dblclick', () => {
        const res = controller.applyOps([{ op: 'updateRow', index: idx, amount: 0 }]);
        if (res.accepted.length) {
          amtSlider.value = '0';
          amtVal.textContent = '0%';
          syncControlsFromPatch();
        }
      });
      amtWrap.appendChild(amtSlider);
      amtWrap.appendChild(amtVal);
      tdAmt.appendChild(amtWrap);
      tr.appendChild(tdAmt);

      // Target (includes both static parameters and active Rack slot parameters)
      const tdTgt = document.createElement('td');
      const tgtSel = el('select', 'ac-select');
      tgtSel.style.width = '100%';
      availableTargets.forEach((q) => {
        const o = document.createElement('option');
        o.value = q.id;
        o.textContent = q.name + ' (' + q.id + ')';
        o.disabled = !!controller.canModulate(r.source, r.aux, q.id);
        tgtSel.appendChild(o);
      });
      if (r.target && !targetIds.has(r.target)) {
        const fallbackOpt = document.createElement('option');
        fallbackOpt.value = r.target;
        fallbackOpt.textContent = r.target + ' (unresolved)';
        fallbackOpt.disabled = true;
        tgtSel.appendChild(fallbackOpt);
      }
      if (r.target) tgtSel.value = r.target;
      tgtSel.addEventListener('change', () => {
        const res = controller.applyOps([{ op: 'updateRow', index: idx, target: tgtSel.value }]);
        if (!res.accepted.length) {
          tgtSel.value = r.target;
          return;
        }
        syncControlsFromPatch();
        renderMatrixTab();
      });
      tdTgt.appendChild(tgtSel);
      tr.appendChild(tdTgt);

      // Curve
      const tdCurv = document.createElement('td');
      const curvWrap = el('div', 'ac-bipolar-wrap');
      const curvSlider = document.createElement('input');
      curvSlider.type = 'range';
      curvSlider.min = '-1';
      curvSlider.max = '1';
      curvSlider.step = '0.02';
      curvSlider.value = String(Number(r.curve) || 0);
      curvSlider.className = 'ac-bipolar-slider';
      const curvVal = el('span', 'ac-knob-val', (Number(r.curve) || 0).toFixed(2));
      curvVal.style.minWidth = '30px';
      let curvBefore = null;
      curvSlider.addEventListener('pointerdown', () => { curvBefore = controller.snapshotPatch(); });
      curvSlider.addEventListener('input', () => {
        if (!curvBefore) curvBefore = controller.snapshotPatch();
        const val = Number(curvSlider.value);
        curvVal.textContent = val.toFixed(2);
        queueParamChange(`matrix[${idx}].curve`, val, false);
      });
      curvSlider.addEventListener('change', () => {
        flushPendingWrites();
        controller.commitParam(`matrix[${idx}].curve`, Number(curvSlider.value), {
          beforeSnapshot: curvBefore,
        });
        curvBefore = null;
      });
      curvSlider.addEventListener('dblclick', () => {
        const res = controller.applyOps([{ op: 'updateRow', index: idx, curve: 0 }]);
        if (res.accepted.length) {
          curvSlider.value = '0';
          curvVal.textContent = '0.00';
        }
      });
      curvWrap.appendChild(curvSlider);
      curvWrap.appendChild(curvVal);
      tdCurv.appendChild(curvWrap);
      tr.appendChild(tdCurv);

      // Aux Source
      const tdAux = document.createElement('td');
      const auxSel = el('select', 'ac-select');
      auxSel.style.width = '100%';
      auxOptions.forEach((a) => {
        const o = document.createElement('option');
        o.value = a;
        o.textContent = a;
        o.disabled = !!controller.canModulate(r.source, a, r.target);
        auxSel.appendChild(o);
      });
      auxSel.value = r.aux || 'none';
      auxSel.addEventListener('change', () => {
        const res = controller.applyOps([{ op: 'updateRow', index: idx, aux: auxSel.value }]);
        if (!res.accepted.length) {
          auxSel.value = r.aux || 'none';
          return;
        }
        syncControlsFromPatch();
        renderMatrixTab();
      });
      tdAux.appendChild(auxSel);
      tr.appendChild(tdAux);

      // Remove
      const tdDel = document.createElement('td');
      const rmBtn = el('button', 'ac-btn compact-op danger', 'x');
      rmBtn.type = 'button';
      rmBtn.addEventListener('click', () => {
        const res = controller.applyOps([{ op: 'removeRow', index: idx }]);
        if (res.accepted.length) {
          syncControlsFromPatch();
          renderMatrixTab();
        }
      });
      tdDel.appendChild(rmBtn);
      tr.appendChild(tdDel);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    matrixWrap.appendChild(table);
  }

  // Tab 5, global (analog character, voice and keyboard, arpeggiator, telemetry)
  function buildGlobalTab() {
    const pane = tabPanes.global;
    const grid = el('div', 'ac-global-grid');

    // Quadrant 1: analog character
    const anCard = el('div', 'ac-card ac-analog-strip');
    const anHead = el('div', 'ac-card-head');
    anHead.appendChild(el('span', 'ac-card-title', 'ANALOG HARDWARE CHARACTER'));
    anCard.appendChild(anHead);
    const anBody = el('div', 'ac-card-body');
    anBody.style.justifyContent = 'space-between';

    const anKnobs = el('div', 'ac-knob-row');
    anKnobs.appendChild(createKnob({ id: 'analog.drift', label: 'VCO DRIFT', size: 24 }));
    anKnobs.appendChild(createKnob({ id: 'analog.warmth', label: 'WARMTH', size: 24 }));
    anKnobs.appendChild(createKnob({ id: 'analog.envCurve', label: 'RC ENV', size: 24 }));
    anKnobs.appendChild(createKnob({ id: 'sub.pan', label: 'SUB PAN', size: 22 }));
    anKnobs.appendChild(createKnob({ id: 'noise.pan', label: 'NS PAN', size: 22 }));
    anBody.appendChild(anKnobs);

    const anScopeWell = el('div', 'ac-scope-well');
    anScopeWell.style.height = '62px';
    const anCv = document.createElement('canvas');
    anScopeWell.appendChild(anCv);
    anBody.appendChild(anScopeWell);
    canvasDrawers.push(() => {
      if (activeTab !== 'global') return;
      const { ctx, w, h } = setupCanvas(anCv);
      ctx.clearRect(0, 0, w, h);
      drawGrid(ctx, w, h, BLUE_PALETTE);
      const an = getPatch().analog || { drift: 0.15, warmth: 0.25, envCurve: 0.5 };
      const drv = 1 + (an.warmth || 0) * 3.8;
      const pts = [];
      for (let i = 0; i <= 100; i++) {
        const u = (i / 100) * 2 - 1;
        const y = Math.tanh(u * drv + 0.12 * (an.warmth || 0) * u * u) / Math.tanh(drv);
        pts.push([(i / 100) * w, h * 0.5 - y * (h * 0.38)]);
      }
      if ((an.drift || 0) > 0.01) {
        const dPts = [];
        for (let i = 0; i <= 100; i++) {
          const u = (i / 100) * 2 - 1;
          const y = Math.sin(u * Math.PI) * 0.65 + (an.drift || 0) * 0.22 * Math.sin(u * 14);
          dPts.push([(i / 100) * w, h * 0.5 - y * (h * 0.34)]);
        }
        strokeGlowingCurve(ctx, dPts, { pal: BLUE_PALETTE, alpha: 0.42, width: 1.2 });
      }
      strokeGlowingCurve(ctx, pts, { pal: BLUE_PALETTE, alpha: 0.96, width: 1.9 });
    });

    const presetRow = el('div');
    presetRow.style.cssText = 'display:flex;gap:5px;justify-content:center;flex-wrap:wrap;';
    [
      { name: 'Clean Digital', d: 0.0, w: 0.0, c: 0.0 },
      { name: 'Warm Console', d: 0.15, w: 0.32, c: 0.55 },
      { name: 'Vintage 70s', d: 0.42, w: 0.62, c: 0.85 },
      { name: 'Heavy Tape Drift', d: 0.78, w: 0.85, c: 1.0 },
    ].forEach((pr) => {
      const b = el('button', 'ac-btn mini', pr.name);
      b.type = 'button';
      b.addEventListener('click', () => {
        controller.applyOps(
          [
            { op: 'set', target: 'analog.drift', value: pr.d },
            { op: 'set', target: 'analog.warmth', value: pr.w },
            { op: 'set', target: 'analog.envCurve', value: pr.c },
          ],
          {
            label: 'Analog profile: ' + pr.name,
            echoText: 'Analog profile: ' + pr.name,
            rampMs: 40,
          },
        );
        syncControlsFromPatch();
        redrawCanvases();
      });
      presetRow.appendChild(b);
    });
    anBody.appendChild(presetRow);
    anCard.appendChild(anBody);
    grid.appendChild(anCard);

    // Quadrant 2: Voice, Portamento & Keyboard Scale
    const vkCard = el('div', 'ac-card');
    const vkHead = el('div', 'ac-card-head');
    vkHead.appendChild(el('span', 'ac-card-title', 'VOICE, PORTAMENTO & KEYBOARD'));
    vkCard.appendChild(vkHead);
    const vkBody = el('div', 'ac-card-body');
    vkBody.style.justifyContent = 'space-around';

    const vRow1 = el('div', 'ac-knob-row');
    vRow1.appendChild(createKnob({ id: 'voice.poly', label: 'POLY', size: 42 }));
    vRow1.appendChild(createKnob({ id: 'voice.porta.time', label: 'GLIDE', size: 42 }));
    vRow1.appendChild(createKnob({ id: 'voice.porta.curve', label: 'CURVE', size: 42 }));
    const vCol = el('div');
    vCol.style.cssText = 'display:flex;flex-direction:column;gap:5px;';
    vCol.appendChild(createSelect('voice.mode', paramMap.get('voice.mode').enum));
    vCol.appendChild(createToggleBtn('voice.porta.always', 'ALWAYS GLIDE', 'mini'));
    vRow1.appendChild(vCol);
    vkBody.appendChild(vRow1);

    const kRow2 = el('div', 'ac-knob-row');
    kRow2.style.borderTop = '1px solid rgba(201,154,91,0.14)';
    kRow2.style.paddingTop = '8px';
    kRow2.appendChild(createKnob({ id: 'kb.transpose', label: 'TRANSPOSE', size: 42 }));
    kRow2.appendChild(createKnob({ id: 'kb.swing', label: 'SWING', size: 42 }));
    const scCol = el('div');
    scCol.style.cssText = 'display:flex;flex-direction:column;gap:5px;min-width:130px;';
    const keyRow = el('div', 'ac-mini-field');
    keyRow.appendChild(el('label', '', 'KEY'));
    keyRow.appendChild(createSelect('kb.key', paramMap.get('kb.key').enum));
    const scaleRow = el('div', 'ac-mini-field');
    scaleRow.appendChild(el('label', '', 'SCALE'));
    scaleRow.appendChild(createSelect('kb.scale', paramMap.get('kb.scale').enum));
    scCol.appendChild(keyRow);
    scCol.appendChild(scaleRow);
    kRow2.appendChild(scCol);
    vkBody.appendChild(kRow2);

    vkCard.appendChild(vkBody);
    grid.appendChild(vkCard);

    // Quadrant 3: Full Arpeggiator Panel
    const arpCard = el('div', 'ac-card');
    const arpHead = el('div', 'ac-card-head');
    arpHead.appendChild(createLedBtn('arp.on'));
    arpHead.appendChild(el('span', 'ac-card-title', 'ARPEGGIATOR'));
    const arpHeadRight = el('div');
    arpHeadRight.style.cssText = 'margin-left:auto;display:flex;gap:5px;align-items:center;';
    arpHeadRight.appendChild(createToggleBtn('arp.latch', 'LATCH', 'mini'));
    arpHeadRight.appendChild(createSelect('arp.shape', paramMap.get('arp.shape').enum));
    arpHeadRight.appendChild(createSelect('arp.division', paramMap.get('arp.division').enum));
    arpHead.appendChild(arpHeadRight);
    arpCard.appendChild(arpHead);

    const arpBody = el('div', 'ac-card-body');
    arpBody.style.justifyContent = 'center';
    const arpRow1 = el('div', 'ac-knob-row');
    arpRow1.appendChild(createKnob({ id: 'arp.range', label: 'RANGE', size: 40 }));
    arpRow1.appendChild(createKnob({ id: 'arp.gate', label: 'GATE', size: 40 }));
    arpRow1.appendChild(createKnob({ id: 'arp.chance', label: 'CHANCE', size: 40 }));
    arpRow1.appendChild(createKnob({ id: 'arp.repeats', label: 'REPEATS', size: 40 }));
    arpBody.appendChild(arpRow1);

    const arpRow2 = el('div', 'ac-knob-row');
    arpRow2.style.marginTop = '8px';
    arpRow2.appendChild(createKnob({ id: 'arp.transposeShift', label: 'XPOSE', size: 40 }));
    arpRow2.appendChild(createKnob({ id: 'arp.offset', label: 'OFFSET', size: 40 }));
    arpRow2.appendChild(createKnob({ id: 'arp.velocityDecay', label: 'VEL DEC', size: 40 }));
    arpBody.appendChild(arpRow2);
    arpCard.appendChild(arpBody);
    grid.appendChild(arpCard);

    // Quadrant 4: telemetry and unified Flaw readout from Signals
    const telCard = el('div', 'ac-card');
    const telHead = el('div', 'ac-card-head');
    telHead.appendChild(el('span', 'ac-card-title', 'LIVE ACOUSTIC TELEMETRY'));
    telCard.appendChild(telHead);
    const telBody = el('div', 'ac-card-body');
    telBody.style.justifyContent = 'space-between';

    const specBars = el('div', 'ac-telemetry-bars');
    [
      { key: 'sub', lbl: 'SUB' },
      { key: 'bass', lbl: 'BASS' },
      { key: 'lowMid', lbl: 'LMID' },
      { key: 'mid', lbl: 'MID' },
      { key: 'presence', lbl: 'PRES' },
      { key: 'air', lbl: 'AIR' },
    ].forEach((b) => {
      const col = el('div', 'ac-spec-col');
      const track = el('div', 'ac-spec-track');
      const fill = el('div', 'ac-spec-fill');
      track.appendChild(fill);
      col.appendChild(track);
      col.appendChild(el('span', 'ac-spec-lbl', b.lbl));
      specBars.appendChild(col);
      meterRefs.specBars.push({ key: b.key, el: fill });
    });
    telBody.appendChild(specBars);

    const diagGrid = el('div', 'ac-diag-grid');
    [
      { key: 'mud', lbl: 'Low-Mid Ratio' },
      { key: 'phase', lbl: 'Low Phase Corr' },
      { key: 'crest', lbl: 'Crest Factor' },
      { key: 'rms', lbl: 'Output RMS' },
      { key: 'peak', lbl: 'Output Peak' },
      { key: 'bright', lbl: 'Brightness' },
    ].forEach((d) => {
      const box = el('div', 'ac-diag-box');
      box.appendChild(el('span', '', d.lbl));
      const strong = el('strong', '', '--');
      box.appendChild(strong);
      diagGrid.appendChild(box);
      meterRefs.diag[d.key] = { box, val: strong };
    });
    telBody.appendChild(diagGrid);
    telCard.appendChild(telBody);
    grid.appendChild(telCard);

    pane.appendChild(grid);
  }

  // Secondary sentence bar docked at the bottom on non-SYNTH tabs (SYNTH embeds Whisper inside #plateCenter)
  const whisperDock = el('div', 'ac-whisper-dock carbon-trim');
  whisperDockRef = whisperDock;
  const wForm = el('form', 'ac-whisper-form');
  wForm.autocomplete = 'off';
  const wInput = el('input', 'ac-whisper-input');
  wInput.type = 'text';
  wInput.placeholder = "Whisper to EVO... e.g. 'add tube distortion, add formant filter, add delay, add bode shifter'";
  const wSend = el('button', 'hw-btn active', 'MORPH');
  wSend.type = 'submit';
  wForm.appendChild(wInput);
  wForm.appendChild(wSend);

  const wEcho = el('div', 'ac-whisper-echo', 'Ready \u00b7 drag knobs, play keys, or speak to the console');
  const wApiBtn = el('button', 'hw-btn sm', 'LLM');
  wApiBtn.type = 'button';
  wApiBtn.addEventListener('click', () => { opts.onOpenApiModal?.(); });

  function setWhisperEcho(msg) {
    if (!msg) return;
    wEcho.textContent = msg;
    if (centerWhisperEcho) centerWhisperEcho.textContent = msg.toUpperCase();
  }

  wForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const txt = wInput.value.trim();
    if (!txt) return;
    wInput.value = '';
    controller.submitSentence(txt);
  });

  whisperDock.appendChild(wForm);
  whisperDock.appendChild(wEcho);
  whisperDock.appendChild(wApiBtn);
  chassis.appendChild(whisperDock);

  buildOscTab();
  buildMixTab();
  buildFxTab();
  buildMatrixTab();
  buildGlobalTab();

  hwSurface = hydrateStainlessHardware(root);
  syncPortholeState();

  controller.onPatchChange((echoMsg) => {
    syncControlsFromPatch();
    if (activeTab === 'fx') renderFxTab();
    if (activeTab === 'matrix') renderMatrixTab();
    if (echoMsg) setWhisperEcho(echoMsg);
    scheduleRedrawCanvases();
  });

  if (typeof controller.onPatchPreview === 'function') {
    controller.onPatchPreview((hudMsg) => {
      if (!isConsoleActive()) return;
      syncControlsFromPatch();
      redrawCanvases();
      if (hudMsg) setWhisperEcho(hudMsg);
    });
  }

  controller.onEcho((msg) => {
    if (msg) setWhisperEcho(msg);
  });

  let lastTelTick = 0;
  let lastSlowTick = 0;
  controller.onFeatures((f, signals, flaws) => {
    if (Array.isArray(f.lfoOut)) {
      for (let i = 0; i < 10 && i < f.lfoOut.length; i++) liveMod.lfoOut[i] = Number(f.lfoOut[i]) || 0;
    } else if (typeof f.lfo1Out === 'number') {
      liveMod.lfoOut[0] = f.lfo1Out;
    }
    if (Array.isArray(f.lfoPh)) {
      for (let i = 0; i < 10 && i < f.lfoPh.length; i++) liveMod.lfoPh[i] = Number(f.lfoPh[i]) || 0;
    }
    if (Array.isArray(f.envOut)) {
      for (let i = 0; i < 4 && i < f.envOut.length; i++) liveMod.envOut[i] = Number(f.envOut[i]) || 0;
    }
    if (Array.isArray(f.macros)) {
      for (let i = 0; i < 8 && i < f.macros.length; i++) liveMod.macros[i] = Number(f.macros[i]) || 0;
    }

    if (!isConsoleActive()) return;
    const now = performance.now();
    if (now - lastTelTick < 16) return;
    lastTelTick = now;

    for (let i = 0; i < liveModKnobs.length; i++) liveModKnobs[i].update();
    if (activeTab === 'fx') {
      for (let i = 0; i < fxLiveModKnobs.length; i++) fxLiveModKnobs[i].update();
    }

    if (activeTab === 'osc') {
      if (liveLfoDrawers[activeLfo]) liveLfoDrawers[activeLfo]();
      const matrix = getPatch().matrix || [];
      if (matrix.length) {
        let redrawFlt = false;
        const redrawOsc = {};
        for (let i = 0; i < matrix.length; i++) {
          const r = matrix[i];
          if (!r || r.bypass || !r.target) continue;
          if (/^filter[12]\./.test(r.target)) redrawFlt = true;
          else if (/^(osc[ABC])\.(wtPos|warp[12]\.amount)$/.test(r.target)) redrawOsc[r.target.slice(0, 4)] = true;
        }
        if (redrawFlt && liveFilterDrawers[activeFilter]) liveFilterDrawers[activeFilter]();
        Object.keys(redrawOsc).forEach((om) => { if (liveOscDrawers[om]) liveOscDrawers[om](); });
      }
    }

    if (now - lastSlowTick < 40) return;
    lastSlowTick = now;

    setSevenSeg(voicesPill, String(Math.min(99, Math.max(0, Math.round(f.voices || 0)))).padStart(2, '0'), { h: 10.5, slots: 2 });
    setSevenSeg(bpmPill, Number(f.tempo || 120).toFixed(1), { h: 10.5, slots: 4 });

    for (let i = 0; i < controlBindings.length; i++) {
      const id = controlBindings[i].id;
      if (/^macro\d\.value$|^master\.level/.test(id)) controlBindings[i].sync();
    }

    if (meterRefs.mixPeakL && meterRefs.mixPeakR) {
      const pk = Math.min(100, Math.max(3, Math.pow(Math.min(1.2, f.peak || 0), 0.55) * 100));
      const rm = Math.min(100, Math.max(3, Math.pow(Math.min(1.2, (f.rms || 0) * 1.45), 0.55) * 100));
      meterRefs.mixPeakL.style.height = pk.toFixed(1) + '%';
      meterRefs.mixPeakR.style.height = rm.toFixed(1) + '%';
    }

    if (activeTab === 'global') {
      const sig = signals || controller.getSignals();
      const fl = flaws || evaluateFlaws(sig);
      for (let i = 0; i < meterRefs.specBars.length; i++) {
        const sb = meterRefs.specBars[i];
        const v = Math.min(100, Math.max(3, Math.pow(Math.min(1, (f[sb.key] || 0) * 3.4), 0.55) * 100));
        sb.el.style.height = v.toFixed(1) + '%';
      }
      const d = meterRefs.diag;
      if (d.mud) {
        const mudVal = Number(f.lowMidRatioDb != null ? f.lowMidRatioDb : -20);
        d.mud.val.textContent = mudVal.toFixed(1) + ' dB';
        d.mud.box.classList.toggle('warn', !!fl.mud);
      }
      if (d.phase) {
        const ph = Number(f.correlationLow != null ? f.correlationLow : 1);
        d.phase.val.textContent = ph.toFixed(2);
        d.phase.box.classList.toggle('warn', !!fl.phase);
      }
      if (d.crest) {
        const cr = Number(f.crest != null ? f.crest : 10);
        d.crest.val.textContent = cr.toFixed(1) + ' dB';
        d.crest.box.classList.toggle('warn', !!fl.strain);
      }
      if (d.rms) d.rms.val.textContent = (Number(f.rms || 0) * 100).toFixed(1) + '%';
      if (d.peak) d.peak.val.textContent = (Number(f.peak || 0) * 100).toFixed(1) + '%';
      if (d.bright) d.bright.val.textContent = Math.round(Number(f.brightness || 0) * 100) + '%';
    }
  });

  window.addEventListener('resize', () => {
    if (isConsoleActive()) {
      if (portholeStageRef && activeTab === 'osc') syncPortholeGeometry(portholeStageRef);
      scheduleRedrawCanvases();
    }
  });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (isConsoleActive()) {
        if (portholeStageRef && activeTab === 'osc') syncPortholeGeometry(portholeStageRef);
        scheduleRedrawCanvases();
      }
    });
    ro.observe(root);
    ro.observe(workspace);
  }

  return Object.freeze({
    isConsoleActive,
    setViewMode,
    sync: syncControlsFromPatch,
    renderFxTab,
    renderMatrixTab,
  });
}
