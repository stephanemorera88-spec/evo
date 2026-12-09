import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const REPO = new URL("../../", import.meta.url);

test("creatures/lab.html reads the creature list, the track list, the shared host and player, and passes syntax and style checks", () => {
  const lab = readFileSync(new URL("creatures/lab.html", REPO), "utf8");
  for (const from of ["./list.mjs", "./tracks/tracks.mjs", "../web/creature-host.mjs", "../web/tracks.mjs"]) {
    assert.ok(lab.includes(`from "${from}"`), `lab.html must import ${from}`);
  }
  assert.equal(/<option\b/.test(lab), false, "creature and track menus come from the lists");
  assert.equal(/(glass|example)\/creature\.js/.test(lab), false, "lab.html must not name creatures itself");
  assert.ok(lab.includes('type="range"'), "lab.html must include a scrub range input");

  const dir = mkdtempSync(join(tmpdir(), "evo-lab-check-"));
  try {
    const m = /<script\b[^>]*type=["']module["'][^>]*>([\s\S]*?)<\/script>/i.exec(lab);
    assert.ok(m, "lab.html must contain an inline module script");
    const file = join(dir, "lab-inline.mjs");
    writeFileSync(file, m[1], "utf8");
    execFileSync(process.execPath, ["--check", file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const readme = readFileSync(new URL("creatures/README.md", REPO), "utf8");
  assert.equal(readme.includes("\u2014"), false, "creatures/README.md must not contain em dashes");
  assert.equal(readme.includes(" -- "), false, "creatures/README.md must not contain ASCII double-dash em dashes");
  assert.ok(readme.includes("creature-contract.md"), "creatures/README.md must link to creature-contract.md");
  assert.ok(readme.includes("python3 -m http.server"), "creatures/README.md must explain running the lab");
});

test("project docs reflect the creature contract, glossary terms, and test command without em dashes", () => {
  const contract = readFileSync(new URL("docs/creature-contract.md", REPO), "utf8");
  assert.equal(contract.includes("draft for review, not built yet"), false);
  assert.ok(contract.includes("## First behaviours on the glass creature"));

  const glossary = readFileSync(new URL("GLOSSARY.md", REPO), "utf8");
  for (const term of ["**Creature**:", "**Signals**:", "**Track**:", "**Lab**:"]) {
    assert.ok(glossary.includes(term), `GLOSSARY.md must define ${term}`);
  }
  assert.equal(glossary.includes("\u2014"), false);

  const rootReadme = readFileSync(new URL("README.md", REPO), "utf8");
  assert.ok(rootReadme.includes("## Creatures"));
  assert.ok(rootReadme.includes("node --test web/test/"));
  assert.equal(rootReadme.includes("\u2014"), false);
});
