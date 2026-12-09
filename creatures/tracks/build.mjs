// Rebuilds every recorded track in this folder from tracks.mjs: each <name>.patch.json, and each
// <name>.jsonl rendered by dsp/test/record_track.cpp (compiled with clang++ into a temporary folder).
//
//   node creatures/tracks/build.mjs            write the tracks
//   node creatures/tracks/build.mjs --check    rebuild into a temporary folder and exit 1 if a
//                                              committed track differs from its rebuild
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultPatch, setPath } from "../../lang/validate.mjs";
import { createEngineCodec } from "../../lang/engine-codec.mjs";
import { TRACKS } from "./tracks.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const HERE = fileURLToPath(new URL("./", import.meta.url));
const schema = JSON.parse(readFileSync(join(REPO, "lang/schema/params.json"), "utf8"));
const codec = createEngineCodec(schema);

function trackPatch(spec) {
  const patch = defaultPatch(schema);
  for (const [id, value] of Object.entries(spec.set ?? {})) setPath(patch, id, value);
  for (const [bus, slots] of Object.entries(spec.fx ?? {})) {
    for (const { type, params } of slots) {
      const defaults = Object.fromEntries(Object.entries(schema.templates[type].params).map(([k, d]) => [k, d.def]));
      patch.fx[bus].push({ type, params: { ...defaults, ...params } });
    }
  }
  for (const { source, target, amount } of spec.matrix ?? []) patch.matrix.push({ source, target, amount, curve: 0, aux: "none", bypass: 0 });
  return patch;
}

function patchJson(spec) {
  return JSON.stringify(trackPatch(spec), null, 2) + "\n";
}

function recorderSpec(spec, patch) {
  const lines = [
    `DURATION ${spec.seconds}`,
    `TEMPO ${spec.tempo}`,
    ...codec.formatSpecLines(patch, { label: spec.name }),
  ];
  for (const [on, off, midi, vel] of spec.notes) lines.push(`NOTE ${on} ${off} ${midi} ${vel}`);
  return lines.join("\n") + "\n";
}

function build(outDir, work) {
  const recorder = join(work, "record_track");
  execFileSync("clang++", ["-std=c++20", "-O2", "-I", join(REPO, "dsp"), join(REPO, "dsp/test/record_track.cpp"), "-o", recorder]);
  for (const spec of TRACKS) {
    const json = patchJson(spec);
    writeFileSync(join(outDir, `${spec.name}.patch.json`), json);
    const specFile = join(work, `${spec.name}.txt`);
    writeFileSync(specFile, recorderSpec(spec, JSON.parse(json)));
    execFileSync(recorder, [specFile, join(outDir, `${spec.name}.jsonl`)]);
  }
}

const check = process.argv.includes("--check");
const work = mkdtempSync(join(tmpdir(), "evo-tracks-"));
try {
  build(check ? work : HERE, work);
  if (check) {
    const differ = [];
    for (const spec of TRACKS) {
      for (const file of [`${spec.name}.patch.json`, `${spec.name}.jsonl`]) {
        const committed = join(HERE, file);
        if (!existsSync(committed) || !readFileSync(committed).equals(readFileSync(join(work, file)))) differ.push(file);
      }
    }
    if (differ.length) {
      console.log(`tracks differ from their rebuild: ${differ.join(", ")}`);
      process.exitCode = 1;
    } else {
      console.log(`${TRACKS.length} tracks match their rebuild`);
    }
  } else {
    console.log(`${TRACKS.length} tracks written to creatures/tracks/`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
