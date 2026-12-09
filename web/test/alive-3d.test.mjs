import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import createAlive3DCreature from "../../creatures/alive-3d/creature.js";
import { openRenderer } from "./browser-render.mjs";
import { makeStubCanvas } from "./stub-canvas.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const PACKAGES = ["esbuild", "three", "postprocessing"].map(
  (name) => new URL(`../../tools/3d-stack/node_modules/${name}/package.json`, import.meta.url)
);

const W = 960;
const H = 540;
const zeros = (n) => Array(n).fill(0);
const BASE = Object.freeze({
  time: 0, dt: 0,
  awake: 0, level: 0, peak: 0, bands: zeros(6), brightness: 0, width: 0, notes: 0,
  env: zeros(4), lfo: zeros(10), lfoPhase: zeros(10), lfoLead: -1, tempo: 120,
  drive: 0, cutoff: 0.8, resonance: 0.2, warp: 0, space: 0.3, squeeze: 0,
  edge: 0.46, formant: 0, spread: 0, pointerX: -1, pointerY: -1, mud: 0, phase: 0, strain: 0,
});
const NOTE = Object.freeze({
  awake: 1, level: 0.25, peak: 0.25, notes: 1,
  env: [0.8, 0.5, 0.5, 0.5], bands: [0.12, 0.12, 0.08, 0.08, 0.06, 0.04], brightness: 0.3,
});

let renderer = null;
before(async () => {
  renderer = await openRenderer();
});
after(async () => {
  if (renderer) await renderer.close();
});

function skipWithoutBrowser(t) {
  if (renderer) return false;
  t.skip("no headless Chrome through Playwright on this machine");
  return true;
}

function meanRgb(frame, x0, y0, x1, y1) {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [R, G, B] = frame.rgbAt(x, y);
      r += R;
      g += G;
      b += B;
      n++;
    }
  }
  return [r / n, g / n, b / n];
}

