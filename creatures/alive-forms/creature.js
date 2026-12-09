import {
  clamp,
  clamp01,
  createGlassCreatureCore,
  easeRate,
  finite,
} from "../../web/glass-creature-core.mjs";
import { FORM_SEGMENTS } from "./segments.mjs";

// The alive creature over a wider range of footage. The sound picks one of twenty-five states,
// from the first glass creature in creatures/alive/states.mp4 to the chrome, twin, hot, fractal
// and frost forms in forms.mp4, and the glass behaviours run live on top. TRAITS.md in this
// folder sets out every rule.

const ALIVE_FORMS_SHADER = Object.freeze({
  uniformNames: Object.freeze(["u_texA", "u_texB", "u_fade", "u_morph", "u_flinch", "u_live", "u_oval"]),
  uniformDecls: `
uniform sampler2D u_texA;
uniform sampler2D u_texB;
uniform float u_fade;
uniform float u_morph;
uniform float u_flinch;
uniform vec3 u_live;
uniform float u_oval;
`,
  sourceHelpers: `
// Footage resolution is 960 by 540.
const vec2 SOURCE_TEXEL = vec2(1.0 / 960.0, 1.0 / 540.0);
const vec2 AWAKE_GAIN_RANGE = vec2(0.62, 1.06);

struct SourceSampleCtx {
  vec2 pull;
  float weight;
};

float sourceZoomFactor() {
  return 1.0 - 0.09 * u_flinch;
}

// Morph between two states: each body is pulled along a slow noise field
// while the new one grows through the old in patches, brightest at the seam.
SourceSampleCtx prepareSource(vec2 baseUv) {
  if (u_fade <= 0.0) {
    return SourceSampleCtx(vec2(0.0), 0.0);
  }
  float morphMid = sin(3.14159265 * u_fade) * u_morph;
  float morphNoise = noise2D(baseUv * 5.0 + u_time * 0.10) * 0.65 + noise2D(baseUv * 13.0 - u_time * 0.16) * 0.35;
  vec2 pull = (vec2(noise2D(baseUv * 4.0 + 17.0), noise2D(baseUv * 4.0 + 43.0)) - 0.5) * 0.09 * morphMid;
  float patchy = smoothstep(0.0, 1.0, clamp(u_fade * 1.7 - 0.7 * morphNoise, 0.0, 1.0));
  float weight = mix(u_fade, patchy, u_morph);
  return SourceSampleCtx(pull, weight);
}

// The outer 10% at the sides and 12% at top and bottom fade to black, as in alive. That suits
// footage whose haze ends before the frame. Footage that fills the frame showed the straight inner
// edge of that fade as a rectangle, so those states fade along an oval instead (u_oval = 1). It
// starts at 0.6 of the way out and reaches black at the frame's edge midpoints and corners.
float sourceEdgeFade(vec2 uv) {
  vec2 d = min(uv, 1.0 - uv);
  float box = smoothstep(0.0, 0.10, d.x) * smoothstep(0.0, 0.12, d.y);
  float oval = 1.0 - smoothstep(0.6, 1.0, length((uv - 0.5) * 2.0));
  return mix(box, oval, u_oval);
}

vec3 sampleSculptureRaw(vec2 uv, SourceSampleCtx srcCtx) {
  float frameFade = sourceEdgeFade(uv);
  if (u_fade <= 0.0) {
    return texture(u_texA, uv).rgb * frameFade;
  }
  vec3 a = texture(u_texA, uv + srcCtx.pull * u_fade).rgb;
  vec3 b = texture(u_texB, uv - srcCtx.pull * (1.0 - u_fade)).rgb;
  return mix(a, b, srcCtx.weight) * frameFade;
}

vec3 sampleAnatomyRaw(vec2 uv, SourceSampleCtx srcCtx) {
  // The body map read from footage colour, as in alive, scaled per state by u_live
  // (depth, amber, crystal) so the live layer does not fight footage it was not tuned on.
  vec3 c = sampleSculptureRaw(uv, srcCtx);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float depth = smoothstep(0.03, 0.50, l);
  float amber = clamp((c.r - c.b) * 2.4, 0.0, 1.0) * depth;
  float crystal = clamp((min(c.r, c.b) - c.g) * 3.2, 0.0, 1.0) * depth;
  return vec3(depth, amber, crystal) * u_live;
}

vec3 sourceSeamGlow(float luma, SourceSampleCtx srcCtx) {
  return vec3(0.75, 0.90, 1.00) * srcCtx.weight * (1.0 - srcCtx.weight) * 1.6 * luma * u_morph;
}

vec3 sourcePostLight(float luma) {
  return vec3(0.90, 0.95, 1.00) * max(0.0, u_flinch) * 0.25 * luma;
}
`,
});

