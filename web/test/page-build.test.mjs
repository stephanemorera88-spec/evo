import test from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  mkdirSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { collectManifest, REPO_ROOT } from "../../lang/build-manifest.mjs";
import { createPageController } from "../page-controller.mjs";
import { hasSound } from "../signals.mjs";

const REPO = new URL("../../", import.meta.url);
const schema = JSON.parse(readFileSync(new URL("lang/schema/params.json", REPO), "utf8"));

test("static web/index.html is a clean shell loading analog-console.css and app.mjs, and all web ES modules pass node --check", () => {
  const html = readFileSync(new URL("web/index.html", REPO), "utf8");
  assert.equal(html.includes("FRAG_SRC"), false, "shader source must live in creature modules, not web/index.html");
  assert.equal(html.includes("data:image/jpeg;base64,"), false, "base64 textures must not be inline in web/index.html");
  assert.equal(html.includes("__EVO_BRIDGE__"), false, "window.__EVO_BRIDGE__ must not exist in web/index.html");
  assert.ok(html.includes('href="./web/analog-console.css"'), "web/index.html must link ./web/analog-console.css");
  assert.ok(html.includes('<script type="module" src="./web/app.mjs"></script>'), "web/index.html must load ./web/app.mjs as a module");
  assert.ok(html.includes('id="creatureSelect"'), "web/index.html must include creature switcher menu");
  assert.equal(/creatures\/(glass|example)\/creature\.js/.test(html), false, "web/index.html must not hardcode creature names");

  // No inline script bodies in static web/index.html
  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
    (m) => !/\bsrc\s*=/.test(m[1] || ""),
  );
  assert.equal(inlineScripts.length, 0, "web/index.html must not contain inline scripts");

  // Syntax check every runtime module in web/ and verify bridge/escape-hatch removal
  const webModules = ["app.mjs", "page-controller.mjs", "analog-console.js", "console-hardware.mjs", "signals.mjs", "creature-host.mjs", "zones.mjs", "tracks.mjs"];
  for (const mod of webModules) {
    const abs = join(REPO_ROOT, "web", mod);
    execFileSync(process.execPath, ["--check", abs]);
    const src = readFileSync(abs, "utf8");
    assert.equal(src.includes("__EVO_BRIDGE__"), false, `${mod} must not reference window.__EVO_BRIDGE__`);
  }

  const consoleSrc = readFileSync(new URL("web/analog-console.js", REPO), "utf8");
  for (const removed of ["pushHistory", "keepRowsOnSlots", "modRouteRefusal", "mudVal > -2", "ph < 0.25", "cr < 4.5"]) {
    assert.equal(consoleSrc.includes(removed), false, `analog-console.js must not contain legacy "${removed}"`);
  }
});

test("CMakeLists.txt and PluginEditor.cpp wire web/manifest.txt and creatures/* via the file-backed resource provider", () => {
  const cmake = readFileSync(new URL("CMakeLists.txt", REPO), "utf8");
  const manifest = readFileSync(new URL("web/manifest.txt", REPO), "utf8");
  const editor = readFileSync(new URL("plugin/PluginEditor.cpp", REPO), "utf8");
  assert.ok(cmake.includes("web/manifest.txt"), "CMakeLists.txt must read web/manifest.txt");
  assert.ok(cmake.includes("CMAKE_CONFIGURE_DEPENDS"), "CMakeLists.txt must reconfigure when web/manifest.txt changes");
  assert.doesNotMatch(cmake, /juce_add_binary_data|WebAssetTable|EvoWebAssets/);
  assert.match(cmake, /EVO_BUNDLE_LOCAL_ASSETS/);
  assert.match(cmake, /EVO_ASSET_VERSION="\$\{PROJECT_VERSION\}"/);
  assert.match(cmake, /Contents\/Resources\/web/);
  assert.ok(manifest.includes("web/signals.mjs|web/signals.mjs|text/javascript"), "web/manifest.txt must include web/signals.mjs");
  assert.ok(manifest.includes("creatures/glass/creature.js|creatures/glass/creature.js|text/javascript"), "web/manifest.txt must include creature assets");
  assert.ok(editor.includes("assets.getResource (url)"));
  const assets = readFileSync(new URL("plugin/WebAssets.h", REPO), "utf8");
  assert.ok(assets.includes("manifest.txt") && assets.includes("loadFileAsData"));
});

