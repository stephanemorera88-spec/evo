// Compatibility shim: web/index.html is now a static HTML shell loading ES modules directly,
// and lang/build-manifest.mjs generates web/manifest.txt and creatures/list.mjs.
import { resolve } from 'node:path';
import { buildManifest } from './build-manifest.mjs';

const args = process.argv.slice(2);
let check = false;
let rootDir = process.cwd();

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--check') {
    check = true;
  } else if (args[i] === '--root' && args[i + 1]) {
    rootDir = resolve(args[++i]);
  } else {
    console.error(`unknown argument: ${args[i]}`);
    process.exit(2);
  }
}

try {
  const res = buildManifest(rootDir, { check });
  if (check && !res.ok) {
    console.error(`web manifest out of date: ${res.stale.join(', ')}\nRun: node lang/build-manifest.mjs`);
    process.exit(1);
  }
  const mode = check ? 'ok' : 'written';
  console.log(`web/manifest.txt ${mode}: ${res.entries.length} assets; creatures/list.mjs: ${res.creatures.join(', ')}`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
