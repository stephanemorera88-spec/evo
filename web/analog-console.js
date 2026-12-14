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
    const size = kOpts.size || 36;
    const cx = size / 2;
    const cy = size / 2;
    const rArc = size * 0.42;
    const rCap = size * 0.32;
    const isBipolar = def.min < 0 && def.max > 0;
    const accent = kOpts.color || '#f59e0b';

    const wrap = el('div', 'ac-knob-wrap');
    if (!kOpts.compact) wrap.style.minWidth = size + 2 + 'px';

    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
    svg.style.overflow = 'visible';
    svg.classList.add('ac-knob-svg');

    const track = document.createElementNS(ns, 'path');
    track.setAttribute('d', arcPath(cx, cy, rArc, 135, 405));
    track.setAttribute('fill', 'none');
    track.setAttribute('stroke', 'rgba(201, 154, 91, 0.16)');
    track.setAttribute('stroke-width', size >= 44 ? '3' : '2.4');
    track.setAttribute('stroke-linecap', 'round');
    svg.appendChild(track);

    const valArc = document.createElementNS(ns, 'path');
    valArc.setAttribute('fill', 'none');
    valArc.setAttribute('stroke', accent);
    valArc.setAttribute('stroke-width', size >= 44 ? '3.1' : '2.5');
    valArc.setAttribute('stroke-linecap', 'round');
    svg.appendChild(valArc);

    const rMod = rArc + (size >= 44 ? 3.2 : 2.3);
    const modArc = document.createElementNS(ns, 'path');
    modArc.setAttribute('fill', 'none');
    modArc.setAttribute('stroke', 'rgba(94, 234, 212, 0.32)');
    modArc.setAttribute('stroke-width', size >= 44 ? '2.2' : '1.8');
    modArc.setAttribute('stroke-linecap', 'round');
    svg.appendChild(modArc);

    const modLiveArc = document.createElementNS(ns, 'path');
    modLiveArc.setAttribute('fill', 'none');
    modLiveArc.setAttribute('stroke', '#5eead4');
    modLiveArc.setAttribute('stroke-width', size >= 44 ? '2.5' : '2.1');
    modLiveArc.setAttribute('stroke-linecap', 'round');
    svg.appendChild(modLiveArc);

    const modLiveDot = document.createElementNS(ns, 'circle');
    modLiveDot.setAttribute('r', size >= 34 ? '2.7' : '2.2');
    modLiveDot.setAttribute('fill', '#e6fffb');
    modLiveDot.setAttribute('stroke', '#2dd4bf');
    modLiveDot.setAttribute('stroke-width', '1.1');
    modLiveDot.style.display = 'none';
    svg.appendChild(modLiveDot);

    const cap = document.createElementNS(ns, 'circle');
    cap.setAttribute('cx', String(cx));
    cap.setAttribute('cy', String(cy));
    cap.setAttribute('r', String(rCap));
    cap.setAttribute('fill', 'url(#acKnobGrad)');
    cap.setAttribute('stroke', 'rgba(214, 175, 130, 0.28)');
    cap.setAttribute('stroke-width', '1');
    cap.classList.add('ac-knob-cap');
    svg.appendChild(cap);

    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', String(cx));
    ring.setAttribute('cy', String(cy));
    ring.setAttribute('r', String(rCap * 0.78));
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', 'rgba(0, 0, 0, 0.55)');
    ring.setAttribute('stroke-width', '0.8');
    svg.appendChild(ring);

    const ptr = document.createElementNS(ns, 'line');
    ptr.setAttribute('stroke', '#ffe2ad');
    ptr.setAttribute('stroke-width', size >= 44 ? '2' : '1.6');
    ptr.setAttribute('stroke-linecap', 'round');
    svg.appendChild(ptr);

    wrap.appendChild(svg);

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
      wrap.appendChild(modBadge);

      wrap.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openModMenu(e.clientX, e.clientY, kOpts.id, kOpts.label || def.name);
      });
    }

    if (kOpts.label) {
      wrap.appendChild(el('div', 'ac-knob-label', kOpts.label));
    }
    let valEl = null;
    if (!kOpts.compact) {
      valEl = el('div', 'ac-knob-val', '');
      wrap.appendChild(valEl);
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
      const deg = 135 + n * 270;
      const startDeg = isBipolar ? 135 + toConsoleNorm(def, 0) * 270 : 135;
      valArc.setAttribute('d', arcPath(cx, cy, rArc, startDeg, deg));
      const p1 = polarToCartesian(cx, cy, rCap * 0.24, deg);
      const p2 = polarToCartesian(cx, cy, rCap * 0.86, deg);
      ptr.setAttribute('x1', p1.x.toFixed(2));
      ptr.setAttribute('y1', p1.y.toFixed(2));
      ptr.setAttribute('x2', p2.x.toFixed(2));
      ptr.setAttribute('y2', p2.y.toFixed(2));
      if (valEl) valEl.textContent = formatVal(def, v, kOpts.id);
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

  // Draggable numeric readout pill (for OCT / SEMI / FINE / CRS)
  function createNumPill(id, label) {
    const def = defFor(id);
    const box = el('div', 'ac-num-pill');
    const lbl = el('div', 'ac-num-pill-lbl', label);
    const valEl = el('div', 'ac-num-pill-val', '0');
    box.appendChild(lbl);
    box.appendChild(valEl);

    function render() {
      const v = Math.round(Number(readParam(getPatch(), id)) || 0);
      valEl.textContent = (v > 0 ? '+' : '') + v;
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

  function drawGrid(ctx, w, h) {
    ctx.strokeStyle = 'rgba(201, 154, 91, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    for (let i = 1; i < 4; i++) {
      ctx.moveTo((w * i) / 4, 0);
      ctx.lineTo((w * i) / 4, h);
    }
    ctx.stroke();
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
    drawGrid(ctx, w, h);

    const on = !!p.on;
    const liveWtPos = evalLiveParamVal(oscKey + '.wtPos');
    const liveW1Amt = evalLiveParamVal(oscKey + '.warp1.amount');
    const liveW2Amt = evalLiveParamVal(oscKey + '.warp2.amount');
    ctx.beginPath();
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
      const x = (i / N) * w;
      const y = h * 0.5 - Math.max(-1, Math.min(1, s)) * (h * 0.39);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = on ? '#ffbe55' : 'rgba(184, 171, 150, 0.36)';
    ctx.lineWidth = 2.0;
    ctx.shadowColor = on ? 'rgba(245, 158, 11, 0.7)' : 'transparent';
    ctx.shadowBlur = on ? 6 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.lineTo(w, h * 0.5);
    ctx.lineTo(0, h * 0.5);
    ctx.closePath();
    ctx.fillStyle = on ? 'rgba(245, 158, 11, 0.10)' : 'rgba(184, 171, 150, 0.03)';
    ctx.fill();

    if (on && p.unison && p.unison.count > 1) {
      ctx.beginPath();
      const spread = (p.unison.detune || 0.2) * 0.08;
      for (let i = 0; i <= 64; i++) {
        const ph = i / 64 + spread;
        const s = evalWavetable(p.wavetable, liveWtPos || 0, ph);
        const x = (i / 64) * w;
        const y = h * 0.5 - s * (h * 0.36);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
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

  function drawFilterCanvas(cv, fltObj, isOn, modPrefix) {
    const g = setupCanvas(cv);
    const { ctx, w, h } = g;
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h);

    const baseCutoff = fltObj.cutoff || 2000;
    const cutoff = modPrefix ? evalLiveParamVal(modPrefix + '.cutoff') || baseCutoff : baseCutoff;
    const res = modPrefix
      ? evalLiveParamVal(modPrefix + '.res') != null
        ? evalLiveParamVal(modPrefix + '.res')
        : fltObj.res || 0.15
      : fltObj.res || 0.15;
    const fat = modPrefix
      ? evalLiveParamVal(modPrefix + '.fat') != null
        ? evalLiveParamVal(modPrefix + '.fat')
        : fltObj.fat || 0
      : fltObj.fat || 0;
    const type = fltObj.type || 'lp_12';

    const cxNorm = toConsoleNorm(LOG_FREQ_DEF, baseCutoff);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(cxNorm * w, 0);
    ctx.lineTo(cxNorm * w, h);
    ctx.stroke();
    ctx.setLineDash([]);
    if (Math.abs(cutoff - baseCutoff) > 0.5) {
      const liveX = toConsoleNorm(LOG_FREQ_DEF, cutoff) * w;
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.72)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(liveX, 0);
      ctx.lineTo(liveX, h);
      ctx.stroke();
    }

    ctx.beginPath();
    const N = 110;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const freq = 20 * Math.pow(1000, t);
      const mag = Math.max(0.02, Math.min(5.5, evalFilterMag(type, freq, cutoff, res, fat)));
      const db = 20 * Math.log10(mag);
      const yNorm = clamp01((db + 26) / 40);
      const x = t * w;
      const y = h - yNorm * (h - 6) - 3;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = isOn ? '#5eead4' : 'rgba(184, 171, 150, 0.35)';
    ctx.lineWidth = 1.75;
    ctx.shadowColor = isOn ? 'rgba(94, 234, 212, 0.5)' : 'transparent';
    ctx.shadowBlur = isOn ? 5 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = isOn ? 'rgba(94, 234, 212, 0.09)' : 'rgba(184, 171, 150, 0.04)';
    ctx.fill();
  }

  function drawEnvCanvas(cv, envIdx) {
    const p = getPatch();
    const env = p['env' + envIdx] || { attack: 2, hold: 0, decay: 1000, sustain: 1, release: 300 };
    const curve = p.analog && typeof p.analog.envCurve === 'number' ? p.analog.envCurve : 0.5;
    const g = setupCanvas(cv);
    const { ctx, w, h } = g;
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h);

    const aW = Math.max(0.04, Math.pow(clamp01(env.attack / 32000), 0.25) * 0.26);
    const hW = Math.pow(clamp01(env.hold / 32000), 0.25) * 0.14;
    const dW = Math.max(0.05, Math.pow(clamp01(env.decay / 32000), 0.25) * 0.26);
    const rW = Math.max(0.05, Math.pow(clamp01(env.release / 32000), 0.25) * 0.22);
    const sW = Math.max(0.10, 1 - aW - hW - dW - rW);

    const padX = 6;
    const padY = 6;
    const innerW = w - padX * 2;
    const innerH = h - padY * 2;
    const y0 = h - padY;
    const yTop = padY;
    const ySus = y0 - clamp01(env.sustain) * innerH;

    const x0 = padX;
    const xA = x0 + aW * innerW;
    const xH = xA + hW * innerW;
    const xD = xH + dW * innerW;
    const xS = xD + sW * innerW;
    const xR = Math.min(w - padX, xS + rW * innerW);

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    const steps = 20;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const rc = (1 - Math.exp(-3.4 * t)) / (1 - Math.exp(-3.4));
      const yNorm = t * (1 - curve) + rc * curve;
      ctx.lineTo(x0 + (xA - x0) * t, y0 - yNorm * innerH);
    }
    ctx.lineTo(xH, yTop);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const rc = Math.exp(-3.6 * t);
      const frac = (1 - t) * (1 - curve) + rc * curve;
      ctx.lineTo(xH + (xD - xH) * t, ySus + (yTop - ySus) * frac);
    }
    ctx.lineTo(xS, ySus);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const rc = Math.exp(-3.6 * t);
      const frac = (1 - t) * (1 - curve) + rc * curve;
      ctx.lineTo(xS + (xR - xS) * t, y0 + (ySus - y0) * frac);
    }

    ctx.strokeStyle = '#ffb84d';
    ctx.lineWidth = 1.85;
    ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
    ctx.shadowBlur = 5;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.lineTo(xR, y0);
    ctx.lineTo(x0, y0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.11)';
    ctx.fill();

    [[xA, yTop], [xH, yTop], [xD, ySus], [xS, ySus], [xR, y0]].forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe3ad';
      ctx.fill();
    });
  }

  function drawLfoCanvas(cv, lfoIdx) {
    const lfo = getPatch()['lfo' + lfoIdx] || { shape: 'sine', mode: 'trigger', phase: 0, smooth: 0 };
    const g = setupCanvas(cv);
    const { ctx, w, h } = g;
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h);

    const mode = lfo.mode || 'trigger';
    if (mode === 'lorenz' || mode === 'rossler' || mode === 'path') {
      ctx.beginPath();
      let x = 0.1;
      let y = 0.0;
      let z = 0.0;
      const pts = 220;
      for (let i = 0; i < pts; i++) {
        if (mode === 'lorenz') {
          const dx = 10 * (y - x);
          const dy = x * (28 - z) - y;
          const dz = x * y - (8 / 3) * z;
          x += dx * 0.008;
          y += dy * 0.008;
          z += dz * 0.008;
          const px = w * 0.5 + (x / 24) * (w * 0.42);
          const py = h - ((z / 50) * (h - 10) + 5);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        } else if (mode === 'rossler') {
          const dx = -y - z;
          const dy = x + 0.2 * y;
          const dz = 0.2 + z * (x - 5.7);
          x += dx * 0.035;
          y += dy * 0.035;
          z += dz * 0.035;
          const px = w * 0.5 + (x / 14) * (w * 0.4);
          const py = h * 0.5 + (y / 14) * (h * 0.42);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        } else {
          const t = (i / pts) * Math.PI * 2;
          const px = w * 0.5 + Math.sin(t * 2 + (lfo.phase || 0) * 0.0174) * (w * 0.4);
          const py = h * 0.5 + Math.sin(t * 3) * (h * 0.38);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 1.5;
      ctx.shadowColor = 'rgba(94, 234, 212, 0.5)';
      ctx.shadowBlur = 5;
      ctx.stroke();
      ctx.shadowBlur = 0;
      return;
    }

    const drawnSteps = [1.0, 0.65, 0.9, 0.4, 0.72, 0.2, 0.5, 0.0];
    const phaseOff = ((lfo.phase || 0) / 360) % 1;
    const sm = clamp01(lfo.smooth || 0);
    let prevY = 0.5;
    ctx.beginPath();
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
      const x = (i / N) * w;
      const y = h - 5 - prevY * (h - 10);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#ffb84d';
    ctx.lineWidth = 1.75;
    ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
    ctx.shadowBlur = 5;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const livePh = clamp01(liveMod.lfoPh[lfoIdx - 1] || 0);
    const rawOut = liveMod.lfoOut[lfoIdx - 1] || 0;
    const normOut = mode === 'envelope' ? clamp01(rawOut) : clamp01(0.5 + 0.5 * rawOut);
    const px = livePh * w;
    const py = h - 5 - normOut * (h - 10);
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(px, 2);
    ctx.lineTo(px, h - 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#d8fff9';
    ctx.shadowColor = 'rgba(94, 234, 212, 0.9)';
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawFxGraph(cv, slot, modPrefix) {
    const g = setupCanvas(cv);
    const { ctx, w, h } = g;
    ctx.clearRect(0, 0, w, h);
    drawGrid(ctx, w, h);
    const pr = slot.params || {};

    if (slot.type === 'distortion') {
      const drv = 1 + (pr.drive || 0.35) * 14;
      const bias = (pr.dcBias || 0) * 0.5;
      const mode = pr.mode || 'tube';
      ctx.beginPath();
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
        const px = (i / 100) * w;
        const py = h * 0.5 - Math.max(-1, Math.min(1, y)) * (h * 0.4);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#ff8c38';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      return;
    }

    if (slot.type === 'filter') {
      drawFilterCanvas(cv, pr, !pr.bypass, modPrefix);
      return;
    }

    if (slot.type === 'eq') {
      ctx.beginPath();
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        const freq = 20 * Math.pow(1000, t);
        const b1 = (pr.g1 || 0) * Math.exp(-Math.pow(Math.log2(freq / Math.max(20, pr.f1 || 200)), 2) * (1.5 + (pr.q1 || 1)));
        const b2 = (pr.g2 || 0) * Math.exp(-Math.pow(Math.log2(freq / Math.max(20, pr.f2 || 3000)), 2) * (1.5 + (pr.q2 || 1)));
        const db = Math.max(-24, Math.min(24, b1 + b2));
        const px = t * w;
        const py = h * 0.5 - (db / 26) * (h * 0.44);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#ffb84d';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      return;
    }

    if (slot.type === 'compressor') {
      const th = pr.threshold != null ? pr.threshold : -18;
      const ratio = Math.max(1, pr.ratio || 4);
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const inDb = -60 + i;
        const outDb = inDb <= th ? inDb : th + (inDb - th) / ratio;
        const px = ((inDb + 60) / 60) * w;
        const py = h - ((outDb + 60) / 60) * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      return;
    }

    if (slot.type === 'bode') {
      const hz = (pr.shift || 0) * Number(pr.range || 100);
      ctx.fillStyle = '#ffb84d';
      ctx.font = '600 13px "SF Mono", Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText((hz >= 0 ? '+' : '') + hz.toFixed(1) + ' Hz', w * 0.5, h * 0.46);
      ctx.fillStyle = '#5eead4';
      ctx.font = '600 9px "SF Mono", Menlo, monospace';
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
        ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
        ctx.fillRect(4, 10, w * 0.46, h - 20);
        ctx.fillStyle = 'rgba(94, 234, 212, 0.16)';
        ctx.fillRect(w * 0.52, 10, w * 0.44, h - 20);
        ctx.fillStyle = '#ffb84d';
        ctx.fillText('MID (L+R)', w * 0.27, h * 0.55);
        ctx.fillStyle = '#5eead4';
        ctx.fillText('SIDE (L-R)', w * 0.74, h * 0.55);
      } else if (slot.type === 'splitter_lh') {
        const x = toConsoleNorm(LOG_FREQ_DEF, pr.crossover || 210) * w;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fillRect(0, 6, x, h - 12);
        ctx.fillStyle = 'rgba(94, 234, 212, 0.14)';
        ctx.fillRect(x, 6, w - x, h - 12);
        ctx.strokeStyle = '#ffb84d';
        ctx.beginPath();
        ctx.moveTo(x, 4);
        ctx.lineTo(x, h - 4);
        ctx.stroke();
        ctx.fillStyle = '#ffb84d';
        ctx.fillText('LOWS', x * 0.5, h * 0.55);
        ctx.fillStyle = '#5eead4';
        ctx.fillText('HIGHS', x + (w - x) * 0.5, h * 0.55);
      } else {
        const x1 = toConsoleNorm(LOG_FREQ_DEF, pr.low || 210) * w;
        const x2 = Math.max(x1 + 10, toConsoleNorm(LOG_FREQ_DEF, pr.high || 1000) * w);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fillRect(0, 6, x1, h - 12);
        ctx.fillStyle = 'rgba(232, 111, 44, 0.14)';
        ctx.fillRect(x1, 6, x2 - x1, h - 12);
        ctx.fillStyle = 'rgba(94, 234, 212, 0.14)';
        ctx.fillRect(x2, 6, w - x2, h - 12);
        ctx.strokeStyle = '#ffb84d';
        ctx.beginPath();
        ctx.moveTo(x1, 4);
        ctx.lineTo(x1, h - 4);
        ctx.moveTo(x2, 4);
        ctx.lineTo(x2, h - 4);
        ctx.stroke();
        ctx.fillStyle = '#ffb84d';
        ctx.fillText('LOW', x1 * 0.5, h * 0.55);
        ctx.fillStyle = '#ffa366';
        ctx.fillText('MID', (x1 + x2) * 0.5, h * 0.55);
        ctx.fillStyle = '#5eead4';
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

  const btnCreature = el('button', 'mode-btn active');
  btnCreature.type = 'button';
  btnCreature.innerHTML = '<span class="mode-dot"></span>Creature';
  const btnConsole = el('button', 'mode-btn');
  btnConsole.type = 'button';
  btnConsole.innerHTML = '<span class="mode-dot"></span>Analog Console';
  modeToggle.appendChild(btnCreature);
  modeToggle.appendChild(btnConsole);
  document.body.appendChild(modeToggle);

  function setViewMode(mode) {
    const isCon = mode === 'console';
    if (!isCon) finishHostDrags();
    document.body.classList.toggle('console-mode', isCon);
    btnCreature.classList.toggle('active', !isCon);
    btnConsole.classList.toggle('active', isCon);
    if (isCon) {
      controller.awaken(true);
      syncControlsFromPatch();
      renderFxTab();
      renderMatrixTab();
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
    '<radialGradient id="acKnobGrad" cx="35%" cy="30%" r="70%">' +
    '<stop offset="0%" stop-color="#473f37"/>' +
    '<stop offset="55%" stop-color="#221e1a"/>' +
    '<stop offset="100%" stop-color="#0e0c0a"/>' +
    '</radialGradient>' +
    '</defs>';
  root.appendChild(defsSvg);

  root.appendChild(el('div', 'ac-wood-rail left'));
  const chassis = el('div', 'ac-chassis');
  root.appendChild(chassis);
  root.appendChild(el('div', 'ac-wood-rail right'));
  document.body.appendChild(root);

  // Header bar
  const header = el('header', 'ac-header');
  const brand = el('div', 'ac-brand');
  brand.appendChild(el('span', 'ac-brand-title', 'EVO'));
  brand.appendChild(el('span', 'ac-brand-sub', 'Analog II'));
  header.appendChild(brand);

  const tabBar = el('nav', 'ac-tabs');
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
    const b = el('button', 'ac-tab-btn' + (t.id === activeTab ? ' active' : ''), t.label);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (activeTab !== t.id) finishHostDrags();
      activeTab = t.id;
      Object.keys(tabButtons).forEach((k) => {
        tabButtons[k].classList.toggle('active', k === activeTab);
        tabPanes[k].classList.toggle('active', k === activeTab);
      });
      if (activeTab === 'fx') renderFxTab();
      if (activeTab === 'matrix') renderMatrixTab();
      scheduleRedrawCanvases();
    });
    tabButtons[t.id] = b;
    tabBar.appendChild(b);
  });
  header.appendChild(tabBar);

  const headerTools = el('div', 'ac-header-tools');
  const voicesPill = el('div', 'ac-readout-pill');
  voicesPill.innerHTML = '<span>VOX</span>0/16';
  const bpmPill = el('div', 'ac-readout-pill');
  bpmPill.innerHTML = '<span>BPM</span>120';

  const holdBtn = el('button', 'ac-btn', 'Hold C2');
  holdBtn.type = 'button';
  function syncConsoleHold(active) {
    holdBtn.classList.toggle('active', active);
    holdBtn.setAttribute('aria-pressed', String(active));
  }
  syncConsoleHold(controller.holdLatchEnabled);
  controller.onHoldChange(syncConsoleHold);
  holdBtn.addEventListener('click', () => controller.toggleHoldLatch());

  const undoBtn = el('button', 'ac-btn', 'Undo');
  undoBtn.type = 'button';
  undoBtn.addEventListener('click', () => { controller.undo(); });

  const initBtn = el('button', 'ac-btn', 'Init');
  initBtn.type = 'button';
  initBtn.title = 'Reset patch to starting sound';
  initBtn.addEventListener('click', () => { controller.submitSentence('init patch', { force: true }); });

  headerTools.appendChild(voicesPill);
  headerTools.appendChild(bpmPill);
  headerTools.appendChild(holdBtn);
  headerTools.appendChild(undoBtn);
  headerTools.appendChild(initBtn);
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

  // Tab 1, OSC
  function buildOscTab() {
    const pane = tabPanes.osc;
    const topRow = el('div', 'ac-osc-top');

    // 1. SUB Strip
    const subCard = el('div', 'ac-card');
    const subHead = el('div', 'ac-card-head');
    subHead.appendChild(createLedBtn('sub.on', (on) => { subCard.classList.toggle('dimmed', !on); }));
    subHead.appendChild(el('span', 'ac-card-title', 'SUB'));
    subCard.appendChild(subHead);
    const subBody = el('div', 'ac-card-body ac-strip-col');
    subBody.appendChild(createSelect('sub.shape', paramMap.get('sub.shape').enum));
    subBody.appendChild(createKnob({ id: 'sub.oct', label: 'OCT', size: 34 }));
    subBody.appendChild(createKnob({ id: 'sub.pan', label: 'PAN', size: 34 }));
    subBody.appendChild(createKnob({ id: 'sub.level', label: 'LVL', size: 36 }));
    const subRawBtn = createToggleBtn('sub.directOut', 'RAW OUT', 'mini');
    subRawBtn.title = 'Route Sub straight to output, bypassing filters';
    subBody.appendChild(subRawBtn);
    subCard.appendChild(subBody);
    subCard.classList.toggle('dimmed', !getPath(getPatch(), 'sub.on'));
    controlBindings.push({ id: 'sub.on.dim', sync: () => { subCard.classList.toggle('dimmed', !getPath(getPatch(), 'sub.on')); } });
    topRow.appendChild(subCard);

    // 2-4. OSC A, OSC B, OSC C Cards
    ['A', 'B', 'C'].forEach((letter) => {
      const m = 'osc' + letter;
      const card = el('div', 'ac-card');
      const head = el('div', 'ac-card-head');
      head.appendChild(createLedBtn(m + '.on', (on) => { card.classList.toggle('dimmed', !on); }));
      head.appendChild(el('span', 'ac-card-title', 'OSC ' + letter));
      const wtSel = createSelect(
        m + '.wavetable',
        schema.catalogs.wavetables.map((w) => ({ value: w.id, label: w.name })),
      );
      wtSel.style.flex = '1';
      wtSel.style.minWidth = '0';
      head.appendChild(wtSel);
      const rtSel = createSelect(m + '.route', paramMap.get(m + '.route').enum);
      rtSel.style.width = '54px';
      head.appendChild(rtSel);
      card.appendChild(head);

      const body = el('div', 'ac-card-body');
      const scopeWell = el('div', 'ac-scope-well ac-osc-scope');
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      body.appendChild(scopeWell);
      const oscDraw = () => { if (activeTab === 'osc') drawOscCanvas(cv, m); };
      liveOscDrawers[m] = oscDraw;
      canvasDrawers.push(oscDraw);

      const pitchRow = el('div', 'ac-pitch-row');
      pitchRow.appendChild(createNumPill(m + '.oct', 'OCT'));
      pitchRow.appendChild(createNumPill(m + '.semi', 'SEMI'));
      pitchRow.appendChild(createNumPill(m + '.fine', 'FINE'));
      pitchRow.appendChild(createNumPill(m + '.coarse', 'CRS'));
      body.appendChild(pitchRow);

      const knobRow = el('div', 'ac-osc-knob-grid');
      knobRow.appendChild(createKnob({ id: m + '.wtPos', label: 'WAVE', size: 26, compact: true }));
      knobRow.appendChild(createKnob({ id: m + '.unison.count', label: 'UNI', size: 26, compact: true }));
      knobRow.appendChild(createKnob({ id: m + '.unison.detune', label: 'DET', size: 26, compact: true }));
      knobRow.appendChild(createKnob({ id: m + '.unison.blend', label: 'MIX', size: 26, compact: true }));
      knobRow.appendChild(createKnob({ id: m + '.unison.width', label: 'WDT', size: 26, compact: true }));
      knobRow.appendChild(createKnob({ id: m + '.pan', label: 'PAN', size: 26, compact: true }));
      knobRow.appendChild(createKnob({ id: m + '.level', label: 'LVL', size: 26, compact: true }));
      body.appendChild(knobRow);

      const warpStrip = el('div', 'ac-warp-strip');
      [1, 2].forEach((wIdx) => {
        const wRow = el('div', 'ac-warp-row');
        wRow.appendChild(el('span', 'ac-warp-tag', 'W' + wIdx));
        wRow.appendChild(
          createSelect(
            m + '.warp' + wIdx + '.mode',
            schema.catalogs.warpModes.map((wm) => wm.id),
          ),
        );
        wRow.appendChild(createSelect(m + '.warp' + wIdx + '.source', paramMap.get(m + '.warp' + wIdx + '.source').enum));
        wRow.appendChild(createKnob({ id: m + '.warp' + wIdx + '.amount', size: 26, compact: true, color: '#e86f2c' }));
        warpStrip.appendChild(wRow);
      });
      body.appendChild(warpStrip);

      card.appendChild(body);
      card.classList.toggle('dimmed', !getPath(getPatch(), m + '.on'));
      controlBindings.push({ id: m + '.on.dim', sync: () => { card.classList.toggle('dimmed', !getPath(getPatch(), m + '.on')); } });
      topRow.appendChild(card);
    });

    // 5. NOISE Strip
    const noiseCard = el('div', 'ac-card');
    const noiseHead = el('div', 'ac-card-head');
    noiseHead.appendChild(createLedBtn('noise.on', (on) => { noiseCard.classList.toggle('dimmed', !on); }));
    noiseHead.appendChild(el('span', 'ac-card-title', 'NOISE'));
    noiseCard.appendChild(noiseHead);
    const noiseBody = el('div', 'ac-card-body ac-strip-col');
    noiseBody.appendChild(createSelect('noise.sample', schema.catalogs.noises.map((n) => n.id)));
    noiseBody.appendChild(createKnob({ id: 'noise.pitch', label: 'PITCH', size: 34 }));
    noiseBody.appendChild(createKnob({ id: 'noise.pan', label: 'PAN', size: 34 }));
    noiseBody.appendChild(createKnob({ id: 'noise.level', label: 'LVL', size: 36 }));
    const noiseBtns = el('div');
    noiseBtns.style.cssText = 'display:flex;gap:3px;';
    const noiseTrackBtn = createToggleBtn('noise.keyTrack', 'KEY', 'mini');
    noiseTrackBtn.title = 'Follow played MIDI note pitch';
    const noiseShotBtn = createToggleBtn('noise.oneShot', 'HIT', 'mini');
    noiseShotBtn.title = 'Single noise hit per note';
    noiseBtns.appendChild(noiseTrackBtn);
    noiseBtns.appendChild(noiseShotBtn);
    noiseBody.appendChild(noiseBtns);
    noiseCard.appendChild(noiseBody);
    noiseCard.classList.toggle('dimmed', !getPath(getPatch(), 'noise.on'));
    controlBindings.push({ id: 'noise.on.dim', sync: () => { noiseCard.classList.toggle('dimmed', !getPath(getPatch(), 'noise.on')); } });
    topRow.appendChild(noiseCard);

    // 6. FILTER 1 & 2 Dual-Tab Card
    const fltCard = el('div', 'ac-card');
    const fltHead = el('div', 'ac-card-head');
    const fltTabs = el('div', 'ac-flt-tabs');
    const fltBodies = {};
    const fltTabBtns = {};

    [1, 2].forEach((n) => {
      const tb = el('button', 'ac-flt-tab' + (n === activeFilter ? ' active' : ''));
      tb.type = 'button';
      tb.appendChild(createLedBtn('filter' + n + '.on', null, 'teal'));
      tb.appendChild(document.createTextNode('F' + n));
      tb.addEventListener('click', () => {
        activeFilter = n;
        [1, 2].forEach((k) => {
          fltTabBtns[k].classList.toggle('active', k === activeFilter);
          fltBodies[k].style.display = k === activeFilter ? 'flex' : 'none';
        });
        scheduleRedrawCanvases();
      });
      fltTabBtns[n] = tb;
      fltTabs.appendChild(tb);
    });
    fltHead.appendChild(fltTabs);

    const serParBtn = el('button', 'ac-btn mini', 'SER');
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
    fltHead.appendChild(serParBtn);
    fltCard.appendChild(fltHead);

    const builtFilterTypes =
      paramMap.get('filter1.type').builtValues || schema.catalogs.filterTypes.map((f) => f.id);
    [1, 2].forEach((n) => {
      const m = 'filter' + n;
      const body = el('div', 'ac-card-body');
      body.style.display = n === activeFilter ? 'flex' : 'none';
      const typeRow = el('div');
      typeRow.style.cssText = 'display:flex;gap:4px;align-items:center;';
      const tSel = createSelect(m + '.type', builtFilterTypes);
      tSel.style.flex = '1';
      typeRow.appendChild(tSel);
      const cleanBtn = createToggleBtn(m + '.driveClean', 'CLN', 'mini');
      cleanBtn.title = 'Clean filter drive';
      typeRow.appendChild(cleanBtn);
      body.appendChild(typeRow);

      const scopeWell = el('div', 'ac-scope-well ac-flt-scope');
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      body.appendChild(scopeWell);
      const fltDraw = () => {
        if (activeTab === 'osc' && activeFilter === n) {
          const flt = getPatch()[m];
          drawFilterCanvas(cv, flt, !!flt.on, m);
        }
      };
      liveFilterDrawers[n] = fltDraw;
      canvasDrawers.push(fltDraw);

      const kGrid = el('div', 'ac-flt-knobs');
      kGrid.appendChild(createKnob({ id: m + '.cutoff', label: 'CUT', size: 32, color: '#5eead4' }));
      kGrid.appendChild(createKnob({ id: m + '.res', label: 'RES', size: 32, color: '#5eead4' }));
      kGrid.appendChild(createKnob({ id: m + '.drive', label: 'DRV', size: 32, color: '#e86f2c' }));
      kGrid.appendChild(createKnob({ id: m + '.fat', label: 'BODY', size: 32, color: '#e86f2c' }));
      kGrid.appendChild(createKnob({ id: m + '.pan', label: 'PAN', size: 30 }));
      kGrid.appendChild(createKnob({ id: m + '.mix', label: 'MIX', size: 30 }));
      kGrid.appendChild(createKnob({ id: m + '.level', label: 'LVL', size: 30 }));
      body.appendChild(kGrid);

      fltBodies[n] = body;
      fltCard.appendChild(body);
    });
    topRow.appendChild(fltCard);
    pane.appendChild(topRow);

    // Middle row: 8 macros, ENV 1-4, LFO 1-10
    const midRow = el('div', 'ac-osc-mid');

    // 1. 8 Macros Card
    const macCard = el('div', 'ac-card');
    const macHead = el('div', 'ac-card-head');
    macHead.appendChild(el('span', 'ac-card-title', 'MACROS 1-8'));
    macCard.appendChild(macHead);
    const macBody = el('div', 'ac-card-body');
    const macGrid = el('div', 'ac-macro-grid');
    for (let i = 1; i <= 8; i++) {
      const mk = createKnob({ id: 'macro' + i + '.value', label: 'M' + i, size: 34, color: '#f59e0b' });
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
    macBody.appendChild(macGrid);
    macCard.appendChild(macBody);
    midRow.appendChild(macCard);

    // 2. ENV 1-4 Card
    const envCard = el('div', 'ac-card');
    const envHead = el('div', 'ac-card-head');
    envHead.appendChild(el('span', 'ac-card-title', 'ENV'));
    const envSubtabs = el('div', 'ac-subtabs');
    const envTabBtns = {};
    const envBodies = {};
    [1, 2, 3, 4].forEach((n) => {
      const b = el('button', 'ac-subtab' + (n === activeEnv ? ' active' : ''), 'E' + n);
      b.type = 'button';
      b.title = 'Click to view Envelope ' + n + ' \u00b7 Drag onto any knob to modulate';
      attachModSourceDrag(b, 'env' + n, () => {
        activeEnv = n;
        [1, 2, 3, 4].forEach((k) => {
          envTabBtns[k].classList.toggle('active', k === activeEnv);
          envBodies[k].style.display = k === activeEnv ? 'grid' : 'none';
        });
        scheduleRedrawCanvases();
      });
      envTabBtns[n] = b;
      envSubtabs.appendChild(b);
    });
    envHead.appendChild(envSubtabs);
    const envDragPill = el('button', 'ac-mod-drag-handle', 'ASSIGN');
    envDragPill.type = 'button';
    envDragPill.title = 'Drag active Envelope onto any knob (or click to assign)';
    attachModSourceDrag(envDragPill, () => 'env' + activeEnv, (e) => {
      toggleArmModSource(envDragPill, 'env' + activeEnv, e);
    });
    envHead.appendChild(envDragPill);
    envCard.appendChild(envHead);

    [1, 2, 3, 4].forEach((n) => {
      const m = 'env' + n;
      const body = el('div', 'ac-card-body ac-mod-body');
      body.style.display = n === activeEnv ? 'grid' : 'none';
      const scopeWell = el('div', 'ac-scope-well');
      scopeWell.style.cursor = 'crosshair';
      scopeWell.title = 'Drag to shape Attack, Decay, Sustain, Release';
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      body.appendChild(scopeWell);
      canvasDrawers.push(() => { if (activeTab === 'osc' && activeEnv === n) drawEnvCanvas(cv, n); });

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
          const v = fromConsoleNorm(defFor(m + '.attack'), clamp01(envDrag.a0 + dx));
          queueParamChange(m + '.attack', v, false);
        } else if (envDrag.zone === 'decay_sustain') {
          const vd = fromConsoleNorm(defFor(m + '.decay'), clamp01(envDrag.d0 + dx));
          const vs = clamp01(envDrag.s0 + dy);
          queueParamChange(m + '.decay', vd, false);
          queueParamChange(m + '.sustain', vs, false);
        } else {
          const vr = fromConsoleNorm(defFor(m + '.release'), clamp01(envDrag.r0 + dx));
          queueParamChange(m + '.release', vr, false);
        }
        syncControlsFromPatch();
      });
      function endEnvDrag(e) {
        if (!envDrag || envDrag.id !== e.pointerId) return;
        flushPendingWrites();
        const curEnv = getPatch()[m];
        const ops = [];
        if (envDrag.zone === 'attack') {
          ops.push({ op: 'set', target: m + '.attack', value: curEnv.attack });
        } else if (envDrag.zone === 'decay_sustain') {
          ops.push(
            { op: 'set', target: m + '.decay', value: curEnv.decay },
            { op: 'set', target: m + '.sustain', value: curEnv.sustain },
          );
        } else {
          ops.push({ op: 'set', target: m + '.release', value: curEnv.release });
        }
        controller.applyOps(ops, {
          beforeSnapshot: envDrag.beforeSnapshot,
          echo: false,
          rampMs: 18,
        });
        envDrag = null;
      }
      scopeWell.addEventListener('pointerup', endEnvDrag);
      scopeWell.addEventListener('pointercancel', endEnvDrag);

      const kRow = el('div', 'ac-knob-row');
      kRow.appendChild(createKnob({ id: m + '.attack', label: 'ATK', size: 32 }));
      kRow.appendChild(createKnob({ id: m + '.hold', label: 'HLD', size: 32 }));
      kRow.appendChild(createKnob({ id: m + '.decay', label: 'DEC', size: 32 }));
      kRow.appendChild(createKnob({ id: m + '.sustain', label: 'SUS', size: 32 }));
      kRow.appendChild(createKnob({ id: m + '.release', label: 'REL', size: 32 }));
      const optsCol = el('div');
      optsCol.style.cssText = 'display:flex;flex-direction:column;gap:3px;';
      optsCol.appendChild(createToggleBtn(m + '.bpm', 'BPM', 'mini'));
      optsCol.appendChild(createToggleBtn(m + '.invertLegato', 'RETRIG', 'mini'));
      kRow.appendChild(optsCol);
      body.appendChild(kRow);

      envBodies[n] = body;
      envCard.appendChild(body);
    });
    midRow.appendChild(envCard);

    // 3. LFO 1-10 Card
    const lfoCard = el('div', 'ac-card');
    const lfoHead = el('div', 'ac-card-head');
    const lfoTitle = el('span', 'ac-card-title', 'LFO');
    lfoTitle.style.cursor = 'grab';
    lfoTitle.title = 'Drag onto any knob to modulate with active LFO';
    attachModSourceDrag(lfoTitle, () => 'lfo' + activeLfo);
    lfoHead.appendChild(lfoTitle);
    const lfoSubtabs = el('div', 'ac-subtabs');
    const lfoTabBtns = {};
    const lfoBodies = {};
    for (let idx = 1; idx <= 10; idx++) {
      const b = el('button', 'ac-subtab' + (idx === activeLfo ? ' active' : ''), String(idx));
      b.type = 'button';
      b.title = 'Click to view LFO ' + idx + ' \u00b7 Drag onto any knob to modulate';
      attachModSourceDrag(b, 'lfo' + idx, () => {
        activeLfo = idx;
        for (let k = 1; k <= 10; k++) {
          lfoTabBtns[k].classList.toggle('active', k === activeLfo);
          lfoBodies[k].style.display = k === activeLfo ? 'grid' : 'none';
        }
        scheduleRedrawCanvases();
      });
      lfoTabBtns[idx] = b;
      lfoSubtabs.appendChild(b);
    }
    lfoHead.appendChild(lfoSubtabs);
    const lfoDragPill = el('button', 'ac-mod-drag-handle', 'ASSIGN');
    lfoDragPill.type = 'button';
    lfoDragPill.title = 'Drag active LFO onto any knob (or click to arm and click any knob)';
    attachModSourceDrag(lfoDragPill, () => 'lfo' + activeLfo, (e) => {
      toggleArmModSource(lfoDragPill, 'lfo' + activeLfo, e);
    });
    lfoHead.appendChild(lfoDragPill);
    lfoCard.appendChild(lfoHead);

    for (let idx = 1; idx <= 10; idx++) {
      const m = 'lfo' + idx;
      const body = el('div', 'ac-card-body ac-mod-body');
      body.style.display = idx === activeLfo ? 'grid' : 'none';

      const scopeWrap = el('div');
      scopeWrap.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) 92px;gap:5px;min-height:0;';
      const scopeWell = el('div', 'ac-scope-well');
      scopeWell.style.cursor = 'grab';
      scopeWell.title = 'Drag LFO ' + idx + ' directly onto any knob to modulate';
      attachModSourceDrag(scopeWell, 'lfo' + idx);
      const cv = document.createElement('canvas');
      scopeWell.appendChild(cv);
      scopeWrap.appendChild(scopeWell);
      const lfoDraw = () => { if (activeTab === 'osc' && activeLfo === idx) drawLfoCanvas(cv, idx); };
      liveLfoDrawers[idx] = lfoDraw;
      canvasDrawers.push(lfoDraw);

      const sideSel = el('div');
      sideSel.style.cssText = 'display:flex;flex-direction:column;gap:3px;justify-content:center;';
      sideSel.appendChild(createSelect(m + '.shape', paramMap.get(m + '.shape').enum));
      sideSel.appendChild(createSelect(m + '.mode', paramMap.get(m + '.mode').enum));
      const syncDivRow = el('div');
      syncDivRow.style.cssText = 'display:flex;gap:3px;align-items:center;';
      syncDivRow.appendChild(createToggleBtn(m + '.sync', 'BPM', 'mini'));
      const divSel = createSelect(m + '.division', paramMap.get(m + '.division').enum);
      divSel.style.flex = '1';
      syncDivRow.appendChild(divSel);
      sideSel.appendChild(syncDivRow);
      scopeWrap.appendChild(sideSel);
      body.appendChild(scopeWrap);

      const kRow = el('div', 'ac-knob-row');
      kRow.appendChild(createKnob({ id: m + '.rate', label: 'RATE', size: 30 }));
      kRow.appendChild(createKnob({ id: m + '.rise', label: 'FADE', size: 30 }));
      kRow.appendChild(createKnob({ id: m + '.delay', label: 'DLY', size: 30 }));
      kRow.appendChild(createKnob({ id: m + '.smooth', label: 'SMOOTH', size: 30 }));
      kRow.appendChild(createKnob({ id: m + '.phase', label: 'PHS', size: 30 }));
      body.appendChild(kRow);

      lfoBodies[idx] = body;
      lfoCard.appendChild(body);
    }
    midRow.appendChild(lfoCard);
    pane.appendChild(midRow);

    // Bottom row: analog, voice/arp/key, two-octave keyboard
    const footRow = el('div', 'ac-osc-footer');

    const anCard = el('div', 'ac-card ac-analog-strip');
    const anHead = el('div', 'ac-card-head');
    anHead.appendChild(el('span', 'ac-card-title', 'ANALOG STAGE'));
    anCard.appendChild(anHead);
    const anBody = el('div', 'ac-card-body ac-analog-grid');
    anBody.appendChild(createKnob({ id: 'analog.drift', label: 'DRIFT', size: 32, color: '#ff8c38' }));
    anBody.appendChild(createKnob({ id: 'analog.warmth', label: 'WARMTH', size: 32, color: '#ff8c38' }));
    anBody.appendChild(createKnob({ id: 'analog.envCurve', label: 'RC ENV', size: 32, color: '#ffb84d' }));
    anCard.appendChild(anBody);
    footRow.appendChild(anCard);

    const qCard = el('div', 'ac-card');
    const qHead = el('div', 'ac-card-head');
    qHead.appendChild(el('span', 'ac-card-title', 'VOICE / ARP / SCALE'));
    qCard.appendChild(qHead);
    const qBody = el('div', 'ac-card-body ac-quick-grid');

    const fVoice = el('div', 'ac-mini-field');
    fVoice.appendChild(el('label', '', 'VOX'));
    fVoice.appendChild(createSelect('voice.mode', paramMap.get('voice.mode').enum));
    qBody.appendChild(fVoice);

    const fPorta = el('div', 'ac-mini-field');
    fPorta.appendChild(el('label', '', 'GLD'));
    fPorta.appendChild(createKnob({ id: 'voice.porta.time', size: 28, compact: true }));
    fPorta.appendChild(createToggleBtn('arp.on', 'ARP', 'mini'));
    qBody.appendChild(fPorta);

    const fArp = el('div', 'ac-mini-field');
    fArp.appendChild(el('label', '', 'DIV'));
    fArp.appendChild(createSelect('arp.division', paramMap.get('arp.division').enum));
    qBody.appendChild(fArp);

    const fScale = el('div', 'ac-mini-field');
    const keySel = createSelect('kb.key', paramMap.get('kb.key').enum);
    keySel.style.width = '42px';
    const sclSel = createSelect('kb.scale', paramMap.get('kb.scale').enum);
    sclSel.style.flex = '1';
    fScale.appendChild(keySel);
    fScale.appendChild(sclSel);
    qBody.appendChild(fScale);

    qCard.appendChild(qBody);
    footRow.appendChild(qCard);

    // Two-octave keyboard
    const pianoCard = el('div', 'ac-card ac-piano-card');
    const pianoBar = el('div', 'ac-piano-bar');
    pianoBar.appendChild(el('span', 'ac-card-title', 'KEYBOARD'));
    const octControls = el('div');
    octControls.style.cssText = 'display:flex;align-items:center;gap:4px;';
    const octDown = el('button', 'ac-btn mini', 'OCT -');
    octDown.type = 'button';
    const octLabel = el('span', 'ac-readout-pill', 'C2 - C4');
    const octUp = el('button', 'ac-btn mini', 'OCT +');
    octUp.type = 'button';
    octControls.appendChild(octDown);
    octControls.appendChild(octLabel);
    octControls.appendChild(octUp);
    pianoBar.appendChild(octControls);
    pianoCard.appendChild(pianoBar);

    const keysWrap = el('div', 'ac-piano-keys');
    pianoCard.appendChild(keysWrap);

    let activePianoNote = null;
    let pianoPointerDown = false;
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

    function renderPianoKeys() {
      releaseActivePianoKey();
      keysWrap.innerHTML = '';
      keyEls.clear();
      const baseMidi = (pianoOctave + 1) * 12;
      octLabel.textContent = 'C' + pianoOctave + ' - C' + (pianoOctave + 2);

      whiteOffsets.forEach((off) => {
        const midi = baseMidi + off;
        const k = el('div', 'ac-key-white');
        if (off === 0) k.textContent = 'C' + pianoOctave;
        else if (off === 12) k.textContent = 'C' + (pianoOctave + 1);
        else if (off === 24) k.textContent = 'C' + (pianoOctave + 2);
        k.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          pianoPointerDown = true;
          pressPianoKey(midi, k);
        });
        k.addEventListener('pointerenter', () => {
          if (pianoPointerDown) pressPianoKey(midi, k);
        });
        keyEls.set(midi, k);
        keysWrap.appendChild(k);
      });

      const totalWhites = whiteOffsets.length;
      blackDefs.forEach((bd) => {
        const midi = baseMidi + bd.off;
        const k = el('div', 'ac-key-black');
        k.style.left = ((bd.pos / totalWhites) * 100).toFixed(2) + '%';
        k.style.width = ((0.64 / totalWhites) * 100).toFixed(2) + '%';
        k.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          pianoPointerDown = true;
          pressPianoKey(midi, k);
        });
        k.addEventListener('pointerenter', () => {
          if (pianoPointerDown) pressPianoKey(midi, k);
        });
        keyEls.set(midi, k);
        keysWrap.appendChild(k);
      });
    }

    window.addEventListener('pointerup', () => {
      if (pianoPointerDown) {
        pianoPointerDown = false;
        releaseActivePianoKey();
      }
    });
    octDown.addEventListener('click', () => { pianoOctave = Math.max(0, pianoOctave - 1); renderPianoKeys(); });
    octUp.addEventListener('click', () => { pianoOctave = Math.min(5, pianoOctave + 1); renderPianoKeys(); });
    renderPianoKeys();

    footRow.appendChild(pianoCard);
    pane.appendChild(footRow);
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

      const upBtn = el('button', 'ac-btn mini', '^');
      upBtn.type = 'button';
      upBtn.title = 'Move up';
      upBtn.addEventListener('click', (e) => { e.stopPropagation(); moveFxSlot(idx, -1); });
      const dnBtn = el('button', 'ac-btn mini', 'v');
      dnBtn.type = 'button';
      dnBtn.title = 'Move down';
      dnBtn.addEventListener('click', (e) => { e.stopPropagation(); moveFxSlot(idx, 1); });
      const rmBtn = el('button', 'ac-btn mini danger', 'x');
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
      const mvL = el('button', 'ac-btn mini', '<');
      mvL.type = 'button';
      mvL.addEventListener('click', () => { moveFxSlot(idx, -1); });
      const mvR = el('button', 'ac-btn mini', '>');
      mvR.type = 'button';
      mvR.addEventListener('click', () => { moveFxSlot(idx, 1); });
      const del = el('button', 'ac-btn mini danger', 'x');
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
      const rmBtn = el('button', 'ac-btn mini danger', 'x');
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
    anKnobs.appendChild(createKnob({ id: 'analog.drift', label: 'VCO DRIFT', size: 54, color: '#ff8c38' }));
    anKnobs.appendChild(createKnob({ id: 'analog.warmth', label: 'CONSOLE WARMTH', size: 54, color: '#f59e0b' }));
    anKnobs.appendChild(createKnob({ id: 'analog.envCurve', label: 'RC ENV CURVE', size: 54, color: '#ffb84d' }));
    anBody.appendChild(anKnobs);

    const anScopeWell = el('div', 'ac-scope-well');
    anScopeWell.style.height = '62px';
    const anCv = document.createElement('canvas');
    anScopeWell.appendChild(anCv);
    anBody.appendChild(anScopeWell);
    canvasDrawers.push(() => {
      if (activeTab !== 'global') return;
      const g = setupCanvas(anCv);
      const { ctx, w, h } = g;
      ctx.clearRect(0, 0, w, h);
      drawGrid(ctx, w, h);
      const an = getPatch().analog || { drift: 0.15, warmth: 0.25, envCurve: 0.5 };
      const drv = 1 + (an.warmth || 0) * 3.8;
      ctx.beginPath();
      for (let i = 0; i <= 100; i++) {
        const u = (i / 100) * 2 - 1;
        const y = Math.tanh(u * drv + 0.12 * (an.warmth || 0) * u * u) / Math.tanh(drv);
        const px = (i / 100) * w;
        const py = h * 0.5 - y * (h * 0.38);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#ff8c38';
      ctx.lineWidth = 2;
      ctx.stroke();

      if ((an.drift || 0) > 0.01) {
        ctx.beginPath();
        for (let i = 0; i <= 100; i++) {
          const u = (i / 100) * 2 - 1;
          const y = Math.sin(u * Math.PI) * 0.65 + (an.drift || 0) * 0.22 * Math.sin(u * 14);
          const px = (i / 100) * w;
          const py = h * 0.5 - y * (h * 0.34);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = 'rgba(94, 234, 212, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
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

  // Sentence bar docked at the bottom in Console mode
  const whisperDock = el('div', 'ac-whisper-dock');
  const wForm = el('form', 'ac-whisper-form');
  wForm.autocomplete = 'off';
  const wInput = el('input', 'ac-whisper-input');
  wInput.type = 'text';
  wInput.placeholder = "Whisper to EVO... e.g. 'add tube distortion, add formant filter, add delay, add bode shifter'";
  const wSend = el('button', 'ac-btn active', 'Morph');
  wSend.type = 'submit';
  wForm.appendChild(wInput);
  wForm.appendChild(wSend);

  const wEcho = el('div', 'ac-whisper-echo', 'Ready \u00b7 drag knobs, play keys, or speak to the console');
  const wApiBtn = el('button', 'ac-btn mini', 'LLM Bridge');
  wApiBtn.type = 'button';
  wApiBtn.addEventListener('click', () => { opts.onOpenApiModal?.(); });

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

  controller.onPatchChange((echoMsg) => {
    syncControlsFromPatch();
    if (activeTab === 'fx') renderFxTab();
    if (activeTab === 'matrix') renderMatrixTab();
    if (echoMsg) wEcho.textContent = echoMsg;
    scheduleRedrawCanvases();
  });

  controller.onEcho((msg) => {
    if (msg) wEcho.textContent = msg;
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
        const fltPrefix = 'filter' + activeFilter + '.';
        let redrawFlt = false;
        const redrawOsc = {};
        for (let i = 0; i < matrix.length; i++) {
          const r = matrix[i];
          if (!r || r.bypass || !r.target) continue;
          if (r.target.indexOf(fltPrefix) === 0) redrawFlt = true;
          else if (/^(osc[ABC])\.(wtPos|warp[12]\.amount)$/.test(r.target)) redrawOsc[r.target.slice(0, 4)] = true;
        }
        if (redrawFlt && liveFilterDrawers[activeFilter]) liveFilterDrawers[activeFilter]();
        Object.keys(redrawOsc).forEach((om) => { if (liveOscDrawers[om]) liveOscDrawers[om](); });
      }
    }

    if (now - lastSlowTick < 40) return;
    lastSlowTick = now;

    voicesPill.innerHTML = '<span>VOX</span>' + (f.voices || 0) + '/' + (getPath(getPatch(), 'voice.poly') || 16);
    bpmPill.innerHTML = '<span>BPM</span>' + Math.round(f.tempo || 120);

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
    if (isConsoleActive()) scheduleRedrawCanvases();
  });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (isConsoleActive()) scheduleRedrawCanvases();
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
