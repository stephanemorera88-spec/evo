// Source of creatures/alive-3d/engine.bundle.js.
// Rebuild with: node tools/3d-stack/alive3d-build.mjs
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NormalBlending,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BloomEffect, EffectComposer, EffectPass, Pass } from "postprocessing";

const COMMON_GLSL = `
float square(float x) { return x * x; }
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float mineralNoise(vec3 p) {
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
    float murkN = mineralNoise(worldPos * 2.8 + vec3(0.0, 1.4, 0.0));
    float fog = clamp(mudFog * lowMask * (0.65 + 0.55 * murkN), 0.0, 0.90);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(luma) * 0.52 + vec3(0.10, 0.105, 0.115), fog);
  }
  // Keep headroom for the narrow glints and post-process bloom.
  return col * awakeGain * 0.68;
}
`;

// Radial haze behind the body.
const FIELD_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FIELD_FRAG = `
uniform float u_fieldGlow;
uniform float u_heat;
uniform float u_awakeGain;
varying vec2 vUv;

void main() {
  vec2 q = (vUv - 0.5) * vec2(2.5, 2.3);
  float fade = 1.0 - smoothstep(0.24, 0.94, length(q));
  vec3 mist = mix(vec3(0.075, 0.26, 0.62), vec3(0.72, 0.25, 0.11), u_heat);
  gl_FragColor = vec4(mist * u_fieldGlow * fade * u_awakeGain, 1.0);
}
`;

const GLASS_GLSL = `
uniform float u_cool;
uniform float u_aperture;
uniform float u_resonance;

vec3 transmission() {
  // Absorb shorter wavelengths first as the filter closes.
  return mix(vec3(0.18, 0.09, 0.055), vec3(1.0), u_aperture);
}
`;

// Object-space orbit traps. Repeated reflection and magnification create
// families of related chambers at successively smaller scales.
const FOLDS_GLSL = `
${GLASS_GLSL}
uniform float u_twist;
uniform float u_filterPulse;
uniform vec4 u_fold; // depth, polyphony, angularity, wet mix
uniform float u_flowPh;

vec3 foldedMineral(vec2 p, float relief) {
  float depth = u_fold.x;
  float chord = u_fold.y;
  float facet = u_fold.z;
  float wet = u_fold.w;
  float tide = sin(0.24 * u_flowPh);
  float turn = 0.27 + 0.50 * depth + 0.29 * chord + 0.075 * tide;
  mat2 rot = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  float radius = length(p);
  float curl = radius * (0.24 + 1.65 * depth) + 0.14 * tide + relief * (0.18 + 0.35 * wet);
  curl += u_cool * depth * (0.85 * log(radius + 0.11) - 0.65 * sin(u_twist));
  vec2 q = mat2(cos(curl), sin(curl), -sin(curl), cos(curl)) * p;
  vec2 center = vec2(0.59 - 0.09 * chord, 0.39 + 0.07 * tide);
  float lace = 0.0;
  float body = 0.0;
  float echo = 0.0;
  float weight = 1.0;
  for (int i = 0; i < 5; ++i) {
    float layer = float(i);
    q = rot * (sqrt(q * q + vec2(0.002)) * 1.66 - center);
    vec2 a = abs(q);
    float d = mix(length(q), max(a.x, a.y) + 0.32 * min(a.x, a.y), facet);
    float ring = d - (0.31 + 0.09 * wet + 0.055 * chord);
    float px = max(0.002, fwidth(d));
    float show = weight * smoothstep(layer - 0.9, layer + 0.25, depth * 4.2);
    float sharp = show * (1.0 - smoothstep(0.09, 0.32, px));
    float w = 0.012 + 0.009 * facet;
    lace += sharp * (1.0 - smoothstep(w, w + px, abs(ring))) * w / (w + 0.35 * px);
    body += show * exp(-12.0 * abs(ring));
    echo += sharp * exp(-32.0 * abs(ring + 0.12 + 0.07 * wet));
    weight *= 0.82;
  }
  vec3 mineral = mix(vec3(0.008,0.46,0.60), vec3(0.33,0.027,0.62),
                     0.5 + 0.5 * sin(6.6 * radius + 1.75 * body + 2.8 * chord + tide));
  mineral = mix(mineral, vec3(1.12,0.48,0.09), u_warmth);
  mineral = mix(mineral, vec3(0.89,0.025,0.008), u_heat);
  vec3 glint = mix(vec3(0.23,0.75,0.96), vec3(1.18,0.46,0.085), max(u_warmth,u_heat));
  mineral = mix(mineral, mix(vec3(0.008, 0.62, 0.48), vec3(0.04, 0.12, 0.61),
                0.5 + 0.5 * sin(body * 2.6 + radius * 8.0)), u_cool * depth);
  glint = mix(glint, vec3(1.45, 0.78, 0.28), u_cool * depth);
  return mineral * (0.035 + 0.37 * body + echo * (0.12 + 0.45 * chord))
       + glint * (0.92 * lace + 0.21 * wet * echo);
}

// Adjacent integer harmonics meet without a seam at the polar cut.
float petalOrder(float angle, float chord) {
  float order = 2.0 + 4.0 * chord;
  float a = floor(order) * 2.0 * angle;
  return mix(cos(a), cos(a + 2.0 * angle), smoothstep(0.0, 1.0, fract(order)));
}

vec3 glassChambers(vec2 p, vec3 base, vec3 mineral) {
  float r = length(p);
  float a = r > 0.0001 ? atan(p.y, p.x) : 0.0;
  float depth = u_fold.x, chord = u_fold.y, facets = u_fold.z, wet = u_fold.w;
  float polygon = max(abs(p.x), abs(p.y)) + 0.35 * min(abs(p.x), abs(p.y));
  float d = mix(r, polygon, facets);
  float cut = cos(6.0 * a + 2.0 * d);
  float relief = 0.5 + 0.5 * cos(18.0 * d + 1.8 * cut);
  vec3 tint = mix(vec3(0.83, 0.44, 0.24), vec3(0.44, 0.90, 1.2), facets);
  // Let the opening pulse through without bleaching a held or closing filter.
  tint = mix(tint, vec3(1.0), 0.90 * max(u_filterPulse, 0.0));
  vec3 col = base * tint + vec3(0.018, 0.017, 0.067) * (0.5 + relief);
  // Faceted cleavage planes catch light at sharply changing angles.
  float prism = abs(fract(3.2 * d + 0.18 * cut) - 0.5);
  col += facets * mix(vec3(0.025, 0.18, 0.32), vec3(0.53, 0.92, 1.12),
                      exp(-19.0 * prism)) * (0.25 + 0.75 * relief);

  float arm = 3.0 * a - 6.0 * log(r + 0.11) - u_twist;
  float curl = 0.5 + 0.5 * cos(arm);
  col = mix(col, mineral * (0.75 + curl) + vec3(0.018, 0.36, 0.34) * curl * curl
                 + vec3(0.94, 0.54, 0.12) * pow(curl, 16.0), depth * 0.91);

  float lobe = petalOrder(a, chord);
  float radius = d + 0.10 * chord * lobe;
  float band = 6.2831853 * (radius * (2.4 + 2.8 * chord) - 0.25);
  float ribs = 0.5 + 0.5 * cos(band);
  vec3 opal = 0.54 + 0.45 * cos(vec3(0.4, 2.5, 4.7) + 9.0 * radius + lobe);
  col = mix(col, col * 0.40 + opal * (0.23 + 1.34 * pow(ribs, 4.0))
            + vec3(0.94, 0.50, 0.26) * pow(0.5 + 0.5 * lobe, 9.0), chord);

  float echo = 0.5 + 0.5 * cos(31.0 * d - 4.5 * wet + 0.85 * cut);
  col += wet * vec3(0.055, 0.31, 0.94) * (0.16 + 0.85 * pow(echo, 6.0));
  float ridge = 0.5 + 0.5 * cos(35.0 * r);
  vec3 spectrum = 0.55 + 0.45 * cos(vec3(0.0, 2.1, 4.2) + 14.0 * r);
  col += u_resonance * spectrum * (0.09 + 1.55 * pow(ridge, 12.0));
  return col * transmission();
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
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CAVERN_FRAG = `
uniform float u_warmth;
uniform float u_chrome;
uniform float u_veinGlow;
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_heartbeat;
uniform float u_viscosity;
uniform float u_crystals;
uniform vec2 u_spinePulse;
uniform float u_mudFog;
uniform float u_awakeGain;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vNormalW;

