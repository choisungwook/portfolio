// The flag carries one word and nothing else. An emblem of any kind would make it look like the flag of
// some country.

const W = 640, H = 396;

export function paintFlag(gl, texture) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#f0a52e';
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#1b1d2b';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = '800 140px "Avenir Next", "Helvetica Neue", Arial, sans-serif';
  const k = 548 / x.measureText('VICTORY').width;
  x.setTransform(k, 0, 0, Math.max(k, 0.9), W / 2, H / 2 + 6);
  x.fillText('VICTORY', 0, 0);
  const data = new Uint8Array(x.getImageData(0, 0, W, H).data.buffer);
  c.width = c.height = 1; // Safari keeps the memory of a canvas until its size goes
  return texture(gl, gl.RGBA8, W, H, { format: gl.RGBA, type: gl.UNSIGNED_BYTE, data, mip: true });
}
