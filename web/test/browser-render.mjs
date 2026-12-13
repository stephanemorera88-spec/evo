// Renders a creature in headless Chrome with real WebGL2 and real video decoding, playing a recorded
// track through the same player the lab uses, and returns the canvas pixels. Files are served from the
// repository through request routing, so no HTTP server is needed.
//
// Playwright is not a dependency of the repository. It is looked up as an installed package first, then
// in the global npm folder (the playwright-cli install). When neither is found, or Chrome is missing,
// openRenderer() resolves to null and callers skip.
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mimeForPath } from "../../lang/build-manifest.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const ORIGIN = "http://evo.local";

const HARNESS = `<!doctype html><html><body style="margin:0;background:#000">
<script type="module">
import { parseTrack, createTrackPlayer, FRAME_RATE } from "/web/tracks.mjs";

// Draws in real time for the given seconds (the footage plays on the media clock), then draws once
// more and reads the pixels in the same task, before the frame is composited.
async function drive(createCreature, signalsAt, { width, height, seconds }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  document.body.append(canvas);
  const creature = createCreature(canvas);
  await creature.ready;
  const start = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      creature.draw(signalsAt(t));
      if (t < seconds) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  creature.draw(signalsAt((performance.now() - start) / 1000));
  const gl = canvas.getContext("webgl2");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const px = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
  creature.dispose();
  canvas.remove();
  let bin = "";
  for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
  return btoa(bin);
}

// A creature from creatures/<name>/ playing a recorded track through the lab's player.
window.renderCreature = async (name, track, opts) => {
  const createCreature = (await import("/creatures/" + name + "/creature.js")).default;
  const features = parseTrack(await (await fetch("/creatures/tracks/" + track + ".jsonl")).text());
  const patch = await (await fetch("/creatures/tracks/" + track + ".patch.json")).json();
  const player = createTrackPlayer(features, patch);
  return drive(createCreature, (t) => player.step(Math.floor(t * FRAME_RATE) % features.length), opts);
};

// Any creature module (path from the repository root) fed the same signals on every frame,
// with time and dt from the clock.
window.renderModule = async (path, fixed, opts) => {
  const createCreature = (await import(path)).default;
  let last = 0;
  return drive(createCreature, (t) => {
    const s = Object.freeze({ ...fixed, time: t, dt: Math.min(0.1, Math.max(0, t - last)) });
    last = t;
    return s;
  }, opts);
};
// Any creature module played a timeline of signals: each key holds its values from its time
// until the next key, on top of base. Returns a frame for each capture time, in order.
window.renderTimeline = async (path, base, keys, captures, { width, height }) => {
  const createCreature = (await import(path)).default;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  document.body.append(canvas);
  const creature = createCreature(canvas);
  await creature.ready;
  const gl = canvas.getContext("webgl2");
  const frames = [];
  const end = captures[captures.length - 1];
  const start = performance.now();
  let last = 0;
  await new Promise((resolve) => {
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      let held = {};
      for (const key of keys) if (key.at <= t) held = key.signals;
      creature.draw(Object.freeze({ ...base, ...held, time: t, dt: Math.min(0.1, Math.max(0, t - last)) }));
      last = t;
      if (frames.length < captures.length && t >= captures[frames.length]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const px = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let bin = "";
        for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
        frames.push(btoa(bin));
      }
      if (t < end) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  creature.dispose();
  canvas.remove();
  return frames;
};
window.harnessReady = true;
</script></body></html>`;

async function loadPlaywright() {
  try {
    return await import("playwright-core");
  } catch {}
  try {
    const root = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
    return await import(pathToFileURL(join(root, "@playwright/cli/node_modules/playwright-core/index.mjs")).href);
  } catch {}
  return null;
}

