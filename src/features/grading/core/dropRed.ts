// Xóa nét bút đỏ (điểm, lời phê cũ của giáo viên) khi chấm thử tự luận từ phiếu cũ để AI chấm độc lập.
export function dropRed(c: HTMLCanvasElement): void {
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) return;
  const im = x.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  const W = c.width;
  const H = c.height;
  const m = new Uint8Array(W * H);
  let n = 0;

  for (let i = 0, j = 0; j < m.length; i += 4, j++) {
    const o = Math.max(d[i + 1], d[i + 2]);
    if (d[i] > 80 && d[i] > o * 1.28 && d[i] - o > 28) {
      m[j] = 1;
      n++;
    }
  }
  if (!n) return;

  const near = new Uint8Array(m);
  const R = 2;
  for (let y = 0; y < H; y++) {
    for (let q = 0; q < W; q++) {
      if (m[y * W + q]) {
        for (let a = -R; a <= R; a++) {
          for (let b = -R; b <= R; b++) {
            const yy = y + a;
            const xx = q + b;
            if (yy >= 0 && xx >= 0 && yy < H && xx < W) near[yy * W + xx] = 1;
          }
        }
      }
    }
  }

  const B = 48;
  const bw = Math.ceil(W / B);
  const bh = Math.ceil(H / B);
  const bg: Array<[number, number, number] | null> = [];
  const all = [0, 0, 0, 0];
  const N = (v: number[]): [number, number, number] | null =>
    v[3] ? [v[0] / v[3], v[1] / v[3], v[2] / v[3]] : null;

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const px: Array<[number, number]> = [];
      let top = 0;
      for (let y = by * B; y < Math.min(H, by * B + B); y += 3) {
        for (let q = bx * B; q < Math.min(W, bx * B + B); q += 3) {
          const k = y * W + q;
          if (near[k]) continue;
          const z = k * 4;
          const l = d[z] + d[z + 1] + d[z + 2];
          px.push([l, z]);
          if (l > top) top = l;
        }
      }
      const v = [0, 0, 0, 0];
      for (const [l, z] of px) {
        if (l > top * 0.93) {
          for (let h = 0; h < 4; h++) {
            const t = h < 3 ? d[z + h] : 1;
            v[h] += t;
            all[h] += t;
          }
        }
      }
      bg.push(N(v));
    }
  }

  const base: [number, number, number] = N(all) || [250, 250, 250];
  for (let y = 0; y < H; y++) {
    for (let q = 0; q < W; q++) {
      const k = y * W + q;
      if (!near[k]) continue;
      const z = k * 4;
      const g = bg[((y / B) | 0) * bw + ((q / B) | 0)] || base;
      if (
        !m[k] &&
        d[z] + d[z + 1] + d[z + 2] < (g[0] + g[1] + g[2]) * 0.72 &&
        d[z] < Math.max(d[z + 1], d[z + 2]) * 1.12
      ) {
        continue;
      }
      d[z] = g[0];
      d[z + 1] = g[1];
      d[z + 2] = g[2];
    }
  }
  x.putImageData(im, 0, 0);
}
