// Builds PDF, ZIP or text files one page at a time, straight to disk where the browser allows,
// so memory use stays flat however many pages there are.
import { blob, get } from './db.js';
import { draw } from './decode.js';

const enc = new TextEncoder();
const FONT = 'AAEAAAAKAIAAAwAgT1MvMlbeyJQAAAEoAAAAYGNtYXAACgA0AAABkAAAAB5nbHlmFSJBJAAAAbgAAAAYaGVhZAt48WUAAACsAAAANmhoZWEMAgQCAAAA5AAAACRobXR4BAAAAAAAAYgAAAAIbG9jYQAMAAAAAAGwAAAABm1heHAABAAFAAABCAAAACBuYW1l8usW2gAAAdAAAABLcG9zdAABAAEAAAIcAAAAIAABAAAAAQAAsJRxEF8PPPUEBwgAAAAAAM+a/G4AAAAA1MOn8gAAAAAEAAgAAAAAEAACAAAAAAAAAAEAAAgA//8AAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAwAAAZAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAR09PRwBAAAAAAAAB//8AAAABAAGAAAAAAAAAAAAAAAAAAAABAAAAAAAABAAAAAAAAAIAAQAAAAAAFAADAAAAAAAUAAYACgAAAAAAAAAAAAAAAAAMAAAAAQAAAAAEAAgAAAMAADEhESEEAPwACAAAAAADACoAAAADAAAABQAWAAAAAQAAAAAABQALABYAAwABBAkABQAWAAAAVgBlAHIAcwBpAG8AbgAgADEALgAwVmVyc2lvbiAxLjAAAAEAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA=';

async function sink(name) {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('exports', { create: true });
    const fh = await dir.getFileHandle(name, { create: true }), h = await fh.createSyncAccessHandle();
    h.truncate(0);
    let at = 0;
    return {
      get pos() { return at; },
      write(b) { if (typeof b === 'string') b = enc.encode(b); let o = 0; while (o < b.length) o += h.write(o ? b.subarray(o) : b, { at: at + o }); at += b.length; },
      patch(b, p) { h.write(b, { at: p }); },
      close() { h.flush(); h.close(); return { opfs: name, size: at }; },
      abort() { try { h.close(); } catch {} },
    };
  } catch {
    const parts = []; let at = 0;
    return {
      get pos() { return at; },
      write(b) { if (typeof b === 'string') b = enc.encode(b); parts.push(new Blob([b])); at += b.length; },
      close: type => ({ blob: new Blob(parts, { type }), size: at }),
      abort() {},
    };
  }
}

const deflate = async u8 => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const hex = s => [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
const n2 = v => (Math.round(v * 100) / 100).toString();

async function pagePicture(id, q) {
  const b = await blob(id, 'p');
  if (!b) throw new Error('A page has not finished processing');
  if (!q.side) {
    const bmp = await createImageBitmap(b), r = { bytes: new Uint8Array(await b.arrayBuffer()), w: bmp.width, h: bmp.height };
    bmp.close();
    return r;
  }
  const bmp = await createImageBitmap(b), s = draw(bmp, q.side);
  bmp.close();
  const out = await s.c.convertToBlob({ type: 'image/jpeg', quality: q.q }), r = { bytes: new Uint8Array(await out.arrayBuffer()), w: s.w, h: s.h };
  s.c.width = s.c.height = 0;
  return r;
}

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

async function pdf(out, ids, o, tick) {
  const off = [], obj = (n, body) => { off[n] = out.pos; out.write(`${n} 0 obj\n`); out.write(body); out.write('\nendobj\n'); };
  const stream = (n, dict, bytes) => { off[n] = out.pos; out.write(`${n} 0 obj\n<<${dict}/Length ${bytes.length}>>\nstream\n`); out.write(bytes); out.write('\nendstream\nendobj\n'); };
  out.write(new Uint8Array([...enc.encode('%PDF-1.7\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 10]));
  let next = 10;
  const kids = [];
  for (const id of ids) {
    const im = await pagePicture(id, o.quality), pg = next++, ct = next++, xo = next++;
    let W, H, w, h;
    if (SIZES[o.size]) {
      [W, H] = SIZES[o.size];
      if (im.w > im.h) [W, H] = [H, W];
      const s = Math.min(W / im.w, H / im.h);
      w = im.w * s; h = im.h * s;
    } else {
      // Match A4's long side unless the page is long and thin like a receipt.
      const k = im.w / im.h, long = Math.max(im.w, im.h);
      const s = (k < 0.45 || k > 2.2 ? 1100 : 841.89) / long;
      W = w = im.w * s; H = h = im.h * s;
    }
    const x0 = (W - w) / 2, y0 = (H - h) / 2;
    let c = `q ${n2(w)} 0 0 ${n2(h)} ${n2(x0)} ${n2(y0)} cm /I Do Q`;
    const ocr = o.searchable && (await get('pages', id))?.ocr;
    if (ocr?.words?.length) {
      c += '\nBT 3 Tr';
      for (const [t, x, y, ww, hh] of ocr.words) {
        const fs = Math.max(2, hh * h), text = t + ' ', tz = 100 * ww * w / (t.length * 0.5 * fs);
        c += `\n/F ${n2(fs)} Tf ${n2(tz)} Tz 1 0 0 1 ${n2(x0 + x * w)} ${n2(y0 + (1 - y - hh * 0.8) * h)} Tm <${hex(text)}> Tj`;
      }
      c += '\nET';
    }
    obj(pg, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n2(W)} ${n2(H)}]/Contents ${ct} 0 R/Resources<</XObject<</I ${xo} 0 R>>/Font<</F 3 0 R>>>>>>`);
    stream(ct, '/Filter/FlateDecode', await deflate(enc.encode(c)));
    stream(xo, `/Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, im.bytes);
    kids.push(pg);
    tick();
  }
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.map(k => k + ' 0 R').join(' ')}]>>`);
  // Invisible font for searchable text: every code maps to an empty glyph and to its own Unicode value.
  obj(3, '<</Type/Font/Subtype/Type0/BaseFont/GlyphLessFont/Encoding/Identity-H/DescendantFonts[4 0 R]/ToUnicode 7 0 R>>');
  obj(4, '<</Type/Font/Subtype/CIDFontType2/BaseFont/GlyphLessFont/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor 5 0 R/DW 500/CIDToGIDMap 8 0 R>>');
  obj(5, '<</Type/FontDescriptor/FontName/GlyphLessFont/Flags 5/FontBBox[0 0 500 1000]/ItalicAngle 0/Ascent 1000/Descent -1/CapHeight 1000/StemV 80/FontFile2 6 0 R>>');
  const f = Uint8Array.from(atob(FONT), ch => ch.charCodeAt(0));
  stream(6, `/Length1 ${f.length}`, f);
  stream(7, '', enc.encode('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def\n/CMapName/Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><FFFF>\nendcodespacerange\n1 beginbfrange\n<0000><FFFF><0000>\nendbfrange\nendcmap\nCMapName currentdict/CMap defineresource pop\nend\nend'));
  const map = new Uint8Array(131072);
  for (let i = 1; i < map.length; i += 2) map[i] = 1;
  stream(8, '/Filter/FlateDecode', await deflate(map));
  const d = new Date(), z = v => String(v).padStart(2, '0');
  obj(9, `<</Title<feff${hex(o.title)}>/Producer(Scanner)/CreationDate(D:${d.getUTCFullYear()}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z)>>`);
  const x = out.pos;
  let t = `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let i = 1; i < next; i++) t += String(off[i]).padStart(10, '0') + ' 00000 n \n';
  out.write(t + `trailer\n<</Size ${next}/Root 1 0 R/Info 9 0 R>>\nstartxref\n${x}\n%%EOF\n`);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }

