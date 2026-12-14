// Tier 1 grammar: sentence -> operations, locally, with no network.
//
// parse(sentence, ctx) -> { ops, ask, pending, info: [msg], unparsed: [clause] }
//   ctx = { schema, patch, focus, tempo }   (focus is mutated; lexicon cached on ctx.lex)
//   pending = { template } when the grammar asked a question; the session fills {answer} with
//   the next sentence, so "change the saw wave" then "a square" works.
//
// It reads number words, tempo divisions, "less" and "more" on the last thing touched, an LFO
// "with movement" inside a clause, reuses a filter that is already on, takes extremes in the
// stated direction, steps in perceptual units (octaves, dB, ratios), asks a question in place of
// guessing a pitch, and applies, asks about, reports or lists every clause. lang/regress.mjs holds
// the author's sentences these rules were written against.

import { findSlot, getPath, lookup, describeMacro, relativeKind, MOVES } from './validate.mjs';

const UP = ['more', 'higher', 'raise', 'increase', 'boost', 'longer', 'slower', 'slow', 'long', 'bigger', 'open', 'louder', 'up', 'harder', 'wider', 'brighter', 'brighten', 'deeper', 'stronger', 'extra', 'heavier', 'thicker'];
const DOWN = ['less', 'lower', 'reduce', 'decrease', 'cut', 'shorter', 'faster', 'fast', 'short', 'snappy', 'snappier', 'quick', 'quicker', 'tight', 'tighter', 'smaller', 'quieter', 'down', 'softer', 'narrower', 'darker', 'darken', 'weaker', 'gentler', 'back off', 'close', 'closed', 'lighter', 'thinner'];
const INSERT_VERBS = ['add', 'put', 'insert', 'throw', 'slap', 'give it', 'give', 'enable', 'turn on', 'switch on', 'engage', 'activate', 'bring in', 'with some', 'with a', 'with'];
const REMOVE_VERBS = ['remove', 'kill', 'take off', 'take out', 'turn off', 'switch off', 'disable', 'mute', 'no more', 'get rid of', 'drop', 'lose', 'bypass'];
const SET_VERBS = ['set', 'to', 'at', '=', 'change', 'make'];
const FRAME_WORDS = ['sine', 'triangle', 'saw', 'sawtooth', 'square', 'pulse', 'narrow pulse'];
const UNIT_RE = /([+-]?\d+(?:\.\d+)?)\s*(khz|k\b|hz|db|%|percent|st\b|semitones?|semis?\b|cents?|ms\b|milliseconds?|seconds?|secs?\b|s\b|voices?|oct(?:aves?)?|steps?)?/i;
const DIV_RE = /\b([124])\/(16|32|1|2|4|8)([TD])?(?![\d/])/i;
const LFO_DIVS = ['4/1', '2/1', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/4T', '1/8T', '1/16T', '1/4D', '1/8D'];
const STRAIGHT = ['4/1', '2/1', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32'];
const DELAY_DIVS = ['1/2', '1/4', '1/8', '1/16', '1/4D', '1/8D', '1/4T', '1/8T'];
const ARP_DIVS = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/8T', '1/16T'];
// The control "more" or "less" moves on each rack module; invert means "more" lowers it.
const AMOUNT_KEY = { distortion: { key: 'drive' }, filter: { key: 'cutoff' }, hyper: { key: 'dimMix' }, delay: { key: 'mix' }, reverb: { key: 'mix' }, compressor: { key: 'threshold', invert: true },
  chorus: { key: 'mix' }, phaser: { key: 'mix' }, flanger: { key: 'mix' }, bode: { key: 'mix' }, convolve: { key: 'mix' } };
// Words that name a rack module and imply a setting on it.
const IMPLIED = { bitcrush: { mode: 'downsample' }, crush: { mode: 'downsample' }, decimate: { mode: 'downsample' }, lofi: { mode: 'downsample' }, 'lo-fi': { mode: 'downsample' },
  ott: { multiband: 1 }, multiband: { multiband: 1 }, limiter: { ratio: 20 }, 'ping pong': { mode: 'pingpong' }, pingpong: { mode: 'pingpong' },
  wavefold: { mode: 'sin_fold' }, 'hard clip': { mode: 'hard_clip' }, 'soft clip': { mode: 'soft_clip' }, clipper: { mode: 'soft_clip' },
  'spring reverb': { ir: 'spring_tank' }, cabinet: { ir: 'analog_cab' }, cab: { ir: 'analog_cab' }, 'cab sim': { ir: 'analog_cab' }, 'cabinet sim': { ir: 'analog_cab' }, 'amp cab': { ir: 'analog_cab' } };

// Normalisation: number words, tempo divisions, pitch idioms, compound spellings.
const NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const NUMW = Object.keys(NUM).join('|');
const DIGITW = 'zero|oh|one|two|three|four|five|six|seven|eight|nine';
// A run of number words: "two thousand five hundred", "three hundred and fifty", "one point five", "two and a half", "a thousand".
const SPOKEN_RE = new RegExp(`\\b(?:(?:${NUMW}|a)\\s+(?:hundred|thousand)|${NUMW}|point(?=\\s+(?:${DIGITW})\\b))(?:\\s+(?:${NUMW}|thousand|and(?=\\s+(?:a\\s+half|${NUMW})\\b)|a\\s+half|point(?=\\s+(?:${DIGITW})\\b)))*\\b`, 'gi');
function spokenNumber(words) {
  const toks = words.toLowerCase().replace(/\ba half\b/g, 'half').split(/\s+/);
  let total = 0, cur = 0, frac = '', inFrac = false, half = false;
  for (const w of toks) {
    if (inFrac) { const d = w === 'oh' ? 0 : NUM[w]; if (d != null && d < 10) frac += String(d); continue; }
    if (w === 'point') inFrac = true;
    else if (w === 'half') half = true;
    else if (w === 'a' || w === 'and') continue;
    else if (w === 'hundred') cur = (cur || 1) * 100;
    else if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; }
    else if (NUM[w] != null) cur += NUM[w];
  }
  const whole = total + cur;
  return String(frac ? Number(`${whole}.${frac}`) : whole + (half ? 0.5 : 0));
}
const UNIT_AFTER = '(?:semi(?:tone)?s?|st|octaves?|steps?|half[- ]steps?|whole[- ]steps?|voices?|db|decibels?|percent|%|cents?|bars?|beats?|ms|milliseconds?|seconds?|secs?|hz|hertz|k|khz|times)';
const NOTE = { whole: '1/1', half: '1/2', quarter: '1/4', eighth: '1/8', '8th': '1/8', sixteenth: '1/16', '16th': '1/16', 'thirty second': '1/32', 'thirty-second': '1/32', '32nd': '1/32' };
const NOTEW = 'whole|half|quarter|eighth|8th|sixteenth|16th|thirty[- ]second|32nd';
const noteOf = (w) => NOTE[w.toLowerCase().replace('-', ' ')] ?? NOTE[w.toLowerCase()];

export function normalize(text) {
  let t = ' ' + String(text).replace(/[’']/g, "'").replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '') + ' ';
  // Multipliers, before number words and pitch idioms read them: "double", "halve", "half as long", "up by a third", "in half".
  t = t.replace(/\b(?:by|in) (?:a |one )?(half|third|quarter)\b(?![- ](?:notes?|steps?|tones?)\b)/gi, (m, w) => `by ${w.toLowerCase()} share`)
    .replace(/\b(?:twice|double)\b/gi, '2 times').replace(/\btriple\b/gi, '3 times').replace(/\bhalve\b/gi, '0.5 times').replace(/\bhalf (?=as |the |of )/gi, '0.5 times ');
  t = t.replace(/\bper cent\b/gi, 'percent').replace(/\bmulti[- ]band\b/gi, 'multiband').replace(/\bping[- ]pong\b/gi, 'ping pong').replace(/\bbit[- ]?crush(?:ed|er|ing)?\b/gi, 'bitcrush')
    .replace(/\bwave[- ]?fold(?:er|ing)?\b/gi, 'wavefold')
    .replace(/\bsuper[- ]saw\b/gi, 'supersaw').replace(/\bwave[- ]table\b/gi, 'wavetable').replace(/\blo[- ]fi\b/gi, 'lofi')
    .replace(/\bmid[-/]side\b/gi, 'mid side').replace(/\b([23])-band\b/gi, '$1 band')
    .replace(/\blow[-/]high\b/gi, 'low high').replace(/\blow[-/]mid[-/]high\b/gi, 'low mid high');
  // Note values: "dotted eighth", "eighth note triplets", "sixteenth notes", "16ths".
  t = t.replace(new RegExp(`\\bdotted (${NOTEW})(?: notes?)?\\b`, 'gi'), (m, w) => `${noteOf(w)}D`);
  t = t.replace(new RegExp(`\\b(${NOTEW})[- ]notes? triplets?\\b|\\b(${NOTEW}) triplets?\\b`, 'gi'), (m, a, b) => `${noteOf(a ?? b)}T`);
  t = t.replace(new RegExp(`\\b(${NOTEW})[- ]notes?\\b`, 'gi'), (m, w) => noteOf(w));
  t = t.replace(/\b(eighth|8th|sixteenth|16th|32nd)s\b/gi, (m, w) => noteOf(w));
  // Spoken numbers with hundred, thousand, point or "and a half": "twenty five hundred", "one point five", "two and a half".
  t = t.replace(SPOKEN_RE, (m) => (/\b(hundred|thousand|point|half)\b/i.test(m) ? ` ${spokenNumber(m)} ` : m));
  t = t.replace(/\b(\d+(?:\.\d+)?) (hundred|thousand)\b/gi, (m, n, w) => String(Number(n) * (w.toLowerCase() === 'hundred' ? 100 : 1000)));
  // Number words: compounds first, then a word followed by a unit or preceded by a module or a preposition.
  t = t.replace(new RegExp(`\\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ](one|two|three|four|five|six|seven|eight|nine)\\b`, 'gi'), (m, a, b) => String(NUM[a.toLowerCase()] + NUM[b.toLowerCase()]));
  t = t.replace(new RegExp(`\\b(${NUMW})(?=\\s+${UNIT_AFTER}\\b)`, 'gi'), (m) => String(NUM[m.toLowerCase()]));
  // "knob 3" and "strip three" are macros; "macro 1 also moves" keeps "also" inside the clause as "as well".
  t = t.replace(new RegExp(`\\b(?:knob|strip)\\s+(?=(?:[1-8]|${NUMW})\\b)`, 'gi'), 'macro ');
  t = t.replace(new RegExp(`\\b(by|to|at|up|down|filter|lfo|env|envelope|macro|osc|oscillator|bus|band)\\s+(${NUMW})\\b`, 'gi'), (m, pre, w) => `${pre} ${NUM[w.toLowerCase()]}`);
  t = t.replace(/\b(macro [1-8]) also\b/gi, '$1 as well');
  // Explicit divisions: "1/16 notes", "1/8 triplets", "1/8 dotted", "1/16t".
  t = t.replace(/\b([124])\s*\/\s*(16|32|1|2|4|8)\s*(?:notes?)?\s*(t\b|triplets?\b|d\b|dotted\b)?/gi, (m, a, b, mod) => `${a}/${b}${mod ? (/^t/i.test(mod) ? 'T' : 'D') : ''} `);
  t = t.replace(/\b(?:a|1) bar\b/gi, '1/1').replace(/\b2 bars\b/gi, '2/1').replace(/\b4 bars\b/gi, '4/1').replace(/\bhalf a bar\b/gi, '1/2').replace(/\b(?:a|1) beat\b/gi, '1/4');
  // Pitch idioms.
  t = t.replace(/\b(?:a|1) half[- ]step\b/gi, '1 semitone').replace(/\b(\d+) half[- ]steps\b/gi, '$1 semitones')
    .replace(/\b(?:a|1) whole[- ]step\b/gi, '2 semitones').replace(/\b(\d+) whole[- ]steps\b/gi, (m, n) => `${2 * Number(n)} semitones`)
    .replace(/\ba (?:perfect )?fifth\b/gi, '7 semitones').replace(/\ba (?:perfect )?fourth\b/gi, '5 semitones').replace(/\ba minor third\b/gi, '3 semitones')
    .replace(/\ba (?:major )?third\b/gi, '4 semitones').replace(/\ba tritone\b/gi, '6 semitones').replace(/\b(?:a|1) semitone\b/gi, '1 semitone').replace(/\ba quarter tone\b/gi, '50 cents');
  return t.replace(/\s+/g, ' ').trim();
}

export function buildLexicon(schema) {
  const paramAliases = new Map(); // alias -> [{ id, module }]
  const NO_AUTO = ['mix', 'on', 'value', 'name'];
  for (const q of schema.params) for (const a of [...q.aliases, ...(NO_AUTO.includes(q.id.split('.').at(-1).toLowerCase()) ? [] : [q.id.split('.').at(-1).toLowerCase()])]) {
    const k = a.toLowerCase(); if (!paramAliases.has(k)) paramAliases.set(k, []); paramAliases.get(k).push({ id: q.id, module: q.module });
  }
  const tplAliases = new Map(); // alias -> template type
  for (const [type, tpl] of Object.entries(schema.templates)) if (tpl.kind !== 'matrix') for (const a of [...(type === 'filter' ? [] : [type]), tpl.name, ...(tpl.aliases ?? [])]) tplAliases.set(a.toLowerCase(), type);
  for (const a of ['bitcrush', 'crush', 'decimate', 'lofi', 'wavefold', 'hard clip', 'soft clip', 'saturator', 'clipper']) if (!tplAliases.has(a)) tplAliases.set(a, 'distortion');
  for (const [type, extras] of Object.entries({
    filter: ['rack filter'],
    hyper: ['stereo widener', 'dimension expander'],
    compressor: ['comp', 'limiter'],
    phaser: ['phase shifter'],
    flanger: ['flanging'],
    bode: ['bode shifter', 'bode frequency shifter', 'freq shift', 'frequency shift'],
    convolve: ['convolver', 'convolution reverb', 'ir reverb', 'spring reverb', 'cab sim', 'cabinet sim', 'amp cab'],
    splitter_lh: ['2 band splitter', 'two band splitter', 'low high splitter', 'l/h splitter', '2 band split', 'band splitter'],
    splitter_lmh: ['3 band splitter', 'three band splitter', '3 band split', 'low mid high splitter', 'l/m/h splitter', 'multiband splitter'],
    splitter_ms: ['mid side splitter', 'm/s splitter', 'ms splitter', 'ms split'],
  })) if (schema.templates[type]) for (const a of extras) if (!tplAliases.has(a)) tplAliases.set(a, type);
  const tplParamAliases = new Map(); // template type -> Map alias -> key
  for (const [type, tpl] of Object.entries(schema.templates)) {
    const m = new Map(); for (const [k, d] of Object.entries(tpl.params)) for (const a of [k, ...(d.aliases ?? [])]) m.set(a.toLowerCase(), k); tplParamAliases.set(type, m);
  }
  const frames = new Map(); // frame word -> [{ wavetable, pos }]
  for (const w of schema.catalogs.wavetables) for (const [f, pos] of Object.entries(w.frames ?? {})) { if (!frames.has(f)) frames.set(f, []); frames.get(f).push({ wavetable: w.id, pos }); }
  const filterTypes = new Map(); for (const f of schema.catalogs.filterTypes) for (const a of f.aliases) filterTypes.set(a.toLowerCase(), f.id);
  const warpModes = new Map(); for (const w of schema.catalogs.warpModes) for (const a of w.aliases) warpModes.set(a.toLowerCase(), w.id);
  const noiseTypes = new Map(); for (const n of schema.catalogs.noises ?? []) for (const a of [n.id, ...(n.aliases ?? [])]) noiseTypes.set(a.toLowerCase(), n.id);
  // Words for things the schema knows and the engine does not render ("granular", "tuning mode"), so a sentence that
  // names one is answered "not built yet" by the validator. A word that also names something built is left out.
  const builtWords = new Set([...tplAliases.keys()]);
  for (const [a, list] of paramAliases) if (list.some((c) => schema.params.find((q) => q.id === c.id)?.implemented)) builtWords.add(a);
  for (const m of tplParamAliases.values()) for (const a of m.keys()) builtWords.add(a);
  for (const tpl of Object.values(schema.templates)) for (const d of Object.values(tpl.params)) for (const e of d.enum ?? []) builtWords.add(String(e).replace(/_/g, ' ').toLowerCase());
  for (const q of schema.params) if (q.implemented) { if (q.type === 'enum') for (const e of q.builtValues ?? q.enum) builtWords.add(String(e).replace(/_/g, ' ').toLowerCase()); if (q.type === 'catalog') for (const c of schema.catalogs[q.catalog] ?? []) if (!q.builtValues || q.builtValues.includes(c.id)) for (const a of [c.id.replace(/_/g, ' '), ...(c.aliases ?? [])]) builtWords.add(a.toLowerCase()); }
  const unbuilt = new Map(); // word -> { id, value }
  const addUnbuilt = (w, hit) => { const k = w.toLowerCase(); if (k.length >= 4 && !builtWords.has(k) && !unbuilt.has(k)) unbuilt.set(k, hit); };
  for (const q of schema.params) {
    if (!q.implemented) {
      for (const a of q.aliases) addUnbuilt(a, { id: q.id });
      if (q.type === 'enum') for (const e of q.enum) addUnbuilt(String(e).replace(/_/g, ' '), { id: q.id, value: e });
    } else if (q.type === 'enum' && q.builtValues) for (const e of q.enum) { if (!q.builtValues.includes(e)) addUnbuilt(String(e).replace(/_/g, ' '), { id: q.id, value: e }); }
    else if (q.type === 'catalog' && q.builtValues) for (const c of schema.catalogs[q.catalog] ?? []) if (!q.builtValues.includes(c.id)) for (const a of [c.id.replace(/_/g, ' '), ...(c.aliases ?? [])]) addUnbuilt(a, { id: q.id, value: c.id });
  }
  return { paramAliases, tplAliases, tplParamAliases, frames, filterTypes, warpModes, noiseTypes, unbuilt };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function longestAlias(text, aliases) {
  let best = null;
  for (const a of aliases) { const re = new RegExp(`(^|[^a-z0-9])${esc(a)}(?![a-z0-9])`, 'i'); if (re.test(text) && (!best || a.length > best.length)) best = a; }
  return best;
}
function hasAny(text, words) { return words.find((w) => new RegExp(`(^|[^a-z])${esc(w)}(?![a-z])`).test(text)) ?? null; }
const squash = (s) => s.replace(/\s+/g, ' ').trim();

const SHARE = { half: 0.5, third: 1 / 3, quarter: 0.25 };
function parseAmount(text) {
  const d = DIV_RE.exec(text);
  if (d) return { unit: 'division', div: `${d[1]}/${d[2]}${(d[3] ?? '').toUpperCase()}`, explicit: true };
  const x = /\b(\d+(?:\.\d+)?) times\b/.exec(text);
  if (x) return { n: parseFloat(x[1]), unit: 'times', explicit: true };
  const share = /\bby (half|third|quarter) share\b/.exec(text);
  if (share) return { n: SHARE[share[1]], unit: 'share', word: share[1], explicit: true };
  const m = UNIT_RE.exec(text);
  if (m) {
    let n = parseFloat(m[1]); let u = (m[2] ?? '').toLowerCase();
    if (u === 'k' || u === 'khz') { n *= 1000; u = 'hz'; }
    else if (u === '%' || u === 'percent') u = 'percent';
    else if (/^semi|^st$/.test(u)) u = 'semitones';
    else if (/^cent/.test(u)) u = 'cents';
    else if (/^(s|sec|secs|second|seconds)$/.test(u)) { n *= 1000; u = 'ms'; }
    else if (/^(ms|millisecond|milliseconds)$/.test(u)) u = 'ms';
    else if (/^voice/.test(u)) u = 'voices';
    else if (/^oct/.test(u)) u = 'octaves';
    else if (/^step/.test(u)) u = 'steps';
    else if (u === 'db') u = 'db';
    else if (u === 'hz') u = 'hz';
    else u = '';
    return { n, unit: u, explicit: true, signed: /^[+-]/.test(m[1]) };
  }
  if (/\ban octave\b/.test(text)) return { n: 1, unit: 'octaves', explicit: true };
  if (/\btwo octaves\b/.test(text)) return { n: 2, unit: 'octaves', explicit: true };
  if (/\b(all the way|max(?:imum)?|fully|completely|as far as it goes)\b/.test(text)) return { unit: 'extreme', which: 'end', explicit: true };
  if (/\b(halfway|half way|in the middle)\b/.test(text)) return { unit: 'extreme', which: 'mid', explicit: true };
  if (/\b(min(?:imum)?|the bottom)\b/.test(text)) return { unit: 'extreme', which: 'min', explicit: true };
  if (/\b(zero|none|nothing)\b/.test(text)) return { unit: 'extreme', which: 'zero', explicit: true };
  return null;
}
function sizeOf(lower) {
  if (/\b(a tiny bit|a hair|a touch|barely|slightly|a little bit|a little|a bit|subtly|subtle|a tad|bit)\b/.test(lower)) return 'small';
  if (/\b(a lot|lots|way|much|heavily|heavy|hard|massively|a ton|tons|seriously|really|super|very|crazy|extreme(?:ly)?|big)\b/.test(lower)) return 'big';
  if (/\b(slow|long|short|fast|snappy|tight|quick)\b/.test(lower)) return 'big'; // the adjective ("slow attack") asks for more than the comparative ("slower")
  return 'normal';
}
// Remove module references so their digits are not read as amounts ("filter 1", "lfo 2", "osc a").
function stripModules(lower) {
  return lower.replace(/\b(filter|lfo|env(?:elope)?|macro|osc(?:illator)?|bus)\s*(\d+|[abc]|one|two)\b/g, ' ').replace(/\s+/g, ' ');
}
const NICE = (m) => m.replace(/^filter(\d)$/, 'Filter $1').replace(/^lfo(\d+)$/, 'LFO $1').replace(/^env(\d)$/, 'Envelope $1').replace(/^osc([ABC])$/, 'Oscillator $1');
const FAMILY = (type) => (/^lp|ladder/.test(type) ? 'lp' : /^hp/.test(type) ? 'hp' : /^bp|exp_bpf/.test(type) ? 'bp' : type);
const FAMILY_NAME = { lp: 'low pass', hp: 'high pass', bp: 'band pass' };

function busTarget(lower) {
  const m = /\bbus\s*(1|2)\b/.exec(lower);
  if (m) return `bus${m[1]}`;
  if (/\b(?:on|to|into|from)\s+(?:the\s+)?main(?:\s+bus)?\b/.test(lower)) return 'main';
  return null;
}

function oscTarget(original, lower) {
  let m = /\bosc(?:illator)?\s*([abc])\b/i.exec(lower); if (m) return `osc${m[1].toUpperCase()}`;
  m = /\b(first|second|third)\s+osc(?:illator)?\b/.exec(lower); if (m) return { first: 'oscA', second: 'oscB', third: 'oscC' }[m[1]];
  if (!/\b(key|root|scale|quantiz\w*)\b/i.test(lower)) {
    m = /(^|[^A-Za-z])([ABC])(?![A-Za-z])/.exec(original); if (m) return `osc${m[2]}`; // uppercase single letter only
  }
  return null;
}
function activeLfos(ctx) {
  const set = new Set(ctx.patch.matrix.map((r) => r.source).filter((s) => /^lfo\d+$/.test(s)));
  for (const o of ctx.turn?.ops ?? []) if (o.op === 'modulate' && /^lfo\d+$/.test(o.source)) set.add(o.source);
  return [...set];
}
function moduleTarget(original, lower, ctx, lex) {
  const osc = oscTarget(original, lower); if (osc) return { module: osc, kind: 'osc', explicit: true };
  let m;
  if (/\b(the )?(sub|sub oscillator|sub osc|heartbeat)\b/.test(lower)) return { module: 'sub', kind: 'sub', explicit: true };
  if (/\bnoise\b/.test(lower)) return { module: 'noise', kind: 'noise', explicit: true };
  if ((m = /\bfilter\s*(1|2|one|two)\b/.exec(lower))) return { module: `filter${{ 1: 1, 2: 2, one: 1, two: 2 }[m[1]]}`, kind: 'filter', explicit: true };
  if ((m = /\b(?:env(?:elope)?|adsr)\s*(\d)\b/.exec(lower))) return { module: `env${m[1]}`, kind: 'env', explicit: true };
  if (/\b(amp(litude)? env(elope)?|volume envelope)\b/.test(lower)) return { module: 'env1', kind: 'env', explicit: true };
  if ((m = /\blfo\s*(\d+)\b/.exec(lower))) return { module: `lfo${m[1]}`, kind: 'lfo', explicit: true };
  if (/\b(the )?lfo\b/.test(lower)) return { module: ctx.focus.lfo ?? activeLfos(ctx)[0] ?? 'lfo1', kind: 'lfo', explicit: false };
  if ((m = /\bmacro\s*(\d)\b/.exec(lower))) return { module: `macro${m[1]}`, kind: 'macro', explicit: true };
  if (/\b(master|overall|output volume|whole thing)\b/.test(lower)) return { module: 'master', kind: 'master', explicit: true };
  if (/\banalog\b/.test(lower) && !/\b(wavetable|table|wt)\b/.test(lower)) return { module: 'analog', kind: 'analog', explicit: true };
  if (/\b(arp|arpeggiator|arpeggio)\b/.test(lower)) return { module: 'arp', kind: 'arp', explicit: true };
  const tplAlias = longestAlias(lower, [...lex.tplAliases.keys()]);
  if (tplAlias) return { module: lex.tplAliases.get(tplAlias), kind: 'fx', explicit: true, alias: tplAlias };
  if (/\b(clip|clip sequencer)\b/.test(lower) && !/\b(hard|soft)\s+clip\b/.test(lower)) return { module: 'clip', kind: 'clip', explicit: true };
  if (/\bthe filter\b|\bfilter\b/.test(lower)) return { module: ctx.focus.filter ?? firstOnFilter(ctx.patch) ?? 'filter1', kind: 'filter', explicit: false };
  if (/\b(envelope|env)\b/.test(lower)) return { module: ctx.focus.env ?? 'env1', kind: 'env', explicit: false };
  return null;
}
function firstOnFilter(patch) { return ['filter1', 'filter2'].find((f) => getPath(patch, `${f}.on`)) ?? null; }

// Resolve a parameter alias to one id given an optional module.
function resolveParam(lower, module, kind, ctx, lex, onlyModulatable = false) {
  const aliases = [...lex.paramAliases.keys()].filter((a) => a.length > 1);
  const candidatesByAlias = [];
  for (const a of aliases) { const re = new RegExp(`(^|[^a-z0-9])${esc(a)}(?![a-z0-9])`); if (re.test(lower)) candidatesByAlias.push(a); }
  candidatesByAlias.sort((x, y) => y.length - x.length);
  let moduleSwitch = null; // "the sub" names the module and its on switch; a more specific control in the clause wins
  for (const a of candidatesByAlias) {
    let list = lex.paramAliases.get(a);
    if (onlyModulatable) list = list.filter((c) => ctx.schema.params.find((q) => q.id === c.id)?.modulatable);
    if (!list.length) continue;
    if (module) {
      const inMod = list.filter((c) => c.module === module);
      if (inMod.length && inMod[0].id === `${module}.on`) { moduleSwitch ??= { id: inMod[0].id, alias: a }; continue; }
      if (inMod.length) return { id: inMod[0].id, alias: a };
      continue;
    }
    const pref = (c) => {
      const m = c.module;
      if (m === ctx.focus.osc || m === ctx.focus.filter || m === ctx.focus.env || m === ctx.focus.lfo) return 0;
      if (['oscA', 'filter1', 'env1', 'lfo1', 'macro1', 'master'].includes(m)) return 1;
      return 2;
    };
    list = [...list].sort((x, y) => pref(x) - pref(y));
    if (list.length) return { id: list[0].id, alias: a, implicit: list.length > 1 };
  }
  return moduleSwitch;
}

// The slot a module type will occupy, counting inserts earlier in the same sentence.
function slotOf(ctx, type, bus) {
  const s = findSlot(ctx.patch, type, bus); if (s) return s;
  for (const o of ctx.turn?.ops ?? []) if (o.op === 'insert' && o.module === type && (!bus || (o.bus ?? 'main') === bus)) return `fx.${o.bus ?? 'main'}[${type}]`; // moves may insert before it, so the index is resolved when it lands
  return null;
}

// Focus: what "more", "less", "it" and "again" refer to. Stored as a reference that resolves
// against the patch at use time, because a slot index is only known after the insert lands.
function setFocus(ctx, ref) { ctx.focus.param = ref; if (ref?.kind !== 'param' || ctx.focus.lastStep?.target !== ref.id) ctx.focus.lastStep = null; }
// A preset can have both a direct LFO route and a macro-scaled copy.
// Keep movement requests and their follow-ups on the audible route.
function movementRow(patch, source, target) {
  const matches = r => r.source === source && r.target === target && !r.bypass;
  const direct = patch.matrix.findIndex(r => matches(r) && (!r.aux || r.aux === 'none'));
  if (direct >= 0) return direct;
  return patch.matrix.findIndex(r => matches(r) && !(/^macro[1-8]$/.test(r.aux) && patch[r.aux]?.value === 0));
}

function focusTarget(ctx) {
  const f = ctx.focus.param; if (!f) return null;
  if (f.kind === 'param') return { id: f.id };
  if (f.kind === 'fx') { const slot = slotOf(ctx, f.type, f.bus); return slot ? { id: `${slot}.${f.key}`, invert: !!f.invert } : null; }
  if (f.kind === 'row') { const i = movementRow(ctx.patch, f.source, f.target); return i >= 0 ? { id: `matrix[${i}].amount`, row: true } : null; }
  if (f.kind === 'move') return { move: f.name };
  return null;
}

// A relative step in perceptual units: ratios for times, octaves for frequencies, dB for levels.
// HEURISTIC sizes (small, normal, big), not yet tuned by ear; the echo always shows the result.
function stepFor(def, dir, size, id) {
  const k = { small: 0, normal: 1, big: 2 }[size] ?? 1;
  if (/^matrix\[/.test(id)) return { amount: dir * [0.05, 0.1, 0.2][k], unit: '' };
  if (def.type === 'bool') return { set: dir > 0 ? 1 : 0 };
  if (def.unit === 'ms') { const f = [1.3, 1.8, 3][k]; return dir > 0 ? { amount: f, unit: 'x', minStep: [10, 30, 150][k] } : { amount: Math.round(1000 / f) / 1000, unit: 'x' }; }
  if (def.unit === 'hz') return { amount: dir * [1 / 3, 2 / 3, 1.5][k], unit: 'octaves' };
  if (def.unit === 'db') return { amount: dir * [1.5, 3, 6][k], unit: 'db' };
  if (/\.(semi|coarse)$/.test(id) || def.unit === 'semitones') return { ask: 'pitch' };
  if (def.unit === 'octaves') return { amount: dir, unit: 'octaves' };
  if (def.unit === 'cents') return { amount: dir * [5, 10, 25][k], unit: 'cents' };
  if (def.unit === 'voices') return { amount: dir * [1, 2, 4][k], unit: '' };
  if (def.type === 'int') return { amount: dir * [1, 1, 3][k], unit: '' };
  if (/(^|\.)level$/.test(id) && def.min === 0 && def.max === 1) return { amount: dir * [1.5, 3, 6][k], unit: 'db' };
  return { amount: dir * [7, 15, 35][k], unit: 'percent' };
}
function stepOps(ctx, id, def, dir, size, clause) {
  if (def.type === 'enum' && /\.division$/.test(id)) { // faster = the next shorter straight division
    const cur = getPath(ctx.patch, id); const i = STRAIGHT.indexOf(cur); const j = Math.max(0, Math.min(STRAIGHT.length - 1, (i < 0 ? 4 : i) + dir));
    return { ops: [{ op: 'set', target: id, value: STRAIGHT[j] }] };
  }
  const s = stepFor(def, dir, size, id);
  if (s.ask === 'pitch') return { ask: `${dir > 0 ? 'Up' : 'Down'} by how much? Say a number of semitones, or an octave.`, pending: { template: `${clause} {answer}` } };
  if (s.set != null) return { ops: [{ op: 'set', target: id, value: s.set }] };
  const op = { op: 'nudge', target: id, amount: s.amount, unit: s.unit, ...(s.minStep ? { minStep: s.minStep } : {}) };
  ctx.focus.lastStep = op;
  return { ops: [op] };
}

export function parse(sentence, ctx) {
  const lex = ctx.lex ?? (ctx.lex = buildLexicon(ctx.schema));
  ctx.focus = ctx.focus ?? {};
  const original = normalize(sentence);
  const lower = original.toLowerCase();
  const out = { ops: [], ask: null, pending: null, info: [], unparsed: [] };
  if (/^(undo|undo it|undo that|go back|revert(?: that)?|take that back|no,? the other way)$/.test(lower)) { out.ops.push({ op: 'undo' }); return out; }
  if (/^(reset|start over|start from scratch|init(?:iali[sz]e)?(?: the)? patch|new patch|clear everything|from scratch)$/.test(lower)) { out.ops.push({ op: 'reset' }); return out; }
  ctx.turn = out; // clauses see and amend earlier operations in the same sentence

  const parts = original.split(/\s*(?:,|;|\bthen\b|\band\b|\bbut\b|\bplus\b|\balso\b)\s*/i).map((s) => s.trim()).filter(Boolean);
  let prev = null; let k = -1;
  for (const clause of parts) {
    k += 1;
    const cl = clause.toLowerCase();
    // A trailing bare amount attaches to the previous insert ("put a plate reverb on it, 30 percent").
    const bare = parseAmount(cl);
    if (bare && bare.n != null && /^[+-]?\d/.test(cl.replace(/^(at|to|about|around)\s+/, '')) && prev && prev.op === 'insert' && !/[a-z]{4,}/.test(cl.replace(/percent|voices|semitones|octaves|cents/g, ''))) {
      prev.with = prev.with ?? {}; prev.with.mix = bare.unit === 'percent' ? bare.n / 100 : bare.n; continue;
    }
    const focusBefore = { ...ctx.focus };
    const r = parseClause(clause, cl, ctx, lex);
    for (const op of r.ops ?? []) op.clause ??= k; // a clause lands whole or not at all (session.mjs)
    if (!r.ask && !r.handled && !(r.ops?.length) && !r.info?.length) Object.assign(ctx.focus, focusBefore);
    if (r.info?.length) out.info.push(...r.info);
    if (r.ask) { out.ask = r.ask; out.pending = r.pending ?? null; if (r.ops?.length) { out.ops.push(...r.ops); prev = r.ops.at(-1); } continue; }
    // Ellipsis: "shorter attack and release" gives release the same step as attack.
    if ((!r.ops || r.ops.length === 0) && r.paramOnly && prev && (prev.op === 'nudge' || prev.op === 'set') && prev.target && prev.target !== r.paramOnly) {
      const op = { ...prev, target: r.paramOnly, clause: k }; out.ops.push(op); prev = op; continue;
    }
    if (!r.ops || r.ops.length === 0) {
      if (!r.handled && !r.info?.length) { const u = unbuiltMention(clause, cl, ctx, lex); if (u) { u.clause = k; out.ops.push(u); prev = u; } else out.unparsed.push(clause); }
      continue;
    }
    out.ops.push(...r.ops); prev = r.ops.at(-1);
  }
  ctx.turn = null;
  return out;
}

// A clause nothing else caught that names an unbuilt feature becomes a set the validator refuses with "not built yet".
function unbuiltMention(original, lower, ctx, lex) {
  const w = longestAlias(lower, [...lex.unbuilt.keys()]);
  if (!w) return null;
  const hit = lex.unbuilt.get(w);
  let id = hit.id;
  if (/^osc[ABC]\./.test(id)) id = id.replace(/^osc[ABC]/, oscTarget(original, lower) ?? ctx.focus.osc ?? 'oscA');
  const def = ctx.schema.params.find((q) => q.id === id);
  return { op: 'set', target: id, value: hit.value ?? def?.def };
}

// Movement: "with an LFO", "giving it a lot of movement", "wobble the filter at 1/8".
const MOVEMENT = [
  /\bwith (?:an? |some |the )?lfo(?: ?(\d+))?\b/,
  /\b(?:(?:giving|give) it |add |with |put )?(?:a lot of |lots of |tons of |heavy |crazy |big |some |a bit of |a little |a touch of |subtle |more |less )?(?:movement|motion|animation)\b/,
  /\b(?:a lot of |lots of |heavy |big |some |a bit of |a little |subtle |more |less )?(?:wobbles?|wobbling|wobbly|wub)\b(?: it)?/,
  /\bmake it (?:move|wobble|breathe|pulse|sweep)\b/,
  /\b(?:sweeping|pulsing)\b/,
];
function movementOf(lower) {
  for (const re of MOVEMENT) {
    const m = re.exec(lower); if (!m) continue;
    let phrase = m[0]; const div = DIV_RE.exec(lower);
    return { phrase, lfo: m[1] && /^\d+$/.test(m[1]) ? `lfo${m[1]}` : null, size: /\b(a lot of|lots of|tons of|heavy|crazy|big)\b/.test(lower) ? 'big' : sizeOf(lower), less: /\bless\b/.test(lower), div: div ? `${div[1]}/${div[2]}${(div[3] ?? '').toUpperCase()}` : null };
  }
  return null;
}
function parseClause(original, lower, ctx, lex) {
  const mv = /\bmacro [1-8]\b/.test(lower) ? null : movementOf(lower); // "put the wobble rate on macro 3" is a macro job

  if (!mv) return parseCore(original, lower, ctx, lex);
  let restLower = squash(lower.replace(mv.phrase, ' '));
  let restOrig = squash(original.replace(new RegExp(esc(mv.phrase), 'i'), ' '));
  if (mv.div) { restLower = squash(restLower.replace(/\b(?:at|to|in)?\s*[124]\/\d+[TD]?/i, ' ')); restOrig = squash(restOrig.replace(/\b(?:at|to|in)?\s*[124]\/\d+[TD]?/i, ' ')); }
  const filler = /^(?:now|then|it|giving it|give it|with|and|a|an|some|the|please|also|just|on|to|at|in|of|filter|the filter|cutoff|the cutoff)?(?:\s+(?:now|then|it|with|and|a|an|some|the|please|also|just|on|to|at|in|of))*$/;
  const rest = filler.test(restLower) ? { ops: [] } : parseCore(restOrig, restLower, ctx, lex);
  if (rest.ask) return rest;
  const m = movementOps(ctx, lex, mv, lower);
  return { ops: [...(rest.ops ?? []), ...(m.ops ?? [])], info: [...(rest.info ?? []), ...(m.info ?? [])], ask: m.ask, pending: m.pending, handled: true };
}
function movementOps(ctx, lex, mv, lower) {
  const patch = ctx.patch; const ops = []; const info = [];
  let target = null;
  if (/\b(filter|cutoff|low[- ]?pass|lowpass|lpf|high[- ]?pass|band[- ]?pass)\b/.test(lower)) target = `${ctx.focus.filter ?? firstOnFilter(patch) ?? 'filter1'}.cutoff`;
  if (!target) { const p = resolveParam(squash(lower.replace(mv.phrase, ' ')), null, null, ctx, lex); const d = p && ctx.schema.params.find((q) => q.id === p.id); if (d?.modTarget) target = p.id; }
  if (!target && ctx.focus.param?.kind === 'row') target = ctx.focus.param.target;
  if (!target) { const f = focusTarget(ctx); const d = f?.id && ctx.schema.params.find((q) => q.id === f.id); if (d?.modTarget) target = f.id; }
  if (!target) { const f = firstOnFilter(patch); target = f ? `${f}.cutoff` : 'oscA.wtPos'; }
  const fm = /^(filter[12])\.cutoff$/.exec(target);
  if (fm && !getPath(patch, `${fm[1]}.on`) && !(ctx.turn?.ops ?? []).some((o) => o.op === 'enable' && o.target === fm[1])) {
    ops.push({ op: 'enable', target: fm[1], with: { type: 'lp_12' } });
    for (const o of ['oscA', 'oscB']) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: fm[1] });
    info.push(`${NICE(fm[1])} switched on as a 12 dB low pass so the LFO has something to move`);
  }
  const pendingRows = (ctx.turn?.ops ?? []).filter((o) => o.op === 'modulate' || o.op === 'addRow');
  const rows = [...patch.matrix, ...pendingRows];
  let src = mv.lfo ?? rows.find((r) => r.target === target && /^lfo([1-9]|10)$/.test(r.source))?.source ?? null;
  if (!src) for (const l of ['lfo1', 'lfo2', 'lfo3', 'lfo4', 'lfo5', 'lfo6', 'lfo7', 'lfo8', 'lfo9', 'lfo10']) if (!rows.some((r) => r.source === l)) { src = l; break; }
  if (!src) return { ask: 'All ten LFOs are already in use. Which one should move it?' };
  const amt = { small: 0.12, normal: 0.25, big: 0.4 }[mv.size] ?? 0.25;
  const pend = pendingRows.find((o) => o.source === src && o.target === target);
  const rowIdx = movementRow(patch, src, target);
  if (mv.less) {
    if (rowIdx >= 0) ops.push({ op: 'nudge', target: `matrix[${rowIdx}].amount`, amount: -{ small: 0.05, normal: 0.1, big: 0.2 }[mv.size], unit: '' });
    else if (pend) pend.amount = Math.max(0.05, pend.amount - 0.1);
    else return { info: ['There is no movement on that to reduce yet'], ops: [] };
  } else if (pend) pend.amount = Math.max(pend.amount, amt);
  else if (rowIdx >= 0) { const cur = patch.matrix[rowIdx].amount; ops.push(cur < amt ? { op: 'set', target: `matrix[${rowIdx}].amount`, value: amt } : { op: 'nudge', target: `matrix[${rowIdx}].amount`, amount: 0.1, unit: '' }); }
  else {
    // 'modulate' would edit the first matching row, even if gated at zero.
    const gated = patch.matrix.some(r => r.source === src && r.target === target);
    ops.push({ op: gated ? 'addRow' : 'modulate', source: src, target, amount: amt });
  }
  if (mv.div) { if (LFO_DIVS.includes(mv.div)) ops.push({ op: 'set', target: `${src}.sync`, value: 1 }, { op: 'set', target: `${src}.division`, value: mv.div }); else info.push(`${mv.div} is not an LFO rate in this build`); }
  ctx.focus.lfo = src; setFocus(ctx, { kind: 'row', source: src, target });
  return { ops, info };
}

// Note values: "put it to 1/16", "LFO 2 to 1/8 triplets", "delay 1/8 dotted", "decay a 1/16".
function beatsOf(div) { const m = /^(\d+)\/(\d+)([TD])?$/.exec(div); let b = (4 * Number(m[1])) / Number(m[2]); if (m[3] === 'T') b *= 2 / 3; if (m[3] === 'D') b *= 1.5; return b; }
function tempoOps(ctx, lower, mt, div) {
  const patch = ctx.patch; const bpm = ctx.tempo || 120;
  const msOf = () => Math.round(beatsOf(div) * 60000 / bpm * 10) / 10;
  const lfoOps = (l) => { if (!LFO_DIVS.includes(div)) return { ops: [], info: [`${div} is not an LFO rate in this build`] }; ctx.focus.lfo = l; setFocus(ctx, { kind: 'param', id: `${l}.division` }); return { ops: [{ op: 'set', target: `${l}.sync`, value: 1 }, { op: 'set', target: `${l}.division`, value: div }] }; };
  const envOps = (id) => { setFocus(ctx, { kind: 'param', id }); return { ops: [{ op: 'set', target: id, value: msOf() }], info: [`${div} at ${Math.round(bpm)} BPM is ${Math.round(msOf())} ms`] }; };
  const delayOps = () => {
    if (!DELAY_DIVS.includes(div)) return { ops: [], info: [`${div} is not a delay time in this build`] };
    const bus = busTarget(lower);
    const slot = slotOf(ctx, 'delay', bus ?? undefined); setFocus(ctx, { kind: 'fx', type: 'delay', bus: bus ?? undefined, key: 'mix' });
    if (!slot) return { ops: [{ op: 'insert', module: 'delay', bus: bus ?? 'main', position: 'end', with: { sync: 1, divL: div, divR: div } }] };
    return { ops: [{ op: 'set', target: `${slot}.sync`, value: 1 }, { op: 'set', target: `${slot}.divL`, value: div }, { op: 'set', target: `${slot}.divR`, value: div }] };
  };
  if (mt?.kind === 'lfo') return lfoOps(mt.module);
  if (mt?.kind === 'fx' && mt.module === 'delay') return delayOps();
  if (/\b(arp|arpeggiator|arpeggio)\b/.test(lower)) {
    if (!ARP_DIVS.includes(div)) return { ops: [], info: [`${div} is not an arp rate in this build`] };
    setFocus(ctx, { kind: 'param', id: 'arp.division' });
    if (!getPath(patch, 'arp.on')) return { ops: [{ op: 'enable', target: 'arp', with: { division: div } }] };
    return { ops: [{ op: 'set', target: 'arp.division', value: div }] };
  }
  const envTime = /\b(attack|decay|release|hold)\b/.exec(lower);
  if (envTime) return envOps(`${mt?.kind === 'env' ? mt.module : (ctx.focus.env ?? 'env1')}.${envTime[1]}`);
  const actives = activeLfos(ctx);
  if (/\b(rate|speed)\b/.test(lower)) { const l = ctx.focus.lfo ?? actives[0]; if (l) return lfoOps(l); }
  const f = ctx.focus.param;
  if (f?.kind === 'row' && /^lfo\d+$/.test(f.source)) return lfoOps(f.source);
  if (f?.kind === 'param' && /^lfo\d+\./.test(f.id)) return lfoOps(f.id.split('.')[0]);
  if (f?.kind === 'fx' && f.type === 'delay') return delayOps();
  const fEnv = f?.kind === 'param' && /^env[1-4]\.(attack|decay|release|hold)$/.test(f.id) ? f.id : null;
  if (fEnv && actives.length === 0) return envOps(fEnv);
  if (fEnv) {
    const name = ctx.schema.params.find((q) => q.id === fEnv)?.name ?? fEnv;
    return { ask: `${div} for ${name} (${Math.round(msOf())} ms at ${Math.round(bpm)} BPM) or for the ${NICE(actives[0])} rate?`, pending: { template: `{answer} to ${div}` } };
  }
  if (actives.length === 1) return lfoOps(actives[0]);
  return { ask: `${div} for what: an LFO rate, the delay time, or an envelope time?`, pending: { template: `{answer} to ${div}` } };
}

// One clause, without movement.
function parseCore(original, lower, ctx, lex) {
  const schema = ctx.schema; const patch = ctx.patch;
  const text = lower.replace(/\b(please|can you|could you|just|now|a little more of|the|this|that|some)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const size = sizeOf(lower);
  const amount = parseAmount(stripModules(lower));

  // 0. Bare relatives on the last thing touched: "less", "a bit more", "too much", "again", "faster".
  const BARE = /^(more|less|again|further|higher|lower|up|down|too much|too far|back off|not so much|keep going|faster|slower|quicker)(?: (?:than that|of that|of it|please|now))?$/;
  const polite = squash(lower.replace(/\b(please|now|ok|okay|yeah|yes|just|go|so|that's|thats|it's|its|way)\b/g, ' '));
  const bm = BARE.exec(polite) ?? BARE.exec(squash(polite.replace(/\b(even|a bit|a little|a tad|a touch|much|a lot|slightly|little|bit)\b/g, ' ')));
  if (bm) return bareRelative(ctx, bm[1], size);

  // 1. Named moves ("warmer", "make it wider", "a bit tighter").
  const moveName = longestAlias(lower, Object.keys(MOVES));
  const moveOnly = moveName && lower.replace(new RegExp(esc(moveName)), '').replace(/\b(make|it|this|the sound|a bit|a little|slightly|way|much|more|please|sound|get|even|a lot)\b/g, '').trim() === '';
  if (moveOnly) { setFocus(ctx, { kind: 'move', name: moveName }); return { ops: [{ op: 'move', name: moveName, strength: /\b(a bit|a little|slightly)\b/.test(lower) ? 0.5 : (/\b(way|much|a lot)\b/.test(lower) ? 1.5 : 1) }] }; }

  // 2. Warp from another oscillator: "FM from B", "ring mod A with the sub", "sync to B".
  let m = /\b(fm|pd|am|rm|ring mod|ring modulation|phase distortion|frequency modulation|sync)\b(?:\s+(?:osc(?:illator)?\s*)?([abc])\b)?\s*(?:from|with|by|to|using)\s+(?:osc(?:illator)?\s*)?([abc]|sub|noise)\b/i.exec(original);
  if (m) {
    const mode = lex.warpModes.get(m[1].toLowerCase()) ?? m[1].toLowerCase();
    const src = m[3].length === 1 ? `osc${m[3].toUpperCase()}` : m[3].toLowerCase();
    const tgt = m[2] ? `osc${m[2].toUpperCase()}` : (ctx.focus.osc && ctx.focus.osc !== src ? ctx.focus.osc : (src === 'oscA' ? 'oscB' : 'oscA'));
    ctx.focus.osc = tgt;
    const slot = getPath(patch, `${tgt}.warp1.mode`) === 'off' || getPath(patch, `${tgt}.warp1.mode`) === mode ? 'warp1' : 'warp2';
    const ops = [];
    if (getPath(patch, `${tgt}.${slot}.mode`) !== mode) ops.push({ op: 'set', target: `${tgt}.${slot}.mode`, value: mode });
    if (mode !== 'sync' && getPath(patch, `${tgt}.${slot}.source`) !== src) ops.push({ op: 'set', target: `${tgt}.${slot}.source`, value: src });
    const cur = getPath(patch, `${tgt}.${slot}.amount`);
    if (amount && amount.unit === 'percent') ops.push({ op: 'set', target: `${tgt}.${slot}.amount`, value: amount.n / 100 });
    else if (cur > 0) { const def = schema.params.find((q) => q.id === `${tgt}.${slot}.amount`); ops.push(...stepOps(ctx, `${tgt}.${slot}.amount`, def, 1, size, original).ops); }
    else ops.push({ op: 'set', target: `${tgt}.${slot}.amount`, value: 0.3 });
    setFocus(ctx, { kind: 'param', id: `${tgt}.${slot}.amount` });
    return { ops };
  }

  // 3. Routing: "route osc A to filter 2", "send B into filter 1", "A straight out", "route filter 1 to bus 1".
  m = /\b(route|send|put|run)\b.*?\b(to|into|through|straight)\b/.exec(text);
  if (m) {
    const src = oscTarget(original, lower) ?? (/\bsub\b/.test(lower) ? 'sub' : (/\bnoise\b/.test(lower) ? 'noise' : null));
    const fm2 = /\bfilter\s*(1|2|one|two)\b/.exec(lower);
    const dst = fm2 ? `filter${{ 1: 1, 2: 2, one: 1, two: 2 }[fm2[1]]}` : (/\bboth\b/.test(lower) ? 'both' : (/\b(direct|straight|bypass)\b/.test(lower) ? 'direct' : null));
    if (src && dst) { if (src.startsWith('osc')) ctx.focus.osc = src; return { ops: [{ op: 'route', from: src, to: dst }] }; }
    const fSrc = fm2 ? `filter${{ 1: 1, 2: 2, one: 1, two: 2 }[fm2[1]]}` : (/\bfilter\b/.test(lower) ? (ctx.focus.filter ?? firstOnFilter(patch) ?? 'filter1') : null);
    const busDst = busTarget(lower) ?? (/\b(direct|straight|bypass)\b/.test(lower) ? 'direct' : null);
    if (!src && fSrc && busDst) { ctx.focus.filter = fSrc; setFocus(ctx, { kind: 'param', id: `mix.${fSrc}.route` }); return { ops: [{ op: 'set', target: `mix.${fSrc}.route`, value: busDst }] }; }
  }

  // 3b. Macro jobs: assign, clear, rename, ask.
  if (/\bmacro [1-8]\b/.test(lower)) { const mc = macroClause(original, lower, ctx, lex, amount, size); if (mc) return mc; }

  // 4. Explicit modulation: "modulate the cutoff with LFO 1", "lfo 2 to wt pos", "assign env 2 to the cutoff".
  const SRC = '(lfo\\s*\\d+|env(?:elope)?\\s*\\d+|macro\\s*\\d+|velocity|aftertouch|mod ?wheel|pitch ?bend|note)';
  // "modulate LFO 1 rate with envelope 2": the source is the one after with, by, using or from.
  const withSrc = new RegExp(`\\b(?:with|by|using|from)\\s+(?:the\\s+)?${SRC}\\b`).exec(lower);
  m = withSrc ? { 0: withSrc[0], 1: withSrc[1] } : new RegExp(`\\b${SRC}\\b`).exec(lower);
  if (m && /\b(modulat\w*|assign\w*|map\w*|to|on|->|controls?|drives?|moves?|wobbl\w*|sweep\w*)\b/.test(lower)) {
    const source = m[1].replace(/\s+/g, '').replace('envelope', 'env');
    const rest = lower.replace(m[0], ' ');
    const mt0 = moduleTarget(original, rest, ctx, lex);
    const prm = resolveParam(rest, mt0?.module ?? null, mt0?.kind, ctx, lex, true);
    if (prm) {
      const amt = amount && amount.unit === 'percent' ? amount.n / 100 : ({ small: 0.1, normal: 0.25, big: 0.5 }[size]);
      if (/^lfo/.test(source)) ctx.focus.lfo = source;
      setFocus(ctx, { kind: 'row', source, target: prm.id });
      return { ops: [{ op: 'modulate', source, target: prm.id, amount: /\b(negative|inverted|invert)\b/.test(lower) ? -amt : amt }] };
    }
  }

  // 5. Wavetable frame changes: "change the saw to a square", "switch A to a sine", "change the saw wave".
  const frameRe = new RegExp(`\\b(${FRAME_WORDS.map(esc).join('|')})\\b`, 'g');
  const framesFound = [...lower.matchAll(frameRe)].map((x) => x[1].replace('sawtooth', 'saw'));
  if (framesFound.length && /\b(change|swap|switch|turn|make|set|use|load|to a|into a)\b/.test(lower) && !/\b(sub|lfo)\b/.test(lower)) {
    const toM = /\b(?:to|into)\s+(?:a |an )?(sine|triangle|saw|sawtooth|square|pulse|narrow pulse)\b/.exec(lower);
    const dest = toM ? toM[1].replace('sawtooth', 'saw') : null;
    const srcFrame = framesFound.find((f) => f !== dest) ?? null;
    let tgt = oscTarget(original, lower);
    if (!tgt && srcFrame) {
      const holders = ['oscA', 'oscB', 'oscC'].filter((o) => getPath(patch, `${o}.on`) && frameOf(patch, o, lex) === srcFrame);
      if (holders.length === 1) tgt = holders[0]; else if (holders.length > 1) return { ask: `Both ${holders.map(NICE).join(' and ')} are on a ${srcFrame}. Which one?`, pending: { template: `change the ${srcFrame} on {answer} to ${dest ?? 'a square'}` } };
    }
    if (!tgt) tgt = ctx.focus.osc ?? 'oscA';
    ctx.focus.osc = tgt;
    if (!dest) return { ask: `Change the ${srcFrame ?? 'wave'} on ${NICE(tgt)} to what? (sine, triangle, saw, square, pulse, or a wavetable name)`, pending: { template: `change the ${srcFrame ?? 'wave'} on osc ${tgt.slice(-1)} to {answer}` } };
    const opts = lex.frames.get(dest) ?? [];
    if (!opts.length) return { ask: `No wavetable has a ${dest} frame.` };
    const curWt = getPath(patch, `${tgt}.wavetable`);
    const pick = opts.find((o) => o.wavetable === curWt) ?? opts[0];
    ctx.focus.osc = tgt; setFocus(ctx, { kind: 'param', id: `${tgt}.wtPos` });
    const ops = []; if (pick.wavetable !== curWt) ops.push({ op: 'set', target: `${tgt}.wavetable`, value: pick.wavetable });
    ops.push({ op: 'set', target: `${tgt}.wtPos`, value: pick.pos });
    return { ops };
  }
  // The answer to "to what?" on its own: "a square", "square", "to a sine".
  const lone = /^(?:to )?(?:a |an )?(sine|triangle|saw|sawtooth|square|pulse|narrow pulse)(?: wave)?$/.exec(text);
  if (lone && ctx.focus.osc) return parseCore(`change ${ctx.focus.osc} to a ${lone[1]}`, `change osc ${ctx.focus.osc.slice(-1).toLowerCase()} to a ${lone[1]}`, ctx, lex);

  // 5b. Scale quantisation: "quantize to F minor", "key F", "scale minor", "key of C# dorian".
  if (/\b(quantiz\w*|key|root|scale)\b/.test(lower)) {
    const SCALES = {
      'pentatonic minor': 'pentatonic_minor', 'minor pentatonic': 'pentatonic_minor', pentatonic_minor: 'pentatonic_minor',
      'pentatonic major': 'pentatonic_major', 'major pentatonic': 'pentatonic_major', pentatonic_major: 'pentatonic_major',
      chromatic: 'chromatic', major: 'major', minor: 'minor', dorian: 'dorian', phrygian: 'phrygian', lydian: 'lydian', mixolydian: 'mixolydian', blues: 'blues',
    };
    const FLAT_TO_SHARP = { db: 'C#', eb: 'D#', gb: 'F#', ab: 'G#', bb: 'A#' };
    const scaleHit = longestAlias(lower, Object.keys(SCALES));
    const noteM = /\b(?:quantiz\w*(?:\s+to)?|key(?:\s+of|\s+to)?|root(?:\s+to)?|scale(?:\s+to)?)\s+([a-g][#b]?)(?![a-z0-9#])/i.exec(lower)
      ?? (scaleHit ? new RegExp(`\\b([a-g][#b]?)\\s+${esc(scaleHit)}\\b`, 'i').exec(lower) : null);
    const ops = [];
    if (noteM) {
      const k = noteM[1].toLowerCase();
      const note = FLAT_TO_SHARP[k] ?? (noteM[1][0].toUpperCase() + (noteM[1][1] ?? ''));
      ops.push({ op: 'set', target: 'kb.key', value: note });
      setFocus(ctx, { kind: 'param', id: 'kb.key' });
    }
    if (scaleHit) {
      ops.push({ op: 'set', target: 'kb.scale', value: SCALES[scaleHit] });
      setFocus(ctx, { kind: 'param', id: 'kb.scale' });
    }
    if (ops.length) return { ops };
  }

  // 6. Insert / enable and remove / disable.
  const insertVerb = hasAny(lower, INSERT_VERBS); const removeVerb = hasAny(lower, REMOVE_VERBS);
  const mt = moduleTarget(original, lower, ctx, lex);
  const filterTypeAlias = longestAlias(lower, [...lex.filterTypes.keys()]);
  const bus = busTarget(lower);

  if (removeVerb && mt) {
    if (mt.kind === 'fx') { const slot = findSlot(patch, mt.module, bus ?? undefined); return slot ? { ops: [{ op: 'remove', module: mt.module, ...(bus ? { bus } : {}) }] } : { info: [`There is no ${mt.module} in the rack to remove`], ops: [] }; }
    if (['sub', 'noise', 'filter', 'osc', 'arp', 'clip'].includes(mt.kind)) { if (mt.kind === 'osc') ctx.focus.osc = mt.module; return { ops: [{ op: 'disable', target: mt.module }] }; }
  }

  const bareFilterType = !insertVerb && !removeVerb && !mt && !!filterTypeAlias && new RegExp(`^(?:a |an |the )?${esc(filterTypeAlias)}$`, 'i').test(text);
  if ((insertVerb || bareFilterType) && filterTypeAlias && mt?.module !== 'utility' && !(mt?.kind === 'fx' && mt.module === 'filter')) {
    // "add a low-pass filter": reuse a filter that is already that kind, else the first one that is off.
    const type = lex.filterTypes.get(filterTypeAlias); const fam = FAMILY(type);
    const isGeneric = ['lp_12', 'hp_12', 'bp_12'].includes(type);
    const same = ['filter1', 'filter2'].find((f) => getPath(patch, `${f}.on`) && (getPath(patch, `${f}.type`) === type || (isGeneric && FAMILY(getPath(patch, `${f}.type`)) === fam)));
    if (same && !(mt?.kind === 'filter' && mt.explicit && mt.module !== same)) {
      ctx.focus.filter = same; setFocus(ctx, { kind: 'param', id: `${same}.cutoff` });
      const ops = [];
      if (amount && amount.unit === 'hz') ops.push({ op: 'set', target: `${same}.cutoff`, value: amount.n });
      for (const o of ['oscA', 'oscB']) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: same });
      return { ops, info: [`${NICE(same)} is already a ${FAMILY_NAME[fam] ?? type} at ${Math.round(getPath(patch, `${same}.cutoff`))} Hz`] };
    }
    const which = mt?.kind === 'filter' && mt.explicit ? mt.module : (!getPath(patch, 'filter1.on') ? 'filter1' : (!getPath(patch, 'filter2.on') ? 'filter2' : null));
    if (!which) return { ask: `Both filters are already on (Filter 1 is ${getPath(patch, 'filter1.type')} at ${Math.round(getPath(patch, 'filter1.cutoff'))} Hz). Replace one, or change it?` };
    const withv = { type };
    if (amount && amount.unit === 'hz') withv.cutoff = amount.n;
    const ops = [{ op: 'enable', target: which, with: withv }];
    for (const o of ['oscA', 'oscB', 'oscC']) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: which });
    ctx.focus.filter = which; setFocus(ctx, { kind: 'param', id: `${which}.cutoff` });
    const info = which === 'filter2' && getPath(patch, 'filter1.on') && getPath(patch, 'filters.routing') === 'series' ? [`Filter 2 runs after Filter 1 (series)`] : [];
    return { ops, info };
  }
  if (filterTypeAlias && !insertVerb && !removeVerb && mt?.kind !== 'fx' && !amount && !hasAny(lower, UP) && !hasAny(lower, DOWN) && (mt?.kind === 'filter' || hasAny(text, SET_VERBS))) {
    const type = lex.filterTypes.get(filterTypeAlias);
    const which = mt?.kind === 'filter' ? mt.module : (ctx.focus.filter ?? firstOnFilter(patch) ?? 'filter1');
    ctx.focus.filter = which; setFocus(ctx, { kind: 'param', id: `${which}.type` });
    return { ops: [{ op: 'set', target: `${which}.type`, value: type }] };
  }

  const noiseAlias = mt?.kind === 'noise' && !removeVerb ? longestAlias(lower, [...lex.noiseTypes.keys()]) : null;
  if (noiseAlias) {
    const sample = lex.noiseTypes.get(noiseAlias);
    const ops = [];
    if (!getPath(patch, 'noise.on')) ops.push({ op: 'enable', target: 'noise', with: { sample } });
    else ops.push({ op: 'set', target: 'noise.sample', value: sample });
    if (amount && amount.unit === 'percent') ops.push({ op: 'set', target: 'noise.level', value: amount.n / 100 });
    setFocus(ctx, { kind: 'param', id: 'noise.level' });
    return { ops };
  }

  const prevTurnOp = ctx.turn?.ops?.at(-1);
  const inEllipsis = !!(prevTurnOp && (prevTurnOp.op === 'nudge' || prevTurnOp.op === 'set'));
  const isBareFx = mt?.kind === 'fx' && !insertVerb && !removeVerb && !inEllipsis
    && !hasAny(lower, UP) && !hasAny(lower, DOWN) && !hasAny(text, SET_VERBS) && !/\b(to|by)\b/.test(lower)
    && (() => {
      const type = mt.module; const tpl = schema.templates[type];
      let rest = lower;
      const sameAliases = [...lex.tplAliases.entries()].filter(([, t]) => t === type).map(([a]) => a).sort((a, b) => b.length - a.length);
      for (const a of sameAliases) rest = rest.replace(new RegExp(`(^|[^a-z0-9])${esc(a)}(?![a-z0-9])`, 'gi'), ' ');
      for (const [word, implied] of Object.entries(IMPLIED)) if (Object.keys(implied).every((k) => k in tpl.params)) rest = rest.replace(new RegExp(`\\b${esc(word)}\\b`, 'gi'), ' ');
      for (const [k, d] of Object.entries(tpl.params)) {
        if (d.type === 'enum' && k !== 'preFilter') for (const e of d.enum) rest = rest.replace(new RegExp(`\\b${esc(String(e).replace(/_/g, ' '))}\\b|\\b${esc(String(e))}\\b`, 'gi'), ' ');
      }
      rest = rest.replace(/\b(?:on|into|in)\s+(?:the\s+)?(?:main(?:\s+bus)?|bus\s*[12])\b/gi, ' ');
      rest = rest.replace(/\b(a|an|the|some|please|now|just|on|it)\b/gi, ' ');
      return squash(rest) === '';
    })();

  if (mt?.kind === 'fx' && (insertVerb || isBareFx || (!findSlot(patch, mt.module, bus ?? undefined) && !slotOf(ctx, mt.module, bus ?? undefined)))) {
    const type = mt.module; const slot = slotOf(ctx, type, bus ?? undefined);
    const tpl = schema.templates[type]; const withv = {};
    // Mode words and switches inside the clause ("plate reverb", "tube distortion", "multiband compressor", "bitcrush").
    for (const [k, d] of Object.entries(tpl.params)) {
      if (d.type === 'enum' && k !== 'preFilter') { const hit = d.enum.find((e) => new RegExp(`\\b${esc(String(e).replace(/_/g, ' '))}\\b`).test(lower) || new RegExp(`\\b${esc(String(e))}\\b`).test(lower)); if (hit) withv[k] = hit; }
      if (d.type === 'bool' && k !== 'bypass' && (d.aliases ?? []).some((a) => new RegExp(`\\b${esc(a)}\\b`).test(lower))) withv[k] = 1;
    }
    for (const [word, implied] of Object.entries(IMPLIED)) if (new RegExp(`\\b${esc(word)}\\b`).test(lower) && Object.keys(implied).every((k) => k in tpl.params)) Object.assign(withv, implied);
    if (amount && amount.unit === 'percent') withv[type === 'hyper' ? 'dimMix' : 'mix'] = amount.n / 100;
    if (type === 'delay' && amount?.unit === 'division') { if (DELAY_DIVS.includes(amount.div)) Object.assign(withv, { sync: 1, divL: amount.div, divR: amount.div }); else return { ops: [], info: [`${amount.div} is not a delay time in this build`] }; }
    const ak = AMOUNT_KEY[type];
    if (ak) setFocus(ctx, { kind: 'fx', type, bus: bus ?? undefined, ...ak });
    const dirDown = hasAny(lower, DOWN) && !hasAny(lower, UP);
    if (!slot) {
      if (dirDown && !insertVerb) return { info: [`There is no ${tpl.name.toLowerCase()} in the rack`], ops: [] };
      return { ops: [{ op: 'insert', module: type, bus: bus ?? 'main', position: 'end', with: withv }] };
    }
    // Already present: set what the clause names, and "add distortion" or bare "reverb" brings up its main control.
    const cur = (k) => getPath(patch, `${slot}`.replace(/^fx\.(\w+)\[(\d+)\]$/, 'fx.$1.$2') + `.params.${k}`);
    const ops = [];
    if (cur('bypass') === 1) ops.push({ op: 'set', target: `${slot}.bypass`, value: 0 });
    for (const [k, v] of Object.entries(withv)) if (cur(k) !== v) ops.push({ op: 'set', target: `${slot}.${k}`, value: v });
    if (ak && !(ak.key in withv) && (insertVerb || (isBareFx && (ops.length === 0 || cur(ak.key) === 0)))) {
      const def = defOf(schema, `${slot}.${ak.key}`, patch, ctx);
      if (def) ops.push(...(stepOps(ctx, `${slot}.${ak.key}`, def, ak.invert ? -1 : 1, size, original).ops ?? []));
    }
    if (ops.length) return { ops };
    if (insertVerb || isBareFx) return { ops: [], info: [`${tpl.name} is already in the rack`] };
  }

  const isBareFilterWord = mt?.kind === 'filter' && !mt.explicit && !insertVerb && !removeVerb && !inEllipsis && /^(?:a |an |the )?filter$/i.test(text);
  if ((insertVerb || isBareFilterWord) && mt && ['sub', 'noise', 'filter', 'osc', 'arp', 'clip'].includes(mt.kind) && !(mt.kind === 'arp' && amount?.unit === 'division') && !resolveParam(lower.replace(/\b(sub|noise|filter|osc|arp|arpeggiator|arpeggio|clip)\b/g, ''), mt.module, mt.kind, ctx, lex)) {
    if (mt.kind === 'osc') ctx.focus.osc = mt.module;
    if (mt.kind === 'filter') {
      ctx.focus.filter = mt.module;
      if (!mt.explicit) {
        if (firstOnFilter(patch) && isBareFilterWord) {
          const f = firstOnFilter(patch);
          return { ask: `${NICE(f)} is already on (${String(getPath(patch, `${f}.type`)).replace(/_/g, ' ')} at ${Math.round(getPath(patch, `${f}.cutoff`))} Hz). Open or close its cutoff, change its type, or turn on Filter 2?`, pending: { template: `${f.replace('filter', 'filter ')} {answer}` } };
        }
        const which = !getPath(patch, 'filter1.on') ? 'filter1' : (!getPath(patch, 'filter2.on') ? 'filter2' : null);
        if (!which) return { ask: `Both filters are already on (Filter 1 is ${getPath(patch, 'filter1.type')} at ${Math.round(getPath(patch, 'filter1.cutoff'))} Hz). Replace one, or change it?` };
        ctx.focus.filter = which; setFocus(ctx, { kind: 'param', id: `${which}.cutoff` });
        const ops = [{ op: 'enable', target: which }];
        for (const o of ['oscA', 'oscB', 'oscC']) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') ops.push({ op: 'route', from: o, to: which });
        return { ops };
      }
    }
    return { ops: [{ op: 'enable', target: mt.module }] };
  }

  // 6b. Note values.
  if (amount?.unit === 'division') return tempoOps(ctx, lower, mt, amount.div);

  // 7. General parameter set or nudge.
  let module = mt?.module ?? null; let kind = mt?.kind ?? null;
  let prm = null;
  if (kind === 'fx') {
    const slot = slotOf(ctx, module, bus ?? undefined); const aliases = lex.tplParamAliases.get(module);
    const a = longestAlias(lower, [...aliases.keys()]);
    const ak = AMOUNT_KEY[module];
    const key = a ? aliases.get(a) : ak?.key;
    if (key && slot) { prm = { id: `${slot}.${key}`, alias: a ?? key, invert: !a && !!ak?.invert }; setFocus(ctx, { kind: 'fx', type: module, bus: bus ?? undefined, key, invert: prm.invert }); }
  } else {
    prm = resolveParam(lower, module, kind, ctx, lex);
    if (prm && kind === 'lfo' && !/^lfo/.test(prm.id)) prm = null;
    if (!prm && kind === 'lfo') {
      for (const prop of ['mode', 'shape']) {
        const d = schema.params.find((q) => q.id === `${module}.${prop}`);
        if (d?.enum?.some((e) => new RegExp(`\\b${esc(String(e).replace(/_/g, ' '))}\\b`).test(lower))) { prm = { id: d.id, alias: prop }; break; }
      }
    }
    // "drive" with no module means the distortion module, inserting one if absent.
    if ((!prm || (prm.alias === 'drive' && !module)) && /\bdrive\b/.test(lower) && !module) {
      const slot = slotOf(ctx, 'distortion');
      if (!slot) { const d = amount && amount.unit === 'percent' ? amount.n / 100 : 0.35; setFocus(ctx, { kind: 'fx', type: 'distortion', key: 'drive' }); return { ops: [{ op: 'insert', module: 'distortion', bus: 'main', position: 'end', with: { mode: 'tube', drive: d } }] }; }
      prm = { id: `${slot}.drive`, alias: 'drive' };
    }
    // A rack parameter named on its own: "more ratio", "feedback up", "pre delay to 30 ms".
    if (!prm) {
      for (const [type, aliases] of lex.tplParamAliases) {
        if (schema.templates[type].kind === 'matrix') continue;
        const slot = slotOf(ctx, type); if (!slot) continue;
        const a = longestAlias(lower, [...aliases.keys()].filter((x) => x.length > 2 && !['mix', 'amount', 'type', 'mode', 'wet', 'bypass'].includes(x)));
        if (a) { prm = { id: `${slot}.${aliases.get(a)}`, alias: a }; break; }
      }
    }
    // "turn it up", "make that longer": the last thing touched.
    if (!prm && /\b(it|that|this)\b/.test(lower) && (hasAny(lower, UP) || hasAny(lower, DOWN) || amount?.unit === 'times')) { const f = focusTarget(ctx); if (f?.id) prm = { id: f.id, alias: 'it', invert: f.invert }; else if (f?.move) return bareRelative(ctx, hasAny(lower, DOWN) ? 'less' : 'more', size); }
  }
  if (!prm) return { ops: [] };

  let id = prm.id;
  if (/^filter[12]\.on$/.test(id) && !insertVerb && !removeVerb && /\b(open|opened|close|closed|brighter|darker|up|down|more|less|higher|lower)\b/.test(lower)) id = id.replace('.on', '.cutoff');
  if (/^(sub|noise|osc[ABC])\.on$/.test(id) && !insertVerb && !removeVerb && /\b(up|down|more|less|louder|quieter|higher|lower|boost|cut|raise|reduce)\b/.test(lower)) id = id.replace('.on', '.level');
  let def = defOf(schema, id, patch, ctx);
  if (!def) return { ops: [] };
  if (amount?.unit === 'octaves' && /\.semi$/.test(id)) { id = id.replace(/\.semi$/, '.oct'); def = defOf(schema, id, patch, ctx); } // "B down an octave" moves the octave control
  if (def.module?.startsWith('osc')) ctx.focus.osc = def.module; if (def.module?.startsWith('filter')) ctx.focus.filter = def.module; if (def.module?.startsWith('env')) ctx.focus.env = def.module; if (def.module?.startsWith('lfo')) ctx.focus.lfo = def.module;
  if (!/^fx\./.test(id)) setFocus(ctx, { kind: 'param', id });

  const up = hasAny(lower, UP); const down = hasAny(lower, DOWN);
  let dir = up && !down ? 1 : (down && !up ? -1 : (up && down ? (lower.lastIndexOf(down) > lower.lastIndexOf(up) ? -1 : 1) : 0));
  if (/\.rate$/.test(id) && /\b(faster|quicker|fast|slower|slow)\b/.test(lower)) dir = /\b(faster|quicker|fast)\b/.test(lower) ? 1 : -1; // speed words run the other way on rates
  if (prm.invert) dir = -dir;
  const setVerb = hasAny(text, SET_VERBS) || /\bto\b/.test(lower);

  // Pitch words with no explicit oscillator apply to every oscillator that is on.
  const pitchParam = /^osc[ABC]\.(semi|oct|fine|coarse)$/.test(id) && !module;
  const targets = pitchParam ? ['oscA', 'oscB', 'oscC'].filter((o) => getPath(patch, `${o}.on`)).map((o) => `${o}.${id.split('.').at(-1)}`) : [id];

  // Pan by side: "hard right", "a bit left", "centre", "30 percent left".
  const side = /\.pan$/.test(id) ? /\b(left|right)\b|\b(cent(?:er|re)d?|middle)\b/.exec(lower) : null;
  if (side) {
    const mag = side[2] ? 0 : (amount?.unit === 'percent' ? Math.min(100, Math.abs(amount.n)) / 100 : (/\b(hard|fully|all the way|completely)\b/.test(lower) ? 1 : (size === 'small' ? 0.25 : 0.5)));
    return { ops: targets.map((t) => ({ op: 'set', target: t, value: side[1] === 'left' ? -mag : mag })) };
  }
  const toPercent = amount?.unit === 'percent' && /\bto [+-]?\d+(?:\.\d+)?\s*(?:%|percent)/.test(lower); // "up to 30 percent" is a setting
  if (amount && (amount.unit === 'times' || amount.unit === 'share' || (amount.unit === 'percent' && dir !== 0 && !toPercent))) return relativeOps(ctx, id, def, amount, dir, original, targets);
  if (amount?.unit === 'extreme') {
    const val = amount.which === 'mid' ? (def.min + def.max) / 2 : amount.which === 'zero' ? (def.min <= 0 && def.max >= 0 ? 0 : def.min) : amount.which === 'min' ? def.min : (dir < 0 ? def.min : def.max);
    const v = def.type === 'enum' || def.type === 'catalog' ? null : (def.type === 'int' ? Math.round(val) : val);
    if (v == null) return { ops: [] };
    return { ops: targets.map((t) => ({ op: 'set', target: t, value: v })) };
  }
  if (amount && amount.explicit && (dir === 0 || toPercent) && (setVerb || !amount.signed)) {
    if (amount.unit === 'percent' && def.unit == null && def.min >= -1 && def.max <= 1) return { ops: targets.map((t) => ({ op: 'set', target: t, value: amount.n / 100 })) };
    if (amount.unit === '' || amount.unit === def.unit || (amount.unit === 'voices' && def.unit === 'voices')) return { ops: targets.map((t) => ({ op: 'set', target: t, value: amount.n })) };
    return { ops: targets.map((t) => ({ op: 'nudge', target: t, amount: amount.n, unit: amount.unit })) };
  }
  if (amount && amount.explicit && dir !== 0) {
    const n = Math.abs(amount.n) * dir;
    const op = (t) => ({ op: 'nudge', target: t, amount: n, unit: amount.unit === '' ? (def.unit ?? '') : amount.unit });
    ctx.focus.lastStep = op(targets[0]);
    return { ops: targets.map(op) };
  }
  if (dir !== 0) {
    if (def.type === 'bool') return { ops: targets.map((t) => ({ op: 'set', target: t, value: dir > 0 ? 1 : 0 })) };
    if (targets.length > 1) { const r = stepOps(ctx, targets[0], def, dir, size, original); if (r.ask) return r; return { ops: targets.map((t) => ({ ...r.ops[0], target: t })) }; }
    return stepOps(ctx, id, def, dir, size, original);
  }
  // Enum or catalog value named in the clause: "filter type ladder", "lfo shape square", "sub shape saw".
  if (def.type === 'enum') {
    let best = null;
    for (const e of def.enum) {
      for (const form of [String(e).replace(/_/g, ' '), String(e)]) {
        if (new RegExp(`(^|[^a-z0-9])${esc(form)}(?![a-z0-9#])`, 'i').test(lower) && (!best || form.length > best.len)) best = { val: e, len: form.length };
      }
    }
    if (best) return { ops: [{ op: 'set', target: id, value: best.val }] };
  }
  if (def.type === 'catalog') {
    const cat = schema.catalogs[def.catalog];
    let best = null;
    for (const c of cat) {
      const a = longestAlias(lower, [c.id.replace(/_/g, ' '), ...(c.aliases ?? [])]);
      if (a && (!best || a.length > best.len)) best = { id: c.id, len: a.length };
    }
    if (best) return { ops: [{ op: 'set', target: id, value: best.id }] };
  }
  if (def.type === 'bool' && insertVerb) return { ops: [{ op: 'set', target: id, value: 1 }] };
  if (def.type === 'bool' && removeVerb) return { ops: [{ op: 'set', target: id, value: 0 }] };
  if ((def.type === 'float' || def.type === 'int') && insertVerb && !removeVerb) return stepOps(ctx, id, def, 1, size, original);
  return { ops: [], paramOnly: id };
}

// Macro sentences. Returns null when the clause is not a macro job ("set macro 1 to 50 percent" sets its value).
const MACRO_DOWN = /\b(close[sd]?|lower[s]?|darken[s]?|reduce[s]?|cut[s]?|turns? down|narrow[s]?|shorten[s]?|negative|inverted|invert(?:s|ed)?)\b/;
const DJ_CENTRE = 20 * Math.sqrt(1000); // the DJ filter passes the sound unchanged here
function macroClause(original, lower, ctx, lex, amount, size) {
  const n = /\bmacro ([1-8])\b/.exec(lower)[1]; const macro = `macro${n}`;
  const M = `macro ${n}`;
  if (/^(?:what(?:'s| is| does)?|tell me what)\b/.test(lower) || /\bwhat(?:'s| is) on macro\b/.test(lower)) return { ops: [], info: [describeMacro(ctx.schema, ctx.patch, macro)], handled: true };
  if (new RegExp(`\\b(?:clear|unassign|unmap|empty|reset)\\s+(?:the\\s+)?${M}\\b`).test(lower) || new RegExp(`\\b${M}\\s+(?:controls?|moves?|does|drives?|to)\\s+nothing\\b`).test(lower)) return { ops: [{ op: 'clearMacro', macro }] };
  const named = new RegExp(`\\b(?:call|name|rename|label)\\s+${M}\\s+(?:to\\s+|as\\s+)?["']?(.+?)["']?$`, 'i').exec(original) ?? new RegExp(`\\b${M}\\s+is\\s+called\\s+["']?(.+?)["']?$`, 'i').exec(original);
  if (named) return { ops: [{ op: 'nameMacro', macro, name: named[1] }] };
  const VERB = '(?:to|onto|on|controls?|moves?|drives?|runs?|handles?|does|opens?|closes?|lowers?|raises?|darkens?|brightens?|reduces?|cuts?|turns? (?:up|down))';
  let m = new RegExp(`^(?:(?:map|assign|route|put|send|link|connect|make)\\s+)?${M}\\s+(?:as well\\s+)?(${VERB})\\s+(.+)$`).exec(lower);
  let phrase = m ? m[2] : null; const verb = m ? m[1] : '';
  if (!phrase) { m = new RegExp(`^(?:map|assign|route|put|give|send|link|connect)\\s+(.+?)\\s+(?:on|to|onto)\\s+${M}(?:\\s+(.*))?$`).exec(lower); if (m) phrase = `${m[1]} ${m[2] ?? ''}`; }
  if (!phrase) { m = new RegExp(`^(.+?)\\s+(?:on|to|onto)\\s+${M}(?:\\s+(.*))?$`).exec(lower); if (m && /\bwobble\b/.test(m[1])) phrase = `${m[1]} ${m[2] ?? ''}`; }
  if (!phrase) return null;
  const also = /\bas well\b|\btoo\b/.test(lower);
  let amt = amount?.unit === 'percent' ? amount.n / 100 : (amount?.unit === 'extreme' && amount.which === 'end' ? 1 : ({ small: 0.15, normal: 0.5, big: 0.8 }[size] ?? 0.5));
  const target = squash(phrase.replace(/\bby\s+[+-]?\d+(?:\.\d+)?\s*(?:percent|%)/g, ' ').replace(/[+-]?\d+(?:\.\d+)?\s*(?:percent|%)/g, ' ')
    .replace(/\b(fully|all the way|completely|a little bit|a little|a bit|a tiny bit|a touch|slightly|a lot|lots|heavily|as well|too|the|please)\b/g, ' '));
  if (!target || /^[+-]?\d/.test(target)) return null; // "macro 1 to 50 percent" is its value
  if (MACRO_DOWN.test(verb) || MACRO_DOWN.test(target)) amt = -Math.abs(amt);
  const job = macroTarget(target, ctx, lex);
  if (!job) return null;
  if (job.refuse) return { ops: [], info: [job.refuse], handled: true };
  const rows = job.rows.map((r) => ({ ...r, amount: r.amount ?? (r.source ? Math.abs(amt) : amt) }));
  return { ops: [...job.prelude, { op: 'macro', macro, rows, also, label: job.label }], info: job.info };
}

// The cutoff or resonance a macro sentence means: a voice filter that is on, else the rack's filter module, else
// Filter 1 switched on as a DJ filter at its centre (it passes the sound unchanged until the macro moves it).
function macroFilterParam(ctx, which) {
  const patch = ctx.patch;
  const on = ['filter1', 'filter2'].find((f) => getPath(patch, `${f}.on`));
  if (on) return { id: `${on}.${which}`, prelude: [], info: [] };
  const fx = slotOf(ctx, 'filter');
  if (fx) return { id: `${fx}.${which}`, prelude: [], info: [] };
  const prelude = [{ op: 'enable', target: 'filter1', with: { type: 'dj_mixer', cutoff: DJ_CENTRE } }];
  for (const o of OSC_IDS) if (getPath(patch, `${o}.on`) && getPath(patch, `${o}.route`) === 'direct') prelude.push({ op: 'route', from: o, to: 'filter1' });
  return { id: `filter1.${which}`, prelude, info: ['Filter 1 switched on as a DJ filter at its centre, which passes the sound unchanged until the macro moves it'] };
}
const OSC_IDS = ['oscA', 'oscB', 'oscC'];
const FILTER_CUTOFFS = /^(?:filter[12]\.cutoff|fx\.(?:main|bus1|bus2)\[\d+\]\.cutoff)$/;

function macroTarget(phrase, ctx, lex) {
  const patch = ctx.patch; const schema = ctx.schema;
  // Wobble: the LFO already on a filter cutoff (LFO 1 when none is), its rate or how far it moves that cutoff.
  const wob = /\bwobble\s*(rate|speed|depth|amount)?\b/.exec(phrase);
  if (wob) {
    const onCutoff = patch.matrix.find((r) => /^lfo([1-9]|10)$/.test(r.source) && FILTER_CUTOFFS.test(r.target) && (r.target.startsWith('fx.') ? /\.cutoff$/.test(r.target) && lookup(schema, r.target, patch).slot?.type === 'filter' : true));
    const lfo = onCutoff?.source ?? 'lfo1';
    if (wob[1] === 'rate' || wob[1] === 'speed') {
      const prelude = []; const info = [];
      if (getPath(patch, `${lfo}.sync`)) {
        const div = getPath(patch, `${lfo}.division`); const bpm = ctx.tempo || 120;
        const hz = Math.round((bpm / 60 / beatsOf(div)) * 1000) / 1000;
        prelude.push({ op: 'set', target: `${lfo}.sync`, value: 0 }, { op: 'set', target: `${lfo}.rate`, value: hz });
        info.push(`${NICE(lfo)} now runs free at ${hz} Hz, the speed of ${div} at ${Math.round(bpm)} BPM, so the macro can change its rate`);
      }
      return { prelude, info, label: 'Wobble Rate', rows: [{ target: `${lfo}.rate` }] };
    }
    const f = onCutoff ? { id: onCutoff.target, prelude: [], info: [] } : macroFilterParam(ctx, 'cutoff');
    return { prelude: f.prelude, info: f.info, label: 'Wobble', rows: [{ source: lfo, target: f.id }] };
  }
  // A rack module: "reverb mix", "distortion drive", "delay", "drive".
  let mt = moduleTarget(phrase, phrase, ctx, lex);
  if (!mt && /\bdrive\b/.test(phrase)) mt = { module: 'distortion', kind: 'fx' };
  if (mt?.kind === 'fx' && mt.module !== 'filter') {
    const type = mt.module; const tpl = schema.templates[type];
    const a = longestAlias(phrase, [...lex.tplParamAliases.get(type).keys()]);
    const key = a ? lex.tplParamAliases.get(type).get(a) : (AMOUNT_KEY[type]?.key ?? null);
    if (!key) return { refuse: `${tpl.name} has no single amount a macro could turn; name one of its controls`, prelude: [], rows: [] };
    const label = `${tpl.name} ${key[0].toUpperCase()}${key.slice(1)}`;
    // A module whose wet amount is 0 is silent; the macro brings it in when it turns another of its controls.
    const wet = 'mix' in tpl.params ? ['mix'] : type === 'hyper' ? ['hyperMix', 'dimMix'] : [];
    const bringIn = (slotRef, params) => (wet.length && !wet.includes(key) && wet.every((k) => Number(params[k]) === 0) ? [{ target: `${slotRef}.${wet.at(-1)}`, amount: 1 }] : []);
    const slot = slotOf(ctx, type);
    if (slot) {
      const m = /^fx\.(main|bus1|bus2)\[(\d+)\]$/.exec(slot);
      const pending = (ctx.turn?.ops ?? []).find((o) => o.op === 'insert' && o.module === type);
      const params = m ? patch.fx[m[1]][Number(m[2])].params : { ...Object.fromEntries(Object.entries(tpl.params).map(([k, d]) => [k, d.def])), ...(pending?.with ?? {}) };
      return { prelude: [], info: [], label, rows: [{ target: `${slot}.${key}` }, ...bringIn(slot, params)] };
    }
    const withv = Object.fromEntries(wet.map((k) => [k, 0]));
    const rows = [{ target: `fx.main[${type}].${key}` }, ...bringIn(`fx.main[${type}]`, withv)];
    const info = wet.length ? [`The ${tpl.name.toLowerCase()} starts at ${wet.join(' and ')} 0, so it changes nothing until the macro turns up`] : [];
    return { prelude: [{ op: 'insert', module: type, bus: 'main', position: 'end', with: withv }], info, label, rows };
  }
  const explicitFilter = /\bfilter\s*[12]\b/.test(phrase);
  if (!explicitFilter && /\b(cutoff|filter|frequency|freq|brightness)\b/.test(phrase) && !/\b(type|mode|drive|mix)\b/.test(phrase)) { const f = macroFilterParam(ctx, 'cutoff'); return { prelude: f.prelude, info: f.info, label: 'Cutoff', rows: [{ target: f.id }] }; }
  if (!explicitFilter && /\b(resonance|res|q)\b/.test(phrase)) { const f = macroFilterParam(ctx, 'res'); return { prelude: f.prelude, info: f.info, label: 'Resonance', rows: [{ target: f.id }] }; }
  if (mt?.kind === 'fx' && mt.module === 'filter') {
    const slot = findSlot(patch, 'filter'); const a = longestAlias(phrase, [...lex.tplParamAliases.get('filter').keys()]);
    if (slot && a) return { prelude: [], info: [], rows: [{ target: `${slot}.${lex.tplParamAliases.get('filter').get(a)}` }] };
  }
  const prm = resolveParam(phrase, mt?.module ?? null, mt?.kind, ctx, lex);
  if (!prm) return null;
  return { prelude: [], info: [], rows: [{ target: prm.id }] };
}

// "by N percent", "double", "halve", "up by half": an amount relative to the value now. The kind of parameter
// (validate.mjs relativeKind) decides whether it scales, moves in hundredths, or needs a question.
const RELATIVE_PHRASE = /\b(?:by\s+)?[+-]?\d+(?:\.\d+)?\s*(?:%|percent)|\b\d+(?:\.\d+)?\s+times(?:\s+as)?\b|\bby\s+(?:half|third|quarter)\s+share\b/i;
const UNIT_WORD = { db: 'dB' };
function relativeOps(ctx, id, def, amount, dir, clause, targets) {
  const L = (i) => lookup(ctx.schema, i, ctx.patch);
  const synced = /^(lfo\d+)\.rate$/.exec(id);
  if (synced && getPath(ctx.patch, `${synced[1]}.sync`)) { id = `${synced[1]}.division`; def = defOf(ctx.schema, id, ctx.patch, ctx); }
  const name = L(id).def?.name ?? id;
  const kind = relativeKind(def);
  if (kind === 'switch') return { ask: `${name} is a switch. On or off?` };
  if (kind === 'choice') {
    if (/\.(division|divL|divR)$/.test(id)) return { ask: `${name} moves in note values and is at ${L(id).read?.()}. One step faster, one step slower, or which note value?` };
    const vals = def.builtValues ?? def.enum;
    return { ask: `${name} is a choice${vals?.length <= 8 ? ` (${vals.map((v) => String(v).replace(/_/g, ' ')).join(', ')})` : ''}. Which one?` };
  }
  if (kind === 'additive') {
    if (def.unit === 'semitones' && amount.word === 'third' && dir) return { ops: targets.map((t) => ({ op: 'nudge', target: t, amount: 4 * dir, unit: 'semitones' })) }; // the interval, as "up a third"
    const u = UNIT_WORD[def.unit] ?? def.unit;
    return { ask: `${name} is in ${u}. ${dir > 0 ? 'Up' : dir < 0 ? 'Down' : 'Up or down, and'} by how many ${u}?`, pending: { template: clause.replace(RELATIVE_PHRASE, dir ? 'by {answer}' : '{answer}') } };
  }
  let op;
  if (amount.unit === 'percent') op = { op: 'nudge', amount: dir * Math.abs(amount.n), unit: 'by percent' };
  else if (amount.unit === 'times') op = { op: 'nudge', amount: dir < 0 ? 1 / amount.n : amount.n, unit: 'x' }; // "twice as short" halves
  else if (!dir) return { ask: `Up or down by ${amount.word === 'half' ? 'half' : `a ${amount.word}`}?` };
  else op = { op: 'nudge', amount: 1 + dir * amount.n, unit: 'x' };
  return { ops: targets.map((t) => ({ ...op, target: t })) };
}

function bareRelative(ctx, word, size) {
  const t = focusTarget(ctx);
  const down = /^(less|lower|down|too much|too far|back off|not so much)$/.test(word);
  if (/^(faster|slower|quicker)$/.test(word)) {
    const l = ctx.focus.lfo; if (!l) return { ask: `${word === 'slower' ? 'Slower' : 'Faster'} what: an LFO, or the delay?`, pending: { template: `${word} {answer}` } };
    const id = `${l}.division`; return getPath(ctx.patch, `${l}.sync`) ? stepOps(ctx, id, { type: 'enum' }, word === 'slower' ? -1 : 1, size, word) : stepOps(ctx, `${l}.rate`, ctx.schema.params.find((q) => q.id === `${l}.rate`), word === 'slower' ? -1 : 1, size, word);
  }
  if (!t) return { ask: `${down ? 'Less' : 'More'} of what?`, pending: { template: `${word} {answer}` } };
  if (t.move) {
    if (!down) return { ops: [{ op: 'move', name: t.move, strength: size === 'small' ? 0.5 : size === 'big' ? 1.5 : 1 }] };
    const opp = { warmer: 'brighter', brighter: 'warmer', darker: 'brighter', louder: 'quieter', quieter: 'louder' }[t.move];
    if (opp) return { ops: [{ op: 'move', name: opp, strength: 0.5 }] };
    return { ask: `Undo "${t.move}", or something else?` };
  }
  const last = ctx.focus.lastStep;
  if (/^(too much|too far|back off|not so much)$/.test(word) && last && last.target === t.id) {
    const op = last.unit === 'x' ? { op: 'nudge', target: t.id, amount: Math.round(1000 / Math.sqrt(last.amount)) / 1000, unit: 'x' } : { op: 'nudge', target: t.id, amount: -last.amount / 2, unit: last.unit };
    return { ops: [op] };
  }
  if (/^(again|keep going|further)$/.test(word) && last && last.target === t.id) return { ops: [{ ...last }] };
  const def = t.row ? { ...ctx.schema.templates.matrixRow.params.amount } : defOf(ctx.schema, t.id, ctx.patch, ctx);
  if (!def) return { ask: `${down ? 'Less' : 'More'} of what?`, pending: { template: `${word} {answer}` } };
  let dir = down ? -1 : 1; if (t.invert) dir = -dir;
  return stepOps(ctx, t.id, def, dir, size, word);
}

function defOf(schema, id, patch, ctx) {
  const m = /^fx\.(main|bus1|bus2)\[(\d+|[a-z_]+)\]\.(.+)$/.exec(id);
  if (m) {
    const slot = /^\d+$/.test(m[2]) ? patch.fx[m[1]][Number(m[2])] : { type: m[2] };
    const d = slot && schema.templates[slot.type]?.params[m[3]]; return d ? { ...d, id, module: `fx.${m[1]}[${m[2]}]` } : null;
  }
  return schema.params.find((q) => q.id === id) ?? null;
}
function frameOf(patch, osc, lex) {
  const wt = getPath(patch, `${osc}.wavetable`); const pos = getPath(patch, `${osc}.wtPos`);
  let best = null;
  for (const [f, list] of lex.frames) for (const o of list) if (o.wavetable === wt) { const d = Math.abs(o.pos - pos); if (!best || d < best.d) best = { f, d }; }
  return best && best.d < 0.12 ? best.f : null;
}
