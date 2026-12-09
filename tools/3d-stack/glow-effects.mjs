// Source of creatures/alive-glow/effects.bundle.js. Rebuild with: node tools/3d-stack/build-glow.mjs
//
// A bloom pass from postprocessing, on three, that runs on the WebGL2 context a creature already draws
// with. The creature keeps drawing with its own raw WebGL calls; this module points those calls at an
// offscreen buffer and puts the bloomed result on the canvas.
import { LinearSRGBColorSpace, UnsignedByteType, WebGLRenderer } from "three";
import { BloomEffect, EffectComposer, EffectPass, Pass } from "postprocessing";

// Runs the creature's own draw into the composer's input buffer.
class CreatureFramePass extends Pass {
  constructor(gl) {
    super("CreatureFramePass");
    this.needsSwap = false;
    this.gl = gl;
    this.drawFrame = () => {};
  }

  render(renderer, inputBuffer) {
    const gl = this.gl;
    renderer.setRenderTarget(inputBuffer);
    const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    // The creature expects WebGL's default state (default vertex array, no depth test, no culling).
    // resetState() restores that and tells three its cached state is stale, before and after.
    renderer.resetState();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    this.drawFrame();
    renderer.resetState();
  }
}

export function createBloom(gl, canvas, { luminanceThreshold, luminanceSmoothing, radius }) {
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.autoClear = false;
  // The creature already writes display colours, so nothing converts them on the way out.
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setPixelRatio(1);

  const composer = new EffectComposer(renderer, {
    depthBuffer: false,
    multisampling: 0,
    frameBufferType: UnsignedByteType,
  });
  const framePass = new CreatureFramePass(gl);
  const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold, luminanceSmoothing, radius, intensity: 1 });
  composer.addPass(framePass);
  composer.addPass(new EffectPass(undefined, bloom));

  let width = 0;
  let height = 0;
  return {
    render(drawFrame, intensity) {
      if (canvas.width !== width || canvas.height !== height) {
        width = canvas.width;
        height = canvas.height;
        composer.setSize(width, height, false);
      }
      bloom.intensity = intensity;
      framePass.drawFrame = drawFrame;
      composer.render();
      renderer.resetState();
    },
    dispose() {
      composer.dispose();
      renderer.dispose();
    },
  };
}
