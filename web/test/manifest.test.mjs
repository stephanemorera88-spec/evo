import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  CREATURE_NAME,
  REPO_ROOT,
  buildManifest,
  collectManifest,
  discoverCreatures,
  extractHtmlAssets,
  extractModuleSpecifiers,
  mimeForPath,
} from "../../lang/build-manifest.mjs";

const BUILD_MANIFEST_SCRIPT = join(REPO_ROOT, "lang", "build-manifest.mjs");

function makeFixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "evo-manifest-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  return dir;
}

function baseFiles(overrides = {}) {
  return {
    "web/index.html": `<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="./web/analog-console.css" />
</head>
<body>
  <script type="module" src="./web/entry.mjs"></script>
  <script type="module">
    import * as Juce from "./juce.js";
    import { startSession } from "./lang/session.mjs";
    import CREATURES from "./creatures/list.mjs";
    const dynamicCreature = (name) => import('./creatures/' + name + '/creature.js');
    console.log(Juce, startSession, CREATURES, dynamicCreature);
  </script>
</body>
</html>
`,
    "web/analog-console.css": "body { background: #000; }\n",
    "web/juce.js": "export const bridge = {};\n",
    "web/entry.mjs": 'import { helper } from "./helper.mjs";\nexport const ready = helper();\n',
    "web/helper.mjs": 'import { shared } from "../lang/shared.mjs";\nexport const helper = () => shared;\n',
    "web/zones.mjs": "export function screenZoneAt() { return null; }\n",
    "lang/schema/params.json": '{"version":1}\n',
    "lang/session.mjs": 'import { parse } from "./grammar.mjs";\nexport * from "./reexport.mjs";\nexport const startSession = () => parse();\n',
    "lang/grammar.mjs": 'import { shared } from "./shared.mjs";\nexport const parse = () => shared;\n',
    "lang/reexport.mjs": 'export { deep } from "./deep.mjs";\n',
    "lang/deep.mjs": 'import "./side-effect.mjs";\nexport const deep = 42;\n',
    "lang/side-effect.mjs": "globalThis.__loaded = true;\n",
    "lang/shared.mjs": 'import { parse } from "./grammar.mjs";\nexport const shared = () => parse;\n',
    "creatures/README.md": "# creatures\n",
    "creatures/tracks/build.mjs": "// ignored tracks dir\n",
    "creatures/tracks/creature.js": "// tracks must be ignored even if a file existed\n",
    "creatures/empty-dir/notes.txt": "no creature.js here\n",
    "creatures/glass/creature.js": 'import { screenZoneAt } from "../../web/zones.mjs";\nexport default () => ({ draw() {}, zoneAt: screenZoneAt, dispose() {} });\n',
    "creatures/glass/albedo.jpg": "jpeg-bytes",
    "creatures/glass/.DS_Store": "junk",
    "creatures/alive/creature.js": 'export default () => ({ draw() {}, dispose() {} });\n',
    "creatures/alive/states.mp4": "mp4-bytes",
    "creatures/alive/overlay.svg": "<svg></svg>",
    "creatures/alive/poster.png": "png-bytes",
    "creatures/alive/TRAITS.md": "# traits doc\n",
    "creatures/zeta/creature.js": 'export default () => ({ draw() {}, dispose() {} });\n',
    ...overrides,
  };
}