async function zip(out, ids, o, tick) {
  const dir = [];
  for (let i = 0; i < ids.length; i++) {
    const { bytes } = await pagePicture(ids[i], o.quality);
    const name = enc.encode(`${o.title} ${String(i + 1).padStart(String(ids.length).length, '0')}.jpg`);
    const head = new DataView(new ArrayBuffer(26));
    head.setUint16(0, 20, true); head.setUint16(2, 0x800, true); head.setUint32(6, 0x5a210000 >>> 0, true);
    head.setUint32(10, crc32(bytes), true); head.setUint32(14, bytes.length, true); head.setUint32(18, bytes.length, true); head.setUint16(22, name.length, true);
    dir.push([new Uint8Array(head.buffer), name, out.pos]);
    out.write(new Uint8Array([80, 75, 3, 4])); out.write(new Uint8Array(head.buffer)); out.write(name); out.write(bytes);
    tick();
  }
  const start = out.pos;
  if (start > 0xfffffffe) throw new Error('This ZIP would be over 4 GB. Export fewer pages at a time');
  for (const [h, name, pos] of dir) {
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, pos, true);
    out.write(new Uint8Array([80, 75, 1, 2, 20, 0])); out.write(h); out.write(new Uint8Array(tail.buffer)); out.write(name);
  }
  const e = new DataView(new ArrayBuffer(22)), len = out.pos - start;
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, dir.length, true); e.setUint16(10, dir.length, true); e.setUint32(12, len, true); e.setUint32(16, start, true);
  out.write(new Uint8Array(e.buffer));
}

self.onmessage = async ({ data: { ids, o } }) => {
  let out;
  try {
    const files = [];
    let done = 0;
    const tick = () => self.postMessage({ progress: ++done / ids.length });
    try { await (await navigator.storage.getDirectory()).removeEntry('exports', { recursive: true }); } catch {}
    if (o.format === 'jpg') {
      for (let i = 0; i < ids.length; i++) {
        const { bytes } = await pagePicture(ids[i], o.quality);
        const n = ids.length > 1 ? ` ${String(i + 1).padStart(String(ids.length).length, '0')}` : '';
        files.push({ name: `${o.title}${n}.jpg`, type: 'image/jpeg', blob: new Blob([bytes], { type: 'image/jpeg' }), size: bytes.length });
        tick();
      }
    } else {
      const chunk = o.format === 'pdf' && o.split > 0 ? o.split : ids.length, parts = Math.ceil(ids.length / chunk);
      for (let k = 0; k < parts; k++) {
        const name = `${o.title}${parts > 1 ? ` part ${k + 1}` : ''}.${o.format}`, type = o.format === 'pdf' ? 'application/pdf' : 'application/zip';
        out = await sink(`f${k}`);
        await (o.format === 'pdf' ? pdf : zip)(out, ids.slice(k * chunk, (k + 1) * chunk), o, tick);
        files.push({ name, type, ...out.close(type) });
      }
    }
    self.postMessage({ files });
  } catch (e) {
    out?.abort();
    self.postMessage({ err: e?.name === 'QuotaExceededError' ? 'There is not enough free space on this device' : e?.message || String(e) });
  }
};
