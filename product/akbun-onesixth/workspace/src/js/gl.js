// The little of WebGL2 that is needed.

export function context(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  // Safari draws with Metal, where a triangle takes flat values from its first corner. Without this it may
  // copy index buffers to hide the difference. No shader here has flat values, so nothing else changes.
  const first = gl.getExtension('WEBGL_provoking_vertex');
  if (first) first.provokingVertexWEBGL(first.FIRST_VERTEX_CONVENTION_WEBGL);
  return gl;
}

export class Program {
  /** Only asks for it: the driver may work on many at once while the page goes on. */
  constructor(gl, name, vs, fs) {
    this.gl = gl;
    this.name = name;
    this.id = gl.createProgram();
    this.parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(this.id, s);
      return s;
    });
    gl.linkProgram(this.id);
  }

  finish() {
    const gl = this.gl;
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) {
      const log = [...this.parts.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(this.id)].join('\n');
      throw new Error(`${this.name}: ${log}`);
    }
    for (const s of this.parts) gl.deleteShader(s);
    this.parts = null;
    this.names = [];
    this.list = [];
    let unit = 0;
    const n = gl.getProgramParameter(this.id, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(this.id, i);
      const sampler = [gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY].includes(u.type);
      this.names.push(u.name.replace('[0]', ''));
      this.list.push({ loc: gl.getUniformLocation(this.id, u.name), type: u.type, many: u.size > 1, sampler, unit: sampler ? unit++ : 0 });
    }
  }

  /** Takes what it knows from the bag of values. A texture in the bag is { target, id }. */
  use(bag) {
    const gl = this.gl;
    gl.useProgram(this.id);
    for (let i = 0; i < this.list.length; i++) {
      const u = this.list[i], v = bag[this.names[i]];
      if (v === undefined) continue;
      if (u.sampler) {
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(v.target, v.id);
        gl.uniform1i(u.loc, u.unit);
      } else if (u.type === gl.FLOAT) u.many ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
      else if (u.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u.loc, false, v);
      else gl.uniform1i(u.loc, v);
    }
  }
}

/** opt: format, type, data, repeat, mip, near, compare, layers, cube. */
export function texture(gl, internal, w, h, opt) {
  const target = opt.cube ? gl.TEXTURE_CUBE_MAP : opt.layers ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
  const id = gl.createTexture();
  gl.bindTexture(target, id);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const levels = opt.mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  if (opt.layers) gl.texStorage3D(target, levels, internal, w, h, opt.layers);
  else gl.texStorage2D(target, levels, internal, w, h);
  if (opt.data) {
    if (opt.layers) {
      for (let i = 0; i < opt.data.length; i++) gl.texSubImage3D(target, 0, 0, 0, i, w, h, 1, opt.format, opt.type, opt.data[i]);
    } else gl.texSubImage2D(target, 0, 0, 0, w, h, opt.format, opt.type, opt.data);
  }
  const mag = opt.near ? gl.NEAREST : gl.LINEAR, wrap = opt.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, opt.mip ? gl.LINEAR_MIPMAP_LINEAR : mag);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  if (opt.compare) {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  const t = { target, id };
  if (opt.mip && opt.data) finishMips(gl, t);
  return t;
}

export function finishMips(gl, t) {
  gl.bindTexture(t.target, t.id);
  gl.generateMipmap(t.target);
  const x = gl.getExtension('EXT_texture_filter_anisotropic'); // the ground is mostly seen at a slant
  if (x) gl.texParameterf(t.target, x.TEXTURE_MAX_ANISOTROPY_EXT, 4);
}

/**
 * attributes: [place, size, type, normalized, offset, whole?, perInstance?] within `stride` bytes.
 * The arrays go to the card and are not kept.
 */
export function mesh(gl, { data, index, stride, attributes, instances, dynamic, mode }) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const hang = (bytes, list, step, each, usage) => {
    const id = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, id);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, usage);
    for (const [at, n, type, norm, offset, whole] of list) {
      gl.enableVertexAttribArray(at);
      if (whole) gl.vertexAttribIPointer(at, n, type, step, offset);
      else gl.vertexAttribPointer(at, n, type, norm, step, offset);
      if (each) gl.vertexAttribDivisor(at, 1);
    }
    return id;
  };
  const vbo = hang(data, attributes, stride, false, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  let inst = null;
  if (instances) inst = hang(instances.data, instances.attributes, instances.stride, true, instances.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  let count = data.byteLength / stride;
  if (index) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    count = index.length;
  }
  gl.bindVertexArray(null);
  return { vao, vbo, inst, count, indexed: Boolean(index), many: instances ? instances.data.byteLength / instances.stride : 0, mode: mode ?? gl.TRIANGLES };
}

export function draw(gl, m, many = m.many, count = m.count) {
  gl.bindVertexArray(m.vao);
  if (m.indexed) many ? gl.drawElementsInstanced(m.mode, count, gl.UNSIGNED_SHORT, 0, many) : gl.drawElements(m.mode, count, gl.UNSIGNED_SHORT, 0);
  else many ? gl.drawArraysInstanced(m.mode, 0, count, many) : gl.drawArrays(m.mode, 0, count);
}
