import {
  clamp,
  clamp01,
  createGlassCreatureCore,
  easeRate,
  finite,
} from "../../web/glass-creature-core.mjs";

// The glass creature's living shader run over rendered footage of the creature.
// The sound picks which state of the footage plays and how fast, and every glass
// behaviour (heartbeat, liquid, crystals, spine pulse, skin, cracks, droplets, fog)
// is applied live on top, reading its body map from the footage itself.

const ALIVE_SHADER = Object.freeze({
  uniformNames: Object.freeze(["u_texA", "u_texB", "u_fade", "u_morph", "u_flinch"]),
  uniformDecls: `
uniform sampler2D u_texA;
uniform sampler2D u_texB;
uniform float u_fade;
uniform float u_morph;
uniform float u_flinch;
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

// The footage's haze ends in a straight line at the frame. Fading it to black over the outer
// 10% at the sides and 12% at top and bottom lets the body float in the dark instead of sitting in a box.
float sourceEdgeFade(vec2 uv) {
  vec2 d = min(uv, 1.0 - uv);
  return smoothstep(0.0, 0.10, d.x) * smoothstep(0.0, 0.12, d.y);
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
  // The footage has no painted body map, so read one from its colour:
  // R = depth from brightness, G = amber from warm pixels, B = crystal from violet pixels.
  vec3 c = sampleSculptureRaw(uv, srcCtx);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float depth = smoothstep(0.03, 0.50, l);
  float amber = clamp((c.r - c.b) * 2.4, 0.0, 1.0) * depth;
  float crystal = clamp((min(c.r, c.b) - c.g) * 3.2, 0.0, 1.0) * depth;
  return vec3(depth, amber, crystal);
}

vec3 sourceSeamGlow(float luma, SourceSampleCtx srcCtx) {
  return vec3(0.75, 0.90, 1.00) * srcCtx.weight * (1.0 - srcCtx.weight) * 1.6 * luma * u_morph;
}

vec3 sourcePostLight(float luma) {
  return vec3(0.90, 0.95, 1.00) * max(0.0, u_flinch) * 0.25 * luma;
}
`,
});

// Start and end of each state in the footage, in seconds.
// Each state plays forward then backward in the file, so its last frame
// matches its first and the loop has no jump.
// calm and warm are also slowed to half speed with motion-interpolated frames.
const STATES = Object.freeze({
  calm: Object.freeze({ start: 0.05, end: 9.36 }),
  reach: Object.freeze({ start: 9.47, end: 21.78 }),
  warm: Object.freeze({ start: 21.89, end: 32.86 }),
  molten: Object.freeze({ start: 32.97, end: 38.45 }),
  spiked: Object.freeze({ start: 38.55, end: 48.03 }),
  ribbons: Object.freeze({ start: 48.13, end: 67.60 }),
});

const FADE_SECONDS = 0.7;
const MORPH_SECONDS = 1.3;
const MIN_DWELL = 1.6;
const IDLE_PAUSE_RATE = 0.02;

let sharedFootage = null;

function acquireFootageUrl(fetchFn, createObjUrl, revokeObjUrl) {
  if (!sharedFootage) {
    const entry = {
      url: null,
      refs: 0,
      revoke: revokeObjUrl,
      promise: null,
    };
    const startFetch = () => {
      try {
        return Promise.resolve(fetchFn(new URL("./states.mp4", import.meta.url)));
      } catch (err) {
        return Promise.reject(err);
      }
    };
    entry.promise = startFetch()
      .then((res) => {
        if (!res || !res.ok) {
          throw new Error(`Failed to fetch states.mp4: ${res ? res.status : "no response"}`);
        }
        return res.blob();
      })
      .then((blob) => {
        const url = createObjUrl(blob);
        if (entry.refs <= 0) {
          revokeObjUrl(url);
          if (sharedFootage === entry) sharedFootage = null;
          return null;
        }
        entry.url = url;
        return url;
      })
      .catch((err) => {
        if (sharedFootage === entry) sharedFootage = null;
        throw err;
      });
    sharedFootage = entry;
  }

  const entry = sharedFootage;
  entry.refs += 1;
  let released = false;
  return {
    promise: entry.promise,
    release() {
      if (released) return;
      released = true;
      entry.refs -= 1;
      if (entry.refs <= 0) {
        if (entry.url !== null) {
          const urlToRevoke = entry.url;
          entry.url = null;
          entry.revoke(urlToRevoke);
        }
        if (sharedFootage === entry) {
          sharedFootage = null;
        }
      }
    },
  };
}