test("creatures/alive-3d/engine.bundle.js matches tools/3d-stack/alive3d-engine.mjs and TRAITS.md is current", (t) => {
  const traits = readFileSync(new URL("../../creatures/alive-3d/TRAITS.md", import.meta.url), "utf8");
  assert.equal(/dims warm core light by `60%`/.test(traits), false, "removed stale phaseSlouch 60% dimming claim");
  assert.equal(/u_droplets/.test(traits), false, "removed nonexistent u_droplets uniform from TRAITS.md");
  assert.equal(/`u_awake`/.test(traits), false, "removed nonexistent u_awake uniform from TRAITS.md");
  assert.equal(/lab\/creature-refs\//.test(traits), false, "removed nonexistent in-repo lab/creature-refs/ paths");
  assert.equal(/heartbeat swell, and liquid wave/.test(traits), false, "removed false strain heartbeat stiffening claim");
  for (const term of [
    "u_chrome", "u_heat", "u_whiteHot", "u_fieldGlow", "u_frostWarp", "u_splitOffset",
    "u_awakeGain", "u_eyeAwakeGain", "branchDepth", "extraFlowers", "viscSound * 0.52",
  ]) {
    assert.ok(traits.includes(term), `TRAITS.md documents ${term}`);
  }

  if (!PACKAGES.every((p) => existsSync(p))) {
    return t.skip("tools/3d-stack packages not installed (npm install in tools/3d-stack)");
  }
  const out = execFileSync(process.execPath, ["tools/3d-stack/alive3d-build.mjs", "--check"], { cwd: REPO, encoding: "utf8" });
  assert.match(out, /matches its source/);
});

test("alive3d-engine.mjs GLSL shaders avoid undefined pow(..., 2.0), inverted smoothstep, raw atan, and zero-scale instance matrices", () => {
  const src = readFileSync(new URL("../../tools/3d-stack/alive3d-engine.mjs", import.meta.url), "utf8");
  const glslBlocks = [...src.matchAll(/const\s+[A-Z_]+(?:_GLSL|_VERT|_FRAG)\s*=\s*`([\s\S]*?)`;/g)].map((m) => m[1]);
  assert.equal(glslBlocks.length, 12, "extracted all 12 GLSL shader blocks");

  const fullGlsl = glslBlocks.join("\n");
  assert.equal(/\bpow\s*\([^;]*,\s*2\.0\s*\)/.test(fullGlsl), false, "no shader source contains pow(..., 2.0)");

  for (const m of fullGlsl.matchAll(/\bsmoothstep\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)) {
    const edge0 = Number(m[1]);
    const edge1 = Number(m[2]);
    assert.ok(edge0 < edge1, `smoothstep edges must satisfy edge0 < edge1, got smoothstep(${m[1]}, ${m[2]}, ...)`);
  }

  const nonHelperLines = fullGlsl
    .split("\n")
    .filter((line) => !line.includes("atan(y, x)"));
  assert.equal(/\batan\s*\(/.test(nonHelperLines.join("\n")), false, "all atan() calls go through safeAtan(y, x)");

  assert.equal(/\bzeroMat\b/.test(src), false, "inactive coral instances are compacted via .count instead of zeroMat");
  assert.ok(src.includes("coralBranchInst.dispose()") && src.includes("coralBeadInst.dispose()"), "disposes coral instanced meshes");
  assert.ok(src.includes("parts.beadInst.dispose()"), "disposes orbiting bead instanced mesh");
  assert.ok(src.includes("AbortController"), "aborts in-flight organism.glb fetch on dispose()");
});

test("alive-3d CPU state: phases stay continuous across wraps, dt=0 freezes all state, sleep tucks wet plumes, and coral cradles precede satellites", () => {
  // 1. dt === 0 freezes every state field even if time/awake/signals vary (e.g. backward scrub or pause)
  {
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createAlive3DCreature(canvas);
    creature.draw({ ...BASE, ...NOTE, time: 0, dt: 0, space: 0.8, warp: 0.6, drive: 0.5 });
    creature.draw({ ...BASE, ...NOTE, time: 0.05, dt: 0.05, space: 0.8, warp: 0.6, drive: 0.5 });
    const snap = structuredClone(uniforms);
    creature.draw({ ...BASE, time: 42.7, dt: 0, awake: 0, space: 0, warp: 0, drive: 0 });
    assert.deepEqual(uniforms, snap, "dt === 0 leaves every state scalar completely unchanged");
    creature.dispose();
  }

  // 2. Sleeping on a wet patch (space = 0.95, awake = 0) tucks splash plumes; medium-drive hot frost suppresses coral stubs
  {
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createAlive3DCreature(canvas);
    creature.draw({ ...BASE, time: 0, dt: 0, awake: 0, space: 0.95 });
    assert.equal(uniforms.u_throwAmt, 0, "sleeping creature on wet patch keeps throwAmt at 0");
    creature.dispose();

    const { canvas: c2, uniforms: u2 } = makeStubCanvas();
    const hotFrostA = createAlive3DCreature(c2);
    hotFrostA.draw({ ...BASE, ...NOTE, time: 0, dt: 0, drive: 0.6, warp: 0.8, space: 0 });
    assert.equal(u2.u_branchDepth, 0, "medium drive + high warp suppresses gen-0 coral stubs");
    hotFrostA.dispose();

    const { canvas: c3, uniforms: u3 } = makeStubCanvas();
    const hotFrostB = createAlive3DCreature(c3);
    hotFrostB.draw({ ...BASE, ...NOTE, time: 0, dt: 0, drive: 0.6, warp: 0.5, space: 0.95 });
    assert.equal(u3.u_branchDepth, 0, "medium drive + medium warp + wet space suppresses gen-0 coral stubs");
    hotFrostB.dispose();
  }

  // 3. Satellite flowers never start blooming before their gen-2 coral cradles (branchDepth > 2.00)
  {
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createAlive3DCreature(canvas);
    creature.draw({ ...BASE, ...NOTE, time: 0, dt: 0 });
    for (let i = 1; i <= 120; i++) {
      creature.draw({
        ...BASE,
        ...NOTE,
        time: i / 60,
        dt: 1 / 60,
        notes: 3,
        warp: 0.9,
        formant: 0.6,
      });
      if (uniforms.u_extraFlowers > 0.001) {
        assert.ok(
          uniforms.u_branchDepth > 2.0,
          `satellite flowers (${uniforms.u_extraFlowers}) bloomed before gen-2 coral cradles (${uniforms.u_branchDepth})`
        );
      }
    }
    assert.ok(uniforms.u_extraFlowers > 3.9, "all 4 satellite flowers reach full bloom after cradles grow");
    creature.dispose();
  }

  // 4. All 5 phase accumulators wrap cleanly without snapping any fractional JS/GLSL multiplier and stay bounded
  {
    const { canvas, uniforms } = makeStubCanvas();
    const creature = createAlive3DCreature(canvas);
    const dt = 0.1;
    const activeSig = {
      ...BASE,
      ...NOTE,
      awake: 1,
      warp: 1,
      space: 1,
      phase: 1,
      strain: 0,
      formant: 1,
      bands: [0.02, 0.02, 0.35, 0.35, 0.02, 0.02],
      level: 0.35,
      env: [1, 0.5, 0.5, 0.5],
    };
    creature.draw({ ...activeSig, time: 0, dt: 0 });

    const mults = {
      u_flowPh: [-0.15, -0.18, 0.24, 0.117, -0.156, -0.45, 0.35, -1.25, 1.75, -0.82, 0.14, -0.189, 0.168, -0.21, -0.07, 1.0, 1.15],
      u_spiralPh: [0.5, 2.2],
      u_beadPh: [0.35, -0.287, 1.4],
      u_idlePh: [1.0, 1.15, 1.3],
      u_tremblePh: [1.0, 1.7],
    };
    const maxRates = {
      u_flowPh: (0.55 + 2.7) * 1.18,
      u_spiralPh: 1.2 + 4.4,
      u_beadPh: 0.28 + 0.90,
      u_idlePh: 0.50,
      u_tremblePh: 22.0,
    };
    const wrapsSeen = { u_flowPh: 0, u_spiralPh: 0, u_beadPh: 0, u_idlePh: 0, u_tremblePh: 0 };
    let prev = { ...uniforms };

    for (let stepIdx = 1; stepIdx <= 55000; stepIdx++) {
      creature.draw({ ...activeSig, time: stepIdx * dt, dt });
      for (const key of Object.keys(mults)) {
        const curPh = uniforms[key];
        const prevPh = prev[key];
        assert.ok(curPh >= 0 && curPh < 6284, `${key} stays bounded for float32 precision (${curPh})`);
        if (curPh < prevPh) {
          wrapsSeen[key]++;
          for (const k of mults[key]) {
            const dSin = Math.abs(Math.sin(curPh * k) - Math.sin(prevPh * k));
            const dCos = Math.abs(Math.cos(curPh * k) - Math.cos(prevPh * k));
            const maxStep = dt * maxRates[key] * Math.abs(k) + 1e-6;
            assert.ok(dSin <= maxStep && dCos <= maxStep, `${key} * ${k} snapped across wrap (dSin=${dSin}, dCos=${dCos}, max=${maxStep})`);
          }
        }
      }
      prev = { ...uniforms };
    }

    for (const [key, count] of Object.entries(wrapsSeen)) {
      assert.ok(count >= 1, `exercised at least one wrap for ${key} (got ${count})`);
    }
    creature.dispose();
  }
});

test("alive-3d cool twin and single-core bass states render violet-blue mandala cores and green-cyan lower belly veins without gold flood", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const twin = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, level: 0.3 },
    { width: W, height: H, seconds: 1.8 }
  );
  assert.ok(renderer.wasRequested("/creatures/alive-3d/engine.bundle.js"), "loaded engine.bundle.js");
  assert.ok(renderer.wasRequested("/creatures/alive-3d/organism.glb"), "loaded organism.glb");

  const [lR, , lB] = meanRgb(twin, 365, 220, 425, 280);
  const [rR, , rB] = meanRgb(twin, 535, 220, 595, 280);
  assert.ok(lB > lR * 1.35 && lB > 70, `left cool flower is violet-blue/cyan, not gold (R=${lR.toFixed(1)}, B=${lB.toFixed(1)})`);
  assert.ok(rB > rR * 1.35 && rB > 70, `right cool flower is violet-blue/cyan, not gold (R=${rR.toFixed(1)}, B=${rB.toFixed(1)})`);

  const [vR, vG] = meanRgb(twin, 445, 315, 515, 380);
  assert.ok(vG > vR * 1.25 && vG > 12, `lower belly veins carry green/cyan over red/amber (R=${vR.toFixed(1)}, G=${vG.toFixed(1)})`);

  const bassTrack = await renderer.render("alive-3d", "bass-lfo", { width: W, height: H, seconds: 2.2 });
  const [bR, , bB] = meanRgb(bassTrack, 445, 225, 515, 295);
  assert.ok(bB > bR * 1.15 && bB > 60, `bass-lfo single-core flower stays violet-blue/cyan (R=${bR.toFixed(1)}, B=${bB.toFixed(1)})`);
});