${COMMON_GLSL}

${FOLDS_GLSL}

// Recursive binary-forking dendritic root-tree vein network emerging from under the iris bezel(s)
float treeVeinNetwork(vec2 p, vec2 center) {
  vec2 d = p - center;
  float r = length(d) + 1e-4;
  float ang = length(d.xy) < 1e-6 ? 0.0 : atan(d.y, d.x);

  float curl1 = (mineralNoise(vec3(p * 2.7, 1.3)) - 0.5) * 0.78;
  float curl2 = (mineralNoise(vec3(p * 6.4, 3.7)) - 0.5) * 0.38;
  float curl3 = (mineralNoise(vec3(p * 14.0, 7.1)) - 0.5) * 0.18;

  // Tier 1: 8 primary arterial roots emerging from r = 0.24..0.58
  float a1 = ang + curl1 + r * 0.50;
  float t1 = pow(max(0.0, 1.0 - abs(sin(a1 * 4.0))), 16.0)
           * smoothstep(0.20, 0.34, r) * (1.0 - smoothstep(0.52, 0.88, r));

  // Tier 2: bifurcating secondary vessels (16 branches) over r = 0.30..0.84
  float a2 = a1 + curl2 - r * 0.82;
  float t2 = pow(max(0.0, 1.0 - abs(sin(a2 * 8.0))), 20.0)
           * smoothstep(0.28, 0.44, r) * (1.0 - smoothstep(0.68, 1.05, r));

  // Tier 3: fine forked dendritic twigs (32 branches) over r = 0.40..1.08
  float a3 = a2 + curl3 + r * 1.12;
  float t3 = pow(max(0.0, 1.0 - abs(sin(a3 * 16.0))), 24.0)
           * smoothstep(0.38, 0.56, r) * (1.0 - smoothstep(0.84, 1.18, r));

  // Tier 4: delicate terminal capillaries filling lower scalloped belly & side bays
  float t4 = pow(max(0.0, 1.0 - abs(sin((a3 + curl3 * 0.75) * 30.0))), 28.0)
           * smoothstep(0.48, 0.68, r) * (1.0 - smoothstep(0.95, 1.26, r));

  float pocketMask = 0.48 + 0.76 * smoothstep(0.18, 0.66, mineralNoise(vec3(p * 3.2 + vec2(0.4, -0.3), 2.5)));
  return (t1 * 1.45 + t2 * 1.18 + t3 * 0.88 + t4 * 0.56) * pocketMask;
}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = max(0.0, dot(N, V));

  // Deep jet-black obsidian cavity (never flat muddy brown!)
  float crag = mineralNoise(vLocalPos * 9.5);
  vec3 baseCol = mix(vec3(0.002, 0.003, 0.007), vec3(0.010, 0.009, 0.020), crag);

  // Starry mineral micro-sparkles deep in the side pockets
  float spark = pow(mineralNoise(vLocalPos * 42.0 + V * 1.2), 18.0) * smoothstep(0.38, 0.88, abs(vLocalPos.x));
  baseCol += mix(vec3(0.34, 0.88, 1.12), vec3(1.15, 0.44, 0.14), u_heat) * spark * 2.6;

  // Clear-glass internal crystalline caustics ONLY when u_chrome is low (albedo.jpg clear liquid glass end!)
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

  vec2 p = vec2(vLocalPos.x * 0.90, vLocalPos.y * 1.05);
  vec2 center = vec2(0.0, 0.04);
  p -= (p - center) * (0.18 * u_filterPulse);
  float veins = treeVeinNetwork(p, center);
  float rMin = length(p - center);
  float lfoSurge = exp(-square((rMin - u_spinePulse.x * 1.15) / 0.18)) * u_spinePulse.y;

  // Cool palette: electric emerald-cyan in lower belly, warm golden-amber in upper flanks & heavy bass!
  float amberRegion = smoothstep(-0.10, 0.26, p.y + 0.20 * sign(p.x)) * 0.76
                    + smoothstep(0.24, 0.74, abs(p.x)) * 0.38
                    + max(0.0, u_heartbeat - 0.40) * 1.05;
  vec3 coolVein = mix(
    vec3(0.06, 1.02, 0.82),
    vec3(1.32, 0.66, 0.08),
    clamp(amberRegion, 0.0, 1.0)
  );
  vec3 hotVein = mix(vec3(1.55, 0.14, 0.02), vec3(2.65, 1.30, 0.26), clamp(veins * 0.78 + u_whiteHot, 0.0, 1.0));
  vec3 veinCol = mix(coolVein, hotVein, smoothstep(0.0, 0.86, u_heat));
  veinCol = mix(veinCol, vec3(3.6, 3.1, 2.3), u_whiteHot * 0.65);

  float veinStrength = u_veinGlow * (0.90 + 1.05 * u_heartbeat) + lfoSurge * 2.15 + u_whiteHot * 2.1;
  vec3 col = baseCol + veinCol * veins * veinStrength * 2.35;
  col *= mix(vec3(1.0), vec3(1.38, 0.68, 0.27), u_warmth);
  col += vec3(0.46, 0.13, 0.015) * u_warmth * exp(-dot(p,p) * 1.8);

  // Refract the pattern with the cavity itself. Leave dark channels
  // between the ridges and let the old vein network show through.
  vec2 chamber = (p - center) * vec2(0.93, 1.35) + V.xy * vLocalPos.z * 0.35;
  vec3 mineral = foldedMineral(chamber, vLocalPos.z);
  vec3 molten = mix(col, mineral + col * 0.11, 0.96 * smoothstep(0.0, 0.76, u_fold.x));
  col = mix(molten, glassChambers(chamber, col, mineral), u_cool);
  col *= 0.72 + 0.28 * ndotv;
  col *= 1.0 + 0.65 * u_filterPulse;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 2. Convex 3D Crystal Cabochon Eye / Sacred-Geometry Lotus Mandala / Counter-Rotating Magma Vortex Core
// u_partType: 0.0 = Convex Cabochon Dome, 1.0 = Faceted Lotus Petals, 2.0 = Pupil Gem, 3.0 = Starburst Rays
const FLOWER_VERT = `
${GLASS_GLSL}
uniform vec4 u_fold;
uniform float u_spiral;
uniform float u_twist;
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

  // On 3D lotus petals (partType == 1), bloom outward with crystals/eyeOpen, and tuck cleanly inside the
  // convex cabochon dome under high heat * spiral so magma vortex spirals swirl unobstructed!
  if (u_partType > 0.5 && u_partType < 1.5) {
    float lotusBloom = 0.84 + 0.20 * u_crystals + 0.14 * max(0.0, u_eyeOpen - 0.54);
    float vortexRetract = 1.0 - 0.92 * smoothstep(0.18, 0.72, u_heat * u_spiral);
    float part = u_cool * clamp(0.56 * u_spiral + 0.36 * u_fold.y + 0.16 * u_aperture, 0.0, 1.0);
    p.xy *= lotusBloom * vortexRetract * (1.0 + 0.16 * part);
    p.z -= 0.075 * part;
    p.z -= 0.08 * smoothstep(0.18, 0.72, u_heat * u_spiral);

    if (r > 0.001) {
      float ang = (u_spiral * 3.8 * r + u_twist + 2.0 * r * part) * u_spinDir;
      float ca = cos(ang);
      float sa = sin(ang);
      p.xy = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
    }
  }

  float openScale = mix(0.72 + 0.32 * u_eyeOpen, 1.0, u_cool);
  p.xy *= openScale;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FLOWER_FRAG = `
uniform float u_warmth;
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_heartbeat;
uniform float u_crystals;
uniform float u_spiral;
uniform float u_spiralPh;
uniform float u_warpLight;
uniform float u_firstRing;
uniform float u_spinDir;
uniform float u_partType;
uniform float u_mudFog;
uniform float u_eyeAwakeGain;

varying vec3 vRawPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vRadial;

${COMMON_GLSL}

