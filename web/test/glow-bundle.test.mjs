import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
// The packages build-glow.mjs needs, as tools/3d-stack/package.json lists them.
const PACKAGES = ["esbuild", "three", "postprocessing"].map(
  (name) => new URL(`../../tools/3d-stack/node_modules/${name}/package.json`, import.meta.url)
);

test("creatures/alive-glow/effects.bundle.js is exactly what tools/3d-stack/glow-effects.mjs builds", (t) => {
  if (!PACKAGES.every((p) => existsSync(p))) {
    return t.skip("tools/3d-stack packages not installed (npm install in tools/3d-stack)");
  }
  const out = execFileSync(process.execPath, ["tools/3d-stack/build-glow.mjs", "--check"], { cwd: REPO, encoding: "utf8" });
  assert.match(out, /matches its source/);
});
