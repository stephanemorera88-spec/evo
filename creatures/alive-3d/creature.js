import { clamp, clamp01, easeRate, finite } from "../../web/glass-creature-core.mjs";
import { screenZoneAt } from "../../web/zones.mjs";

const TWO_PI = Math.PI * 2;

function hotFraction(heat) {
  const t = clamp01((heat - 0.15) / 0.8);
  return t * t * (3 - 2 * t);
}

function isRealWebGL2(gl) {
  return typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
}

export default function createCreature(canvas) {
  const gl = canvas.getContext("webgl2");
  if (!gl) throw new Error("WebGL2 unavailable");
  const realGl = isRealWebGL2(gl);
  let engine = null;
  let disposed = false;

  let ready;
  let lostAt = null;
  let restoreError = null;
  let restoreTimer;

  async function loadEngine() {
    const { createAlive3DEngine } = await import("./engine.bundle.js");
    if (disposed || engine || gl.isContextLost()) return;
    const glbUrl = new URL("./organism.glb", import.meta.url).href;
    const current = createAlive3DEngine(gl, canvas, glbUrl);
    engine = current;
    try {
      await current.ready;
    } catch (error) {
      // Losing the context also aborts any pending model request.
      if (engine === current) throw error;
    }
  }

  function releaseEngine() {
    clearTimeout(restoreTimer);
    engine?.dispose();
    engine = null;
  }

  function onLost(event) {
    event.preventDefault();
    lostAt ??= performance.now();
    // Release render targets while they still belong to the old context.
    releaseEngine();
  }

  function onRestored() {
    lostAt = null;
    ready = loadEngine();
    // The host only watches the initial ready promise.
    const timer = setTimeout(() => { restoreError = new Error("Creature assets timed out"); }, 15000);
    restoreTimer = timer;
    ready.catch(error => { restoreError = error; }).finally(() => clearTimeout(timer));
  }

  if (realGl) {
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    ready = loadEngine();
  }

  const advance = createMotion();
  return {
    get ready() { return ready; },
    draw(signals) {
      if (disposed) return;
      if (restoreError) throw restoreError;
      const st = advance(signals);
      if (gl.isContextLost?.()) {
        // Allow a transient loss to recover. A permanent loss still gets
        // the host's fallback on a fresh canvas.
        lostAt ??= performance.now();
        if (!realGl || performance.now() - lostAt >= 2000) throw new Error("WebGL context lost");
        return;
      }
      if (engine) {
        engine.render(st);
      } else if (!realGl) {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    },
    zoneAt: screenZoneAt,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (realGl) {
        canvas.removeEventListener("webglcontextlost", onLost);
        canvas.removeEventListener("webglcontextrestored", onRestored);
      }
      releaseEngine();
    },
  };
}

