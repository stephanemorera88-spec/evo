# Isolate Tier 2 Model Behind a Port and Advertise Built Capabilities Only

Tier 1 grammar handles direct parameter sentences offline, with no network call, while open-ended producer requests fall back to a language model (Tier 2). We put Tier 2 behind an injected adapter port on `lang/session.mjs` and restrict its schema digest to `implemented` parameters, built enum/catalog values, built rack modules, and built modulation sources. Tests exercise the full session pipeline with an in-memory adapter, while production plugs in the Gemini HTTP adapter (or a future local model adapter) without touching session logic.

## Consequences

- The model stops proposing unbuilt Stage 2/3 parameters that the validator immediately rejects.
- Every model-generated operation still crosses the exact same `validateAndResolve` seam as Tier 1 grammar.
