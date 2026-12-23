// A thin layer over WebGL2: programs, meshes, instance buffers, render targets.

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) return null;
  gl.packed = !!gl.getExtension('EXT_color_buffer_float');
  if (!gl.packed && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  gl.getExtension('OES_texture_float_linear');
  // Safari draws with Metal, which takes flat values from the first corner of a triangle and WebGL from the last. To hide that, it
  // copies the index buffer from the first index drawn to the end, once for every place a draw starts at: gigabytes for this city.
  // The corners of our triangles hold the same flat values, save where skin meets cloth, so the first will do.
  const first = gl.getExtension('WEBGL_provoking_vertex'); if (first) first.provokingVertexWEBGL(first.FIRST_VERTEX_CONVENTION_WEBGL);
  gl.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  return gl;
}

/** Hand a program to the driver, which compiles it while the page does something else. */
export function begin(gl, vs, fs, name) {
  const p = gl.createProgram();
  const add = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; };
  const shaders = [add(gl.VERTEX_SHADER, vs), add(gl.FRAGMENT_SHADER, fs)];
  gl.linkProgram(p); return { p, shaders, name };
}
/** Wait for a program from `begin` and look up its uniforms. */
export function finish(gl, { p, shaders, name }) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`${name}: ${gl.getProgramInfoLog(p)}\n${shaders.map((s) => gl.getShaderInfoLog(s)).join('\n')}`);
  }
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export function texture(gl, w, h, { internal = gl.RGBA8, format = gl.RGBA, type = gl.UNSIGNED_BYTE, data = null, filter = gl.LINEAR, mip = false, wrap = gl.CLAMP_TO_EDGE, aniso = 0 } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  if (data && data.tagName) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, type, data);
  else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (aniso && gl.aniso) gl.texParameterf(gl.TEXTURE_2D, gl.aniso.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}

/** Bright colours in 32 bits instead of 64, which halves the memory traffic of the largest buffers. */
export const light = (gl) => (gl.packed ? [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT] : [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT]);

export function target(gl, w, h, internal = gl.RGBA16F, format = gl.RGBA, type = gl.HALF_FLOAT, depth = false) {
  const tex = texture(gl, w, h, { internal, format, type }), fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let depthTex = null;
  if (depth) {
    depthTex = texture(gl, w, h, { internal: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT, filter: gl.NEAREST });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
  }
  return { fb, tex, depthTex, w, h, free() { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); if (depthTex) gl.deleteTexture(depthTex); } };
}

export function multisampled(gl, w, h, samples) {
  const fb = gl.createFramebuffer(), color = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.bindRenderbuffer(gl.RENDERBUFFER, color);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, light(gl)[0], w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  return { fb, w, h, free() { gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(color); gl.deleteRenderbuffer(depth); } };
}

export const STRIDE = 28;
export const INSTANCE = 80; // four rows: 3x4 matrix, tint, extra

/** Upload a Builder. The vertex layout is fixed for everything but buildings. */
export function uploadMesh(gl, b, instanced = false) {
  const vao = gl.createVertexArray(), vbo = gl.createBuffer(), ibo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, b.vertexBytes(), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, STRIDE, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, STRIDE, 15);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 2, gl.FLOAT, false, STRIDE, 20);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.indexBytes(), gl.STATIC_DRAW);
  const mesh = { vao, count: b.ic, instances: null, n: 0, free() { gl.deleteVertexArray(vao); gl.deleteBuffer(vbo); gl.deleteBuffer(ibo); } };
  if (instanced) {
    mesh.instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instances);
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(5 + i);
      gl.vertexAttribPointer(5 + i, 4, gl.FLOAT, false, INSTANCE, i * 16);
      gl.vertexAttribDivisor(5 + i, 1);
    }
  }
  gl.bindVertexArray(null);
  return mesh;
}

/** Growable list of instances for one mesh. */
export class Instances {
  constructor(mesh, cap = 64) { this.mesh = mesh; this.data = new Float32Array(cap * 20); this.n = 0; }
  clear() { this.n = 0; }
  /** m: column-major matrix. tint: rgb. extra: four free numbers for the shader. */
  push(m, r = 1, g = 1, b = 1, e0 = 0, e1 = 0, e2 = 0, e3 = 0) {
    if ((this.n + 1) * 20 > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    const d = this.data, o = this.n++ * 20;
    for (let r0 = 0; r0 < 3; r0++) for (let c = 0; c < 4; c++) d[o + r0 * 4 + c] = m[c * 4 + r0];
    d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = 1;
    d[o + 16] = e0; d[o + 17] = e1; d[o + 18] = e2; d[o + 19] = e3;
  }
  /** Upright placement: position, heading and size. */
  place(x, y, z, yaw, sx = 1, sy = sx, r = 1, g = 1, b = 1, e0 = 0, e1 = 0, e2 = 0, e3 = 0) {
    if ((this.n + 1) * 20 > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    const d = this.data, o = this.n++ * 20, c = Math.cos(yaw), s = Math.sin(yaw);
    d[o] = c * sx; d[o + 1] = 0; d[o + 2] = -s * sx; d[o + 3] = x;
    d[o + 4] = 0; d[o + 5] = sy; d[o + 6] = 0; d[o + 7] = y;
    d[o + 8] = s * sx; d[o + 9] = 0; d[o + 10] = c * sx; d[o + 11] = z;
    d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = 1;
    d[o + 16] = e0; d[o + 17] = e1; d[o + 18] = e2; d[o + 19] = e3;
  }
  upload(gl) {
    this.mesh.n = this.n;
    if (!this.n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh.instances);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.n * 20), gl.DYNAMIC_DRAW);
  }
}
