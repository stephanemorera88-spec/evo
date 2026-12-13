// Real pixels from headless Chrome. Skipped when no browser can be started (see browser-render.mjs).
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { openRenderer, largestStep } from "./browser-render.mjs";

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

const W = 960;
const H = 540;
// The outer 7% of the canvas on each side, where the edge of the footage lies.
const BAND_X = Math.round(W * 0.07);
const BAND_Y = Math.round(H * 0.07);

// Measured before the fade existed (2026-12-06): the footage edge jumped 2.5 to 3.6 levels on bass-lfo,
// up to 2.0 on distorted-flaws and 1.4 on hyper-spread. On silence the calm footage is already dark at its edges.
// A smooth fade still moves one 8-bit step at a time, and one step of green alone is 0.7152 in luminance,
// so the limit is under one level: no jump bigger than a single step between neighbouring lines.
const MAX_STEP = 1.0;
const EDGE_CASES = [
  ["alive", "bass-lfo"],
  ["alive", "distorted-flaws"],
  ["alive", "hyper-spread"],
  ["alive-glow", "bass-lfo"],
  ["alive-forms", "distorted-flaws"],
];
for (const [name, track] of EDGE_CASES) {
  test(`${name} on ${track}: the footage fades out at its edges, so no box shows around the body`, async (t) => {
    if (skipWithoutBrowser(t)) return;
    const frame = await renderer.render(name, track, { width: W, height: H, seconds: 3 });

    // A hard frame edge shows as a sudden jump in median brightness from one column (or row) to the next.
    const cols = frame.columnMedians(Math.round(H * 0.25), Math.round(H * 0.75));
    const rows = frame.rowMedians(Math.round(W * 0.25), Math.round(W * 0.75));
    const steps = {
      left: largestStep(cols, 0, BAND_X),
      right: largestStep(cols, W - BAND_X, W),
      top: largestStep(rows, 0, BAND_Y),
      bottom: largestStep(rows, H - BAND_Y, H),
    };
    for (const [side, step] of Object.entries(steps)) {
      assert.ok(step < MAX_STEP, `${side} edge jumps by ${step.toFixed(2)} brightness levels between neighbouring lines (want under ${MAX_STEP})`);
    }

    // The body itself is still drawn.
    const centre = frame.meanLuma(Math.round(W * 0.3), Math.round(H * 0.3), Math.round(W * 0.7), Math.round(H * 0.7));
    assert.ok(centre > 20, `centre of the body is lit (mean brightness ${centre.toFixed(1)})`);
  });
}

// The glow wrapper around a fixed test creature: a white disc on black, centred, radius a tenth of the height.
const DISC = "/web/test/fixtures/glow/disc.js";
const GLOW_DISC = "/web/test/fixtures/glow/glow-disc.js";
const DISC_R = 0.1 * H;

function ringMean(frame, r0, r1) {
  let s = 0;
  let n = 0;
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const d = Math.hypot(x + 0.5 - frame.width / 2, y + 0.5 - frame.height / 2);
      if (d >= r0 && d < r1) {
        s += frame.lumaAt(x, y);
        n++;
      }
    }
  }
  return s / n;
}

const spillOf = (frame) => ringMean(frame, DISC_R * 1.2, DISC_R * 1.8);

// Loud enough for full glow (level a quarter of full scale or more), awake, clean.
const LOUD = Object.freeze({ awake: 1, level: 0.5, mud: 0 });

test("alive-glow: light from a bright body spills into the dark around it", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const plain = await renderer.renderModule(DISC, LOUD);
  const glow = await renderer.renderModule(GLOW_DISC, LOUD);
  assert.ok(spillOf(plain) < 0.5, `without the glow the dark around the disc stays dark (${spillOf(plain).toFixed(2)})`);
  assert.ok(spillOf(glow) > 4, `with the glow at least 4 brightness levels spill around the disc (${spillOf(glow).toFixed(2)})`);
  const body = ringMean(glow, 0, DISC_R * 0.8);
  assert.ok(body > 250, `the disc itself stays white (${body.toFixed(1)})`);
});

// Expected ratios come from the worked values in creatures/alive-glow/TRAITS.md: glow 0.45 silent and
// awake, 1.20 loud and awake, 0.66 loud and asleep, 0.48 loud, awake and fully muddy. Spill around the
// disc grows in proportion to the bloom intensity, so the spill ratios should match within 15%.
let loudAwakeSpill = null;
async function spillWith(signals) {
  return spillOf(await renderer.renderModule(GLOW_DISC, signals));
}
async function loudAwake() {
  if (loudAwakeSpill === null) loudAwakeSpill = await spillWith(LOUD);
  return loudAwakeSpill;
}
function assertRatio(actual, expected, what) {
  assert.ok(
    Math.abs(actual / expected - 1) < 0.15,
    `${what}: spill ratio ${actual.toFixed(2)}, expected ${expected.toFixed(2)} within 15%`
  );
}

test("alive-glow: louder sound spills more light (1.20 against 0.45)", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const quiet = await spillWith({ awake: 1, level: 0, mud: 0 });
  assertRatio((await loudAwake()) / quiet, 1.2 / 0.45, "loud over silent");
});

test("alive-glow: the glow sinks to 55% while the creature sleeps", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const asleep = await spillWith({ awake: 0, level: 0.5, mud: 0 });
  assertRatio(asleep / (await loudAwake()), 0.66 / 1.2, "asleep over awake");
});

