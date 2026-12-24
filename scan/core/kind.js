// Guesses what was scanned from its shape and its ink, so the crop and filter can suit it.
export const KINDS = [['page', 'Page'], ['id', 'ID card'], ['receipt', 'Receipt'], ['board', 'Whiteboard'], ['photo', 'Photo']];
export const FILTER_FOR = { page: 'auto', id: 'photo', receipt: 'auto', board: 'whiteboard', photo: 'original' };

/** px: RGBA of the cropped picture, w x h, ideally about 500 pixels long. cropped: was an outline found? */
export function guessKind(px, w, h, ratio, cropped, debug) {
  const long = Math.max(ratio, 1 / ratio);
  if (cropped && long > 2.05) return 'receipt';
  // Compare each spot with the brightest one nearby: clearly darker means ink.
  const cell = 16, gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), top = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, k = (y / cell | 0) * gw + (x / cell | 0), l = (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10; if (l > top[k]) top[k] = l; }
  let ink = 0, bright = 0, vivid = 0, n = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2], l = (r * 3 + g * 6 + b) / 10, t = top[(y / cell | 0) * gw + (x / cell | 0)], c = Math.max(r, g, b) - Math.min(r, g, b);
    n++;
    if (l < t - 45) { ink++; if (c > 60) vivid++; } else if (t > 95 && c < 50) bright++;
  }
  // Solid patches (a portrait, a coloured band) are what tell a card from a sheet of paper.
  const spots = [...top].sort((a, b) => a - b), white = spots[spots.length * 0.9 | 0], solid = spots.filter(t => t < white * 0.86).length / spots.length;
  const f = { ink: ink / n, bright: bright / n, vivid: vivid / Math.max(1, ink), solid };
  if (debug) return f;
  if (!cropped && bright + ink < n * 0.6) return 'photo';
  // Marker colours are the sign of a whiteboard; few printed pages are this empty and this colourful.
  if (ratio > 1.12 && ink < n * 0.1 && f.vivid > 0.06 && bright > n * 0.7) return 'board';
  if (cropped && ratio > 1 && Math.abs(ratio / 1.586 - 1) < 0.045 && solid > 0.1) return 'id';
  if (!cropped && ink > n * 0.35) return 'photo';
  return 'page';
}
