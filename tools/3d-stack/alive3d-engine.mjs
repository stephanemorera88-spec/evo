// Source of creatures/alive-3d/engine.bundle.js.
// Rebuild with: node tools/3d-stack/alive3d-build.mjs
import {
  AdditiveBlending,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  HalfFloatType,
  InstancedMesh,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  NormalBlending,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BloomEffect, EffectComposer, EffectPass, Pass } from "postprocessing";

const COMMON_GLSL = `
float safeAtan(float y, float x) {
  return (abs(x) + abs(y) > 1e-8) ? atan(y, x) : 0.0;
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i);
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  vec4 nx0 = mix(vec4(n000, n010, n001, n011), vec4(n100, n110, n101, n111), f.x);
  vec2 nxy = mix(nx0.xz, nx0.yw, f.y);
  return mix(nxy.x, nxy.y, f.z);
}

vec3 applyMudAndAwake(vec3 col, vec3 worldPos, float mudFog, float awakeGain) {
  if (mudFog > 0.001) {
    float lowMask = 1.0 - smoothstep(-0.58, 0.22, worldPos.y);
    float murkN = noise3(worldPos * 2.8 + vec3(0.0, 1.4, 0.0));
    float fog = clamp(mudFog * lowMask * (0.65 + 0.55 * murkN), 0.0, 0.90);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(luma) * 0.52 + vec3(0.10, 0.105, 0.115), fog);
  }
  return col * awakeGain;
}
`;

// Shared true hierarchical Y-forking binary dendritic root-tree vein network (zero X-crossing, crisp fine capillaries)
const VEIN_GLSL = `
vec2 treeVeinField(vec2 rawP, vec2 center) {
  vec2 d = rawP - center;
  // Multi-scale Cartesian 2D domain curl BEFORE polar conversion so branches jag organically like lightning/roots with zero +/-PI seam
  vec2 warp = vec2(
    noise3(vec3(rawP * 3.4, 1.3)) - 0.5,
    noise3(vec3(rawP * 3.4 + vec2(4.1, -2.7), 3.9)) - 0.5
  ) * 0.19 + vec2(
    noise3(vec3(rawP * 8.2, 5.1)) - 0.5,
    noise3(vec3(rawP * 8.2 + vec2(-3.3, 1.9), 7.4)) - 0.5
  ) * 0.075 + vec2(
    noise3(vec3(rawP * 17.0, 9.2)) - 0.5,
    noise3(vec3(rawP * 17.0 + vec2(2.1, -4.3), 11.6)) - 0.5
  ) * 0.028;

  vec2 wd = d + warp * smoothstep(0.10, 0.42, length(d));
  float r = length(wd) + 1e-4;
  float ang = safeAtan(wd.y, wd.x);

  // 10 integer root sectors -> lush connected Y-forking binary tree (10 -> 20 -> 40 -> 80 delicate tapering capillaries)
  float sector = ang * (10.0 / 6.2831853) + 0.24 * sin(r * 3.8);
  float secId = floor(sector);
  float hSec = fract(sin(secId * 127.1 + center.x * 31.7) * 43758.5453);
  float u = fract(sector) - 0.5;

  float s1 = (0.15 + 0.04 * hSec) * smoothstep(0.16, 0.38, r);
  float w1 = abs(u) - s1;

  float s2 = 0.078 * smoothstep(0.32, 0.58, r);
  float w2 = abs(w1) - s2;

  float s3 = 0.038 * smoothstep(0.50, 0.82, r);
  float w3 = abs(w2) - s3;

  float arcScale = r * (6.2831853 / 10.0);
  float d0 = abs(u) * arcScale;
  float d1 = abs(w1) * arcScale;
  float d2 = abs(w2) * arcScale;
  float d3 = abs(w3) * arcScale;

  float reach = 0.76 + 0.26 * hSec;
  float env0 = smoothstep(0.11, 0.18, r) * (1.0 - smoothstep(0.20, 0.29, r));
  float env1 = smoothstep(0.17, 0.25, r) * (1.0 - smoothstep(0.35, 0.48, r));
  float env2 = smoothstep(0.32, 0.42, r) * (1.0 - smoothstep(0.54, 0.68, r));
  float env3 = smoothstep(0.49, 0.59, r) * (1.0 - smoothstep(reach * 0.78, reach, r));

  // Crisp fine arterial trunks tapering rapidly to hair-thin terminal rootlets
  float b0 = exp(-d0 / 0.0064) * env0;
  float b1 = exp(-d1 / 0.0045) * env1;
  float b2 = exp(-d2 / 0.0030) * env2;
  float b3 = exp(-d3 / 0.0019) * env3;

  float dirMask = 0.32 + 0.84 * (1.0 - smoothstep(-0.32, 0.20, d.y)) + 0.36 * smoothstep(0.24, 0.72, abs(d.x));
  float total = max(max(b0 * 1.32, b1 * 1.14), max(b2 * 0.96, b3 * 0.78)) * dirMask;
  float fineShare = clamp((b2 * 0.6 + b3 * 1.1) / (total + 0.04), 0.0, 1.0);
  return vec2(total, fineShare);
}

vec3 shadeBellyVeins(
  vec2 p,
  float splitOffset,
  float veinGlow,
  float heat,
  float whiteHot,
  float heartbeat,
  float fieldGlow,
  vec2 spinePulse
) {
  vec2 cL = vec2(-splitOffset, 0.07);
  vec2 cR = vec2(splitOffset, 0.07);
  // Partition left and right eye root trees smoothly across x = 0, skipping inactive side evaluations outside [-0.08, 0.08]
  float sideBlend = splitOffset > 0.02 ? smoothstep(-0.08, 0.08, p.x) : 0.0;
  vec2 vL = sideBlend < 1.0 ? treeVeinField(p, cL) : vec2(0.0);
  vec2 vR = sideBlend > 0.0 ? treeVeinField(p, cR) : vL;
  float veins = mix(vL.x, vR.x, sideBlend);
  float fineShare = mix(vL.y, vR.y, sideBlend);
  if (splitOffset > 0.08 && p.y < 0.08) {
    float bridgeMask = exp(-p.x * p.x * 5.2) * (1.0 - smoothstep(-0.08, 0.05, p.y)) * smoothstep(0.08, 0.24, splitOffset);
    if (bridgeMask * 2.05 > veins) {
      vec2 vBridge = treeVeinField(p, vec2(0.0, 0.02));
      if (vBridge.x * bridgeMask > veins) {
        veins = vBridge.x * bridgeMask;
        fineShare = vBridge.y;
      }
    }
  }

  float rMin = min(length(p - cL), length(p - cR));
  float lfoDelta = (rMin - spinePulse.x * 1.12) / 0.16;
  float lfoSurge = exp(-lfoDelta * lfoDelta) * spinePulse.y;

  // Cool palette (Clips 1 & 2): emerald-green & electric-cyan in central lower belly, warm amber on lateral/upper flanks
  float centralBelly = exp(-p.x * p.x * 3.0) * (1.0 - smoothstep(-0.18, 0.04, p.y));
  float cyanTipMix = clamp(fineShare * 0.68 + (1.0 - smoothstep(0.18, 0.48, rMin)) * 0.52, 0.0, 1.0);
  vec3 greenCyan = mix(vec3(0.06, 1.16, 0.44), vec3(0.08, 1.04, 1.36), cyanTipMix);

  float flankAmber = clamp(
    smoothstep(0.30, 0.66, abs(p.x)) * 0.90 +
    smoothstep(-0.01, 0.22, p.y) * 0.72 +
    max(0.0, heartbeat - 0.52) * 0.52,
    0.0,
    1.0
  ) * (1.0 - 0.82 * centralBelly);
  vec3 coolVein = mix(greenCyan, vec3(1.48, 0.68, 0.07), flankAmber);

  // Hot palette (Clip 3 magma red-orange, warming fine tips toward golden frost-ivory in Clip 5)
  vec3 hotVein = mix(vec3(1.48, 0.09, 0.015), vec3(2.48, 1.05, 0.15), clamp(veins * 0.76 + whiteHot, 0.0, 1.0));
  hotVein = mix(hotVein, vec3(2.05, 1.48, 0.82), fineShare * fieldGlow * 0.64);

  vec3 veinCol = mix(coolVein, hotVein, smoothstep(0.0, 0.75, heat));
  veinCol = mix(veinCol, vec3(3.1, 2.5, 1.7), whiteHot * 0.55);

  float veinStrength = veinGlow * (0.92 + 0.72 * heartbeat) + lfoSurge * 2.05 + whiteHot * 1.80;
  return veinCol * veins * veinStrength;
}
`;

// 0. Surrounding Space Fractal Spiral & Pinnate Frost-Fern Field (Clip 5: pale frost-white ferns, spirals, buds & frost rings)
const FIELD_VERT = `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FIELD_FRAG = `
uniform float u_fieldGlow;
uniform float u_frostWarp;
uniform float u_heat;
uniform float u_flowPh;
uniform float u_awakeGain;
uniform vec2 u_resolution;

varying vec3 vWorldPos;

float safeAtan(float y, float x) {
  return (abs(x) + abs(y) > 1e-8) ? atan(y, x) : 0.0;
}

void frostFernLayer(
  vec2 p,
  float numStems,
  float seedOff,
  float scaleFreq,
  float frostWarp,
  float flowPh,
  out float outFern,
  out float outTipWarm,
  out float outBuds
) {
  // Organic 2D curl-warp so frost ferns arc in graceful S-curves and C-scrolls across the whole 16:9 frame
  vec2 curl = vec2(
    sin(p.y * 2.1 + seedOff) * 0.18 + cos(p.x * 1.7 - p.y * 2.4 + seedOff) * 0.10,
    cos(p.x * 1.9 - seedOff) * 0.16 + sin(p.y * 2.3 + p.x * 1.5 - seedOff) * 0.09
  ) * (0.75 + 0.45 * frostWarp);
  vec2 ep = (p + curl) * vec2(0.60, 0.98);
  float r = length(ep) + 1e-4;
  float ang = safeAtan(ep.y, ep.x);

  float spiralTwist = (0.42 + 0.38 * frostWarp) * log(r + 0.34)
                    + 0.18 * sin(r * 2.8 - flowPh * 0.18 + seedOff);
  float a = ang + spiralTwist;

  float sector = a * (numStems / 6.2831853);
  float stemIdx = floor(sector);
  float hStem = fract(sin(stemIdx * 127.1 + seedOff * 311.7) * 43758.5453);

  float maxR = 1.42 + 0.78 * hStem;
  float stemEnv = smoothstep(0.36, 0.62, r) * (1.0 - smoothstep(maxR - 0.46, maxR, r));

  float fSec = fract(sector) - 0.5 + (hStem - 0.5) * 0.18;
  float snake = 0.042 * sin(r * 6.8 + hStem * 6.283 + flowPh * 0.24);
  float v = fSec * (6.2831853 / numStems) * r + snake;
  float taper = clamp(1.20 - 0.38 * r, 0.28, 1.16);

  // Main curved frost-fern rachis
  float mainStem = exp(-abs(v) / (0.0072 * taper)) * stemEnv;

  // Generation 1: alternating curled side pinnae
  float side = v >= 0.0 ? 1.0 : -1.0;
  float av = abs(v);
  float pinnaCoord = (r - av * 0.94) * scaleFreq + (side > 0.0 ? 0.5 : 0.0) + hStem * 3.0;
  float pIdx = floor(pinnaCoord);
  float hp = fract(sin((pIdx + stemIdx * 37.0) * 91.7 + seedOff) * 43758.5453);
  float pLocal = fract(pinnaCoord) - 0.5;
  float pLen = (0.12 + 0.11 * hp) * taper * (0.80 + 0.32 * frostWarp);
  float alongP = av * 1.28;
  float pCurl = pLocal + 1.35 * alongP * alongP;
  float pEnv = smoothstep(0.002, 0.016, alongP) * (1.0 - smoothstep(pLen * 0.64, pLen, alongP)) * stemEnv;
  float pinnaSpine = exp(-abs(pCurl) / 0.064) * pEnv;

  // Generation 2: delicate feathery frost-crystal sub-leaflets
  float subDist = abs(pCurl) / max(1.0, scaleFreq);
  float subCoord = (alongP - subDist * 0.80) * (scaleFreq * 3.4);
  float subLocal = fract(subCoord) - 0.5;
  float subLen = 0.038 * taper * (1.0 - 0.48 * clamp(alongP / max(0.02, pLen), 0.0, 1.0));
  float subEnv = smoothstep(0.0015, 0.006, subDist) * (1.0 - smoothstep(subLen * 0.52, subLen, subDist)) * pEnv;
  float pinnules = exp(-abs(subLocal) / 0.145) * subEnv;

  // Delicate glowing amber-coral buds strictly at scattered outer pinna tips
  vec2 tipDelta = vec2(alongP - pLen * 0.86, pCurl / max(1.0, scaleFreq));
  float budMask = step(0.58, hp);
  float bud = exp(-dot(tipDelta, tipDelta) / 0.00046) * stemEnv * budMask;

  outFern = clamp(mainStem * 0.96 + pinnaSpine * 0.92 + pinnules * 0.82, 0.0, 1.35);
  outTipWarm = smoothstep(0.62, 0.98, alongP / max(0.03, pLen)) * budMask;
  outBuds = bud;
}

