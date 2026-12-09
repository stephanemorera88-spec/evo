import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openRenderer } from "./browser-render.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const PACKAGES = ["esbuild", "three", "postprocessing"].map(
  (name) => new URL(`../../tools/3d-stack/node_modules/${name}/package.json`, import.meta.url)
);

const W = 960;
const H = 540;
const zeros = (n) => Array(n).fill(0);
const BASE = Object.freeze({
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
  for (const term of ["u_chrome", "u_heat", "u_whiteHot", "u_fieldGlow", "u_frostWarp", "u_splitOffset", "branchDepth", "extraFlowers"]) {
    assert.ok(traits.includes(term), `TRAITS.md documents ${term}`);
  }

  if (!PACKAGES.every((p) => existsSync(p))) {
    return t.skip("tools/3d-stack packages not installed (npm install in tools/3d-stack)");
  }
  const out = execFileSync(process.execPath, ["tools/3d-stack/alive3d-build.mjs", "--check"], { cwd: REPO, encoding: "utf8" });
  assert.match(out, /matches its source/);
});

test("alive-3d cool twin state renders violet-blue mandala cores and green-cyan lower belly veins without gold flood", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const twin = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, level: 0.3 },
    { width: W, height: H, seconds: 1.8 }
  );
  assert.ok(renderer.wasRequested("/creatures/alive-3d/engine.bundle.js"), "loaded engine.bundle.js");
  assert.ok(renderer.wasRequested("/creatures/alive-3d/organism.glb"), "loaded organism.glb");

  // Left and right twin flower sockets sit symmetrically around center x = 480 (roughly x ~ 395 and x ~ 565, y ~ 250)
  const [lR, , lB] = meanRgb(twin, 365, 220, 425, 280);
  const [rR, , rB] = meanRgb(twin, 535, 220, 595, 280);
  assert.ok(lB > lR * 1.35 && lB > 70, `left cool flower is violet-blue/cyan, not gold (R=${lR.toFixed(1)}, B=${lB.toFixed(1)})`);
  assert.ok(rB > rR * 1.35 && rB > 70, `right cool flower is violet-blue/cyan, not gold (R=${rR.toFixed(1)}, B=${rB.toFixed(1)})`);

  // Lower central belly beneath the twin bridge carries emerald-green & cyan veins (G > R)
  const [vR, vG] = meanRgb(twin, 445, 315, 515, 380);
  assert.ok(vG > vR * 1.25 && vG > 12, `lower belly veins carry green/cyan over red/amber (R=${vR.toFixed(1)}, G=${vG.toFixed(1)})`);
});

test("alive-3d hot look keeps obsidian body and saturated ruby crystals without steady-state whiteout, and flashes whiteHot on hard hit", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const [steadyHot, hitPeak, postHit] = await renderer.renderTimeline(
    "/creatures/alive-3d/creature.js",
    BASE,
    [
      { at: 0.0, signals: { ...NOTE, notes: 2, drive: 0.95, level: 0.35, peak: 0.20 } },
      { at: 1.6, signals: { ...NOTE, notes: 2, drive: 0.95, level: 0.45, peak: 0.98 } },
      { at: 1.75, signals: { ...NOTE, notes: 2, drive: 0.95, level: 0.35, peak: 0.25 } },
    ],
    [1.5, 1.7, 2.8],
    { width: W, height: H }
  );

  // Steady-state drive=0.95, level=0.35 does not white out the frame
  const fullLuma = steadyHot.meanLuma(0, 0, W - 1, H - 1);
  assert.ok(fullLuma < 45, `steady-state hot frame stays dark obsidian without whiteout (mean luma ${fullLuma.toFixed(1)})`);

  // Upper-right crystal bank stays saturated deep ruby (red >> green & blue, never pink-white)
  const [cR, cG, cB] = meanRgb(steadyHot, 540, 85, 675, 185);
  assert.ok(cR > 35 && cR > cG * 2.4 && cR > cB * 2.4, `ruby crystals stay deep red, not pink-white (RGB=${cR.toFixed(1)},${cG.toFixed(1)},${cB.toFixed(1)})`);

  // Hard transient peak hit flares the core brighter than steady state and then settles back down
  const steadyCenter = steadyHot.meanLuma(360, 200, 600, 320);
  const hitCenter = hitPeak.meanLuma(360, 200, 600, 320);
  const settledCenter = postHit.meanLuma(360, 200, 600, 320);
  assert.ok(hitCenter > steadyCenter * 1.12, `hard hit flares core (${hitCenter.toFixed(1)} vs steady ${steadyCenter.toFixed(1)})`);
  assert.ok(settledCenter < hitCenter * 0.94, `flare decays after transient (${settledCenter.toFixed(1)} vs hit ${hitCenter.toFixed(1)})`);
});

test("alive-3d frost field lights surrounding space at space=0.95 and fractal coral fills outer quadrants", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const noFrost = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, drive: 0.6, level: 0.2 },
    { width: W, height: H, seconds: 1.8 }
  );
  const frost = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 2, drive: 0.6, warp: 0.5, space: 0.95, level: 0.2 },
    { width: W, height: H, seconds: 1.8 }
  );
  const fractal = await renderer.renderModule(
    "/creatures/alive-3d/creature.js",
    { ...BASE, ...NOTE, notes: 5, warp: 0.9, formant: 0.6 },
    { width: W, height: H, seconds: 1.8 }
  );

  // Surrounding upper-left and lower-right space corners show the pale frost-white fern fractal when space=0.95
  const bgDry = (noFrost.meanLuma(60, 40, 250, 150) + noFrost.meanLuma(710, 390, 900, 500)) * 0.5;
  const bgFrost = (frost.meanLuma(60, 40, 250, 150) + frost.meanLuma(710, 390, 900, 500)) * 0.5;
  assert.ok(bgFrost > 12 && bgFrost > bgDry * 4 + 8, `frost fern fractal lights surrounding space (${bgFrost.toFixed(1)} vs dry ${bgDry.toFixed(1)})`);

  // Outer frame quadrants in 4-fractal contain thick branching liquid-chrome coral
  const coralOuter = (fractal.meanLuma(40, 40, 240, 200) + fractal.meanLuma(720, 340, 920, 500)) * 0.5;
  assert.ok(coralOuter > 18, `thick chrome coral reaches outer quadrants (mean luma ${coralOuter.toFixed(1)})`);

  // Real recorded tracks from creatures/tracks/: chord-reverb renders symmetric twin cool flowers and distorted-flaws renders hot red-obsidian look
  const chordTrack = await renderer.render("alive-3d", "chord-reverb", { width: W, height: H, seconds: 2.2 });
  const [ctLR, , ctLB] = meanRgb(chordTrack, 365, 220, 425, 280);
  const [ctRR, , ctRB] = meanRgb(chordTrack, 535, 220, 595, 280);
  assert.ok(ctLB > ctLR * 1.3 && ctRB > ctRR * 1.3, "chord-reverb track renders symmetric twin violet-blue mandala cores");

  const distTrack = await renderer.render("alive-3d", "distorted-flaws", { width: W, height: H, seconds: 2.2 });
  const [dtR, , dtB] = meanRgb(distTrack, 320, 180, 640, 380);
  assert.ok(dtR > dtB * 2.0 && distTrack.meanLuma(0, 0, W - 1, H - 1) < 42, "distorted-flaws track renders hot red cores & veins on dark obsidian");

  const log = renderer.consoleText();
  assert.equal(/alive-3d|pageerror|THREE\.WebGLProgram/i.test(log), false, `clean WebGL2 console:\n${log}`);
});
