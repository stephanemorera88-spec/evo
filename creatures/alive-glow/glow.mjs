import { clamp, clamp01, easeRate, finite } from "../../web/glass-creature-core.mjs";

// Fixed shape of the bloom. Only the intensity follows the sound (creatures/alive-glow/TRAITS.md).
const BLOOM = Object.freeze({ luminanceThreshold: 0.5, luminanceSmoothing: 0.3, radius: 0.8 });

function glowTarget(signals) {
  const loud = clamp01(finite(signals.level, 0) * 4);
  const awake = clamp01(finite(signals.awake, 0));
  const mud = clamp01(finite(signals.mud, 0));
  return (0.45 + 0.75 * loud) * (0.55 + 0.45 * awake) * (1 - 0.6 * mud);
}

function isRealWebGL2(gl) {
  return typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
}

// Wraps a WebGL2 creature so the light of its frame spills into the dark around it. The wrapped
// creature draws exactly as it would alone. Until the effects bundle has loaded, and where there is
// no real WebGL2 (Node with a stub canvas, or a 2D creature), it draws alone.
export function withGlow(createInner) {
  return function createCreature(canvas, env) {
    const inner = createInner(canvas, env);
    const gl = canvas.getContext("webgl2");
    let bloom = null;
    let glowIntensity = null;
    let disposed = false;

    if (isRealWebGL2(gl)) {
      import("./effects.bundle.js")
        .then(({ createBloom }) => {
          if (!disposed) bloom = createBloom(gl, canvas, BLOOM);
        })
        .catch((err) => {
          // Without the bundle the creature still draws, as plain alive. Say why once.
          console.warn("alive-glow: the effects bundle did not load, drawing without the glow", err);
        });
    }

    return {
      draw(signals) {
        if (disposed) return;
        const dt = clamp(finite(signals.dt, 0), 0, 0.1);
        const target = glowTarget(signals);
        if (glowIntensity === null) {
          glowIntensity = target;
        } else if (dt > 0) {
          glowIntensity += (target - glowIntensity) * easeRate(target > glowIntensity ? 0.3 : 0.04, dt * 60);
        }
        if (bloom) bloom.render(() => inner.draw(signals), glowIntensity);
        else inner.draw(signals);
      },
      zoneAt: typeof inner.zoneAt === "function" ? (x, y) => inner.zoneAt(x, y) : undefined,
      dispose() {
        if (disposed) return;
        disposed = true;
        if (bloom) bloom.dispose();
        inner.dispose();
      },
    };
  };
}
