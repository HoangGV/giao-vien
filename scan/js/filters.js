// Page filters. Each works in place on RGBA pixels.
export const FILTERS = [
  ['auto', 'Document'], ['original', 'Original'], ['bright', 'Vivid'], ['gray', 'Grayscale'],
  ['bw', 'Black & white'], ['whiteboard', 'Whiteboard'], ['photo', 'Photo'],
];

// Coarse map of the paper colour, used to divide out shadows and uneven light.
function paperMap(d, w, h) {
  const cell = Math.max(8, Math.round(Math.max(w, h) / 64));
  const gw = Math.max(2, Math.ceil(w / cell)), gh = Math.max(2, Math.ceil(h / cell)), n = gw * gh;
  let map = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const hist = new Uint16Array(256), step = Math.max(1, cell >> 3);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x0 = Math.min(gx * cell, w - 1), y0 = Math.min(gy * cell, h - 1);
    const x1 = Math.min(w, x0 + cell), y1 = Math.min(h, y0 + cell);
    for (let c = 0; c < 3; c++) {
      hist.fill(0);
      let cnt = 0;
      for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { hist[d[(y * w + x) * 4 + c]]++; cnt++; }
      let k = 0, v = 255;
      while (v > 0 && (k += hist[v]) < cnt * 0.2) v--;
      map[c][gy * gw + gx] = v;
    }
  }
  const pass = (m, r, how) => { // how: 1 brightest, -1 darkest, 0 average
    const o = new Float32Array(n);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let a = how < 0 ? 255 : 0, k = 0;
      for (let v = Math.max(0, y - r); v <= Math.min(gh - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(gw - 1, x + r); u++) {
        const p = m[v * gw + u];
        if (how > 0) a = Math.max(a, p); else if (how) a = Math.min(a, p); else { a += p; k++; }
      }
      o[y * gw + x] = how ? a : a / k;
    }
    return o;
  };
  // Growing the bright cells lets paper colour flow across pictures and thick text.
  // Shrinking them back again keeps the map true along the edge of a shadow or fold.
  map = map.map(m => pass(pass(m, 2, 1), 2, -1));
  keepColour(map, gw, gh);
  map = map.map(m => pass(m, 1, 0));
  const lum = Float32Array.from(map[0], (_, i) => 0.3 * map[0][i] + 0.59 * map[1][i] + 0.11 * map[2][i]);
  const top = Float32Array.from(lum).sort()[Math.floor(n * 0.9)];
  // Large dark areas (photos, dark covers) are content, not shadow: limit the lift.
  for (let i = 0; i < n; i++) {
    const floor = Math.max(24, top * 0.28);
    if (lum[i] < floor) for (const m of map) m[i] = Math.max(m[i], 1) * floor / Math.max(lum[i], 1);
  }
  return { map, gw, gh, cell };
}

// A shadow keeps the paper's tint, a coloured box or picture does not. Under those, the paper is guessed from around them,
// otherwise they would be bleached as if they were shadow.
function keepColour(map, gw, gh) {
  const n = gw * gh, sum = Float32Array.from(map[0], (v, i) => Math.max(3, v + map[1][i] + map[2][i]));
  const bright = [...sum.keys()].sort((a, b) => sum[b] - sum[a]).slice(0, Math.ceil(n * 0.4));
  const tint = map.map(m => bright.map(i => m[i] / sum[i]).sort((a, b) => a - b)[bright.length >> 1]);
  const odd = new Uint8Array(n);
  let left = 0;
  for (let i = 0; i < n; i++) if (map.some((m, c) => Math.abs(m[i] / sum[i] - tint[c]) > 0.055)) {
    const x = i % gw, y = i / gw | 0;
    for (let v = Math.max(0, y - 1); v <= Math.min(gh - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(gw - 1, x + 1); u++) odd[v * gw + u] = 1;
  }
  // Grey parts inside a picture are cut off from the paper: they belong to the picture.
  const paper = new Uint8Array(n), todo = bright.slice(0, n >> 3).filter(i => !odd[i]);
  for (const i of todo) paper[i] = 1;
  while (todo.length) {
    const i = todo.pop(), x = i % gw;
    for (const j of [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw]) if (j >= 0 && j < n && !odd[j] && !paper[j]) { paper[j] = 1; todo.push(j); }
  }
  for (let i = 0; i < n; i++) { odd[i] = +!paper[i]; left += odd[i]; }
  if (!left || left > n * 0.8) return;
  while (left) { // fill inwards from the paper around it
    const now = [];
    for (let i = 0; i < n; i++) if (odd[i]) {
      const x = i % gw, near = [x > 0 && i - 1, x < gw - 1 && i + 1, i >= gw && i - gw, i < n - gw && i + gw].filter(j => j !== false && !odd[j]);
      if (near.length) now.push([i, map.map(m => near.reduce((s, j) => s + m[j], 0) / near.length)]);
    }
    for (const [i, v] of now) { odd[i] = 0; map.forEach((m, c) => { m[i] = v[c]; }); }
    left -= now.length;
  }
}

function flatten(d, w, h, white) {
  const { map, gw, gh, cell } = paperMap(d, w, h);
  const row = [new Float32Array(w), new Float32Array(w), new Float32Array(w)];
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1.001, Math.max(0, y / cell - 0.5)), iy = fy | 0, ty = fy - iy;
    for (let c = 0; c < 3; c++) {
      const m = map[c], r = row[c], a = iy * gw, b = a + gw;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(gw - 1.001, Math.max(0, x / cell - 0.5)), ix = fx | 0, tx = fx - ix;
        r[x] = white / ((m[a + ix] * (1 - tx) + m[a + ix + 1] * tx) * (1 - ty) + (m[b + ix] * (1 - tx) + m[b + ix + 1] * tx) * ty);
      }
    }
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      d[i] = d[i] * row[0][x]; d[i + 1] = d[i + 1] * row[1][x]; d[i + 2] = d[i + 2] * row[2][x];
    }
  }
}