${FOLDS_GLSL}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(1.0 - ndotv, 2.4);

  float bassWarm = clamp((u_heartbeat - 0.38) * 1.65, 0.0, 1.0) * (1.0 - u_heat);

  // Part 3: Additive Starburst Rays
  if (u_partType > 2.5) {
    float rStar = clamp(length(vRawPos.xy) / 0.72, 0.0, 1.0);
    float rayFade = pow(max(0.0, 1.0 - rStar), 2.0);
    vec3 rayCol = mix(
      mix(vec3(0.55, 0.92, 1.45), vec3(1.95, 1.18, 0.30), bassWarm),
      vec3(3.4, 2.4, 1.5),
      u_heat
    );
    float burstGain = max(0.0, u_heartbeat - 0.38) * 1.25 + u_whiteHot * 2.8;
    vec3 col = applyMudAndAwake(rayCol * rayFade * burstGain, vWorldPos, u_mudFog, u_eyeAwakeGain);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Part 2: 3D Pupil Cabochon (deep velvet dark pupil ringed by cyan/gold iris rim, igniting on bass or white-hot!)
  if (u_partType > 1.5) {
    float rPup = clamp(length(vRawPos.xy) / 0.088, 0.0, 1.0);
    float pupilRing = smoothstep(0.46, 0.94, rPup);
    float hotVortexCore = smoothstep(0.25, 0.85, u_heat * u_spiral);
    float centerFire = exp(-rPup * rPup * 6.5) * (0.12 + 1.85 * bassWarm + 2.4 * hotVortexCore + 2.8 * u_whiteHot);

    vec3 coolRim = mix(vec3(0.32, 0.96, 1.45), vec3(1.95, 1.15, 0.25), bassWarm);
    vec3 hotRim = vec3(2.5, 0.88, 0.18);
    vec3 darkVelvet = vec3(0.008, 0.006, 0.018);

    // Glossy cornea pinpoint glint on the pupil lens
    vec3 L1 = normalize(vec3(-0.36, 0.68, 0.82));
    float glint = pow(max(0.0, dot(N, normalize(L1 + V))), 140.0) * 1.65;

    vec3 col = darkVelvet
             + mix(coolRim, hotRim, u_heat) * pupilRing * (0.85 + 0.85 * u_heartbeat)
             + mix(vec3(1.4, 1.1, 1.5), vec3(3.8, 3.1, 2.2), max(bassWarm, u_heat)) * centerFire
             + vec3(1.1, 1.2, 1.4) * glint;
    col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_eyeAwakeGain);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  float r = vRadial;
  float ang = length(vRawPos.xy) < 1e-6 ? 0.0 : atan(vRawPos.y, vRawPos.x);

  // Sacred-geometry crystal mandala lattice + radial crystalline iris fibers
  float lotusArcA = abs(sin(6.0 * ang + r * 6.4));
  float lotusArcB = abs(sin(6.0 * ang - r * 6.4));
  float lotusArcC = abs(sin(12.0 * ang));
  float filigreeA = pow(max(0.0, 1.0 - lotusArcA), 9.0);
  float filigreeB = pow(max(0.0, 1.0 - lotusArcB), 9.0);
  float ringFiligree = exp(-square((r - 0.56) / 0.032)) + exp(-square((r - 0.82) / 0.028));
  float mandalaLines = clamp((filigreeA + filigreeB) * 0.85 + ringFiligree * 0.55, 0.0, 1.4)
                     * smoothstep(0.18, 0.34, r) * (1.0 - smoothstep(0.88, 0.99, r));

  // Fine radial iris crystal fibers strongest in the inner iris zone (r = 0.22..0.72)
  float irisFibers = (0.55 + 0.45 * cos(ang * 36.0 + sin(r * 14.0) * 0.6))
                   * (0.65 + 0.35 * (1.0 - lotusArcC))
                   * smoothstep(0.18, 0.30, r);

  // Deep translucent jewel glass base (dark sapphire & rich amethyst, NEVER opaque pastel purple!)
  vec3 deepJewel = mix(
    vec3(0.03, 0.07, 0.22),
    vec3(0.16, 0.04, 0.34),
    smoothstep(0.25, 0.85, r)
  );
  // Subtle bezel shadow vignette at r -> 1.0 so the iris sits recessed inside its chrome collar
  float bezelVignette = 1.0 - 0.68 * smoothstep(0.78, 1.0, r);

  vec3 irisFiberCol = mix(vec3(0.20, 0.72, 1.25), vec3(0.68, 0.36, 1.22), smoothstep(0.25, 0.78, r));
  vec3 filigreeCol = mix(vec3(0.62, 0.96, 1.48), vec3(1.12, 0.82, 1.45), r);

  vec3 coolCore = deepJewel
                + irisFiberCol * irisFibers * (0.52 + 0.38 * u_crystals)
                + filigreeCol * mandalaLines * (0.58 + 0.75 * u_crystals);

  // Bass swells a molten amber plasma orb with golden filigree
  if (bassWarm > 0.01) {
    float plasma = mineralNoise(vec3(vRawPos.xy * 7.5, u_heartbeat * 2.5));
    float goldFilaments = pow(max(0.0, 1.0 - abs(sin(ang * 7.0 + plasma * 3.4 - r * 5.0))), 7.0);
    vec3 amberOrb = mix(vec3(0.26, 0.07, 0.01), vec3(1.75, 0.88, 0.14), clamp(plasma * 0.85 + goldFilaments * 0.85, 0.0, 1.0));
    amberOrb += vec3(2.2, 1.45, 0.45) * exp(-r * r * 4.2) * bassWarm;
    coolCore = mix(coolCore, amberOrb + vec3(1.6, 1.0, 0.3) * mandalaLines * 0.5, bassWarm * 0.86);
  }

  // Hot variation: a red iris vein ring at low spiral, swirling into molten logarithmic vortex
  // spirals as u_spiral rises
  float logR = log(r + 0.085);
  float spAng1 = ang * 2.0 - logR * 5.6 * u_spinDir - u_spiralPh * 2.2 * u_spinDir;
  float spAng2 = ang * 4.0 - logR * 11.2 * u_spinDir - u_spiralPh * 4.4 * u_spinDir + 0.8;
  float arm1 = pow(0.5 + 0.5 * cos(spAng1), 3.6);
  float arm2 = pow(0.5 + 0.5 * cos(spAng2), 6.0) * 0.65;
  float vortexArms = clamp(arm1 + arm2, 0.0, 1.2) * smoothstep(0.06, 0.22, r) * (1.0 - smoothstep(0.84, 0.99, r));

  // Red vein-iris when u_heat is high but u_spiral is low
  float hotIrisVein = pow(max(0.0, 1.0 - abs(sin(ang * 10.0 + sin(r * 16.0) * 0.7))), 8.0) * smoothstep(0.18, 0.35, r);
  float hotRing = exp(-square((r - 0.52) / 0.11));
  float hotPattern = mix(clamp(hotRing * 0.85 + hotIrisVein * 0.95, 0.0, 1.2), vortexArms * 1.25, smoothstep(0.15, 0.75, u_spiral));

  vec3 hotCore = mix(vec3(0.025, 0.003, 0.004), vec3(1.65, 0.18, 0.02), clamp(hotPattern, 0.0, 1.0));
  hotCore += vec3(2.55, 1.32, 0.24) * pow(clamp(hotPattern, 0.0, 1.0), 2.4) * 0.95;
  hotCore += vec3(2.2, 0.95, 0.22) * exp(-r * r * 11.0) * (0.45 + 0.75 * u_spiral);
  hotCore += vec3(2.9, 2.4, 1.7) * u_whiteHot * (1.05 - r * 0.55);

  vec3 col = mix(coolCore, hotCore, smoothstep(0.0, 0.86, u_heat));

  // Chords subdivide the iris into concentric, scalloped chambers.
  float radial = r + 0.045 * u_fold.y * sin(6.0 * ang + u_twist);
  float bands = 0.5 + 0.5 * cos(6.2831853 * radial * (2.0 + 4.0 * u_fold.y));
  // The facets displace the mineral image beneath the translucent petals.
  vec2 lens = vRawPos.xy / 0.365;
  if (u_partType > 0.5) lens += u_cool * N.xy * (0.055 + 0.06 * u_fold.w);
  vec3 gem = foldedMineral(lens, vRawPos.z * 4.0);
  gem += filigreeCol * pow(bands, 5.0) * u_fold.y * 0.34;
  float mask = smoothstep(0.16, 0.31, r) * (1.0 - smoothstep(0.82, 1.0, r));
  col = mix(col, gem + 0.09 * col, mask * smoothstep(0.0, 0.72, u_fold.x));

  // On 3D faceted lotus petals (partType == 1), accentuate jewel facet edges and translucent glass depth
  if (u_partType > 0.5) {
    float edgeCatch = clamp(length(fwidth(vNormalW)) * 1.4, 0.0, 1.0);
    vec3 edgeCol = mix(
      mix(vec3(0.68, 0.94, 1.48), vec3(1.95, 1.25, 0.42), bassWarm),
      vec3(2.2, 0.95, 0.28),
      u_heat
    );
    // Keep petal interiors dark-translucent jewel glass with crisp bright edges!
    col = col * (0.46 + 0.65 * fres) + edgeCol * (edgeCatch * 0.62 + pow(fres, 1.7) * 0.48);
  } else {
    col *= bezelVignette;
  }

  // Glossy 3D curved cabochon / crystal facet studio specular highlights
  vec3 L1 = normalize(vec3(-0.38, 0.72, 0.78));
  vec3 L2 = normalize(vec3(0.55, -0.35, 0.75));
  float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), u_partType < 0.5 ? 110.0 : 64.0);
  float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 36.0);
  float ridges = ringFiligree + exp(-square((r - 0.69) / 0.024));
  col += vec3(0.32, 1.15, 1.65) * ridges * u_resonance;
  col += mix(vec3(0.82, 0.96, 1.38), vec3(2.2, 1.4, 0.65), max(bassWarm, u_heat))
       * (spec1 * 1.45 + spec2 * 0.42);

  vec3 jewel = glassChambers(lens, col, gem);
  jewel += vec3(0.02, 0.60, 0.57) * vortexArms * u_spiral * u_aperture;
  float lid = smoothstep(0.12 + 0.78 * u_aperture, 0.36 + 0.87 * u_aperture, abs(lens.y));
  float localCool = u_cool;
  if (u_firstRing > 0.0) {
    float ringCool = max(u_cool, 0.78 * u_firstRing);
    vec2 q = vRawPos.xy / 0.365;
    if (u_partType > 0.5) q += ringCool * N.xy * (0.055 + 0.06 * u_fold.w);
    float qr = length(q);
    float qa = qr > 0.0001 ? atan(q.y, q.x) : 0.0;
    float qPoly = max(abs(q.x), abs(q.y)) + 0.35 * min(abs(q.x), abs(q.y));
    float qd = mix(qr, qPoly, u_fold.z);
    float lobe = petalOrder(qa, max(u_fold.y, 0.25));
    float rad = qd + 0.052 * lobe;
    float innerZone = smoothstep(0.19, 0.28, rad) * (1.0 - smoothstep(0.51, 0.69, rad));
    float ribs = 0.5 + 0.5 * cos(6.2831853 * (rad * 2.75 - 0.25));
    float hue = 2.85 - 10.3 * (rad - 0.27) - 0.44 * lobe;
    vec3 opal = 0.54 + 0.45 * cos(vec3(0.4, 2.5, 4.7) + hue);
    float throat = exp(-square((rad - 0.30) / 0.047));
    vec3 ringChamber = (col * 0.39 + opal * (0.22 + 1.22 * pow(ribs, 3.6))
                      + vec3(0.10, 0.77, 0.73) * throat * 0.40
                      + vec3(0.94, 0.50, 0.26) * pow(0.5 + 0.5 * lobe, 7.2) * (0.32 + 0.62 * ribs)) * transmission();
    float openAmt = u_firstRing * innerZone;
    jewel = mix(jewel, ringChamber, openAmt * 0.81);
    localCool = max(localCool, 0.76 * openAmt);
  }
  float petalCool = localCool;
  if (u_warpLight > 0.0) {
    if (u_partType < 0.5) {
      localCool = max(localCool, 0.82 * u_warpLight);
      float armLift = pow(clamp(vortexArms, 0.0, 1.2), 1.35);
      jewel += u_warpLight * mask * ((vec3(0.02, 0.46, 0.45) + gem * 0.52) * armLift * u_aperture
                                   + coolCore * 0.24 * (1.0 - smoothstep(0.0, 0.72, vortexArms)));
    } else {
      petalCool = max(petalCool, 0.76 * u_warpLight);
      float outerFacet = mask * smoothstep(0.22, 0.68, r);
      vec3 crystalHold = coolCore * (0.68 + 0.74 * fres);
      jewel = mix(jewel, crystalHold * transmission(), u_warpLight * outerFacet * 0.76);
      col = mix(col, crystalHold + col * 0.36, u_warpLight * outerFacet * 0.66 * (1.0 - lid));
    }
  }
  col = mix(col, jewel * (1.0 - 0.92 * lid), localCool);
  col *= 1.0 + 0.65 * u_filterPulse;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_eyeAwakeGain);
  float opacity = u_partType > 0.5 ? mix(1.0, 0.24 + 0.40 * fres, petalCool) : 1.0;
  gl_FragColor = vec4(col, opacity);
}
`;

// 3. Deep Translucent Amethyst / Ruby Beveled Quartz Crystal Bank Shader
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
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vViewNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CRYSTAL_BANK_FRAG = `
uniform vec2 u_crown;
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
  // Subtle natural quartz growth striations + organic crystal curvature so facets never look like flat paper slabs!
  float stria = sin(vLocalPos.y * 88.0 + mineralNoise(vLocalPos * 12.0) * 3.0) * 0.035;
  vec3 N = normalize(vNormalW + vec3(0.0, stria, 0.0) + (mineralNoise(vLocalPos * 18.0) - 0.5) * 0.06);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fres = pow(1.0 - ndotv, 2.6);

  // Smooth rounded bevel-ridge catchlight from weighted-normal curvature
  float ridgeCatch = smoothstep(0.08, 0.42, length(fwidth(vNormalW)) * 1.6);

  vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), u_resolution);
  vec2 refr = (vViewNormal.xy + vec2(stria * 0.4)) * (0.085 + 0.035 * (1.0 - ndotv));
  vec3 bgRefr = vec3(
    texture2D(u_interiorTex, clamp(screenUv - refr * 1.28, 0.002, 0.998)).r,
    texture2D(u_interiorTex, clamp(screenUv - refr, 0.002, 0.998)).g,
    texture2D(u_interiorTex, clamp(screenUv - refr * 0.72, 0.002, 0.998)).b
  );

  // Parallax 3D internal fracture/cleavage planes & glowing internal caustic ray inside clear quartz
  vec3 refrRay = refract(-V, N, 1.0 / 1.64);
  vec3 innerPt = vLocalPos * 16.0 + refrRay * 2.2;
  float plane1 = pow(max(0.0, 1.0 - abs(sin(dot(innerPt, vec3(0.74, 0.32, 0.58)) + mineralNoise(innerPt * 0.4) * 1.4))), 10.0);
  float plane2 = pow(max(0.0, 1.0 - abs(cos(dot(innerPt * 1.35, vec3(-0.56, 0.45, 0.70))))), 14.0);
  float innerCleavage = (plane1 * 0.95 + plane2 * 0.75) * (0.35 + 0.65 * ndotv);
  float innerCore = exp(-vCoreDist * vCoreDist * 2.4) * (1.15 - 0.50 * vTipFactor);

  // Beer-Lambert volumetric crystal glass absorption (deep clear center, luminous edges & root caustics)
  float pathLen = mix(1.5, 0.45, fres) * (1.1 - 0.5 * vTipFactor);
  vec3 coolTransmit = exp(-pathLen * vec3(1.55, 2.20, 0.45));
  vec3 hotTransmit = exp(-pathLen * vec3(0.32, 2.40, 2.55));
  vec3 transmit = mix(coolTransmit, hotTransmit, u_heat);

  vec3 coolRootGlow = vec3(0.14, 0.94, 1.32) * exp(-vTipFactor * 3.4);
  vec3 coolInnerLight = mix(vec3(0.62, 0.24, 1.28), vec3(1.02, 0.74, 1.56), vTipFactor)
                      * (innerCore * 0.72 + innerCleavage * 1.35);

  vec3 hotRootGlow = vec3(1.65, 0.26, 0.04) * exp(-vTipFactor * 3.2);
  vec3 hotInnerLight = mix(vec3(1.48, 0.09, 0.08), vec3(2.45, 0.96, 0.26), vTipFactor)
                     * (innerCore * 0.82 + innerCleavage * 1.45);

  vec3 glassBody = bgRefr * transmit * 1.15 + transmit * 0.14;
  vec3 innerGlow = (mix(coolRootGlow, hotRootGlow, u_heat) + mix(coolInnerLight, hotInnerLight, u_heat))
                 * (0.52 + 0.95 * u_crystals);

  // Smooth wet-quartz studio environment reflection + sharp bevel glints
  vec3 R = reflect(-V, N);
  float envBand = exp(-square((R.y - 0.24 + 0.18 * R.x) / 0.14)) * 0.85
                + pow(max(0.0, dot(R, normalize(vec3(-0.35, 0.86, 0.38)))), 14.0) * 1.15;

  vec3 L1 = normalize(vec3(-0.48, 0.82, 0.58));
  vec3 L2 = normalize(vec3(0.74, 0.48, -0.35));
  float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), 110.0);
  float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 64.0);

  vec3 rimTint = mix(vec3(0.84, 0.68, 1.48), vec3(2.15, 0.58, 0.26), u_heat);
  vec3 ridgeCol = mix(vec3(1.05, 0.96, 1.55), vec3(2.45, 1.25, 0.55), u_heat);
  float tipFlare = max(0.0, u_crystals - 0.32) * 1.45 * smoothstep(0.65, 1.0, vTipFactor);

  vec3 col = glassBody
           + innerGlow
           + rimTint * (fres * (0.85 + 0.55 * u_crystals) + envBand * (0.22 + 0.55 * fres))
           + ridgeCol * ridgeCatch * (0.48 + 0.45 * u_crystals)
           + mix(vec3(1.12, 1.08, 1.48), vec3(2.55, 1.65, 0.90), u_heat) * (spec1 * 2.1 + spec2 * 1.1 + tipFlare);

  float s = dot(vWorldPos, normalize(vec3(0.74, 0.58, 0.12)));
  float pulse = exp(-square((s - mix(-1.2, 1.25, u_spinePulse.x)) / 0.28)) * u_spinePulse.y;
  col += mix(vec3(0.50, 0.92, 1.40), vec3(2.0, 0.75, 0.25), u_heat) * pulse * 0.85;

  float crown = 0.5 + 0.5 * cos(6.2831853 * (u_crown.x - 0.65 * s));
  col += vec3(0.16, 1.0, 0.68) * pow(crown, 6.0) * u_crown.y;
  float strainShimmer = smoothstep(0.45, 0.95, u_strain);
  if (strainShimmer > 0.005) {
    col += vec3(0.85, 0.85, 1.15) * pow(mineralNoise(vWorldPos * 26.0), 6.0) * strainShimmer * 0.65;
  }

  col += vec3(1.5, 1.15, 0.85) * u_whiteHot * 0.45 * vTipFactor;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 4. Refractive folded shell, iris collar, liquid tips and glass beads