test("alive-3d hot look keeps obsidian body and saturated ruby crystals without steady-state whiteout, and flashes whiteHot on hard hit", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const [steadyHot, hitPeak, postHit] = await renderer.renderTimeline(
    "/creatures/alive-3d/creature.js",
    BASE,
    [
      { at: 0.0, signals: { ...NOTE, notes: 2, drive: 0.95, level: 0.35, peak: 0.20 } },
      { at: 1.6, signals: { ...NOTE, notes: 2, drive: 0.95, level: 0.45, peak: 0.98 } },
      { at: 2.05, signals: { ...NOTE, notes: 2, drive: 0.95, level: 0.35, peak: 0.25 } },
    ],
    [1.5, 1.85, 3.2],
    { width: W, height: H }
  );

  const fullLuma = steadyHot.meanLuma(0, 0, W - 1, H - 1);
  assert.ok(fullLuma < 45, `steady-state hot frame stays dark obsidian without whiteout (mean luma ${fullLuma.toFixed(1)})`);

  const [cR, cG, cB] = meanRgb(steadyHot, 540, 85, 675, 185);
  assert.ok(cR > 35 && cR > cG * 2.4 && cR > cB * 2.4, `ruby crystals stay deep red, not pink-white (RGB=${cR.toFixed(1)},${cG.toFixed(1)},${cB.toFixed(1)})`);

  const steadyCenter = steadyHot.meanLuma(360, 200, 600, 320);
  const hitCenter = hitPeak.meanLuma(360, 200, 600, 320);
  const settledCenter = postHit.meanLuma(360, 200, 600, 320);
  assert.ok(hitCenter > steadyCenter * 1.12, `hard hit flares core (${hitCenter.toFixed(1)} vs steady ${steadyCenter.toFixed(1)})`);
  assert.ok(settledCenter < hitCenter * 0.94, `flare decays after transient (${settledCenter.toFixed(1)} vs hit ${hitCenter.toFixed(1)})`);
});

