// A canvas whose 2D and WebGL contexts accept every call, count draws and record the last
// value set on each uniform, so creatures run in Node without a browser.
export function makeStubCanvas({ width = 800, height = 500 } = {}) {
  let drawCalls = 0;
  let deletes = 0;
  const uniforms = {};
  const countDraw = () => { drawCalls++; };

  const ctx2d = new Proxy(
    {
      fillRect: countDraw, strokeRect: countDraw, fill: countDraw, stroke: countDraw,
      drawImage: countDraw, putImageData: countDraw, fillText: countDraw, strokeText: countDraw,
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
      measureText: () => ({ width: 0 }),
    },
    {
      get: (target, prop) => (prop in target ? target[prop] : () => {}),
      set: (target, prop, value) => { target[prop] = value; return true; },
    }
  );

  const gl = new Proxy(
    {
      drawArrays: countDraw,
      drawElements: countDraw,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createTexture: () => ({}),
      getAttribLocation: () => 0,
      getUniformLocation: (_prog, name) => name,
      uniform1f: (loc, v) => { uniforms[loc] = v; },
      uniform2f: (loc, x, y) => { uniforms[loc] = [x, y]; },
      deleteTexture: () => { deletes++; },
      deleteBuffer: () => { deletes++; },
      deleteProgram: () => { deletes++; },
      deleteShader: () => { deletes++; },
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (typeof prop === "string" && prop === prop.toUpperCase()) return 1;
        return () => {};
      },
    }
  );

  let mode = null;
  const canvas = {
    width,
    height,
    getContext(kind) {
      if (kind === "2d") {
        if (mode && mode !== "2d") return null;
        mode = "2d";
        return ctx2d;
      }
      if (kind === "webgl2" || kind === "webgl") {
        if (mode && mode !== "webgl") return null;
        mode = "webgl";
        return gl;
      }
      return null;
    },
  };
  return { canvas, uniforms, getDrawCalls: () => drawCalls, getDeletes: () => deletes };
}
