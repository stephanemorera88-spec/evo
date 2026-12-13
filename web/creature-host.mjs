import { screenZoneAt } from "./zones.mjs";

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
