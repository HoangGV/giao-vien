// Guesses what was scanned from its shape and its ink, so the crop and filter can suit it.
export type ScanKind = 'page' | 'id' | 'receipt' | 'board' | 'photo';

export const KINDS: ReadonlyArray<[ScanKind, string]> = [
  ['page', 'Trang tài liệu'],
  ['id', 'Thẻ / CCCD'],
  ['receipt', 'Hóa đơn'],
  ['board', 'Bảng trắng'],
  ['photo', 'Ảnh chụp'],
];

export const FILTER_FOR: Record<ScanKind, string> = {
  page: 'auto',
  id: 'photo',
  receipt: 'auto',
  board: 'whiteboard',
  photo: 'original',
};

export function guessKind(
  px: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  ratio: number,
  cropped: boolean
): ScanKind {
  const long = Math.max(ratio, 1 / ratio);
  if (cropped && long > 2.05) return 'receipt';
  const cell = 16;
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  const top = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const k = ((y / cell) | 0) * gw + ((x / cell) | 0);
      const l = (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10;
      if (l > top[k]) top[k] = l;
    }
  }
  let ink = 0;
  let bright = 0;
  let vivid = 0;
  let n = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      const l = (r * 3 + g * 6 + b) / 10;
      const t = top[((y / cell) | 0) * gw + ((x / cell) | 0)];
      const c = Math.max(r, g, b) - Math.min(r, g, b);
      n++;
      if (l < t - 45) {
        ink++;
        if (c > 60) vivid++;
      } else if (t > 95 && c < 50) {
        bright++;
      }
    }
  }
  const spots = [...top].sort((a, b) => a - b);
  const white = spots[(spots.length * 0.9) | 0];
  const solid = spots.filter((t) => t < white * 0.86).length / spots.length;
  const vividRatio = vivid / Math.max(1, ink);

  if (!cropped && bright + ink < n * 0.6) return 'photo';
  if (ratio > 1.12 && ink < n * 0.1 && vividRatio > 0.06 && bright > n * 0.7) return 'board';
  if (cropped && ratio > 1 && Math.abs(ratio / 1.586 - 1) < 0.045 && solid > 0.1) return 'id';
  if (!cropped && ink > n * 0.35) return 'photo';
  return 'page';
}
