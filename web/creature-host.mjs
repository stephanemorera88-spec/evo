import { screenZoneAt } from "./zones.mjs";

export const MAX_RENDER_PIXELS = 2_200_000;

export function capRenderSize(width, height, maxPixels = MAX_RENDER_PIXELS) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (!(maxPixels > 0) || w * h <= maxPixels) return { width: w, height: h };
  const scale = Math.sqrt(maxPixels / (w * h));
  return {
    width: Math.max(1, Math.floor(w * scale)),
    height: Math.max(1, Math.floor(h * scale)),
  };
}

// Mounts one creature at a time, each on a fresh canvas from freshCanvas(), so a WebGL and a 2D
// context never meet on one element. A creature that throws while starting or drawing is replaced
// by the fallback for the rest of the session; `chosen` keeps the name the user picked.
export function createCreatureHost({ factories, fallback, freshCanvas, onFailure = () => {} }) {
  let chosen = null;
  let mounted = null;
  let creature = null;
  let timeout;

  function release() {
    clearTimeout(timeout);
    if (creature) {
      try { creature.dispose(); } catch {}
    }
    creature = null;
  }

  function start(name) {
    release();
    mounted = name;
    const canvas = freshCanvas();
    try {
      creature = factories[name](canvas);
      const current = creature;
      if (current.ready) {
        timeout = setTimeout(() => {
          if (current === creature) fail(new Error("Creature assets timed out"));
        }, 15000);
        Promise.resolve(current.ready).then(
          () => { if (current === creature) clearTimeout(timeout); },
          (err) => { if (current === creature) fail(err); }
        );
      }
    } catch (err) {
      fail(err);
    }
  }

  function fail(err) {
    const failed = mounted;
    onFailure(failed, err);
    release();
    if (failed !== fallback && factories[fallback]) start(fallback);
    else mounted = null;
  }

  return {
    get chosen() { return chosen; },
    get mounted() { return mounted; },
    choose(name) {
      chosen = factories[name] ? name : fallback;
      start(chosen);
      return chosen;
    },
    draw(signals) {
      if (!creature) return;
      try {
        creature.draw(signals);
      } catch (err) {
        fail(err);
      }
    },
    zoneAt(x, y) {
      if (creature && typeof creature.zoneAt === "function") {
        try { return creature.zoneAt(x, y); } catch {}
      }
      return screenZoneAt(x, y);
    },
  };
}

// Report the first failure without flooding the native log at frame rate.
export function startRenderLoop(draw, report, schedule = requestAnimationFrame) {
  let reported = false;
  function frame(time) {
    try {
      draw(time);
    } catch (error) {
      if (!reported) {
        reported = true;
        report(error);
      }
    } finally {
      schedule(frame);
    }
  }
  schedule(frame);
}

// The example remains a valid saved choice and the failure fallback.
export function selectableCreatures(factories) {
  return Object.keys(factories).filter((name) => name !== "example");
}
