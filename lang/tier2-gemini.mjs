// Tier 2 Gemini HTTP transport adapter (ADR 0003).
// Prompt building and dynamic response schemas live in ./tier2-prompt.mjs; this file owns
// only the Gemini generateContent HTTP call and response parsing.
// The key comes from opts.key or process.env.GEMINI_API_KEY only; never logged or printed.

import { buildPrompt, normalizeModelOps, opsSchema, patchDigest, schemaDigest } from './tier2-prompt.mjs';

export { buildPrompt, opsSchema, patchDigest, schemaDigest };

function readEnv(name) {
  return typeof process !== 'undefined' && process.env ? process.env[name] : undefined;
}

const DEFAULT_MODEL = readEnv('EVO_GEMINI_MODEL') || 'gemini-3.8-flash';

export async function askModel(sentence, ctx, opts = {}) {
  const key = opts.key !== undefined ? opts.key : readEnv('GEMINI_API_KEY');
  if (!key) return { error: 'GEMINI_API_KEY is not set' };

  const fetchFn = opts.fetch ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') return { error: 'fetch is not available' };

  const model = opts.model || DEFAULT_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const schemaOpts = { maxStage: ctx?.maxStage ?? 3, onlyBuilt: !ctx?.allowUnbuilt };
  const prompt = buildPrompt(sentence, ctx);
  const responseSchema = opsSchema(ctx?.schema, schemaOpts);
  const temperature = opts.temperature ?? 0.2;

  const attempts = [
    { responseMimeType: 'application/json', responseJsonSchema: responseSchema },
    { responseMimeType: 'application/json', responseSchema },
  ];

  let lastErr = null;
  for (const generationConfig of attempts) {
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { ...generationConfig, temperature },
    };
    let resp;
    try {
      resp = await fetchFn(endpoint, {
        method: 'POST',
        signal: ctx.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
      });
    } catch (e) {
      return { error: `network: ${e?.message ?? String(e)}` };
    }

    const text = await resp.text();
    if (!resp.ok) {
      lastErr = `HTTP ${resp.status}: ${text.slice(0, 300)}`;
      if (resp.status === 400) continue;
      return { error: lastErr };
    }

    let data;
    try { data = JSON.parse(text); } catch { return { error: 'non-JSON response body' }; }

    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return { error: 'model returned non-JSON text', raw }; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'model returned invalid JSON object', raw };
    }
    if (parsed.ops != null && !Array.isArray(parsed.ops)) {
      return { error: 'model returned non-array ops', raw };
    }

    const ops = normalizeModelOps(parsed.ops ?? []);
    return {
      ops,
      say: typeof parsed.say === 'string' ? parsed.say : '',
      ask: parsed.ask || null,
      ramp_ms: parsed.ramp_ms,
      model: data.modelVersion ?? model,
      config: Object.keys(generationConfig)[1],
      usage: data.usageMetadata,
    };
  }
  return { error: lastErr ?? 'no attempt succeeded' };
}

// Adapter factory satisfying the session Tier 2 port: (sentence, ctx) => Promise<{ ops, say, ask, error }>.
export function createGeminiAdapter(opts = {}) {
  return (sentence, ctx) => askModel(sentence, ctx, opts);
}
