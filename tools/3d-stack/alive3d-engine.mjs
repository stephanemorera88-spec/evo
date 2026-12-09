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

// 0. Surrounding Space Fractal Spiral & Fern Field (Clip 5: frost-white fractal ferns/spirals + glowing buds)
const FIELD_VERT = `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FIELD_FRAG = `
uniform float u_fieldGlow;
uniform float u_heat;
uniform float u_flowPh;
uniform float u_awakeGain;

varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  if (u_fieldGlow <= 0.01) discard;

  // Radial halo vignette so outer canvas borders and corners stay 100% pure #000000 black
  vec2 normUv = (vUv - 0.5) * 2.0;
  float radialDist = length(normUv * vec2(1.02, 1.06));
  float edgeFade = 1.0 - smoothstep(0.54, 0.90, radialDist);
  if (edgeFade <= 0.002) discard;

  // Mask out behind the central body so the fractal field frames the space around EVO
  vec2 centered = normUv * vec2(1.65, 0.98);
  float bodyHole = smoothstep(0.56, 1.14, length(centered * vec2(0.74, 1.08)));

  // Delicate frost-white branching fractal fern & spiral tendrils + glowing buds
  vec2 z = centered * 0.72;
  vec2 c = vec2(-0.745 + 0.010 * sin(u_flowPh * 0.35), 0.186 + 0.008 * cos(u_flowPh * 0.28));
  float minStem = 10.0;
  float minSpiral = 10.0;
  float minBud = 10.0;
  float escaped = 0.0;

  for (int i = 0; i < 16; i++) {
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float r2 = dot(z, z);
    minStem = min(minStem, min(abs(z.x + 0.24 * z.y), abs(z.y - 0.28 * z.x)));
    minSpiral = min(minSpiral, abs(length(z) - 0.72));
    minBud = min(minBud, length(z - vec2(0.40, -0.19)));
    if (r2 > 20.0) {
      escaped = float(i) / 16.0;
      break;
    }
  }

  // Only keep crisp thin escaped filaments (zero bright cloudy interior blobs)
  float escapedMask = smoothstep(0.12, 0.65, escaped);
  float fern = exp(-minStem * 22.0) * escapedMask;
  float curls = exp(-minSpiral * 26.0) * escapedMask;
  float buds = exp(-minBud * 34.0) * escapedMask;

  vec3 frostCol = mix(vec3(0.70, 0.84, 1.00), vec3(0.92, 0.92, 0.96), u_heat);
  vec3 budCol = mix(vec3(0.36, 0.94, 1.20), vec3(1.95, 0.68, 0.16), 0.42 + 0.58 * u_heat);

  vec3 col = (frostCol * (fern * 1.45 + curls * 0.95) + budCol * buds * 2.45)
           * u_fieldGlow * bodyHole * edgeFade * u_awakeGain;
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
  vNormalW = normalize(mat3(modelMatrix) * normal);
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
uniform vec2 u_spinePulse;
uniform float u_mudFog;
uniform float u_awakeGain;

varying vec3 vWorldPos;
varying vec3 vLocalPos;
varying vec3 vNormalW;

${COMMON_GLSL}

// Recursive binary-forking dendritic root-tree vein network emerging from under the iris bezel(s)
float treeVeinNetwork(vec2 p, vec2 center) {
  vec2 d = p - center;
  float r = length(d) + 1e-4;
  float ang = atan(d.y, d.x);

  float curl1 = (noise3(vec3(p * 2.7, 1.3)) - 0.5) * 0.78;
  float curl2 = (noise3(vec3(p * 6.4, 3.7)) - 0.5) * 0.38;
  float curl3 = (noise3(vec3(p * 14.0, 7.1)) - 0.5) * 0.18;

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

  float pocketMask = 0.48 + 0.76 * smoothstep(0.18, 0.66, noise3(vec3(p * 3.2 + vec2(0.4, -0.3), 2.5)));
  return (t1 * 1.45 + t2 * 1.18 + t3 * 0.88 + t4 * 0.56) * pocketMask;
}

void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = max(0.0, dot(N, V));

  // Deep jet-black obsidian cavity (never flat muddy brown)
  float crag = noise3(vLocalPos * 9.5);
  vec3 baseCol = mix(vec3(0.002, 0.003, 0.007), vec3(0.010, 0.009, 0.020), crag);

  // Starry mineral micro-sparkles deep in the side pockets
  float spark = pow(noise3(vLocalPos * 42.0 + V * 1.2), 18.0) * smoothstep(0.38, 0.88, abs(vLocalPos.x));
  baseCol += mix(vec3(0.34, 0.88, 1.12), vec3(1.15, 0.44, 0.14), u_heat) * spark * 2.6;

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

  vec2 p = vec2(vLocalPos.x * 0.90, vLocalPos.y * 1.05);
  vec2 cL = vec2(-u_splitOffset, 0.04);
  vec2 cR = vec2(u_splitOffset, 0.04);
  float vL = treeVeinNetwork(p, cL);
  float vR = u_splitOffset > 0.02 ? treeVeinNetwork(p, cR) : 0.0;
  float veins = max(vL, vR);

  float rMin = min(length(p - cL), length(p - cR));
  float lfoSurge = exp(-pow((rMin - u_spinePulse.x * 1.15) / 0.18, 2.0)) * u_spinePulse.y;

  // Cool palette: electric emerald-cyan in lower belly, warm golden-amber in upper flanks & heavy bass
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

  col *= 0.72 + 0.28 * ndotv;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 2. Convex 3D Crystal Cabochon Eye / Sacred-Geometry Lotus Mandala / Counter-Rotating Magma Vortex Core
