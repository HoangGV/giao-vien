// App state, the import queue and the processing queue.
import * as db from './db.js';
import { sniff } from './decode.js';
import { turnMarks } from '../core/marks.js';

export const bus = new EventTarget();
const say = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

/* settings (localStorage can be switched off, which must not stop the app) */
export function recall(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function keep(k, v) { try { localStorage.setItem(k, v); } catch {} }
export const prefs = { filter: 'smart', crop: true, keep: true, auto: true, size: 'fit', quality: 'high', langs: 'eng+vie', turn: 0, searchable: false, ...saved() };
function saved() { try { return JSON.parse(recall('scan-prefs') || '{}') || {}; } catch { return {}; } }
export const setPref = (k, v) => { prefs[k] = v; keep('scan-prefs', JSON.stringify(prefs)); };

/* workers */
class Crew {
  constructor(n, life = Infinity) { this.n = n; this.life = life; this.all = []; this.idle = []; this.queue = []; this.seq = 0; }
  spawn() {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { const j = w.job; w.job = null; if (++w.jobs >= this.life) this.retire(w); else this.idle.push(w); data.err ? j.no(new Error(data.err)) : j.ok(data.ok); this.pump(); };
    w.onerror = e => {
      e.preventDefault?.();
      const j = w.job; w.terminate();
      this.all = this.all.filter(x => x !== w); this.idle = this.idle.filter(x => x !== w);
      j?.no(new Error('This picture was too much for the browser')); if (j) this.pump();
    };
    w.jobs = 0; this.all.push(w); this.idle.push(w);
  }
  // Browsers are slow to hand back picture memory, so long batches get a fresh worker now and then.
  retire(w) { w.terminate(); this.all = this.all.filter(x => x !== w); }
  pump() {
    while (this.queue.length) {
      if (!this.idle.length) { if (this.all.length >= this.n) return; this.spawn(); }
      const w = this.idle.pop(), j = this.queue.shift();
      w.job = j;
      w.postMessage({ id: ++this.seq, op: j.op, arg: j.arg }, j.move || []);
    }
  }
  run(op, arg, move) { return new Promise((ok, no) => { this.queue.push({ op, arg, move, ok, no }); this.pump(); }); }
}
export const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
const lanes = isPhone ? 1 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) >> 1));
export const back = new Crew(lanes, 20), front = new Crew(1);

/* documents */
export const docs = new Map();
const locks = new Map();
export function editDoc(id, fn) {
  const next = (locks.get(id) || Promise.resolve()).then(async () => {
    const d = docs.get(id);
    if (!d) return;
    fn(d);
    d.updated = Date.now();
    await db.put('docs', d);
    say('doc', id);
  });
  locks.set(id, next.catch(() => {}));
  return next;
}
export async function newDoc(name) {
  const t = new Date(), z = v => String(v).padStart(2, '0');
  const d = { id: db.uid(), name: name || `Scan ${t.getDate()} ${t.toLocaleString('en', { month: 'short' })} ${z(t.getHours())}.${z(t.getMinutes())}`, created: Date.now(), updated: Date.now(), pages: [] };
  docs.set(d.id, d);
  await db.put('docs', d);
  say('doc', d.id);
  return d;
}
export async function removeDoc(id) {
  const d = docs.get(id);
  docs.delete(id);
  await db.del('docs', id);
  say('doc', id);
  return async undo => {
    if (undo) { docs.set(id, d); await db.put('docs', d); say('doc', id); }
    else await db.dropPages(d.pages);
  };
}

// Brings back a scan that was cleared away because its last page was deleted, when that delete is undone.
export async function reviveDoc(d) {
  if (docs.has(d.id)) return;
  docs.set(d.id, d);
  await db.put('docs', d);
  say('doc', d.id);
}

/* pages: cache of records for open documents */
export const pages = new Map();
export async function loadDoc(id) { for (const p of await db.pagesOf(id)) if (!pages.has(p.id)) pages.set(p.id, p); }
const blank = (doc, name, extra) => ({ id: db.uid(), doc, name, status: 'wait', kind: 'page', check: false, blur: false, maybe: null, quad: null, rot: 0, filter: prefs.filter === 'smart' ? 'auto' : prefs.filter, brightness: 0, contrast: 0, marks: [], w: 0, h: 0, ocr: null, v: 0, ...extra });
export const spec = p => ({ kind: p.kind, quad: p.quad, rot: p.rot, filter: p.filter, brightness: p.brightness, contrast: p.contrast, marks: p.marks });
export const srcKey = p => `${p.id}|${p.o || 0}|${p.rot}|${p.kind}|${JSON.stringify(p.quad)}`;
const SIDE = 3000, ORIG = 4000;

let full = false;
function failed(p, e) {
  const quota = e?.name === 'QuotaExceededError' || /quota|storage/i.test(e?.message || '');
  p.status = 'error';
  p.err = quota ? 'This device is out of space' : e?.message || 'Could not read this picture';
  if (quota && !full) { full = true; say('full'); }
  say('page', p.id);
}