void main() {
  if (u_fieldGlow <= 0.01) discard;

  vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), u_resolution);
  vec2 ndc = screenUv * 2.0 - 1.0;
  float borderFade = (1.0 - smoothstep(0.86, 0.995, abs(ndc.x)))
                   * (1.0 - smoothstep(0.85, 0.995, abs(ndc.y)))
                   * (1.0 - smoothstep(0.98, 1.40, length(ndc)));
  if (borderFade <= 0.003) discard;

  vec2 p = vWorldPos.xy - vec2(0.0, 0.02);
  float bodyHole = smoothstep(0.44, 0.84, length(p * vec2(0.64, 1.06)));
  if (bodyHole <= 0.004) discard;

  // Sweeping misty silver-teal logarithmic spiral plumes behind the pale frost-white ferns
  vec2 sp = p * vec2(0.62, 0.98);
  float sr = length(sp) + 1e-4;
  float sang = safeAtan(sp.y, sp.x);
  float smokeWave1 = 0.5 + 0.5 * cos(sang * 5.0 + log(sr + 0.28) * (3.8 + 1.4 * u_frostWarp) - u_flowPh * 0.15);
  float smokeWave2 = 0.5 + 0.5 * sin(sang * 9.0 - log(sr + 0.38) * 4.8 + sin(p.x * 2.3 + p.y * 2.0) * 1.3);
  float smoke = pow(max(0.0, smokeWave1), 2.2) * (0.42 + 0.58 * smokeWave2) * (1.0 - smoothstep(1.30, 2.25, sr));

  float fernA, tipA, budsA;
  float fernB, tipB, budsB;
  frostFernLayer(p, 16.0, 1.35, 9.6, u_frostWarp, u_flowPh, fernA, tipA, budsA);
  frostFernLayer(p * 1.08 + vec2(0.06, -0.04), 22.0, 4.72, 13.4, u_frostWarp, -u_flowPh * 0.65, fernB, tipB, budsB);

  float fern = max(fernA, fernB * 0.82);
  float tipWarm = max(tipA, tipB * 0.75);
  float buds = budsA + budsB * 0.72;

  // Delicate tiny hollow frost-white bubble rings ('o' droplets) scattered between fern fronds
  vec2 gridP = p * 3.5;
  vec2 cellId = floor(gridP);
  float hCell = fract(sin(dot(cellId, vec2(127.1, 311.7))) * 43758.5453);
  float frostRing = 0.0;
  if (hCell > 0.82) {
    vec2 jitter = vec2(fract(hCell * 17.3), fract(hCell * 43.7)) * 0.52 + 0.24;
    float dRing = length(fract(gridP) - jitter);
    float rTarget = 0.042 + 0.032 * fract(hCell * 91.1);
    frostRing = exp(-abs(dRing - rTarget) * 110.0) * smoothstep(0.60, 0.98, sr);
  }

  vec3 smokeCol = mix(vec3(0.09, 0.15, 0.18), vec3(0.16, 0.21, 0.21), u_heat);
  vec3 frostCol = mix(vec3(0.78, 0.91, 1.00), vec3(0.88, 0.92, 0.90), u_heat);
  vec3 warmTipCol = mix(vec3(0.42, 0.92, 1.18), vec3(1.36, 0.82, 0.44), 0.35 + 0.65 * u_heat);
  vec3 budCol = mix(vec3(0.36, 0.96, 1.28), vec3(1.75, 0.80, 0.26), 0.38 + 0.62 * u_heat);

  // Keep fern fronds pale frost-white, warming only the outermost bud-bearing leaflet tips
  vec3 frondCol = mix(frostCol, warmTipCol, clamp(tipWarm * 0.55, 0.0, 0.65));
  vec3 col = smokeCol * smoke * 1.15
           + frondCol * fern * 1.06
           + budCol * buds * 1.38
           + frostCol * frostRing * 0.85;

  col *= u_fieldGlow * bodyHole * borderFade * u_awakeGain;
  gl_FragColor = vec4(col, 1.0);
}
`;

// 1. Inner Cavern Shader: Jet-black obsidian belly + high-contrast dendritic amber & cyan/magma root-tree veins
const CAVERN_VERT = `
varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vNormalW;