test("alive-glow: mud dulls the glow to 40%", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const muddy = await spillWith({ awake: 1, level: 0.5, mud: 1 });
  assertRatio(muddy / (await loudAwake()), 0.48 / 1.2, "muddy over clean");
});

test("alive-glow: below the glow threshold the body keeps its exact colours", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const plain = await renderer.renderModule("/web/test/fixtures/glow/dim-disc.js", LOUD);
  const glow = await renderer.renderModule("/web/test/fixtures/glow/glow-dim-disc.js", LOUD);
  // 0.1, 0.25, 0.3 written by the disc shader, as 8-bit values.
  assert.deepEqual(plain.rgbAt(W / 2, H / 2), [26, 64, 77]);
  const [r, g, b] = glow.rgbAt(W / 2, H / 2);
  for (const [name, got, want] of [["red", r, 26], ["green", g, 64], ["blue", b, 77]]) {
    assert.ok(Math.abs(got - want) <= 2, `${name} stays ${want} with the glow on (got ${got})`);
  }
});

test("alive-glow on a recorded track loads its effects bundle and draws through it without an error", async (t) => {
  if (skipWithoutBrowser(t)) return;
  await renderer.render("alive-glow", "bass-lfo", { width: W, height: H, seconds: 3 });
  assert.ok(renderer.wasRequested("/creatures/alive-glow/effects.bundle.js"), "the page asked for the effects bundle");
  const log = renderer.consoleText();
  assert.equal(/alive-glow|pageerror/.test(log), false, `no glow warning or page error in the console:\n${log}`);
});

// creatures/alive-forms/TRAITS.md: heavy drive picks the hot forms, red cores on a black body.
test("alive-forms on distorted-flaws plays a hot form", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const frame = await renderer.render("alive-forms", "distorted-flaws", { width: W, height: H, seconds: 6 });
  let r = 0;
  let b = 0;
  for (let y = Math.round(H * 0.2); y < H * 0.8; y++) {
    for (let x = Math.round(W * 0.25); x < W * 0.75; x++) {
      const [R, , B] = frame.rgbAt(x, y);
      r += R;
      b += B;
    }
  }
  assert.ok(r > 1.3 * b, `the body is red (red ${(r / 1e6).toFixed(1)}M against blue ${(b / 1e6).toFixed(1)}M)`);
});

test("alive-3d loads its organism and draws a lit scene without shader errors", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const start = renderer.consoleText().length;
  const frame = await renderer.render("alive-3d", "chord-reverb", { width: 640, height: 360, seconds: 1 });
  assert.ok(renderer.wasRequested("/creatures/alive-3d/organism.glb"));
  assert.doesNotMatch(renderer.consoleText().slice(start), /pageerror:|shader error|VALIDATE_STATUS false/i);
  assert.ok(frame.meanLuma(160, 90, 479, 269) > 1, "central region is black");
});

test("alive-3d keeps a lit centre through tiny and oversized resizes", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const samples = await renderer.evaluate(async () => {
    const create = (await import("/creatures/alive-3d/creature.js")).default;
    const canvas = document.createElement("canvas");
    const creature = create(canvas);
    await creature.ready;
    const gl = canvas.getContext("webgl2");
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    try {
      return [[0, 0], [1, 1], [2, 3], [limit + 1, 128], [320, 200]].map(([w, h]) => {
        canvas.width = w;
        canvas.height = h;
        creature.draw({ dt: 1 / 60, awake: 1, level: 0.1, warp: 0.6 });
        const pixel = new Uint8Array(4);
        gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return { w, h, rgb: pixel[0] + pixel[1] + pixel[2], error: gl.getError() };
      });
    } finally {
      creature.dispose();
    }
  });
  for (const { w, h, rgb, error } of samples) {
    assert.equal(error, 0, w + "x" + h);
    assert.ok(rgb > 0 && rgb < 765, w + "x" + h);
  }
});

test("alive-3d resumes after WebGL context loss and can still resize", async (t) => {
  if (skipWithoutBrowser(t)) return;
  const results = await renderer.evaluate(async () => {
    const create = (await import("/creatures/alive-3d/creature.js")).default;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    const ext = gl.getExtension("WEBGL_lose_context");
    if (!ext) return null;
    const creature = create(canvas);
    const draw = () => creature.draw({ dt: 1 / 60, awake: 1, level: 0.1, warp: 0.6 });
    const waitFor = (name) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(name + " timed out")), 5000);
      canvas.addEventListener(name, () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    try {
      await creature.ready;
      draw();
      const lost = waitFor("webglcontextlost");
      ext.loseContext();
      await lost;
      draw();
      await new Promise(resolve => setTimeout(resolve, 100));
      const restored = waitFor("webglcontextrestored");
      ext.restoreContext();
      await restored;
      await creature.ready;
      return [300, 480].map(width => {
        canvas.width = width;
        draw();
        const pixel = new Uint8Array(4);
        gl.readPixels(width >> 1, 75, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return { error: gl.getError(), rgb: pixel[0] + pixel[1] + pixel[2] };
      });
    } finally {
      creature.dispose();
    }
  });
  if (!results) return t.skip("WEBGL_lose_context unavailable");
  for (const { error, rgb } of results) {
    assert.equal(error, 0);
    assert.ok(rgb > 0 && rgb < 765);
  }
});