test("collectManifest crawls static web/index.html -> web/app.mjs -> page-controller & analog-console -> lang/* cleanly", () => {
  const collected = collectManifest(REPO_ROOT);
  const crawledUrls = new Set(collected.entries.map((e) => e.urlPath));
  for (const required of [
    "index.html",
    "web/analog-console.css",
    "web/app.mjs",
    "web/page-controller.mjs",
    "web/analog-console.js",
    "web/console-hardware.mjs",
    "web/assets/console/porthole_ring.webp",
    "web/signals.mjs",
    "web/creature-host.mjs",
    "web/zones.mjs",
    "lang/session.mjs",
    "lang/validate.mjs",
    "lang/engine-codec.mjs",
    "lang/fresh.mjs",
    "lang/grammar.mjs",
    "lang/tier2-gemini.mjs",
    "lang/tier2-prompt.mjs",
    "creatures/list.mjs",
  ]) {
    assert.ok(crawledUrls.has(required), `collectManifest must discover ${required} from web/index.html`);
  }

  const manifest = readFileSync(new URL("web/manifest.txt", REPO), "utf8");
  const served = new Set(
    manifest
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => line.split("|")[0]),
  );
  for (const e of collected.entries) {
    if (e.urlPath.startsWith("lang/")) {
      assert.ok(served.has(e.urlPath), `${e.urlPath} is imported by the page but not listed in web/manifest.txt`);
    }
  }
});

test("page controller syncs macro names from the patch and updates them when macros change", async () => {
  const synced = [];
  const ctl = createPageController(schema, {
    host: { setMacroNames: (names) => synced.push(names) },
  });
  await ctl.restore();
  assert.equal(ctl.getMacroNames()[0], "Cutoff");
  assert.equal(synced.at(-1)[0], "Cutoff");

  await ctl.submitSentence("call macro 1 Shimmer", { skipAudition: true });
  assert.equal(ctl.getMacroNames()[0], "Shimmer");
  assert.equal(synced.at(-1)[0], "Shimmer");

  const consoleSrc = readFileSync(new URL("web/analog-console.js", REPO), "utf8");
  assert.match(consoleSrc, /getPath\(getPatch\(\), 'macro' \+ i \+ '\.name'\)/, "console macro knob labels read macroN.name from the patch");
});

test("structural rack ops keep matrix rows on moved modules and refuse per-note sources on rack slots", async () => {
  const ctl = createPageController(schema);
  await ctl.restore();

  ctl.applyOps([{ op: "insert", module: "delay", bus: "bus1" }]);
  ctl.applyOps([{ op: "insert", module: "chorus", bus: "bus1" }]);
  ctl.applyOps([{ op: "modulate", source: "lfo1", target: "fx.bus1[1].mix", amount: 0.4 }]);

  assert.match(ctl.canModulate("env2", "none", "fx.bus1[1].mix") ?? "", /works per note/);

  ctl.applyOps([{ op: "moveSlot", bus: "bus1", from: 1, to: 0 }]);
  const row = ctl.getPatch().matrix.find((r) => r.source === "lfo1" && r.target.startsWith("fx.bus1["));
  assert.equal(row?.target, "fx.bus1[0].mix", "matrix row follows chorus slot from index 1 to 0");

  ctl.applyOps([{ op: "remove", bus: "bus1", index: 0 }]);
  assert.equal(
    ctl.getPatch().matrix.some((r) => r.source === "lfo1" && r.target.startsWith("fx.bus1[")),
    false,
    "matrix row targeting removed slot is cleaned up",
  );
});

test("sound from the engine lifts the veil without an audition note, and host parameter changes keep the creature awake", async () => {
  let nowMs = 0;
  const notesOn = [];
  const awakeEvents = [];
  const ctl = createPageController(schema, {
    host: { noteOn: (n, v) => notesOn.push([n, v]) },
    now: () => nowMs,
  });
  ctl.onAwake((ev) => awakeEvents.push(ev));
  await ctl.restore();

  // Initial silent frame neither wakes nor triggers audition
  const silent = { rms: 0, peak: 0, macros: [0, 0, 0, 0, 0, 0, 0, 0], level: 0.8 };
  ctl.receiveFeatures(silent, 0);
  assert.equal(ctl.isAwake, false);
  assert.equal(notesOn.length, 0);

  // Incoming audio above sound floor wakes organism with skipAudition: true (zero audition notes)
  nowMs = 500;
  const sounding = { rms: 0.05, peak: 0.1, macros: [0, 0, 0, 0, 0, 0, 0, 0], level: 0.8 };
  assert.equal(hasSound(sounding), true);
  ctl.receiveFeatures(sounding, 0.5);
  assert.equal(ctl.isAwake, true);
  assert.deepEqual(awakeEvents, [{ skipAudition: true }]);
  assert.equal(notesOn.length, 0);

  // Let 5 seconds of silence pass so awake decays toward 0, then move a host macro and confirm awake rises
  ctl.stepFrame(500);
  ctl.receiveFeatures(silent, 6.0);
  const rested = ctl.stepFrame(6000);
  ctl.receiveFeatures({ ...silent, macros: [0.6, 0, 0, 0, 0, 0, 0, 0] }, 6.1);
  const moved = ctl.stepFrame(6200);
  assert.ok(moved.awake > rested.awake, "host parameter movement activates the shared activity clock");
});

