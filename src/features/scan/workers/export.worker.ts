// Builds PDF (with optional searchable invisible OCR text layer), ZIP, or JPG files inside a Web Worker.
import { db } from '../../../lib/storage/db';
import { draw } from '../core/decode';

const enc = new TextEncoder();
const FONT =
  'AAEAAAAKAIAAAwAgT1MvMlbeyJQAAAEoAAAAYGNtYXAACgA0AAABkAAAAB5nbHlmFSJBJAAAAbgAAAAYaGVhZAt48WUAAACsAAAANmhoZWEMAgQCAAAA5AAAACRobXR4BAAAAAAAAYgAAAAIbG9jYQAMAAAAAAGwAAAABm1heHAABAAFAAABCAAAACBuYW1l8usW2gAAAdAAAABLcG9zdAABAAEAAAIcAAAAIAABAAAAAQAAsJRxEF8PPPUEBwgAAAAAAM+a/G4AAAAA1MOn8gAAAAAEAAgAAAAAEAACAAAAAAAAAAEAAAgA//8AAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAwAAAZAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAR09PRwBAAAAAAAAB//8AAAABAAGAAAAAAAAAAAAAAAAAAAABAAAAAAAABAAAAAAAAAIAAQAAAAAAFAADAAAAAAAUAAYACgAAAAAAAAAAAAAAAAAMAAAAAQAAAAAEAAgAAAMAADEhESEEAPwACAAAAAADACoAAAADAAAABQAWAAAAAQAAAAAABQALABYAAwABBAkABQAWAAAAVgBlAHIAcwBpAG8AbgAgADEALgAwVmVyc2lvbiAxLjAAAAEAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA=';

interface ExportQuality {
  side: number;
  q: number;
}

export interface ScanExportOptions {
  format: 'pdf' | 'zip' | 'jpg';
  title: string;
  size: 'a4' | 'letter' | 'fit';
  quality: ExportQuality;
  searchable: boolean;
  split: number;
}

interface SinkWriter {
  readonly pos: number;
  write: (b: string | Uint8Array) => void;
  close: (type: string) => { blob: Blob; size: number };
}

function createMemorySink(): SinkWriter {
  const parts: BlobPart[] = [];
  let at = 0;
  return {
    get pos() {
      return at;
    },
    write(b) {
      const bytes = typeof b === 'string' ? enc.encode(b) : b;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      parts.push(copy);
      at += copy.byteLength;
    },
    close(type) {
      return { blob: new Blob(parts, { type }), size: at };
    },
  };
}