export default function createCreature(canvas, env = {}) {
  const doc = env.document !== undefined ? env.document : (typeof document !== "undefined" ? document : null);
  const fetchFn = env.fetch !== undefined ? env.fetch : (typeof fetch === "function" ? fetch : null);
  const createObjUrl = env.createObjectURL !== undefined
    ? env.createObjectURL
    : (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? (b) => URL.createObjectURL(b) : null);
  const revokeObjUrl = env.revokeObjectURL !== undefined
    ? env.revokeObjectURL
    : (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function" ? (u) => URL.revokeObjectURL(u) : () => {});

  return createGlassCreatureCore(canvas, {
    shader: ALIVE_SHADER,
    // The footage already shows a strained body in its spiked state, so cracks run at half strength.
    strainScale: 0.5,
    setupSource(gl, uniforms) {
      let sourceDisposed = false;
      let footageLease = null;

      let activeIndex = 0;
      let fade = 0;
      let fading = false;
      let morphing = false;
      let loaded = false;
      let state = "calm";
      let dwell = 0;
      let lastShouldPlay = false;

      let energy = 0;
      let drive = 0;
      let lfoEnv = 0;
      let warmth = 0;
      let heldPeak = 0;
      let flinchPos = 0;
      let flinchVel = 0;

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

      function createDeck(unit) {
        return {
          unit,
          texture: makeTexture(unit),
          video: makeVideo(),
          state: "calm",
          playing: false,
        };
      }

      const decks = [createDeck(0), createDeck(1)];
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

      // Hold the whole file in memory so a jump to any state is immediate,
      // even from a server that cannot serve byte ranges.
      if (decks[0].video && decks[1].video && fetchFn && createObjUrl) {
        footageLease = acquireFootageUrl(fetchFn, createObjUrl, revokeObjUrl);
        footageLease.promise
          .then((url) => {
            if (!url || sourceDisposed) return;
            decks[0].video.src = url;
            decks[1].video.src = url;
            try {
              decks[0].video.currentTime = STATES.calm.start;
            } catch {
              // Initial seek may defer until media metadata settles.
            }
            loaded = true;
            if (lastShouldPlay) {
              playDeck(decks[activeIndex]);
            }
          })
          .catch(() => {});
      }

      function pickState(awake, lead) {
        if (awake < 0.25 || energy <= 0.05) return "calm";
        if (drive > 0.55) return "spiked";
        if (drive > 0.2) return "molten";
        if (lead >= 0 && lfoEnv > 0.25 && energy > 0.12) return "ribbons";
        if (energy > 0.12) return "reach";
        if (warmth > 0.45) return "warm";
        return "calm";
      }

      function startFadeTo(name, playbackRate) {
        const incoming = decks[1 - activeIndex];
        const clip = STATES[name];
        if (!incoming || !incoming.video || !clip) return false;
        try {
          incoming.video.currentTime = clip.start;
        } catch {
          return false;
        }
        const isMorph = name !== state;
        if (isMorph) dwell = 0;
        morphing = isMorph;
        state = name;
        incoming.state = name;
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

          // A hit must clear twice the held peak plus 0.04, so block jitter on a held note does not kick.
          const onset = peak - 2 * heldPeak - 0.04;
          if (onset > 0) {
            flinchVel = clamp(flinchVel + onset * 34, -30, 30);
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

          dwell += dt;

          // Dormant idle runs at 0.30x only while awake is near 0; once awake in silence (energy -> 0),
          // desiredRate drops below IDLE_PAUSE_RATE and the video pauses until sound arrives.
          const desiredRate = 0.30 * (1 - awake) + energy * (0.75 * awake + 1.30 + 0.50 * drive);
          const shouldPlay = fading || desiredRate >= IDLE_PAUSE_RATE;
          lastShouldPlay = shouldPlay;

          const cur = decks[activeIndex];
          if (!cur.video || !loaded) return;

          if (!shouldPlay) {
            pauseDeck(decks[0]);
            pauseDeck(decks[1]);
            return;
          }

          const playbackRate = clamp(desiredRate, 0.25, 2.5);
          const stepAdvance = dt * playbackRate;
          cur.video.playbackRate = playbackRate;
          if (cur.video.currentTime + stepAdvance < STATES[cur.state].end) {
            playDeck(cur);
          }

          if (fading) {
            const incoming = decks[1 - activeIndex];
            // Hold the blend until the incoming video has a decoded frame at its new position.
            const ready = incoming.video && !incoming.video.seeking && incoming.video.readyState >= 3;
            if (ready) {
              fade = Math.min(1, fade + dt / (morphing ? MORPH_SECONDS : FADE_SECONDS));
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
            const want = pickState(awake, lead);
            const curClip = STATES[cur.state];
            const nearEnd = cur.video.currentTime >= curClip.end - FADE_SECONDS * playbackRate;
            if (want !== state && dwell > MIN_DWELL) {
              startFadeTo(want, playbackRate);
            } else if (nearEnd) {
              startFadeTo(state, playbackRate);
            }
            guardDeckBounds(cur, stepAdvance);
          }
        },

        bind(glCtx, locs) {
          const primary = decks[activeIndex];
          const secondary = decks[1 - activeIndex];
          let ready = 0.0;

          if (primary.video && primary.video.readyState >= 2) {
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
          return ready;
        },

        dispose(glCtx) {
          sourceDisposed = true;
          for (let i = 0; i < decks.length; i++) {
            const v = decks[i].video;
            if (v) {
              decks[i].playing = false;
              v.pause();
              v.removeAttribute("src");
              v.load();
            }
          }
          if (footageLease) {
            footageLease.release();
            footageLease = null;
          }
          if (!glCtx) return;
          for (let i = 0; i < decks.length; i++) {
            if (decks[i].texture) glCtx.deleteTexture(decks[i].texture);
          }
        },
      };
    },
  });
}
