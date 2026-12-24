// Sharpness estimator in four directions.
export const BLURRY = 0.27;
export const CRISP = 0.34;

const DIRS: ReadonlyArray<[number, number, number]> = [
  [0, 1, 1],
  [1, 0, 1],
  [1, 1, Math.SQRT1_2],
  [1, -1, Math.SQRT1_2],
];
const R = 9;
const BINS = 100;

export const newTally = (): Uint32Array[] => DIRS.map(() => new Uint32Array(BINS));

export function addTile(tally: Uint32Array[], g: Uint8Array, w: number, h: number): void {
  const hist = new Uint32Array(256);
  const n = Math.ceil(g.length / 3);
  for (let i = 0; i < g.length; i += 3) hist[g[i]]++;
  const at = (f: number) => {
    let k = 0;
    let v = 0;
    while (v < 255 && (k += hist[v]) < n * f) v++;
    return v;
  };
  const need = Math.max(28, (at(0.9) - at(0.02)) * 0.45);
  DIRS.forEach(([dy, dx, len], k) => {
    const s = dy * w + dx;
    const t = tally[k];
    const y0 = dy ? R : 1;
    const y1 = dy ? h - R - 1 : h - 1;
    const x0 = dx ? R + 1 : 1;
    const x1 = dx ? w - R - 1 : w - 1;
    const ys = dy ? 1 : 3;
    const xs = dy ? 3 : 1;
    for (let y = y0; y < y1; y += ys) {
      for (let x = x0; x < x1; x += xs) {
        const i = y * w + x;
        const step = g[i + s] - g[i];
        const d = Math.abs(step);
        if (d < 4 || Math.abs(g[i] - g[i - s]) > d || Math.abs(g[i + 2 * s] - g[i + s]) >= d) {
          continue;
        }
        const gx = g[i + 1] - g[i - 1];
        const gy = g[i + w] - g[i - w];
        const along = (gx * dx + gy * dy) * len;
        if (along * along < 0.8 * (gx * gx + gy * gy)) continue;
        const up = step > 0 ? 1 : -1;
        let a = i;
        let b = i + s;
        for (let j = 1; j < R && (g[a] - g[a - s]) * up > 1; j++) a -= s;
        for (let j = 1; j < R && (g[b + s] - g[b]) * up > 1; j++) b += s;
        const range = Math.abs(g[b] - g[a]);
        if (range >= need) {
          t[Math.min(BINS - 1, ((d / range / (len === 1 ? 1 : 1.414)) * BINS) | 0)]++;
        }
      }
    }
  });
}

export function sharpness(tally: Uint32Array[]): number | null {
  const one = tally
    .map((t) => {
      const n = t.reduce((a, b) => a + b, 0);
      if (n < 150) return null;
      let k = 0;
      let v = BINS - 1;
      while (v > 0 && (k += t[v]) < n * 0.3) v--;
      return v / BINS;
    })
    .filter((v): v is number => v !== null);
  return one.length ? Math.min(...one) : null;
}

export function pageSharp(
  d: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  tile = 160
): number | null {
  const tally = newTally();
  const g = new Uint8Array(tile * tile);
  for (let v = 0; v + tile <= h; v += tile) {
    for (let u = 0; u + tile <= w; u += tile) {
      for (let y = 0; y < tile; y++) {
        for (let x = 0, i = ((v + y) * w + u) * 4; x < tile; x++, i += 4) {
          g[y * tile + x] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
        }
      }
      addTile(tally, g, tile, tile);
    }
  }
  return sharpness(tally);
}