void main() {
  vLocalPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CAVERN_FRAG = `
uniform float u_chrome;
uniform float u_veinGlow;
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_heartbeat;
uniform float u_viscosity;
uniform float u_crystals;
uniform float u_splitOffset;
uniform float u_fieldGlow;
uniform vec2 u_spinePulse;
uniform float u_mudFog;
uniform float u_awakeGain;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vNormalW;

${COMMON_GLSL}
${VEIN_GLSL}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = max(0.0, dot(N, V));

  // Deep jet-black obsidian cavity
  float crag = noise3(vLocalPos * 9.5);
  vec3 baseCol = mix(vec3(0.002, 0.003, 0.006), vec3(0.008, 0.008, 0.016), crag);

  // Starry mineral micro-sparkles deep in the side pockets (Clips 1 & 2)
  float spark = pow(max(0.0, noise3(vLocalPos * 42.0 + V * 1.2)), 18.0) * smoothstep(0.36, 0.86, abs(vLocalPos.x));
  baseCol += mix(vec3(0.36, 0.92, 1.18), vec3(1.15, 0.28, 0.10), u_heat) * spark * 2.8;

  // Clear-glass internal crystalline caustics ONLY when u_chrome is low (albedo.jpg clear liquid glass end)
  float clearGlassAmt = pow(max(0.0, 1.0 - u_chrome), 1.5);
  if (clearGlassAmt > 0.01) {
    float cFacet1 = pow(abs(sin(dot(vLocalPos * 14.0, vec3(0.8, 0.5, 0.3)) + crag * 3.2)), 6.0);
    float cFacet2 = pow(abs(cos(dot(vLocalPos * 19.0, vec3(-0.6, 0.7, 0.4)) - crag * 2.6)), 8.0);
    float caustics = 0.25 + 1.35 * (cFacet1 * 0.7 + cFacet2 * 0.6);

    float amberZone = exp(-dot(vLocalPos.xy - vec2(-0.58, 0.08), vLocalPos.xy - vec2(-0.58, 0.08)) * 4.2);
    float cyanZone = exp(-dot(vLocalPos.xy - vec2(0.34, -0.10), vLocalPos.xy - vec2(0.34, -0.10)) * 4.5);
    float violetZone = exp(-dot(vLocalPos.xy - vec2(0.46, 0.24), vLocalPos.xy - vec2(0.46, 0.24)) * 4.8);

    baseCol += clearGlassAmt * caustics * (
      vec3(1.25, 0.58, 0.08) * amberZone * (0.42 + 0.85 * u_heartbeat) +
      vec3(0.08, 0.82, 1.05) * cyanZone * (0.36 + 0.65 * u_viscosity) +
      vec3(0.68, 0.24, 1.15) * violetZone * (0.38 + 0.75 * u_crystals)
    );
  }

  vec2 p = vec2(vLocalPos.x * 0.92, vLocalPos.y * 1.02);
  vec3 veinLight = shadeBellyVeins(
    p,
    u_splitOffset,
    u_veinGlow,
    u_heat,
    u_whiteHot,
    u_heartbeat,
    u_fieldGlow,
    u_spinePulse
  );

  vec3 col = baseCol + veinLight * 2.35;
  col *= 0.74 + 0.26 * ndotv;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 2. Convex 3D Crystal Cabochon Eye / Sacred-Geometry Violet-Blue-Cyan Lotus Mandala / Hot Sun-Disc & Dark-Core Magma Spiral
// u_partType: 0.0 = Convex Cabochon Dome, 1.0 = Faceted Lotus Petals, 2.0 = Pupil Gem, 3.0 = Starburst Rays
const FLOWER_VERT = `
uniform float u_spiral;
uniform float u_spiralPh;
uniform float u_spinDir;
uniform float u_eyeOpen;
uniform float u_heat;
uniform float u_crystals;
uniform float u_partType;

varying vec3 vRawPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vRadial;

void main() {
  vec3 p = position;
  vRawPos = position;
  float r = length(p.xy);
  vRadial = clamp(r / 0.365, 0.0, 1.0);

  // On 3D lotus petals (partType == 1): keep crisp symmetrical 12-pointed crystal facets when cool (Clips 1, 2, 4),
  // and retract cleanly inside the smooth circular glossy cabochon orb as u_heat rises (Clips 3 & 5)
  if (u_partType > 0.5 && u_partType < 1.5) {
    float lotusBloom = 0.88 + 0.18 * u_crystals + 0.12 * max(0.0, u_eyeOpen - 0.54);
    float hotRetract = 1.0 - 0.94 * smoothstep(0.26, 0.68, u_heat);
    p.xy *= lotusBloom * hotRetract;
    p.z -= 0.085 * smoothstep(0.26, 0.68, u_heat);

    float hotTwist = u_spiral * smoothstep(0.15, 0.55, u_heat);
    if (hotTwist > 0.001 && r > 0.001) {
      float ang = hotTwist * (3.6 * r * u_spinDir) + u_spiralPh * 0.5 * u_spinDir;
      float ca = cos(ang);
      float sa = sin(ang);
      vec2 twisted = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
      p.xy = mix(p.xy, twisted, hotTwist);
    }
  }

  float openScale = 0.74 + 0.28 * u_eyeOpen;
  p.xy *= openScale;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FLOWER_FRAG = `
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_heartbeat;
uniform float u_crystals;
uniform float u_spiral;
uniform float u_spiralPh;
uniform float u_spinDir;
uniform float u_splitOffset;
uniform float u_partType;
uniform float u_mudFog;
uniform float u_eyeAwakeGain;

varying vec3 vRawPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vRadial;

${COMMON_GLSL}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(max(0.0, 1.0 - ndotv), 2.4);

  // Part 3: Sharp Radial Magma Starburst Rays (transient whiteHot hit only — never floods steady-state)
  if (u_partType > 2.5) {
    float rStar = clamp(length(vRawPos.xy) / 0.72, 0.0, 1.0);
    float aStar = safeAtan(vRawPos.y, vRawPos.x);
    float spokes = 0.35 + 0.65 * pow(max(0.0, 0.5 + 0.5 * cos(aStar * 12.0)), 4.0);
    float rayFade = pow(max(0.0, 1.0 - rStar), 2.8) * spokes + exp(-rStar * rStar * 14.0) * 0.75;
    vec3 rayCol = vec3(2.45, 1.48, 0.72) * rayFade * u_whiteHot * 1.45;
    vec3 col = applyMudAndAwake(rayCol, vWorldPos, u_mudFog, u_eyeAwakeGain);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  float spiralMix = smoothstep(0.18, 0.62, u_spiral);

  // Part 2: 3D Pupil Cabochon
  // - Cool (Clips 1, 2, 4): dark velvet pupil ringed by vivid electric ice-cyan (with tiny amber pinpoint on single-core bass)
  // - Hot disc (Clip 3, low spiral): blazing incandescent yellow-white solar core
  // - Hot vortex (Clip 5, high spiral): deep jet-black obsidian vortex hole
  if (u_partType > 1.5) {
    float rPup = clamp(length(vRawPos.xy) / 0.088, 0.0, 1.0);
    float pupilRing = smoothstep(0.48, 0.96, rPup);

    float singleCoreWarm = clamp((u_heartbeat - 0.76) * 3.2, 0.0, 1.0) * (1.0 - clamp(u_splitOffset * 3.2, 0.0, 1.0));
    vec3 coolPupil = vec3(0.006, 0.010, 0.028)
                   + vec3(0.24, 1.16, 1.62) * pupilRing * (0.88 + 0.45 * u_crystals)
                   + vec3(1.85, 1.12, 0.42) * exp(-rPup * rPup * 6.5) * singleCoreWarm * 1.10;

    // Clip 3 solar core vs Clip 5 dark vortex center
    vec3 hotDiscPupil = mix(vec3(0.42, 0.02, 0.01), vec3(1.85, 0.48, 0.06), pupilRing)
                      + vec3(3.15, 2.35, 0.95) * exp(-rPup * rPup * 3.0);
    vec3 hotVortexPupil = vec3(0.010, 0.002, 0.003)
                        + vec3(0.75, 0.28, 0.06) * smoothstep(0.72, 1.0, rPup) * 0.45;
    vec3 hotPupil = mix(hotDiscPupil, hotVortexPupil, spiralMix)
                  + vec3(2.8, 2.2, 1.4) * u_whiteHot * exp(-rPup * rPup * 2.5);

    vec3 L1 = normalize(vec3(-0.36, 0.68, 0.82));
    float glint = pow(max(0.0, dot(N, normalize(L1 + V))), 150.0) * (1.45 - 0.65 * u_heat * spiralMix);

    vec3 col = mix(coolPupil, hotPupil, smoothstep(0.0, 0.82, u_heat)) + vec3(1.05, 1.15, 1.35) * glint;
    col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_eyeAwakeGain);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  float r = vRadial;
  float ang = safeAtan(vRawPos.y, vRawPos.x);

  // Cool Sacred-Geometry Mandala Flower (Clips 1, 2, 4):
  // Inner electric ice-cyan corona (r = 0.16..0.36) -> royal cobalt-sapphire mid-ring (0.34..0.60) -> amethyst-violet outer lotus (0.56..1.0)
  float lotusArcA = abs(sin(6.0 * ang + r * 6.2));
  float lotusArcB = abs(sin(6.0 * ang - r * 6.2));
  float lotusArcC = abs(sin(12.0 * ang));
  float filigreeA = pow(max(0.0, 1.0 - lotusArcA), 9.0);
  float filigreeB = pow(max(0.0, 1.0 - lotusArcB), 9.0);
  float drInner = (r - 0.33) / 0.028;
  float drMid = (r - 0.56) / 0.030;
  float drOuter = (r - 0.82) / 0.026;
  float ringInner = exp(-drInner * drInner);
  float ringMid = exp(-drMid * drMid);
  float ringOuter = exp(-drOuter * drOuter);
  float mandalaLines = clamp((filigreeA + filigreeB) * 0.88 + (ringInner * 0.85 + ringMid * 0.62 + ringOuter * 0.52), 0.0, 1.45)
                     * smoothstep(0.16, 0.28, r) * (1.0 - smoothstep(0.90, 0.995, r));

  float irisFibers = (0.52 + 0.48 * cos(ang * 36.0 + sin(r * 14.0) * 0.5))
                   * (0.62 + 0.38 * (1.0 - lotusArcC))
                   * smoothstep(0.15, 0.26, r);

  float cyanZone = (1.0 - smoothstep(0.26, 0.44, r)) * smoothstep(0.13, 0.21, r);
  float sapphireZone = smoothstep(0.26, 0.42, r) * (1.0 - smoothstep(0.54, 0.70, r));
  float violetZone = smoothstep(0.50, 0.72, r);

  // Carve 12 pointed star-lotus petal silhouettes against deep midnight-indigo on the outer dome (Clips 1, 2, 4)
  float outerStarMask = u_partType < 0.5
    ? mix(1.0, 0.22 + 0.78 * pow(max(0.0, 0.5 + 0.5 * cos(12.0 * ang)), 1.5), smoothstep(0.52, 0.78, r))
    : 1.0;

  vec3 deepJewel = vec3(0.012, 0.045, 0.16) * (1.0 - violetZone)
                 + vec3(0.13, 0.028, 0.30) * violetZone * outerStarMask;

  vec3 fiberPalette = vec3(0.18, 1.12, 1.52) * cyanZone
                    + vec3(0.12, 0.36, 1.24) * sapphireZone
                    + vec3(0.64, 0.22, 1.20) * violetZone * outerStarMask;

  vec3 filigreePalette = mix(
    mix(vec3(0.45, 1.18, 1.58), vec3(0.42, 0.76, 1.48), smoothstep(0.24, 0.54, r)),
    vec3(0.98, 0.68, 1.46) * outerStarMask,
    smoothstep(0.54, 0.88, r)
  );

  vec3 coolCore = deepJewel
                + fiberPalette * irisFibers * (0.64 + 0.42 * u_crystals)
                + filigreePalette * mandalaLines * (0.62 + 0.68 * u_crystals);

  // Subtle warm inner-core diamond glimmer only on heavy single-core sub-bass swell (Clip 1 00:07..00:14 & bass-lfo)
  float singleWarm = clamp((u_heartbeat - 0.76) * 3.2, 0.0, 1.0) * (1.0 - clamp(u_splitOffset * 3.2, 0.0, 1.0));
  coolCore += vec3(1.45, 0.80, 0.30) * exp(-r * r * 20.0) * singleWarm * 0.85;

  float bezelVignette = 1.0 - 0.76 * smoothstep(0.76, 1.0, r);

  // Hot Mode A (Clip 3, low u_spiral): High-Contrast Blood-Crimson & Solar-Core Radial Sun-Discs
  float corona1 = pow(max(0.0, 1.0 - abs(sin(ang * 10.0 + sin(r * 16.0) * 0.50))), 8.0);
  float corona2 = pow(max(0.0, 1.0 - abs(sin(ang * 20.0 - cos(r * 13.0) * 0.40))), 12.0);
  float sunSpokes = (corona1 * 0.92 + corona2 * 0.58) * smoothstep(0.15, 0.28, r) * (1.0 - smoothstep(0.64, 0.78, r));
  float drDisc = (r - 0.68) / 0.048;
  float discOuterRing = exp(-drDisc * drDisc);
  float discInnerSolar = exp(-r * r * 30.0);

  vec3 hotDisc = mix(vec3(0.10, 0.004, 0.006), vec3(0.38, 0.012, 0.010), smoothstep(0.18, 0.68, r));
  hotDisc *= 1.0 - 0.55 * smoothstep(0.72, 0.95, r);
  hotDisc += vec3(1.72, 0.28, 0.03) * sunSpokes * 1.25;
  hotDisc += vec3(2.15, 0.78, 0.12) * discOuterRing * 1.15;
  hotDisc += vec3(2.85, 1.85, 0.55) * discInnerSolar * 1.28;

  // Hot Mode B (Clip 5, high u_spiral): Deep Dark-Centered Counter-Rotating Logarithmic Magma Spirals
  float logR = log(r + 0.055);
  float spAng = ang * 6.0 - logR * 8.2 * u_spinDir - u_spiralPh * 2.2 * u_spinDir;
  float blade = pow(max(0.0, 0.5 + 0.5 * cos(spAng)), 3.8);
  float bladeCrest = pow(max(0.0, 0.5 + 0.5 * cos(spAng - 0.22)), 9.0);
  float darkVortexHole = smoothstep(0.17, 0.36, r);
  float spiralWindow = darkVortexHole * (1.0 - smoothstep(0.68, 0.79, r));
  float drVortex = (r - 0.74) / 0.048;
  float vortexOuterRing = exp(-drVortex * drVortex);

  vec3 hotVortex = vec3(0.012, 0.002, 0.003);
  hotVortex += vec3(0.24, 0.012, 0.008) * spiralWindow * 0.45;
  hotVortex += mix(vec3(0.18, 0.02, 0.008), vec3(1.36, 0.58, 0.16), blade) * spiralWindow * 1.18;
  hotVortex += vec3(1.88, 1.08, 0.38) * bladeCrest * spiralWindow * 0.72;
  hotVortex += vec3(2.08, 0.90, 0.18) * vortexOuterRing * 1.16;

  vec3 hotCore = mix(hotDisc, hotVortex, spiralMix);
  hotCore += vec3(2.4, 1.8, 1.1) * u_whiteHot * (1.0 - r * 0.55);

  vec3 col = mix(coolCore, hotCore, smoothstep(0.0, 0.76, u_heat));

  // On 3D faceted lotus petals (partType == 1), accentuate amethyst-lilac & sapphire crystal bevels
  if (u_partType > 0.5) {
    float edgeCatch = clamp(length(fwidth(vNormalW)) * 1.45, 0.0, 1.0);
    vec3 coolEdge = mix(vec3(0.45, 0.95, 1.52), vec3(0.98, 0.74, 1.48), smoothstep(0.32, 0.76, r));
    vec3 edgeCol = mix(coolEdge, vec3(1.85, 0.45, 0.14), u_heat);
    col = col * (0.54 + 0.64 * fres) + edgeCol * (edgeCatch * 0.68 + pow(max(0.0, fres), 1.8) * 0.50);
  } else {
    col *= bezelVignette;
  }

  // Glossy curved cabochon / crystal facet studio highlights
  vec3 L1 = normalize(vec3(-0.38, 0.72, 0.78));
  vec3 L2 = normalize(vec3(0.55, -0.35, 0.75));
  float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), u_partType < 0.5 ? 125.0 : 68.0);
  float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 40.0);
  col += mix(vec3(0.84, 0.96, 1.36), vec3(1.65, 1.15, 0.75), u_heat * 0.65)
       * (spec1 * 1.32 + spec2 * 0.34);

  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_eyeAwakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 3. Deep Translucent Amethyst / Blood-Ruby Beveled Quartz Crystal Bank Shader (never blown-out pink-white or cyan-white)
const CRYSTAL_BANK_VERT = `
varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;
varying float vTipFactor;
varying float vCoreDist;

void main() {
  vLocalPos = position;
  vTipFactor = clamp(position.y / 0.60, 0.0, 1.0);
  vCoreDist = length(position.xz) / 0.095;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  vViewNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CRYSTAL_BANK_FRAG = `
uniform sampler2D u_interiorTex;
uniform vec2 u_resolution;
uniform float u_crystals;
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_strain;
uniform vec2 u_spinePulse;
uniform float u_mudFog;
uniform float u_awakeGain;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;
varying float vTipFactor;
varying float vCoreDist;

${COMMON_GLSL}

void main() {
  float stria = sin(vLocalPos.y * 88.0 + noise3(vLocalPos * 12.0) * 3.0) * 0.030;
  vec3 N = normalize(vNormalW + vec3(0.0, stria, 0.0) + (noise3(vLocalPos * 18.0) - 0.5) * 0.045);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(max(0.0, 1.0 - ndotv), 2.8);

  float ridgeCatch = smoothstep(0.10, 0.44, length(fwidth(vNormalW)) * 1.55);

  vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), u_resolution);
  vec2 refr = (vViewNormal.xy + vec2(stria * 0.4)) * (0.075 + 0.030 * (1.0 - ndotv));
  vec3 bgRefr = min(
    vec3(0.95),
    vec3(
      texture2D(u_interiorTex, clamp(screenUv - refr * 1.24, 0.002, 0.998)).r,
      texture2D(u_interiorTex, clamp(screenUv - refr, 0.002, 0.998)).g,
      texture2D(u_interiorTex, clamp(screenUv - refr * 0.76, 0.002, 0.998)).b
    )
  );

  vec3 refrRay = refract(-V, N, 1.0 / 1.64);
  vec3 innerPt = vLocalPos * 16.0 + refrRay * 2.2;
  float plane1 = pow(max(0.0, 1.0 - abs(sin(dot(innerPt, vec3(0.74, 0.32, 0.58)) + noise3(innerPt * 0.4) * 1.4))), 12.0);
  float plane2 = pow(max(0.0, 1.0 - abs(cos(dot(innerPt * 1.35, vec3(-0.56, 0.45, 0.70))))), 16.0);
  float innerCleavage = (plane1 * 0.92 + plane2 * 0.72) * (0.30 + 0.70 * ndotv);
  float innerCore = exp(-vCoreDist * vCoreDist * 2.8) * (1.05 - 0.55 * vTipFactor);

  // Interpolate Beer-Lambert extinction coefficients inside exp() so drive = 0.6 renders true blood-ruby (zero magenta-pink leak)
  float heatJewel = smoothstep(0.10, 0.56, u_heat);
  float pathLen = mix(2.45, 0.72, fres) * (1.22 - 0.36 * vTipFactor);
  vec3 absorb = mix(vec3(1.65, 2.85, 0.52), vec3(0.76, 5.20, 4.90), heatJewel);
  vec3 transmit = exp(-pathLen * absorb);

  float facetContrast = 0.22 + 0.92 * pow(max(0.0, 1.0 - ndotv), 1.45);
  vec3 coolRootGlow = vec3(0.10, 0.65, 0.96) * exp(-vTipFactor * 3.8);
  vec3 coolInnerLight = mix(vec3(0.44, 0.11, 0.94), vec3(0.68, 0.30, 1.12), vTipFactor)
                      * (innerCore * 0.26 * facetContrast + innerCleavage * 0.96);

  vec3 hotRootGlow = vec3(1.12, 0.10, 0.015) * exp(-vTipFactor * 3.6);
  vec3 hotInnerLight = mix(vec3(0.84, 0.014, 0.020), vec3(1.22, 0.042, 0.050), vTipFactor)
                     * (innerCore * 0.24 * facetContrast + innerCleavage * 1.12);

  vec3 glassBody = bgRefr * transmit * 0.58 + transmit * 0.04;
  vec3 innerGlow = (mix(coolRootGlow, hotRootGlow, heatJewel) + mix(coolInnerLight, hotInnerLight, heatJewel))
                 * (0.44 + 0.64 * u_crystals);

  vec3 R = reflect(-V, N);
  float envBandD = (R.y - 0.24 + 0.18 * R.x) / 0.11;
  float envBand = exp(-envBandD * envBandD) * 0.58
                + pow(max(0.0, dot(R, normalize(vec3(-0.35, 0.86, 0.38)))), 18.0) * 0.78;

  vec3 L1 = normalize(vec3(-0.48, 0.82, 0.58));
  vec3 L2 = normalize(vec3(0.74, 0.48, -0.35));
  float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), 155.0);
  float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 90.0);

  vec3 rimTint = mix(vec3(0.62, 0.38, 1.12), vec3(1.06, 0.04, 0.05), heatJewel);
  vec3 ridgeCol = mix(vec3(0.84, 0.66, 1.28), vec3(1.24, 0.11, 0.09), heatJewel);
  vec3 specTint = mix(vec3(1.02, 0.96, 1.32), vec3(1.48, 0.82, 0.76), heatJewel);

  vec3 col = glassBody
           + innerGlow
           + rimTint * (fres * (0.54 + 0.36 * u_crystals) + envBand * (0.14 + 0.38 * fres))
           + ridgeCol * ridgeCatch * (0.40 + 0.32 * u_crystals)
           + specTint * (spec1 * 1.60 + spec2 * 0.72);

  float s = dot(vWorldPos, normalize(vec3(0.74, 0.58, 0.12)));
  float pulseD = (s - mix(-1.2, 1.25, u_spinePulse.x)) / 0.28;
  float pulse = exp(-pulseD * pulseD) * u_spinePulse.y;
  col += mix(vec3(0.38, 0.78, 1.18), vec3(1.20, 0.10, 0.06), heatJewel) * pulse * 0.65;

  float strainShimmer = smoothstep(0.45, 0.95, u_strain);
  if (strainShimmer > 0.005) {
    col += mix(vec3(0.75, 0.75, 1.05), vec3(1.2, 0.20, 0.16), heatJewel) * pow(max(0.0, noise3(vWorldPos * 26.0)), 6.0) * strainShimmer * 0.55;
  }

  col += vec3(1.25, 0.65, 0.35) * u_whiteHot * 0.38 * vTipFactor;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 4. Unified Continuum Multi-Ribbon Liquid Chrome / Glossy Black Obsidian + Ruby/Glass Splash Throws + Quicksilver Coral
const SHELL_VERT = `
uniform float u_flowPh;
uniform float u_viscosity;
uniform float u_breath;
uniform float u_strain;
uniform float u_waveAmp;
uniform float u_eyeOpen;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;

void main() {
  float stiff = 1.0 - 0.68 * u_strain;
  float amp = u_waveAmp * (0.024 + 0.036 * u_viscosity + 0.022 * u_breath) * stiff;

  vec3 pos = position;
  vLocalPos = position;
  if (u_waveAmp > 0.85) {
    float socketMask = exp(-dot(pos.xy * vec2(0.85, 1.35), pos.xy * vec2(0.85, 1.35)) * 1.6) * smoothstep(-0.05, 0.25, pos.z);
    pos.y += sign(pos.y) * (u_eyeOpen - 0.54) * 0.22 * socketMask;
    // Asymmetric organic S-fold sculpting across upper brow & side lobes so the shell reads as folded liquid ribbons
    float browWave = sin(pos.x * 3.4 + 0.7 - u_flowPh * 0.45) * 0.055 * smoothstep(0.10, 0.42, pos.y);
    float lobeWave = cos(pos.y * 4.2 + pos.x * 1.8 + u_flowPh * 0.35) * 0.038 * smoothstep(0.35, 1.05, abs(pos.x));
    pos.y += browWave;
    pos.z += (browWave * 0.65 + lobeWave) * smoothstep(-0.15, 0.25, pos.z);
  }

  vec3 displaced = pos;
  vec3 pertNormal = normal;
  if (amp > 0.0001) {
    float ph1 = pos.x * 2.9 - pos.y * 2.5 + pos.z * 1.9 - u_flowPh * 1.25;
    float ph2 = pos.x * 5.2 + pos.y * 4.1 - pos.z * 3.1 + u_flowPh * 1.75;
    float ph3 = pos.x * 1.9 + pos.y * 3.4 - pos.z * 1.5 - u_flowPh * 0.82;
    float disp = sin(ph1) * amp + cos(ph2) * (amp * 0.36) + sin(ph3) * (amp * 0.48);
    displaced = pos + normal * disp;
    vec3 grad = vec3(
      cos(ph1) * 2.9 * amp - sin(ph2) * 5.2 * amp * 0.36 + cos(ph3) * 1.9 * amp * 0.48,
      -cos(ph1) * 2.5 * amp - sin(ph2) * 4.1 * amp * 0.36 + cos(ph3) * 3.4 * amp * 0.48,
      cos(ph1) * 1.9 * amp + sin(ph2) * 3.1 * amp * 0.36 - cos(ph3) * 1.5 * amp * 0.48
    );
    pertNormal = normalize(normal - (grad - normal * dot(normal, grad)) * 0.96);
  }

  vec4 localPos = vec4(displaced, 1.0);
  mat4 worldMat = modelMatrix;
  #ifdef USE_INSTANCING
    worldMat = modelMatrix * instanceMatrix;
  #endif

  vec4 wp = worldMat * localPos;
  vWorldPos = wp.xyz;
  mat3 normalMatW = transpose(inverse(mat3(worldMat)));
  vNormalW = normalize(normalMatW * pertNormal);
  vViewNormal = normalize(mat3(viewMatrix) * vNormalW);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHELL_FRAG = `
uniform sampler2D u_interiorTex;
uniform vec2 u_resolution;
uniform float u_chrome;
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_skin;
uniform float u_heartbeat;
uniform float u_viscosity;
uniform float u_crystals;
uniform float u_harmony;
uniform float u_strain;
uniform float u_phaseSlouch;
uniform float u_mudFog;
uniform float u_awakeGain;
uniform float u_veinGlow;
uniform float u_splitOffset;
uniform float u_fieldGlow;
uniform float u_latticeDissolve;
uniform vec2 u_spinePulse;
uniform float u_isBody;
uniform float u_isArc;
uniform float u_isCoral;

varying vec3 vLocalPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;

${COMMON_GLSL}
${VEIN_GLSL}

// High-contrast dark-studio liquid mercury & glossy black volcanic obsidian environment
vec3 sampleStudioEnv(vec3 R, float heat, float harmony, float rough) {
  float sharp = 1.0 - 0.38 * rough;
  float topSoftbox = pow(max(0.0, dot(R, normalize(vec3(-0.22, 0.88, 0.42)))), mix(20.0, 9.0, rough));
  float upD = (R.y - 0.28 + 0.16 * R.x) / mix(0.062, 0.13, rough);
  float loD = (R.y + 0.44 - 0.18 * R.x) / mix(0.078, 0.16, rough);
  float upperStrip = exp(-upD * upD) * smoothstep(-0.25, 0.65, R.z);
  float lowerStrip = exp(-loD * loD) * smoothstep(-0.30, 0.60, R.z);
  float leftWarm = pow(max(0.0, dot(R, normalize(vec3(-0.82, -0.18, 0.54)))), 9.0);
  float rightCool = pow(max(0.0, dot(R, normalize(vec3(0.76, 0.52, 0.38)))), 8.0);

  vec3 coolSilver = vec3(1.10, 1.16, 1.28);
  vec3 coolStrip = vec3(1.16, 1.20, 1.32);
  vec3 coolCyanLow = vec3(0.20, 0.72, 0.98);
  vec3 coolAmberBounce = vec3(1.14, 0.66, 0.16);
  vec3 coolVioletBounce = mix(vec3(0.56, 0.36, 1.12), vec3(0.78, 0.50, 1.28), harmony);

  // Hot obsidian keeps crisp cool silver-white softbox strips over a jet-black core, with tight crimson lower/crystal bounce
  vec3 obsSilver = vec3(0.90, 0.96, 1.08);
  vec3 obsStrip = vec3(0.86, 0.90, 1.02);
  vec3 obsLow = vec3(0.48, 0.035, 0.025);
  vec3 obsLeft = vec3(0.42, 0.04, 0.02);
  vec3 obsRight = vec3(0.68, 0.025, 0.05);

  vec3 env = mix(vec3(0.010, 0.014, 0.024), vec3(0.002, 0.002, 0.005), heat);
  env += mix(coolSilver, obsSilver, heat) * topSoftbox * mix(1.38, 1.12, heat) * sharp;
  env += mix(coolStrip, obsStrip, heat) * upperStrip * mix(1.32, 1.06, heat) * sharp;
  env += mix(coolCyanLow, obsLow, heat) * lowerStrip * mix(0.80, 0.50, heat) * sharp;
  env += mix(coolAmberBounce, obsLeft, heat) * leftWarm * (0.28 + 0.42 * u_heartbeat);
  env += mix(coolVioletBounce, obsRight, heat) * rightCool * (0.38 + 0.46 * u_crystals);
  return env;
}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);

  if (u_skin > 0.005 && u_isArc < 0.5 && u_isCoral < 0.5) {
    vec3 gp = vWorldPos * 10.5;
    vec3 grain = vec3(
      noise3(gp + vec3(1.7, 0.0, 0.0)) - 0.5,
      noise3(gp + vec3(0.0, 3.1, 0.0)) - 0.5,
      noise3(gp + vec3(0.0, 0.0, 5.3)) - 0.5
    );
    N = normalize(N + grain * (0.095 * u_skin));
  }

  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float oneMinusNdotV = max(0.0, 1.0 - ndotv);
  float fresnel = pow(oneMinusNdotV, 2.8);
  vec3 R = reflect(-V, N);
  float rough = u_isArc > 0.5
    ? 0.018
    : clamp(0.026 + 0.07 * u_skin + 0.16 * u_mudFog, 0.02, 0.48);

  vec3 studioRefl = sampleStudioEnv(R, u_heat, u_harmony, rough);

  vec3 keyL = normalize(vec3(-0.42, 0.80, 0.62));
  vec3 rimL = normalize(vec3(0.68, 0.54, -0.32));
  float specExp = u_isArc > 0.5 ? 155.0 : mix(125.0, 76.0, u_skin);
  float specKey = pow(max(0.0, dot(N, normalize(keyL + V))), specExp);
  float specRim = pow(max(0.0, dot(N, normalize(rimL + V))), specExp * 0.75);
  vec3 glintCol = mix(vec3(1.04, 1.08, 1.22), vec3(0.96, 0.98, 1.08), u_heat);
  vec3 directSpec = glintCol * (specKey * 1.62 + specRim * 0.72);

  float effChrome = u_isArc > 0.5 ? (u_chrome * 0.16) : (u_isCoral > 0.5 ? 1.0 : u_chrome);
  float chromeBlend = smoothstep(0.0, 1.0, effChrome);

  vec3 clearLiquidCol = vec3(0.0);
  if (chromeBlend < 0.995) {
    vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), u_resolution);
    vec2 refrBase = vViewNormal.xy * (u_isArc > 0.5 ? 0.078 : (0.064 + 0.026 * u_viscosity));
    float dispSpread = 0.06 + 0.08 * u_crystals + 0.16 * u_phaseSlouch;

    float rCh = texture2D(u_interiorTex, clamp(screenUv - refrBase * (1.0 + dispSpread), 0.002, 0.998)).r;
    float gCh = texture2D(u_interiorTex, clamp(screenUv - refrBase, 0.002, 0.998)).g;
    float bCh = texture2D(u_interiorTex, clamp(screenUv - refrBase * (1.0 - dispSpread), 0.002, 0.998)).b;
    vec3 refracted = min(vec3(1.25), vec3(rCh, gCh, bCh));

    if (u_isArc > 0.5) {
      float hotDrop = smoothstep(0.08, 0.58, u_heat);
      vec3 rubyAbsorb = mix(vec3(0.96, 0.030, 0.040), vec3(1.12, 0.58, 0.12), u_fieldGlow * 0.68);
      vec3 hotBodyDepth = mix(vec3(0.30, 0.008, 0.012), vec3(0.40, 0.18, 0.03), u_fieldGlow * 0.68);
      vec3 hotMeniscus = mix(vec3(1.38, 0.06, 0.05), vec3(1.58, 0.88, 0.24), u_fieldGlow * 0.74);

      vec3 arcTransmit = mix(vec3(1.04), rubyAbsorb, hotDrop);
      vec3 arcDepth = mix(vec3(0.03, 0.06, 0.11), hotBodyDepth, hotDrop) * (0.34 + 0.52 * oneMinusNdotV);
      vec3 arcRim = mix(vec3(0.92, 1.06, 1.28), hotMeniscus, hotDrop) * (oneMinusNdotV * oneMinusNdotV) * 1.18;

      clearLiquidCol = refracted * arcTransmit
                     + arcDepth
                     + arcRim
                     + studioRefl * (0.24 + 0.76 * fresnel)
                     + directSpec * 1.55;
    } else {
      float wAmber = exp(-dot(vWorldPos.xy - vec2(-0.68, 0.06), vWorldPos.xy - vec2(-0.68, 0.06)) * 1.85);
      float wCyan = exp(-dot(vWorldPos.xy - vec2(0.18, -0.18), vWorldPos.xy - vec2(0.18, -0.18)) * 1.95);
      float wViolet = exp(-dot(vWorldPos.xy - vec2(0.50, 0.36), vWorldPos.xy - vec2(0.50, 0.36)) * 1.85);

      vec3 glassRimCool = vec3(0.82, 0.92, 1.08)
        + vec3(0.85, 0.42, 0.06) * wAmber * (0.45 + 0.95 * u_heartbeat)
        + vec3(0.08, 0.68, 0.92) * wCyan * (0.40 + 0.80 * u_viscosity)
        + vec3(0.58, 0.24, 1.05) * wViolet * (0.45 + 0.80 * u_crystals);
      vec3 glassRimHot = mix(vec3(0.85, 0.04, 0.04), vec3(1.35, 0.14, 0.06), fresnel);
      vec3 glassRim = mix(glassRimCool, glassRimHot, u_heat);

      clearLiquidCol = refracted * (1.08 - 0.35 * u_mudFog)
                     + glassRim * (0.04 + 0.82 * pow(oneMinusNdotV, 2.3))
                     + studioRefl * (0.26 + 0.86 * fresnel)
                     + directSpec * 1.28;
    }
  }

  // 2. High-Contrast Iridescent Liquid Silver Chrome (cool) -> Jet-Black Glossy Volcanic Obsidian (hot)
  float hotObsidian = smoothstep(0.08, 0.62, u_heat);
  vec3 irid = mix(
    vec3(0.76, 0.94, 1.12),
    vec3(1.04, 0.82, 1.16),
    0.5 + 0.5 * cos(oneMinusNdotV * 4.8 + vWorldPos.x * 1.4)
  );
  float iridAmt = (0.16 + 0.24 * max(0.0, u_harmony - 0.35)) * (1.0 - 0.92 * hotObsidian);
  vec3 coolMetalTint = mix(vec3(0.92, 0.96, 1.04), irid, iridAmt);

  float obsidianReflectivity = mix(0.84 + 0.64 * fresnel, 0.20 + 0.98 * fresnel, hotObsidian);
  vec3 metalTint = mix(coolMetalTint, vec3(0.88, 0.92, 1.00), hotObsidian);

  vec3 silhouetteRim = mix(
    vec3(0.30, 0.42, 0.58) * pow(oneMinusNdotV, 2.3),
    vec3(0.82, 0.04, 0.03) * pow(oneMinusNdotV, 4.2),
    hotObsidian
  ) * (0.55 + 0.35 * u_heartbeat + 0.85 * u_whiteHot);

  vec3 chromeCol = studioRefl * metalTint * obsidianReflectivity
                 + silhouetteRim
                 + directSpec * mix(1.18, 1.35, hotObsidian);

  // Coral filigree boughs & terminal beads gleam like sculpted liquid quicksilver with dark 3D tube centers (Clip 4)
  if (u_isCoral > 0.5) {
    vec3 coralIrid = mix(vec3(0.82, 0.90, 1.14), vec3(0.98, 0.80, 1.18), 0.5 + 0.5 * sin(vWorldPos.x * 2.2 + vWorldPos.y * 2.4));
    vec3 coralRim = mix(vec3(0.72, 0.84, 1.18), vec3(1.45, 0.18, 0.08), u_heat) * pow(oneMinusNdotV, 1.8);
    float coreContrast = 0.24 + 0.96 * pow(oneMinusNdotV, 1.4);
    chromeCol = studioRefl * mix(coralIrid, vec3(0.84, 0.88, 0.98), u_heat) * (0.50 + 0.98 * coreContrast)
              + coralRim * 0.94
              + directSpec * 1.40;
  }

  vec3 col = mix(clearLiquidCol, chromeCol, chromeBlend);

  // 3. Subsurface Belly Dendritic Veins strictly in the central lower-belly basin beneath the eyes
  // (plus delicate golden-frost flank capillaries in Clip 5), keeping outer obsidian/chrome lobes dark & glossy
  if (u_isBody > 0.5 && u_veinGlow > 0.02 && u_latticeDissolve < 0.92) {
    vec2 vp = vec2(vLocalPos.x * 0.92, vLocalPos.y * 1.02);
    vec2 cL = vec2(-u_splitOffset, 0.07);
    vec2 cR = vec2(u_splitOffset, 0.07);
    float rEyeMin = min(length(vp - cL), length(vp - cR));
    float socketClear = smoothstep(0.24, 0.34, rEyeMin);

    float bellyX = vLocalPos.x / 0.56;
    float centralBellyBasin = exp(-bellyX * bellyX)
                            * (1.0 - smoothstep(-0.13, 0.02, vLocalPos.y))
                            * smoothstep(-0.60, -0.40, vLocalPos.y);
    float frostFlankCapillaries = u_fieldGlow * 0.65
                                * smoothstep(0.38, 0.72, abs(vLocalPos.x))
                                * (1.0 - smoothstep(0.08, 0.28, vLocalPos.y))
                                * smoothstep(-0.56, -0.36, vLocalPos.y);
    float basinMask = clamp(centralBellyBasin + frostFlankCapillaries, 0.0, 1.0)
                    * smoothstep(-0.10, 0.08, vLocalPos.z);

    float mask = socketClear * basinMask * (1.0 - u_latticeDissolve);
    if (mask > 0.01) {
      vec3 vLight = shadeBellyVeins(
        vp,
        u_splitOffset,
        u_veinGlow,
        u_heat,
        u_whiteHot,
        u_heartbeat,
        u_fieldGlow,
        u_spinePulse
      );
      float surfLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float valleyDark = (1.0 / (1.0 + surfLuma * 3.2)) * (0.28 + 0.72 * ndotv);
      col += vLight * mask * valleyDark * mix(1.35, 1.85, hotObsidian);
    }
  }

  // Travelling diagonal LFO light wave
  float spineCoord = dot(vWorldPos, normalize(vec3(0.76, 0.54, 0.12)));
  float spineD = (spineCoord - mix(-1.25, 1.25, u_spinePulse.x)) / 0.28;
  float spineBand = exp(-spineD * spineD) * u_spinePulse.y;
  col += mix(vec3(0.38, 0.94, 1.35), vec3(1.65, 0.36, 0.08), u_heat) * spineBand * (0.48 + 0.45 * fresnel);

  // Flaw: high-strain surface tension shimmer
  float strainShimmer = smoothstep(0.45, 0.95, u_strain);
  if (strainShimmer > 0.005 && u_isArc < 0.5) {
    float shim = pow(max(0.0, noise3(vWorldPos * 28.0)), 5.0) * fresnel;
    col += mix(vec3(0.85, 0.95, 1.25), vec3(1.6, 0.55, 0.25), u_heat) * shim * strainShimmer * 1.1;
  }

  float centerProx = exp(-dot(vWorldPos.xy, vWorldPos.xy) * 1.45);
  col += vec3(1.85, 1.05, 0.45) * u_whiteHot * centerProx * (0.28 + 0.55 * fresnel);

  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

function makeSplashPlumeGeo(pts, neckRadius, bulbRadius) {
  const curve = new CatmullRomCurve3(pts);
  const segs = 18;
  const radSegs = 10;
  const geo = new TubeGeometry(curve, segs, 1.0, radSegs, false);
  const pos = geo.attributes.position;
  const p = new Vector3();
  const c = new Vector3();
  const ringStride = radSegs + 1;
  for (let i = 0; i < pos.count; i++) {
    const ringIdx = Math.floor(i / ringStride);
    const t = Math.max(0, Math.min(1, ringIdx / segs));
    curve.getPoint(t, c);
    p.fromBufferAttribute(pos, i);

    let r;
    if (t < 0.28) {
      const u = t / 0.28;
      r = neckRadius * (2.55 - 1.55 * (u * u * (3.0 - 2.0 * u)));
    } else if (t < 0.68) {
      const u = (t - 0.28) / 0.40;
      r = neckRadius * (1.0 - 0.24 * Math.sin(u * Math.PI));
    } else {
      const u = (t - 0.68) / 0.32;
      const bulb = Math.sin(Math.pow(u, 0.72) * Math.PI);
      const neckTail = neckRadius * 0.76 * (1.0 - u);
      r = Math.max(0.0006, neckTail + bulbRadius * bulb);
    }

    p.sub(c).multiplyScalar(r).add(c);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createSplashPlumes(arcShellMat, ownedGeometries, refractiveShells, organismGroup) {
  // 9 sculpted, C-curved & S-arched organic liquid splash throws (never straight pins or drooping spider legs)
  const specs = [
    // 1. Signature upper-left S-curved liquid splash plume
    {
      root: [-0.90, 0.22, 0.08],
      pts: [[0, 0, 0], [-0.22, 0.22, 0.03], [-0.48, 0.36, 0.05], [-0.66, 0.48, 0.06]],
      neck: 0.022,
      bulb: 0.056,
    },
    // 2. Signature far-left sweeping curled ribbon + heavy pendant teardrop
    {
      root: [-1.14, 0.06, 0.10],
      pts: [[0, 0, 0], [-0.30, -0.02, 0.04], [-0.52, -0.20, 0.06], [-0.54, -0.44, 0.05]],
      neck: 0.025,
      bulb: 0.070,
    },
    // 3. Lower-left curved splash arc
    {
      root: [-0.88, -0.32, 0.08],
      pts: [[0, 0, 0], [-0.22, -0.04, 0.03], [-0.38, -0.16, 0.04], [-0.44, -0.32, 0.04]],
      neck: 0.018,
      bulb: 0.048,
    },
    // 4. Signature far-right upward-sweeping liquid whip plume
    {
      root: [0.98, 0.04, 0.10],
      pts: [[0, 0, 0], [0.28, 0.05, 0.04], [0.54, 0.20, 0.06], [0.68, 0.42, 0.06]],
      neck: 0.023,
      bulb: 0.060,
    },
    // 5. Lower-right outward curling splash drop
    {
      root: [0.88, -0.26, 0.08],
      pts: [[0, 0, 0], [0.22, -0.03, 0.03], [0.38, -0.14, 0.04], [0.44, -0.28, 0.04]],
      neck: 0.018,
      bulb: 0.048,
    },
    // 6. Upper-left crown curl drop
    {
      root: [-0.46, 0.36, 0.06],
      pts: [[0, 0, 0], [-0.10, 0.16, 0.02], [-0.24, 0.28, 0.03], [-0.36, 0.34, 0.04]],
      neck: 0.016,
      bulb: 0.042,
    },
    // 7. Lower-belly left curved drip
    {
      root: [-0.34, -0.46, 0.10],
      pts: [[0, 0, 0], [-0.08, -0.08, 0.02], [-0.16, -0.15, 0.03], [-0.24, -0.20, 0.03]],
      neck: 0.017,
      bulb: 0.044,
    },
    // 8. Lower-belly right curved drip
    {
      root: [0.36, -0.44, 0.10],
      pts: [[0, 0, 0], [0.09, -0.08, 0.02], [0.20, -0.15, 0.03], [0.30, -0.18, 0.03]],
      neck: 0.017,
      bulb: 0.044,
    },
    // 9. Mid-left horizontal cheek droplet bridge (prominent in Clip 5)
    {
      root: [-0.82, -0.02, 0.16],
      pts: [[0, 0, 0], [-0.18, 0.04, 0.03], [-0.36, 0.02, 0.04], [-0.50, -0.04, 0.04]],
      neck: 0.017,
      bulb: 0.046,
    },
  ];

  const arcs = [];
  for (const s of specs) {
    const geo = makeSplashPlumeGeo(
      s.pts.map((v) => new Vector3(v[0], v[1], v[2])),
      s.neck,
      s.bulb
    );
    ownedGeometries.add(geo);
    const mesh = new Mesh(geo, arcShellMat);
    const basePos = new Vector3(s.root[0], s.root[1], s.root[2]);
    mesh.position.copy(basePos);
    const tip = s.pts[s.pts.length - 1];
    const radialDir = new Vector3(tip[0], tip[1], tip[2] * 0.4).normalize();
    organismGroup.add(mesh);
    refractiveShells.push(mesh);
    arcs.push({ mesh, basePos, radialDir });
  }
  return arcs;
}

function makeCurvedCoralSegmentGeo() {
  // Unit-length S-curved liquid-chrome coral segment tapering smoothly so parent->child joints weld seamlessly
  const curve = new CatmullRomCurve3([
    new Vector3(0.0, 0.0, 0.0),
    new Vector3(0.115, 0.34, 0.035),
    new Vector3(-0.075, 0.68, -0.025),
    new Vector3(0.0, 1.0, 0.0),
  ]);
  const segs = 10;
  const radSegs = 8;
  const geo = new TubeGeometry(curve, segs, 0.112, radSegs, false);
  const pos = geo.attributes.position;
  const p = new Vector3();
  const c = new Vector3();
  const ringStride = radSegs + 1;
  for (let i = 0; i < pos.count; i++) {
    const ringIdx = Math.floor(i / ringStride);
    const t = Math.max(0, Math.min(1, ringIdx / segs));
    curve.getPoint(t, c);
    p.fromBufferAttribute(pos, i);
    const taper = 1.08 - 0.30 * t - 0.14 * Math.sin(t * Math.PI);
    p.sub(c).multiplyScalar(taper).add(c);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function generateCoralTree() {
  let seed = 7331;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const segments = [];
  const upAxis = new Vector3(0, 1, 0);

  function addBranch(parentIdx, rootPos, dir, len, plump, gen, maxGen, baseSpread) {
    const d = dir.clone().normalize();
    const quat = new Quaternion().setFromUnitVectors(upAxis, d);
    const roll = new Quaternion().setFromAxisAngle(d, rand() * Math.PI * 2);
    quat.premultiply(roll);
    const phase = rand() * Math.PI * 2;
    const isTerminal = gen >= maxGen;
    const myIdx = segments.length;
    segments.push({
      parentIdx,
      rootPos: rootPos ? rootPos.clone() : null,
      dir: d,
      len,
      plump,
      quat,
      gen,
      phase,
      // Flush weld at interior bifurcations (no elbow lumps), plump glossy mercury beads at terminal tips!
      beadMul: isTerminal ? 1.85 + 0.55 * rand() : 0.84,
      curTip: new Vector3(),
    });

    if (isTerminal) return;
    // Trifurcate at primary trunks (gen 0) and outer staghorn coral tips (gen 2) for lush bead-tipped fractal fans
    const childCount = gen === 0 || gen === 2 ? 3 : 2;
    const spread = baseSpread + gen * 0.09;

    const ref = Math.abs(d.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    const tangent = new Vector3().crossVectors(d, ref).normalize();
    const bitangent = new Vector3().crossVectors(d, tangent).normalize();

    for (let c = 0; c < childCount; c++) {
      const fanAngle =
        childCount === 3
          ? (c - 1) * spread * 0.88 + (rand() - 0.5) * 0.16
          : (c === 0 ? -1 : 1) * spread * (0.82 + 0.30 * rand());
      const zTilt = (rand() - 0.5) * 0.18;
      const childDir = d
        .clone()
        .multiplyScalar(Math.cos(fanAngle))
        .addScaledVector(tangent, Math.sin(fanAngle))
        .addScaledVector(bitangent, zTilt)
        .normalize();
      addBranch(
        myIdx,
        null,
        childDir,
        len * (0.62 + 0.10 * rand()),
        plump * 0.84,
        gen + 1,
        maxGen,
        baseSpread
      );
    }
  }

  // 1. 14 thick liquid-chrome arterial trunks subdividing into bead-tipped coral fans contained within the 16:9 viewport
  const outerRoots = 14;
  for (let i = 0; i < outerRoots; i++) {
    const ang = (i / outerRoots) * Math.PI * 2 + 0.08;
    const overCrystals = ang > 0.48 && ang < 1.02;
    const rx = Math.cos(ang) * 0.46;
    const ry = Math.sin(ang) * 0.32;
    const rz = overCrystals ? 0.14 : -0.02 + (rand() - 0.5) * 0.08;
    const dir = new Vector3(Math.cos(ang) * 1.22, Math.sin(ang) * 0.92, (rand() - 0.5) * 0.08).normalize();
    const len0 = 0.36 + 0.18 * Math.abs(Math.cos(ang));
    addBranch(-1, new Vector3(rx, ry, rz), dir, len0, 1.22, 0, 3, 0.58);
  }

  // 2. 12-fold ornate silver-chrome filigree mandala wreath around the central flower (Clip 4)
  const rosetteRoots = 12;
  for (let i = 0; i < rosetteRoots; i++) {
    const ang = (i / rosetteRoots) * Math.PI * 2 + Math.PI / 12;
    const rx = Math.cos(ang) * 0.30;
    const ry = Math.sin(ang) * 0.30 + 0.02;
    const dir = new Vector3(Math.cos(ang), Math.sin(ang), 0.05).normalize();
    addBranch(-1, new Vector3(rx, ry, 0.12), dir, 0.21, 1.25, 1, 3, 0.74);
  }

  // 3. Delicate curly chrome coral filigree cradles framing the 4 diagonal satellite flowers at branchDepth >= 2
  const satCenters = [
    [-0.78, 0.45],
    [-0.74, -0.47],
    [0.74, -0.47],
    [0.78, 0.45],
  ];
  for (let s = 0; s < satCenters.length; s++) {
    const [sx, sy] = satCenters[s];
    for (let j = 0; j < 6; j++) {
      const ang = (j / 6) * Math.PI * 2 + s * 0.4;
      const rx = sx + Math.cos(ang) * 0.23;
      const ry = sy + Math.sin(ang) * 0.23;
      const dir = new Vector3(Math.cos(ang), Math.sin(ang), 0.04).normalize();
      addBranch(-1, new Vector3(rx, ry, 0.16), dir, 0.14, 1.15, 2, 3, 0.72);
    }
  }

  return segments;
}

class ContinuumScenePass extends Pass {
  constructor(scene, camera, interiorTarget, refractiveShells, resolutionUniform) {
    super("ContinuumScenePass");
    this.needsSwap = false;
    this.scene = scene;
    this.camera = camera;
    this.interiorTarget = interiorTarget;
    this.refractiveShells = refractiveShells;
    this.resolutionUniform = resolutionUniform;
    this._savedVis = [];
  }

  render(renderer, inputBuffer) {
    this._savedVis.length = this.refractiveShells.length;
    for (let i = 0; i < this.refractiveShells.length; i++) {
      this._savedVis[i] = this.refractiveShells[i].visible;
      this.refractiveShells[i].visible = false;
    }

    this.resolutionUniform.value.set(this.interiorTarget.width, this.interiorTarget.height);
    renderer.setRenderTarget(this.interiorTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);
    renderer.render(this.scene, this.camera);

    for (let i = 0; i < this.refractiveShells.length; i++) {
      this.refractiveShells[i].visible = this._savedVis[i];
    }

    this.resolutionUniform.value.set(inputBuffer.width, inputBuffer.height);
    renderer.setRenderTarget(inputBuffer);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);
    renderer.render(this.scene, this.camera);
  }
}

export function createAlive3DEngine(gl, canvas, glbUrl) {
  const renderer = new WebGLRenderer({
    canvas,
    context: gl,
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.autoClear = false;
  renderer.setPixelRatio(1);

  const scene = new Scene();
  scene.background = new Color(0x000000);

  const camera = new PerspectiveCamera(28, 16 / 9, 0.1, 30);
  camera.position.set(0, 0.08, 4.72);
  camera.lookAt(0, 0.02, 0);

  const organismGroup = new Group();
  scene.add(organismGroup);

  const interiorTarget = new WebGLRenderTarget(480, 270, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    format: RGBAFormat,
    type: HalfFloatType,
    depthBuffer: true,
  });

  const u = {
    u_interiorTex: { value: interiorTarget.texture },
    u_resolution: { value: new Vector2(960, 540) },
    u_chrome: { value: 0.14 },
    u_heat: { value: 0 },
    u_whiteHot: { value: 0 },
    u_skin: { value: 0 },
    u_heartbeat: { value: 0.2 },
    u_viscosity: { value: 0.35 },
    u_crystals: { value: 0.32 },
    u_harmony: { value: 0.65 },
    u_strain: { value: 0 },
    u_phaseSlouch: { value: 0 },
    u_mudFog: { value: 0 },
    u_awakeGain: { value: 0.58 },
    u_eyeAwakeGain: { value: 0.74 },
    u_flowPh: { value: 0 },
    u_breath: { value: 0 },
    u_eyeOpen: { value: 0.54 },
    u_splitOffset: { value: 0 },
    u_veinGlow: { value: 0.18 },
    u_spiral: { value: 0 },
    u_spiralPh: { value: 0 },
    u_fieldGlow: { value: 0 },
    u_frostWarp: { value: 0 },
    u_latticeDissolve: { value: 0 },
    u_spinePulse: { value: new Vector2(0, 0) },
  };

  // Surrounding 3D frost-fractal space plane behind the creature (Clip 5)
  const fieldGeo = new PlaneGeometry(6.8, 3.8);
  const fieldMat = new ShaderMaterial({
    uniforms: {
      u_fieldGlow: u.u_fieldGlow,
      u_frostWarp: u.u_frostWarp,
      u_heat: u.u_heat,
      u_flowPh: u.u_flowPh,
      u_awakeGain: u.u_awakeGain,
      u_resolution: u.u_resolution,
    },
    vertexShader: FIELD_VERT,
    fragmentShader: FIELD_FRAG,
    depthWrite: false,
  });
  const fieldMesh = new Mesh(fieldGeo, fieldMat);
  fieldMesh.position.set(0, 0.02, -0.68);
  scene.add(fieldMesh);

  const cavernMat = new ShaderMaterial({
    uniforms: {
      u_chrome: u.u_chrome,
      u_veinGlow: u.u_veinGlow,
      u_heat: u.u_heat,
      u_whiteHot: u.u_whiteHot,
      u_heartbeat: u.u_heartbeat,
      u_viscosity: u.u_viscosity,
      u_crystals: u.u_crystals,
      u_splitOffset: u.u_splitOffset,
      u_fieldGlow: u.u_fieldGlow,
      u_spinePulse: u.u_spinePulse,
      u_mudFog: u.u_mudFog,
      u_awakeGain: u.u_eyeAwakeGain,
    },
    vertexShader: CAVERN_VERT,
    fragmentShader: CAVERN_FRAG,
    side: DoubleSide,
  });

  // partType: 0 = Convex Dome, 1 = Lotus Petals, 2 = Pupil Gem, 3 = Starburst Rays
  const makeFlowerMat = (spinDir, partType) =>
    new ShaderMaterial({
      uniforms: {
        u_spiral: u.u_spiral,
        u_spiralPh: u.u_spiralPh,
        u_spinDir: { value: spinDir },
        u_splitOffset: u.u_splitOffset,
        u_eyeOpen: u.u_eyeOpen,
        u_heat: u.u_heat,
        u_whiteHot: u.u_whiteHot,
        u_heartbeat: u.u_heartbeat,
        u_crystals: u.u_crystals,
        u_partType: { value: partType },
        u_mudFog: u.u_mudFog,
        u_eyeAwakeGain: u.u_eyeAwakeGain,
      },
      vertexShader: FLOWER_VERT,
      fragmentShader: FLOWER_FRAG,
      side: DoubleSide,
      blending: partType === 3 ? AdditiveBlending : NormalBlending,
      depthWrite: partType !== 3,
      transparent: partType === 3,
    });

  const domeLeftMat = makeFlowerMat(1.0, 0.0);
  const domeRightMat = makeFlowerMat(-1.0, 0.0);
  const petalLeftMat = makeFlowerMat(1.0, 1.0);
  const petalRightMat = makeFlowerMat(-1.0, 1.0);
  const pupilMat = makeFlowerMat(1.0, 2.0);
  const starburstMat = makeFlowerMat(1.0, 3.0);

  const crystalBankMat = new ShaderMaterial({
    uniforms: {
      u_interiorTex: u.u_interiorTex,
      u_resolution: u.u_resolution,
      u_crystals: u.u_crystals,
      u_heat: u.u_heat,
      u_whiteHot: u.u_whiteHot,
      u_strain: u.u_strain,
      u_spinePulse: u.u_spinePulse,
      u_mudFog: u.u_mudFog,
      u_awakeGain: u.u_awakeGain,
    },
    vertexShader: CRYSTAL_BANK_VERT,
    fragmentShader: CRYSTAL_BANK_FRAG,
  });

  const makeShellMat = (waveAmp, isBody, isArc, isCoral) =>
    new ShaderMaterial({
      uniforms: {
        u_interiorTex: u.u_interiorTex,
        u_resolution: u.u_resolution,
        u_chrome: u.u_chrome,
        u_heat: u.u_heat,
        u_whiteHot: u.u_whiteHot,
        u_skin: u.u_skin,
        u_heartbeat: u.u_heartbeat,
        u_viscosity: u.u_viscosity,
        u_crystals: u.u_crystals,
        u_harmony: u.u_harmony,
        u_strain: u.u_strain,
        u_phaseSlouch: u.u_phaseSlouch,
        u_mudFog: u.u_mudFog,
        u_awakeGain: u.u_awakeGain,
        u_veinGlow: u.u_veinGlow,
        u_splitOffset: u.u_splitOffset,
        u_fieldGlow: u.u_fieldGlow,
        u_latticeDissolve: u.u_latticeDissolve,
        u_flowPh: u.u_flowPh,
        u_breath: u.u_breath,
        u_eyeOpen: u.u_eyeOpen,
        u_waveAmp: { value: waveAmp },
        u_spinePulse: u.u_spinePulse,
        u_isBody: { value: isBody ? 1.0 : 0.0 },
        u_isArc: { value: isArc ? 1.0 : 0.0 },
        u_isCoral: { value: isCoral ? 1.0 : 0.0 },
      },
      vertexShader: SHELL_VERT,
      fragmentShader: SHELL_FRAG,
    });

  const bodyShellMat = makeShellMat(1.0, true, false, false);
  const bezelShellMat = makeShellMat(0.32, false, false, false);
  const arcShellMat = makeShellMat(0.38, false, true, false);
  const beadShellMat = makeShellMat(0.08, false, true, false);
  const coralMat = makeShellMat(0.0, false, false, true);

  const allMaterials = [
    fieldMat,
    cavernMat,
    domeLeftMat,
    domeRightMat,
    petalLeftMat,
    petalRightMat,
    pupilMat,
    starburstMat,
    crystalBankMat,
    bodyShellMat,
    bezelShellMat,
    arcShellMat,
    beadShellMat,
    coralMat,
  ];

  const refractiveShells = [];
  const ownedGeometries = new Set([fieldGeo]);

  const coralSegments = generateCoralTree();
  const branchGeo = makeCurvedCoralSegmentGeo();
  const tipBeadGeo = new SphereGeometry(1.0, 10, 8);
  ownedGeometries.add(branchGeo);
  ownedGeometries.add(tipBeadGeo);

  const coralBranchInst = new InstancedMesh(branchGeo, coralMat, coralSegments.length);
  const coralBeadInst = new InstancedMesh(tipBeadGeo, coralMat, coralSegments.length);
  coralBranchInst.instanceMatrix.setUsage(DynamicDrawUsage);
  coralBeadInst.instanceMatrix.setUsage(DynamicDrawUsage);
  coralBranchInst.frustumCulled = false;
  coralBeadInst.frustumCulled = false;
  organismGroup.add(coralBranchInst);
  organismGroup.add(coralBeadInst);
  refractiveShells.push(coralBranchInst, coralBeadInst);

  const SAT_POSITIONS = [
    new Vector3(-0.78, 0.45, 0.22),
    new Vector3(-0.74, -0.47, 0.22),
    new Vector3(0.74, -0.47, 0.22),
    new Vector3(0.78, 0.45, 0.22),
  ];

  const parts = {
    loaded: false,
    bodyShells: [],
    innerCavern: null,
    flowerLeft: new Group(),
    flowerRight: new Group(),
    flowerLeftOuter: null,
    flowerLeftInner: null,
    flowerRightOuter: null,
    flowerRightInner: null,
    satFlowers: [],
    starburst: null,
    crystals: [],
    arcs: createSplashPlumes(arcShellMat, ownedGeometries, refractiveShells, organismGroup),
    beads: [],
    beadInst: null,
  };

  const composer = new EffectComposer(renderer, {
    frameBufferType: HalfFloatType,
    depthBuffer: true,
    multisampling: 0,
  });
  const scenePass = new ContinuumScenePass(scene, camera, interiorTarget, refractiveShells, u.u_resolution);
  const bloom = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 0.78,
    luminanceSmoothing: 0.28,
    radius: 0.72,
    intensity: 0.76,
  });
  composer.addPass(scenePass);
  composer.addPass(new EffectPass(camera, bloom));

  let disposed = false;
  let width = 0;
  let height = 0;
  const abortCtrl = new AbortController();

  const tmpMat = new Matrix4();
  const tmpPos = new Vector3();
  const tmpScale = new Vector3();
  const idQuat = new Quaternion();

  const disposeMaterial = (mat) => {
    if (!mat) return;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (m && typeof m.dispose === "function") m.dispose();
      }
    } else if (typeof mat.dispose === "function") {
      mat.dispose();
    }
  };

  fetch(glbUrl, { signal: abortCtrl.signal })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} loading organism.glb`);
      return res.arrayBuffer();
    })
    .then(
      (buf) =>
        new Promise((resolve, reject) => {
          new GLTFLoader().parse(buf, "", resolve, reject);
        })
    )
    .then((gltf) => {
      const nodes = [];
      gltf.scene.traverse((child) => {
        if (child instanceof Mesh) nodes.push(child);
      });

      if (disposed) {
        for (const mesh of nodes) {
          if (mesh.geometry) mesh.geometry.dispose();
          disposeMaterial(mesh.material);
        }
        return;
      }

      organismGroup.add(parts.flowerLeft);
      organismGroup.add(parts.flowerRight);

      let bezelFlowerGeo = null;
      let domeFlowerGeo = null;
      let outerFlowerGeo = null;
      let innerFlowerGeo = null;
      let pupilFlowerGeo = null;
      let sharedBeadGeo = null;

      for (const mesh of nodes) {
        ownedGeometries.add(mesh.geometry);
        disposeMaterial(mesh.material);
        const name = mesh.name;
        const basePos = mesh.position.clone();
        const baseScale = mesh.scale.clone();
        const baseQuat = mesh.quaternion.clone();

        if (name === "Inner_Cavern") {
          mesh.material = cavernMat;
          parts.innerCavern = mesh;
          organismGroup.add(mesh);
        } else if (name === "Body_Shell" || name.startsWith("Body_Fold_")) {
          mesh.material = bodyShellMat;
          parts.bodyShells.push(mesh);
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else if (name.startsWith("Flower_Left_")) {
          parts.flowerLeft.position.set(0, basePos.y, 0.20);
          if (name.endsWith("_Bezel")) {
            mesh.material = bezelShellMat;
            mesh.position.set(0, 0, 0.03);
            bezelFlowerGeo = mesh.geometry;
            refractiveShells.push(mesh);
          } else if (name.endsWith("_Dome")) {
            mesh.material = domeLeftMat;
            mesh.position.set(0, 0, 0);
            domeFlowerGeo = mesh.geometry;
          } else if (name.endsWith("_Outer")) {
            mesh.material = petalLeftMat;
            mesh.position.set(0, 0, 0.032);
            parts.flowerLeftOuter = mesh;
            outerFlowerGeo = mesh.geometry;
          } else if (name.endsWith("_Inner")) {
            mesh.material = petalLeftMat;
            mesh.position.set(0, 0, 0.056);
            parts.flowerLeftInner = mesh;
            innerFlowerGeo = mesh.geometry;
          } else if (name.endsWith("_Pupil")) {
            mesh.material = pupilMat;
            mesh.position.set(0, 0, 0.088);
            pupilFlowerGeo = mesh.geometry;
          }
          parts.flowerLeft.add(mesh);
        } else if (name.startsWith("Flower_Right_")) {
          parts.flowerRight.position.set(0, basePos.y, 0.20);
          if (name.endsWith("_Bezel")) {
            mesh.material = bezelShellMat;
            mesh.position.set(0, 0, 0.03);
            refractiveShells.push(mesh);
          } else if (name.endsWith("_Dome")) {
            mesh.material = domeRightMat;
            mesh.position.set(0, 0, 0.002);
          } else if (name.endsWith("_Outer")) {
            mesh.material = petalRightMat;
            mesh.position.set(0, 0, 0.034);
            parts.flowerRightOuter = mesh;
          } else if (name.endsWith("_Inner")) {
            mesh.material = petalRightMat;
            mesh.position.set(0, 0, 0.058);
            parts.flowerRightInner = mesh;
          } else if (name.endsWith("_Pupil")) {
            mesh.material = pupilMat;
            mesh.position.set(0, 0, 0.089);
          }
          parts.flowerRight.add(mesh);
        } else if (name === "Flower_Starburst") {
          mesh.material = starburstMat;
          mesh.position.z = 0.26;
          parts.starburst = mesh;
          organismGroup.add(mesh);
        } else if (name.startsWith("Crystal_Bank_")) {
          mesh.material = crystalBankMat;
          const growthDir = new Vector3(0, 1, 0).applyQuaternion(baseQuat).normalize();
          parts.crystals.push({ mesh, basePos, growthDir });
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else if (name.startsWith("Liquid_Arc_")) {
          // Replaced by procedural radial pinched-neck teardrop splash plumes (createSplashPlumes)
          continue;
        } else if (name.startsWith("Glass_Bead_")) {
          sharedBeadGeo = mesh.geometry;
          parts.beads.push({ basePos, baseScale });
        } else {
          mesh.material = bodyShellMat;
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        }
      }

      if (sharedBeadGeo && parts.beads.length > 0) {
        const beadInst = new InstancedMesh(sharedBeadGeo, beadShellMat, parts.beads.length);
        beadInst.instanceMatrix.setUsage(DynamicDrawUsage);
        beadInst.frustumCulled = false;
        organismGroup.add(beadInst);
        refractiveShells.push(beadInst);
        parts.beadInst = beadInst;
      }

      if (bezelFlowerGeo && domeFlowerGeo && outerFlowerGeo && innerFlowerGeo && pupilFlowerGeo) {
        for (let k = 0; k < 4; k++) {
          const grp = new Group();
          grp.position.copy(SAT_POSITIONS[k]);
          const mBez = new Mesh(bezelFlowerGeo, bezelShellMat);
          mBez.position.z = 0.03;
          refractiveShells.push(mBez);
          const mDom = new Mesh(domeFlowerGeo, k % 2 === 0 ? domeLeftMat : domeRightMat);
          const mOut1 = new Mesh(outerFlowerGeo, petalLeftMat);
          mOut1.position.z = 0.032;
          const mOut2 = new Mesh(outerFlowerGeo, petalRightMat);
          mOut2.position.z = 0.034;
          mOut2.rotation.z = Math.PI / 12;
          const mIn = new Mesh(innerFlowerGeo, k % 2 === 0 ? petalRightMat : petalLeftMat);
          mIn.position.z = 0.056;
          const mPup = new Mesh(pupilFlowerGeo, pupilMat);
          mPup.position.z = 0.088;
          grp.add(mBez, mDom, mOut1, mOut2, mIn, mPup);
          grp.scale.setScalar(0);
          grp.visible = false;
          organismGroup.add(grp);
          parts.satFlowers.push({ group: grp, bezel: mBez, outer: mOut1, inner: mIn });
        }
      }

      parts.loaded = true;
    })
    .catch((err) => {
      if (!disposed && err?.name !== "AbortError") {
        console.warn("alive-3d: could not load organism.glb", err);
      }
    });

  return {
    render(state) {
      if (disposed) return;

      if (canvas.width !== width || canvas.height !== height) {
        width = Math.max(1, canvas.width);
        height = Math.max(1, canvas.height);
        renderer.setSize(width, height, false);
        composer.setSize(width, height, false);
        interiorTarget.setSize(Math.max(64, Math.floor(width * 0.50)), Math.max(64, Math.floor(height * 0.50)));
        u.u_resolution.value.set(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }

      if (!parts.loaded) {
        renderer.setRenderTarget(null);
        renderer.setClearColor(0x000000, 1);
        renderer.clear(true, true, false);
        return;
      }

      const awakeGain = 0.58 + 0.48 * state.awake;
      const eyeAwakeGain = 0.74 + 0.32 * state.awake;
      const latticeDissolve = Math.max(0, Math.min(1, (state.branchDepth - 1.8) / 1.9));

      u.u_chrome.value = state.chrome;
      u.u_heat.value = state.heat;
      u.u_whiteHot.value = state.whiteHot;
      u.u_skin.value = state.skin;
      u.u_heartbeat.value = state.heartbeat;
      u.u_viscosity.value = state.viscosity;
      u.u_crystals.value = state.crystals;
      u.u_harmony.value = state.harmony;
      u.u_strain.value = state.strain;
      u.u_phaseSlouch.value = state.phaseSlouch;
      u.u_mudFog.value = state.mudFog;
      u.u_awakeGain.value = awakeGain;
      u.u_eyeAwakeGain.value = eyeAwakeGain;
      u.u_flowPh.value = state.flowPh;
      u.u_breath.value = state.breath;
      u.u_eyeOpen.value = state.eyeOpen;
      u.u_veinGlow.value = state.veinGlow;
      u.u_spiral.value = state.spiral;
      u.u_spiralPh.value = state.spiralPh;
      u.u_fieldGlow.value = state.fieldGlow;
      u.u_frostWarp.value = state.frostWarp || 0;
      u.u_latticeDissolve.value = latticeDissolve;
      u.u_spinePulse.value.set(state.spinePos, state.spineGlow);

      fieldMesh.visible = state.fieldGlow > 0.01;

      const splitOffset = 0.36 * state.splitAmt;
      u.u_splitOffset.value = splitOffset;

      // 1. True 3D camera parallax
      const az = -state.camRotX * 0.84 + 0.048 * Math.sin(state.idlePh);
      const el = 0.05 + state.camRotY * 0.64 + 0.026 * Math.cos(state.idlePh * 1.3);
      const camDist = 4.72;
      camera.position.set(
        Math.sin(az) * Math.cos(el) * camDist,
        0.02 + Math.sin(el) * camDist,
        Math.cos(az) * Math.cos(el) * camDist
      );
      camera.lookAt(0, 0.01, 0);

      // 2. Body swell, wide stretch, flinch squash, sleep settle & phase slouch
      const bodySwell = 1.0 + 0.065 * state.breath + 0.026 * state.sleepBreath;
      const flinchSqY = Math.max(0.75, Math.min(1.25, 1.0 - 0.08 * state.flinch));
      const flinchSqXZ = 1.0 / Math.sqrt(flinchSqY);
      const stretchX = 1.0 + 0.38 * state.wingSpan * (1.0 - 0.65 * latticeDissolve);
      const stretchZ = 1.0 + 0.12 * state.wingSpan;

      organismGroup.scale.set(
        bodySwell * stretchX * flinchSqXZ,
        bodySwell * flinchSqY,
        bodySwell * stretchZ * flinchSqXZ
      );

      const trembleX = 0.024 * state.phaseSlouch * Math.sin(state.tremblePh);
      const floatY = 0.022 * Math.sin(state.idlePh * 1.15) * (1.0 - 0.70 * state.strain);
      organismGroup.position.set(
        trembleX,
        floatY - 0.06 * (1.0 - state.awake) - 0.13 * state.phaseSlouch,
        0
      );
      organismGroup.rotation.set(
        state.camRotY * 0.20,
        state.camRotX * 0.30,
        -0.10 * state.phaseSlouch
      );

      // Retract solid Body_Shell smoothly into the central coral hub at full fractal coral depth (Clip 4)
      const bodyScale = 1.0 - 0.56 * latticeDissolve;
      for (let i = 0; i < parts.bodyShells.length; i++) {
        parts.bodyShells[i].scale.setScalar(bodyScale);
      }
      if (parts.innerCavern) parts.innerCavern.scale.setScalar(1.0 - 0.48 * latticeDissolve);

      // 3. Always-Visible Cabochon Eye / Crystal Mandala Iris + Symmetric Twin Split + 4 Satellite Mandala Flowers
      const baseEyeScale = 0.78 - 0.12 * state.splitAmt - 0.05 * latticeDissolve;
      const flowerScale = baseEyeScale * (0.95 + 0.12 * state.heartbeat);
      const eyeVisScale = 0.88 + 0.14 * state.eyeOpen;
      const eyePosY = 0.04 + 0.04 * state.splitAmt - 0.02 * latticeDissolve;
      const gazeY = state.camRotX * 0.38;
      const gazeX = state.camRotY * 0.28;

      parts.flowerLeft.position.set(-splitOffset, eyePosY, 0.20);
      parts.flowerLeft.scale.setScalar(flowerScale * eyeVisScale);
      parts.flowerLeft.rotation.set(gazeX, gazeY, 0);

      if (state.splitAmt <= 0.06) {
        parts.flowerRight.visible = false;
      } else {
        parts.flowerRight.visible = true;
        const budScale = Math.max(0.01, Math.min(1.0, (state.splitAmt - 0.06) / 0.20));
        parts.flowerRight.position.set(splitOffset, eyePosY, 0.20 - 0.015 * (1.0 - budScale));
        parts.flowerRight.scale.setScalar(flowerScale * eyeVisScale * budScale);
        parts.flowerRight.rotation.set(gazeX, gazeY, 0);
      }

      const mergeAngleOffset = (Math.PI / 12) * (1.0 - state.splitAmt);
      const spin = state.flowPh * 0.14;
      if (parts.flowerLeftOuter) parts.flowerLeftOuter.rotation.z = spin;
      if (parts.flowerLeftInner) parts.flowerLeftInner.rotation.z = -spin * 1.35 + 0.26;
      if (parts.flowerRightOuter) parts.flowerRightOuter.rotation.z = -spin + mergeAngleOffset;
      if (parts.flowerRightInner) parts.flowerRightInner.rotation.z = spin * 1.35 + 0.26 + mergeAngleOffset;

      for (let k = 0; k < parts.satFlowers.length; k++) {
        const sat = parts.satFlowers[k];
        const bloomAmt = Math.max(0, Math.min(1, (state.extraFlowers - k * 0.25) / 3.0));
        if (bloomAmt <= 0.01) {
          sat.group.visible = false;
          sat.bezel.visible = false;
        } else {
          sat.group.visible = true;
          sat.bezel.visible = true;
          sat.group.scale.setScalar(bloomAmt * 0.56 * eyeVisScale * (0.96 + 0.09 * state.heartbeat));
          sat.group.rotation.set(gazeX * 0.8, gazeY * 0.8, 0);
          sat.outer.rotation.z = spin * (k % 2 === 0 ? 1.2 : -1.2) + k;
          sat.inner.rotation.z = -spin * (k % 2 === 0 ? 1.5 : -1.5);
        }
      }

      if (parts.starburst) {
        parts.starburst.visible = state.whiteHot > 0.04;
        if (parts.starburst.visible) {
          const starScale = 0.55 + 1.05 * state.whiteHot;
          parts.starburst.scale.setScalar(starScale);
          parts.starburst.rotation.z = -spin * 0.5;
        }
      }

      // 4. Axis 3: Full-Frame Thick Curved Liquid-Chrome Coral Lattice + Rosette Wreath + Connected Mercury Beads
      if (state.branchDepth <= 0.16) {
        coralBranchInst.visible = false;
        coralBeadInst.visible = false;
      } else {
        const latticeExpand = 1.0 + 0.16 * Math.max(0, state.branchDepth - 1.4);
        let activeCoral = 0;
        for (let i = 0; i < coralSegments.length; i++) {
          const seg = coralSegments[i];
          const gAmt = Math.max(0, Math.min(1, state.branchDepth - seg.gen));
          if (gAmt <= 0.02) continue;
          if (seg.parentIdx < 0) {
            const sway = 0.016 * Math.sin(state.flowPh + seg.phase);
            const rootFollow = seg.gen === 0 ? 0.72 + 0.28 * bodyScale : 1.0;
            tmpPos.set(seg.rootPos.x * rootFollow, seg.rootPos.y * rootFollow + sway, seg.rootPos.z);
          } else {
            tmpPos.copy(coralSegments[seg.parentIdx].curTip);
          }
          const curLen = seg.len * gAmt * latticeExpand;
          const xzScale = curLen * seg.plump * (0.55 + 0.45 * gAmt);
          tmpScale.set(xzScale, curLen, xzScale);
          tmpMat.compose(tmpPos, seg.quat, tmpScale);
          coralBranchInst.setMatrixAt(activeCoral, tmpMat);

          seg.curTip.copy(tmpPos).addScaledVector(seg.dir, curLen);
          const beadR = xzScale * 0.112 * seg.beadMul;
          tmpScale.set(beadR, beadR, beadR);
          tmpMat.compose(seg.curTip, seg.quat, tmpScale);
          coralBeadInst.setMatrixAt(activeCoral, tmpMat);
          activeCoral++;
        }
        coralBranchInst.count = activeCoral;
        coralBeadInst.count = activeCoral;
        coralBranchInst.visible = activeCoral > 0;
        coralBeadInst.visible = activeCoral > 0;
        if (activeCoral > 0) {
          coralBranchInst.instanceMatrix.needsUpdate = true;
          coralBeadInst.instanceMatrix.needsUpdate = true;
        }
      }

      // 5. Refractive Beveled Amethyst / Blood-Ruby Quartz Crystal Bank
      const crystalCoralScale = 1.0 - 0.16 * latticeDissolve;
      for (let i = 0; i < parts.crystals.length; i++) {
        const c = parts.crystals[i];
        const push = 0.16 * state.crystals;
        const shiver = state.strain > 0.38 ? 0.012 * state.strain * Math.sin(state.tremblePh * 1.7 + i * 2.3) : 0;
        c.mesh.position.set(
          (c.basePos.x + c.growthDir.x * push) * crystalCoralScale + shiver,
          (c.basePos.y + c.growthDir.y * push) * crystalCoralScale,
          c.basePos.z + c.growthDir.z * push - 0.08 * latticeDissolve
        );
        c.mesh.scale.set(crystalCoralScale, (1.0 + 0.26 * state.crystals) * crystalCoralScale, crystalCoralScale);
      }

      // 6. Radial Pinched-Neck Teardrop Liquid Splash Plumes (tucked inside body below effThrow = 0.18, smoothly emerging across 0.18..0.32)
      for (let i = 0; i < parts.arcs.length; i++) {
        const a = parts.arcs[i];
        const waveMod = 0.08 * Math.sin(state.flowPh * 1.15 + i * 1.73) * state.throwAmt;
        const effThrow = state.throwAmt + waveMod;
        if (effThrow <= 0.18) {
          a.mesh.visible = false;
        } else {
          a.mesh.visible = true;
          const tEmerge = Math.min(1.0, (effThrow - 0.18) / 0.14);
          const emerge = tEmerge * tEmerge * (3.0 - 2.0 * tEmerge);
          const stretch = Math.max(0.0, Math.min(1.22, (effThrow - 0.22) / 0.66));
          const rootShift = 0.08 * stretch - 0.22 * (1.0 - emerge);
          a.mesh.position.set(
            a.basePos.x + a.radialDir.x * rootShift,
            a.basePos.y + a.radialDir.y * rootShift,
            a.basePos.z + a.radialDir.z * rootShift
          );
          a.mesh.scale.setScalar((0.45 + 0.72 * stretch) * emerge);
        }
      }

      // 7. 36 Instanced Refractive / Ruby-Amber Orbiting Droplet Beads (1 instanced draw call)
      if (parts.beadInst) {
        const orbitSpan =
          (0.76 + 0.68 * state.droplets + 0.20 * state.wingSpan + 0.24 * Math.max(0, state.flinch)) *
          (0.84 + 0.16 * state.awake);
        const pulseScale = 1.0 + 0.24 * state.droplets + 0.10 * state.heartbeat;
        for (let i = 0; i < parts.beads.length; i++) {
          const b = parts.beads[i];
          const ang = state.beadPh * (i % 2 === 0 ? 1 : -0.82) + i * 2.39996;
          const ca = Math.cos(ang * 0.35);
          const sa = Math.sin(ang * 0.35);
          const bx = b.basePos.x * ca - b.basePos.z * sa * 0.35;
          const bz = b.basePos.z * ca + b.basePos.x * sa * 0.35;
          const bob = 0.045 * Math.sin(state.beadPh * 1.4 + i * 1.7);
          tmpPos.set(bx * orbitSpan, (b.basePos.y + bob) * orbitSpan, bz * orbitSpan);
          tmpScale.copy(b.baseScale).multiplyScalar(pulseScale);
          tmpMat.compose(tmpPos, idQuat, tmpScale);
          parts.beadInst.setMatrixAt(i, tmpMat);
        }
        parts.beadInst.instanceMatrix.needsUpdate = true;
      }

      // 8. Optical Mipmap Bloom
      bloom.intensity =
        (0.48 + 0.42 * state.heartbeat + 0.85 * state.whiteHot + 0.22 * Math.max(0, state.harmony - 0.45)) *
        (0.60 + 0.40 * state.awake) *
        (1.0 - 0.55 * state.mudFog);

      composer.render();
      renderer.resetState();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      abortCtrl.abort();
      coralBranchInst.dispose();
      coralBeadInst.dispose();
      if (parts.beadInst) parts.beadInst.dispose();
      for (const g of ownedGeometries) g.dispose();
      ownedGeometries.clear();
      for (const m of allMaterials) m.dispose();
      interiorTarget.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