const SHELL_VERT = `
${GLASS_GLSL}
uniform float u_flowPh;
uniform float u_viscosity;
uniform float u_breath;
uniform float u_strain;
uniform float u_waveAmp;
uniform float u_bend;
uniform vec4 u_fold;
uniform float u_eyeOpen;

varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;

void main() {
  float stiff = 1.0 - 0.68 * u_strain;
  float amp = u_waveAmp * (0.013 + 0.022 * u_viscosity + 0.017 * u_breath) * stiff;

  vec3 pos = position;
  vec3 shapeNormal = normal;
  if (u_waveAmp > 0.85) {
    float socketMask = exp(-dot(pos.xy * vec2(0.85, 1.35), pos.xy * vec2(0.85, 1.35)) * 1.6) * smoothstep(-0.05, 0.25, pos.z);
    float lid = (u_eyeOpen - 0.54) * 0.24 - u_cool * 0.27 * (1.0 - u_aperture);
    pos.y += tanh(12.0 * pos.y) * lid * socketMask;
    // Broad S-curve and rolling shoulders. Include the shear derivative
    // in the normals so the glass highlights follow the changing contour.
    float x = pos.x;
    float phase = 2.9 * x + 0.34 * u_flowPh;
    // Smoothly turn the lateral tips inward as the chambers deepen.
    float tip = max(0.0, abs(x) - 0.72);
    float tuck = 0.19 + 0.33 * u_fold.x;
    pos.x -= sign(x) * tuck * tip * tip;
    float lobe = 0.069 * u_fold.x;
    float sway = 0.083 * u_bend * sin(0.28 * u_flowPh);
    pos.y += sway * sin(2.1 * x) + lobe * (cos(phase) - cos(0.34 * u_flowPh));
    shapeNormal.x -= normal.y * (2.1 * sway * cos(2.1 * x) - 2.9 * lobe * sin(phase));
    shapeNormal.x /= max(0.12, 1.0 - 2.0 * tuck * tip);
  }

  float ph1 = pos.x * 2.8 - pos.y * 2.3 + pos.z * 1.8 - u_flowPh * 1.25;
  float ph2 = pos.x * 4.8 + pos.y * 3.9 - pos.z * 3.0 + u_flowPh * 1.75;
  float disp = sin(ph1) * amp + cos(ph2) * (amp * 0.34);

  shapeNormal = normalize(shapeNormal);
  vec3 displaced = pos + shapeNormal * disp;
  // Even the smallest wave (a bead at full strain) has amplitude 0.000416.
  vec3 grad = vec3(
    cos(ph1) * 2.9 * amp - sin(ph2) * 5.1 * amp * 0.36,
    -cos(ph1) * 2.4 * amp - sin(ph2) * 4.2 * amp * 0.36,
    cos(ph1) * 1.9 * amp + sin(ph2) * 3.2 * amp * 0.36
  );
  vec3 pertNormal = normalize(shapeNormal - (grad - shapeNormal * dot(shapeNormal, grad)) * 0.85);

  vec4 localPos = vec4(displaced, 1.0);
  vec4 wp = modelMatrix * localPos;
  vWorldPos = wp.xyz;
  mat3 normalMatW = transpose(inverse(mat3(modelMatrix)));
  vNormalW = normalize(normalMatW * pertNormal);
  vViewNormal = normalize(mat3(viewMatrix) * vNormalW);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHELL_FRAG = `