const ORIGINAL = "../alive/states.mp4";
const FORMS = "./forms.mp4";

// Live layer strength per state, (depth, amber, crystal), set from rendered frames (TRAITS.md).
const FULL = Object.freeze([1, 1, 1]);
const CHROME = Object.freeze([1, 1, 0.45]);
const VIOLET = Object.freeze([1, 1, 0.35]);
const FRACTAL = Object.freeze([0.8, 1, 0.4]);
const HOT = Object.freeze([0.6, 0.45, 1]);
const FROST = Object.freeze([0.25, 0.45, 1]);
const FLASH = Object.freeze([0.4, 0.45, 0.5]);
const LIVE = Object.freeze({
  chromeEye: CHROME,
  chromeFolded: CHROME,
  flower: CHROME,
  chromeSplash: CHROME,
  singleEye: FULL,
  twinFlowers: VIOLET,
  twinSplash: VIOLET,
  starburst: VIOLET,
  goldBurst: FLASH,
  hotEye: HOT,
  hotTwin: HOT,
  hotSpirals: HOT,
  hotBurst: FLASH,
  fractalEye: FRACTAL,
  fiveFlowers: FRACTAL,
  lattice: FRACTAL,
  frostEye: FROST,
  frostSpirals: FROST,
  frostBurst: FLASH,
});

// The six states of alive, where they are in creatures/alive/states.mp4.
const ORIGINAL_STATES = {
  calm: { start: 0.05, end: 9.36 },
  reach: { start: 9.47, end: 21.78 },
  warm: { start: 21.89, end: 32.86 },
  molten: { start: 32.97, end: 38.45 },
  spiked: { start: 38.55, end: 48.03 },
  ribbons: { start: 48.13, end: 67.60 },
};

// States whose footage reaches the edge of the frame. Their border is two to five times brighter than
// the dark haze around the glass footage (TRAITS.md), and they fade along an oval.
const FILLS_FRAME = new Set(["lattice", "fiveFlowers", "frostEye", "frostSpirals", "frostBurst", "hotBurst"]);

export const STATES = Object.freeze(Object.fromEntries([
  ...Object.entries(ORIGINAL_STATES).map(([name, s]) => [name, Object.freeze({ file: ORIGINAL, ...s, live: FULL, oval: 0 })]),
  ...Object.entries(FORM_SEGMENTS).map(([name, s]) => [name, Object.freeze({
    file: FORMS, start: s.start, end: s.end, live: LIVE[name], oval: FILLS_FRAME.has(name) ? 1 : 0,
  })]),
]));

const BURST_OF = Object.freeze({
  frost: "frostBurst",
  hot: "hotBurst",
  fractal: "goldBurst",
  twin: "twinSplash",
  clean: "chromeSplash",
});

const FADE_SECONDS = 0.7;
const MORPH_SECONDS = 1.3;
const MIN_DWELL = 1.6;
const SETTLE = 0.3;
const IDLE_PAUSE_RATE = 0.02;
const BURST_ONSET = 0.30;
const BURST_HOLD = 2.4;
const BURST_GAP = 8;

