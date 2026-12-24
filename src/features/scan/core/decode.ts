// Turns any picture file into pixels. Common types use the browser; HEIC and TIFF load decoders on demand.

export type SniffedKind = 'pdf' | 'jpeg' | 'png' | 'avif' | 'heic' | 'tiff' | 'svg' | 'other';

const ascii = (b: Uint8Array, a: number, n: number): string =>
  String.fromCharCode(...b.subarray(a, a + n));

export async function sniff(file: Blob & { name?: string }): Promise<SniffedKind> {
  const b = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (ascii(b, 1, 3) === 'PNG') return 'png';
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 24);
    return /avi[fs]/.test(brand) ? 'avif' : /hei|hev|mif1|msf1/.test(brand) ? 'heic' : 'other';
  }
  if (
    (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) ||
    (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)
  ) {
    return 'tiff';
  }
  if (/svg/.test(file.type) || /\.svg$/i.test(file.name || '')) return 'svg';
  return 'other';
}

function canvasOf(w: number, h: number): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Không khởi tạo được bộ vẽ OffscreenCanvas');
  return [c, ctx];
}

function fromRGBA(d: Uint8Array | Uint8ClampedArray, w: number, h: number): Promise<ImageBitmap> {
  const copy = new Uint8ClampedArray(w * h * 4);
  copy.set(d.subarray(0, w * h * 4));
  return createImageBitmap(new ImageData(copy, w, h));
}

async function decodeHeic(file: Blob): Promise<ImageBitmap> {
  const mod = (await import('libheif-js')) as unknown as {
    default?: unknown;
    HeifDecoder?: unknown;
  };
  const maybeFn = mod.default ?? mod;
  const lib = (typeof maybeFn === 'function' ? await (maybeFn as () => Promise<unknown>)() : maybeFn) as {
    HeifDecoder: new () => {
      decode: (buf: Uint8Array) => Array<{
        get_width: () => number;
        get_height: () => number;
        display: (
          out: { data: Uint8ClampedArray; width: number; height: number },
          cb: (res: unknown) => void
        ) => void;
      }>;
    };
  };
  const img = new lib.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()))[0];
  if (!img) throw new Error('Không đọc được tệp ảnh HEIC này.');
  const w = img.get_width();
  const h = img.get_height();
  const out = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  await new Promise<void>((resolve, reject) => {
    img.display(out, (r) => (r ? resolve() : reject(new Error('Không giải mã được ảnh HEIC.'))));
  });
  return fromRGBA(out.data, w, h);
}

async function decodeTiff(file: Blob, only?: number): Promise<number | ImageBitmap> {
  const mod = (await import('utif2')) as unknown as {
    default?: {
      decode: (buf: ArrayBuffer) => Array<Record<string, unknown> & { width: number; height: number }>;
      decodeImage: (buf: ArrayBuffer, ifd: Record<string, unknown>) => void;
      toRGBA8: (ifd: Record<string, unknown>) => Uint8Array;
    };
    decode?: (buf: ArrayBuffer) => Array<Record<string, unknown> & { width: number; height: number }>;
    decodeImage?: (buf: ArrayBuffer, ifd: Record<string, unknown>) => void;
    toRGBA8?: (ifd: Record<string, unknown>) => Uint8Array;
  };
  const U = mod.default && typeof mod.default.decode === 'function' ? mod.default : (mod as NonNullable<typeof mod.default>);
  const buf = await file.arrayBuffer();
  const pages = U.decode(buf).filter((p) => p.t256 && p.t257);
  if (only === undefined) return pages.length;
  const p = pages[only];
  U.decodeImage(buf, p);
  return fromRGBA(U.toRGBA8(p), p.width, p.height);
}

export async function tiffPages(file: Blob): Promise<number> {
  return (await decodeTiff(file)) as number;
}

export async function decode(
  file: Blob & { name?: string },
  kind?: SniffedKind,
  index = 0
): Promise<ImageBitmap> {
  const k = kind || (await sniff(file));
  if (k === 'tiff') return (await decodeTiff(file, index)) as ImageBitmap;
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (k === 'heic') return decodeHeic(file);
    throw new Error(
      k === 'other' || k === 'pdf'
        ? 'Định dạng tệp này không phải ảnh trình duyệt đọc được.'
        : 'Ảnh bị hỏng hoặc không thể mở được.'
    );
  }
}

export function draw(
  bmp: ImageBitmap | OffscreenCanvas,
  maxSide: number
): { c: OffscreenCanvas; x: OffscreenCanvasRenderingContext2D; w: number; h: number } {
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s));
  const h = Math.max(1, Math.round(bmp.height * s));
  const [c, x] = canvasOf(w, h);
  x.fillStyle = '#fff';
  x.fillRect(0, 0, w, h);
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, w, h);
  return { c, x, w, h };
}
