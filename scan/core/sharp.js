// How crisp the printed or written edges in a picture are: the share of an ink-to-paper step that happens
// within one pixel. Crisp text scores about 0.35 and up, badly smeared text 0.2 and below.
// It is measured in four directions, because a moving hand smears in one direction only.
export const BLURRY = 0.27, CRISP = 0.34;
const DIRS = [[0, 1, 1], [1, 0, 1], [1, 1, Math.SQRT1_2], [1, -1, Math.SQRT1_2]], R = 9, BINS = 100;

export const newTally = () => DIRS.map(() => new Uint32Array(BINS));

/** Adds the edges of one grey tile (w x h) to the tally. */
export function addTile(tally, g, w, h) {
  const hist = new Uint32Array(256), n = Math.ceil(g.length / 3);
  for (let i = 0; i < g.length; i += 3) hist[g[i]]++;
  const at = f => { let k = 0, v = 0; while (v < 255 && (k += hist[v]) < n * f) v++; return v; };
  const need = Math.max(28, (at(0.9) - at(0.02)) * 0.45);
  DIRS.forEach(([dy, dx, len], k) => {
    const s = dy * w + dx, t = tally[k];
    // Only every third line is read: an edge runs across many of them.
    const y0 = dy ? R : 1, y1 = dy ? h - R - 1 : h - 1, x0 = dx ? R + 1 : 1, x1 = dx ? w - R - 1 : w - 1, ys = dy ? 1 : 3, xs = dy ? 3 : 1;
    for (let y = y0; y < y1; y += ys) for (let x = x0; x < x1; x += xs) {
      const i = y * w + x, step = g[i + s] - g[i], d = Math.abs(step);
      if (d < 4 || Math.abs(g[i] - g[i - s]) > d || Math.abs(g[i + 2 * s] - g[i + s]) >= d) continue; // the steepest point only
      // A slanted stroke crossed at an angle looks soft, so only edges that face this way count.
      const gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w], along = (gx * dx + gy * dy) * len;
      if (along * along < 0.8 * (gx * gx + gy * gy)) continue;
      // Walk to the ends of this one edge.
      const up = step > 0 ? 1 : -1;
      let a = i, b = i + s;
      for (let j = 1; j < R && (g[a] - g[a - s]) * up > 1; j++) a -= s;
      for (let j = 1; j < R && (g[b + s] - g[b]) * up > 1; j++) b += s;
      const range = Math.abs(g[b] - g[a]);
      if (range >= need) t[Math.min(BINS - 1, d / range / (len === 1 ? 1 : 1.414) * BINS | 0)]++;
    }
  });
}

/** One score for the tally: how steep the steeper edges are, in the worst direction. Null when there is too little to judge. */
export function sharpness(tally) {
  const one = tally.map(t => {
    const n = t.reduce((a, b) => a + b, 0);
    if (n < 150) return null;
    let k = 0, v = BINS - 1;
    while (v > 0 && (k += t[v]) < n * 0.3) v--;
    return v / BINS;
  }).filter(v => v !== null);
  return one.length ? Math.min(...one) : null;
}

/** For an RGBA picture. */
export function pageSharp(d, w, h, tile = 160) {
  const tally = newTally(), g = new Uint8Array(tile * tile);
  for (let v = 0; v + tile <= h; v += tile) for (let u = 0; u + tile <= w; u += tile) {
    for (let y = 0; y < tile; y++) for (let x = 0, i = ((v + y) * w + u) * 4; x < tile; x++, i += 4) g[y * tile + x] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    addTile(tally, g, tile, tile);
  }
  return sharpness(tally);
}