// The family of the sound and the state within it, priorities 3 to 14 in TRAITS.md.
export function pickForm({ energy, drive, warp, chord, held, lfoEnv, lead, spread, formant, warmth }) {
  if (drive > 0.65 && warp > 0.5) {
    return { family: "frost", state: chord > 0.5 || lfoEnv > 0.25 ? "frostSpirals" : "frostEye" };
  }
  if (drive > 0.65) {
    return { family: "hot", state: lfoEnv > 0.25 ? "hotSpirals" : chord > 0.5 ? "hotTwin" : "hotEye" };
  }
  if (drive > 0.4) return { family: "hot", state: "spiked" };
  if (drive > 0.2) return { family: "hot", state: "molten" };
  if (warp > 0.3) {
    return { family: "fractal", state: warp > 0.75 ? "lattice" : warp > 0.5 ? "fiveFlowers" : "fractalEye" };
  }
  if (chord > 0.5) {
    return { family: "twin", state: lfoEnv > 0.25 ? "starburst" : held > 2.0 ? "twinFlowers" : "singleEye" };
  }
  if (lead >= 0 && lfoEnv > 0.25 && energy > 0.12) return { family: "clean", state: "ribbons" };
  if (spread > 0.5 && energy > 0.12) return { family: "clean", state: "chromeFolded" };
  if (formant && energy > 0.12) return { family: "clean", state: "chromeEye" };
  if (energy > 0.12) return { family: "clean", state: held > 2.5 ? "flower" : "reach" };
  if (warmth > 0.45) return { family: "clean", state: "warm" };
  return { family: "clean", state: "calm" };
}

// One blob URL per footage file, shared by every instance and revoked when the last one lets go.
const sharedFootage = new Map();

function acquireFootageUrl(href, fetchFn, createObjUrl, revokeObjUrl) {
  let entry = sharedFootage.get(href);
  if (!entry) {
    entry = { url: null, refs: 0, revoke: revokeObjUrl, promise: null };
    const created = entry;
    let started;
    try {
      started = Promise.resolve(fetchFn(href));
    } catch (err) {
      started = Promise.reject(err);
    }
    created.promise = started
      .then((res) => {
        if (!res || !res.ok) throw new Error(`Failed to fetch ${href}: ${res ? res.status : "no response"}`);
        return res.blob();
      })
      .then((blob) => {
        const url = createObjUrl(blob);
        if (created.refs <= 0) {
          revokeObjUrl(url);
          if (sharedFootage.get(href) === created) sharedFootage.delete(href);
          return null;
        }
        created.url = url;
        return url;
      })
      .catch((err) => {
        if (sharedFootage.get(href) === created) sharedFootage.delete(href);
        throw err;
      });
    sharedFootage.set(href, created);
  }

  const held = entry;
  held.refs += 1;
  let released = false;
  return {
    promise: held.promise,
    release() {
      if (released) return;
      released = true;
      held.refs -= 1;
      if (held.refs <= 0) {
        if (held.url !== null) {
          const urlToRevoke = held.url;
          held.url = null;
          held.revoke(urlToRevoke);
        }
        if (sharedFootage.get(href) === held) sharedFootage.delete(href);
      }
    },
  };
}