test("alive-3d frost field lights from space OR drive+warp, and fractal coral renders all 5 flowers and outer chrome boughs", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const noFrost = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, drive: 0.75, warp: 0, space: 0, level: 0.2 },
    { width: W, height: H, seconds: 1.8 }
  );
  const spaceFrost = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, drive: 0.6, warp: 0.5, space: 0.95, level: 0.2 },
    { width: W, height: H, seconds: 1.8 }
  );
  const hotWarpOnlyFrost = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, drive: 0.75, warp: 0.85, space: 0, level: 0.2 },
    { width: W, height: H, seconds: 1.8 }
  );
  const fractal = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 5, warp: 0.9, formant: 0.6 },
    { width: W, height: H, seconds: 1.8 }
  );

  const cornerLuma = (frame) => (frame.meanLuma(60, 40, 250, 150) + frame.meanLuma(710, 390, 900, 500)) * 0.5;
  const bgDry = cornerLuma(noFrost);
  const bgSpaceFrost = cornerLuma(spaceFrost);
  const bgHotWarpFrost = cornerLuma(hotWarpOnlyFrost);
  assert.ok(bgSpaceFrost > 12 && bgSpaceFrost > bgDry * 4 + 8, `space=0.95 frost lights surrounding space (${bgSpaceFrost.toFixed(1)} vs dry ${bgDry.toFixed(1)})`);
  assert.ok(bgHotWarpFrost > 8 && bgHotWarpFrost > bgDry * 3 + 6, `drive+warp (space=0) frost lights surrounding space (${bgHotWarpFrost.toFixed(1)} vs dry ${bgDry.toFixed(1)})`);

  const coralOuter = (fractal.meanLuma(40, 40, 240, 200) + fractal.meanLuma(720, 340, 920, 500)) * 0.5;
  assert.ok(coralOuter > 18, `thick chrome coral reaches outer quadrants (mean luma ${coralOuter.toFixed(1)})`);

  // Verify all 5 mandala flowers (center + 4 diagonal satellites) render vivid violet-blue/cyan cores
  const flowerBoxes = [
    ["center", 450, 235, 510, 295],
    ["upper-left", 268, 140, 316, 188],
    ["lower-left", 278, 361, 326, 409],
    ["lower-right", 634, 361, 682, 409],
    ["upper-right", 644, 140, 692, 188],
  ];
  for (const [label, x0, y0, x1, y1] of flowerBoxes) {
    const [fR, , fB] = meanRgb(fractal, x0, y0, x1, y1);
    assert.ok(fB > 55 && fB > fR * 1.2, `5-flower coral ${label} mandala rendered violet-blue/cyan (R=${fR.toFixed(1)}, B=${fB.toFixed(1)})`);
  }

  const chordTrack = await renderer.render("alive-3d", "chord-reverb", { width: W, height: H, seconds: 2.2 });
  const [ctLR, , ctLB] = meanRgb(chordTrack, 365, 220, 425, 280);
  const [ctRR, , ctRB] = meanRgb(chordTrack, 535, 220, 595, 280);
  assert.ok(
    ctLB > 55 && ctRB > 55 && ctLB > ctLR * 1.3 && ctRB > ctRR * 1.3,
    `chord-reverb track renders bright symmetric twin violet-blue mandala cores (LB=${ctLB.toFixed(1)}, RB=${ctRB.toFixed(1)})`
  );

  const distTrack = await renderer.render("alive-3d", "distorted-flaws", { width: W, height: H, seconds: 2.2 });
  const [dtR, , dtB] = meanRgb(distTrack, 320, 180, 640, 380);
  assert.ok(
    dtR > 25 && dtR > dtB * 2.0 && distTrack.meanLuma(0, 0, W - 1, H - 1) < 42,
    `distorted-flaws track renders hot red cores & veins on dark obsidian (R=${dtR.toFixed(1)}, B=${dtB.toFixed(1)})`
  );

  const log = renderer.consoleText();
  assert.equal(/alive-3d|pageerror|THREE\.WebGLProgram/i.test(log), false, `clean WebGL2 console:\n${log}`);
});
