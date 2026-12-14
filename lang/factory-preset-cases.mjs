// Emits the 20 factory presets in the engine's S / K / R wire format for
// dsp/test/factory_presets_test.cpp.
//
//   node lang/factory-preset-cases.mjs > build/factory_presets.txt
//   clang++ -std=c++20 -O2 -I dsp dsp/test/factory_presets_test.cpp -o build/factory_presets_test
//   ./build/factory_presets_test build/factory_presets.txt

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngineCodec } from './engine-codec.mjs';
import { buildFactoryPresets, validateFactoryPreset } from './factory-presets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, 'schema', 'params.json'), 'utf8'));
const codec = createEngineCodec(schema);
const presets = buildFactoryPresets(schema);

const out = [];
for (let i = 0; i < presets.length; i++) {
  const p = presets[i];
  const check = validateFactoryPreset(schema, p);
  if (!check.ok) {
    throw new Error(`${p.id}: ${check.errors.join('; ')}`);
  }
  out.push(`PRESET ${i + 1}\t${p.id}\t${p.category}\t${p.name}`);
  out.push(`NOTES ${p.auditionNotes.join(' ')}`);
  out.push(...codec.formatSpecLines(p.patch, { label: p.id }));
  out.push('END');
}

process.stdout.write(out.join('\n') + '\n');