/* progress over everything in flight */
export const job = { total: 0, done: 0 };
const begin = n => { if (job.done >= job.total) job.total = job.done = 0; job.total += n; say('job'); };
const step = () => { job.done++; say('job'); };
export const busy = () => job.done < job.total;

async function render(p) {
  for (;;) {
    const v = p.v, o = await db.blob(p.id, 'o');
    if (!o) throw new Error('The original picture is missing');
    const r = await back.run('process', { blob: o, spec: spec(p), maxSide: SIDE });
    if (p.v !== v) continue; // edited meanwhile, go again
    if (!docs.get(p.doc)?.pages.includes(p.id)) return;
    Object.assign(p, { w: r.w, h: r.h, status: 'ready', err: null });
    await db.savePage(p, { p: r.p, t: r.t });
    if (p.v !== v) continue; // edited while it was being saved
    say('page', p.id);
    return;
  }
}
const working = new Map();
export function reprocess(p, change, keepText) {
  Object.assign(p, change);
  p.v++; p.status = 'wait';
  if (!keepText) p.ocr = null;
  say('page', p.id);
  if (working.has(p.id)) return working.get(p.id);
  begin(1);
  const j = db.savePage(p).then(() => render(p)).catch(e => failed(p, e)).finally(() => { working.delete(p.id); step(); });
  working.set(p.id, j);
  return j;
}
export const settled = ids => Promise.all(ids.map(id => working.get(id)));

// If originals were cleared, the finished page becomes the new starting point for edits.
export async function ensureOriginal(p) {
  if (await db.blob(p.id, 'o')) return;
  Object.assign(p, { quad: null, maybe: null, check: false, rot: 0, filter: 'original', brightness: 0, contrast: 0, marks: [], o: (p.o || 0) + 1 });
  await db.savePage(p, { o: await db.blob(p.id, 'p') });
}
export async function turn(p) {
  if (!p.w && p.status === 'error') return; // never read, so there is nothing to turn
  if (p.w) await ensureOriginal(p);
  // Width and height swap at once, so marks keep their size when a page is turned twice in a row.
  return reprocess(p, { rot: (p.rot + 1) % 4, marks: turnMarks(p.marks, p.w / p.h), w: p.h, h: p.w });
}

