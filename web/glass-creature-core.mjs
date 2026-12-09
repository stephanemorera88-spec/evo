import { screenZoneAt } from "./zones.mjs";

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const clamp01 = (x) => clamp(x, 0, 1);
export const finite = (x, fallback) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
export const easeRate = (r, step) => 1 - (1 - r) ** step;

export const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const CORE_UNIFORM_NAMES = Object.freeze([
  "u_texReady",
  "u_res",
  "u_time",
  "u_camRot",
  "u_heartbeat",
  "u_viscosity",
  "u_crystals",
  "u_wingSpan",
  "u_droplets",
  "u_mudFog",
  "u_phaseSlouch",
  "u_strain",
  "u_harmony",
  "u_awake",
  "u_breath",
  "u_spinePulse",
  "u_skin",
]);

export function buildGlassFragmentShader({ uniformDecls, sourceHelpers }) {
  return `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;

${uniformDecls.trim()}
uniform float u_texReady;

uniform vec2  u_res;
uniform float u_time;
uniform vec2  u_camRot;
uniform float u_heartbeat;
uniform float u_viscosity;
uniform float u_crystals;
uniform float u_wingSpan;
uniform float u_droplets;
uniform float u_mudFog;
uniform float u_phaseSlouch;
uniform float u_strain;
uniform float u_harmony;
uniform float u_awake;
uniform float u_breath;
uniform vec2  u_spinePulse;
uniform float u_skin;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise2D(p);
    p = m * p * 2.04;
    a *= 0.5;
  }
  return v;
}

float voronoiCrack(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md = 8.0;
  vec2 mr = vec2(0.0);
  vec2 mg = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(hash21(n + g), hash21(n + g + 17.3));
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = vec2(hash21(n + g), hash21(n + g + 17.3));
      vec2 r = g + o - f;
      if (dot(mr - r, mr - r) > 0.0001) {
        md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
      }
    }
  }
  return 1.0 - smoothstep(0.0, 0.038, md);
}

${sourceHelpers.trim()}

// Clamped sample returning black outside [0..1] so stretched edges never smear border texels.
vec3 sampleSculpture(vec2 uv, SourceSampleCtx srcCtx) {
  if (uv.x <= 0.002 || uv.x >= 0.998 || uv.y <= 0.002 || uv.y >= 0.998) {
    return vec3(0.0);
  }
  return sampleSculptureRaw(uv, srcCtx);
}

vec3 sampleAnatomy(vec2 uv, SourceSampleCtx srcCtx) {
  if (uv.x <= 0.002 || uv.x >= 0.998 || uv.y <= 0.002 || uv.y >= 0.998) {
    return vec3(0.0);
  }
  return sampleAnatomyRaw(uv, srcCtx);
}

void main() {
  float imgAspect = 16.0 / 9.0;
  float viewAspect = u_res.x / max(1.0, u_res.y);

  vec2 pScreen = (gl_FragCoord.xy / u_res) * 2.0 - 1.0;
  vec2 p = pScreen;
  if (viewAspect > imgAspect) {
    p.x *= viewAspect / imgAspect;
  } else {
    p.y *= imgAspect / viewAspect;
  }

  p *= 1.06 * sourceZoomFactor();

  if (u_texReady < 0.5) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec2 q = p;

  float floatBreath = 0.014 * sin(u_time * 0.95) * (1.0 - 0.7 * u_strain);
  q.y -= floatBreath;

  vec2 tilt = u_camRot * 0.22 + vec2(0.018 * sin(u_time * 0.41), 0.012 * cos(u_time * 0.33));
  float persp = 1.0 + (q.x * tilt.x + q.y * tilt.y) * 0.22;
  q /= persp;

  // Positive Y offset samples higher in the texture so the body sags downward under phase cancellation.
  float slouchArch = u_phaseSlouch * 0.19 * (1.15 - q.x * q.x * 0.55);
  q.y += slouchArch;
  q.y += sin(u_time * 22.0 + q.x * 9.0) * u_phaseSlouch * 0.0045;

  float wingFactor = 1.0 + (u_wingSpan - 0.42) * 0.24 * smoothstep(0.08, 0.85, abs(q.x));
  q.x /= wingFactor;

  vec2 baseUv = vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5);
  float breathScale = 0.035 * u_breath;
  baseUv -= (baseUv - vec2(0.5)) * breathScale;

  SourceSampleCtx srcCtx = prepareSource(baseUv);

  // Anatomy channels: R = depth, G = amber core, B = crystal mask.
  vec3 anat0 = sampleAnatomy(baseUv, srcCtx);
  float depth0   = anat0.r;
  float amber0   = anat0.g;
  float crystal0 = anat0.b;
  float fluid0   = clamp(depth0 * 1.35 - crystal0 * 0.85, 0.0, 1.0);

  vec2 heartCenter = vec2(0.36, 0.52);
  vec2 toHeart = baseUv - heartCenter;
  float heartFalloff = exp(-dot(toHeart, toHeart) * 11.0);
  float beatAmp = (u_heartbeat - 0.18) * 0.068 * (1.0 - 0.75 * u_strain);
  vec2 uv = baseUv - toHeart * beatAmp * (0.45 + 0.85 * amber0) * heartFalloff;
  float breathVolume = 0.022 * u_breath * fluid0;
  uv -= (baseUv - vec2(0.5)) * breathVolume;

  // In top-left UV space, shifting sample UV down-left extrudes spires up-right on screen.
  vec2 crystalGrowthDir = normalize(vec2(-0.34, 0.94));
  float spirePush = (u_crystals - 0.28) * 0.058 * crystal0;
  uv += crystalGrowthDir * spirePush;

  vec2 parallaxDir = vec2(tilt.x, -tilt.y) * 0.052;
  float layerDepth = 0.0;
  const float numLayers = 10.0;
  float stepSize = 1.0 / numLayers;
  vec2 deltaUv = parallaxDir / numLayers;
  vec2 currUv = uv + parallaxDir * 0.5;
  float currMap = sampleAnatomy(currUv, srcCtx).r;

  for (int i = 0; i < 10; i++) {
    if (layerDepth >= currMap) break;
    currUv -= deltaUv;
    currMap = sampleAnatomy(currUv, srcCtx).r;
    layerDepth += stepSize;
  }
  vec2 prevUv = currUv + deltaUv;
  float afterD = currMap - layerDepth;
  float beforeD = sampleAnatomy(prevUv, srcCtx).r - layerDepth + stepSize;
  float weight = clamp(afterD / (afterD - beforeD + 1e-5), 0.0, 1.0);
  vec2 pomUv = mix(currUv, prevUv, weight);

  vec3 anat = sampleAnatomy(pomUv, srcCtx);
  float depth   = anat.r;
  float amber   = anat.g;
  float crystal = anat.b;
  float liquidMobility = clamp(depth * 1.4, 0.0, 1.0) * pow(1.0 - crystal, 2.2) * (1.0 - 0.8 * u_strain) * (1.0 + 0.18 * u_breath);

  float tFlow = u_time * (0.45 + 0.55 * u_viscosity);
  vec2 flowVec = vec2(
    noise2D(pomUv * 11.0 + vec2(tFlow, -tFlow * 0.6)) - 0.5,
    noise2D(pomUv * 11.0 - vec2(tFlow * 0.7, tFlow * 0.9) + 31.4) - 0.5
  );
  vec2 liquidUv = pomUv + flowVec * (0.0038 + 0.0065 * u_viscosity) * liquidMobility;
  vec2 skinCoord = pomUv * vec2(190.0, 107.0);
  vec2 skinGrain = vec2(
    noise2D(skinCoord) - 0.5,
    noise2D(skinCoord + vec2(19.7, 47.3)) - 0.5
  );
  float skinMask = u_skin * smoothstep(0.04, 0.22, depth);
  liquidUv += skinGrain * (0.0055 * skinMask);

  vec2 dispOffset = (normalize(pomUv - 0.5 + 1e-4) * (0.0012 * u_crystals * crystal + 0.0007 * liquidMobility))
                  + vec2(0.0085 * u_phaseSlouch, 0.0);

  float colR = sampleSculpture(liquidUv + dispOffset, srcCtx).r;
  vec3  colCenter = sampleSculpture(liquidUv, srcCtx);
  float colB = sampleSculpture(liquidUv - dispOffset, srcCtx).b;
  vec3 col = vec3(colR, colCenter.g, colB);

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += sourceSeamGlow(luma, srcCtx);

  vec2 texel = SOURCE_TEXEL * 1.6;
  float lR = dot(sampleSculpture(liquidUv + vec2(texel.x, 0.0), srcCtx), vec3(0.333));
  float lL = dot(sampleSculpture(liquidUv - vec2(texel.x, 0.0), srcCtx), vec3(0.333));
  float lU = dot(sampleSculpture(liquidUv - vec2(0.0, texel.y), srcCtx), vec3(0.333));
  float lD = dot(sampleSculpture(liquidUv + vec2(0.0, texel.y), srcCtx), vec3(0.333));
  vec3 surfNorm = normalize(vec3((lL - lR) * 3.2 + flowVec.x * 0.8 * liquidMobility + skinGrain.x * 2.6 * skinMask,
                                 (lD - lU) * 3.2 + flowVec.y * 0.8 * liquidMobility + skinGrain.y * 2.6 * skinMask,
                                 1.0));

  vec3 lightDir = normalize(vec3(
    0.48 * sin(u_time * 0.62) + tilt.x * 1.8,
    0.52 * cos(u_time * 0.47) - tilt.y * 1.8,
    0.72
  ));
  vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float specGlint = pow(max(0.0, dot(surfNorm, halfVec)), 36.0) * smoothstep(0.06, 0.45, luma);

  col += vec3(0.72, 0.94, 1.00) * specGlint * (0.28 + 0.65 * u_viscosity) * liquidMobility;
  col += vec3(0.92, 0.72, 1.00) * pow(specGlint, 1.4) * (0.45 + 1.35 * u_crystals) * crystal;
  float skinSpec = pow(max(0.0, dot(surfNorm, halfVec)), 96.0) * smoothstep(0.04, 0.35, luma);
  col += (vec3(0.95, 0.88, 0.78) + col * 0.6) * skinSpec * skinMask * 1.85;

  vec3 localGlow = (
    sampleSculpture(liquidUv + vec2( 0.014,  0.000), srcCtx) +
    sampleSculpture(liquidUv + vec2(-0.014,  0.000), srcCtx) +
    sampleSculpture(liquidUv + vec2( 0.000,  0.018), srcCtx) +
    sampleSculpture(liquidUv + vec2( 0.000, -0.018), srcCtx)
  ) * 0.25;

  float heartGlowBoost = max(0.0, u_heartbeat - 0.15) * 1.55 * (1.0 - 0.65 * u_phaseSlouch);
  col += localGlow * vec3(1.15, 0.56, 0.12) * amber * heartGlowBoost;

  float cyanZone = clamp(1.0 - amber - crystal, 0.0, 1.0) * smoothstep(0.05, 0.4, depth);
  col += col * vec3(0.05, 0.52, 0.62) * cyanZone * max(0.0, u_viscosity - 0.30) * 1.1;

  float crystalBoost = max(0.0, u_crystals - 0.22) * 1.65;
  col += localGlow * vec3(0.76, 0.34, 1.15) * crystal * crystalBoost;

  float tipMask = crystal * smoothstep(0.68, 0.96, luma);
  if (tipMask > 0.01 && u_crystals > 0.32) {
    float flare = tipMask * (u_crystals - 0.25) * (0.75 + 0.25 * sin(u_time * 9.0 + pomUv.x * 30.0));
    col += vec3(0.96, 0.84, 1.00) * flare * 0.95;
  }

  // Spine curve runs from base (0.35, 0.76) through the heart-core bow to crown (0.58, 0.20) in top-left UV.
  vec2 spineRel = pomUv - vec2(0.35, 0.76);
  float spineS = dot(spineRel, vec2(0.6276, -1.5280));
  float spineS01 = clamp(spineS, 0.0, 1.0);
  float spinePerp = dot(spineRel, vec2(0.9250, 0.3799)) + 0.22 * spineS01 * (1.0 - spineS01);
  float spineAlong = spineS - u_spinePulse.x;
  float spineBand = exp(-(spineAlong * spineAlong * 68.0 + spinePerp * spinePerp * 38.0)) * smoothstep(0.08, 0.32, depth);
  col += (vec3(0.55, 0.88, 1.00) + localGlow * 0.65) * spineBand * u_spinePulse.y * 0.85;

  if (u_phaseSlouch > 0.02) {
    float gray = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(gray * 0.78), u_phaseSlouch * 0.48 * amber);
  }

  if (u_strain > 0.04 && depth > 0.12) {
    float crack = voronoiCrack(liquidUv * vec2(26.0, 15.0));
    float crackMask = crack * smoothstep(0.12, 0.38, depth) * u_strain;
    col = mix(col, vec3(0.92, 0.96, 1.00), crackMask * 0.78);
  }

  float orbitSpan = 0.72 + 0.32 * u_droplets + 0.18 * u_wingSpan;
  for (int j = 0; j < 14; j++) {
    float fj = float(j);
    float seed1 = hash21(vec2(fj, 3.7));
    float seed2 = hash21(vec2(fj, 9.1));
    float ang = fj * 0.4488 + u_time * (0.055 + 0.045 * seed1);

    vec2 dCenter = vec2(
      cos(ang) * orbitSpan * (0.78 + 0.34 * seed2),
      sin(ang * 1.35 + fj * 1.9) * (0.36 + 0.26 * seed1) - slouchArch * 0.5
    );
    float rad = 0.010 + 0.018 * seed1 * seed1;
    vec2 dp = (q - dCenter) / rad;
    float r2 = dot(dp, dp);

    if (r2 < 1.0) {
      float dz = sqrt(1.0 - r2);
      vec3 dn = vec3(dp.x, dp.y, dz);
      float dFresnel = pow(1.0 - dz, 3.6);
      vec2 refrUv = liquidUv - dp * rad * 2.4;
      vec3 behind = sampleSculpture(clamp(refrUv, 0.01, 0.99), srcCtx) * 1.35 + vec3(0.03, 0.05, 0.08);
      float dSpec1 = pow(max(0.0, dot(dn, normalize(vec3(-0.38, 0.62, 0.68)))), 52.0);
      float dSpec2 = pow(max(0.0, dot(dn, normalize(vec3( 0.45, -0.55, 0.70)))), 18.0);
      vec3 dropCol = behind * (1.0 - dFresnel * 0.5)
                   + vec3(0.82, 0.94, 1.00) * dFresnel * 0.95
                   + vec3(1.00, 0.98, 1.00) * dSpec1 * 1.9
                   + vec3(1.00, 0.68, 0.32) * dSpec2 * 0.55;
      float edgeAA = smoothstep(1.0, 0.82, r2);
      float dofAlpha = (0.55 + 0.42 * seed2) * edgeAA;
      col = mix(col, dropCol, dofAlpha);
    }
  }

  if (u_harmony > 0.45) {
    float hAmt = (u_harmony - 0.45) / 0.55;
    col += localGlow * vec3(0.22, 0.18, 0.28) * hAmt * smoothstep(0.05, 0.55, depth);
  }

  if (u_mudFog > 0.01) {
    vec2 fogCoord = q * vec2(1.8, 2.6) + vec2(u_time * 0.11, -u_time * 0.05);
    float smoke1 = fbm(fogCoord);
    float smoke2 = fbm(fogCoord * 2.1 - vec2(u_time * 0.16, 0.0));
    float billow = smoke1 * 0.65 + smoke2 * 0.35;

    float floorPool = smoothstep(0.22, -0.78, q.y + (billow - 0.5) * 0.34);
    float horizPool = smoothstep(1.38, 0.25, abs(q.x));
    float fogDensity = clamp(u_mudFog * floorPool * horizPool * (0.55 + 0.95 * billow) * 1.45, 0.0, 0.92);

    float underGray = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(col, vec3(underGray * 0.55), fogDensity * 0.65);
    vec3 murkySmoke = mix(vec3(0.11, 0.12, 0.14), vec3(0.26, 0.28, 0.31), billow);
    col = mix(col, murkySmoke, fogDensity * 0.82);
  }

  col += sourcePostLight(luma);
  col *= mix(AWAKE_GAIN_RANGE.x, AWAKE_GAIN_RANGE.y, u_awake);

  col = col / (1.0 + max(vec3(0.0), col - 0.85) * 0.42);
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
}

const TRAIT_KEYS = Object.freeze([
  "coreHeartbeat",
  "fluidViscosity",
  "crystalSpikes",
  "wingSpan",
  "dropletOrbit",
  "mudFog",
  "phaseSlouch",
  "brittleStrain",
  "harmonyState",
  "skin",
]);

export function createGlassCreatureCore(canvas, { shader, strainScale = 1.0, setupSource }) {
  const gl = canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance" });
  const target = {
    coreHeartbeat: 0.22,
    fluidViscosity: 0.38,
    crystalSpikes: 0.30,
    wingSpan: 0.45,
    dropletOrbit: 0.32,
    mudFog: 0.0,
    phaseSlouch: 0.0,
    brittleStrain: 0.0,
    harmonyState: 0.72,
    skin: 0.0,
  };
  const smooth = { ...target };
  const tilt = { x: 0.0, y: 0.06 };
  const spine = { pos: 0.0, glow: 0.0 };
  let breath = 0.0;
  let prevLead = -1;
  let prevRawPhase = -1;

  let disposed = false;
  let glProg = null;
  let vs = null;
  let fs = null;
  let quadBuf = null;
  let source = null;
  const uniforms = {};

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  }

  if (gl) {
    const fragSrc = buildGlassFragmentShader(shader);
    vs = compileShader(gl.VERTEX_SHADER, VERT_SRC);
    fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
    glProg = gl.createProgram();
    gl.attachShader(glProg, vs);
    gl.attachShader(glProg, fs);
    gl.linkProgram(glProg);
    gl.useProgram(glProg);

    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(glProg, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const allNames = [...shader.uniformNames, ...CORE_UNIFORM_NAMES];
    for (let i = 0; i < allNames.length; i++) {
      uniforms[allNames[i]] = gl.getUniformLocation(glProg, allNames[i]);
    }

    source = setupSource(gl, uniforms);
  }

  function draw(signals) {
    if (disposed || !gl || !glProg) return;

    const dt = clamp(finite(signals.dt, 0), 0, 0.1);
    const step = dt * 60;
    const t = Math.max(0, finite(signals.time, 0));
    const awake = clamp01(finite(signals.awake, 0));
    const rest = 1 - awake;
    const lfoPhArr = signals.lfoPhase;
    const lfoOutArr = signals.lfo;
    const lead = Number.isInteger(signals.lfoLead) && lfoPhArr && signals.lfoLead >= 0 && signals.lfoLead < lfoPhArr.length
      ? signals.lfoLead
      : -1;

    if (source && typeof source.step === "function") {
      source.step(signals, { dt, step, awake, lead });
    }

    const b = signals.bands;
    const b0 = b ? clamp01(finite(b[0], 0)) : 0;
    const b1 = b ? clamp01(finite(b[1], 0)) : 0;
    const b2 = b ? clamp01(finite(b[2], 0)) : 0;
    const b3 = b ? clamp01(finite(b[3], 0)) : 0;
    const b4 = b ? clamp01(finite(b[4], 0)) : 0;
    const b5 = b ? clamp01(finite(b[5], 0)) : 0;
    const tot = b0 + b1 + b2 + b3 + b4 + b5 + 1e-6;
    const idleBreath = 0.14 + 0.05 * Math.sin(t * 1.8);

    // Below full awake the heartbeat, liquid, crystals and harmony blend toward the dormant breath.
    target.coreHeartbeat = clamp01(Math.max(idleBreath, (b0 + b1) * 4.2)) * awake + (0.20 + 0.10 * Math.sin(t * 1.4)) * rest;
    target.fluidViscosity = clamp01(((b2 + b3) / tot) * 1.4 + clamp01(finite(signals.formant, 0)) * 0.3) * awake + (0.35 + 0.08 * Math.cos(t * 0.9)) * rest;
    target.crystalSpikes = clamp01(clamp01(finite(signals.brightness, 0)) * 2.6 + clamp01(finite(signals.edge, 0)) * 0.25) * awake + (0.32 + 0.06 * Math.sin(t * 1.1)) * rest;
    target.wingSpan = clamp01(clamp01(finite(signals.width, 0)) * 0.75 + clamp01(finite(signals.spread, 0)) * 0.5);
    target.dropletOrbit = clamp01(finite(signals.space, 0));
    target.mudFog = clamp01(finite(signals.mud, 0));
    target.phaseSlouch = clamp01(finite(signals.phase, 0));
    target.brittleStrain = clamp01(finite(signals.strain, 0)) * strainScale;
    const level = clamp01(finite(signals.level, 0));
    const activeSignal = Math.min(1, level * 5 + 0.35);
    target.harmonyState = clamp01(
      activeSignal * (1 - target.mudFog * 0.95) * (1 - target.phaseSlouch * 0.95) * (1 - target.brittleStrain * 0.85)
    ) * awake + 0.65 * rest;
    target.skin = clamp01(finite(signals.drive, 0)) ** 0.75;

    if (dt > 0) {
      const traitAlpha = easeRate(0.14, step);
      for (let i = 0; i < TRAIT_KEYS.length; i++) {
        const k = TRAIT_KEYS[i];
        smooth[k] += (target[k] - smooth[k]) * traitAlpha;
      }

      // level is one short audio block and swings several times over between frames, so on a pluck the
      // target is high for a single frame: rise fast enough to catch it, fall slowly enough to hold through the swings.
      const env0 = signals.env ? clamp01(finite(signals.env[0], 0)) : 0;
      const breathTarget = clamp01(env0 * level * 3.5);
      breath += (breathTarget - breath) * easeRate(breathTarget > breath ? 0.5 : 0.06, step);

      const px = finite(signals.pointerX, -1);
      const py = finite(signals.pointerY, -1);
      const hover = px >= 0 && px <= 1 && py >= 0 && py <= 1;
      const tiltAlpha = easeRate(0.08, step);
      tilt.x += ((hover ? (px * 2 - 1) * 0.28 : 0.0) - tilt.x) * tiltAlpha;
      tilt.y += ((hover ? (py * 2 - 1) * 0.22 : 0.06) - tilt.y) * tiltAlpha;
    }

    if (lead < 0) {
      spine.pos = 0.0;
      spine.glow = 0.0;
      prevLead = -1;
      prevRawPhase = -1;
    } else {
      const phase = clamp01(finite(lfoPhArr[lead], 0));
      const absLfo = lfoOutArr && lead < lfoOutArr.length ? clamp01(Math.abs(finite(lfoOutArr[lead], 0))) : 0;
      if (dt > 0) {
        // The pulse trails the phase, so a phase drop under half a cycle is a note retrigger (jump at once)
        // and one above half a cycle is a 1->0 wrap (ease forward across the wrap, never backward).
        const rawDrop = prevLead === lead && prevRawPhase >= 0 ? prevRawPhase - phase : 0;
        if (rawDrop > 0 && rawDrop < 0.5) {
          spine.pos = phase;
        } else {
          let phaseDelta = phase - spine.pos;
          if (phaseDelta < -0.5) phaseDelta += 1.0;
          spine.pos = phaseDelta < 0 ? phase : (spine.pos + phaseDelta * easeRate(0.35, step)) % 1.0;
        }
        const glowTarget = absLfo * awake;
        spine.glow += (glowTarget - spine.glow) * easeRate(0.14, step);
      }
      prevLead = lead;
      prevRawPhase = phase;
    }

    const w = Math.max(1, Math.round(finite(canvas.width, 800)));
    const h = Math.max(1, Math.round(finite(canvas.height, 500)));
    gl.viewport(0, 0, w, h);
    gl.useProgram(glProg);

    const texReady = source ? source.bind(gl, uniforms) : 0.0;

    gl.uniform1f(uniforms.u_texReady, texReady);
    gl.uniform2f(uniforms.u_res, w, h);
    gl.uniform1f(uniforms.u_time, t);
    gl.uniform2f(uniforms.u_camRot, tilt.x, tilt.y);
    gl.uniform1f(uniforms.u_heartbeat, smooth.coreHeartbeat);
    gl.uniform1f(uniforms.u_viscosity, smooth.fluidViscosity);
    gl.uniform1f(uniforms.u_crystals, smooth.crystalSpikes);
    gl.uniform1f(uniforms.u_wingSpan, smooth.wingSpan);
    gl.uniform1f(uniforms.u_droplets, smooth.dropletOrbit);
    gl.uniform1f(uniforms.u_mudFog, smooth.mudFog);
    gl.uniform1f(uniforms.u_phaseSlouch, smooth.phaseSlouch);
    gl.uniform1f(uniforms.u_strain, smooth.brittleStrain);
    gl.uniform1f(uniforms.u_harmony, smooth.harmonyState);
    gl.uniform1f(uniforms.u_awake, awake);
    gl.uniform1f(uniforms.u_breath, breath);
    gl.uniform2f(uniforms.u_spinePulse, spine.pos, spine.glow);
    gl.uniform1f(uniforms.u_skin, smooth.skin);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (source && typeof source.dispose === "function") {
      source.dispose(gl);
    }
    if (!gl) return;
    if (quadBuf) gl.deleteBuffer(quadBuf);
    if (glProg) gl.deleteProgram(glProg);
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
  }

  return { draw, zoneAt: screenZoneAt, dispose };
}