// The renderer consumes this instance's state immediately. A replay can run the
// same motion without creating a WebGL context.
export function createMotion() {
  let initialized = false;
  const st = {
    aperture: 1, resonance: 0, warmth: 0, drift: 0, detune: 0,
    wobble: 0, filterPulse: 0, rate: 0, phase: 0, twist: 0,
    awake: 0,
    sleepBreath: 0,
    chrome: 0.14,
    heat: 0, cool: 1,
    whiteHot: 0,
    foldDepth: 0, relief: 0, reveal: 0,
    warpLight: 0, firstRing: 0, chord: 0,
    fieldGlow: 0,
    eyeOpen: 0.54,
    breath: 0,
    wingSpan: 0,
    roundness: 0, bend: 0, facets: 0,
    spiral: 0,
    spiralPh: 0,
    veinGlow: 0.18,
    droplets: 0,
    flinch: 0,
    curl: 0,
    beadPh: 0,
    heartbeat: 0.2,
    viscosity: 0.35,
    flowPh: 0,
    crystals: 0.32,
    camRotX: 0,
    camRotY: 0.05,
    idlePh: 0,
    mudFog: 0,
    phaseSlouch: 0,
    tremblePh: 0,
    strain: 0,
    harmony: 0.65,
    spinePos: 0,
    spineGlow: 0,
  };

  let cutoffCentre = 1;
  let exposure = 0;
  let heldPeak = 0;
  let curlAge = 1;
  let curlStrength = 0;
  let flinchPos = 0;
  let flinchVel = 0;

  return function advance(signals) {
    // Bound malformed timestamps before multiplying by angular frequencies.
    const time = clamp(finite(signals.time, 0), 0, Number.MAX_SAFE_INTEGER);
    const dt = clamp(finite(signals.dt, 0), 0, 0.1);
    if (initialized && dt === 0) return st;
    const step = dt * 60;

    const awake = clamp01(finite(signals.awake, 0));
    const level = clamp01(finite(signals.level, 0));
    const peak = clamp01(finite(signals.peak, 0));
    const bands = signals.bands || [0, 0, 0, 0, 0, 0];
    const b0 = clamp01(finite(bands[0], 0));
    const b1 = clamp01(finite(bands[1], 0));
    const b2 = clamp01(finite(bands[2], 0));
    const b3 = clamp01(finite(bands[3], 0));
    const b4 = clamp01(finite(bands[4], 0));
    const b5 = clamp01(finite(bands[5], 0));
    const bandSum = b0 + b1 + b2 + b3 + b4 + b5;

    const brightness = clamp01(finite(signals.brightness, 0));
    const width = clamp01(finite(signals.width, 0));
    const notes = clamp(Math.round(finite(signals.notes, 0)), 0, 64);
    const env = signals.env || [0, 0, 0, 0];
    const env0 = clamp01(finite(env[0], 0));
    const lfo = signals.lfo || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const lfoPhase = signals.lfoPhase || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const leadRaw = finite(signals.lfoLead, -1);
    const lfoLead = Number.isInteger(leadRaw) && leadRaw >= 0 && leadRaw < 10 ? leadRaw : -1;

    const drive = clamp01(finite(signals.drive, 0));
    const cutoff = clamp01(Math.min(finite(signals.cutoff, 1), finite(signals.rackCutoff, 1)));
    const resonance = clamp01(finite(signals.resonance, 0));
    const warp = clamp01(finite(signals.warp, 0));
    const space = clamp01(finite(signals.space, 0));
    const squeeze = clamp01(finite(signals.squeeze, 0));
    const edge = clamp01(finite(signals.edge, 0));
    const formant = clamp01(finite(signals.formant, 0));
    const spread = clamp01(finite(signals.spread, 0));

    const px = finite(signals.pointerX, -1);
    const py = finite(signals.pointerY, -1);
    const pointerInside = px >= 0 && px <= 1 && py >= 0 && py <= 1;

    const mud = clamp01(finite(signals.mud, 0));
    const phase = clamp01(finite(signals.phase, 0));
    const strainRaw = clamp01(finite(signals.strain, 0));

    const response = initialized ? easeRate(0.14, step) : 1;
    const follow = (key, value) => { st[key] += (clamp01(finite(value, 0)) - st[key]) * response; };
    // Both routes publish the effective cutoff. The rack depth and lead
    // index alone cannot identify a Filter 1 sweep or its polarity.
    const cutoffDelta = cutoff - st.aperture;
    st.aperture = cutoff;
    cutoffCentre += (cutoff - cutoffCentre) * (initialized ? easeRate(0.035, step) : 1);
    st.filterPulse = awake * clamp(4 * (cutoff - cutoffCentre), -1, 1);
    // A held control keeps the glass open when a second control releases.
    const travel = clamp01(Math.max(
      warp, formant, resonance, (notes - 1) / 3, (brightness - 0.05) / 0.80,
      width, spread / 0.80, space / 0.30, (1 - cutoff) / 0.92, 2 * Math.abs(st.filterPulse)
    ));
    exposure += (travel - exposure) * response;
    st.reveal = exposure * exposure * (3 - 2 * exposure);
    const midWarp = clamp01(1 - 4 * Math.abs(warp - 0.5));
    follow("warpLight", awake * midWarp * midWarp * (3 - 2 * midWarp));
    follow("firstRing", notes === 2 ? awake : 0);
    follow("resonance", resonance);
    follow("warmth", signals.warmth);
    follow("drift", signals.drift);
    follow("detune", signals.detune);
    st.wobble = clamp01(finite(signals.wobble, 0));
    follow("rate", signals.lfoRate);
    st.phase = clamp01(finite(lfoPhase[0], 0));

    const chromeTarget = clamp01(0.14 + squeeze * 0.65 + Math.max(0, edge - 0.18) * 0.65 + formant * 0.65);
    const heatTarget = drive ** 0.75;
    // Blend targets before easing so automating drive cannot snap the geometry.
    const hot = hotFraction(heatTarget);
    const blend = (cool, molten) => cool * (1 - hot) + molten * hot;
    const chordTarget = clamp01((notes - 1) * 0.25) * awake;
    const hotFolds = clamp01(0.14 + 0.72 * warp + 0.46 * formant
      + 0.22 * Math.max(0, edge - 0.32) + 0.25 * chordTarget + 0.12 * clamp01(level * 3.5));
    const foldDepthTarget = awake * blend(clamp01(1.35 * warp + 0.78 * formant), hotFolds);
    follow("facets", awake * (1.75 * brightness + 0.68 * formant));
    follow("roundness", awake * (b0 + b1) * 5.0);
    st.bend = awake * (0.65 * st.drift + 0.35 * st.detune);

    const heartSound = clamp01(Math.max(0.14 + 0.05 * Math.sin(time * 1.8), (b0 + b1) * 4.2));
    const heartDormant = 0.20 + 0.10 * Math.sin(time * 1.4);
    const heartbeatTarget = heartSound * awake + heartDormant * (1 - awake);

    const viscSound = clamp01(((b2 + b3) / (bandSum + 1e-6)) * 1.4 + formant * 0.3);
    const viscDormant = 0.35 + 0.08 * Math.cos(time * 0.9);
    const viscosityTarget = viscSound * awake + viscDormant * (1 - awake);

    const crysSound = clamp01(brightness * 2.6 + edge * 0.25);
    const crysDormant = 0.32 + 0.06 * Math.sin(time * 1.1);
    const crystalsTarget = crysSound * awake + crysDormant * (1 - awake);

    const breathTarget = clamp01(env0 * level * 3.5);
    const wingSpanTarget = clamp01(width * 0.75 + spread * blend(1.25, 0.5));
    const dropletsTarget = blend(clamp01(space / 0.30), space);

    const lfoAbs = lfoLead >= 0 ? clamp01(Math.abs(finite(lfo[lfoLead], 0))) : 0;
    const spiralTarget = awake * blend(
      clamp01(1.35 * warp + 0.55 * formant),
      clamp01(warp * 0.90 + heatTarget * 0.78 + lfoAbs * 0.25)
    );
    const veinGlowTarget = clamp01(0.18 + (level * 2.2 + viscSound * 0.52 + drive * 0.75) * awake);

    const camTargetX = pointerInside ? (px * 2 - 1) * 0.34 : 0;
    const camTargetY = pointerInside ? (py * 2 - 1) * 0.24 : 0.05;

    const harmSound = clamp01(
      Math.min(1, level * 5 + 0.35) * (1 - mud * 0.95) * (1 - phase * 0.95) * (1 - strainRaw * 0.85)
    );
    const harmonyTarget = harmSound * awake + 0.65 * (1 - awake);

    st.awake = awake;
    st.sleepBreath = (1 - awake) * (0.5 - 0.5 * Math.cos((time % 4.0) * (Math.PI * 0.5)));

    if (!initialized) {
      initialized = true;
      st.chrome = chromeTarget;
      st.heat = heatTarget;
      st.relief = awake * hotFolds;
      st.foldDepth = foldDepthTarget;
      st.chord = chordTarget;
      st.heartbeat = heartbeatTarget;
      st.viscosity = viscosityTarget;
      st.crystals = crystalsTarget;
      st.breath = breathTarget;
      st.wingSpan = wingSpanTarget;
      st.droplets = dropletsTarget;
      st.spiral = spiralTarget;
      st.veinGlow = veinGlowTarget;
      st.camRotX = camTargetX;
      st.camRotY = camTargetY;
      st.mudFog = mud;
      st.phaseSlouch = phase;
      st.strain = strainRaw;
      st.harmony = harmonyTarget;
      st.eyeOpen = clamp01(0.54 + (0.22 * cutoff + 0.24 * st.breath + 0.14 * st.heartbeat) * awake);
      st.whiteHot = clamp01((st.heat - 0.65) / 0.35) * clamp01(level * 2.6 + st.heartbeat * 0.45) * awake;
      st.spinePos = lfoLead >= 0 ? clamp01(finite(lfoPhase[lfoLead], 0)) : 0;
      st.spineGlow = lfoLead >= 0 ? lfoAbs * awake : 0;
      heldPeak = peak;
    } else {
      const e08 = easeRate(0.08, step);
      const e10 = easeRate(0.10, step);
      const e12 = easeRate(0.12, step);
      const e14 = response;

      st.chrome += (chromeTarget - st.chrome) * e12;
      st.heat += (heatTarget - st.heat) * e14;
      st.relief += (awake * hotFolds - st.relief) * e10;
      st.foldDepth += (foldDepthTarget - st.foldDepth) * e10;
      st.chord += (chordTarget - st.chord) * e14;
      st.heartbeat += (heartbeatTarget - st.heartbeat) * e14;
      st.viscosity += (viscosityTarget - st.viscosity) * e14;
      st.crystals += (crystalsTarget - st.crystals) * e14;
      st.wingSpan += (wingSpanTarget - st.wingSpan) * e14;
      st.droplets += (dropletsTarget - st.droplets) * e14;
      st.spiral += (spiralTarget - st.spiral) * e14;
      st.mudFog += (mud - st.mudFog) * e14;
      st.phaseSlouch += (phase - st.phaseSlouch) * e14;
      st.strain += (strainRaw - st.strain) * e14;
      st.harmony += (harmonyTarget - st.harmony) * e14;

      const breathRate = breathTarget > st.breath ? 0.5 : 0.06;
      st.breath += (breathTarget - st.breath) * easeRate(breathRate, step);

      const eyeTarget = clamp01(0.54 + (0.22 * cutoff + 0.24 * st.breath + 0.14 * st.heartbeat) * awake);
      // Pass the cutoff change through now. Keep breath and heartbeat eased.
      st.eyeOpen = clamp01(st.eyeOpen + 0.22 * cutoffDelta * awake);
      st.eyeOpen += (eyeTarget - st.eyeOpen) * e12;

      const whiteHotTarget = clamp01((st.heat - 0.65) / 0.35) * clamp01(level * 2.6 + st.heartbeat * 0.45) * awake;
      const whRate = whiteHotTarget > st.whiteHot ? 0.22 : 0.08;
      st.whiteHot += (whiteHotTarget - st.whiteHot) * easeRate(whRate, step);

      const vgRate = veinGlowTarget > st.veinGlow ? 0.18 : 0.07;
      st.veinGlow += (veinGlowTarget - st.veinGlow) * easeRate(vgRate, step);

      st.camRotX += (camTargetX - st.camRotX) * e08;
      st.camRotY += (camTargetY - st.camRotY) * e08;

      if (lfoLead < 0) {
        st.spinePos = 0;
        st.spineGlow = 0;
      } else {
        const targetPh = clamp01(finite(lfoPhase[lfoLead], 0));
        let delta = targetPh - st.spinePos;
        if (delta < -0.5) {
          delta += 1.0;
          st.spinePos = (st.spinePos + delta * easeRate(0.35, step)) % 1.0;
        } else if (delta < 0) {
          st.spinePos = targetPh;
        } else {
          st.spinePos = (st.spinePos + delta * easeRate(0.35, step)) % 1.0;
        }
        st.spineGlow += (lfoAbs * awake - st.spineGlow) * e14;
      }

      const onset = peak - 2 * heldPeak - 0.04;
      // Only a pronounced attack gets a brief pair of liquid tips.
      curlAge = Math.min(0.85, curlAge + dt);
      if (onset > 0.30 && curlAge >= 0.85) {
        curlStrength = clamp01((onset - 0.30) * 5);
        curlAge = 0;
      }
      const t = clamp01(curlAge / 0.48);
      st.curl = t < 1 ? awake * curlStrength * Math.sin(Math.PI * Math.sqrt(t)) ** 2 : 0;
      if (onset > 0) {
        flinchVel = clamp(flinchVel + onset * 34, -30, 30);
      }
      if (peak > heldPeak) {
        heldPeak = peak;
      } else {
        heldPeak += (0 - heldPeak) * easeRate(0.02, step);
      }

      const substeps = Math.max(1, Math.ceil(dt * 240));
      const h = dt / substeps;
      for (let i = 0; i < substeps; i++) {
        const acc = -420 * flinchPos - 19 * flinchVel;
        flinchVel = clamp(flinchVel + acc * h, -30, 30);
        flinchPos = clamp(flinchPos + flinchVel * h, -1.5, 1.5);
      }
      if (Math.abs(flinchPos) < 1e-5 && Math.abs(flinchVel) < 1e-5) {
        flinchPos = 0;
        flinchVel = 0;
      }
      st.flinch = flinchPos;

      const stiff = 1 - 0.55 * st.strain;
      const activity = 1 - awake * (1 - clamp01(level * blend(24, 48)));
      const spiralActivity = activity * blend(st.spiral, 1);
      st.flowPh = (st.flowPh + dt * activity * (0.55 + 2.7 * st.viscosity) * (1 + 0.18 * st.breath) * stiff) % (TWO_PI * 1000);
      st.twist = (st.twist + dt * activity * (1.2 + 4.4 * st.spiral) * st.spiral * 0.5) % TWO_PI;
      st.spiralPh = (st.spiralPh + dt * spiralActivity * (1.2 + 4.4 * st.spiral)) % (TWO_PI * 5);
      const orbit = st.droplets + (1 - st.droplets) * (1 - st.reveal) * activity;
      st.beadPh = (st.beadPh + dt * blend(orbit, activity) * (0.28 + 0.90 * st.droplets) * (0.35 + 0.65 * awake)) % (TWO_PI * 1000);
      st.idlePh = (st.idlePh + dt * 0.50 * (1 - 0.65 * st.strain)) % (TWO_PI * 20);
      st.tremblePh = (st.tremblePh + dt * 22.0) % (TWO_PI * 10);
    }

    st.cool = 1 - hotFraction(st.heat);
    st.fieldGlow = 0.16 * st.droplets * awake;
    return st;
  };
}
