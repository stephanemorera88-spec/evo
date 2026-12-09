// Writes the render cases for the default macros: the fresh patch with every macro at 0 against the page's starting
// patch without macro assignments (SAME), each macro alone at 1 against all at 0 (CASE, and the eight must differ from
// each other), each macro alone and all eight at 1 for the output level (PEAK), and the macros alone on the engine
// defaults against the plugin's generated fresh state (PLUGIN), and a macro sentence moving the sound (CASE).
// dsp/test/macro_test.cpp renders them.
//
//   node lang/macro-cases.mjs > build/macro_cases.txt

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultPatch, setPath } from './validate.mjs';
import { createEngineCodec } from './engine-codec.mjs';
import { initFreshPatch, applyDefaultMacros } from './fresh.mjs';
import { createSession, say } from './session.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, 'schema', 'params.json'), 'utf8'));
const codec = createEngineCodec(schema);
const clone = (x) => JSON.parse(JSON.stringify(x));

function emit(kind, name, ...patches) {
  const lines = [`${kind} ${name}`];
  patches.forEach((p, i) => lines.push(i === 0 ? 'A' : 'B', ...codec.formatSpecLines(p, { label: name })));
  lines.push('END');
  console.log(lines.join('\n'));
}
const withMacros = (p, values) => { const q = clone(p); values.forEach((v, i) => setPath(q, `macro${i + 1}.value`, v)); return q; };

const fresh = defaultPatch(schema); initFreshPatch(fresh, schema);
const before = defaultPatch(schema); before.oscB.wavetable = 'fm_bell'; before.oscB.wtPos = 0.4; before.oscB.level = 0.4;
const zeros = new Array(8).fill(0);

emit('SAME', 'fresh patch with every macro at 0 sounds like the starting patch without macros', before, withMacros(fresh, zeros));
// The plugin starts from the engine defaults plus the generated Fresh data in dsp/ParamIds.h, before the page has run.
const plugin = defaultPatch(schema); applyDefaultMacros(plugin, schema);
emit('PLUGIN', 'the plugin\'s own fresh state matches the language layer\'s, with macros 1 to 8 at 0.5', withMacros(plugin, new Array(8).fill(0.5)));
emit('PEAK', 'starting patch without macros', before);
for (let n = 1; n <= 8; n++) {
  const one = zeros.map((_, i) => (i === n - 1 ? 1 : 0));
  const name = `macro ${n} (${fresh[`macro${n}`].name}) alone`;
  emit('CASE', name, withMacros(fresh, zeros), withMacros(fresh, one));
  emit('PEAK', `${name} at 1`, withMacros(fresh, one));
}
emit('PEAK', 'all eight macros at 1', withMacros(fresh, new Array(8).fill(1)));

// A sentence's macro is heard: from the fresh patch and from the bare default patch, where it adds the distortion.
for (const [label, init] of [['the fresh patch', (p) => initFreshPatch(p, schema)], ['the bare default patch', () => {}]]) {
  const s = createSession(schema, { tempo: 120, init });
  const r = say(s, 'macro 2 controls distortion drive');
  if (r.rejected.length || r.unparsed.length) throw new Error(`macro sentence: ${r.echo}`);
  emit('CASE', `"macro 2 controls distortion drive" from ${label}, then macro 2 from 0 to 1`, withMacros(s.patch, zeros), withMacros(s.patch, zeros.map((_, i) => (i === 1 ? 1 : 0))));
}
