import { clamp, clamp01, easeRate, finite } from "../../web/glass-creature-core.mjs";
import { screenZoneAt } from "../../web/zones.mjs";

const TWO_PI = Math.PI * 2;
// Exact common-period phase wraps so every fractional multiplier in JS and GLSL is C-infinity continuous
// across wrap boundaries while keeping float32 GPU uniforms tightly bounded (<= 6283.19 rad).
const FLOW_WRAP = TWO_PI * 1000;
const SPIRAL_WRAP = TWO_PI * 10;
const BEAD_WRAP = TWO_PI * 1000;
const IDLE_WRAP = TWO_PI * 20;
const TREMBLE_WRAP = TWO_PI * 10;

function isRealWebGL2(gl) {
  return typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
}

export default function createCreature(canvas) {
  const gl = canvas.getContext("webgl2");
  const realGl = isRealWebGL2(gl);
  let engine = null;
  let disposed = false;

  if (realGl) {
    const glbUrl = new URL("./organism.glb", import.meta.url).href;
    import("./engine.bundle.js")
      .then(({ createAlive3DEngine }) => {
        if (!disposed) {
          engine = createAlive3DEngine(gl, canvas, glbUrl);
        }
      })
      .catch((err) => {
        console.warn("alive-3d: engine bundle failed to load", err);
      });
  }

  let initialized = false;
  const st = {
    awake: 0,
    sleepBreath: 0,
    chrome: 0.14,
    heat: 0,
    skin: 0,
    whiteHot: 0,
    branchDepth: 0,
    extraFlowers: 0,
    fieldGlow: 0,
    frostWarp: 0,
    eyeOpen: 0.54,
    breath: 0,
    wingSpan: 0,
    dyad: 0,
    splitAmt: 0,
    spiral: 0,
    spiralPh: 0,
    veinGlow: 0.18,
    droplets: 0,
    flinch: 0,
    throwAmt: 0,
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

  let heldPeak = 0;
  let flinchPos = 0;
  let flinchVel = 0;

  function stepState(signals) {
    const time = Math.max(0, finite(signals.time, 0));
    const dt = clamp(finite(signals.dt, 0), 0, 0.1);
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
    const cutoff = clamp01(finite(signals.cutoff, 1));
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

    const chromeTarget = clamp01(
      0.14 +
        resonance * 1.05 +
        squeeze * 0.65 +
        Math.max(0, edge - 0.30) * 0.55 +
        drive * 1.15 +
        warp * 0.65 +
        formant * 0.75 +
        width * 0.45 +
        spread * 0.65 +
        Math.max(0, level - 0.08) * 1.15 * awake +
        Math.min(0.28, Math.max(0, notes - 1) * 0.22) * awake
    );
    const heatTarget = drive ** 0.75;
    const frostWarpTarget = warp * awake;
    const frostTrigger = clamp01(clamp01((space - 0.40) / 0.42) + clamp01((warp - 0.25) / 0.35));
    const hotFrostSuppress = 1 - clamp01((heatTarget - 0.18) / 0.36) * frostTrigger;
    const branchDepthTarget =
      clamp(warp * 3.4 + formant * 2.8 + Math.max(0, edge - 0.58) * 2.2, 0, 4) * hotFrostSuppress * awake;
    const extraFlowersFor = (bd, ht) => {
      const coralMandala = clamp01((bd - 2.85) / 0.55) * (1 - clamp01((ht - 0.45) / 0.35));
      const chordCoralMandala = notes >= 3 ? clamp01((bd - 2.00) / 0.65) : 0;
      return 4 * Math.max(coralMandala, chordCoralMandala) * awake;
    };
    const dyadTarget = (notes >= 2 ? 1 : 0) * awake;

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
    const wingSpanTarget = clamp01(width * 0.75 + spread * 0.5);
    const dropletsTarget = space;

    const lfoAbs = lfoLead >= 0 ? clamp01(Math.abs(finite(lfo[lfoLead], 0))) : 0;
    const spiralTarget = clamp01(warp * 1.25 + lfoAbs * 0.45) * awake;
    const veinGlowTarget = clamp01(0.18 + (level * 2.2 + viscSound * 0.52 + drive * 0.75) * awake);

    const camTargetX = pointerInside ? (px * 2 - 1) * 0.34 : 0;
    const camTargetY = pointerInside ? (py * 2 - 1) * 0.24 : 0.05;

    const harmSound = clamp01(
      Math.min(1, level * 5 + 0.35) * (1 - mud * 0.95) * (1 - phase * 0.95) * (1 - strainRaw * 0.85)
    );
    const harmonyTarget = harmSound * awake + 0.65 * (1 - awake);

    if (initialized && dt <= 0) {
      return;
    }

    st.awake = awake;
    st.sleepBreath = (1 - awake) * (0.5 - 0.5 * Math.cos((time % 4.0) * (Math.PI * 0.5)));

    if (!initialized) {
      initialized = true;
      st.chrome = chromeTarget;
      st.heat = heatTarget;
      st.skin = heatTarget;
      st.frostWarp = frostWarpTarget;
      st.branchDepth = branchDepthTarget;
      st.extraFlowers = extraFlowersFor(st.branchDepth, st.heat);
      st.dyad = dyadTarget;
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
      st.whiteHot =
        clamp01((st.heat - 0.72) / 0.28) * clamp01(Math.max(0, level - 0.62) * 2.4) * awake;
      st.spinePos = lfoLead >= 0 ? clamp01(finite(lfoPhase[lfoLead], 0)) : 0;
      st.spineGlow = lfoLead >= 0 ? lfoAbs * awake : 0;
      heldPeak = peak;
    } else {
      const e08 = easeRate(0.08, step);
      const e10 = easeRate(0.10, step);
      const e12 = easeRate(0.12, step);
      const e14 = easeRate(0.14, step);

      st.chrome += (chromeTarget - st.chrome) * e12;
      st.heat += (heatTarget - st.heat) * e14;
      st.skin = st.heat;
      st.frostWarp += (frostWarpTarget - st.frostWarp) * e12;
      st.branchDepth += (branchDepthTarget - st.branchDepth) * e10;
      const extraFlowersTarget = extraFlowersFor(st.branchDepth, st.heat);
      st.extraFlowers += (extraFlowersTarget - st.extraFlowers) * e10;
      st.dyad += (dyadTarget - st.dyad) * e14;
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
      st.eyeOpen += (eyeTarget - st.eyeOpen) * e12;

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

      const whiteHotTarget =
        clamp01((st.heat - 0.72) / 0.28) *
        clamp01(Math.max(0, st.flinch) * 1.15 + Math.max(0, level - 0.62) * 2.4) *
        awake;
      const whRate = whiteHotTarget > st.whiteHot ? 0.28 : 0.08;
      st.whiteHot += (whiteHotTarget - st.whiteHot) * easeRate(whRate, step);

      const stiff = 1 - 0.55 * st.strain;
      st.flowPh = (st.flowPh + dt * (0.55 + 2.7 * st.viscosity) * (1 + 0.18 * st.breath) * stiff) % FLOW_WRAP;
      st.spiralPh = (st.spiralPh + dt * (1.2 + 4.4 * st.spiral)) % SPIRAL_WRAP;
      st.beadPh = (st.beadPh + dt * (0.28 + 0.90 * st.droplets) * (0.35 + 0.65 * awake)) % BEAD_WRAP;
      st.idlePh = (st.idlePh + dt * 0.50 * (1 - 0.65 * st.strain)) % IDLE_WRAP;
      st.tremblePh = (st.tremblePh + dt * 22.0) % TREMBLE_WRAP;
    }

    const heatSplit = clamp01((st.heat - 0.38) / 0.34) * (1 - st.whiteHot * 0.75);
    const spaceFrost = clamp01((st.droplets - 0.40) / 0.42);
    const hotWarpFrost = st.heat * clamp01((st.frostWarp - 0.35) / 0.45) * 0.95;
    st.fieldGlow = clamp01(spaceFrost + hotWarpFrost) * (0.45 + 0.55 * awake);
    st.splitAmt = clamp01(Math.max(st.dyad, heatSplit) + st.phaseSlouch * 0.85) * (1 - clamp01(st.extraFlowers * 0.75));
    st.throwAmt = clamp01(
      (0.62 * st.breath +
        0.44 * st.droplets * st.awake +
        0.24 * st.heat * clamp01((st.veinGlow - 0.18) * 2.2) +
        0.85 * Math.max(0, st.flinch) +
        0.40 * st.whiteHot) *
        (1 - clamp01((st.branchDepth - 1.8) / 1.4))
    );
  }

  return {
    draw(signals) {
      if (disposed) return;
      stepState(signals);
      if (engine) {
        engine.render(st);
      } else if (gl && !realGl) {
        gl.uniform1f(gl.getUniformLocation(null, "u_awake"), st.awake);
        gl.uniform1f(gl.getUniformLocation(null, "u_sleepBreath"), st.sleepBreath);
        gl.uniform1f(gl.getUniformLocation(null, "u_branchDepth"), st.branchDepth);
        gl.uniform1f(gl.getUniformLocation(null, "u_extraFlowers"), st.extraFlowers);
        gl.uniform1f(gl.getUniformLocation(null, "u_fieldGlow"), st.fieldGlow);
        gl.uniform1f(gl.getUniformLocation(null, "u_splitAmt"), st.splitAmt);
        gl.uniform1f(gl.getUniformLocation(null, "u_throwAmt"), st.throwAmt);
        gl.uniform1f(gl.getUniformLocation(null, "u_flowPh"), st.flowPh);
        gl.uniform1f(gl.getUniformLocation(null, "u_spiralPh"), st.spiralPh);
        gl.uniform1f(gl.getUniformLocation(null, "u_beadPh"), st.beadPh);
        gl.uniform1f(gl.getUniformLocation(null, "u_idlePh"), st.idlePh);
        gl.uniform1f(gl.getUniformLocation(null, "u_tremblePh"), st.tremblePh);
        gl.uniform1f(gl.getUniformLocation(null, "u_whiteHot"), st.whiteHot);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    },
    zoneAt: screenZoneAt,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (engine) {
        engine.dispose();
        engine = null;
      }
    },
  };
}