uniform float u_wingSpan;
${GLASS_GLSL}
uniform sampler2D u_interiorTex;
uniform vec2 u_resolution;
uniform float u_chrome;
uniform float u_heat;
uniform float u_whiteHot;
uniform float u_heartbeat;
uniform float u_viscosity;
uniform float u_crystals;
uniform float u_harmony;
uniform float u_strain;
uniform float u_phaseSlouch;
uniform float u_mudFog;
uniform float u_awakeGain;
uniform vec2 u_spinePulse;
uniform float u_isArc;
uniform vec4 u_fold;

varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;

${COMMON_GLSL}

// High-contrast dark-studio liquid mercury environment reflection (deep obsidian core + crisp silver/gold/cyan bands)
vec3 sampleStudioEnv(vec3 R, float heat, float harmony, float rough) {
  float sharp = 1.0 - 0.52 * rough;
  float topSoftbox = pow(max(0.0, dot(R, normalize(vec3(-0.22, 0.88, 0.42)))), mix(18.0, 5.0, rough));
  float upperStrip = exp(-square((R.y - 0.28 + 0.16 * R.x) / mix(0.068, 0.22, rough))) * smoothstep(-0.25, 0.65, R.z);
  float lowerStrip = exp(-square((R.y + 0.44 - 0.18 * R.x) / mix(0.082, 0.25, rough))) * smoothstep(-0.30, 0.60, R.z);
  float leftWarm = pow(max(0.0, dot(R, normalize(vec3(-0.82, -0.18, 0.54)))), 8.0);
  float rightCool = pow(max(0.0, dot(R, normalize(vec3(0.76, 0.52, 0.38)))), 7.0);

  vec3 coolSilver = vec3(1.06, 1.12, 1.24);
  vec3 coolStrip = vec3(1.14, 1.18, 1.28);
  vec3 coolCyanLow = vec3(0.24, 0.68, 0.92);
  vec3 coolAmberBounce = vec3(1.08, 0.64, 0.18);
  vec3 coolVioletBounce = mix(vec3(0.58, 0.38, 1.12), vec3(0.78, 0.52, 1.28), harmony);

  vec3 hotSilver = vec3(0.42, 0.40, 0.46);
  vec3 hotStrip = vec3(1.05, 0.36, 0.16);
  vec3 hotLow = vec3(1.12, 0.20, 0.04);
  vec3 hotLeft = vec3(1.45, 0.18, 0.03);
  vec3 hotRight = vec3(1.32, 0.08, 0.12);

  vec3 env = vec3(0.010, 0.013, 0.022) * (1.0 - 0.75 * heat);
  env += mix(coolSilver, hotSilver, heat) * topSoftbox * 1.38 * sharp;
  env += mix(coolStrip, hotStrip, heat * 0.78) * upperStrip * 1.32 * sharp;
  env += mix(coolCyanLow, hotLow, heat) * lowerStrip * 0.78 * sharp;
  env += mix(coolAmberBounce, hotLeft, heat) * leftWarm * (0.28 + 0.58 * u_heartbeat);
  env += mix(coolVioletBounce, hotRight, heat) * rightCool * (0.42 + 0.52 * u_crystals);
  return env;
}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);

  if (u_heat > 0.005 && u_isArc < 0.5) {
    vec3 gp = vWorldPos * 32.0;
    vec3 grain = vec3(
      mineralNoise(gp + vec3(1.7, 0.0, 0.0)) - 0.5,
      mineralNoise(gp + vec3(0.0, 3.1, 0.0)) - 0.5,
      mineralNoise(gp + vec3(0.0, 0.0, 5.3)) - 0.5
    );
    N = normalize(N + grain * (0.36 * u_heat));
  }

  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.8);
  vec3 R = reflect(-V, N);
  float rough = u_isArc > 0.5
    ? 0.020
    : clamp(0.035 + 0.32 * u_heat + 0.16 * u_mudFog, 0.02, 0.72);

  vec3 studioRefl = sampleStudioEnv(R, u_heat, u_harmony, rough);

  vec3 keyL = normalize(vec3(-0.42, 0.80, 0.62));
  vec3 rimL = normalize(vec3(0.68, 0.54, -0.32));
  float specExp = u_isArc > 0.5 ? 140.0 : mix(110.0, 36.0, u_heat);
  float specKey = pow(max(0.0, dot(N, normalize(keyL + V))), specExp);
  float specRim = pow(max(0.0, dot(N, normalize(rimL + V))), specExp * 0.72);
  vec3 glintCol = mix(vec3(1.04, 1.08, 1.22), vec3(1.85, 0.82, 0.40), u_heat * 0.75);
  vec3 directSpec = glintCol * (specKey * (1.55 + 0.65 * u_heat) + specRim * 0.78);

  // 1. Clear dark-backed refractive water glass
  vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), u_resolution);
  vec2 refrBase = vViewNormal.xy * (u_isArc > 0.5 ? 0.082 : (0.064 + 0.026 * u_viscosity));
  // Pull the optical focus inward when fine folds form below the glass.
  refrBase *= 1.0 - 0.54 * u_fold.x + 0.16 * u_fold.w;
  refrBase *= 1.0 + u_cool * (0.52 * u_fold.w - 0.20);
  float dispSpread = 0.06 + 0.08 * u_crystals + 0.16 * u_phaseSlouch + 0.24 * u_cool * u_resonance;

  float rCh = texture2D(u_interiorTex, clamp(screenUv - refrBase * (1.0 + dispSpread), 0.002, 0.998)).r;
  float gCh = texture2D(u_interiorTex, clamp(screenUv - refrBase, 0.002, 0.998)).g;
  float bCh = texture2D(u_interiorTex, clamp(screenUv - refrBase * (1.0 - dispSpread), 0.002, 0.998)).b;
  vec3 refracted = min(vec3(1.35), vec3(rCh, gCh, bCh));

  float wAmber = exp(-dot(vWorldPos.xy - vec2(-0.68, 0.06), vWorldPos.xy - vec2(-0.68, 0.06)) * 1.85);
  float wCyan = exp(-dot(vWorldPos.xy - vec2(0.18, -0.18), vWorldPos.xy - vec2(0.18, -0.18)) * 1.95);
  float wViolet = exp(-dot(vWorldPos.xy - vec2(0.50, 0.36), vWorldPos.xy - vec2(0.50, 0.36)) * 1.85);

  vec3 glassRimCool = vec3(0.82, 0.92, 1.08)
    + vec3(0.85, 0.42, 0.06) * wAmber * (0.45 + 0.95 * u_heartbeat)
    + vec3(0.08, 0.68, 0.92) * wCyan * (0.40 + 0.80 * u_viscosity)
    + vec3(0.58, 0.24, 1.05) * wViolet * (0.45 + 0.80 * u_crystals);
  vec3 glassRimHot = mix(vec3(1.05, 0.08, 0.05), vec3(1.95, 0.58, 0.14), fresnel);
  vec3 glassRim = mix(glassRimCool, glassRimHot, u_heat);

  // Fresnel highlights on the small liquid accents.
  vec3 clearLiquidCol = u_isArc > 0.5
    ? refracted * mix(vec3(1.05), glassRim, 0.40 + 0.45 * u_heat)
      + mix(vec3(0.05, 0.09, 0.15), vec3(0.46, 0.03, 0.02), u_heat) * (0.28 + 0.42 * (1.0 - ndotv))
      + mix(vec3(0.96, 1.08, 1.28), vec3(2.10, 0.56, 0.18), u_heat) * pow(1.0 - ndotv, 1.9) * 1.28
      + studioRefl * (0.22 + 0.78 * fresnel)
      + directSpec * 1.65
    : refracted * (1.08 - 0.35 * u_mudFog)
      + glassRim * (0.04 + 0.82 * pow(1.0 - ndotv, 2.3))
      + studioRefl * (0.26 + 0.86 * fresnel)
      + directSpec * 1.28;

  // 2. High-Contrast Iridescent Liquid Silver-Mercury Chrome / Hot Obsidian Chrome
  vec3 irid = mix(
    vec3(0.76, 0.94, 1.12),
    vec3(1.04, 0.82, 1.16),
    0.5 + 0.5 * cos((1.0 - ndotv) * 4.8 + vWorldPos.x * 1.4)
  );
  float iridAmt = (0.16 + 0.24 * max(0.0, u_harmony - 0.35)) * (1.0 - 0.76 * u_heat);
  vec3 metalBaseTint = mix(
    mix(vec3(0.90, 0.94, 1.02), irid, iridAmt),
    vec3(0.062, 0.048, 0.060),
    smoothstep(0.12, 0.90, u_heat)
  );

  // Subtle rim lift on chrome folds so outer silhouette never vanishes into black background
  vec3 chromeSilhouetteRim = mix(vec3(0.32, 0.42, 0.58), vec3(1.42, 0.16, 0.03), u_heat)
                           * pow(1.0 - ndotv, 2.2)
                           * (0.48 + 0.52 * u_heartbeat + 0.75 * u_whiteHot);

  vec3 chromeCol = studioRefl * metalBaseTint * (0.82 + 0.68 * fresnel)
                 + chromeSilhouetteRim
                 + directSpec * 1.18;

  // Warm golden inner-bezel reflection on heavy bass
  float portalRim = exp(-square((length(vWorldPos.xy) - 0.42) / 0.18));
  chromeCol += vec3(1.38, 0.74, 0.14) * portalRim * max(0.0, u_heartbeat - 0.38) * (1.0 - u_heat) * 1.15;

  float effChrome = u_chrome * (u_isArc > 0.5 ? 0.22 : 1.0 - 0.56 * u_fold.x);
  vec3 col = mix(clearLiquidCol, chromeCol, smoothstep(0.0, 1.0, effChrome));
  // Keep the polished edge while revealing the mineral colors under the face.
  col = mix(col, refracted + 0.15 * directSpec, u_fold.x * (1.0 - fresnel) * 0.32);

  if (u_cool > 0.0) {
    float window = (1.0 - smoothstep(0.02, 0.48, fresnel)) * (1.0 - u_isArc);
    vec3 silver = mix(col, chromeCol, 0.48 * fresnel);
    vec3 clear = refracted + studioRefl * 0.13 + directSpec * 0.78;
    vec3 glass = mix(silver, clear, 0.68 * window);
    glass += u_fold.z * vec3(0.12, 0.38, 0.47) * (0.12 + fresnel);
    glass += u_resonance * vec3(0.75, 0.16, 0.40) * fresnel;
    glass += u_isArc * u_fold.w * vec3(0.10, 0.59, 0.92) * (0.35 + fresnel);
    float caustic = exp(-square(7.0 * (vWorldPos.y + 0.08 * N.y)));
    glass += u_wingSpan * vec3(0.32, 0.87, 1.07) * (0.08 + 0.64 * caustic + 0.46 * fresnel);
    glass *= mix(transmission(), vec3(1.0), 0.70 * fresnel);
    glass += (1.0 - u_aperture) * (0.18 * studioRefl + 0.26 * directSpec);
    col = mix(col, glass, u_cool);
  }

  // Travelling diagonal LFO light wave
  float spineCoord = dot(vWorldPos, normalize(vec3(0.76, 0.54, 0.12)));
  float spineBand = exp(-square((spineCoord - mix(-1.25, 1.25, u_spinePulse.x)) / 0.28)) * u_spinePulse.y;
  col += mix(vec3(0.38, 0.94, 1.35), vec3(1.90, 0.62, 0.16), u_heat) * spineBand * (0.55 + 0.48 * fresnel);

  // Flaw: high-strain surface tension shimmer
  float strainShimmer = smoothstep(0.45, 0.95, u_strain);
  if (strainShimmer > 0.005 && u_isArc < 0.5) {
    float shim = pow(mineralNoise(vWorldPos * 28.0), 5.0) * fresnel;
    col += mix(vec3(0.85, 0.95, 1.25), vec3(1.8, 0.85, 0.35), u_heat) * shim * strainShimmer * 1.1;
  }

  float centerProx = exp(-dot(vWorldPos.xy, vWorldPos.xy) * 1.15);
  col += vec3(2.1, 1.4, 0.80) * u_whiteHot * centerProx * (0.32 + 0.65 * fresnel);

  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

