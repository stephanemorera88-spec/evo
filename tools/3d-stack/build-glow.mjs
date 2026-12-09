// Builds creatures/alive-glow/effects.bundle.js from glow-effects.mjs and the packages in this folder.
// node tools/3d-stack/build-glow.mjs            writes the bundle
// node tools/3d-stack/build-glow.mjs --check    builds into memory and fails if the committed bundle differs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ENTRY = fileURLToPath(new URL("./glow-effects.mjs", import.meta.url));
const OUT = fileURLToPath(new URL("../../creatures/alive-glow/effects.bundle.js", import.meta.url));

export async function buildGlowBundle() {
  const result = await build({
    entryPoints: [ENTRY],
    bundle: true,
    format: "esm",
    minify: true,
    target: "es2020",
    legalComments: "eof",
    write: false,
    logLevel: "warning",
  });
  return result.outputFiles[0].contents;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bytes = await buildGlowBundle();
  if (process.argv.includes("--check")) {
    const committed = readFileSync(OUT);
    if (!committed.equals(Buffer.from(bytes))) {
      console.error("creatures/alive-glow/effects.bundle.js differs from its source. Run: node tools/3d-stack/build-glow.mjs");
      process.exit(1);
    }
    console.log(`creatures/alive-glow/effects.bundle.js matches its source (${bytes.length} bytes)`);
  } else {
    writeFileSync(OUT, bytes);
    console.log(`wrote creatures/alive-glow/effects.bundle.js (${bytes.length} bytes)`);
  }
}
