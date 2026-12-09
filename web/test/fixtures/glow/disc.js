// WebGL2 test creatures: a disc of one colour on black, a fifth of the canvas height across.
// Like the glass core, it sets its vertex attribute once on the default vertex array and draws
// to whatever framebuffer is bound, so a wrapper has to leave that state as it found it.
export function discCreature([r, g, b]) {
  return (canvas) => createDisc(canvas, [r, g, b]);
}

export default discCreature([1, 1, 1]);

function createDisc(canvas, rgb) {
  const gl = canvas.getContext("webgl2");
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`);
  gl.compileShader(vs);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform vec3 u_rgb;
out vec4 fragColor;
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  fragColor = vec4(length(p) < 0.1 ? u_rgb : vec3(0.0), 1.0);
}`);
  gl.compileShader(fs);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "a_pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const res = gl.getUniformLocation(prog, "u_res");
  const col = gl.getUniformLocation(prog, "u_rgb");
  return {
    draw() {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.uniform2f(res, canvas.width, canvas.height);
      gl.uniform3f(col, rgb[0], rgb[1], rgb[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}