async function deflate(u8: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const hex = (s: string) =>
  [...Array(s.length)]
    .map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0'))
    .join('');

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

async function pagePicture(id: string, q: ExportQuality) {
  const rec = await db.scanBlobs.get(`${id}:p`);
  if (!rec?.blob) throw new Error('Có trang chưa xử lý xong, vui lòng đợi một chút.');
  const b = rec.blob;
  const bmp = await createImageBitmap(b);
  if (!q.side) {
    const r = {
      bytes: new Uint8Array(await b.arrayBuffer()),
      w: bmp.width,
      h: bmp.height,
    };
    bmp.close();
    return r;
  }
  const s = draw(bmp, q.side);
  bmp.close();
  const out = await s.c.convertToBlob({ type: 'image/jpeg', quality: q.q });
  const r = {
    bytes: new Uint8Array(await out.arrayBuffer()),
    w: s.w,
    h: s.h,
  };
  s.c.width = s.c.height = 0;
  return r;
}

const SIZES: Record<'a4' | 'letter', [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

async function buildPdf(
  out: SinkWriter,
  ids: string[],
  o: ScanExportOptions,
  tick: () => void
) {
  const off: number[] = [];
  const obj = (n: number, body: string) => {
    off[n] = out.pos;
    out.write(`${n} 0 obj\n`);
    out.write(body);
    out.write('\nendobj\n');
  };
  const stream = (n: number, dict: string, bytes: Uint8Array) => {
    off[n] = out.pos;
    out.write(`${n} 0 obj\n<<${dict}/Length ${bytes.length}>>\nstream\n`);
    out.write(bytes);
    out.write('\nendstream\nendobj\n');
  };

  out.write(new Uint8Array([...enc.encode('%PDF-1.7\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 10]));
  let next = 10;
  const kids: number[] = [];

  for (const id of ids) {
    const im = await pagePicture(id, o.quality);
    const pg = next++;
    const ct = next++;
    const xo = next++;
    let W: number;
    let H: number;
    let w: number;
    let h: number;

    if (o.size === 'a4' || o.size === 'letter') {
      [W, H] = SIZES[o.size];
      if (im.w > im.h) [W, H] = [H, W];
      const s = Math.min(W / im.w, H / im.h);
      w = im.w * s;
      h = im.h * s;
    } else {
      const k = im.w / im.h;
      const long = Math.max(im.w, im.h);
      const s = (k < 0.45 || k > 2.2 ? 1100 : 841.89) / long;
      W = w = im.w * s;
      H = h = im.h * s;
    }

    const x0 = (W - w) / 2;
    const y0 = (H - h) / 2;
    let c = `q ${n2(w)} 0 0 ${n2(h)} ${n2(x0)} ${n2(y0)} cm /I Do Q`;

    if (o.searchable) {
      const pageRec = await db.scanPages.get(id);
      const words = pageRec?.ocrWords as Array<[string, number, number, number, number]> | undefined;
      if (words?.length) {
        c += '\nBT 3 Tr';
        for (const [t, x, y, ww, hh] of words) {
          const fs = Math.max(2, hh * h);
          const text = t + ' ';
          const tz = (100 * ww * w) / (Math.max(1, t.length) * 0.5 * fs);
          c += `\n/F ${n2(fs)} Tf ${n2(tz)} Tz 1 0 0 1 ${n2(x0 + x * w)} ${n2(
            y0 + (1 - y - hh * 0.8) * h
          )} Tm <${hex(text)}> Tj`;
        }
        c += '\nET';
      }
    }

    obj(
      pg,
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n2(W)} ${n2(
        H
      )}]/Contents ${ct} 0 R/Resources<</XObject<</I ${xo} 0 R>>/Font<</F 3 0 R>>>>>>`
    );
    stream(ct, '/Filter/FlateDecode', await deflate(enc.encode(c)));
    stream(
      xo,
      `/Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`,
      im.bytes
    );
    kids.push(pg);
    tick();
  }

  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`);
  obj(
    3,
    '<</Type/Font/Subtype/Type0/BaseFont/GlyphLessFont/Encoding/Identity-H/DescendantFonts[4 0 R]/ToUnicode 7 0 R>>'
  );
  obj(
    4,
    '<</Type/Font/Subtype/CIDFontType2/BaseFont/GlyphLessFont/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor 5 0 R/DW 500/CIDToGIDMap 8 0 R>>'
  );
  obj(
    5,
    '<</Type/FontDescriptor/FontName/GlyphLessFont/Flags 5/FontBBox[0 0 500 1000]/ItalicAngle 0/Ascent 1000/Descent -1/CapHeight 1000/StemV 80/FontFile2 6 0 R>>'
  );
  const f = Uint8Array.from(atob(FONT), (ch) => ch.charCodeAt(0));
  stream(6, `/Length1 ${f.length}`, f);
  stream(
    7,
    '',
    enc.encode(
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def\n/CMapName/Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><FFFF>\nendcodespacerange\n1 beginbfrange\n<0000><FFFF><0000>\nendbfrange\nendcmap\nCMapName currentdict/CMap defineresource pop\nend\nend'
    )
  );
  const map = new Uint8Array(131072);
  for (let i = 1; i < map.length; i += 2) map[i] = 1;
  stream(8, '/Filter/FlateDecode', await deflate(map));

  const d = new Date();
  const z = (v: number) => String(v).padStart(2, '0');
  obj(
    9,
    `<</Title<feff${hex(o.title)}>/Producer(GV Star)/CreationDate(D:${d.getUTCFullYear()}${z(
      d.getUTCMonth() + 1
    )}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(
      d.getUTCSeconds()
    )}Z)>>`
  );
  const x = out.pos;
  let t = `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let i = 1; i < next; i++) t += `${String(off[i]).padStart(10, '0')} 00000 n \n`;
  out.write(`${t}trailer\n<</Size ${next}/Root 1 0 R/Info 9 0 R>>\nstartxref\n${x}\n%%EOF\n`);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(b: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

async function buildZip(
  out: SinkWriter,
  ids: string[],
  o: ScanExportOptions,
  tick: () => void
) {
  const dir: Array<[Uint8Array, Uint8Array, number]> = [];
  for (let i = 0; i < ids.length; i++) {
    const { bytes } = await pagePicture(ids[i], o.quality);
    const name = enc.encode(
      `${o.title} ${String(i + 1).padStart(String(ids.length).length, '0')}.jpg`
    );
    const head = new DataView(new ArrayBuffer(26));
    head.setUint16(0, 20, true);
    head.setUint16(2, 0x800, true);
    head.setUint32(6, 0x5a210000 >>> 0, true);
    head.setUint32(10, crc32(bytes), true);
    head.setUint32(14, bytes.length, true);
    head.setUint32(18, bytes.length, true);
    head.setUint16(22, name.length, true);
    dir.push([new Uint8Array(head.buffer), name, out.pos]);
    out.write(new Uint8Array([80, 75, 3, 4]));
    out.write(new Uint8Array(head.buffer));
    out.write(name);
    out.write(bytes);
    tick();
  }
  const start = out.pos;
  if (start > 0xfffffffe) {
    throw new Error('Tệp ZIP vượt quá 4 GB. Hãy chia nhỏ số trang mỗi lần xuất.');
  }
  for (const [h, name, pos] of dir) {
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, pos, true);
    out.write(new Uint8Array([80, 75, 1, 2, 20, 0]));
    out.write(h);
    out.write(new Uint8Array(tail.buffer));
    out.write(name);
  }
  const e = new DataView(new ArrayBuffer(22));
  const len = out.pos - start;
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, dir.length, true);
  e.setUint16(10, dir.length, true);
  e.setUint32(12, len, true);
  e.setUint32(16, start, true);
  out.write(new Uint8Array(e.buffer));
}

self.onmessage = async (event: MessageEvent<{ ids: string[]; o: ScanExportOptions }>) => {
  const { ids, o } = event.data;
  try {
    const files: Array<{ name: string; type: string; blob: Blob; size: number }> = [];
    let done = 0;
    const tick = () => self.postMessage({ progress: ++done / Math.max(1, ids.length) });

    if (o.format === 'jpg') {
      for (let i = 0; i < ids.length; i++) {
        const { bytes } = await pagePicture(ids[i], o.quality);
        const n = ids.length > 1 ? ` ${String(i + 1).padStart(String(ids.length).length, '0')}` : '';
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        files.push({
          name: `${o.title}${n}.jpg`,
          type: 'image/jpeg',
          blob: new Blob([copy], { type: 'image/jpeg' }),
          size: bytes.length,
        });
        tick();
      }
    } else {
      const chunk = o.format === 'pdf' && o.split > 0 ? o.split : ids.length;
      const parts = Math.ceil(ids.length / chunk);
      for (let k = 0; k < parts; k++) {
        const name = `${o.title}${parts > 1 ? ` phan ${k + 1}` : ''}.${o.format}`;
        const type = o.format === 'pdf' ? 'application/pdf' : 'application/zip';
        const out = createMemorySink();
        await (o.format === 'pdf' ? buildPdf : buildZip)(
          out,
          ids.slice(k * chunk, (k + 1) * chunk),
          o,
          tick
        );
        files.push({ name, type, ...out.close(type) });
      }
    }

    self.postMessage({ files });
  } catch (e: unknown) {
    self.postMessage({
      err:
        e instanceof DOMException && e.name === 'QuotaExceededError'
          ? 'Thiết bị không còn đủ dung lượng trống để xuất tệp.'
          : e instanceof Error
            ? e.message
            : String(e),
    });
  }
};