// u_partType: 0.0 = Convex Cabochon Dome, 1.0 = Faceted Lotus Petals, 2.0 = Pupil Gem, 3.0 = Starburst Rays
const FLOWER_VERT = `
uniform float u_spiral;
uniform float u_spiralPh;
uniform float u_spinDir;
uniform float u_eyeOpen;
uniform float u_heat;
uniform float u_crystals;
uniform float u_partType;

varying vec3 vLocalPos;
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
  // convex cabochon dome under high heat * spiral so magma vortex spirals swirl unobstructed
  if (u_partType > 0.5 && u_partType < 1.5) {
    float lotusBloom = 0.84 + 0.20 * u_crystals + 0.14 * max(0.0, u_eyeOpen - 0.54);
    float vortexRetract = 1.0 - 0.92 * smoothstep(0.18, 0.72, u_heat * u_spiral);
    p.xy *= lotusBloom * vortexRetract;
    p.z -= 0.08 * smoothstep(0.18, 0.72, u_heat * u_spiral);

    if (u_spiral > 0.001 && r > 0.001) {
      float ang = u_spiral * (3.8 * r * u_spinDir) + u_spiralPh * u_spinDir * u_spiral * 0.5;
      float ca = cos(ang);
      float sa = sin(ang);
      p.xy = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
    }
  }

  float openScale = 0.72 + 0.32 * u_eyeOpen;
  p.xy *= openScale;

  vLocalPos = p;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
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
uniform float u_partType;
uniform float u_mudFog;
uniform float u_eyeAwakeGain;

varying vec3 vLocalPos;
varying vec3 vRawPos;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vRadial;

${COMMON_GLSL}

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

  // Part 2: 3D Pupil Cabochon (deep velvet dark pupil ringed by cyan/gold iris rim, igniting on bass or white-hot)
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
  float ang = atan(vRawPos.y, vRawPos.x);

  // Sacred-geometry crystal mandala lattice + radial crystalline iris fibers
  float lotusArcA = abs(sin(6.0 * ang + r * 6.4));
  float lotusArcB = abs(sin(6.0 * ang - r * 6.4));
  float lotusArcC = abs(sin(12.0 * ang));
  float filigreeA = pow(max(0.0, 1.0 - lotusArcA), 9.0);
  float filigreeB = pow(max(0.0, 1.0 - lotusArcB), 9.0);
  float ringFiligree = exp(-pow((r - 0.56) / 0.032, 2.0)) + exp(-pow((r - 0.82) / 0.028, 2.0));
  float mandalaLines = clamp((filigreeA + filigreeB) * 0.85 + ringFiligree * 0.55, 0.0, 1.4)
                     * smoothstep(0.18, 0.34, r) * (1.0 - smoothstep(0.88, 0.99, r));

  // Fine radial iris crystal fibers strongest in the inner iris zone (r = 0.22..0.72)
  float irisFibers = (0.55 + 0.45 * cos(ang * 36.0 + sin(r * 14.0) * 0.6))
                   * (0.65 + 0.35 * (1.0 - lotusArcC))
                   * smoothstep(0.18, 0.30, r);

  // Deep translucent jewel glass base (dark sapphire & rich amethyst, NEVER opaque pastel purple)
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

  // Bass molten-amber plasma orb swell (concepts/sheet.png #2: golden-amber fiery filigree sphere)
  if (bassWarm > 0.01) {
    float plasma = noise3(vec3(vRawPos.xy * 7.5, u_heartbeat * 2.5));
    float goldFilaments = pow(max(0.0, 1.0 - abs(sin(ang * 7.0 + plasma * 3.4 - r * 5.0))), 7.0);
    vec3 amberOrb = mix(vec3(0.26, 0.07, 0.01), vec3(1.75, 0.88, 0.14), clamp(plasma * 0.85 + goldFilaments * 0.85, 0.0, 1.0));
    amberOrb += vec3(2.2, 1.45, 0.45) * exp(-r * r * 4.2) * bassWarm;
    coolCore = mix(coolCore, amberOrb + vec3(1.6, 1.0, 0.3) * mandalaLines * 0.5, bassWarm * 0.86);
  }

  // Hot variation: red iris vein-ring at low spiral (Clip 3/5 opening), swirling into crisp counter-rotating
  // molten magma logarithmic vortex spirals as u_spiral rises (Clip 3/5 mid & concepts/sheet.png #5)
  float logR = log(r + 0.085);
  float spAng1 = ang * 2.0 - logR * 5.6 * u_spinDir - u_spiralPh * 2.2 * u_spinDir;
  float spAng2 = ang * 4.0 - logR * 11.2 * u_spinDir - u_spiralPh * 4.4 * u_spinDir + 0.8;
  float arm1 = pow(0.5 + 0.5 * cos(spAng1), 3.6);
  float arm2 = pow(0.5 + 0.5 * cos(spAng2), 6.0) * 0.65;
  float vortexArms = clamp(arm1 + arm2, 0.0, 1.2) * smoothstep(0.06, 0.22, r) * (1.0 - smoothstep(0.84, 0.99, r));

  // Red vein-iris when u_heat is high but u_spiral is low
  float hotIrisVein = pow(max(0.0, 1.0 - abs(sin(ang * 10.0 + sin(r * 16.0) * 0.7))), 8.0) * smoothstep(0.18, 0.35, r);
  float hotRing = exp(-pow((r - 0.52) / 0.11, 2.0));
  float hotPattern = mix(clamp(hotRing * 0.85 + hotIrisVein * 0.95, 0.0, 1.2), vortexArms * 1.25, smoothstep(0.15, 0.75, u_spiral));

  vec3 hotCore = mix(vec3(0.025, 0.003, 0.004), vec3(1.65, 0.18, 0.02), clamp(hotPattern, 0.0, 1.0));
  hotCore += vec3(2.55, 1.32, 0.24) * pow(clamp(hotPattern, 0.0, 1.0), 2.4) * 0.95;
  hotCore += vec3(2.2, 0.95, 0.22) * exp(-r * r * 11.0) * (0.45 + 0.75 * u_spiral);
  hotCore += vec3(2.9, 2.4, 1.7) * u_whiteHot * (1.05 - r * 0.55);

  vec3 col = mix(coolCore, hotCore, smoothstep(0.0, 0.86, u_heat));

  // On 3D faceted lotus petals (partType == 1), accentuate jewel facet edges and translucent glass depth
  if (u_partType > 0.5) {
    float edgeCatch = clamp(length(fwidth(vNormalW)) * 1.4, 0.0, 1.0);
    vec3 edgeCol = mix(
      mix(vec3(0.68, 0.94, 1.48), vec3(1.95, 1.25, 0.42), bassWarm),
      vec3(2.2, 0.95, 0.28),
      u_heat
    );
    // Keep petal interiors dark-translucent jewel glass with crisp bright edges
    col = col * (0.46 + 0.65 * fres) + edgeCol * (edgeCatch * 0.62 + pow(fres, 1.7) * 0.48);
  } else {
    col *= bezelVignette;
  }

  // Glossy 3D curved cabochon / crystal facet studio specular highlights
  vec3 L1 = normalize(vec3(-0.38, 0.72, 0.78));
  vec3 L2 = normalize(vec3(0.55, -0.35, 0.75));
  float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), u_partType < 0.5 ? 110.0 : 64.0);
  float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 36.0);
  col += mix(vec3(0.82, 0.96, 1.38), vec3(2.2, 1.4, 0.65), max(bassWarm, u_heat))
       * (spec1 * 1.45 + spec2 * 0.42);

  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_eyeAwakeGain);
  gl_FragColor = vec4(col, 1.0);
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
  // Subtle natural quartz growth striations + organic crystal curvature so facets never look like flat paper slabs
  float stria = sin(vLocalPos.y * 88.0 + noise3(vLocalPos * 12.0) * 3.0) * 0.035;
  vec3 N = normalize(vNormalW + vec3(0.0, stria, 0.0) + (noise3(vLocalPos * 18.0) - 0.5) * 0.06);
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
  float plane1 = pow(max(0.0, 1.0 - abs(sin(dot(innerPt, vec3(0.74, 0.32, 0.58)) + noise3(innerPt * 0.4) * 1.4))), 10.0);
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
  float envBand = exp(-pow((R.y - 0.24 + 0.18 * R.x) / 0.14, 2.0)) * 0.85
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
  float pulse = exp(-pow((s - mix(-1.2, 1.25, u_spinePulse.x)) / 0.28, 2.0)) * u_spinePulse.y;
  col += mix(vec3(0.50, 0.92, 1.40), vec3(2.0, 0.75, 0.25), u_heat) * pulse * 0.85;

  float strainShimmer = smoothstep(0.45, 0.95, u_strain);
  if (strainShimmer > 0.005) {
    col += vec3(0.85, 0.85, 1.15) * pow(noise3(vWorldPos * 26.0), 6.0) * strainShimmer * 0.65;
  }

  col += vec3(1.5, 1.15, 0.85) * u_whiteHot * 0.45 * vTipFactor;
  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

// 4. Unified Continuum Multi-Ribbon Liquid Chrome/Glass + Clear Refractive Splash Drops + Silver Coral Lattice
const SHELL_VERT = `
uniform float u_flowPh;
uniform float u_viscosity;
uniform float u_breath;
uniform float u_strain;
uniform float u_waveAmp;
uniform float u_eyeOpen;

varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;

void main() {
  float stiff = 1.0 - 0.68 * u_strain;
  float amp = u_waveAmp * (0.013 + 0.022 * u_viscosity + 0.017 * u_breath) * stiff;

  vec3 pos = position;
  if (u_waveAmp > 0.85) {
    float socketMask = exp(-dot(pos.xy * vec2(0.85, 1.35), pos.xy * vec2(0.85, 1.35)) * 1.6) * smoothstep(-0.05, 0.25, pos.z);
    pos.y += sign(pos.y) * (u_eyeOpen - 0.54) * 0.24 * socketMask;
  }

  float ph1 = pos.x * 2.8 - pos.y * 2.3 + pos.z * 1.8 - u_flowPh * 1.25;
  float ph2 = pos.x * 4.8 + pos.y * 3.9 - pos.z * 3.0 + u_flowPh * 1.75;
  float disp = sin(ph1) * amp + cos(ph2) * (amp * 0.34);

  vec3 displaced = pos + normal * disp;
  vec3 pertNormal = normal;
  if (amp > 0.0001) {
    vec3 grad = vec3(
      cos(ph1) * 2.9 * amp - sin(ph2) * 5.1 * amp * 0.36,
      -cos(ph1) * 2.4 * amp - sin(ph2) * 4.2 * amp * 0.36,
      cos(ph1) * 1.9 * amp + sin(ph2) * 3.2 * amp * 0.36
    );
    pertNormal = normalize(normal - (grad - normal * dot(normal, grad)) * 0.85);
  }

  vec4 localPos = vec4(displaced, 1.0);
  mat4 worldMat = modelMatrix;
  #ifdef USE_INSTANCING
    worldMat = modelMatrix * instanceMatrix;
  #endif

  vec4 wp = worldMat * localPos;
  vWorldPos = wp.xyz;
  // Exact inverse-transpose normal transform so non-uniformly scaled coral tendrils keep true silver-chrome normals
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
uniform vec2 u_spinePulse;
uniform float u_isArc;
uniform float u_isCoral;

varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vViewNormal;

${COMMON_GLSL}

// High-contrast dark-studio liquid mercury environment reflection (deep obsidian core + crisp silver/gold/cyan bands)
vec3 sampleStudioEnv(vec3 R, float heat, float harmony, float rough) {
  float sharp = 1.0 - 0.52 * rough;
  float topSoftbox = pow(max(0.0, dot(R, normalize(vec3(-0.22, 0.88, 0.42)))), mix(18.0, 5.0, rough));
  float upperStrip = exp(-pow((R.y - 0.28 + 0.16 * R.x) / mix(0.068, 0.22, rough), 2.0)) * smoothstep(-0.25, 0.65, R.z);
  float lowerStrip = exp(-pow((R.y + 0.44 - 0.18 * R.x) / mix(0.082, 0.25, rough), 2.0)) * smoothstep(-0.30, 0.60, R.z);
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

  if (u_skin > 0.005 && u_isArc < 0.5) {
    vec3 gp = vWorldPos * 32.0;
    vec3 grain = vec3(
      noise3(gp + vec3(1.7, 0.0, 0.0)) - 0.5,
      noise3(gp + vec3(0.0, 3.1, 0.0)) - 0.5,
      noise3(gp + vec3(0.0, 0.0, 5.3)) - 0.5
    );
    N = normalize(N + grain * (0.36 * u_skin));
  }

  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.8);
  vec3 R = reflect(-V, N);
  float rough = u_isArc > 0.5
    ? 0.020
    : clamp(0.035 + 0.32 * u_skin + 0.16 * u_mudFog, 0.02, 0.72);

  vec3 studioRefl = sampleStudioEnv(R, u_heat, u_harmony, rough);

  vec3 keyL = normalize(vec3(-0.42, 0.80, 0.62));
  vec3 rimL = normalize(vec3(0.68, 0.54, -0.32));
  float specExp = u_isArc > 0.5 ? 140.0 : mix(110.0, 36.0, u_skin);
  float specKey = pow(max(0.0, dot(N, normalize(keyL + V))), specExp);
  float specRim = pow(max(0.0, dot(N, normalize(rimL + V))), specExp * 0.72);
  vec3 glintCol = mix(vec3(1.04, 1.08, 1.22), vec3(1.85, 0.82, 0.40), u_heat * 0.75);
  vec3 directSpec = glintCol * (specKey * (1.55 + 0.65 * u_skin) + specRim * 0.78);

  // 1. Clear Dark-Backed Refractive Water-Glass (creatures/glass/albedo.jpg & concepts/sheet.png #1)
  vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), u_resolution);
  vec2 refrBase = vViewNormal.xy * (u_isArc > 0.5 ? 0.082 : (0.064 + 0.026 * u_viscosity));
  float dispSpread = 0.06 + 0.08 * u_crystals + 0.16 * u_phaseSlouch;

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

  // Thrown liquid splash plumes & droplets have vivid bright silver/ruby Fresnel rims so they shine against black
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

  // Coral filigree branches & terminal beads gleam like bright polished silver-violet quicksilver (Clip 4)
  if (u_isCoral > 0.5) {
    vec3 coralRim = mix(vec3(0.62, 0.72, 1.05), vec3(1.75, 0.35, 0.12), u_heat) * pow(1.0 - ndotv, 1.55);
    chromeCol = studioRefl * metalBaseTint * 1.25 + coralRim * 0.95 + directSpec * 1.35;
  }

  // Warm golden inner-bezel reflection on heavy bass (concepts/sheet.png #2)
  float portalRim = exp(-pow((length(vWorldPos.xy) - 0.42) / 0.18, 2.0));
  chromeCol += vec3(1.38, 0.74, 0.14) * portalRim * max(0.0, u_heartbeat - 0.38) * (1.0 - u_heat) * 1.15;

  float effChrome = u_isArc > 0.5 ? (u_chrome * 0.22) : (u_isCoral > 0.5 ? max(0.88, u_chrome) : u_chrome);
  vec3 col = mix(clearLiquidCol, chromeCol, smoothstep(0.0, 1.0, effChrome));

  // Travelling diagonal LFO light wave
  float spineCoord = dot(vWorldPos, normalize(vec3(0.76, 0.54, 0.12)));
  float spineBand = exp(-pow((spineCoord - mix(-1.25, 1.25, u_spinePulse.x)) / 0.28, 2.0)) * u_spinePulse.y;
  col += mix(vec3(0.38, 0.94, 1.35), vec3(1.90, 0.62, 0.16), u_heat) * spineBand * (0.55 + 0.48 * fresnel);

  // Flaw: high-strain surface tension shimmer
  float strainShimmer = smoothstep(0.45, 0.95, u_strain);
  if (strainShimmer > 0.005 && u_isArc < 0.5) {
    float shim = pow(noise3(vWorldPos * 28.0), 5.0) * fresnel;
    col += mix(vec3(0.85, 0.95, 1.25), vec3(1.8, 0.85, 0.35), u_heat) * shim * strainShimmer * 1.1;
  }

  float centerProx = exp(-dot(vWorldPos.xy, vWorldPos.xy) * 1.15);
  col += vec3(2.1, 1.4, 0.80) * u_whiteHot * centerProx * (0.32 + 0.65 * fresnel);

  col = applyMudAndAwake(col, vWorldPos, u_mudFog, u_awakeGain);
  gl_FragColor = vec4(col, 1.0);
}
`;

function makeCurvedCoralSegmentGeo() {
  // Organic gently S-curved, tapered coral branch from (0,0,0) to (0,1,0) so fractal branches read as living coral, never straight pipes
  const curve = new CatmullRomCurve3([
    new Vector3(0.0, 0.0, 0.0),
    new Vector3(0.085, 0.33, 0.03),
    new Vector3(-0.045, 0.68, -0.02),
    new Vector3(0.0, 1.0, 0.0),
  ]);
  const geo = new TubeGeometry(curve, 10, 1.0, 8, false);
  const pos = geo.attributes.position;
  const p = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const t = Math.max(0, Math.min(1, p.y));
    curve.getPoint(t, c);
    const taper = 1.0 - 0.36 * t;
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

  function addBranch(parentIdx, rootPos, dir, len, radius, gen) {
    const d = dir.clone().normalize();
    const quat = new Quaternion().setFromUnitVectors(upAxis, d);
    // Random roll around branch axis so S-curves fan organically in 3D
    const roll = new Quaternion().setFromAxisAngle(d, rand() * Math.PI * 2);
    quat.premultiply(roll);
    const phase = rand() * Math.PI * 2;
    const myIdx = segments.length;
    segments.push({
      parentIdx,
      rootPos: rootPos ? rootPos.clone() : null,
      dir: d,
      len,
      radius,
      quat,
      gen,
      phase,
      curTip: new Vector3(),
    });

    if (gen >= 3) return;
    const childCount = gen === 0 ? 3 : 2;
    const spread = gen === 0 ? 0.54 : gen === 1 ? 0.60 : 0.66;

    const ref = Math.abs(d.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    const tangent = new Vector3().crossVectors(d, ref).normalize();
    const bitangent = new Vector3().crossVectors(d, tangent).normalize();

    for (let c = 0; c < childCount; c++) {
      const fanAngle =
        childCount === 3
          ? (c - 1) * spread + (rand() - 0.5) * 0.18
          : (c === 0 ? -1 : 1) * spread * (0.80 + 0.36 * rand());
      const zTilt = (rand() - 0.5) * 0.28;
      const childDir = d
        .clone()
        .multiplyScalar(Math.cos(fanAngle))
        .addScaledVector(tangent, Math.sin(fanAngle))
        .addScaledVector(bitangent, zTilt)
        .normalize();
      // Every child attaches cleanly to its parent's exact tip bead (zero detached floating sticks!)
      addBranch(myIdx, null, childDir, len * (0.66 + 0.12 * rand()), radius * 0.68, gen + 1);
    }
  }

  // Outer perimeter roots growing radially outward from the folded collar
  const outerRoots = 16;
  for (let i = 0; i < outerRoots; i++) {
    const ang = (i / outerRoots) * Math.PI * 2;
    if (ang > 0.26 && ang < 1.14) continue;
    const rx = Math.cos(ang) * 1.02;
    const ry = Math.sin(ang) * 0.48;
    const rz = 0.05 + (rand() - 0.5) * 0.10;
    const dir = new Vector3(Math.cos(ang) * 1.18, Math.sin(ang) * 0.90, (rand() - 0.5) * 0.16).normalize();
    addBranch(-1, new Vector3(rx, ry, rz), dir, 0.26 + 0.08 * Math.abs(Math.cos(ang)), 0.024, 0);
  }

  // Secondary iris-bezel coral crown at generation >= 1 (Clip 4 chrome coral crown)
  const innerRoots = 12;
  for (let i = 0; i < innerRoots; i++) {
    const ang = (i / innerRoots) * Math.PI * 2 + 0.15;
    if (ang > 0.30 && ang < 1.10) continue;
    const rx = Math.cos(ang) * 0.42;
    const ry = Math.sin(ang) * 0.42;
    addBranch(-1, new Vector3(rx, ry, 0.20), new Vector3(Math.cos(ang), Math.sin(ang), 0.08).normalize(), 0.22, 0.017, 1);
  }

  return segments;
}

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
    u_spinePulse: { value: new Vector2(0, 0) },
  };

  // Surrounding 3D frost-fractal space plane behind the creature (Clip 5)
  const fieldGeo = new PlaneGeometry(5.6, 3.3);
  const fieldMat = new ShaderMaterial({
    uniforms: {
      u_fieldGlow: u.u_fieldGlow,
      u_heat: u.u_heat,
      u_flowPh: u.u_flowPh,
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
      u_chrome: u.u_chrome,
      u_veinGlow: u.u_veinGlow,
      u_heat: u.u_heat,
      u_whiteHot: u.u_whiteHot,
      u_heartbeat: u.u_heartbeat,
      u_viscosity: u.u_viscosity,
      u_crystals: u.u_crystals,
      u_splitOffset: u.u_splitOffset,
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

  const makeShellMat = (waveAmp, isArc, isCoral) =>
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
        u_flowPh: u.u_flowPh,
        u_breath: u.u_breath,
        u_eyeOpen: u.u_eyeOpen,
        u_waveAmp: { value: waveAmp },
        u_spinePulse: u.u_spinePulse,
        u_isArc: { value: isArc ? 1.0 : 0.0 },
        u_isCoral: { value: isCoral ? 1.0 : 0.0 },
      },
      vertexShader: SHELL_VERT,
      fragmentShader: SHELL_FRAG,
    });

  const bodyShellMat = makeShellMat(1.0, false, false);
  const bezelShellMat = makeShellMat(0.35, false, false);
  const arcShellMat = makeShellMat(0.45, true, false);
  const beadShellMat = makeShellMat(0.10, true, false);
  const coralMat = makeShellMat(0.0, false, true);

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
    new Vector3(-0.62, 0.36, 0.24),
    new Vector3(-0.58, -0.40, 0.24),
    new Vector3(0.58, -0.40, 0.24),
    new Vector3(0.62, 0.36, 0.24),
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
  let width = 0;
  let height = 0;

  const tmpMat = new Matrix4();
  const tmpPos = new Vector3();
  const tmpScale = new Vector3();
  const zeroMat = new Matrix4().makeScale(0, 0, 0);

  fetch(glbUrl)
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

      organismGroup.add(parts.flowerLeft);
      organismGroup.add(parts.flowerRight);

      let bezelFlowerGeo = null;
      let domeFlowerGeo = null;
      let outerFlowerGeo = null;
      let innerFlowerGeo = null;
      let pupilFlowerGeo = null;

      for (const mesh of nodes) {
        ownedGeometries.add(mesh.geometry);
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
          mesh.material = arcShellMat;
          const radialDir = basePos.clone().setZ(basePos.z * 0.35).normalize();
          parts.arcs.push({ mesh, basePos, radialDir });
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else if (name.startsWith("Glass_Bead_")) {
          mesh.material = beadShellMat;
          parts.beads.push({ mesh, basePos, baseScale });
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        } else {
          mesh.material = bodyShellMat;
          refractiveShells.push(mesh);
          organismGroup.add(mesh);
        }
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
      if (!disposed) console.warn("alive-3d: could not load organism.glb", err);
    });

  return {
    render(state) {
      if (disposed) return;

      if (canvas.width !== width || canvas.height !== height) {
        width = Math.max(1, canvas.width);
        height = Math.max(1, canvas.height);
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
      u.u_spinePulse.value.set(state.spinePos, state.spineGlow);

      fieldMesh.visible = state.fieldGlow > 0.01;

      const splitOffset = 0.44 * state.splitAmt;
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
      const stretchX = 1.0 + 0.44 * state.wingSpan;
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

      // Keep Body_Shell subtly thinned at extreme fractal depth without pulling away from splash arc roots
      const latticeDissolve = Math.max(0, Math.min(1, (state.branchDepth - 2.4) / 1.6));
      const bodyScale = 1.0 - 0.24 * latticeDissolve;
      for (let i = 0; i < parts.bodyShells.length; i++) {
        parts.bodyShells[i].scale.setScalar(bodyScale);
      }
      if (parts.innerCavern) parts.innerCavern.scale.setScalar(1.0 - 0.18 * latticeDissolve);

      // 3. Always-Visible Cabochon Eye / Crystal Mandala Iris + Twin Figure-8 Bezel Split + Satellite Flowers
      const flowerScale = (1.0 - 0.24 * state.splitAmt) * (0.94 + 0.18 * state.heartbeat);
      const eyeVisScale = 0.84 + 0.20 * state.eyeOpen;
      const gazeY = state.camRotX * 0.38;
      const gazeX = state.camRotY * 0.28;

      parts.flowerLeft.position.x = -splitOffset;
      parts.flowerLeft.scale.setScalar(flowerScale * eyeVisScale);
      parts.flowerLeft.rotation.set(gazeX, gazeY, 0);

      // Smoothly bud Flower_Right out from behind Flower_Left above splitAmt > 0.06 so two convex domes
      // NEVER slice each other with a vertical Z-buffer seam when merged
      if (state.splitAmt <= 0.06) {
        parts.flowerRight.visible = false;
      } else {
        parts.flowerRight.visible = true;
        const budScale = Math.min(1.0, (state.splitAmt - 0.06) / 0.20);
        parts.flowerRight.position.x = splitOffset;
        parts.flowerRight.position.z = 0.20 - 0.015 * (1.0 - budScale);
        parts.flowerRight.scale.setScalar(flowerScale * eyeVisScale * budScale);
        parts.flowerRight.rotation.set(gazeX, gazeY, 0);
      }

      const mergeAngleOffset = (Math.PI / 12) * (1.0 - state.splitAmt);
      const spin = state.flowPh * 0.16;
      if (parts.flowerLeftOuter) parts.flowerLeftOuter.rotation.z = spin;
      if (parts.flowerLeftInner) parts.flowerLeftInner.rotation.z = -spin * 1.35 + 0.26;
      if (parts.flowerRightOuter) parts.flowerRightOuter.rotation.z = -spin + mergeAngleOffset;
      if (parts.flowerRightInner) parts.flowerRightInner.rotation.z = spin * 1.35 + 0.26 + mergeAngleOffset;

      for (let k = 0; k < parts.satFlowers.length; k++) {
        const sat = parts.satFlowers[k];
        const bloomAmt = Math.max(0, Math.min(1, state.extraFlowers - k));
        if (bloomAmt <= 0.01) {
          sat.group.visible = false;
          sat.bezel.visible = false;
        } else {
          sat.group.visible = true;
          sat.bezel.visible = true;
          sat.group.scale.setScalar(bloomAmt * 0.52 * eyeVisScale * (1.0 + 0.12 * state.heartbeat));
          sat.group.rotation.set(gazeX * 0.8, gazeY * 0.8, 0);
          sat.outer.rotation.z = spin * (k % 2 === 0 ? 1.2 : -1.2) + k;
          sat.inner.rotation.z = -spin * (k % 2 === 0 ? 1.5 : -1.5);
        }
      }

      if (parts.starburst) {
        const starScale = (0.35 + 1.25 * state.heartbeat + 1.20 * state.whiteHot) * (1.0 - 0.35 * state.splitAmt);
        parts.starburst.visible = state.heartbeat > 0.38 || state.whiteHot > 0.05;
        parts.starburst.scale.setScalar(Math.max(0.01, starScale));
        parts.starburst.rotation.z = -spin * 0.5;
      }

      // 4. Axis 3: Procedural 4-generation Curved Silver-Chrome Coral Lattice + Connected Joint/Tip Beads
      if (state.branchDepth <= 0.16) {
        coralBranchInst.visible = false;
        coralBeadInst.visible = false;
      } else {
        coralBranchInst.visible = true;
        coralBeadInst.visible = true;
        const latticeExpand = 1.0 + 0.14 * Math.max(0, state.branchDepth - 1.5);
        for (let i = 0; i < coralSegments.length; i++) {
          const seg = coralSegments[i];
          const gAmt = Math.max(0, Math.min(1, state.branchDepth - seg.gen));
          if (gAmt <= 0.02) {
            coralBranchInst.setMatrixAt(i, zeroMat);
            coralBeadInst.setMatrixAt(i, zeroMat);
          } else {
            if (seg.parentIdx < 0) {
              const sway = 0.014 * Math.sin(state.flowPh + seg.phase);
              tmpPos.set(seg.rootPos.x * bodyScale, seg.rootPos.y * bodyScale + sway, seg.rootPos.z);
            } else {
              // Start from exact world tip of parent segment so branches NEVER detach
              tmpPos.copy(coralSegments[seg.parentIdx].curTip);
            }
            const curLen = seg.len * gAmt * latticeExpand;
            const curRad = seg.radius * (0.42 + 0.58 * gAmt);
            tmpScale.set(curRad, curLen, curRad);
            tmpMat.compose(tmpPos, seg.quat, tmpScale);
            coralBranchInst.setMatrixAt(i, tmpMat);

            seg.curTip.copy(tmpPos).addScaledVector(seg.dir, curLen);
            const beadR = curRad * 1.48;
            tmpScale.set(beadR, beadR, beadR);
            tmpMat.compose(seg.curTip, seg.quat, tmpScale);
            coralBeadInst.setMatrixAt(i, tmpMat);
          }
        }
        coralBranchInst.instanceMatrix.needsUpdate = true;
        coralBeadInst.instanceMatrix.needsUpdate = true;
      }

      // 5. Refractive Beveled Quartz Crystal Bank
      for (let i = 0; i < parts.crystals.length; i++) {
        const c = parts.crystals[i];
        const push = 0.18 * state.crystals;
        const shiver = state.strain > 0.38 ? 0.012 * state.strain * Math.sin(state.tremblePh * 1.7 + i * 2.3) : 0;
        c.mesh.position.set(
          c.basePos.x + c.growthDir.x * push + shiver,
          c.basePos.y + c.growthDir.y * push,
          c.basePos.z + c.growthDir.z * push
        );
        c.mesh.scale.set(1.0, 1.0 + 0.28 * state.crystals, 1.0);
      }

      // 6. Curved Clear Liquid Splash Arcs (tucked inside body below throwAmt = 0.22)
      for (let i = 0; i < parts.arcs.length; i++) {
        const a = parts.arcs[i];
        const waveMod = 0.08 * Math.sin(state.flowPh * 1.15 + i * 1.73) * state.throwAmt;
        const effThrow = state.throwAmt + waveMod;
        if (effThrow < 0.22) {
          a.mesh.visible = false;
        } else {
          a.mesh.visible = true;
          const stretch = Math.min(1.25, (effThrow - 0.22) / 0.68);
          const rootShift = 0.10 * stretch;
          a.mesh.position.set(
            a.basePos.x + a.radialDir.x * rootShift,
            a.basePos.y + a.radialDir.y * rootShift,
            a.basePos.z + a.radialDir.z * rootShift
          );
          a.mesh.scale.setScalar(0.42 + 0.80 * stretch);
        }
      }

      // 7. 36 Clear Refractive Beads
      const orbitSpan =
        (0.76 + 0.68 * state.droplets + 0.22 * state.wingSpan + 0.24 * Math.max(0, state.flinch)) *
        (0.84 + 0.16 * state.awake);
      for (let i = 0; i < parts.beads.length; i++) {
        const b = parts.beads[i];
        const ang = state.beadPh * (i % 2 === 0 ? 1 : -0.82) + i * 2.39996;
        const ca = Math.cos(ang * 0.35);
        const sa = Math.sin(ang * 0.35);
        const bx = b.basePos.x * ca - b.basePos.z * sa * 0.35;
        const bz = b.basePos.z * ca + b.basePos.x * sa * 0.35;
        const bob = 0.045 * Math.sin(state.beadPh * 1.4 + i * 1.7);
        b.mesh.position.set(bx * orbitSpan, (b.basePos.y + bob) * orbitSpan, bz * orbitSpan);
        const pulseScale = 1.0 + 0.24 * state.droplets + 0.12 * state.heartbeat;
        b.mesh.scale.copy(b.baseScale).multiplyScalar(pulseScale);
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
      for (const g of ownedGeometries) g.dispose();
      ownedGeometries.clear();
      for (const m of allMaterials) m.dispose();
      interiorTarget.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
