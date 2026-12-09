import { createGlassCreatureCore } from "../../web/glass-creature-core.mjs";

const GLASS_SHADER = Object.freeze({
  uniformNames: Object.freeze(["u_albedoTex", "u_anatomyTex"]),
  uniformDecls: `
uniform sampler2D u_albedoTex;
uniform sampler2D u_anatomyTex;
`,
  sourceHelpers: `
// Source image resolution is 1600 by 900.
const vec2 SOURCE_TEXEL = vec2(1.0 / 1600.0, 1.0 / 900.0);
const vec2 AWAKE_GAIN_RANGE = vec2(0.86, 1.06);

struct SourceSampleCtx {
  float unused;
};

float sourceZoomFactor() {
  return 1.0;
}

SourceSampleCtx prepareSource(vec2 baseUv) {
  return SourceSampleCtx(0.0);
}

vec3 sampleSculptureRaw(vec2 uv, SourceSampleCtx srcCtx) {
  return texture(u_albedoTex, uv).rgb;
}

vec3 sampleAnatomyRaw(vec2 uv, SourceSampleCtx srcCtx) {
  return texture(u_anatomyTex, uv).rgb;
}

vec3 sourceSeamGlow(float luma, SourceSampleCtx srcCtx) {
  return vec3(0.0);
}

vec3 sourcePostLight(float luma) {
  return vec3(0.0);
}
`,
});

export default function createCreature(canvas) {
  return createGlassCreatureCore(canvas, {
    shader: GLASS_SHADER,
    strainScale: 1.0,
    setupSource(gl, uniforms) {
      let sourceDisposed = false;
      let texReadyFlag = 0.0;
      let loadedCount = 0;

      function loadGpuTexture(unitIndex, url, onLoaded) {
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unitIndex);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

        if (typeof Image !== "undefined") {
          const img = new Image();
          if (/^https?:/i.test(url)) img.crossOrigin = "anonymous";
          img.onload = function () {
            if (sourceDisposed) return;
            gl.activeTexture(gl.TEXTURE0 + unitIndex);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.generateMipmap(gl.TEXTURE_2D);
            onLoaded();
          };
          img.src = url;
        }
        return tex;
      }

      const markLoaded = () => {
        loadedCount += 1;
        if (loadedCount >= 2) texReadyFlag = 1.0;
      };

      const albedoTex = loadGpuTexture(0, new URL("./albedo.jpg", import.meta.url).href, markLoaded);
      const anatomyTex = loadGpuTexture(1, new URL("./anatomy.jpg", import.meta.url).href, markLoaded);
      gl.uniform1i(uniforms.u_albedoTex, 0);
      gl.uniform1i(uniforms.u_anatomyTex, 1);

      return {
        bind(glCtx, locs) {
          glCtx.uniform1i(locs.u_albedoTex, 0);
          glCtx.uniform1i(locs.u_anatomyTex, 1);
          return texReadyFlag;
        },
        dispose(glCtx) {
          sourceDisposed = true;
          if (!glCtx) return;
          if (albedoTex) glCtx.deleteTexture(albedoTex);
          if (anatomyTex) glCtx.deleteTexture(anatomyTex);
        },
      };
    },
  });
}