test("the page controller and the lab take awake activity and the pointer from web/signals.mjs", () => {
  const controllerSrc = readFileSync(new URL("web/page-controller.mjs", REPO), "utf8");
  const lab = readFileSync(new URL("creatures/lab.html", REPO), "utf8");
  const tracks = readFileSync(new URL("web/tracks.mjs", REPO), "utf8");

  assert.match(controllerSrc, /import \{ computeSignals, createActivity, hasSound \} from ['"]\.\/signals\.mjs['"]/);
  assert.match(controllerSrc, /active: activity\.activeAt\(/);
  assert.equal(controllerSrc.includes("active: isAwake"), false, "awake must not follow the first-touch flag");
  assert.match(tracks, /import \{[^}]*\bcreateActivity\b[^}]*\} from "\.\/signals\.mjs"/);
  assert.match(tracks, /active: activity\.activeAt\(/);
  assert.match(lab, /from "\.\.\/web\/tracks\.mjs"/);
  assert.equal(/computeSignals\(/.test(lab), false, "the lab plays tracks through web/tracks.mjs");
  for (const src of [controllerSrc, lab, tracks]) {
    assert.equal(/0\.002|AWAKE_HOLD/.test(src), false, "activity thresholds live in web/signals.mjs only");
  }
});

test("creatures/list.mjs lists every creature folder, glass first, and bad creature names fail cleanly", async () => {
  const { default: list } = await import(new URL("creatures/list.mjs", REPO).href);
  const folders = readdirSync(new URL("creatures/", REPO), { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "tracks" && existsSync(new URL(`creatures/${d.name}/creature.js`, REPO)))
    .map((d) => d.name);
  assert.deepEqual([...list].sort(), folders.sort());
  assert.equal(list[0], "glass");

  const dir = mkdtempSync(join(tmpdir(), "evo-odd-name-"));
  try {
    for (const name of ["glass", "Odd Name"]) {
      mkdirSync(join(dir, "creatures", name), { recursive: true });
      writeFileSync(join(dir, "creatures", name, "creature.js"), "export default () => ({ draw() {}, dispose() {} });\n");
    }
    const run = spawnSync(process.execPath, [new URL("lang/build-page.mjs", REPO).pathname], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /creature folder "Odd Name": use only lowercase letters, digits, hyphen and underscore/);
    assert.equal(existsSync(join(dir, "web", "manifest.txt")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CREATURE-TRAITS.md, GLOSSARY.md, and README.md match settled decisions", () => {
  const traits = readFileSync(new URL("CREATURE-TRAITS.md", REPO), "utf8");
  assert.match(traits, /\|\s*Core \(`core`\)\s*\|\s*analog warmth\s*\|\s*analog drift\s*\|/);
  assert.equal(traits.includes("analog warmth and sub level"), false);

  const glossary = readFileSync(new URL("GLOSSARY.md", REPO), "utf8");
  assert.ok(glossary.includes("**Sculpt**:"), "GLOSSARY.md must define Sculpt");
  for (const plumbing of ["**Page Controller**:", "**Engine Codec**:", "**Web Manifest**:"]) {
    assert.equal(glossary.includes(plumbing), false, `GLOSSARY.md must not define plumbing term ${plumbing}`);
  }
  assert.equal(glossary.includes("\u2014"), false);

  const readme = readFileSync(new URL("README.md", REPO), "utf8");
  assert.ok(readme.includes("node lang/build-manifest.mjs"));
  assert.ok(readme.includes("web/page-controller.mjs"));
  assert.equal(readme.includes("\u2014"), false);
});
