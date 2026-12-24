// Turns any picture file into pixels. Common types use the browser; HEIC and TIFF load a decoder on demand.
const ascii = (b, a, n) => String.fromCharCode(...b.subarray(a, a + n));
export async function sniff(file) {
  const b = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (ascii(b, 1, 3) === 'PNG') return 'png';
  if (ascii(b, 4, 4) === 'ftyp') return /avi[fs]/.test(ascii(b, 8, 24)) ? 'avif' : /hei|hev|mif1|msf1/.test(ascii(b, 8, 24)) ? 'heic' : 'other';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)) return 'tiff';
  if (/svg/.test(file.type) || /\.svg$/i.test(file.name || '')) return 'svg';
  return 'other';
}

const canvasOf = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; };
const fromRGBA = (d, w, h) => createImageBitmap(new ImageData(new Uint8ClampedArray(d.buffer, d.byteOffset, w * h * 4), w, h));

async function heic(file) {
  const mod = await import('../vendor/heic/libheif.mjs');
  const lib = await (typeof mod.default === 'function' ? mod.default() : mod.default);
  const img = new lib.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()))[0];
  if (!img) throw new Error('This HEIC photo could not be read');
  const w = img.get_width(), h = img.get_height(), out = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  await new Promise((ok, no) => img.display(out, r => (r ? ok() : no(new Error('This HEIC photo could not be read')))));
  return [await fromRGBA(out.data, w, h)];
}

async function tiff(file, only) {
  const U = (await import('../vendor/tiff/utif.mjs')).default, buf = await file.arrayBuffer();
  const pages = U.decode(buf).filter(p => p.t256 && p.t257);
  if (only === undefined) return pages.length;
  const p = pages[only];
  U.decodeImage(buf, p);
  return fromRGBA(U.toRGBA8(p), p.width, p.height);
}

export const tiffPages = file => tiff(file);

// Returns one upright bitmap.
export async function decode(file, kind, index = 0) {
  kind ||= await sniff(file);
  if (kind === 'tiff') return tiff(file, index);
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    if (kind === 'heic') return (await heic(file))[0];
    throw new Error(kind === 'other' || kind === 'pdf' ? 'This file type is not a picture this browser can read' : 'This picture is damaged and could not be opened');
  }
}

export function draw(bmp, maxSide) {
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const [c, x] = canvasOf(w, h);
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, w, h);
  return { c, x, w, h };
}