class ContinuumScenePass extends Pass {
  constructor(scene, camera, interiorTarget, refractiveShells) {
    super("ContinuumScenePass");
    this.needsSwap = false;
    this.scene = scene;
    this.camera = camera;
    this.interiorTarget = interiorTarget;
    this.refractiveShells = refractiveShells;
    this._savedVis = [];
  }

  render(renderer, inputBuffer) {
    this._savedVis.length = this.refractiveShells.length;
    for (let i = 0; i < this.refractiveShells.length; i++) {
      this._savedVis[i] = this.refractiveShells[i].visible;
      this.refractiveShells[i].visible = false;
    }

    renderer.setRenderTarget(this.interiorTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);
    renderer.render(this.scene, this.camera);

    for (let i = 0; i < this.refractiveShells.length; i++) {
      this.refractiveShells[i].visible = this._savedVis[i];
    }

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

  const interiorTarget = new WebGLRenderTarget(512, 512, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    format: RGBAFormat,
    type: HalfFloatType,
    depthBuffer: true,
  });

  const u = {
    u_interiorTex: { value: interiorTarget.texture },
    u_resolution: { value: new Vector2(960, 540) },
    u_warmth: { value: 0 },
    u_resonance: { value: 0 },
    u_twist: { value: 0 },
    u_wingSpan: { value: 0 },
    u_cool: { value: 1 },
    u_aperture: { value: 1 },
    u_filterPulse: { value: 0 },
    u_crown: { value: new Vector2() },
    u_chrome: { value: 0.14 },
    u_heat: { value: 0 },
    u_whiteHot: { value: 0 },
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
    u_fold: { value: new Vector4() },
    u_bend: { value: 0 },
    u_veinGlow: { value: 0.18 },
    u_spiral: { value: 0 },
    u_spiralPh: { value: 0 },
    u_warpLight: { value: 0 },
    u_firstRing: { value: 0 },
    u_fieldGlow: { value: 0 },
    u_spinePulse: { value: new Vector2(0, 0) },
  };