test("discoverCreatures validates canonical folder names, ignores tracks and non-creatures, and sorts glass first", () => {
  assert.equal(CREATURE_NAME.test("glass"), true);
  assert.equal(CREATURE_NAME.test("bio_v2-01"), true);
  assert.equal(CREATURE_NAME.test("Odd Name"), false);
  assert.equal(CREATURE_NAME.test("Upper"), false);

  const dir = makeFixture(baseFiles());
  try {
    assert.deepEqual(discoverCreatures(dir), ["glass", "alive", "zeta"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("bad creature folder names fail with a clear error and leave output files unwritten", () => {
  const dir = makeFixture(
    baseFiles({
      "creatures/Odd Name/creature.js": "export default () => ({ draw() {}, dispose() {} });\n",
    }),
  );
  try {
    assert.throws(
      () => buildManifest(dir),
      /creature folder "Odd Name": use only lowercase letters, digits, hyphen and underscore/,
    );
    assert.equal(existsSync(join(dir, "web", "manifest.txt")), false);
    assert.equal(existsSync(join(dir, "creatures", "list.mjs")), false);

    const run = spawnSync(process.execPath, [BUILD_MANIFEST_SCRIPT], { cwd: dir, encoding: "utf8" });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /creature folder "Odd Name": use only lowercase letters, digits, hyphen and underscore/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("crawls static ES imports across web/, lang/, and creatures/, plus stylesheets and creature assets with accurate MIME types", () => {
  const dir = makeFixture(baseFiles());
  try {
    const res = buildManifest(dir);
    const byUrl = new Map(res.entries.map((e) => [e.urlPath, e]));

    // Entry HTML, required runtime assets, and stylesheet
    assert.deepEqual(byUrl.get("index.html"), { urlPath: "index.html", srcPath: "web/index.html", mime: "text/html" });
    assert.deepEqual(byUrl.get("juce.js"), { urlPath: "juce.js", srcPath: "web/juce.js", mime: "text/javascript" });
    assert.deepEqual(byUrl.get("params.json"), { urlPath: "params.json", srcPath: "lang/schema/params.json", mime: "application/json" });
    assert.deepEqual(byUrl.get("web/analog-console.css"), { urlPath: "web/analog-console.css", srcPath: "web/analog-console.css", mime: "text/css" });
    assert.deepEqual(byUrl.get("creatures/list.mjs"), { urlPath: "creatures/list.mjs", srcPath: "creatures/list.mjs", mime: "text/javascript" });

    // Transitive ES modules across web/ and lang/ (external <script type="module" src>, inline imports, re-exports, side-effect, circular)
    for (const mod of [
      "web/entry.mjs",
      "web/helper.mjs",
      "web/zones.mjs",
      "lang/session.mjs",
      "lang/grammar.mjs",
      "lang/reexport.mjs",
      "lang/deep.mjs",
      "lang/side-effect.mjs",
      "lang/shared.mjs",
    ]) {
      assert.deepEqual(byUrl.get(mod), { urlPath: mod, srcPath: mod, mime: "text/javascript" }, `expected ${mod}`);
    }

    // Creature assets with accurate MIME types (including video/mp4, image/jpeg, image/png, image/svg+xml)
    assert.deepEqual(byUrl.get("creatures/alive/states.mp4"), {
      urlPath: "creatures/alive/states.mp4",
      srcPath: "creatures/alive/states.mp4",
      mime: "video/mp4",
    });
    assert.deepEqual(byUrl.get("creatures/alive/poster.png"), {
      urlPath: "creatures/alive/poster.png",
      srcPath: "creatures/alive/poster.png",
      mime: "image/png",
    });
    assert.deepEqual(byUrl.get("creatures/alive/overlay.svg"), {
      urlPath: "creatures/alive/overlay.svg",
      srcPath: "creatures/alive/overlay.svg",
      mime: "image/svg+xml",
    });
    assert.deepEqual(byUrl.get("creatures/glass/albedo.jpg"), {
      urlPath: "creatures/glass/albedo.jpg",
      srcPath: "creatures/glass/albedo.jpg",
      mime: "image/jpeg",
    });

    // Dotfiles, markdown docs, and ignored creature directories must not be bundled
    assert.equal(byUrl.has("creatures/glass/.DS_Store"), false);
    assert.equal(byUrl.has("creatures/alive/TRAITS.md"), false);
    assert.equal(byUrl.has("creatures/tracks/build.mjs"), false);
    assert.equal(byUrl.has("creatures/empty-dir/notes.txt"), false);

    // Deterministic ASCII sorting of manifest lines
    const urls = res.entries.map((e) => e.urlPath);
    assert.deepEqual(urls, [...urls].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));

    // creatures/list.mjs format matches expected export default JSON array
    const listText = readFileSync(join(dir, "creatures", "list.mjs"), "utf8");
    assert.match(listText, /^\/\/ Generated by lang\/build-manifest\.mjs[^\n]*\nexport default \["glass","alive","zeta"\];\n$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("extractModuleSpecifiers and extractHtmlAssets ignore comments, strings, regexes, and dynamic expressions", () => {
  const js = `
    // import fake1 from "./fake1.mjs";
    /* export * from "./fake2.mjs"; */
    const msg = 'Removed X from "./fake3.mjs"';
    const re = /['"]import x from "\\.\\/fake4\\.mjs"/g;
    const reClass = /[/'"]import z from "\\.\\/fake4b\\.mjs"/g;
    const tpl = \`import y from "./fake5.mjs" \${import("./static-dynamic.mjs")}\`;
    const obj = { import: 1 };
    obj.import("./fake6.mjs");
    const dyn = (n) => import('./creatures/' + n + '/creature.js');
    import a from "./a.mjs";
    import "./side.mjs";
    export { x, y as z } from "./re.mjs";
    export * as ns from "./star.mjs";
    import fs from "node:fs";
  `;
  assert.deepEqual(extractModuleSpecifiers(js), [
    "./static-dynamic.mjs",
    "./a.mjs",
    "./side.mjs",
    "./re.mjs",
    "./star.mjs",
    "node:fs",
  ]);

  const html = `
    <!-- <link rel="stylesheet" href="./commented.css" /> -->
    <!-- <script type="module" src="./commented.mjs"></script> -->
    <link rel="stylesheet" href="./web/style.css">
    <link rel="stylesheet" href="https://example.com/remote.css">
    <script type="module" src="./web/app.mjs"></script>
    <script type="module">import { x } from "./lang/x.mjs";</script>
  `;
  assert.deepEqual(extractHtmlAssets(html), [
    { kind: "asset", spec: "./web/style.css" },
    { kind: "asset", spec: "https://example.com/remote.css" },
    { kind: "module", spec: "./web/app.mjs" },
    { kind: "module", spec: "./lang/x.mjs" },
  ]);
});

test("mimeForPath maps web, media, and fallback MIME types accurately", () => {
  assert.equal(mimeForPath("index.html"), "text/html");
  assert.equal(mimeForPath("app.js"), "text/javascript");
  assert.equal(mimeForPath("mod.mjs"), "text/javascript");
  assert.equal(mimeForPath("style.CSS"), "text/css");
  assert.equal(mimeForPath("params.json"), "application/json");
  assert.equal(mimeForPath("albedo.jpg"), "image/jpeg");
  assert.equal(mimeForPath("photo.jpeg"), "image/jpeg");
  assert.equal(mimeForPath("sprite.png"), "image/png");
  assert.equal(mimeForPath("porthole_ring.webp"), "image/webp");
  assert.equal(mimeForPath("icon.svg"), "image/svg+xml");
  assert.equal(mimeForPath("states.mp4"), "video/mp4");
  assert.equal(mimeForPath("clip.webm"), "video/webm");
  assert.equal(mimeForPath("blob.unknown"), "application/octet-stream");
});

test("--check mode detects missing or stale manifest/list and passes when up to date", () => {
  const dir = makeFixture(baseFiles());
  try {
    // Before generation, --check must fail
    const before = buildManifest(dir, { check: true });
    assert.equal(before.ok, false);
    assert.deepEqual(before.stale.sort(), ["creatures/list.mjs", "web/manifest.txt"]);

    const cliBefore = spawnSync(process.execPath, [BUILD_MANIFEST_SCRIPT, "--check"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(cliBefore.status, 0);
    assert.match(cliBefore.stderr, /out of date/);

    // Generate
    const cliWrite = spawnSync(process.execPath, [BUILD_MANIFEST_SCRIPT], { cwd: dir, encoding: "utf8" });
    assert.equal(cliWrite.status, 0, cliWrite.stderr);

    // Up to date: --check passes
    const cliOk = spawnSync(process.execPath, [BUILD_MANIFEST_SCRIPT, "--check"], { cwd: dir, encoding: "utf8" });
    assert.equal(cliOk.status, 0, cliOk.stderr);

    // Adding a new imported module makes manifest stale
    writeFileSync(join(dir, "lang", "extra.mjs"), "export const extra = 1;\n");
    writeFileSync(
      join(dir, "lang", "deep.mjs"),
      'import "./side-effect.mjs";\nimport { extra } from "./extra.mjs";\nexport const deep = extra;\n',
    );
    const stale = buildManifest(dir, { check: true });
    assert.equal(stale.ok, false);
    assert.deepEqual(stale.stale, ["web/manifest.txt"]);

    const cliStale = spawnSync(process.execPath, [BUILD_MANIFEST_SCRIPT, "--check"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(cliStale.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails with a clear error when a local imported module is missing", () => {
  const dir = makeFixture(
    baseFiles({
      "web/entry.mjs": 'import { nope } from "./does-not-exist.mjs";\nexport const x = nope;\n',
    }),
  );
  try {
    assert.throws(() => collectManifest(dir), /missing asset "web\/does-not-exist\.mjs"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("repo web/manifest.txt and CMakeLists.txt wire all assets with video/mp4 for creatures/alive/states.mp4", () => {
  const manifestText = readFileSync(join(REPO_ROOT, "web", "manifest.txt"), "utf8");
  const cmakeText = readFileSync(join(REPO_ROOT, "CMakeLists.txt"), "utf8");

  const lines = manifestText.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#"));
  assert.ok(lines.length > 0, "web/manifest.txt must not be empty");

  const byUrl = new Map();
  for (const line of lines) {
    const parts = line.split("|");
    assert.equal(parts.length, 3, `expected urlPath|srcPath|mime in: ${line}`);
    const [urlPath, srcPath, mime] = parts;
    assert.ok(existsSync(join(REPO_ROOT, srcPath)), `manifest source must exist: ${srcPath}`);
    assert.ok(mime.includes("/"), `expected MIME type in: ${line}`);
    byUrl.set(urlPath, { urlPath, srcPath, mime });
  }

  assert.equal(byUrl.get("creatures/alive/states.mp4")?.mime, "video/mp4");
  assert.equal(byUrl.get("web/assets/console/porthole_ring.webp")?.mime, "image/webp");
  assert.equal(byUrl.get("web/assets/console/hero_knob_atlas64.webp")?.mime, "image/webp");
  assert.equal(byUrl.get("web/assets/console/small_knob_atlas64.webp")?.mime, "image/webp");
  assert.equal(byUrl.get("web/console-hardware.mjs")?.mime, "text/javascript");
  assert.equal(byUrl.get("index.html")?.srcPath, "web/index.html");
  assert.equal(byUrl.get("juce.js")?.srcPath, "web/juce.js");
  assert.equal(byUrl.get("params.json")?.srcPath, "lang/schema/params.json");
  assert.equal(byUrl.get("creatures/list.mjs")?.mime, "text/javascript");

  // CMakeLists.txt delegates asset listing, creature discovery, and MIME mapping to web/manifest.txt
  assert.ok(cmakeText.includes("web/manifest.txt"));
  assert.equal(cmakeText.includes("EVO_WEB_ASSET_PAIRS"), false);
  assert.equal(cmakeText.includes("evo_mime_for_path"), false);
  assert.equal(cmakeText.includes("EVO_CREATURE_MODULES"), false);
});