// env.state, when it names a state, holds the footage on that state. The demo tools use it to
// render one state at a time. The page and the lab never pass it.
export default function createCreature(canvas, env = {}) {
  const doc = env.document !== undefined ? env.document : (typeof document !== "undefined" ? document : null);
  const fetchFn = env.fetch !== undefined ? env.fetch : (typeof fetch === "function" ? fetch : null);
  const createObjUrl = env.createObjectURL !== undefined
    ? env.createObjectURL
    : (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? (b) => URL.createObjectURL(b) : null);
  const revokeObjUrl = env.revokeObjectURL !== undefined
    ? env.revokeObjectURL
    : (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function" ? (u) => URL.revokeObjectURL(u) : () => {});
  const fixedState = typeof env.state === "string" && STATES[env.state] ? env.state : null;
  const firstState = fixedState || "calm";

  return createGlassCreatureCore(canvas, {
    shader: ALIVE_FORMS_SHADER,
    // The footage already shows strained bodies (spiked, the hot forms), so cracks run at half strength.
    strainScale: 0.5,
    setupSource(gl, uniforms) {
      let sourceDisposed = false;
      const leases = [];
      const urls = new Map();

      let activeIndex = 0;
      let fade = 0;
      let fading = false;
      let morphing = false;
      let state = firstState;
      let dwell = 0;
      let fadeSeconds = FADE_SECONDS;
      let pending = firstState;
      let pendingFor = 0;
      let lastShouldPlay = false;

      let energy = 0;
      let drive = 0;
      let lfoEnv = 0;
      let warmth = 0;
      let warp = 0;
      let spread = 0;
      let chord = 0;
      let held = 0;
      let burst = 0;
      let sinceBurst = BURST_GAP;
      let heldPeak = 0;
      let flinchPos = 0;
      let flinchVel = 0;
      const live = [...STATES[firstState].live];
      let oval = STATES[firstState].oval;

      function makeVideo() {
        if (!doc) return null;
        const v = doc.createElement("video");
        v.muted = true;
        v.playsInline = true;
        v.preload = "auto";
        return v;
      }

      function makeTexture(unit) {
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return tex;
      }

      const decks = [0, 1].map((unit) => ({ unit, texture: makeTexture(unit), video: makeVideo(), state: firstState, file: null, playing: false }));
      gl.uniform1i(uniforms.u_texA, 0);
      gl.uniform1i(uniforms.u_texB, 1);

      function playDeck(deck) {
        if (!deck.video) return;
        if (!deck.playing || deck.video.paused === true) {
          deck.playing = true;
          const p = deck.video.play();
          if (p && typeof p.catch === "function") p.catch(() => {});
        }
      }

      function pauseDeck(deck) {
        if (!deck.video) return;
        if (deck.playing || deck.video.paused === false) {
          deck.playing = false;
          deck.video.pause();
        }
      }

      function guardDeckBounds(deck, stepAdvance = 0) {
        if (!deck.video) return;
        const clip = STATES[deck.state];
        if (deck.video.currentTime + stepAdvance >= clip.end) {
          pauseDeck(deck);
          if (deck.video.currentTime > clip.end) {
            try {
              deck.video.currentTime = clip.end;
            } catch {
              // Ignore seek errors on unready media elements.
            }
          }
        }
      }

      // Points a deck at a state: swaps the footage file when the state lives in the other one, then seeks.
      function loadDeck(deck, name) {
        const clip = STATES[name];
        const url = urls.get(clip.file);
        if (!deck.video || !url) return false;
        if (deck.file !== clip.file) {
          deck.video.src = url;
          deck.file = clip.file;
          deck.playing = false;
        }
        try {
          deck.video.currentTime = clip.start;
        } catch {
          return false;
        }
        deck.state = name;
        return true;
      }

      // Hold both files in memory so a jump to any state is immediate, even from a server
      // that cannot serve byte ranges. Until forms.mp4 has loaded, only the original states play.
      if (decks[0].video && decks[1].video && fetchFn && createObjUrl) {
        for (const file of [ORIGINAL, FORMS]) {
          const href = new URL(file, import.meta.url).href;
          const lease = acquireFootageUrl(href, fetchFn, createObjUrl, revokeObjUrl);
          leases.push(lease);
          lease.promise
            .then((url) => {
              if (!url || sourceDisposed) return;
              urls.set(file, url);
              if (STATES[state].file === file && decks[activeIndex].file === null) {
                loadDeck(decks[activeIndex], state);
                if (lastShouldPlay) playDeck(decks[activeIndex]);
              }
            })
            .catch(() => {});
        }
      }

      function pickState(awake, lead, formant) {
        if (fixedState) return fixedState;
        if (awake < 0.25 || energy <= 0.05) return "calm";
        const { family, state: steady } = pickForm({ energy, drive, warp, chord, held, lfoEnv, lead, spread, formant, warmth });
        const wanted = burst > 0 ? BURST_OF[family] : steady;
        return urls.has(STATES[wanted].file) ? wanted : (urls.has(ORIGINAL) ? "calm" : state);
      }

      function startFadeTo(name, playbackRate, seconds) {
        const incoming = decks[1 - activeIndex];
        if (!loadDeck(incoming, name)) return false;
        const isMorph = name !== state;
        if (isMorph) dwell = 0;
        morphing = isMorph;
        fadeSeconds = seconds;
        state = name;
        fade = 0;
        fading = true;
        incoming.video.playbackRate = playbackRate;
        playDeck(incoming);
        return true;
      }

      return {
        step(signals, { dt, step, awake, lead }) {
          if (dt <= 0) {
            lastShouldPlay = false;
            pauseDeck(decks[0]);
            pauseDeck(decks[1]);
            return;
          }

          const level = clamp01(finite(signals.level, 0));
          const peak = clamp01(finite(signals.peak, 0));
          const lfoAbs = lead >= 0 && signals.lfo && lead < signals.lfo.length
            ? clamp01(Math.abs(finite(signals.lfo[lead], 0)))
            : 0;

          const energyTarget = clamp01(level * 4.0);
          energy += (energyTarget - energy) * easeRate(energyTarget > energy ? 0.3 : 0.04, step);
          if (energy < 1e-6 && energyTarget === 0) energy = 0;

          const driveTarget = clamp01(finite(signals.drive, 0));
          drive += (driveTarget - drive) * easeRate(0.1, step);
          if (drive < 1e-6 && driveTarget === 0) drive = 0;

          lfoEnv += (lfoAbs - lfoEnv) * easeRate(lfoAbs > lfoEnv ? 0.6 : 0.03, step);
          if (lfoEnv < 1e-6 && lfoAbs === 0) lfoEnv = 0;

          const warmTarget = clamp01(
            clamp01(finite(signals.brightness, 0)) * 0.65 + clamp01(finite(signals.cutoff, 0)) * 0.35
          ) * awake;
          warmth += (warmTarget - warmth) * easeRate(0.1, step);
          if (warmth < 1e-6 && warmTarget === 0) warmth = 0;

          warp += (clamp01(finite(signals.warp, 0)) - warp) * easeRate(0.1, step);
          const spreadTarget = clamp01(Math.max(finite(signals.width, 0), finite(signals.spread, 0)));
          spread += (spreadTarget - spread) * easeRate(0.1, step);
          const chordTarget = finite(signals.notes, 0) >= 2 ? 1 : 0;
          chord += (chordTarget - chord) * easeRate(chordTarget > chord ? 0.05 : 0.02, step);

          if (energy > 0.12) held += dt;
          else if (energy <= 0.08) held = 0;

          // A hit must clear twice the held peak plus 0.04, so block jitter on a held note does not kick.
          const onset = peak - 2 * heldPeak - 0.04;
          if (onset > 0) {
            flinchVel = clamp(flinchVel + onset * 34, -30, 30);
          }
          sinceBurst += dt;
          burst = Math.max(0, burst - dt);
          if (onset > BURST_ONSET && awake >= 0.25 && sinceBurst >= BURST_GAP) {
            burst = BURST_HOLD;
            sinceBurst = 0;
          }
          heldPeak = peak > heldPeak ? peak : heldPeak + (peak - heldPeak) * easeRate(0.02, step);

          // Substep at >= 240 Hz so 60 Hz and 120 Hz frame rates integrate the stiff spring identically.
          const nSub = Math.max(1, Math.ceil(dt * 240));
          const subDt = dt / nSub;
          for (let i = 0; i < nSub; i++) {
            flinchVel = clamp(flinchVel + (-420 * flinchPos - 19 * flinchVel) * subDt, -30, 30);
            flinchPos = clamp(flinchPos + flinchVel * subDt, -1.5, 1.5);
          }
          if (Math.abs(flinchPos) < 1e-5 && Math.abs(flinchVel) < 1e-4) {
            flinchPos = 0;
            flinchVel = 0;
          }

          const liveTarget = STATES[state].live;
          for (let i = 0; i < 3; i++) live[i] += (liveTarget[i] - live[i]) * easeRate(0.08, step);
          oval += (STATES[state].oval - oval) * easeRate(0.08, step);

          dwell += dt;

          // Dormant idle runs at 0.30x only while awake is near 0; once awake in silence (energy -> 0),
          // desiredRate drops below IDLE_PAUSE_RATE and the video pauses until sound arrives.
          const desiredRate = 0.30 * (1 - awake) + energy * (0.75 * awake + 1.30 + 0.50 * drive);
          const shouldPlay = fading || desiredRate >= IDLE_PAUSE_RATE;
          lastShouldPlay = shouldPlay;

          const cur = decks[activeIndex];
          if (!cur.video || cur.file === null) return;

          if (!shouldPlay) {
            pauseDeck(decks[0]);
            pauseDeck(decks[1]);
            return;
          }

          const playbackRate = clamp(desiredRate, 0.25, 2.5);
          const stepAdvance = dt * playbackRate;
          cur.video.playbackRate = playbackRate;

          // A new state must stay wanted for SETTLE seconds, so a control that jumps does not stop
          // on every state its eased value passes on the way. A burst goes at once.
          const want = pickState(awake, lead, finite(signals.formant, 0) >= 0.5);
          if (want !== pending) {
            pending = want;
            pendingFor = 0;
          } else {
            pendingFor += dt;
          }
          if (cur.video.currentTime + stepAdvance < STATES[cur.state].end) {
            playDeck(cur);
          }

          if (fading) {
            const incoming = decks[1 - activeIndex];
            // Hold the blend until the incoming video has a decoded frame at its new position.
            const ready = incoming.video && !incoming.video.seeking && incoming.video.readyState >= 3;
            if (ready) {
              fade = Math.min(1, fade + dt / fadeSeconds);
            }
            if (incoming.video) {
              incoming.video.playbackRate = playbackRate;
              if (incoming.video.currentTime + stepAdvance < STATES[incoming.state].end) {
                playDeck(incoming);
              }
            }
            guardDeckBounds(cur, stepAdvance);
            guardDeckBounds(incoming, stepAdvance);
            if (fade >= 1) {
              pauseDeck(cur);
              activeIndex = 1 - activeIndex;
              fade = 0;
              fading = false;
              morphing = false;
              if (desiredRate < IDLE_PAUSE_RATE) {
                pauseDeck(decks[activeIndex]);
              }
            }
          } else {
            const settled = pendingFor >= SETTLE || burst > 0;
            const curClip = STATES[cur.state];
            // Each state ends on its first frame, so the loop fade only covers the seek. It takes at most a
            // quarter of the state's length in real time, or a short state would spend its whole length
            // fading into itself and never be free to change.
            const loopSeconds = Math.min(FADE_SECONDS, 0.25 * (curClip.end - curClip.start) / playbackRate);
            const nearEnd = cur.video.currentTime >= curClip.end - loopSeconds * playbackRate;
            if (want !== state && dwell > MIN_DWELL && settled) {
              startFadeTo(want, playbackRate, MORPH_SECONDS);
            } else if (nearEnd) {
              startFadeTo(state, playbackRate, loopSeconds);
            }
            guardDeckBounds(cur, stepAdvance);
          }
        },

        bind(glCtx, locs) {
          const primary = decks[activeIndex];
          const secondary = decks[1 - activeIndex];
          let ready = 0.0;

          if (primary.video && primary.file !== null && primary.video.readyState >= 2) {
            glCtx.activeTexture(glCtx.TEXTURE0 + primary.unit);
            glCtx.bindTexture(glCtx.TEXTURE_2D, primary.texture);
            glCtx.pixelStorei(glCtx.UNPACK_FLIP_Y_WEBGL, false);
            glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, glCtx.RGBA, glCtx.UNSIGNED_BYTE, primary.video);
            ready = 1.0;
          }

          const blendActive = fading && fade > 0 && secondary.video && !secondary.video.seeking && secondary.video.readyState >= 2;
          if (blendActive) {
            glCtx.activeTexture(glCtx.TEXTURE0 + secondary.unit);
            glCtx.bindTexture(glCtx.TEXTURE_2D, secondary.texture);
            glCtx.pixelStorei(glCtx.UNPACK_FLIP_Y_WEBGL, false);
            glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, glCtx.RGBA, glCtx.UNSIGNED_BYTE, secondary.video);
          }

          glCtx.uniform1i(locs.u_texA, primary.unit);
          glCtx.uniform1i(locs.u_texB, secondary.unit);
          glCtx.uniform1f(locs.u_fade, blendActive ? fade : 0.0);
          glCtx.uniform1f(locs.u_morph, blendActive && morphing ? 1.0 : 0.0);
          glCtx.uniform1f(locs.u_flinch, flinchPos);
          glCtx.uniform3f(locs.u_live, live[0], live[1], live[2]);
          glCtx.uniform1f(locs.u_oval, oval);
          return ready;
        },

        dispose(glCtx) {
          sourceDisposed = true;
          for (const deck of decks) {
            const v = deck.video;
            if (v) {
              deck.playing = false;
              v.pause();
              v.removeAttribute("src");
              v.load();
            }
          }
          for (const lease of leases) lease.release();
          leases.length = 0;
          urls.clear();
          if (!glCtx) return;
          for (const deck of decks) {
            if (deck.texture) glCtx.deleteTexture(deck.texture);
          }
        },
      };
    },
  });
}
