import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { STATES, pickForm } from "../../creatures/alive-forms/creature.js";
import { FORM_SEGMENTS, FORMS_DURATION } from "../../creatures/alive-forms/segments.mjs";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const TRAITS = readFileSync(new URL("../../creatures/alive-forms/TRAITS.md", import.meta.url), "utf8");

// Rest values: a clean, quiet, single note with nothing turned up.
const REST = { energy: 0.5, drive: 0, warp: 0, chord: 0, held: 0, lfoEnv: 0, lead: -1, spread: 0, formant: false, warmth: 0 };
const pick = (over) => pickForm({ ...REST, ...over });

test("alive-forms picks each family and state as its trait table sets out", () => {
  const cases = [
    [{ drive: 0.9, warp: 0.9 }, "frost", "frostEye"],
    [{ drive: 0.9, warp: 0.9, chord: 1 }, "frost", "frostSpirals"],
    [{ drive: 0.9, warp: 0.9, lfoEnv: 0.5 }, "frost", "frostSpirals"],
    [{ drive: 0.9 }, "hot", "hotEye"],
    [{ drive: 0.9, chord: 1 }, "hot", "hotTwin"],
    [{ drive: 0.9, chord: 1, lfoEnv: 0.5 }, "hot", "hotSpirals"],
    [{ drive: 0.5 }, "hot", "spiked"],
    [{ drive: 0.3 }, "hot", "molten"],
    [{ warp: 0.4 }, "fractal", "fractalEye"],
    [{ warp: 0.6 }, "fractal", "fiveFlowers"],
    [{ warp: 0.9 }, "fractal", "lattice"],
    [{ chord: 1 }, "twin", "singleEye"],
    [{ chord: 1, held: 3 }, "twin", "twinFlowers"],
    [{ chord: 1, lfoEnv: 0.5 }, "twin", "starburst"],
    [{ lead: 0, lfoEnv: 0.5 }, "clean", "ribbons"],
    [{ spread: 0.6 }, "clean", "chromeFolded"],
    [{ formant: true }, "clean", "chromeEye"],
    [{}, "clean", "reach"],
    [{ held: 3 }, "clean", "flower"],
    [{ energy: 0.1, warmth: 0.6 }, "clean", "warm"],
    [{ energy: 0.1 }, "clean", "calm"],
  ];
  for (const [over, family, state] of cases) {
    assert.deepEqual(pick(over), { family, state }, JSON.stringify(over));
  }
});

test("every state in the trait table exists in the creature, and every new form is in the table", () => {
  const footageTable = TRAITS.split("## The footage")[1].split("\n## ")[0];
  const named = [...footageTable.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
  assert.deepEqual(named.sort(), Object.keys(FORM_SEGMENTS).sort());
  for (const name of Object.keys(STATES)) {
    assert.ok(TRAITS.includes("`" + name + "`"), `${name} is in TRAITS.md`);
  }
  for (const [name, s] of Object.entries(STATES)) {
    assert.equal(s.live.length, 3, `${name} has a live strength for depth, amber and crystal`);
    for (const v of s.live) assert.ok(v >= 0 && v <= 1, `${name} live strength ${v} is in 0..1`);
  }
});

test("forms.mp4 segments run in order inside the file without overlapping", () => {
  let last = 0;
  for (const [name, s] of Object.entries(FORM_SEGMENTS)) {
    assert.ok(s.start > last && s.end > s.start + 1, `${name} starts after the previous one and lasts over a second`);
    last = s.end;
  }
  assert.ok(last < FORMS_DURATION, "the last segment ends inside the file");
});

test("forms.mp4 is the length segments.mjs says and stays under 30 MB", (t) => {
  let probe;
  try {
    probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration,size", "-of", "json", REPO + "creatures/alive-forms/forms.mp4"], { encoding: "utf8" });
  } catch {
    return t.skip("ffprobe not on this machine");
  }
  const { format } = JSON.parse(probe);
  assert.ok(Math.abs(Number(format.duration) - FORMS_DURATION) < 0.05, `duration ${format.duration} against ${FORMS_DURATION}`);
  assert.ok(Number(format.size) < 30 * 1024 * 1024, `size ${format.size} bytes`);
});

test("the six forms that fill the frame fade along an oval, and every other state keeps the box fade", () => {
  const oval = Object.entries(STATES).filter(([, s]) => s.oval === 1).map(([name]) => name).sort();
  assert.deepEqual(oval, ["fiveFlowers", "frostBurst", "frostEye", "frostSpirals", "hotBurst", "lattice"]);
  for (const name of oval) assert.match(TRAITS, new RegExp("\\| `" + name + "` \\| \\d+ \\| \\d+ \\|"), `${name} has a row in the framing table`);
});
