// Builds creatures/alive-3d/engine.bundle.js from alive3d-engine.mjs and tools/3d-stack packages.
// node tools/3d-stack/alive3d-build.mjs            writes the bundle
// node tools/3d-stack/alive3d-build.mjs --check    verifies committed bundle matches source
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ENTRY = fileURLToPath(new URL("./alive3d-engine.mjs", import.meta.url));
const OUT = fileURLToPath(new URL("../../creatures/alive-3d/engine.bundle.js", import.meta.url));

export async function buildAlive3DBundle() {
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
  const bytes = await buildAlive3DBundle();
  if (process.argv.includes("--check")) {
    const committed = readFileSync(OUT);
    if (!committed.equals(Buffer.from(bytes))) {
      console.error("creatures/alive-3d/engine.bundle.js differs from its source. Run: node tools/3d-stack/alive3d-build.mjs");
      process.exit(1);
    }
    console.log(`creatures/alive-3d/engine.bundle.js matches its source (${bytes.length} bytes)`);
  } else {
    writeFileSync(OUT, bytes);
    console.log(`wrote creatures/alive-3d/engine.bundle.js (${bytes.length} bytes)`);
  }
}
