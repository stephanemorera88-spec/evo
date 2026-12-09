// Plays a scripted run of signals into creatures/alive-forms in headless Chrome and saves what it
// draws: a PNG every half second and a real-time video of the page.
//
// node tools/alive-forms/capture-demo.mjs [out-dir]     default build/demo-frames/alive-forms/timeline
//
// Needs Playwright and Chrome (see web/test/browser-render.mjs) and ffmpeg for the .mp4.
// The run walks through the families in creatures/alive-forms/TRAITS.md, one every five or six
// seconds, so each change of state can be seen. None of the recorded tracks has warp, so the
// fractal forms only show here.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { openRenderer } from "../../web/test/browser-render.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const OUT = process.argv[2] || REPO + "build/demo-frames/alive-forms/timeline";
const W = 960;
const H = 540;

const zeros = (n) => Array(n).fill(0);
const BASE = {
  awake: 0, level: 0, peak: 0, bands: zeros(6), brightness: 0, width: 0, notes: 0,
  env: zeros(4), lfo: zeros(10), lfoPhase: zeros(10), lfoLead: -1, tempo: 120,
  drive: 0, cutoff: 0.8, resonance: 0.2, warp: 0, space: 0.3, squeeze: 0, edge: 0.46,
  formant: 0, spread: 0, pointerX: -1, pointerY: -1, mud: 0, phase: 0, strain: 0,
};
const NOTE = { awake: 1, level: 0.2, peak: 0.2, notes: 1, env: [0.8, 0.5, 0.5, 0.5], bands: [0.12, 0.12, 0.08, 0.08, 0.06, 0.04], brightness: 0.3 };
const QUIET = { awake: 1 };

// Expected states in brackets, from TRAITS.md.
export const TIMELINE = [
  { at: 0, signals: {} },                                       // asleep [calm]
  { at: 2.5, signals: NOTE },                                   // a clean note [reach, then flower once held 2.5 s]
  { at: 9, signals: QUIET },                                    // the note ends [calm]
  { at: 10.5, signals: { ...NOTE, level: 0.25, notes: 3 } },    // a chord [singleEye, then twinFlowers]
  { at: 17, signals: { ...NOTE, warp: 0.9 } },                  // warp turned up [lattice]
  { at: 22, signals: { ...NOTE, drive: 0.9 } },                 // drive turned up [hotEye]
  { at: 27, signals: { ...NOTE, drive: 0.9, warp: 0.9 } },      // drive and warp [frostEye]
  { at: 32, signals: { ...NOTE, drive: 0.9, warp: 0.9, peak: 0.95 } }, // a hard hit [frostBurst]
  { at: 32.1, signals: { ...NOTE, drive: 0.9, warp: 0.9 } },
];
const END = 36;

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const x of buf) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function writePng(frame, file) {
  const raw = Buffer.alloc((frame.width * 3 + 1) * frame.height);
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) raw.set(frame.rgbAt(x, y), y * (frame.width * 3 + 1) + 1 + x * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(frame.width, 0);
  header.writeUInt32BE(frame.height, 4);
  header[8] = 8;
  header[9] = 2;
  writeFileSync(file, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]));
}

async function capture() {
  mkdirSync(OUT, { recursive: true });
  const renderer = await openRenderer({ recordVideo: { dir: OUT, width: W, height: H } });
  if (!renderer) throw new Error("no headless Chrome through Playwright on this machine");
  const captures = [];
  for (let t = 0.5; t <= END + 1e-9; t += 0.5) captures.push(Number(t.toFixed(1)));
  const frames = await renderer.renderTimeline("/creatures/alive-forms/creature.js", BASE, TIMELINE, captures, { width: W, height: H });
  frames.forEach((f, i) => writePng(f, `${OUT}/frame-${String(i).padStart(3, "0")}.png`));
  await renderer.close();

  const webm = readdirSync(OUT).find((f) => f.endsWith(".webm") && f !== "capture.webm");
  if (webm) renameSync(`${OUT}/${webm}`, `${OUT}/capture.webm`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", `${OUT}/capture.webm`, "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", `${OUT}/capture.mp4`]);
  console.log(`${frames.length} frames and capture.mp4 in ${OUT}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await capture();
