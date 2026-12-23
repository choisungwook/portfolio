// The little of WebGL2 that is needed, and nothing about snow.

export class Program {
  /** Only asks for it: the driver may compile many at once while the page goes on. */
  constructor(gl, name, vs, fs) {
    this.gl = gl;
    this.name = name;
    const make = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const v = make(gl.VERTEX_SHADER, vs);
    const f = make(gl.FRAGMENT_SHADER, fs);
    this.id = gl.createProgram();
    gl.attachShader(this.id, v);
    gl.attachShader(this.id, f);
    gl.linkProgram(this.id);
    this.parts = [v, f];
  }

  get ready() {
    const x = this.gl.getExtension('KHR_parallel_shader_compile');
    return !x || this.gl.getProgramParameter(this.id, x.COMPLETION_STATUS_KHR);
  }

  finish() {
    const gl = this.gl;
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) {
      const log = [...this.parts.map((p) => gl.getShaderInfoLog(p)), gl.getProgramInfoLog(this.id)].join('\n');
      throw new Error(`${this.name}: ${log}`);
    }
    this.at = new Map();
    const n = gl.getProgramParameter(this.id, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(this.id, i);
      this.at.set(u.name.replace('[0]', ''), { loc: gl.getUniformLocation(this.id, u.name), type: u.type, size: u.size });
    }
  }

  use(values) {
    this.gl.useProgram(this.id);
    if (values) this.set(values);
    return this;
  }

  /** Names a program does not have are passed over, so one bag of values serves them all. */
  set(values) {
    const gl = this.gl;
    for (const k in values) {
      const u = this.at.get(k);
      if (!u) continue;
      const v = values[k];
      switch (u.type) {
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
        default: gl.uniform1i(u.loc, v);
      }
    }
    return this;
  }
}

export function texture(gl, target, internal, w, h, format, type, data, opt = {}) {
  const t = gl.createTexture();
  gl.bindTexture(target, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (opt.depth) gl.texImage3D(target, 0, internal, w, h, opt.depth, 0, format, type, data);
  else gl.texImage2D(target, 0, internal, w, h, 0, format, type, data);
  const mag = opt.nearest ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, opt.mip ? gl.LINEAR_MIPMAP_LINEAR : mag);
  const wrap = opt.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  if (opt.depth) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap);
  if (opt.compare) {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  if (opt.mip) {
    gl.generateMipmap(target);
    const x = gl.getExtension('EXT_texture_filter_anisotropic'); // the ground is mostly seen at a slant
    if (x && !opt.depth) gl.texParameterf(target, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
  return t;
}

export function target(gl, tex) {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return f;
}

/** Where a mesh keeps its numbers: see Builder in meshes.js. */
export const VERTEX_BYTES = 32;
export const INSTANCE_BYTES = 48;

/**
 * pos 3f, normal 4x int8, colour 4x uint8 (alpha: light given off), aux 4x uint8, then bones and
 * weights for a skinned mesh. Instances: pos+size 4f, quaternion 4f, tint 4f.
 */
export function mesh(gl, data, opt = {}) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data.vertices, opt.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  const at = (i, n, type, normalized, offset) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, type, normalized, VERTEX_BYTES, offset);
  };
  at(0, 3, gl.FLOAT, false, 0);
  at(1, 4, gl.BYTE, true, 12);
  at(2, 4, gl.UNSIGNED_BYTE, true, 16);
  at(3, 4, gl.UNSIGNED_BYTE, true, 20);
  if (opt.skinned) {
    gl.enableVertexAttribArray(4);
    gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, VERTEX_BYTES, 24);
    at(5, 4, gl.UNSIGNED_BYTE, true, 28);
  }
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  const inst = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, inst);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(6 + i);
    gl.vertexAttribPointer(6 + i, 4, gl.FLOAT, false, INSTANCE_BYTES, i * 16);
    gl.vertexAttribDivisor(6 + i, 1);
  }
  gl.bindVertexArray(null);
  return { vao, vbo, inst, count: data.indices.length, instances: 0, room: 0 };
}

export function setInstances(gl, m, array, n = array.length / 12) {
  gl.bindBuffer(gl.ARRAY_BUFFER, m.inst);
  if (n > m.room) {
    gl.bufferData(gl.ARRAY_BUFFER, array.subarray(0, n * 12), gl.DYNAMIC_DRAW);
    m.room = n;
  } else if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, array, 0, n * 12);
  m.instances = n;
}

export function draw(gl, m) {
  if (!m.instances) return;
  gl.bindVertexArray(m.vao);
  gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0, m.instances);
}
