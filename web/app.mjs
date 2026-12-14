// Browser / WKWebView entry point for EVO. Wires DOM elements, Creature host, Analog Console,
// and the JUCE native bridge adapter onto `web/page-controller.mjs`.

import * as Juce from './juce.js';
import { createGeminiAdapter } from '../lang/tier2-gemini.mjs';
import CREATURES from '../creatures/list.mjs';
import { createCreatureHost, capRenderSize, startRenderLoop, selectableCreatures } from './creature-host.mjs';
import { createPageController } from './page-controller.mjs';
import { mountAnalogConsole } from './analog-console.js';

// The plugin sends saved JSON as base64. JUCE escapes every quote and backslash of a completion
// value one at a time, so a 375 KB session sent as plain JSON froze the window for minutes.
function fromBase64(value) {
  if (typeof value !== 'string' || !value) return value ?? null;
  const bin = atob(value);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function createJuceHostAdapter() {
  const registered = new Set(window.__JUCE__?.initialisationData?.__juce__functions ?? []);
  const bind = (name, fallback) => (registered.has(name) ? Juce.getNativeFunction(name) : fallback);

  // Capture once, before reading any state. A recalled project gets a new document.
  const revision = await bind('getRevision', async () => 0)();
  const isStandalone = window.__JUCE__?.initialisationData?.isStandalone?.[0] === true;
  const beginGesture = bind('beginHostGesture', null);
  const endGesture = bind('endHostGesture', null);
  const applyEditsNative = bind('applyEdits', async (writes) => (Array.isArray(writes) ? writes.length : 0));
  const getPatchNative = bind('getPatch', async () => null);
  const getSessionNative = bind('getSession', async () => null);
  const getHostParamsNative = bind('getHostParams', async () => null);
  const noteOnNative = bind('noteOn', async () => true);
  const noteOffNative = bind('noteOff', async () => true);
  const logNative = bind('log', null);

  const log = (msg) => {
    if (logNative) {
      try { logNative(String(msg)); } catch {}
    }
  };

  return {
    get isStandalone() { return isStandalone; },
    beginHostGesture: (index) => beginGesture?.(index, revision),
    endHostGesture: (index) => endGesture?.(index, revision),
    applyEdits: (writes, rack, patchJson, sessionJson) =>
      applyEditsNative(writes, rack, patchJson, sessionJson, revision),
    getPatch: async () => fromBase64(await getPatchNative()),
    getSession: async () => fromBase64(await getSessionNative()),
    getHostParams: () => getHostParamsNative(),
    noteOn: (note, velocity) => noteOnNative(note, velocity, revision),
    previewOn: registered.has('noteOn') ? (note, velocity) => noteOnNative(note, velocity, revision, true) : null,
    noteOff: (note) => noteOffNative(note, 0, revision),
    log,
    subscribeFeatures(handler) {
      if (window.__JUCE__?.backend) {
        return window.__JUCE__.backend.addEventListener('features', handler);
      }
      return null;
    },
  };
}

async function loadSchema() {
  const primary = await fetch(new URL('../params.json', import.meta.url));
  if (primary.ok) return primary.json();
  const fallback = await fetch(new URL('../lang/schema/params.json', import.meta.url));
  if (!fallback.ok) throw new Error(`Could not load params.json (${primary.status})`);
  return fallback.json();
}

async function boot() {
  const host = await createJuceHostAdapter();
  window.addEventListener('error', (e) => { host.log(`ERROR ${e.message} @${e.lineno}`); });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason && e.reason.stack ? e.reason.stack : e.reason;
    host.log(`REJECTION ${reason}`);
  });
  host.log('page module start');

  const creatureFactories = {};
  for (const name of CREATURES) {
    try {
      creatureFactories[name] = (await import(`../creatures/${name}/creature.js`)).default;
    } catch (e) {
      host.log(`creature ${name} did not load: ${e.message}`);
    }
  }

  const schema = await loadSchema();

  let savedGeminiKey = '';
  try { savedGeminiKey = localStorage.getItem('evo_gemini_key') || ''; } catch {}

  const controller = createPageController(schema, {
    host,
    creatures: CREATURES,
    createModelAdapter: createGeminiAdapter,
    initialGeminiKey: savedGeminiKey,
  });

  const awakenVeil = document.getElementById('awakenVeil');
  const whisperZone = document.getElementById('whisperZone');
  const flawHealBar = document.getElementById('flawHealBar');
  const promptForm = document.getElementById('promptForm');
  const promptInput = document.getElementById('promptInput');
  const intentEcho = document.getElementById('intentEcho');
  const pulseToggleBtn = document.getElementById('pulseToggleBtn');
  const pianoToggleBtn = document.getElementById('pianoToggleBtn');
  const presetSelect = document.getElementById('presetSelect');
  const creatureSelect = document.getElementById('creatureSelect');
  const openApiBtn = document.getElementById('openApiBtn');
  const apiModal = document.getElementById('apiModal');
  const geminiKeyInput = document.getElementById('geminiKeyInput');
  const closeApiBtn = document.getElementById('closeApiBtn');
  const undoCreatureBtn = document.getElementById('undoCreatureBtn');
  const resetCreatureBtn = document.getElementById('resetCreatureBtn');
  const zoneHudEl = document.getElementById('zoneHud');

  let canvas = document.getElementById('glCanvas');
  let whisperHideTimer = null;
  let echoHideTimer = null;

  function sizeCanvas(cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    if (document.body.classList.contains('console-mode')) {
      if (document.body.classList.contains('console-porthole-hidden')) {
        cv.width = 160;
        cv.height = 160;
        return;
      }
      const rect = cv.getBoundingClientRect();
      const side = Math.max(220, Math.round((rect.width || 248) * dpr));
      cv.width = side;
      cv.height = side;
      return;
    }
    const { width, height } = capRenderSize(window.innerWidth * dpr, window.innerHeight * dpr);
    cv.width = width;
    cv.height = height;
  }

  new MutationObserver(() => {
    sizeCanvas(canvas);
    requestAnimationFrame(() => { if (canvas) sizeCanvas(canvas); });
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', () => {
    if (canvas) sizeCanvas(canvas);
  });

  function summonWhisperBar(keepDurationMs) {
    whisperZone.classList.add('visible');
    if (whisperHideTimer) clearTimeout(whisperHideTimer);
    const wait = keepDurationMs || 3400;
    whisperHideTimer = setTimeout(() => {
      if (document.activeElement !== promptInput && !whisperZone.matches(':hover')) {
        whisperZone.classList.remove('visible');
      }
    }, wait);
  }

  function openApiModal() {
    geminiKeyInput.value = controller.geminiKey;
    apiModal.showModal();
  }

  controller.onEcho((msg) => {
    intentEcho.textContent = msg;
    intentEcho.classList.add('show');
    if (echoHideTimer) clearTimeout(echoHideTimer);
    echoHideTimer = setTimeout(() => {
      intentEcho.classList.remove('show');
    }, 3800);
  });

  controller.onAwake(() => {
    awakenVeil.classList.add('hidden');
    summonWhisperBar(4600);
  });

  controller.onZoneHud((txt) => {
    if (!zoneHudEl) return;
    if (txt) {
      zoneHudEl.textContent = txt;
      zoneHudEl.classList.add('show');
    } else {
      zoneHudEl.classList.remove('show');
    }
  });

  controller.onFlawsChange((flaws) => {
    if (!flawHealBar) return;
    flawHealBar.innerHTML = '';
    for (const chip of flaws.chips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'flaw-heal-chip';
      btn.textContent = chip.label;
      btn.addEventListener('click', () => {
        controller.submitSentence(chip.cmd, { force: true });
      });
      flawHealBar.appendChild(btn);
    }
  });

  const consoleUi = mountAnalogConsole(controller, { onOpenApiModal: openApiModal });

  await controller.restore();

  function onCanvasPointerDown(e) {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    controller.beginSculpt({
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      width: window.innerWidth,
      height: window.innerHeight,
      canvasRect: canvas.getBoundingClientRect(),
      zoneAt: (x, y) => creatureHost.zoneAt(x, y),
    });
  }

  function onCanvasPointerMove(e) {
    const move = controller.moveSculpt({
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      width: window.innerWidth,
      height: window.innerHeight,
      canvasRect: canvas.getBoundingClientRect(),
      zoneAt: (x, y) => creatureHost.zoneAt(x, y),
      consoleActive: consoleUi ? consoleUi.isConsoleActive() : false,
    });
    if (move.nearBottom) summonWhisperBar(2800);
  }

  function onCanvasPointerEnd(e) {
    controller.endSculpt({ pointerId: e.pointerId });
  }

  function bindCanvasEvents(cv) {
    cv.addEventListener('pointerdown', onCanvasPointerDown);
    cv.addEventListener('pointermove', onCanvasPointerMove);
    cv.addEventListener('pointerup', onCanvasPointerEnd);
    cv.addEventListener('pointercancel', (e) => { if (e.isPrimary) controller.cancelSculpt(); });
    cv.addEventListener('pointerleave', () => { controller.leaveCanvas(); });
  }

  function freshCanvas() {
    const fresh = document.createElement('canvas');
    fresh.id = 'glCanvas';
    fresh.setAttribute('aria-hidden', 'true');
    sizeCanvas(fresh);
    canvas.replaceWith(fresh);
    canvas = fresh;
    bindCanvasEvents(canvas);
    controller.cancelSculpt();
    return fresh;
  }

  const creatureHost = createCreatureHost({
    factories: creatureFactories,
    fallback: 'example',
    freshCanvas,
    onFailure(name, err) {
      const msg = err && err.message ? err.message : String(err);
      host.log(`creature ${name} failed: ${msg}`);
      controller.showEcho(`Creature "${name}" failed (${msg}); showing example for this session`);
      if (creatureSelect && creatureFactories.example) creatureSelect.value = 'example';
    },
  });

  if (presetSelect && Array.isArray(controller.factoryPresets)) {
    const initOpt = document.createElement('option');
    initOpt.value = '';
    initOpt.textContent = 'Preset: Init Patch';
    presetSelect.appendChild(initOpt);
    for (const cat of controller.factoryPresetCategories || []) {
      const group = document.createElement('optgroup');
      group.label = cat;
      for (const p of controller.factoryPresets) {
        if (p.category !== cat) continue;
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        group.appendChild(opt);
      }
      if (group.children.length) presetSelect.appendChild(group);
    }
    const syncPresetSelect = (state) => {
      const id = state ? state.id : controller.activePresetId;
      presetSelect.value = id || '';
    };
    controller.onPresetChange(syncPresetSelect);
    syncPresetSelect();
    presetSelect.addEventListener('change', () => {
      if (!presetSelect.value) controller.submitSentence('init patch', { force: true });
      else controller.loadPreset(presetSelect.value);
      presetSelect.blur();
      summonWhisperBar(2600);
    });
  }

  if (creatureSelect) {
    selectableCreatures(creatureFactories).forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = 'Creature: ' + name;
      creatureSelect.appendChild(opt);
    });
    creatureSelect.value = controller.selectedCreature;
    creatureSelect.addEventListener('change', () => {
      const chosen = creatureHost.choose(creatureSelect.value);
      controller.selectCreature(chosen);
    });
  }
  creatureHost.choose(controller.selectedCreature);
  if (creatureSelect && creatureHost.mounted) creatureSelect.value = creatureHost.mounted;

  // Inspect from the local Web Inspector without logging every frame.
  const timing = { frames: 0, slowFrames: 0, maxIntervalMs: 0, drawMs: 0, missedWindows: 0 };
  window.evoTiming = timing;
  let lastSample = 0;
  host.subscribeFeatures((f) => {
    if (lastSample && f.sampleRate > 0 && f.sampleEnd > lastSample)
      timing.missedWindows += Math.max(0, Math.round((f.sampleEnd - lastSample) * 60 / f.sampleRate) - 1);
    lastSample = f.sampleEnd;
    controller.receiveFeatures(f);
  });

  const QWERTY_MAP = {
    a: 48, w: 49, s: 50, e: 51, d: 52, f: 53, t: 54,
    g: 55, y: 56, h: 57, u: 58, j: 59, k: 60, o: 61, l: 62, p: 63,
  };
  const heldKeys = new Set();

  window.addEventListener('keydown', (e) => {
    if (apiModal.open) return;
    // Leave transport keys alone before awaken() can start an audition.
    if (e.code === 'Space' && !host.isStandalone) return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openApiModal();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      e.preventDefault();
      if (e.shiftKey) controller.redo();
      else controller.undo();
      return;
    }

    controller.awaken(e.code === 'Space');
    const inConsole = consoleUi?.isConsoleActive();
    if (inConsole && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;

    if (document.activeElement === promptInput || document.activeElement === creatureSelect || document.activeElement === presetSelect) {
      if (e.key === 'Escape') {
        document.activeElement.blur();
        whisperZone.classList.remove('visible');
      }
      return;
    }

    if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (!heldKeys.has('space_c2')) {
        heldKeys.add('space_c2');
        controller.triggerVoice('key_space_c2', 36 + (controller.octaveShift + 1) * 12, 0.88);
      }
      return;
    }

    if (inConsole) return;
    const k = e.key.toLowerCase();
    if (controller.qwertyPianoMode && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (k === 'z') {
        controller.shiftOctave(-1);
        return;
      }
      if (k === 'x') {
        controller.shiftOctave(1);
        return;
      }
      if (QWERTY_MAP[k]) {
        if (!heldKeys.has(k)) {
          heldKeys.add(k);
          controller.triggerVoice('key_' + k, QWERTY_MAP[k] + controller.octaveShift * 12, 0.85);
        }
        return;
      }
    }

    if (e.key.length === 1 && e.code !== 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      summonWhisperBar(6000);
      promptInput.focus();
    } else if (e.key === 'Enter' || e.key === '/') {
      e.preventDefault();
      summonWhisperBar(6000);
      promptInput.focus();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && heldKeys.has('space_c2')) {
      heldKeys.delete('space_c2');
      controller.releaseVoice('key_space_c2');
      return;
    }
    const k = e.key.toLowerCase();
    if (heldKeys.has(k)) {
      heldKeys.delete(k);
      controller.releaseVoice('key_' + k);
    }
  });

  promptInput.addEventListener('focus', () => {
    if (whisperHideTimer) clearTimeout(whisperHideTimer);
    whisperZone.classList.add('visible');
  });

  promptInput.addEventListener('blur', () => {
    summonWhisperBar(1800);
  });

  promptForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = promptInput.value.trim();
    if (!text) return;
    promptInput.value = '';
    promptInput.blur();
    controller.submitSentence(text);
    summonWhisperBar(2200);
  });

  document.querySelectorAll('.seed-pill[data-seed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const seed = btn.getAttribute('data-seed');
      controller.submitSentence(seed);
      summonWhisperBar(2400);
    });
  });

  function syncHoldButton() {
    const active = controller.holdLatchEnabled;
    pulseToggleBtn.textContent = active ? 'Hold C2: On' : 'Hold C2: Off';
    pulseToggleBtn.classList.toggle('active-toggle', active);
    pulseToggleBtn.setAttribute('aria-pressed', String(active));
  }

  controller.onHoldChange(syncHoldButton);
  syncHoldButton();
  pulseToggleBtn.addEventListener('click', () => controller.toggleHoldLatch());

  pianoToggleBtn.addEventListener('click', () => {
    const active = controller.togglePianoMode();
    pianoToggleBtn.textContent = active ? 'Keys: Piano (A-L)' : 'Keys: Prompt';
    pianoToggleBtn.classList.toggle('active-toggle', active);
    pianoToggleBtn.setAttribute('aria-pressed', String(active));
  });

  openApiBtn.addEventListener('click', openApiModal);

  if (undoCreatureBtn) {
    undoCreatureBtn.addEventListener('click', () => { controller.undo(); });
  }
  if (resetCreatureBtn) {
    resetCreatureBtn.addEventListener('click', () => {
      controller.submitSentence('start over', { force: true });
    });
  }

  closeApiBtn.addEventListener('click', () => {
    apiModal.close('cancel');
  });

  apiModal.addEventListener('close', () => {
    const action = apiModal.returnValue;
    apiModal.returnValue = '';
    if (action !== 'save') return;
    const nextKey = geminiKeyInput.value.trim();
    try {
      if (nextKey) localStorage.setItem('evo_gemini_key', nextKey);
      else localStorage.removeItem('evo_gemini_key');
    } catch {}
    controller.setGeminiKey(nextKey);
  });

  // Fallback light-dismiss for WKWebView builds without HTMLDialogElement.closedBy.
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e) => {
      const r = apiModal.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    apiModal.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    apiModal.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e)) apiModal.close(); });
  }

  let lastFrame = 0;
  document.addEventListener('visibilitychange', () => { lastFrame = 0; });
  window.addEventListener('blur', () => {
    controller.cancelSculpt();
    heldKeys.clear();
    controller.releaseAllVoices();
  });
  startRenderLoop((nowMs) => {
    const sig = controller.stepFrame(nowMs);
    if (!document.hidden) {
      const interval = lastFrame ? nowMs - lastFrame : 0;
      lastFrame = nowMs;
      timing.frames++;
      if (interval > 25) timing.slowFrames++;
      timing.maxIntervalMs = Math.max(timing.maxIntervalMs, interval);
      const start = performance.now();
      creatureHost.draw(sig);
      timing.drawMs = performance.now() - start;
    }
  }, (error) => host.log(`Frame failed: ${error?.stack ?? error}`));
}

boot();