function curve(d, lut) {
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
}
const levels = (lo, hi, gamma = 1) => Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * Math.min(1, Math.max(0, (v - lo) / (hi - lo))) ** gamma);

function saturate(d, k) {
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    d[i] = l + (d[i] - l) * k; d[i + 1] = l + (d[i + 1] - l) * k; d[i + 2] = l + (d[i + 2] - l) * k;
  }
}

function toGray(d) {
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
}

function sharpen(d, w, h, k) {
  let prev = new Uint8ClampedArray(w * 4), cur = d.slice(0, w * 4);
  prev.set(cur);
  for (let y = 0; y < h - 1; y++) {
    const next = d.slice((y + 1) * w * 4, (y + 2) * w * 4);
    for (let x = 1; x < w - 1; x++) for (let c = 0; c < 3; c++) {
      const i = x * 4 + c, v = cur[i];
      d[y * w * 4 + i] = v + k * (4 * v - prev[i] - next[i] - cur[i - 4] - cur[i + 4]);
    }
    prev = cur; cur = next;
  }
}

// Local threshold with a soft edge, so text stays smooth instead of jagged.
function threshold(d, w, h) {
  const r = Math.max(8, Math.round(Math.max(w, h) / 90)), col = new Float64Array(w), ring = [];
  const line = y => { const o = new Uint8Array(w); for (let x = 0; x < w; x++) o[x] = d[(y * w + x) * 4]; return o; };
  const src = new Map();
  for (let y = 0; y <= Math.min(h - 1, r); y++) { const l = line(y); src.set(y, l); for (let x = 0; x < w; x++) col[x] += l[x]; }
  for (let y = 0; y < h; y++) {
    const ny = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1, me = src.get(y);
    let s = 0;
    for (let x = 0; x <= Math.min(w - 1, r); x++) s += col[x];
    for (let x = 0; x < w; x++) {
      const nx = Math.min(w - 1, x + r) - Math.max(0, x - r) + 1, mean = s / (nx * ny);
      const t = Math.min(mean * 0.9, 205), v = Math.max(0, Math.min(255, (me[x] - t) * 9 + 128)), i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = me[x] < 60 ? 0 : v;
      if (x + r + 1 < w) s += col[x + r + 1];
      if (x - r >= 0) s -= col[x - r];
    }
    if (y - r >= 0) { const l = src.get(y - r); for (let x = 0; x < w; x++) col[x] -= l[x]; src.delete(y - r); }
    if (y + r + 1 < h) { const l = line(y + r + 1); src.set(y + r + 1, l); for (let x = 0; x < w; x++) col[x] += l[x]; }
  }
}

function autoLevels(d) {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < d.length; i += 64) { hist[(d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 | 0]++; n++; }
  let lo = 0, hi = 255, a = 0, b = 0;
  while (lo < 100 && (a += hist[lo]) < n * 0.005) lo++;
  while (hi > 155 && (b += hist[hi]) < n * 0.005) hi--;
  curve(d, levels(lo, hi));
}

/** brightness and contrast run from -100 to 100. */
export function applyFilter(d, w, h, name, { brightness = 0, contrast = 0 } = {}) {
  switch (name) {
    case 'auto': flatten(d, w, h, 250); curve(d, levels(28, 238, 1.12)); sharpen(d, w, h, 0.12); break;
    case 'bright': flatten(d, w, h, 252); curve(d, levels(20, 236)); saturate(d, 1.45); sharpen(d, w, h, 0.12); break;
    case 'gray': flatten(d, w, h, 250); toGray(d); curve(d, levels(28, 238, 1.12)); sharpen(d, w, h, 0.12); break;
    case 'bw': flatten(d, w, h, 250); toGray(d); threshold(d, w, h); break;
    case 'whiteboard': flatten(d, w, h, 255); curve(d, levels(70, 232, 1.3)); saturate(d, 1.7); break;
    case 'photo': autoLevels(d); saturate(d, 1.12); break;
  }
  if (brightness || contrast) {
    const k = contrast >= 0 ? 1 + contrast / 60 : 1 + contrast / 130, b = brightness * 0.9;
    curve(d, Uint8ClampedArray.from({ length: 256 }, (_, v) => (v - 128) * k + 128 + b));
  }
}