/* import */
const waitingFiles = [];
let feeding = 0;
// Each page being read keeps its own place in `working` until it is finished. A long PDF used to hold
// its first page until the last one was done, and a change made to it meanwhile was never drawn.
const p_done = new Map();
const hold = p => working.set(p.id, new Promise(ok => { p_done.set(p.id, ok); }));
const letGo = p => { const f = p_done.get(p.id); if (f) { p_done.delete(p.id); working.delete(p.id); f(); } };
export async function addFiles(files, docId, opt = {}) {
  files = [...files];
  if (!files.length) return;
  full = false;
  const items = files.map(f => { const p = blank(docId, f.name || 'Photo'); return { f, p, opt, all: [p] }; });
  begin(items.length);
  for (const { p } of items) { pages.set(p.id, p); hold(p); }
  await editDoc(docId, d => d.pages.splice(opt.at ?? d.pages.length, 0, ...items.map(i => i.p.id)));
  waitingFiles.push(...items);
  feed();
  return items.map(i => i.p);
}
function feed() {
  while (feeding < lanes && waitingFiles.length) {
    feeding++;
    const it = waitingFiles.shift();
    bring(it).catch(e => it.all.forEach(q => p_done.has(q.id) && failed(q, e))).finally(() => { feeding--; it.all.forEach(letGo); step(); feed(); });
  }
}
const alive = p => docs.get(p.doc)?.pages.includes(p.id);
// Only the page itself can draw an SVG, so it becomes a PNG before the workers see it.
async function drawn(f) {
  const u = URL.createObjectURL(new Blob([f], { type: 'image/svg+xml' })), img = new Image();
  try {
    img.src = u; await img.decode();
    const w = img.naturalWidth || 1600, h = img.naturalHeight || 1200, s = Math.min(6, 2400 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/png'));
    c.width = c.height = 0;
    return new File([b], f.name || 'Drawing', { type: 'image/png' });
  } catch { throw new Error('This drawing could not be read'); } finally { URL.revokeObjectURL(u); }
}
async function bring(it) {
  const { p, opt } = it;
  let f = it.f;
  if (!alive(p)) return;
  let kind = await sniff(f);
  if (kind === 'pdf') return bringPdf(f, it);
  if (kind === 'svg') { f = await drawn(f); kind = 'png'; }
  const n = kind === 'tiff' ? (await back.run('count', { file: f })).n : 1;
  for (let i = 1; i < n; i++) { const q = blank(p.doc, `${p.name} (${i + 1})`); pages.set(q.id, q); hold(q); it.all.push(q); }
  if (n > 1) await editDoc(p.doc, d => d.pages.splice(d.pages.indexOf(p.id) + 1, 0, ...it.all.slice(1).map(q => q.id)));
  for (const [i, q] of it.all.entries()) {
    const v = q.v, r = await back.run('ingest', { file: f, kind, index: i, crop: opt.hint !== undefined || prefs.crop, side: ORIG, maxSide: SIDE, hint: opt.hint, filter: q.chosen || prefs.filter !== 'smart' ? q.filter : null });
    if (alive(q)) {
      const edited = q.v !== v || q.rot || (q.chosen && q.filter !== r.filter); // changed while it was being read
      Object.assign(q, { quad: r.quad, kind: r.guess, check: r.check, blur: r.blur && !opt.kept, maybe: r.maybe, filter: q.chosen ? q.filter : r.filter });
      if (edited) { await db.savePage(q, { o: r.o }); await render(q); }
      else {
        Object.assign(q, { w: r.w, h: r.h, status: 'ready', err: null });
        await db.savePage(q, { o: r.o, p: r.p, t: r.t });
        if (q.v !== v) await render(q); else say('page', q.id);
      }
    }
    letGo(q);
  }
}
async function bringPdf(f, it) {
  const first = it.p, lib = await import('../vendor/pdf/pdf.min.mjs'), at = new URL('../vendor/pdf/', import.meta.url).href;
  lib.GlobalWorkerOptions.workerSrc = at + 'pdf.worker.min.mjs';
  const pdf = await lib.getDocument({ data: await f.arrayBuffer(), cMapUrl: at + 'cmaps/', cMapPacked: true, standardFontDataUrl: at + 'standard_fonts/', wasmUrl: at + 'wasm/', isEvalSupported: false }).promise
    .catch(e => { throw new Error(e?.name === 'PasswordException' ? 'This PDF is locked with a password' : 'This PDF could not be read'); });
  const list = it.all;
  for (let i = 1; i < pdf.numPages; i++) { const q = blank(first.doc, `${f.name} (${i + 1})`); pages.set(q.id, q); hold(q); list.push(q); }
  list.forEach(q => { q.filter = 'original'; });
  if (list.length > 1) await editDoc(first.doc, d => d.pages.splice(d.pages.indexOf(first.id) + 1, 0, ...list.slice(1).map(q => q.id)));
  for (const [i, q] of list.entries()) {
    if (alive(q)) {
      const pg = await pdf.getPage(i + 1), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(6, 2339 / Math.max(v.width, v.height)) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await pg.render({ canvas: c, viewport: vp }).promise;
      const o = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
      c.width = c.height = 0; pg.cleanup();
      await db.savePage(q, { o });
      await render(q);
    }
    letGo(q);
  }
  await pdf.loadingTask.destroy();
}
export async function replacePage(p, file, hint, kept) {
  let kind = await sniff(file);
  if (kind === 'pdf') throw new Error('Choose a picture here. A PDF can be added as new pages instead.');
  if (kind === 'svg') { file = await drawn(file); kind = 'png'; }
  const r = await back.run('ingest', { file, kind, index: 0, crop: hint !== undefined || prefs.crop, side: ORIG, maxSide: SIDE, hint });
  if (prefs.filter === 'smart') p.filter = r.filter;
  Object.assign(p, { quad: r.quad, kind: r.guess, check: r.check, blur: r.blur && !kept, maybe: r.maybe, rot: 0, marks: [], o: (p.o || 0) + 1 });
  await db.savePage(p, { o: r.o });
  return reprocess(p, {});
}
export async function addReady(docId, at, o, extra) {
  const p = blank(docId, 'Page', { filter: 'original', ...extra });
  pages.set(p.id, p);
  await db.savePage(p, { o });
  await editDoc(docId, d => d.pages.splice(at, 0, p.id));
  await reprocess(p, {});
  return p;
}
export async function copyPage(p, docId, at) {
  await settled([p.id]);
  const q = { ...structuredClone(p), id: db.uid(), doc: docId };
  const [o, f, t] = await Promise.all(['o', 'p', 't'].map(k => db.blob(p.id, k)));
  pages.set(q.id, q);
  await db.savePage(q, { o, p: f, t });
  await editDoc(docId, d => d.pages.splice(at ?? d.pages.length, 0, q.id));
}

/* Only one tab may work on the scans at a time: two would overwrite each other's changes.
   Resolves once this tab may start; onlost runs if another tab takes over. */
export function claim(steal, onlost) {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise(ok => {
    navigator.locks.request('scanner-t3', steal ? { steal: true } : { ifAvailable: true }, lock => { ok(!!lock); return lock ? new Promise(() => {}) : null; }).catch(onlost);
  });
}
/* start-up: tidy anything a closed tab left behind, finish what was half done */
export async function boot() {
  for (const d of await db.all('docs')) docs.set(d.id, d);
  const listed = new Set([...docs.values()].flatMap(d => d.pages));
  const recs = await db.all('pages'), have = new Set(recs.map(p => p.id));
  const lost = recs.filter(p => !listed.has(p.id)).map(p => p.id);
  if (lost.length) await db.dropPages(lost);
  for (const d of docs.values()) if (d.pages.some(id => !have.has(id))) await editDoc(d.id, x => { x.pages = x.pages.filter(id => have.has(id)); });
  for (const p of recs) if (listed.has(p.id) && p.status !== 'ready') { pages.set(p.id, p); reprocess(p, {}, true); }
}
addEventListener('beforeunload', e => { if (waitingFiles.length || feeding) e.preventDefault(); });