// Returns { render(name, track, opts) -> Frame, close() } or null when no browser can be started.
// With recordVideo: { dir, width, height }, the page is also recorded to a .webm in dir.
export async function openRenderer({ recordVideo = null } = {}) {
  const pw = await loadPlaywright();
  if (!pw) return null;
  let browser;
  try {
    browser = await pw.chromium.launch({ channel: "chrome" });
  } catch {
    return null;
  }
  const context = recordVideo
    ? await browser.newContext({
      viewport: { width: recordVideo.width, height: recordVideo.height },
      recordVideo: { dir: recordVideo.dir, size: { width: recordVideo.width, height: recordVideo.height } },
    })
    : await browser.newContext();
  const page = await context.newPage();
  const requested = new Set();
  const consoleLines = [];
  page.on("console", (msg) => consoleLines.push(`${msg.type()}: ${msg.text()}`));
  page.on("pageerror", (err) => consoleLines.push(`pageerror: ${err.message}`));
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    requested.add(path);
    if (path === "/__harness.html") {
      return route.fulfill({ status: 200, contentType: "text/html", body: HARNESS });
    }
    const file = resolve(REPO, "." + decodeURIComponent(path));
    if (!file.startsWith(REPO.endsWith(sep) ? REPO : REPO + sep)) {
      return route.fulfill({ status: 403, body: "outside the repository" });
    }
    try {
      const body = await readFile(file);
      return route.fulfill({ status: 200, contentType: mimeForPath(file), body });
    } catch {
      return route.fulfill({ status: 404, body: "not found" });
    }
  });
  await page.goto(`${ORIGIN}/__harness.html`);
  await page.waitForFunction(() => window.harnessReady === true);

  return {
    evaluate: (fn) => page.evaluate(fn),
    async render(name, track, { width = 960, height = 540, seconds = 3 } = {}) {
      const b64 = await page.evaluate(
        ([n, t, o]) => window.renderCreature(n, t, o),
        [name, track, { width, height, seconds }]
      );
      return makeFrame(Buffer.from(b64, "base64"), width, height);
    },
    // signals: the values held on every frame; time and dt come from the clock.
    async renderModule(path, signals, { width = 960, height = 540, seconds = 1.5 } = {}) {
      const b64 = await page.evaluate(
        ([p, s, o]) => window.renderModule(p, s, o),
        [path, signals, { width, height, seconds }]
      );
      return makeFrame(Buffer.from(b64, "base64"), width, height);
    },
    // keys: [{ at, signals }] held from each time on top of base; captures: ascending seconds.
    async renderTimeline(path, base, keys, captures, { width = 960, height = 540 } = {}) {
      const list = await page.evaluate(
        ([p, b, k, c, o]) => window.renderTimeline(p, b, k, c, o),
        [path, base, keys, captures, { width, height }]
      );
      return list.map((b64) => makeFrame(Buffer.from(b64, "base64"), width, height));
    },
    // Paths the page has requested so far, and its console output and uncaught errors.
    wasRequested: (path) => requested.has(path),
    consoleText: () => consoleLines.join("\n"),
    // The recorded video's path, once close() has finished writing it.
    videoPath: () => (page.video() ? page.video().path() : null),
    async close() {
      await context.close();
      await browser.close();
    },
  };
}

// Pixel rows come from readPixels bottom up; lumaAt takes y from the top.
function makeFrame(px, width, height) {
  const lumaAt = (x, y) => {
    const i = ((height - 1 - y) * width + x) * 4;
    return 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  };
  const rgbAt = (x, y) => {
    const i = ((height - 1 - y) * width + x) * 4;
    return [px[i], px[i + 1], px[i + 2]];
  };
  return {
    width,
    height,
    lumaAt,
    rgbAt,
    // Median luminance of each column over rows y0..y1, or of each row over columns x0..x1.
    // A frame edge runs the whole line and moves the median; a droplet crossing the line does not.
    columnMedians(y0, y1) {
      const out = [];
      for (let x = 0; x < width; x++) {
        const v = [];
        for (let y = y0; y <= y1; y++) v.push(lumaAt(x, y));
        out.push(median(v));
      }
      return out;
    },
    rowMedians(x0, x1) {
      const out = [];
      for (let y = 0; y < height; y++) {
        const v = [];
        for (let x = x0; x <= x1; x++) v.push(lumaAt(x, y));
        out.push(median(v));
      }
      return out;
    },
    meanLuma(x0, y0, x1, y1) {
      let s = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s += lumaAt(x, y);
      return s / ((x1 - x0 + 1) * (y1 - y0 + 1));
    },
  };
}

function median(v) {
  v.sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Largest jump between neighbouring entries of a profile inside [from, to).
export function largestStep(profile, from, to) {
  let m = 0;
  for (let i = Math.max(1, from); i < Math.min(profile.length, to); i++) {
    m = Math.max(m, Math.abs(profile[i] - profile[i - 1]));
  }
  return m;
}