  const glassUniforms = {
    u_cool: u.u_cool,
    u_aperture: u.u_aperture,
    u_resonance: u.u_resonance,
  };

  // The haze fades out inside the plane.
  const fieldGeo = new PlaneGeometry(5.6, 3.3);
  const fieldMat = new ShaderMaterial({
    uniforms: {
      u_fieldGlow: u.u_fieldGlow,
      u_heat: u.u_heat,
      u_awakeGain: u.u_awakeGain,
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
      ...glassUniforms,
      u_twist: u.u_twist,
      u_warmth: u.u_warmth,
      u_chrome: u.u_chrome,
      u_veinGlow: u.u_veinGlow,
      u_heat: u.u_heat,
      u_whiteHot: u.u_whiteHot,
      u_heartbeat: u.u_heartbeat,
      u_viscosity: u.u_viscosity,
      u_crystals: u.u_crystals,
      u_fold: u.u_fold,
      u_filterPulse: u.u_filterPulse,
      u_flowPh: u.u_flowPh,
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
        u_fold: u.u_fold,
        u_filterPulse: u.u_filterPulse,
        u_flowPh: u.u_flowPh,
        u_warmth: u.u_warmth,
        u_spiral: u.u_spiral,
        u_spiralPh: u.u_spiralPh,
        u_warpLight: u.u_warpLight,
        u_firstRing: u.u_firstRing,
        u_twist: u.u_twist,
        ...glassUniforms,
        u_spinDir: { value: spinDir },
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
      depthWrite: partType !== 3 && partType !== 1,
      transparent: partType === 3 || partType === 1,
    });

  const domeMat = makeFlowerMat(1.0, 0.0);
  const outerMat = makeFlowerMat(1.0, 1.0);
  const innerMat = makeFlowerMat(-1.0, 1.0);
  const pupilMat = makeFlowerMat(1.0, 2.0);
  const starburstMat = makeFlowerMat(1.0, 3.0);

  const crystalBankMat = new ShaderMaterial({
    uniforms: {
      u_crown: u.u_crown,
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

  const makeShellMat = (waveAmp, isArc) =>
    new ShaderMaterial({
      uniforms: {
        u_interiorTex: u.u_interiorTex,
        u_resolution: u.u_resolution,
        ...glassUniforms,
        u_chrome: u.u_chrome,
        u_heat: u.u_heat,
        u_whiteHot: u.u_whiteHot,
        u_heartbeat: u.u_heartbeat,
        u_viscosity: u.u_viscosity,
        u_crystals: u.u_crystals,
        u_harmony: u.u_harmony,
        u_strain: u.u_strain,
        u_phaseSlouch: u.u_phaseSlouch,
        u_mudFog: u.u_mudFog,
        u_awakeGain: u.u_awakeGain,
        u_flowPh: u.u_flowPh,
        u_breath: u.u_breath,
        u_eyeOpen: u.u_eyeOpen,
        u_wingSpan: u.u_wingSpan,
        u_waveAmp: { value: waveAmp },
        u_spinePulse: u.u_spinePulse,
        u_isArc: { value: isArc ? 1.0 : 0.0 },
        u_fold: u.u_fold,
        u_bend: u.u_bend,
      },
      vertexShader: SHELL_VERT,
      fragmentShader: SHELL_FRAG,
    });

  const bodyShellMat = makeShellMat(1.0, false);
  const bezelShellMat = makeShellMat(0.35, false);
  const arcShellMat = makeShellMat(0.45, true);
  const beadShellMat = makeShellMat(0.10, true);

  const allMaterials = [
    fieldMat,
    cavernMat,
    domeMat,
    outerMat,
    innerMat,
    pupilMat,
    starburstMat,
    crystalBankMat,
    bodyShellMat,
    bezelShellMat,
    arcShellMat,
    beadShellMat,
  ];

  const refractiveShells = [];
  const ownedGeometries = new Set([fieldGeo]);

  const parts = {
    loaded: false,
    iris: new Group(),
    irisOuter: null,
    irisInner: null,
    starburst: null,
    crystals: [],
    arcs: [],
    beads: [],
  };

  const composer = new EffectComposer(renderer, {
    frameBufferType: HalfFloatType,
    depthBuffer: true,
    multisampling: 0,
  });
  const scenePass = new ContinuumScenePass(scene, camera, interiorTarget, refractiveShells);
  const bloom = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 0.76,
    luminanceSmoothing: 0.28,
    radius: 0.74,
    intensity: 0.80,
  });
  composer.addPass(scenePass);
  composer.addPass(new EffectPass(camera, bloom));

  let disposed = false;
  const maxSide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  let width = -1;
  let height = -1;

  const load = new AbortController();

  const ready = fetch(glbUrl, { signal: load.signal })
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
      if (disposed) return;
      const nodes = [];
      gltf.scene.traverse((child) => {
        if (child instanceof Mesh) nodes.push(child);
      });

      organismGroup.add(parts.iris);

      // Only attach the meshes used by this creature.
      for (const mesh of nodes) {
        ownedGeometries.add(mesh.geometry);
        const name = mesh.name;

        if (name === "Inner_Cavern") {
          mesh.material = cavernMat;
          organismGroup.add(mesh);
        } else if (name === "Body_Shell") {
          mesh.material = bodyShellMat;
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else if (name.startsWith("Flower_Left_")) {
          parts.iris.position.set(0, mesh.position.y, 0.20);
          if (name.endsWith("_Bezel")) {
            mesh.material = bezelShellMat;
            mesh.position.set(0, 0, 0.03);
            refractiveShells.push(mesh);
          } else if (name.endsWith("_Dome")) {
            mesh.material = domeMat;
            mesh.position.set(0, 0, 0);
          } else if (name.endsWith("_Outer")) {
            mesh.material = outerMat;
            mesh.position.set(0, 0, 0.032);
            parts.irisOuter = mesh;
          } else if (name.endsWith("_Inner")) {
            mesh.material = innerMat;
            mesh.position.set(0, 0, 0.056);
            parts.irisInner = mesh;
          } else if (name.endsWith("_Pupil")) {
            mesh.material = pupilMat;
            mesh.position.set(0, 0, 0.088);
          }
          parts.iris.add(mesh);
        } else if (name === "Flower_Starburst") {
          mesh.material = starburstMat;
          mesh.position.z = 0.26;
          parts.starburst = mesh;
          organismGroup.add(mesh);
        } else if (name.startsWith("Crystal_Bank_")) {
          mesh.material = crystalBankMat;
          const growthDir = new Vector3(0, 1, 0).applyQuaternion(mesh.quaternion).normalize();
          parts.crystals.push({ mesh, basePos: mesh.position.clone(), growthDir });
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else if (name === "Liquid_Arc_00" || name === "Liquid_Arc_03") {
          mesh.material = arcShellMat;
          parts.arcs.push(mesh);
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else if (name.startsWith("Glass_Bead_")) {
          mesh.material = beadShellMat;
          parts.beads.push({ mesh, basePos: mesh.position.clone(), baseScale: mesh.scale.clone() });
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        }
      }

      parts.loaded = true;

    });

  return {
    ready,
    render(state) {
      if (disposed) return;

      if (canvas.width !== width || canvas.height !== height) {
        // The browser can shrink the drawing buffer without changing the
        // canvas attributes. Keep the half-float passes within that buffer.
        const w = Math.max(1, canvas.width);
        const h = Math.max(1, canvas.height);
        const scale = Math.min(1, maxSide / Math.max(w, h),
          gl.drawingBufferWidth / w, gl.drawingBufferHeight / h);
        width = Math.max(1, Math.floor(w * scale));
        height = Math.max(1, Math.floor(h * scale));
        renderer.setSize(width, height, false);
        composer.setSize(width, height, false);
        interiorTarget.setSize(Math.max(64, Math.floor(width * 0.65)), Math.max(64, Math.floor(height * 0.65)));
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

      u.u_warmth.value = state.warmth;
      u.u_resonance.value = state.resonance;
      u.u_twist.value = state.twist;
      const cool = state.cool * state.reveal;
      u.u_wingSpan.value = state.wingSpan;
      u.u_cool.value = cool;
      u.u_aperture.value = state.aperture;
      u.u_filterPulse.value = state.filterPulse;
      u.u_crown.value.set(state.phase, state.rate * state.awake * state.wobble);
      u.u_chrome.value = state.chrome;
      u.u_heat.value = state.heat;
      u.u_whiteHot.value = state.whiteHot;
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
      u.u_warpLight.value = state.warpLight * state.cool;
      u.u_firstRing.value = state.firstRing * state.cool;
      u.u_fieldGlow.value = state.fieldGlow;
      u.u_spinePulse.value.set(state.spinePos, state.spineGlow);

      fieldMesh.visible = state.fieldGlow > 0.01;

      const depth = state.relief * (1 - state.reveal) + state.foldDepth * state.reveal;
      u.u_fold.value.set(depth, state.chord, state.facets, state.droplets);
      u.u_bend.value = state.bend;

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
      const flinchSqY = 1.0 - 0.08 * state.flinch;
      const flinchSqXZ = 1.0 / Math.sqrt(flinchSqY);
      const stretchX = 0.96 * (1.0 + (0.16 + 0.13 * cool) * state.wingSpan - 0.14 * state.roundness);
      const stretchY = 1 + 0.14 * state.roundness - (0.11 + 0.18 * cool) * state.wingSpan;
      const stretchZ = 1.0 + 0.18 * state.roundness;

      organismGroup.scale.set(
        bodySwell * stretchX * flinchSqXZ,
        bodySwell * stretchY * flinchSqY,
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

      // Hold a single focal point as the surrounding body changes shape.
      const flowerScale = 0.94 + 0.18 * state.heartbeat;
      const eyeVisScale = (0.84 + 0.20 * state.eyeOpen) * (0.54 + 0.46 * state.aperture);
      const drift = 0.13 * state.drift * Math.sin(state.idlePh * 1.3);
      const gazeY = state.camRotX * 0.38;
      const gazeX = state.camRotY * 0.28;

      parts.iris.position.x = drift;
      const radius = flowerScale * (eyeVisScale + cool * (0.64 + 0.36 * state.aperture - eyeVisScale));
      parts.iris.scale.set(
        radius * (1 + cool * (1 / stretchX - 1)),
        radius * (1 + cool * (1 / stretchY - 1)),
        radius
      );
      parts.iris.rotation.set(gazeX, gazeY, 0);

      const spin = state.flowPh * 0.16 + 0.32 * state.detune * Math.sin(state.flowPh);
      const expansion = (1 + 0.3 * state.resonance) * (1 + 0.16 * state.filterPulse);
      parts.irisOuter?.scale.setScalar(expansion);
      if (parts.irisOuter) parts.irisOuter.rotation.z = spin;
      if (parts.irisInner) parts.irisInner.rotation.z = -spin * 1.35 + 0.26;

      if (parts.starburst) {
        const starScale = 0.35 + 0.55 * state.heartbeat + 0.32 * state.whiteHot;
        parts.starburst.visible = state.heartbeat > 0.38 || state.whiteHot > 0.05;
        parts.starburst.scale.setScalar(starScale);
        parts.starburst.rotation.z = -spin * 0.5;
      }

      // Resonance lifts the quartz out of the cool shell.
      const crest = cool * state.resonance;
      for (let i = 0; i < parts.crystals.length; i++) {
        const c = parts.crystals[i];
        const push = 0.035 * state.crystals + 0.06 * crest;
        const shiver = state.strain > 0.38 ? 0.012 * state.strain * Math.sin(state.tremblePh * 1.7 + i * 2.3) : 0;
        c.mesh.position.set(
          c.basePos.x + c.growthDir.x * push + shiver,
          c.basePos.y + c.growthDir.y * push,
          c.basePos.z + c.growthDir.z * push
        );
        c.mesh.scale.set(0.86, 0.48 + 0.14 * state.crystals + 0.38 * crest, 0.86);
      }

      for (const arc of parts.arcs) {
        arc.visible = state.curl > 0.01;
        if (arc.visible) arc.scale.setScalar(0.24 * state.curl);
      }

      const orbitSpan = (0.58 + (0.26 + 0.28 * cool) * state.droplets) * (0.84 + 0.16 * state.awake);
      const visibility = 1 - cool + cool * state.droplets;
      for (let i = 0; i < parts.beads.length; i++) {
        const b = parts.beads[i];
        b.mesh.visible = visibility > 0.01;
        if (!b.mesh.visible) continue;
        const ang = state.beadPh * (i % 2 === 0 ? 1 : -0.82) + i * 2.39996;
        const ca = Math.cos(ang * 0.35);
        const sa = Math.sin(ang * 0.35);
        const bx = b.basePos.x * ca - b.basePos.z * sa * 0.35;
        const bz = b.basePos.z * ca + b.basePos.x * sa * 0.35;
        const bob = 0.045 * Math.sin(state.beadPh * 1.4 + i * 1.7);
        b.mesh.position.set(bx * orbitSpan, (b.basePos.y + bob) * orbitSpan, bz * orbitSpan);
        const pulseScale = 0.48 + 0.26 * state.droplets + 0.10 * state.heartbeat;
        b.mesh.scale.copy(b.baseScale).multiplyScalar(visibility * (pulseScale + 0.60 * cool * state.droplets));
      }

      // 8. Optical Mipmap Bloom
      bloom.intensity =
        (0.50 + 0.62 * state.heartbeat + 0.95 * state.whiteHot + 0.22 * Math.max(0, state.harmony - 0.45)) *
        (0.60 + 0.40 * state.awake) *
        (1.0 - 0.55 * state.mudFog);

      composer.render();
      renderer.resetState();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      load.abort();
      for (const g of ownedGeometries) g.dispose();
      ownedGeometries.clear();
      for (const m of allMaterials) m.dispose();
      interiorTarget.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
