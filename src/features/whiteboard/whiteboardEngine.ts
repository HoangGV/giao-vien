// @ts-nocheck
/* GV Star Whiteboard Engine (modernized Dec 2026)
 * - Dynamic pdfjs-dist v6 ESM + /pdfjs/pdf.worker.min.mjs
 * - AbortController & full React SPA teardown
 * - Synced with GV Star Light/Dark theme & system browser fonts
 */

export interface WhiteboardMountOptions {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGoHome: () => void;
}

export interface WhiteboardController {
  setTheme: (theme: 'light' | 'dark') => void;
  flushSave: () => Promise<void>;
  destroy: () => void;
}

export function mountWhiteboard(
  root: HTMLElement,
  options: WhiteboardMountOptions
): WhiteboardController {

const DB_NAME = 'gv-star-whiteboard';
const DB_VER  = 1;
const PREFS_KEY = 'gv-star:whiteboard:prefs:v1';
const LOCAL_MEDIA = 'local:';

/* Size ceilings for files kept in this browser. Browsers share a storage
   allowance between every site, so very large files are refused politely. */
const MEDIA_LIMITS = { image: 50, audio: 50, video: 90 };

/* Boxes that hold something playable. They behave like a picture on the board —
   move, resize, send to back, delete — but the canvas only draws their card and
   a real player is floated over it (see the MEDIA LAYER section). */
const PLAYABLE = { video: 1, audio: 1, embed: 1 };
const isPlayable = (o) => !!(o && PLAYABLE[o.type]);

/* Pull an 11-character YouTube id out of a bare id or any common YouTube URL.
   Only the id is ever stored, so a board can never carry arbitrary embed markup.
   Same rule as quizzes and Watch & Practice — see public/video-embed.js. */
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
function parseYouTubeId(input) {
  const value = String(input || '').trim();
  if (!value) return null;
  if (YOUTUBE_ID_RE.test(value)) return value;
  let url;
  try { url = new URL(value.includes('://') ? value : 'https://' + value); }
  catch (e) { return null; }
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1);
    return YOUTUBE_ID_RE.test(id) ? id : null;
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com' && host !== 'm.youtube.com') return null;
  const v = url.searchParams.get('v');
  if (v && YOUTUBE_ID_RE.test(v)) return v;
  const m = url.pathname.match(/\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

const SNAP_MIN_GAP_MS = 90 * 1000;
const SNAP_PER_DOC    = 12;
const HOT_DOCS        = 2;

/* ---------------------------------------------------------------- helpers */
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const ac = new AbortController();
const sig = ac.signal;
let destroyed = false;
const byId = (id) => root.querySelector("#" + id);
const $  = (s, r) => (r || root).querySelector(s);
const $$ = (s, r) => Array.from((r || root).querySelectorAll(s));
function dataUrlToBlob(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("Invalid data URL");
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const mimeMatch = header.match(/^data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
  if (/;base64/i.test(header)) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = isMac ? '⌘' : 'Ctrl';
const nowMs = () => Date.now();
const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}
function fmtWhen(ts) {
  const d = new Date(ts), diff = (Date.now() - ts) / 1000;
  if (diff < 60) return 'vừa xong';
  if (diff < 3600) return Math.floor(diff / 60) + ' phút trước';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  if (d >= today) return 'Hôm nay ' + time;
  const yest = new Date(today.getTime() - 86400000);
  if (d >= yest) return 'Hôm qua ' + time;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) + ' ' + time;
}

/* ============================================================================
   PREFERENCES
   ========================================================================== */
const prefs = {
  theme: 'light',
  grid: 'dots',
  paper: 'light',
  color: '#1b1f27',
  highColor: '#ffe066',
  stickyColor: '#ffe57f',
  penWidth: 4,
  highWidth: 20,
  eraserSize: 2,
  eraserRadius: null,
  textSize: 28,
  fill: false,
  chime: true,
  timerSize: 46,
  names: '',
  stylebarCollapsed: false,
  stylebarX: null,
  stylebarY: null,
};
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch (e) {}
prefs.theme = options.theme;
let prefsTimer = null;
function savePrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }, 250);
}

/* ============================================================================
   LOCAL CACHE (IndexedDB)
   ========================================================================== */
let db = null;
let dbBroken = false;

function openDB() {
  return new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VER); }
    catch (e) { return reject(e); }
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('boards')) {
        const s = d.createObjectStore('boards', { keyPath: 'id' });
        s.createIndex('classId', 'classId', { unique: false });
      }
      if (!d.objectStoreNames.contains('snaps')) {
        const s = d.createObjectStore('snaps', { keyPath: 'id' });
        s.createIndex('docId', 'docId', { unique: false });
      }
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('media')) d.createObjectStore('media', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}
function tx(stores, mode) { return db.transaction(stores, mode); }
function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function txDone(t) { return new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('aborted')); }); }
async function idbAll(store)       { return reqP(tx([store], 'readonly').objectStore(store).getAll()); }
async function idbPut(store, val)  { const t = tx([store], 'readwrite'); t.objectStore(store).put(val); return txDone(t); }
async function idbDel(store, key)  { const t = tx([store], 'readwrite'); t.objectStore(store).delete(key); return txDone(t); }
async function idbGet(store, key)  { return reqP(tx([store], 'readonly').objectStore(store).get(key)); }
async function idbByIndex(store, index, value) {
  return new Promise((res, rej) => {
    const r = tx([store], 'readonly').objectStore(store).index(index).getAll(IDBKeyRange.only(value));
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}

/* ============================================================================
   WORKSPACE STATE
   ========================================================================== */
const ws = {
  docs: [],
  activeId: null,
  loaded: false,
  classId: '',
  className: '',
  online: true,
  readOnly: false,      // nothing on this board may be changed
  role: 'teacher',      // the person at this browser owns every board
  user: null,
  manageBoards: true,
  libraryMode: false,
  publicTemplate: false,
};

/* What the person looking at this board is allowed to do with it.
   - a teacher owns the class boards outright
   - a student may draw only when the teacher has shared the board for it, and
     in "copy" mode their drawing goes to their own version of the board */
const SHARE_LABELS = {
  private: 'Only you',
  view:    'Students can look',
  copy:    'Students draw on their own copy',
  shared:  'Whole class draws on this board',
};
function boardShareMode(d) { return (d && d.shareMode) || 'private'; }
function canEditBoard(d) {
  if (!d) return false;
  if (d.isStudentCopy) return false;   // a student's copy is opened to read, not to mark
  if (ws.role === 'teacher') return true;
  if (ws.role !== 'student') return false;
  const mode = boardShareMode(d);
  return mode === 'copy' || mode === 'shared';
}
function boardIsEditable() {
  return Boolean(canEditBoard(activeDoc()) && !ws.readOnly);
}

function activeDoc() { return ws.docs.find(d => d.id === ws.activeId) || null; }
function docById(id) { return ws.docs.find(d => d.id === id) || null; }

const BOARD_COLORS = ['#4168e1', '#15803d', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#64748b'];

function makeDoc(name, color) {
  const n = ws.docs.length;
  return {
    id: uid(),
    name: name || `Bảng ${n + 1}`,
    color: color || BOARD_COLORS[n % BOARD_COLORS.length],
    zoom: 1,
    pan: { x: 0, y: 0 },
    objects: [],
    createdAt: nowMs(),
    updatedAt: nowMs(),
  };
}

/* --------------------------------------------------------------- sanitise */
const PERSIST_SKIP = { bmp: 1, _bounds: 1, _path: 1, _cache: 1, _sel: 1, _idx: 1 };
function cleanObject(o) {
  const c = {};
  for (const k in o) {
    if (PERSIST_SKIP[k]) continue;
    const v = o[k];
    if (v === undefined || typeof v === 'function') continue;
    c[k] = v;
  }
  return c;
}
function docObjects(d) {
  // a text box someone opened and never typed into is not worth keeping
  return d.objects.filter(o => !(o.type === 'text' && !String(o.text || '').trim())).map(cleanObject);
}
function docRecord(d) {
  return {
    id: d.id, classId: cacheKey(), name: d.name, color: d.color, position: Math.max(0, ws.docs.indexOf(d)),
    libraryItemId: d.libraryItemId || '',
    libraryVersion: d.libraryVersion || '',
    shareMode: boardShareMode(d), serverKnown: !!d.serverKnown,
    zoom: d.zoom, pan: { x: d.pan.x, y: d.pan.y },
    objects: docObjects(d),
    createdAt: d.createdAt, updatedAt: d.updatedAt,
  };
}

/* ============================================================================
   PICTURES
   ----------------------------------------------------------------------------
   Uploaded once to the class media store, then referenced by URL. Decoded only
   for the board in front of you, and released when you move on.
   ========================================================================== */
const assetCache = new Map();   // src -> { bmp, mips, loading, bytes }

/* A content fingerprint, sent with the upload. If this teacher already has a file
   with the same fingerprint and the same size, the server hands back the address
   it already has and nothing is uploaded at all — so dropping the same listening
   clip on two boards costs one copy, not two. Hashing a 90 MB video takes a moment,
   so anything larger than this is uploaded without the check rather than making the
   teacher wait twice. */
const FINGERPRINT_LIMIT = 120 * 1024 * 1024;
async function fileFingerprint(blob) {
  if (!blob || blob.size > FINGERPRINT_LIMIT) return '';
  if (!(crypto && crypto.subtle && crypto.subtle.digest)) return '';
  try {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) { return ''; }
}

/* Keeps a picture, a video or an audio file in this browser and returns its
   `local:<id>` address. The address is all a board ever stores — never the bytes —
   so the same clip on two boards costs one copy. */
async function uploadMedia(blob, filename, kind) {
  if (!db || dbBroken) {
    throw new Error('This browser is not letting the whiteboard keep files (often Private Browsing), so pictures and media cannot be added here.');
  }
  const hash = await fileFingerprint(blob);
  const id = hash ? 'h' + hash.slice(0, 40) : 'u' + uid();
  let reused = false;
  if (hash) { try { reused = !!(await idbGet('media', id)); } catch (e) {} }
  if (!reused) {
    try {
      await idbPut('media', { id, blob, type: blob.type || '', name: String(filename || '').slice(0, 120), kind: kind || 'image', size: blob.size, at: nowMs() });
    } catch (e) {
      throw new Error(e && e.name === 'QuotaExceededError'
        ? 'This browser has no room left for whiteboard files. Back up everything, close old boards, then try again.'
        : 'That file could not be kept in this browser.');
    }
  }
  sessionMedia.add(LOCAL_MEDIA + id);
  return { url: LOCAL_MEDIA + id, reused, size: blob.size, mime: blob.type };
}

async function uploadImage(blob, filename) {
  return (await uploadMedia(blob, filename, 'image')).url;
}

const sessionMedia = new Set();   // files used since this page opened: never tidied away
const mediaURLs = new Map();      // local:<id> -> object URL for players
async function mediaBlob(src) {
  if (typeof src === 'string' && src.startsWith(LOCAL_MEDIA)) {
    if (!db || dbBroken) return null;
    sessionMedia.add(src);
    try { const rec = await idbGet('media', src.slice(LOCAL_MEDIA.length)); return rec ? rec.blob : null; }
    catch (e) { return null; }
  }
  try { const res = await fetch(src); return res.ok ? await res.blob() : null; }
  catch (e) { return null; }
}
async function mediaURL(src) {
  if (!(typeof src === 'string' && src.startsWith(LOCAL_MEDIA))) return src || '';
  if (mediaURLs.has(src)) return mediaURLs.get(src);
  const blob = await mediaBlob(src);
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  mediaURLs.set(src, url);
  return url;
}

/* Files nobody points at any more (the board was closed, the picture deleted)
   are tidied away a little after start-up. Anything used since this page
   opened is left alone, so Undo can always bring a picture back. */
async function tidyMedia() {
  if (!db || dbBroken) return;
  try {
    const used = new Set(sessionMedia);
    const note = (o) => { for (const k of ['src', 'poster']) if (typeof o[k] === 'string' && o[k].startsWith(LOCAL_MEDIA)) used.add(o[k]); };
    for (const d of ws.docs) for (const o of d.objects) note(o);
    for (const rec of await idbAll('boards')) for (const o of (rec.objects || [])) note(o);
    for (const rec of await idbAll('snaps')) for (const o of (rec.objects || [])) note(o);
    const keys = await reqP(tx(['media'], 'readonly').objectStore('media').getAllKeys());
    const t = tx(['media'], 'readwrite');
    let n = 0;
    for (const id of keys) if (!used.has(LOCAL_MEDIA + id)) { t.objectStore('media').delete(id); n++; }
    await txDone(t);
    if (n) console.info('[whiteboard] tidied', n, 'unused file(s)');
  } catch (e) {}
}

async function decodeAsset(src) {
  if (!src) return null;
  let entry = assetCache.get(src);
  if (entry && entry.bmp) return entry.bmp;
  if (entry && entry.loading) return entry.loading;

  const load = (async () => {
    try {
      const blob = await mediaBlob(src);
      if (!blob) return null;
      let bmp = null;
      try {
        bmp = await createImageBitmap(blob);
      } catch (e) {
        const url = URL.createObjectURL(blob);
        bmp = await new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
          im.onerror = (err) => { URL.revokeObjectURL(url); reject(err); };
          im.src = url;
        });
      }
      const e2 = assetCache.get(src) || {};
      e2.bmp = bmp; e2.bytes = blob.size; e2.loading = null;
      assetCache.set(src, e2);
      return bmp;
    } catch (e) {
      const e2 = assetCache.get(src) || {};
      e2.loading = null;
      assetCache.set(src, e2);
      return null;
    }
  })();

  entry = assetCache.get(src) || {};
  entry.loading = load;
  assetCache.set(src, entry);
  return load;
}

/* Pre-scaled copies, so drawImage never resamples a full PDF page every frame. */
const MIP_SCALES = [0.5, 0.25, 0.125];
function imageSource(src, bmp, targetW) {
  if (!(targetW < bmp.width * 0.85) || bmp.width < 700) return bmp;
  const e = assetCache.get(src);
  if (!e) return bmp;
  if (!e.mips) e.mips = {};
  let scale = MIP_SCALES[0];
  for (const s of MIP_SCALES) { if (targetW <= bmp.width * s) scale = s; }
  const key = String(scale);
  if (!e.mips[key]) {
    try {
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(bmp.width * scale));
      cv.height = Math.max(1, Math.round(bmp.height * scale));
      const c2 = cv.getContext('2d');
      c2.imageSmoothingQuality = 'high';
      c2.drawImage(bmp, 0, 0, cv.width, cv.height);
      e.mips[key] = cv;
    } catch (err) { e.mips[key] = bmp; }
  }
  return e.mips[key];
}

function docAssetIds(d) {
  const s = new Set();
  for (const o of d.objects) {
    if (o.type === 'image' && o.src) s.add(o.src);
    // A video's still is an ordinary picture and loads and releases like one.
    // The video itself is never decoded here — the player streams it on demand.
    else if (o.type === 'video' && o.poster) s.add(o.poster);
  }
  return s;
}

let hotDocs = [];
async function ensureDocAssets(d, onProgress) {
  if (!d) return;
  const ids = Array.from(docAssetIds(d));
  let done = 0;
  for (const src of ids) {
    await decodeAsset(src);
    done++;
    if (onProgress) onProgress(done, ids.length);
    requestRender('main');
  }
  hotDocs = [d.id].concat(hotDocs.filter(x => x !== d.id)).slice(0, HOT_DOCS);
  releaseColdBitmaps();
}
function releaseColdBitmaps() {
  const keep = new Set();
  for (const id of hotDocs) {
    const d = docById(id);
    if (d) for (const a of docAssetIds(d)) keep.add(a);
  }
  for (const [src, e] of assetCache) {
    if (keep.has(src)) continue;
    if (e.bmp && e.bmp.close) { try { e.bmp.close(); } catch (err) {} }
    e.bmp = null; e.mips = null; e.loading = null;
  }
}
function decodedBitmapBytes() {
  let n = 0;
  for (const [, e] of assetCache) {
    if (e.bmp) n += (e.bmp.width * e.bmp.height * 4);
    if (e.mips) for (const k in e.mips) { const m = e.mips[k]; if (m && m !== e.bmp) n += m.width * m.height * 4; }
  }
  return n;
}

/* ============================================================================
   SAVING  —  to this browser (IndexedDB)
   ========================================================================== */
const dirtyDocs = new Set();
const pendingServer = new Set();
let saveTimer = null, saveMaxTimer = null, saving = false, saveQueued = false;
const lastSnapAt = new Map();

function setSaveState(state, note) {
  const el = byId('save-status');
  if (!el) return;
  el.dataset.state = state;
  const txt = el.querySelector('.txt');
  if (txt) {
    txt.textContent = note || (
      state === 'saving' ? 'Đang lưu…' :
      state === 'error' ? 'Chưa lưu được' :
      state === 'readonly' ? 'Chỉ xem' :
      'Đã lưu trên máy');
  }
  el.title =
    state === 'error' ? 'Trình duyệt đang chặn lưu trữ cục bộ (thường do ẩn danh). Hãy chọn Lưu bảng thành tệp để giữ lại.' :
    'Tự động lưu trên trình duyệt này. Bạn có thể chọn Lưu bảng thành tệp hoặc Sao lưu tất cả bất kỳ lúc nào.';
}

function touch(docId) {
  const d = docId ? docById(docId) : activeDoc();
  if (!d) return;
  if (!canEditBoard(d)) return;   // a view-only board never queues a save
  d.updatedAt = nowMs();
  dirtyDocs.add(d.id);
  pendingServer.add(d.id);
  scheduleSave();
}
function touchMeta() {
  if (!ws.manageBoards) return;   // only the teacher owns the order and names
  for (const d of ws.docs) { dirtyDocs.add(d.id); pendingServer.add(d.id); }
  scheduleSave();
}

function scheduleSave() {
  setSaveState('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 700);
  if (!saveMaxTimer) saveMaxTimer = setTimeout(flushSave, 3000);
}

async function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  clearTimeout(saveMaxTimer); saveMaxTimer = null;
  if (saving) { saveQueued = true; return; }
  if (!dirtyDocs.size && !pendingServer.size) { setSaveState(ws.online ? 'saved' : 'offline'); return; }
  saving = true;

  // 1. the local copy, so a crash or a closed laptop never loses the lesson
  const localIds = Array.from(dirtyDocs);
  dirtyDocs.clear();
  if (db && !dbBroken) {
    try {
      const t = tx(['boards'], 'readwrite');
      for (const id of localIds) {
        const d = docById(id);
        if (d) t.objectStore('boards').put(docRecord(d));
      }
      await txDone(t);
    } catch (e) {
      console.warn('[whiteboard] local cache write failed', e);
      dbBroken = true;
    }
  }

  pendingServer.clear();
  if (dbBroken) {
    setSaveState('error');
  } else {
    setSaveState('saved');
    for (const id of localIds) maybeSnapshot(id);
  }

  saving = false;
  if (saveQueued) { saveQueued = false; scheduleSave(); }
}

/* --------------------------------------------------------------- snapshots */
async function maybeSnapshot(docId) {
  const d = docById(docId);
  if (!d || !db || dbBroken) return;
  const last = lastSnapAt.get(docId) || 0;
  if (nowMs() - last < SNAP_MIN_GAP_MS) return;
  lastSnapAt.set(docId, nowMs());
  try {
    const t = tx(['snaps'], 'readwrite');
    t.objectStore('snaps').put({
      id: uid(), docId, at: nowMs(), name: d.name,
      count: d.objects.length,
      zoom: d.zoom, pan: { x: d.pan.x, y: d.pan.y },
      objects: docObjects(d),
    });
    await txDone(t);
    trimSnapshots(docId);
  } catch (e) {}
}
async function trimSnapshots(docId) {
  try {
    const all = (await idbByIndex('snaps', 'docId', docId)).sort((a, b) => b.at - a.at);
    const extra = all.slice(SNAP_PER_DOC);
    if (!extra.length) return;
    const t = tx(['snaps'], 'readwrite');
    for (const s of extra) t.objectStore('snaps').delete(s.id);
    await txDone(t);
  } catch (e) {}
}
async function listSnapshots(docId) {
  try { return (await idbByIndex('snaps', 'docId', docId)).sort((a, b) => b.at - a.at); }
  catch (e) { return []; }
}

/* ============================================================================
   LOADING
   ========================================================================== */
function normaliseDoc(raw, fallbackIndex) {
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  return {
    id: raw.id,
    name: raw.name || `Bảng ${fallbackIndex + 1}`,
    color: raw.color || BOARD_COLORS[fallbackIndex % BOARD_COLORS.length],
    position: Number.isFinite(Number(raw.position)) ? Number(raw.position) : fallbackIndex,
    shareMode: raw.shareMode || 'private',
    hasOwnCopy: !!raw.hasOwnCopy,
    studentCopies: Number(raw.studentCopies) || 0,
    serverKnown: !!raw.serverKnown,
    libraryItemId: raw.libraryItemId || '',
    libraryVersion: raw.libraryVersion || '',
    zoom: Number.isFinite(Number(data.zoom)) ? clamp(Number(data.zoom), 0.02, 8) : 1,
    pan: data.pan && Number.isFinite(Number(data.pan.x)) ? { x: Number(data.pan.x), y: Number(data.pan.y) } : { x: 0, y: 0 },
    objects: Array.isArray(data.objects) ? data.objects.filter(Boolean) : [],
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : (raw.createdAt ? new Date(raw.createdAt).getTime() || nowMs() : nowMs()),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : (raw.updatedAt ? new Date(raw.updatedAt).getTime() || nowMs() : nowMs()),
  };
}

async function loadWorkspace() {
  try { db = await openDB(); }
  catch (e) { console.warn('[whiteboard] no local storage', e); dbBroken = true; }

  let local = [];
  if (db && !dbBroken) {
    try { local = (await idbByIndex('boards', 'classId', cacheKey())) || []; } catch (e) {}
  }
  if (local.length) {
    ws.docs = local
      .map((raw, i) => normaliseDoc(raw, i))
      .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
  } else {
    ws.docs = [makeDoc('Bảng 1')];
    dirtyDocs.add(ws.docs[0].id);
  }
  ws.activeId = (prefs.lastBoard && ws.docs.some(d => d.id === prefs.lastBoard)) ? prefs.lastBoard : ws.docs[0].id;
  ws.loaded = true;
  return { ok: true, hadLocal: local.length > 0 };
}

/* Every board in this browser lives under one key. */
function cacheKey() { return 'local'; }

/* ============================================================================
   GEOMETRY
   ========================================================================== */
function normRect(o) {
  let { x, y, w, h } = o;
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  return { x, y, w, h };
}

function textMetrics(o) {
  const c = measureCtx;
  c.font = fontFor(o);
  const lines = String(o.text || '').split('\n');
  let w = 0;
  for (const l of lines) w = Math.max(w, c.measureText(l || ' ').width);
  const lh = (o.size || 24) * 1.28;
  return { w, h: lines.length * lh, lines, lh };
}
function fontFor(o) {
  const weight = o.bold ? '700' : '400';
  const style = o.italic ? 'italic ' : '';
  return `${style}${weight} ${o.size || 24}px ${o.font || 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'}`;
}

function bounds(o) {
  switch (o.type) {
    case 'path': {
      if (!o.pts || !o.pts.length) return { x: 0, y: 0, w: 0, h: 0 };
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const p of o.pts) { if (p.x < a) a = p.x; if (p.y < b) b = p.y; if (p.x > c) c = p.x; if (p.y > d) d = p.y; }
      const pad = (o.width || 3) / 2;
      return { x: a - pad, y: b - pad, w: (c - a) + pad * 2, h: (d - b) + pad * 2 };
    }
    case 'line': case 'arrow': {
      const pad = (o.width || 3) / 2 + 2;
      return { x: Math.min(o.x1, o.x2) - pad, y: Math.min(o.y1, o.y2) - pad,
               w: Math.abs(o.x2 - o.x1) + pad * 2, h: Math.abs(o.y2 - o.y1) + pad * 2 };
    }
    case 'link': {
      const p = linkPoints(o);
      const pad = (o.width || 2) / 2 + 6;
      return { x: Math.min(p.a.x, p.b.x) - pad, y: Math.min(p.a.y, p.b.y) - pad,
               w: Math.abs(p.b.x - p.a.x) + pad * 2, h: Math.abs(p.b.y - p.a.y) + pad * 2 };
    }
    case 'text': {
      const m = textMetrics(o);
      return { x: o.x, y: o.y, w: Math.max(m.w, 8), h: Math.max(m.h, (o.size || 24)) };
    }
    default: return normRect(o);
  }
}
function centerOf(o) { const b = bounds(o); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function rectContains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y &&
         inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}
function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  const cx = x1 + t * dx, cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/* Real-geometry hit testing: clicking inside an unfilled rectangle should not
   grab it, and a pen stroke should only be caught near the ink itself. */
function hitObject(o, x, y, tol) {
  const b = bounds(o);
  if (x < b.x - tol || x > b.x + b.w + tol || y < b.y - tol || y > b.y + b.h + tol) return false;
  const t = tol + (o.width || 2) / 2;
  switch (o.type) {
    case 'path': {
      const p = o.pts;
      if (p.length === 1) return Math.hypot(p[0].x - x, p[0].y - y) <= t + 3;
      for (let i = 1; i < p.length; i++) if (distToSeg(x, y, p[i - 1].x, p[i - 1].y, p[i].x, p[i].y) <= t) return true;
      return false;
    }
    case 'line': case 'arrow':
      return distToSeg(x, y, o.x1, o.y1, o.x2, o.y2) <= t;
    case 'link': {
      const p = linkPoints(o);
      if (o.style === 'curve') {
        const pts = bezierPoints(p.a, p.b, 14);
        for (let i = 1; i < pts.length; i++) if (distToSeg(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= t + 2) return true;
        return false;
      }
      return distToSeg(x, y, p.a.x, p.a.y, p.b.x, p.b.y) <= t + 2;
    }
    case 'rect': {
      const r = normRect(o);
      if (o.fill) return true;
      const inX = x >= r.x - t && x <= r.x + r.w + t;
      const inY = y >= r.y - t && y <= r.y + r.h + t;
      const nearV = Math.abs(x - r.x) <= t || Math.abs(x - (r.x + r.w)) <= t;
      const nearH = Math.abs(y - r.y) <= t || Math.abs(y - (r.y + r.h)) <= t;
      return (inX && nearH) || (inY && nearV);
    }
    case 'ellipse': {
      const r = normRect(o);
      const rx = r.w / 2, ry = r.h / 2;
      if (rx <= 0 || ry <= 0) return false;
      const nx = (x - (r.x + rx)) / rx, ny = (y - (r.y + ry)) / ry;
      const d = nx * nx + ny * ny;
      if (o.fill) return d <= 1.04;
      const inner = Math.max(0, 1 - t / Math.min(rx, ry)) ** 2;
      const outer = (1 + t / Math.min(rx, ry)) ** 2;
      return d >= inner && d <= outer;
    }
    case 'triangle': {
      const r = normRect(o);
      const A = { x: r.x + r.w / 2, y: r.y }, B = { x: r.x + r.w, y: r.y + r.h }, C = { x: r.x, y: r.y + r.h };
      if (o.fill && pointInTri(x, y, A, B, C)) return true;
      return distToSeg(x, y, A.x, A.y, B.x, B.y) <= t ||
             distToSeg(x, y, B.x, B.y, C.x, C.y) <= t ||
             distToSeg(x, y, C.x, C.y, A.x, A.y) <= t;
    }
    default: return true;   // text, sticky, node, pictures and players use their box
  }
}
function pointInTri(px, py, a, b, c) {
  const d1 = (px - b.x) * (a.y - b.y) - (a.x - b.x) * (py - b.y);
  const d2 = (px - c.x) * (b.y - c.y) - (b.x - c.x) * (py - c.y);
  const d3 = (px - a.x) * (c.y - a.y) - (c.x - a.x) * (py - a.y);
  const neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(neg && pos);
}
function bezierPoints(a, b, n) {
  const mx = a.x + (b.x - a.x) / 2;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({
      x: u * u * u * a.x + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * b.y,
    });
  }
  return out;
}

/* ------------------------------------------------------------------- links */
const LINKABLE = { rect: 1, ellipse: 1, triangle: 1, sticky: 1, node: 1, text: 1, image: 1, video: 1, audio: 1, embed: 1 };
function isLinkable(o) { return !!(o && LINKABLE[o.type]); }

function edgePoint(o, toward) {
  const b = bounds(o);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const dx = toward.x - cx, dy = toward.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const hw = b.w / 2 || 1, hh = b.h / 2 || 1;
  const sx = dx ? hw / Math.abs(dx) : Infinity;
  const sy = dy ? hh / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}
function linkPoints(o) {
  const d = activeDoc();
  const from = o.fromId && d ? d.objects.find(x => x.id === o.fromId) : null;
  const to   = o.toId   && d ? d.objects.find(x => x.id === o.toId)   : null;
  let a = { x: o.x1 || 0, y: o.y1 || 0 };
  let b = { x: o.x2 || 0, y: o.y2 || 0 };
  if (from && to) {
    a = edgePoint(from, centerOf(to));
    b = edgePoint(to, centerOf(from));
  } else if (from) {
    a = edgePoint(from, b);
  } else if (to) {
    b = edgePoint(to, a);
  }
  return { a, b };
}

/* ============================================================================
   MOVING / RESIZING
   ========================================================================== */
function moveObj(o, dx, dy) {
  switch (o.type) {
    case 'path': for (const p of o.pts) { p.x += dx; p.y += dy; } break;
    case 'line': case 'arrow': case 'link':
      o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; break;
    default: o.x += dx; o.y += dy;
  }
}
function scaleObjTo(o, orig, ob, nb) {
  const sx = ob.w ? nb.w / ob.w : 1;
  const sy = ob.h ? nb.h / ob.h : 1;
  const mapX = v => nb.x + (v - ob.x) * sx;
  const mapY = v => nb.y + (v - ob.y) * sy;
  switch (o.type) {
    case 'path':
      for (let i = 0; i < o.pts.length; i++) { o.pts[i].x = mapX(orig.pts[i].x); o.pts[i].y = mapY(orig.pts[i].y); }
      break;
    case 'line': case 'arrow':
      o.x1 = mapX(orig.x1); o.y1 = mapY(orig.y1); o.x2 = mapX(orig.x2); o.y2 = mapY(orig.y2); break;
    case 'text': {
      const s = clamp(Math.max(sx, sy), 0.02, 40);
      o.x = nb.x; o.y = nb.y;
      o.size = clamp(Math.round((orig.size || 24) * s), 6, 500);
      break;
    }
    case 'link': break;
    default:
      o.x = nb.x; o.y = nb.y; o.w = Math.max(6, nb.w); o.h = Math.max(6, nb.h);
  }
}
const RESIZABLE = { rect: 1, ellipse: 1, triangle: 1, sticky: 1, node: 1, image: 1, text: 1, path: 1, line: 1, arrow: 1, video: 1, audio: 1, embed: 1 };
function isResizable(o) { return !!(o && RESIZABLE[o.type]); }

/* ============================================================================
   HISTORY  —  deltas, not snapshots
   ----------------------------------------------------------------------------
   The old build stringified every object on the board (including every imported
   PDF page as base64) on each stroke, fifty deep. These entries hold only what
   actually changed and never touch picture data.
   ========================================================================== */
const HISTORY_LIMIT = 120;
const history = { past: [], future: [], docId: null, batch: null };

function cloneObj(o) {
  const c = {};
  for (const k in o) {
    if (PERSIST_SKIP[k]) continue;
    const v = o[k];
    if (v && typeof v === 'object') c[k] = JSON.parse(JSON.stringify(v));
    else c[k] = v;
  }
  return c;
}

/* Wrap any mutation: beginEdit() → change objects → commitEdit() */
let editSnapshot = null;
function beginEdit(objs) {
  editSnapshot = (objs || []).map(o => ({ id: o.id, o: cloneObj(o) }));
}
function commitEdit(label) {
  if (!editSnapshot) return;
  const d = activeDoc();
  const before = [], after = [];
  for (const rec of editSnapshot) {
    const cur = d && d.objects.find(o => o.id === rec.id);
    if (!cur) continue;
    before.push({ id: rec.id, o: rec.o });
    after.push({ id: rec.id, o: cloneObj(cur) });
  }
  editSnapshot = null;
  if (!before.length) return;
  pushHistory({ kind: 'update', before, after, label });
}
function cancelEdit() { editSnapshot = null; }

function pushHistory(entry) {
  entry.docId = ws.activeId;
  history.past.push(entry);
  if (history.past.length > HISTORY_LIMIT) history.past.shift();
  history.future.length = 0;
  syncHistoryButtons();
  touch(entry.docId);
}
function recordAdd(objs, label) { pushHistory({ kind: 'add', added: objs.map(cloneObj), label: label || 'Add' }); }
function recordRemove(objs, label) { pushHistory({ kind: 'remove', removed: objs.map(cloneObj), label: label || 'Delete' }); }

function applyEntry(entry, undoing) {
  const d = docById(entry.docId);
  if (!d) return null;
  if (ws.activeId !== d.id) setActiveDoc(d.id);
  const touched = [];
  if (entry.kind === 'add') {
    if (undoing) {
      const ids = new Set(entry.added.map(o => o.id));
      d.objects = d.objects.filter(o => !ids.has(o.id));
    } else {
      for (const o of entry.added) if (!d.objects.some(x => x.id === o.id)) d.objects.push(cloneObj(o));
      touched.push(...entry.added.map(o => o.id));
    }
  } else if (entry.kind === 'remove') {
    if (undoing) {
      for (const rec of entry.removed) if (!d.objects.some(x => x.id === rec.id)) d.objects.push(cloneObj(rec));
      reorderByIndex(d, entry.removed);
      touched.push(...entry.removed.map(o => o.id));
    } else {
      const ids = new Set(entry.removed.map(o => o.id));
      d.objects = d.objects.filter(o => !ids.has(o.id));
    }
  } else if (entry.kind === 'update') {
    const src = undoing ? entry.before : entry.after;
    for (const rec of src) {
      const cur = d.objects.find(o => o.id === rec.id);
      if (cur) { restoreInto(cur, rec.o); touched.push(rec.id); }
    }
  } else if (entry.kind === 'replace') {
    // The whole object list swapped at once — used by "Update from template", so
    // one press of undo puts the board back exactly as it was.
    d.objects = (undoing ? entry.before : entry.after).map(cloneObj);
  } else if (entry.kind === 'order') {
    const order = undoing ? entry.before : entry.after;
    const map = new Map(d.objects.map(o => [o.id, o]));
    const next = [];
    for (const id of order) { const o = map.get(id); if (o) { next.push(o); map.delete(id); } }
    for (const [, o] of map) next.push(o);
    d.objects = next;
  }
  return touched;
}
/* Put an old version back into the live object rather than swapping the object
   out, so anything already holding a reference to it keeps working. */
function restoreInto(target, src) {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  Object.assign(target, cloneObj(src));
}
function reorderByIndex(d, removed) {
  // put restored objects back where they came from when we know the index
  const withIdx = removed.filter(r => Number.isFinite(r._idx));
  if (!withIdx.length) return;
  const rest = d.objects.filter(o => !removed.some(r => r.id === o.id));
  const list = rest.slice();
  withIdx.sort((a, b) => a._idx - b._idx);
  for (const r of withIdx) {
    const o = d.objects.find(x => x.id === r.id);
    if (o) list.splice(clamp(r._idx, 0, list.length), 0, o);
  }
  d.objects = list;
}

function undo() {
  if (!boardIsEditable()) return;
  const entry = history.past.pop();
  if (!entry) { flashHint('Nothing left to undo'); return; }
  const touched = applyEntry(entry, true);
  history.future.push(entry);
  afterHistory(touched);
}
function redo() {
  if (!boardIsEditable()) return;
  const entry = history.future.pop();
  if (!entry) { flashHint('Nothing to redo'); return; }
  const touched = applyEntry(entry, false);
  history.past.push(entry);
  afterHistory(touched);
}
function afterHistory(touched) {
  selection.clear();
  if (touched) for (const id of touched) selection.add(id);
  const d = activeDoc();
  if (d) ensureDocAssets(d);
  syncHistoryButtons();
  syncStyleBar();
  touch();
  requestRender('all');
}
function syncHistoryButtons() {
  const u = byId('btn-undo'), r = byId('btn-redo');
  if (u) u.disabled = !history.past.length;
  if (r) r.disabled = !history.future.length;
}
function clearHistoryForDoc(docId) {
  history.past = history.past.filter(e => e.docId !== docId);
  history.future = history.future.filter(e => e.docId !== docId);
  syncHistoryButtons();
}

/* ============================================================================
   SELECTION
   ========================================================================== */
const selection = {
  ids: new Set(),
  clear() { this.ids.clear(); },
  add(id) { if (id) this.ids.add(id); },
  set(ids) { this.ids = new Set(ids.filter(Boolean)); },
  has(id) { return this.ids.has(id); },
  toggle(id) { if (this.ids.has(id)) this.ids.delete(id); else this.ids.add(id); },
  get size() { return this.ids.size; },
  objects() {
    const d = activeDoc();
    if (!d) return [];
    return d.objects.filter(o => this.ids.has(o.id));
  },
  bounds() {
    const objs = this.objects();
    if (!objs.length) return null;
    let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity;
    for (const o of objs) {
      const bb = bounds(o);
      a = Math.min(a, bb.x); b = Math.min(b, bb.y);
      c = Math.max(c, bb.x + bb.w); e = Math.max(e, bb.y + bb.h);
    }
    return { x: a, y: b, w: c - a, h: e - b };
  },
};

/* ============================================================================
   OBJECT OPERATIONS
   ========================================================================== */
function addObjects(objs, opts) {
  if (!boardIsEditable()) return;
  const d = activeDoc();
  if (!d) return;
  for (const o of objs) d.objects.push(o);
  recordAdd(objs, (opts && opts.label) || 'Add');
  if (!opts || opts.select !== false) selection.set(objs.map(o => o.id));
  syncStyleBar();
  requestRender('main');
}
function deleteObjects(ids) {
  if (!boardIsEditable()) return;
  const d = activeDoc();
  if (!d || !ids.length) return;
  const idset = new Set(ids);
  // links attached to a deleted shape go too
  for (const o of d.objects) {
    if (o.type === 'link' && ((o.fromId && idset.has(o.fromId)) || (o.toId && idset.has(o.toId)))) idset.add(o.id);
  }
  const removed = [];
  d.objects.forEach((o, i) => { if (idset.has(o.id)) { const c = cloneObj(o); c._idx = i; removed.push(c); } });
  if (!removed.length) return;
  d.objects = d.objects.filter(o => !idset.has(o.id));
  // orphaned mind-map children keep their position but lose the parent link
  for (const o of d.objects) if (o.parentId && idset.has(o.parentId)) o.parentId = null;
  recordRemove(removed);
  selection.clear();
  syncStyleBar();
  requestRender('all');
}
function duplicateObjects(ids, dx, dy) {
  if (!boardIsEditable()) return [];
  const d = activeDoc();
  if (!d) return [];
  const src = d.objects.filter(o => ids.includes(o.id));
  if (!src.length) return [];
  const idMap = new Map();
  const copies = src.map(o => {
    const c = cloneObj(o);
    c.id = uid();
    idMap.set(o.id, c.id);
    moveObj(c, dx == null ? 24 : dx, dy == null ? 24 : dy);
    return c;
  });
  for (const c of copies) {
    if (c.parentId && idMap.has(c.parentId)) c.parentId = idMap.get(c.parentId);
    if (c.fromId && idMap.has(c.fromId)) c.fromId = idMap.get(c.fromId);
    if (c.toId && idMap.has(c.toId)) c.toId = idMap.get(c.toId);
  }
  addObjects(copies, { label: 'Duplicate' });
  return copies;
}
function reorder(ids, where) {
  if (!boardIsEditable()) return;
  const d = activeDoc();
  if (!d || !ids.length) return;
  const before = d.objects.map(o => o.id);
  const moving = d.objects.filter(o => ids.includes(o.id));
  const rest = d.objects.filter(o => !ids.includes(o.id));
  d.objects = where === 'front' ? rest.concat(moving) : moving.concat(rest);
  pushHistory({ kind: 'order', before, after: d.objects.map(o => o.id), label: 'Reorder' });
  requestRender('main');
}

/* --------------------------------------------------------------- clipboard */
let clipboard = null;
function copySelection() {
  const objs = selection.objects();
  if (!objs.length) return false;
  clipboard = objs.map(cloneObj);
  return true;
}
function pasteClipboard(at) {
  if (!clipboard || !clipboard.length) return;
  const idMap = new Map();
  let bx = Infinity, by = Infinity;
  for (const o of clipboard) { const b = bounds(o); bx = Math.min(bx, b.x); by = Math.min(by, b.y); }
  const dx = at ? at.x - bx : 26, dy = at ? at.y - by : 26;
  const copies = clipboard.map(o => {
    const c = cloneObj(o); c.id = uid(); idMap.set(o.id, c.id);
    moveObj(c, dx, dy); return c;
  });
  for (const c of copies) {
    if (c.parentId && idMap.has(c.parentId)) c.parentId = idMap.get(c.parentId);
    if (c.fromId && idMap.has(c.fromId)) c.fromId = idMap.get(c.fromId);
    if (c.toId && idMap.has(c.toId)) c.toId = idMap.get(c.toId);
  }
  addObjects(copies, { label: 'Paste' });
  for (const c of copies) if (c.src) decodeAsset(c.src).then(() => requestRender('main'));
}

/* ============================================================================
   MIND MAP
   ========================================================================== */
const NODE_LEVELS = [
  { bg: '#dfe6ff', ink: '#2a3ad6' },
  { bg: '#dff4e6', ink: '#1f7a45' },
  { bg: '#fff0d4', ink: '#9a6410' },
  { bg: '#ffe1e7', ink: '#b73a55' },
  { bg: '#ece0ff', ink: '#6a41c6' },
  { bg: '#d9f4f5', ink: '#12726f' },
];
function levelStyle(l) { return NODE_LEVELS[Math.max(0, l | 0) % NODE_LEVELS.length]; }

function makeNode(x, y, parent) {
  const level = parent ? (parent.level | 0) + 1 : 0;
  const st = levelStyle(level);
  const w = level ? 148 : 176, h = level ? 46 : 56;
  return {
    id: uid(), type: 'node',
    x: x - w / 2, y: y - h / 2, w, h,
    text: '', placeholder: level ? 'Idea' : 'Central idea',
    bg: st.bg, color: st.ink, level,
    parentId: parent ? parent.id : null,
    seq: nowMs(),
  };
}
function nodeChildren(d, id) {
  return d.objects.filter(o => o.type === 'node' && o.parentId === id).sort((a, b) => (a.seq || 0) - (b.seq || 0));
}
function nodeRoot(d, node) {
  let cur = node, guard = 0;
  while (cur && cur.parentId && guard++ < 200) {
    const p = d.objects.find(o => o.id === cur.parentId && o.type === 'node');
    if (!p) break;
    cur = p;
  }
  return cur;
}
function subtreeHeight(d, node) {
  const kids = nodeChildren(d, node.id);
  if (!kids.length) return node.h + 22;
  return Math.max(node.h + 22, kids.reduce((s, k) => s + subtreeHeight(d, k), 0));
}
function layoutTree(d, root) {
  if (!root) return;
  const GAP_X = 76;
  const place = (node, centerY) => {
    const kids = nodeChildren(d, node.id);
    if (!kids.length) return;
    const total = kids.reduce((s, k) => s + subtreeHeight(d, k), 0);
    let cursor = centerY - total / 2;
    for (const k of kids) {
      const span = subtreeHeight(d, k);
      const cy = cursor + span / 2;
      k.level = (node.level | 0) + 1;
      const st = levelStyle(k.level);
      k.bg = st.bg; k.color = st.ink;
      k.x = node.x + node.w + GAP_X;
      k.y = cy - k.h / 2;
      place(k, cy);
      cursor += span;
    }
  };
  root.level = 0;
  const st = levelStyle(0);
  root.bg = st.bg; root.color = st.ink;
  place(root, root.y + root.h / 2);
}
function relayoutFrom(d, node) { layoutTree(d, nodeRoot(d, node)); }

function makeLink(fromId, toId, style, color) {
  return { id: uid(), type: 'link', fromId, toId, style: style || 'arrow', color: color || '#7a8699', width: 2 };
}
function growNode(source, relation) {
  if (!boardIsEditable()) return null;
  const d = activeDoc();
  if (!d || !source || source.type !== 'node') return null;
  const parent = relation === 'child'
    ? source
    : (source.parentId ? d.objects.find(o => o.id === source.parentId) : null);

  const node = makeNode(source.x + source.w + 200, source.y + source.h + 60, parent || null);
  if (!parent) { node.level = 0; const st = levelStyle(0); node.bg = st.bg; node.color = st.ink; }
  const created = [node];
  if (parent) created.push(makeLink(parent.id, node.id, 'curve', levelStyle(node.level).ink));

  for (const o of created) d.objects.push(o);
  if (parent) relayoutFrom(d, node);
  else { node.x = source.x; node.y = source.y + source.h + 60; }
  recordAdd(created, 'Add node');
  selection.set([node.id]);
  requestRender('all');
  return node;
}

/* ============================================================================
   CANVASES + RENDER LOOP
   ----------------------------------------------------------------------------
   Nothing paints synchronously from an input handler any more. Handlers mark
   which layer is stale and one requestAnimationFrame does the work, so a fast
   pen or a trackpad pinch can never queue up more paints than the display can
   show. The background grid is a cached tile rather than tens of thousands of
   arc() calls per frame.
   ========================================================================== */
const stage    = byId('stage');
const bgCanvas = byId('c-bg');
const mnCanvas = byId('c-main');
const ovCanvas = byId('c-ov');
const bgCtx = bgCanvas.getContext('2d');
const mnCtx = mnCanvas.getContext('2d');
const ovCtx = ovCanvas.getContext('2d', { desynchronized: true });
const measureCtx = document.createElement('canvas').getContext('2d');

let dpr = 1, viewW = 0, viewH = 0;
const minimapCanvas = byId('minimap-canvas');
const minimapCtx = minimapCanvas.getContext('2d');
const dirty = { bg: true, main: true, ov: true, mini: true };
let frameQueued = false;
let frameRafId = 0;
// The map only exists while it is on screen, so a busy board does not redraw every
// object into a 148x92 canvas on every frame of a stroke. Opening it asks for a paint.
let boardMapOpen = false;

function requestRender(what) {
  if (what === 'all') { dirty.bg = dirty.main = dirty.ov = dirty.mini = true; }
  else if (what === 'main') { dirty.main = dirty.ov = dirty.mini = true; }
  else if (what === 'view') { dirty.bg = dirty.main = dirty.ov = dirty.mini = true; }
  else dirty[what || 'ov'] = true;
  if (!frameQueued && !destroyed) { frameQueued = true; frameRafId = requestAnimationFrame(frame); }
}
function frame(ts) {
  frameQueued = false;
  frameRafId = 0;
  if (destroyed) return;
  if (dirty.bg)   { dirty.bg = false;   paintBackground(); }
  if (dirty.main) { dirty.main = false; paintMain(); }
  if (dirty.ov)   { dirty.ov = false;   paintOverlay(ts || performance.now()); }
  if (dirty.mini) { dirty.mini = false; if (boardMapOpen) paintMinimap(); }
  // Players follow the board on every frame, so a pan or a pinch never leaves a
  // video hanging behind where its box used to be.
  syncMediaLayer();
  if (laser.points.length) requestRender('ov');
}

function resizeCanvases() {
  const r = stage.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  viewW = Math.max(1, Math.round(r.width));
  viewH = Math.max(1, Math.round(r.height));
  for (const c of [bgCanvas, mnCanvas, ovCanvas]) {
    c.width = Math.round(viewW * dpr);
    c.height = Math.round(viewH * dpr);
    c.style.width = viewW + 'px';
    c.style.height = viewH + 'px';
    c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const mr = minimapCanvas.getBoundingClientRect();
  minimapCanvas.width = Math.max(1, Math.round(mr.width * dpr));
  minimapCanvas.height = Math.max(1, Math.round(mr.height * dpr));
  minimapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  gridTile = null;
  requestRender('view');
}

/* ------------------------------------------------------------ coordinates */
function view() {
  const d = activeDoc();
  return d ? d : { zoom: 1, pan: { x: 0, y: 0 } };
}
function toWorld(sx, sy) {
  const v = view();
  return { x: (sx - v.pan.x) / v.zoom, y: (sy - v.pan.y) / v.zoom };
}
function toScreen(wx, wy) {
  const v = view();
  return { x: wx * v.zoom + v.pan.x, y: wy * v.zoom + v.pan.y };
}
function viewportWorld(pad) {
  const v = view();
  const p = (pad || 0) / v.zoom;
  const a = toWorld(0, 0), b = toWorld(viewW, viewH);
  return { x: a.x - p, y: a.y - p, w: (b.x - a.x) + p * 2, h: (b.y - a.y) + p * 2 };
}
function eventPoint(e) {
  const r = stage.getBoundingClientRect();
  return { sx: e.clientX - r.left, sy: e.clientY - r.top };
}

/* ============================================================================
   BACKGROUND
   ========================================================================== */
let gridTile = null, gridTileFor = '';

function paperColors() {
  const dark = prefs.paper === 'dark';
  return dark
    ? { paper: '#151920', dot: 'rgba(255,255,255,.13)', ink: '#f1f4f9' }
    : { paper: '#ffffff', dot: 'rgba(20,23,29,.15)', ink: '#14171d' };
}

function buildGridTile(step, color, style) {
  const size = Math.max(2, Math.round(step * dpr));
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const c = cv.getContext('2d');
  if (style === 'lines') {
    c.strokeStyle = color;
    c.lineWidth = Math.max(1, dpr * 0.6);
    c.beginPath();
    c.moveTo(0.5, 0); c.lineTo(0.5, size);
    c.moveTo(0, 0.5); c.lineTo(size, 0.5);
    c.stroke();
  } else {
    c.fillStyle = color;
    const r = Math.max(0.9, 1.15 * dpr);
    c.beginPath(); c.arc(0.5, 0.5, r, 0, Math.PI * 2); c.fill();
  }
  return cv;
}

function paintBackground() {
  const v = view();
  const pc = paperColors();
  bgCtx.save();
  bgCtx.setTransform(1, 0, 0, 1, 0, 0);
  bgCtx.fillStyle = pc.paper;
  bgCtx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);

  if (prefs.grid !== 'plain') {
    // keep the tile between 22 and 96 screen px whatever the zoom
    let step = 44 * v.zoom;
    while (step > 96) step /= 2;
    while (step < 22) step *= 2;
    const key = `${step.toFixed(2)}|${pc.dot}|${prefs.grid}|${dpr}`;
    if (!gridTile || gridTileFor !== key) { gridTile = buildGridTile(step, pc.dot, prefs.grid); gridTileFor = key; }
    const pat = bgCtx.createPattern(gridTile, 'repeat');
    if (pat) {
      const sd = step * dpr;
      const ox = ((v.pan.x * dpr) % sd + sd) % sd;
      const oy = ((v.pan.y * dpr) % sd + sd) % sd;
      bgCtx.translate(ox, oy);
      bgCtx.fillStyle = pat;
      bgCtx.fillRect(-ox, -oy, bgCanvas.width + sd, bgCanvas.height + sd);
    }
  }
  bgCtx.restore();
}

/* ============================================================================
   MAIN LAYER
   ========================================================================== */
function paintMain() {
  const d = activeDoc();
  mnCtx.save();
  mnCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mnCtx.clearRect(0, 0, viewW, viewH);
  if (!d) { mnCtx.restore(); return; }

  const vp = viewportWorld(64);
  mnCtx.translate(d.pan.x, d.pan.y);
  mnCtx.scale(d.zoom, d.zoom);

  for (const o of d.objects) {
    if (!rectsOverlap(bounds(o), vp)) continue;      // viewport culling
    drawObject(mnCtx, o, d.zoom, true);
  }
  if (draft.object) drawObject(mnCtx, draft.object, d.zoom, true);
  mnCtx.restore();
}

const PLACEHOLDER_INK = 'rgba(120,128,144,.62)';

// `live` marks the pass that paints the board in front of the teacher. On that
// pass a video, audio or YouTube box with a real player mounted under the canvas
// is left as a gap, so the player shows through; everywhere else — the minimap,
// a PNG export, a board zoomed too far out for players — its card is drawn as
// usual. Ink and shapes are drawn on this same canvas either way, which is what
// puts a teacher's annotations on top of a playing video rather than behind it.
function drawObject(c, o, zoom, live) {
  if (live && isPlayable(o) && mediaShowsPlayer(o.id)) return;
  c.save();
  switch (o.type) {
    case 'path':      drawPath(c, o); break;
    case 'rect':      drawRect(c, o); break;
    case 'ellipse':   drawEllipse(c, o); break;
    case 'triangle':  drawTriangle(c, o); break;
    case 'line':      drawLine(c, o); break;
    case 'arrow':     drawArrow(c, o); break;
    case 'text':      drawText(c, o); break;
    case 'sticky':    drawSticky(c, o); break;
    case 'node':      drawNode(c, o); break;
    case 'image':     drawImage(c, o, zoom); break;
    case 'video':     drawPlayableCard(c, o, 'video'); break;
    case 'embed':     drawPlayableCard(c, o, 'embed'); break;
    case 'audio':     drawPlayableCard(c, o, 'audio'); break;
    case 'link':      drawLink(c, o); break;
  }
  c.restore();
}

function drawPath(c, o) {
  const p = o.pts;
  if (!p || !p.length) return;
  c.strokeStyle = o.color;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (o.mode === 'highlighter') {
    c.globalAlpha = 0.34;
    c.globalCompositeOperation = 'multiply';
    c.lineCap = 'butt';
  }
  if (p.length === 1) {
    c.fillStyle = o.color;
    c.beginPath(); c.arc(p[0].x, p[0].y, (o.width || 3) / 2, 0, Math.PI * 2); c.fill();
    return;
  }
  // Variable width from pen pressure looks better drawn as separate segments.
  if (o.mode !== 'highlighter' && o.vw) {
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      c.beginPath();
      c.lineWidth = Math.max(0.4, (o.width || 3) * ((a.p || 1) + (b.p || 1)) / 2);
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    return;
  }
  c.lineWidth = o.width || 3;
  c.beginPath();
  c.moveTo(p[0].x, p[0].y);
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    c.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  c.lineTo(p[p.length - 1].x, p[p.length - 1].y);
  c.stroke();
}

function shapeStyle(c, o) {
  c.strokeStyle = o.color;
  c.lineWidth = o.width || 3;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  if (o.fill) c.fillStyle = o.fillColor || tint(o.color);
}
function tint(hex) {
  const { r, g, b } = hexRGB(hex);
  return `rgba(${r},${g},${b},.16)`;
}
function hexRGB(hex) {
  let h = String(hex || '#000').replace('#', '');
  if (h.length === 3) h = h.split('').map(x => x + x).join('');
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function drawRect(c, o) {
  const r = normRect(o);
  shapeStyle(c, o);
  const rad = Math.min(o.radius == null ? 6 : o.radius, r.w / 2, r.h / 2);
  c.beginPath();
  roundRectPath(c, r.x, r.y, r.w, r.h, Math.max(0, rad));
  if (o.fill) c.fill();
  c.stroke();
}
function roundRectPath(c, x, y, w, h, r) {
  if (c.roundRect) { c.roundRect(x, y, w, h, r); return; }
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function drawEllipse(c, o) {
  const r = normRect(o);
  shapeStyle(c, o);
  c.beginPath();
  c.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(0.1, r.w / 2), Math.max(0.1, r.h / 2), 0, 0, Math.PI * 2);
  if (o.fill) c.fill();
  c.stroke();
}
function drawTriangle(c, o) {
  const r = normRect(o);
  shapeStyle(c, o);
  c.beginPath();
  c.moveTo(r.x + r.w / 2, r.y);
  c.lineTo(r.x + r.w, r.y + r.h);
  c.lineTo(r.x, r.y + r.h);
  c.closePath();
  if (o.fill) c.fill();
  c.stroke();
}
function drawLine(c, o) {
  c.strokeStyle = o.color; c.lineWidth = o.width || 3; c.lineCap = 'round';
  c.beginPath(); c.moveTo(o.x1, o.y1); c.lineTo(o.x2, o.y2); c.stroke();
}
function drawArrow(c, o) {
  c.strokeStyle = o.color; c.fillStyle = o.color;
  c.lineWidth = o.width || 3; c.lineCap = 'round';
  const head = 8 + (o.width || 3) * 2.1;
  const ang = Math.atan2(o.y2 - o.y1, o.x2 - o.x1);
  const len = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
  const backX = o.x2 - Math.cos(ang) * Math.min(head * 0.82, len * 0.9);
  const backY = o.y2 - Math.sin(ang) * Math.min(head * 0.82, len * 0.9);
  c.beginPath(); c.moveTo(o.x1, o.y1); c.lineTo(backX, backY); c.stroke();
  arrowHead(c, ang, o.x2, o.y2, head);
}
function arrowHead(c, ang, x, y, size) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x - size * Math.cos(ang - 0.42), y - size * Math.sin(ang - 0.42));
  c.lineTo(x - size * Math.cos(ang) * 0.62, y - size * Math.sin(ang) * 0.62);
  c.lineTo(x - size * Math.cos(ang + 0.42), y - size * Math.sin(ang + 0.42));
  c.closePath();
  c.fill();
}
function drawText(c, o) {
  const m = textMetrics(o);
  c.font = fontFor(o);
  c.textBaseline = 'top';
  c.textAlign = 'left';
  const empty = !String(o.text || '').trim();
  c.fillStyle = empty ? PLACEHOLDER_INK : o.color;
  const lines = empty ? ['Text'] : m.lines;
  lines.forEach((l, i) => c.fillText(l, o.x, o.y + i * m.lh));
}
function drawSticky(c, o) {
  const r = normRect(o);
  c.save();
  c.shadowColor = 'rgba(0,0,0,.16)';
  c.shadowBlur = 12; c.shadowOffsetY = 4;
  c.fillStyle = o.bg || '#ffe57f';
  c.beginPath(); roundRectPath(c, r.x, r.y, r.w, r.h, 4); c.fill();
  c.restore();
  c.strokeStyle = 'rgba(0,0,0,.07)'; c.lineWidth = 1;
  c.beginPath(); roundRectPath(c, r.x + .5, r.y + .5, r.w - 1, r.h - 1, 4); c.stroke();
  const size = o.size || 17;
  c.font = `500 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif`;
  c.textBaseline = 'top';
  c.textAlign = 'left';
  const empty = !String(o.text || '').trim();
  c.fillStyle = empty ? PLACEHOLDER_INK : (o.ink || '#2b2b22');
  wrapFill(c, empty ? 'Note…' : o.text, r.x + 12, r.y + 11, r.w - 24, size * 1.32);
}
function drawNode(c, o) {
  const r = normRect(o);
  c.save();
  c.shadowColor = 'rgba(20,25,40,.14)';
  c.shadowBlur = 10; c.shadowOffsetY = 3;
  c.fillStyle = o.bg || '#dfe6ff';
  c.beginPath(); roundRectPath(c, r.x, r.y, r.w, r.h, Math.min(r.h / 2, 15)); c.fill();
  c.restore();
  c.strokeStyle = o.color || '#2a3ad6';
  c.lineWidth = 1.8;
  c.beginPath(); roundRectPath(c, r.x, r.y, r.w, r.h, Math.min(r.h / 2, 15)); c.stroke();
  const size = o.size || (o.level ? 15 : 17);
  c.font = `${o.level ? 500 : 650} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const empty = !String(o.text || '').trim();
  c.fillStyle = empty ? PLACEHOLDER_INK : (o.color || '#2a3ad6');
  wrapCentered(c, empty ? (o.placeholder || 'Idea') : o.text, r.x + 12, r.y + r.h / 2, r.w - 24, size * 1.24);
}
function drawImage(c, o, zoom) {
  const r = normRect(o);
  const e = assetCache.get(o.src);
  const bmp = e && e.bmp;
  if (!bmp) {
    c.fillStyle = 'rgba(125,133,150,.13)';
    c.strokeStyle = 'rgba(125,133,150,.32)';
    c.lineWidth = 1.5;
    c.beginPath(); roundRectPath(c, r.x, r.y, r.w, r.h, 8); c.fill(); c.stroke();
    if (o.src) decodeAsset(o.src).then(b => { if (b) requestRender('main'); });
    return;
  }
  const screenW = r.w * (zoom || 1);
  const src = imageSource(o.src, bmp, screenW);
  c.imageSmoothingQuality = 'high';
  try { c.drawImage(src, r.x, r.y, r.w, r.h); } catch (err) {}
}
/* The card a player sits on. The live <video>/<audio>/<iframe> is floated over
   this by the media layer, so what is drawn here is what you see in the minimap,
   in a PNG export, and for the split second before a player mounts. Drawing it
   always — rather than leaving a hole — is also what keeps a board readable when
   it is zoomed out too far for players to be worth mounting. */
function drawPlayableCard(c, o, kind) {
  const r = normRect(o);
  const audio = kind === 'audio';
  c.fillStyle = audio ? 'rgba(236,239,245,.96)' : '#12161f';
  c.strokeStyle = audio ? 'rgba(125,133,150,.42)' : 'rgba(255,255,255,.14)';
  c.lineWidth = 1.4;
  c.beginPath(); roundRectPath(c, r.x, r.y, r.w, r.h, 10); c.fill(); c.stroke();

  // A video's still, letterboxed inside the card so the picture keeps its shape.
  const still = o.poster ? assetCache.get(o.poster) : null;
  const bmp = still && still.bmp;
  if (bmp) {
    c.save();
    c.beginPath(); roundRectPath(c, r.x, r.y, r.w, r.h, 10); c.clip();
    const scale = Math.min(r.w / bmp.width, r.h / bmp.height);
    const dw = bmp.width * scale, dh = bmp.height * scale;
    try { c.drawImage(bmp, r.x + (r.w - dw) / 2, r.y + (r.h - dh) / 2, dw, dh); } catch (err) {}
    // A wash over it, so the play badge and the name stay readable on a bright frame.
    c.fillStyle = 'rgba(8,11,18,.34)';
    c.fillRect(r.x, r.y, r.w, r.h);
    c.restore();
  } else if (o.poster) {
    decodeAsset(o.poster).then(b => { if (b) requestRender('main'); });
  }

  const cx = r.x + r.w / 2;
  const cy = audio ? r.y + r.h / 2 : r.y + r.h * 0.44;
  const badge = Math.max(12, Math.min(r.w, r.h) * (audio ? 0.26 : 0.19));
  c.fillStyle = audio ? 'rgba(91,108,255,.16)' : 'rgba(255,255,255,.17)';
  c.beginPath(); c.arc(cx, cy, badge, 0, Math.PI * 2); c.fill();
  c.fillStyle = audio ? '#5b6cff' : '#ffffff';
  c.beginPath();
  c.moveTo(cx - badge * 0.28, cy - badge * 0.42);
  c.lineTo(cx + badge * 0.46, cy);
  c.lineTo(cx - badge * 0.28, cy + badge * 0.42);
  c.closePath(); c.fill();

  const label = String(o.name || (kind === 'embed' ? 'YouTube video' : kind === 'audio' ? 'Audio' : 'Video')).slice(0, 80);
  const size = clamp(Math.round(Math.min(r.w / 16, r.h / 7)), 9, 20);
  c.font = `600 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = audio ? 'top' : 'alphabetic';
  c.fillStyle = audio ? 'rgba(43,48,60,.82)' : 'rgba(255,255,255,.82)';
  const maxW = r.w - 18;
  let text = label;
  while (text.length > 4 && c.measureText(text).width > maxW) text = text.slice(0, -2);
  if (text !== label) text = text.slice(0, -1) + '…';
  c.fillText(text, cx, audio ? cy + badge + 8 : r.y + r.h - Math.max(9, size * 0.7));
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
}

function drawLink(c, o) {
  const p = linkPoints(o);
  c.strokeStyle = o.color || '#7a8699';
  c.fillStyle = o.color || '#7a8699';
  c.lineWidth = Math.max(1.6, o.width || 2);
  c.lineCap = 'round';
  if (o.style === 'curve') {
    const mx = p.a.x + (p.b.x - p.a.x) / 2;
    c.beginPath();
    c.moveTo(p.a.x, p.a.y);
    c.bezierCurveTo(mx, p.a.y, mx, p.b.y, p.b.x, p.b.y);
    c.stroke();
    return;
  }
  const ang = Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x);
  const head = 7 + (o.width || 2) * 2;
  const len = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
  c.beginPath();
  c.moveTo(p.a.x, p.a.y);
  c.lineTo(p.b.x - Math.cos(ang) * Math.min(head * .8, len * .9), p.b.y - Math.sin(ang) * Math.min(head * .8, len * .9));
  c.stroke();
  arrowHead(c, ang, p.b.x, p.b.y, head);
}

function wrapFill(c, text, x, y, maxW, lh) {
  const paras = String(text).split('\n');
  let yy = y;
  for (const para of paras) {
    const words = para.split(' ');
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (c.measureText(test).width > maxW && line) { c.fillText(line, x, yy); yy += lh; line = words[i]; }
      else line = test;
    }
    c.fillText(line, x, yy); yy += lh;
  }
}
function wrapLines(c, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(' ');
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (c.measureText(test).width > maxW && line) { out.push(line); line = words[i]; }
      else line = test;
    }
    out.push(line);
  }
  return out;
}
function wrapCentered(c, text, x, cy, maxW, lh) {
  const lines = wrapLines(c, text, maxW);
  const start = cy - ((lines.length - 1) * lh) / 2;
  const cx = x + maxW / 2;
  lines.forEach((l, i) => c.fillText(l, cx, start + i * lh));
}

/* ============================================================================
   OVERLAY LAYER — selection, marquee, laser, previews
   ========================================================================== */
const laser = { points: [], color: '#ff3b52' };
const HANDLE = 10;
// Selection colour is deliberately NOT the chrome accent: in the dark theme the
// accent went near-white while the paper stayed white, and on dark paper the
// light-theme ink vanished — the frame became an invisible dotted line. A fixed
// blue over a white halo reads everywhere.
const SELECT_COLOR = '#2f6df6';
function haloStroke(c, draw, width, color, dash) {
  c.setLineDash(dash || []);
  c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = width + 2.5; draw();
  c.strokeStyle = color; c.lineWidth = width; draw();
  c.setLineDash([]);
}

/* ============================================================================
   MEDIA LAYER  —  real players floated over the board
   ----------------------------------------------------------------------------
   A canvas cannot host a <video>, an <audio> or a YouTube <iframe>, so the board
   draws a card where each one belongs (drawPlayableCard) and this layer puts the
   working player exactly on top of that card, moving it with every pan and zoom.

   Three rules keep it out of the way of teaching:
     · only boxes actually on screen get a player, and one too small to use is
       left as its drawn card — a board with a term of clips on it never mounts
       dozens of players at once;
     · the body of a player takes the mouse, so clicking play does not also draw
       a line across the board;
     · the slim bar along its top does NOT take the mouse, so a click there falls
       through to the board underneath and selects and drags the box exactly like
       a picture. Pick a pen and the whole layer steps aside, so you can annotate
       straight over a video.

   Nothing here is ever saved. The board stores the `/media/<id>` address and the
   box, and that is all — which is why one uploaded video can sit behind a library
   template and every class that takes it.
   ========================================================================== */
const mediaLayer = byId('media-layer');
const mediaNodes = new Map();       // object id -> { el, key, kind }
const MEDIA_MOUNT_LIMIT = 8;        // plenty for a lesson, far short of a stall

// Rebuild a player only when what it plays changes — not when it merely moves,
// which would restart playback on every pan.
function mediaNodeKey(o) {
  return [o.type, o.src || '', o.videoId || '', o.poster || ''].join('|');
}

function grabBarHtml(o, kind) {
  const name = escapeHtml(o.name || (kind === 'embed' ? 'YouTube video' : kind === 'audio' ? 'Audio' : 'Video'));
  return `<div class="wb-media-grab" title="Drag to move"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-grip"/></svg><span>${name}</span></div>`;
}

function buildMediaNode(o) {
  const el = document.createElement('div');
  el.className = 'wb-media wb-media-' + o.type;
  el.dataset.objectId = o.id;

  if (o.type === 'video') {
    el.innerHTML = grabBarHtml(o, 'video') +
      `<video controls playsinline preload="none" controlsList="nodownload noplaybackrate" disablepictureinpicture` +
      `></video>`;
  } else if (o.type === 'audio') {
    el.innerHTML = grabBarHtml(o, 'audio') +
      `<div class="wb-media-body"><audio controls preload="none" controlsList="nodownload"></audio></div>`;
  } else {
    // Only the video id is stored, and the frame is built here — a board can
    // never carry embed markup a teacher pasted in.
    const params = 'rel=0&modestbranding=1&cc_load_policy=1&playsinline=1';
    el.innerHTML = grabBarHtml(o, 'embed') +
      `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(o.videoId)}?${params}"` +
      ` allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"` +
      ` referrerpolicy="strict-origin-when-cross-origin" allowfullscreen title="${escapeHtml(o.name || 'YouTube video')}"></iframe>`;
  }

  const player = el.querySelector('video, audio');
  if (player) {
    mediaURL(o.src).then(u => { if (u) player.src = u; });
    if (o.poster && player.tagName === 'VIDEO') mediaURL(o.poster).then(u => { if (u) player.poster = u; });
  }

  // The body swallows the gesture so the board does not start drawing under it.
  // The grab bar deliberately does not, so it reaches the board's own handler.
  el.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.wb-media-grab')) return;
    event.stopPropagation();
  });
  el.addEventListener('wheel', (event) => {
    // Scrolling over a player should still zoom the board, as it does everywhere
    // else — a video is not a scrollable region.
    if (!event.target.closest('.wb-media-grab')) event.stopPropagation();
  }, { passive: true });

  return { el, key: mediaNodeKey(o), kind: o.type };
}

// True when this object currently has a player mounted and visible, so the board
// should leave a gap for it rather than drawing its card over the top.
function mediaShowsPlayer(id) {
  const entry = mediaNodes.get(id);
  return !!(entry && !entry.el.classList.contains('tiny'));
}

function destroyMediaNode(entry) {
  const player = entry.el.querySelector('video, audio');
  if (player) { try { player.pause(); } catch (e) {} }
  entry.el.remove();
}

function clearMediaLayer() {
  for (const [, entry] of mediaNodes) destroyMediaNode(entry);
  mediaNodes.clear();
}

// A pen, highlighter, eraser, shape or text tool means the teacher is annotating,
// so the players stand aside and every click lands on the board. Select and the
// hand are the two that leave them live — and holding Space, which borrows the
// hand, counts as the hand.
function mediaLayerPassive() {
  if (spaceDown) return true;
  return tool !== 'select' && tool !== 'hand';
}

function syncMediaLayer() {
  const d = activeDoc();
  if (!d) { clearMediaLayer(); return; }

  const vp = viewportWorld(120);
  const wanted = [];
  for (const o of d.objects) {
    if (!isPlayable(o)) continue;
    if (!rectsOverlap(bounds(o), vp)) continue;
    wanted.push(o);
    if (wanted.length >= MEDIA_MOUNT_LIMIT) break;
  }
  const live = new Map(wanted.map(o => [o.id, o]));

  let changed = false;
  for (const [id, entry] of Array.from(mediaNodes)) {
    const o = live.get(id);
    if (!o || mediaNodeKey(o) !== entry.key) {
      destroyMediaNode(entry); mediaNodes.delete(id);
      changed = true;   // its card has to come back on the canvas
    }
  }

  const passive = mediaLayerPassive();
  const editable = canEditBoard(d) && !ws.readOnly;
  mediaLayer.classList.toggle('passive', passive);

  for (const o of wanted) {
    let entry = mediaNodes.get(o.id);
    if (!entry) {
      entry = buildMediaNode(o); mediaNodes.set(o.id, entry); mediaLayer.appendChild(entry.el);
      changed = true;   // its card comes off the canvas so the player shows through
    }
    const r = normRect(o);
    const tl = toScreen(r.x, r.y);
    const w = r.w * d.zoom, h = r.h * d.zoom;
    const el = entry.el;
    el.style.transform = `translate(${Math.round(tl.x)}px, ${Math.round(tl.y)}px)`;
    el.style.width = Math.round(w) + 'px';
    el.style.height = Math.round(h) + 'px';
    // Too small to use: leave the drawn card alone rather than mounting a player
    // nobody can press. Pausing first stops a clip playing on from off screen.
    // An audio box is short by nature — its grab bar and control strip need about
    // 56px between them — so it is allowed to stay live well below a video's size.
    const tiny = w < 110 || h < (o.type === 'audio' ? 52 : 70);
    if (tiny && !el.classList.contains('tiny')) {
      const player = el.querySelector('video, audio');
      if (player) { try { player.pause(); } catch (e) {} }
    }
    const wasTiny = el.classList.contains('tiny');
    el.classList.toggle('tiny', tiny);
    el.classList.toggle('no-grab', !editable);
    // Bring to front / send to back reorders d.objects, and the players have to
    // follow or a box sent behind another would still float over it.
    el.style.zIndex = String(d.objects.indexOf(o));
    // Crossing the "too small to use" line swaps a player for its drawn card and
    // back, so the canvas has to be repainted to add or remove that card.
    if (wasTiny !== tiny) changed = true;
  }
  if (changed) requestRender('main');
}

function paintOverlay(ts) {
  ovCtx.save();
  ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ovCtx.clearRect(0, 0, viewW, viewH);
  const d = activeDoc();
  if (!d) { ovCtx.restore(); return; }
  const accent = SELECT_COLOR;

  // --- individual outlines when several things are selected
  const objs = selection.objects();
  if (objs.length > 1) {
    ovCtx.strokeStyle = hexA(accent, .5);
    ovCtx.lineWidth = 1;
    for (const o of objs) {
      const b = bounds(o);
      const tl = toScreen(b.x, b.y), br = toScreen(b.x + b.w, b.y + b.h);
      ovCtx.strokeRect(tl.x - 1.5, tl.y - 1.5, br.x - tl.x + 3, br.y - tl.y + 3);
    }
  }

  // --- selection frame + handles
  const sb = selection.bounds();
  if (sb) {
    const tl = toScreen(sb.x, sb.y), br = toScreen(sb.x + sb.w, sb.y + sb.h);
    const x = tl.x - 5, y = tl.y - 5, w = (br.x - tl.x) + 10, h = (br.y - tl.y) + 10;
    ovCtx.lineJoin = 'round';
    haloStroke(ovCtx, () => ovCtx.strokeRect(x, y, w, h), 2, accent, objs.length > 1 ? [8, 5] : []);
    if (objs.length === 1 ? isResizable(objs[0]) : true) {
      const hs = handleRects({ x, y, w, h });
      ovCtx.lineWidth = 2;
      for (const k in hs) {
        const r = hs[k];
        ovCtx.beginPath();
        roundRectPath(ovCtx, r.x, r.y, r.w, r.h, 3);
        ovCtx.save();
        ovCtx.shadowColor = 'rgba(15,23,42,.3)'; ovCtx.shadowBlur = 5; ovCtx.shadowOffsetY = 1;
        ovCtx.fillStyle = '#fff'; ovCtx.fill();
        ovCtx.restore();
        ovCtx.strokeStyle = accent; ovCtx.stroke();
      }
    }
    // anchor dots for things a connector can attach to
    if (objs.length === 1 && isLinkable(objs[0]) && tool === 'connector') {
      ovCtx.fillStyle = accent;
      for (const p of [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]) {
        ovCtx.beginPath(); ovCtx.arc(p[0], p[1], 4, 0, Math.PI * 2); ovCtx.fill();
      }
    }
  }

  // --- hover outline (select tool): what a click would pick, before it is picked
  if (pointer.hoverId && !gesture && tool === 'select') {
    const ho = d.objects.find(o => o.id === pointer.hoverId);
    if (ho && !selection.has(ho.id)) {
      const hb = bounds(ho);
      const t1 = toScreen(hb.x, hb.y), t2 = toScreen(hb.x + hb.w, hb.y + hb.h);
      haloStroke(ovCtx, () => ovCtx.strokeRect(t1.x - 3, t1.y - 3, t2.x - t1.x + 6, t2.y - t1.y + 6), 1.5, hexA(accent, .8));
    }
  }

  // --- marquee
  if (draft.marquee) {
    const m = draft.marquee;
    const a = toScreen(Math.min(m.x1, m.x2), Math.min(m.y1, m.y2));
    const b = toScreen(Math.max(m.x1, m.x2), Math.max(m.y1, m.y2));
    const mw = b.x - a.x, mh = b.y - a.y;
    ovCtx.fillStyle = hexA(accent, .12);
    ovCtx.fillRect(a.x, a.y, mw, mh);
    haloStroke(ovCtx, () => ovCtx.strokeRect(a.x + .5, a.y + .5, mw, mh), 1.5, accent);
    const n = objs.length;
    if (n && mw > 48 && mh > 24) {
      const label = `${n} selected`;
      ovCtx.font = '600 11px system-ui, sans-serif';
      const tw = ovCtx.measureText(label).width + 12;
      ovCtx.fillStyle = accent;
      ovCtx.fillRect(a.x, a.y - 20, tw, 18);
      ovCtx.fillStyle = '#fff';
      ovCtx.fillText(label, a.x + 6, a.y - 7);
    }
  }

  // --- connector in progress
  if (draft.linkFrom) {
    const from = draft.linkFrom.objectId
      ? d.objects.find(o => o.id === draft.linkFrom.objectId)
      : null;
    const target = draft.linkTo || draft.linkFrom;
    const anchor = from ? edgePoint(from, target) : { x: draft.linkFrom.x, y: draft.linkFrom.y };
    const a = toScreen(anchor.x, anchor.y);
    const b = toScreen(target.x, target.y);
    ovCtx.strokeStyle = hexA(accent, .85);
    ovCtx.lineWidth = 2;
    ovCtx.setLineDash([6, 5]);
    ovCtx.beginPath(); ovCtx.moveTo(a.x, a.y); ovCtx.lineTo(b.x, b.y); ovCtx.stroke();
    ovCtx.setLineDash([]);
    if (draft.linkHover) {
      const hb = bounds(draft.linkHover);
      const t1 = toScreen(hb.x, hb.y), t2 = toScreen(hb.x + hb.w, hb.y + hb.h);
      ovCtx.strokeStyle = accent; ovCtx.lineWidth = 2;
      ovCtx.strokeRect(t1.x - 3, t1.y - 3, t2.x - t1.x + 6, t2.y - t1.y + 6);
    }
  }

  // --- eraser ring
  // The ring is drawn straight onto the screen layer, so its radius is the plain
  // screen-pixel radius. eraseAt() rubs out eraserRadius()/zoom in world units,
  // which is the same constant size on screen — multiplying here as well used to
  // scale the ring by the zoom and leave it nowhere near what it actually erased.
  if (tool === 'eraser' && pointer.inside && !draft.marquee) {
    const rad = eraserRadius();
    ovCtx.strokeStyle = 'rgba(130,138,155,.9)';
    ovCtx.fillStyle = 'rgba(130,138,155,.12)';
    ovCtx.lineWidth = 1.5;
    ovCtx.beginPath(); ovCtx.arc(pointer.sx, pointer.sy, rad, 0, Math.PI * 2);
    ovCtx.fill(); ovCtx.stroke();
  }

  // --- laser trail
  if (laser.points.length) {
    const life = 720;
    laser.points = laser.points.filter(p => ts - p.t < life);
    if (laser.points.length > 1) {
      for (let i = 1; i < laser.points.length; i++) {
        const p0 = laser.points[i - 1], p1 = laser.points[i];
        const age = (ts - p1.t) / life;
        const alpha = Math.max(0, 1 - age);
        ovCtx.strokeStyle = `rgba(255,59,82,${alpha * 0.85})`;
        ovCtx.lineWidth = 4 + 6 * alpha;
        ovCtx.lineCap = 'round';
        ovCtx.beginPath(); ovCtx.moveTo(p0.sx, p0.sy); ovCtx.lineTo(p1.sx, p1.sy); ovCtx.stroke();
      }
      const last = laser.points[laser.points.length - 1];
      const g = ovCtx.createRadialGradient(last.sx, last.sy, 0, last.sx, last.sy, 16);
      g.addColorStop(0, 'rgba(255,90,105,.95)');
      g.addColorStop(.45, 'rgba(255,59,82,.45)');
      g.addColorStop(1, 'rgba(255,59,82,0)');
      ovCtx.fillStyle = g;
      ovCtx.beginPath(); ovCtx.arc(last.sx, last.sy, 16, 0, Math.PI * 2); ovCtx.fill();
    }
  }

  ovCtx.restore();
}

function handleRects(box) {
  const s = HANDLE;
  const mk = (x, y) => ({ x: x - s / 2, y: y - s / 2, w: s, h: s });
  return {
    nw: mk(box.x, box.y),
    ne: mk(box.x + box.w, box.y),
    sw: mk(box.x, box.y + box.h),
    se: mk(box.x + box.w, box.y + box.h),
  };
}
function hitHandle(sx, sy) {
  const sb = selection.bounds();
  if (!sb) return null;
  const objs = selection.objects();
  if (objs.length === 1 && !isResizable(objs[0])) return null;
  const tl = toScreen(sb.x, sb.y), br = toScreen(sb.x + sb.w, sb.y + sb.h);
  const box = { x: tl.x - 5, y: tl.y - 5, w: (br.x - tl.x) + 10, h: (br.y - tl.y) + 10 };
  const hs = handleRects(box);
  for (const k in hs) {
    const r = hs[k];
    if (sx >= r.x - 5 && sx <= r.x + r.w + 5 && sy >= r.y - 5 && sy <= r.y + r.h + 5) return k;
  }
  return null;
}

function cssVar(name) {
  return getComputedStyle(root).getPropertyValue(name).trim();
}
function hexA(hex, a) {
  const { r, g, b } = hexRGB(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/* ---------------------------------------------------------------- viewport */
function setZoom(z, centerScreen) {
  const d = activeDoc();
  if (!d) return;
  const next = clamp(z, 0.04, 8);
  const cx = centerScreen ? centerScreen.x : viewW / 2;
  const cy = centerScreen ? centerScreen.y : viewH / 2;
  const before = toWorld(cx, cy);
  d.zoom = next;
  const after = toWorld(cx, cy);
  d.pan.x += (after.x - before.x) * d.zoom;
  d.pan.y += (after.y - before.y) * d.zoom;
  updateZoomLabel();
  touch();
  requestRender('view');
}
function zoomBy(f, center) { setZoom(view().zoom * f, center); }
// Wheel notches and the +/− buttons glide to their target instead of jumping;
// successive notches fold into one target so a fast scroll still lands exactly.
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let zoomAnim = null, zoomTarget = null;
function smoothZoomTo(target, center) {
  const d = activeDoc();
  if (!d) return;
  const c = center || { x: viewW / 2, y: viewH / 2 };
  if (reducedMotion) { zoomTarget = null; setZoom(target, c); return; }
  zoomTarget = { z: clamp(target, 0.04, 8), cx: c.x, cy: c.y };
  if (zoomAnim) return;
  const step = () => {
    const doc = activeDoc();
    if (!doc || !zoomTarget) { zoomAnim = null; zoomTarget = null; return; }
    const diff = zoomTarget.z - doc.zoom;
    if (Math.abs(diff) < 0.0015) { setZoom(zoomTarget.z, { x: zoomTarget.cx, y: zoomTarget.cy }); zoomAnim = null; zoomTarget = null; return; }
    setZoom(doc.zoom + diff * 0.32, { x: zoomTarget.cx, y: zoomTarget.cy });
    zoomAnim = requestAnimationFrame(step);
  };
  zoomAnim = requestAnimationFrame(step);
}
function smoothZoomBy(f, center) {
  const base = zoomTarget ? zoomTarget.z : view().zoom;
  smoothZoomTo(base * f, center);
}
const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
function openZoomMenu() {
  const menu = byId('zoom-menu');
  const anchor = byId('zoom-hud');
  if (!menu || !anchor) return;
  closeAllMenus();
  menu.classList.add('show');
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, r.top - menu.offsetHeight - 8) + 'px';
  const current = Math.round(view().zoom * 100);
  menu.querySelectorAll('[data-zoom]').forEach(b => b.classList.toggle('current', Number(b.dataset.zoom) === current));
}
function updateZoomLabel() {
  const el = byId('zoom-val');
  if (el) el.textContent = Math.round(view().zoom * 100) + '%';
}
function contentBounds(d) {
  if (!d || !d.objects.length) return null;
  let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity;
  for (const o of d.objects) {
    const bb = bounds(o);
    a = Math.min(a, bb.x); b = Math.min(b, bb.y);
    c = Math.max(c, bb.x + bb.w); e = Math.max(e, bb.y + bb.h);
  }
  return { x: a, y: b, w: c - a, h: e - b };
}
function focusContent() {
  const target = contentBounds(activeDoc());
  if (!target) {
    resetView();
    toast('This board is empty — view reset to the starting point.');
    return;
  }
  zoomToFit(target);
}

let minimapView = null;
function paintMinimap() {
  const host = byId('board-minimap');
  const d = activeDoc();
  const w = minimapCanvas.clientWidth || 148;
  const h = minimapCanvas.clientHeight || 92;
  minimapCtx.save();
  minimapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  minimapCtx.clearRect(0, 0, w, h);
  minimapCtx.fillStyle = paperColors().paper;
  minimapCtx.fillRect(0, 0, w, h);
  const content = contentBounds(d);
  host.classList.toggle('empty', !content);
  if (!d || !content) { minimapView = null; minimapCtx.restore(); return; }
  const viewport = viewportWorld(0);
  let x1 = Math.min(content.x, viewport.x), y1 = Math.min(content.y, viewport.y);
  let x2 = Math.max(content.x + content.w, viewport.x + viewport.w);
  let y2 = Math.max(content.y + content.h, viewport.y + viewport.h);
  const padx = Math.max(24, (x2 - x1) * .08), pady = Math.max(24, (y2 - y1) * .08);
  x1 -= padx; x2 += padx; y1 -= pady; y2 += pady;
  const scale = Math.min((w - 10) / Math.max(1, x2 - x1), (h - 10) / Math.max(1, y2 - y1));
  const ox = (w - (x2 - x1) * scale) / 2 - x1 * scale;
  const oy = (h - (y2 - y1) * scale) / 2 - y1 * scale;
  minimapView = { scale, ox, oy };
  for (const o of d.objects) {
    const b = bounds(o);
    minimapCtx.fillStyle = o.color || (o.type === 'image' ? '#7a8699' : isPlayable(o) ? '#3d4657' : '#5b6cff');
    minimapCtx.globalAlpha = o.type === 'path' || o.type === 'line' || o.type === 'arrow' ? .72 : .48;
    minimapCtx.fillRect(b.x * scale + ox, b.y * scale + oy, Math.max(1.5, b.w * scale), Math.max(1.5, b.h * scale));
  }
  minimapCtx.globalAlpha = 1;
  minimapCtx.strokeStyle = cssVar('--accent') || '#5b6cff';
  minimapCtx.lineWidth = 1.5;
  minimapCtx.fillStyle = 'rgba(91,108,255,.09)';
  const vx = viewport.x * scale + ox, vy = viewport.y * scale + oy;
  const vw = viewport.w * scale, vh = viewport.h * scale;
  minimapCtx.fillRect(vx, vy, vw, vh);
  minimapCtx.strokeRect(vx, vy, vw, vh);
  minimapCtx.restore();
}

function moveFromMinimap(event) {
  const d = activeDoc();
  if (!d || !minimapView) return;
  const r = minimapCanvas.getBoundingClientRect();
  const wx = (event.clientX - r.left - minimapView.ox) / minimapView.scale;
  const wy = (event.clientY - r.top - minimapView.oy) / minimapView.scale;
  d.pan.x = viewW / 2 - wx * d.zoom;
  d.pan.y = viewH / 2 - wy * d.zoom;
  touch();
  requestRender('view');
}
function zoomToFit(box, animate) {
  const d = activeDoc();
  if (!d) return;
  const target = box || contentBounds(d);
  if (!target || target.w <= 0 || target.h <= 0) { resetView(); return; }
  const pad = 70;
  const z = clamp(Math.min((viewW - pad * 2) / target.w, (viewH - pad * 2) / target.h), 0.04, 2.5);
  const pan = {
    x: viewW / 2 - (target.x + target.w / 2) * z,
    y: viewH / 2 - (target.y + target.h / 2) * z,
  };
  if (animate === false) { d.zoom = z; d.pan = pan; updateZoomLabel(); touch(); requestRender('view'); }
  else animateView(z, pan);
}
function resetView() {
  const d = activeDoc();
  if (!d) return;
  animateView(1, { x: 0, y: 0 });
}
let viewAnim = null;
function animateView(z, pan) {
  const d = activeDoc();
  if (!d) return;
  if (viewAnim) cancelAnimationFrame(viewAnim);
  const z0 = d.zoom, p0 = { x: d.pan.x, y: d.pan.y }, t0 = performance.now(), dur = 320;
  const step = (t) => {
    const k = clamp((t - t0) / dur, 0, 1);
    const e = 1 - Math.pow(1 - k, 3);
    d.zoom = lerp(z0, z, e);
    d.pan.x = lerp(p0.x, pan.x, e);
    d.pan.y = lerp(p0.y, pan.y, e);
    updateZoomLabel();
    requestRender('view');
    if (k < 1) viewAnim = requestAnimationFrame(step);
    else { viewAnim = null; touch(); }
  };
  viewAnim = requestAnimationFrame(step);
}

/* ============================================================================
   TOOLS + POINTER INPUT
   ========================================================================== */
let tool = 'select';
let prevTool = 'pen';
let spaceDown = false;
let shiftDown = false;

const pointer = { sx: 0, sy: 0, inside: false };
const draft = { object: null, marquee: null, linkFrom: null, linkTo: null, linkHover: null };
const pointers = new Map();
let gesture = null;     // { type, ... }
let pinch = null;

const DRAW_TOOLS = { pen: 1, highlighter: 1, rect: 1, ellipse: 1, triangle: 1, line: 1, arrow: 1 };

function setTool(next, opts) {
  if (next === tool) return;
  if (tool !== 'hand') prevTool = tool;
  tool = next;
  pointer.hoverId = null; pointer.cursor = ''; stage.style.cursor = '';
  draft.linkFrom = null; draft.linkTo = null; draft.linkHover = null;
  if (!(next === 'select' || next === 'connector' || next === 'text')) selection.clear();
  $$('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === next));
  moveDockMarker();
  updateStageCursor();
  syncStyleBar();
  // Straight away, not on the next frame: picking the pen and drawing in the same
  // movement must not have the first stroke swallowed by a player.
  syncMediaLayer();
  requestRender('main');
  if (!opts || opts.hint !== false) toolHint(next);
}
function moveDockMarker() {
  const marker = byId('dock-marker');
  const btn = $('#dock-inner .tool.active');
  if (!marker) return;
  if (!btn) { marker.classList.add('hide'); return; }
  marker.classList.remove('hide');
  const inner = byId('dock-inner');
  marker.style.transform = `translateY(${btn.offsetTop - inner.offsetTop}px)`;
}
function updateStageCursor() {
  const t = spaceDown ? 'hand' : tool;
  stage.classList.remove('mode-pan', 'mode-panning', 'mode-draw', 'mode-erase', 'mode-text');
  if (t === 'hand') stage.classList.add('mode-pan');
  else if (t === 'eraser') stage.classList.add('mode-erase');
  else if (t === 'text') stage.classList.add('mode-text');
  else if (DRAW_TOOLS[t] || t === 'sticky' || t === 'mindmap' || t === 'connector' || t === 'laser') stage.classList.add('mode-draw');
}
const TOOL_HINTS = {
  pen: 'Vẽ tự do bằng chuột hoặc bút cảm ứng.',
  highlighter: 'Bút đánh dấu — kéo ngang qua chữ hoặc hình để tô sáng.',
  eraser: 'Kéo để xóa nét vẽ (ảnh và trang PDF được giữ nguyên). Dùng [ và ] để đổi cỡ tẩy.',
  rect: 'Kéo để vẽ hình chữ nhật. Giữ Shift để vẽ hình vuông.',
  ellipse: 'Kéo để vẽ hình bầu dục. Giữ Shift để vẽ hình tròn.',
  line: 'Kéo để vẽ đường thẳng. Giữ Shift để khóa góc 45°.',
  arrow: 'Kéo từ điểm đầu đến đầu mũi tên.',
  text: 'Nhấn vào bất kỳ vị trí nào trên bảng rồi gõ chữ.',
  sticky: 'Nhấn vào bảng để đặt giấy ghi chú.',
  mindmap: 'Nhấn để tạo nút sơ đồ tư duy. Nhấn Tab thêm nhánh con, Enter thêm nhánh ngang.',
  connector: 'Nhấn vào hình thứ nhất, rồi hình thứ hai để nối với nhau.',
  laser: 'Bút chỉ laser — vệt sáng tự mờ dần, không lưu lên bảng.',
  hand: 'Kéo để di chuyển bảng. Có thể giữ phím Cách (Space) từ mọi công cụ.',
  select: '',
};
function toolHint(t) { if (TOOL_HINTS[t]) flashHint(TOOL_HINTS[t]); }

let hintTimer = null;
function flashHint(msg, ms) {
  const el = byId('stage-hint');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => el.classList.remove('show'), ms || 2600);
}

function eraserRadius() {
  const legacyRadius = 8 + (prefs.eraserSize || 2) * 9;
  return clamp(Number(prefs.eraserRadius) || legacyRadius, 4, 120);
}

/* ------------------------------------------------------------- hit helpers */
function pickAt(wx, wy, filter) {
  const d = activeDoc();
  if (!d) return null;
  const tol = 7 / d.zoom;
  for (let i = d.objects.length - 1; i >= 0; i--) {
    const o = d.objects[i];
    if (filter && !filter(o)) continue;
    if (hitObject(o, wx, wy, tol)) return o;
  }
  return null;
}
/* The connector tool aims at whole shapes, so anywhere inside counts — you
   should not have to hit the thin outline of an empty rectangle. */
function pickShapeAt(wx, wy) {
  const d = activeDoc();
  if (!d) return null;
  const tol = 7 / d.zoom;
  let best = null, bestArea = Infinity;
  for (const o of d.objects) {
    if (!isLinkable(o)) continue;
    const b = bounds(o);
    if (wx < b.x - tol || wx > b.x + b.w + tol || wy < b.y - tol || wy > b.y + b.h + tol) continue;
    const area = b.w * b.h;
    if (area < bestArea) { best = o; bestArea = area; }
  }
  return best;
}

/* ============================================================================
   POINTER EVENTS
   ========================================================================== */
stage.addEventListener('contextmenu', e => e.preventDefault());

stage.addEventListener('pointerenter', () => { pointer.inside = true; });
stage.addEventListener('pointerleave', () => { pointer.inside = false; pointer.hoverId = null; pointer.cursor = ''; stage.style.cursor = ''; requestRender('ov'); });
// With the select tool, the cursor says what a press would do (move / resize) and
// the object under the pointer is outlined, so the choice is visible before it is made.
function updateSelectHover(sx, sy) {
  const d = activeDoc();
  let hoverId = null, cursor = '';
  if (d && boardIsEditable()) {
    const handle = hitHandle(sx, sy);
    if (handle) cursor = handle === 'nw' || handle === 'se' ? 'nwse-resize' : 'nesw-resize';
    else if (d.objects.length <= 600) {
      const p = toWorld(sx, sy);
      const hit = pickAt(p.x, p.y);
      hoverId = hit ? hit.id : null;
      if (hit) cursor = 'move';
    }
  }
  if (pointer.hoverId !== hoverId) { pointer.hoverId = hoverId; requestRender('ov'); }
  if (pointer.cursor !== cursor) { pointer.cursor = cursor; stage.style.cursor = cursor; }
}

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.editor')) return;
  // A player's grab bar is deliberately treated as board: dragging it moves the
  // box exactly as dragging a picture does. The player's body is not — it keeps
  // its own gesture so pressing play never starts a stroke.
  if (e.target !== stage && e.target.tagName !== 'CANVAS' && !e.target.closest('.wb-media-grab')) return;
  shiftDown = e.shiftKey;

  // Commit an open text box rather than relying on the browser to fire blur.
  // If that blur never arrived the board used to swallow every click and look
  // completely frozen — the one thing this rewrite must never do.
  if (editorEl) { closeEditor(); e.preventDefault(); return; }

  closeAllMenus();
  stage.setPointerCapture && stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  // two fingers => pan + pinch zoom, whatever the tool
  if (e.pointerType === 'touch' && pointers.size >= 2) {
    abortGesture();
    startPinch();
    e.preventDefault();
    return;
  }
  if (gesture) return;   // ignore extra buttons mid-gesture

  const { sx, sy } = eventPoint(e);
  pointer.sx = sx; pointer.sy = sy;
  const p = toWorld(sx, sy);

  // right-click on a shape opens its menu; right-drag pans
  if (e.button === 2) {
    const hit = pickAt(p.x, p.y);
    if (hit && tool === 'select') {
      if (!selection.has(hit.id)) selection.set([hit.id]);
      syncStyleBar();
      requestRender('ov');
      openObjectMenu(e.clientX, e.clientY);
      return;
    }
  }

  const wantsPan = e.button === 1 || e.button === 2 || spaceDown || tool === 'hand';
  if (wantsPan) {
    e.preventDefault();
    gesture = { type: 'pan', lastX: e.clientX, lastY: e.clientY, moved: false, id: e.pointerId };
    stage.classList.add('mode-panning');
    return;
  }
  if (e.button !== 0) return;

  if (!boardIsEditable() && tool !== 'laser') {
    if (tool === 'select') {
      const hit = pickAt(p.x, p.y);
      if (hit) selection.set([hit.id]); else selection.clear();
      syncStyleBar();
      requestRender('ov');
    }
    gesture = null;
    return;
  }

  gesture = { id: e.pointerId };
  switch (tool) {
    case 'select':      startSelectGesture(sx, sy, p, e); break;
    case 'pen':
    case 'highlighter': startFreehand(p, e); break;
    case 'eraser':      startErase(p); break;
    case 'rect': case 'ellipse': case 'triangle':
    case 'line': case 'arrow':  startShape(p); break;
    case 'text':        gesture = null; openTextTool(p); break;
    case 'sticky':      gesture = null; dropSticky(p); break;
    case 'mindmap':     gesture = null; dropNode(p); break;
    case 'connector':   gesture = null; connectorClick(p); break;
    case 'laser':       gesture = { type: 'laser', id: e.pointerId }; pushLaser(sx, sy); break;
    default:            gesture = null;
  }
});

stage.addEventListener('pointermove', (e) => {
  const { sx, sy } = eventPoint(e);
  pointer.sx = sx; pointer.sy = sy; pointer.inside = true;
  shiftDown = e.shiftKey;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pinch && pointers.size >= 2) { updatePinch(); e.preventDefault(); return; }
  if (tool === 'eraser' && !gesture) requestRender('ov');
  if (tool === 'select' && !gesture) updateSelectHover(sx, sy);
  if (tool === 'connector' && draft.linkFrom) {
    const p = toWorld(sx, sy);
    draft.linkTo = p;
    draft.linkHover = pickShapeAt(p.x, p.y);
    requestRender('ov');
  }
  if (!gesture || (gesture.id != null && gesture.id !== e.pointerId)) return;

  const p = toWorld(sx, sy);
  switch (gesture.type) {
    case 'pan': {
      const d = activeDoc();
      d.pan.x += e.clientX - gesture.lastX;
      d.pan.y += e.clientY - gesture.lastY;
      gesture.lastX = e.clientX; gesture.lastY = e.clientY;
      gesture.moved = true;
      requestRender('view');
      break;
    }
    case 'freehand': {
      const pts = gesture.obj.pts;
      const last = pts[pts.length - 1];
      const minD = 1.1 / view().zoom;
      if (Math.hypot(p.x - last.x, p.y - last.y) < minD) break;
      const pr = e.pressure && e.pointerType === 'pen' ? clamp(e.pressure * 1.6, .25, 1.6) : 1;
      pts.push({ x: p.x, y: p.y, p: pr });
      requestRender('main');
      break;
    }
    case 'shape':  updateShape(p); break;
    case 'move':   moveGesture(p); break;
    case 'resize': resizeGesture(p); break;
    case 'marquee':
      draft.marquee.x2 = p.x; draft.marquee.y2 = p.y;
      requestRender('ov');
      break;
    case 'erase':  eraseAt(p); break;
    case 'laser':  pushLaser(sx, sy); break;
  }
});

function endPointer(e) {
  if (e) {
    pointers.delete(e.pointerId);
    if (pinch && pointers.size < 2) { pinch = null; stage.classList.remove('mode-panning'); touch(); }
    if (gesture && gesture.id != null && gesture.id !== e.pointerId) return;
  }
  if (!gesture) return;
  const g = gesture;
  gesture = null;

  switch (g.type) {
    case 'pan':
      stage.classList.remove('mode-panning');
      touch();
      break;
    case 'freehand': {
      const o = draft.object;
      draft.object = null;
      if (o && o.pts.length >= 1) {
        simplifyPath(o);
        addObjects([o], { label: 'Draw', select: false });
      }
      requestRender('main');
      break;
    }
    case 'shape': {
      const o = draft.object;
      draft.object = null;
      if (o) {
        const b = bounds(o);
        const tiny = (o.type === 'line' || o.type === 'arrow')
          ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 4 / view().zoom
          : (Math.abs(o.w) < 4 / view().zoom && Math.abs(o.h) < 4 / view().zoom);
        if (!tiny) {
          if (o.type !== 'line' && o.type !== 'arrow') Object.assign(o, normRect(o));
          addObjects([o], { label: 'Shape' });
        }
      }
      requestRender('main');
      break;
    }
    case 'move':
      if (g.moved) commitEdit('Move'); else cancelEdit();
      requestRender('main');
      break;
    case 'resize':
      if (g.moved) commitEdit('Resize'); else cancelEdit();
      syncStyleBar();
      requestRender('main');
      break;
    case 'marquee': {
      const m = draft.marquee;
      draft.marquee = null;
      if (m) applyMarquee(m, g.additive);
      requestRender('ov');
      break;
    }
    case 'erase': {
      if (g.removed.length) {
        recordRemove(g.removed, 'Erase');
        selection.clear();
      }
      requestRender('main');
      break;
    }
    case 'click-empty':
      break;
  }
  syncStyleBar();
}
window.addEventListener('pointerup', endPointer, { signal: sig });
window.addEventListener('pointercancel', endPointer, { signal: sig });
function abortGesture() {
  if (gesture && (gesture.type === 'move' || gesture.type === 'resize')) cancelEdit();
  gesture = null;
  draft.object = null;
  draft.marquee = null;
  stage.classList.remove('mode-panning');
  requestRender('main');
}

/* ------------------------------------------------------------------ pinch */
function startPinch() {
  const pts = Array.from(pointers.values());
  if (pts.length < 2) return;
  const r = stage.getBoundingClientRect();
  const cx = (pts[0].x + pts[1].x) / 2 - r.left;
  const cy = (pts[0].y + pts[1].y) / 2 - r.top;
  const d = activeDoc();
  pinch = {
    dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
    zoom: d.zoom,
    center: { x: cx, y: cy },
    world: toWorld(cx, cy),
  };
  stage.classList.add('mode-panning');
}
function updatePinch() {
  const pts = Array.from(pointers.values());
  if (pts.length < 2 || !pinch) return;
  const d = activeDoc();
  const r = stage.getBoundingClientRect();
  const cx = (pts[0].x + pts[1].x) / 2 - r.left;
  const cy = (pts[0].y + pts[1].y) / 2 - r.top;
  const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
  d.zoom = clamp(pinch.zoom * (dist / pinch.dist), 0.04, 8);
  d.pan.x = cx - pinch.world.x * d.zoom;
  d.pan.y = cy - pinch.world.y * d.zoom;
  updateZoomLabel();
  requestRender('view');
}

/* ============================================================================
   SELECT / MOVE / RESIZE
   ========================================================================== */
function startSelectGesture(sx, sy, p, e) {
  const handle = hitHandle(sx, sy);
  if (handle) {
    const objs = selection.objects();
    beginEdit(objs);
    gesture = {
      type: 'resize', id: e.pointerId, handle, moved: false,
      startBox: selection.bounds(),
      originals: objs.map(o => ({ id: o.id, o: cloneObj(o) })),
    };
    return;
  }
  const hit = pickAt(p.x, p.y);
  const additive = e.shiftKey || e.metaKey || e.ctrlKey;
  if (hit) {
    if (additive) {
      selection.toggle(hit.id);
      if (!selection.size) { gesture = null; requestRender('ov'); return; }
    } else if (!selection.has(hit.id)) {
      selection.set([hit.id]);
    }
    const objs = selection.objects();
    beginEdit(withSubtrees(objs));   // dragging a node drags its branch, so record the branch
    gesture = { type: 'move', id: e.pointerId, last: p, moved: false };
    syncStyleBar();
    requestRender('ov');
    return;
  }
  if (!additive) selection.clear();
  draft.marquee = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
  gesture = { type: 'marquee', id: e.pointerId, additive };
  syncStyleBar();
  requestRender('ov');
}

function moveGesture(p) {
  let dx = p.x - gesture.last.x;
  let dy = p.y - gesture.last.y;
  if (shiftDown) {
    // lock to one axis once the drag has a clear direction
    if (!gesture.axis) {
      const tot = { x: Math.abs(p.x - gesture.last.x), y: Math.abs(p.y - gesture.last.y) };
      if (Math.max(tot.x, tot.y) > 0.4) gesture.axis = tot.x > tot.y ? 'x' : 'y';
    }
    if (gesture.axis === 'x') dy = 0;
    if (gesture.axis === 'y') dx = 0;
  } else gesture.axis = null;
  if (!dx && !dy) return;
  const objs = selection.objects();
  const d = activeDoc();
  for (const o of objs) moveObj(o, dx, dy);
  // dragging a mind-map node drags its branch with it
  for (const o of objs) if (o.type === 'node') dragSubtree(d, o, dx, dy, new Set(objs.map(x => x.id)));
  gesture.last = p;
  gesture.moved = true;
  requestRender('main');
}
function withSubtrees(objs) {
  const d = activeDoc();
  if (!d) return objs;
  const out = new Map(objs.map(o => [o.id, o]));
  const walk = (node) => {
    for (const k of nodeChildren(d, node.id)) {
      if (out.has(k.id)) continue;
      out.set(k.id, k);
      walk(k);
    }
  };
  for (const o of objs) if (o.type === 'node') walk(o);
  return Array.from(out.values());
}
function dragSubtree(d, node, dx, dy, already) {
  for (const k of nodeChildren(d, node.id)) {
    if (already.has(k.id)) continue;
    already.add(k.id);
    moveObj(k, dx, dy);
    dragSubtree(d, k, dx, dy, already);
  }
}

function resizeGesture(p) {
  const g = gesture;
  const ob = g.startBox;
  let x1 = ob.x, y1 = ob.y, x2 = ob.x + ob.w, y2 = ob.y + ob.h;
  if (g.handle.includes('w')) x1 = p.x;
  if (g.handle.includes('e')) x2 = p.x;
  if (g.handle.includes('n')) y1 = p.y;
  if (g.handle.includes('s')) y2 = p.y;
  if (x2 < x1) { const t = x1; x1 = x2; x2 = t; }
  if (y2 < y1) { const t = y1; y1 = y2; y2 = t; }
  let nb = { x: x1, y: y1, w: Math.max(4, x2 - x1), h: Math.max(4, y2 - y1) };
  if (shiftDown && ob.w && ob.h) {
    const ratio = ob.w / ob.h;
    if (nb.w / nb.h > ratio) nb.w = nb.h * ratio; else nb.h = nb.w / ratio;
    if (g.handle.includes('w')) nb.x = x2 - nb.w;
    if (g.handle.includes('n')) nb.y = y2 - nb.h;
  }
  const d = activeDoc();
  for (const rec of g.originals) {
    const o = d.objects.find(x => x.id === rec.id);
    if (o) scaleObjTo(o, rec.o, ob, nb);
  }
  g.moved = true;
  requestRender('main');
}

function applyMarquee(m, additive) {
  const d = activeDoc();
  if (!d) return;
  const box = {
    x: Math.min(m.x1, m.x2), y: Math.min(m.y1, m.y2),
    w: Math.abs(m.x2 - m.x1), h: Math.abs(m.y2 - m.y1),
  };
  if (box.w < 3 && box.h < 3) { if (!additive) selection.clear(); return; }
  const hits = d.objects.filter(o => {
    const b = bounds(o);
    return rectContains(box, b) || (o.type === 'path' && rectsOverlap(box, b));
  });
  if (additive) for (const o of hits) selection.add(o.id);
  else selection.set(hits.map(o => o.id));
  syncStyleBar();
}

/* ============================================================================
   DRAWING
   ========================================================================== */
function startFreehand(p, e) {
  const high = tool === 'highlighter';
  const pr = e.pressure && e.pointerType === 'pen' ? clamp(e.pressure * 1.6, .25, 1.6) : 1;
  const o = {
    id: uid(), type: 'path',
    pts: [{ x: p.x, y: p.y, p: pr }],
    color: high ? (prefs.highColor || prefs.color) : prefs.color,
    width: high ? prefs.highWidth : prefs.penWidth,
    mode: high ? 'highlighter' : 'pen',
    vw: !high && e.pointerType === 'pen',
  };
  draft.object = o;
  gesture = { type: 'freehand', id: e.pointerId, obj: o };
  selection.clear();
  requestRender('main');
}
/* Drop points that add nothing — a long lesson of freehand notes shrinks a lot
   and every later hit-test and repaint gets cheaper. */
function simplifyPath(o) {
  const pts = o.pts;
  if (pts.length < 4) return;
  const tol = 0.55;
  const keep = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = keep[keep.length - 1], b = pts[i], c = pts[i + 1];
    if (distToSeg(b.x, b.y, a.x, a.y, c.x, c.y) > tol) keep.push(b);
  }
  keep.push(pts[pts.length - 1]);
  o.pts = keep;
}

function startShape(p) {
  const o = { id: uid(), type: tool, color: prefs.color, width: prefs.penWidth };
  if (tool === 'line' || tool === 'arrow') { o.x1 = p.x; o.y1 = p.y; o.x2 = p.x; o.y2 = p.y; }
  else { o.x = p.x; o.y = p.y; o.w = 0; o.h = 0; o.fill = prefs.fill; }
  draft.object = o;
  gesture = { type: 'shape', id: gesture && gesture.id, start: p };
  selection.clear();
  requestRender('main');
}
function updateShape(p) {
  const o = draft.object;
  if (!o) return;
  const s = gesture.start;
  if (o.type === 'line' || o.type === 'arrow') {
    let x = p.x, y = p.y;
    if (shiftDown) {
      const ang = Math.atan2(y - s.y, x - s.x);
      const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(x - s.x, y - s.y);
      x = s.x + Math.cos(snap) * len;
      y = s.y + Math.sin(snap) * len;
    }
    o.x2 = x; o.y2 = y;
  } else {
    let w = p.x - s.x, h = p.y - s.y;
    if (shiftDown) {
      const m = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m;
    }
    o.x = s.x; o.y = s.y; o.w = w; o.h = h;
  }
  requestRender('main');
}

/* ------------------------------------------------------------------ eraser */
// Say why nothing happened the first time the eraser is dragged over a picture,
// then stay quiet — it is reassurance, not a warning to repeat all lesson.
let picturePassHinted = false;
function hintPictureKept() {
  if (picturePassHinted) return;
  picturePassHinted = true;
  flashHint('The eraser leaves pictures, PDF pages, videos and audio alone — click one and press Delete to remove it.', 4600);
}
function startErase(p) {
  gesture = { type: 'erase', id: gesture && gesture.id, removed: [] };
  eraseAt(p);
}
function eraseAt(p) {
  const d = activeDoc();
  if (!d) return;
  const r = eraserRadius() / d.zoom;
  const box = { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 };
  const doomed = [];
  let skippedPicture = false;
  for (let i = d.objects.length - 1; i >= 0; i--) {
    const o = d.objects[i];
    if (!rectsOverlap(bounds(o), box)) continue;
    if (!hitObject(o, p.x, p.y, r)) continue;
    // Rubbing out annotations must never take the worksheet with them: an
    // imported picture or PDF page covers most of the board, so the eraser would
    // otherwise swallow the whole page the moment it strayed off a pen stroke.
    // Pictures, videos and audio are removed deliberately — click to select,
    // then Delete. A video is the worst thing of all to lose to a stray wipe.
    if (o.type === 'image' || isPlayable(o)) { skippedPicture = true; continue; }
    doomed.push(o);
  }
  if (!doomed.length) {
    if (skippedPicture) hintPictureKept();
    return;
  }
  const ids = new Set(doomed.map(o => o.id));
  for (const o of d.objects) {
    if (o.type === 'link' && ((o.fromId && ids.has(o.fromId)) || (o.toId && ids.has(o.toId)))) ids.add(o.id);
  }
  d.objects.forEach((o, i) => {
    if (ids.has(o.id)) { const c = cloneObj(o); c._idx = i; gesture.removed.push(c); }
  });
  d.objects = d.objects.filter(o => !ids.has(o.id));
  requestRender('main');
}

/* ------------------------------------------------------------------- laser */
function pushLaser(sx, sy) {
  laser.points.push({ sx, sy, t: performance.now() });
  if (laser.points.length > 200) laser.points.splice(0, laser.points.length - 200);
  requestRender('ov');
}

/* ============================================================================
   PLACING TEXT / STICKY / NODES / CONNECTORS
   ========================================================================== */
function openTextTool(p) {
  const o = {
    id: uid(), type: 'text', x: p.x, y: p.y,
    text: '', color: prefs.color, size: prefs.textSize,
  };
  const d = activeDoc();
  d.objects.push(o);
  selection.set([o.id]);
  touch(d.id);
  editText(o, { isNew: true });
  requestRender('main');
}
function dropSticky(p) {
  const w = 190, h = 150;
  const o = {
    id: uid(), type: 'sticky',
    x: p.x - w / 2, y: p.y - h / 2, w, h,
    text: '', bg: prefs.stickyColor || '#ffe57f', size: 17,
  };
  const d = activeDoc();
  d.objects.push(o);
  selection.set([o.id]);
  touch(d.id);
  editText(o, { isNew: true });
  requestRender('main');
}
function dropNode(p) {
  const d = activeDoc();
  const near = pickShapeAt(p.x, p.y);
  const nearNode = near && near.type === 'node' ? near : null;
  const node = makeNode(p.x, p.y, nearNode);
  const created = [node];
  if (nearNode) created.push(makeLink(nearNode.id, node.id, 'curve', levelStyle(node.level).ink));
  for (const o of created) d.objects.push(o);
  if (nearNode) relayoutFrom(d, node);
  selection.set([node.id]);
  touch(d.id);
  editText(node, { isNew: true, diagram: true, extraCreated: created.slice(1) });
  requestRender('main');
}
function connectorClick(p) {
  const d = activeDoc();
  const hit = pickShapeAt(p.x, p.y);
  if (!draft.linkFrom) {
    draft.linkFrom = hit ? { objectId: hit.id, x: p.x, y: p.y } : { x: p.x, y: p.y };
    draft.linkTo = p;
    flashHint(hit ? 'Nhấn vào đối tượng tiếp theo để nối.' : 'Nhấn vào điểm kết thúc mũi tên.');
    requestRender('ov');
    return;
  }
  if (hit && draft.linkFrom.objectId === hit.id) { flashHint('Hãy chọn một đối tượng khác.'); return; }
  const link = { id: uid(), type: 'link', color: prefs.color, width: Math.max(2, prefs.penWidth), style: 'arrow' };
  if (draft.linkFrom.objectId) link.fromId = draft.linkFrom.objectId;
  else { link.x1 = draft.linkFrom.x; link.y1 = draft.linkFrom.y; }
  if (hit) link.toId = hit.id;
  else { link.x2 = p.x; link.y2 = p.y; }
  const pts = linkPoints(link);
  if (link.x1 == null) { link.x1 = pts.a.x; link.y1 = pts.a.y; }
  if (link.x2 == null) { link.x2 = pts.b.x; link.y2 = pts.b.y; }
  draft.linkFrom = null; draft.linkTo = null; draft.linkHover = null;
  addObjects([link], { label: 'Connect' });
  requestRender('all');
}

/* ============================================================================
   IN-PLACE TEXT EDITING
   ========================================================================== */
let editorEl = null;
function editText(o, opts) {
  if (!boardIsEditable()) return;
  opts = opts || {};
  closeEditor();
  const d = activeDoc();
  if (!d) return;
  const z = d.zoom;
  const b = bounds(o);
  const tl = toScreen(b.x, b.y);
  const ta = document.createElement('textarea');
  ta.className = 'editor' + (o.type === 'text' ? '' : ' boxed');
  ta.value = o.text || '';
  ta.spellcheck = false;
  ta.setAttribute('autocomplete', 'off');

  const isBox = o.type !== 'text';
  const size = (o.size || (o.type === 'text' ? prefs.textSize : o.type === 'node' ? (o.level ? 15 : 17) : 17)) * z;
  ta.style.fontSize = size + 'px';
  ta.style.lineHeight = (o.type === 'text' ? 1.28 : (o.type === 'node' ? 1.24 : 1.32));
  ta.style.fontWeight = (o.type === 'node' && !o.level) ? '650' : (o.type === 'sticky' ? '500' : (o.bold ? '700' : '400'));

  if (isBox) {
    const r = normRect(o);
    const s = toScreen(r.x, r.y);
    ta.style.left = s.x + 'px';
    ta.style.top = s.y + 'px';
    ta.style.width = (r.w * z) + 'px';
    ta.style.height = (r.h * z) + 'px';
    ta.style.background = o.type === 'node' ? (o.bg || '#dfe6ff') : (o.bg || '#ffe57f');
    ta.style.color = o.type === 'node' ? (o.color || '#2a3ad6') : (o.ink || '#2b2b22');
    ta.style.textAlign = o.type === 'node' ? 'center' : 'left';
    ta.style.padding = (o.type === 'node' ? 8 : 11) * z + 'px ' + (12 * z) + 'px';
    if (o.type === 'node') ta.style.borderRadius = Math.min(r.h * z / 2, 15 * z) + 'px';
  } else {
    ta.style.left = (tl.x - 4) + 'px';
    ta.style.top = (tl.y - 2) + 'px';
    ta.style.minWidth = Math.max(90, 160 * z) + 'px';
    ta.style.width = Math.max(90, (b.w * z) + 40) + 'px';
    ta.style.height = Math.max(size * 1.5, (b.h * z) + 6) + 'px';
    ta.style.color = o.color;
    ta.style.background = 'color-mix(in srgb, var(--paper) 82%, transparent)';
    ta.style.whiteSpace = 'pre';
    ta.style.overflow = 'hidden';
  }

  stage.appendChild(ta);
  editorEl = ta;
  const autoGrow = () => {
    if (isBox) return;
    ta.style.height = 'auto';
    ta.style.height = (ta.scrollHeight + 2) + 'px';
    measureCtx.font = fontFor({ ...o, size: (o.size || prefs.textSize) });
    let maxw = 0;
    for (const l of ta.value.split('\n')) maxw = Math.max(maxw, measureCtx.measureText(l).width);
    ta.style.width = Math.max(90, maxw * z + 46) + 'px';
  };
  ta.addEventListener('input', autoGrow);
  requestAnimationFrame(() => { ta.focus(); if (!opts.isNew) ta.select(); autoGrow(); });

  let closed = false;
  const finish = (next) => {
    if (closed) return;
    closed = true;
    const value = ta.value;
    ta.remove();
    if (editorEl === ta) editorEl = null;
    const doc = activeDoc();
    const still = doc && doc.objects.find(x => x.id === o.id);
    if (!still) { requestRender('main'); return; }

    if (opts.isNew) {
      if (!value.trim() && o.type === 'text') {
        // an empty click should not litter the board
        doc.objects = doc.objects.filter(x => x.id !== o.id);
        selection.clear();
        requestRender('main');
        return;
      }
      still.text = value;
      if (still.type === 'text') fitTextBox(still);
      const created = [still];
      if (opts.extraCreated) created.push(...opts.extraCreated.filter(x => doc.objects.includes(x)));
      recordAdd(created, 'Add');
    } else if (value !== (opts.original || '')) {
      beginEdit([still]);
      still.text = value;
      if (still.type === 'text') fitTextBox(still);
      commitEdit('Edit text');
    }
    if (still.type === 'node') relayoutFrom(doc, still);
    touch();
    requestRender('all');
    if (next && still.type === 'node') {
      const grown = growNode(still, next);
      if (grown) setTimeout(() => editText(grown, { isNew: false, diagram: true, original: '' }), 20);
    } else if (next === 'newline-below' && still.type === 'text') {
      // nothing
    }
    if (opts.isNew && (o.type === 'sticky' || o.type === 'node')) setTool('select', { hint: false });
  };
  opts.original = opts.original == null ? (o.text || '') : opts.original;

  ta.__finish = finish;
  ta.addEventListener('blur', () => finish(null));
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); finish(null); stage.focus(); return; }
    if (opts.diagram || o.type === 'node') {
      if (e.key === 'Tab') { e.preventDefault(); finish('child'); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish('sibling'); return; }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(null); return; }
  });
}
function closeEditor() {
  const e = editorEl;
  if (!e) return;
  editorEl = null;
  if (typeof e.__finish === 'function') e.__finish(null);   // commits the words
  if (e.parentNode) e.remove();
}
/* Any click outside the stage — a tool, a tab, the ⋯ menu — also puts the words
   away first, so nothing is ever lost by clicking somewhere else. */
window.addEventListener('pointerdown', (e) => {
  if (!editorEl) return;
  if (e.target.closest('.editor') || e.target.closest('#stage')) return;
  closeEditor();
}, { capture: true, signal: sig });
window.addEventListener('blur', () => { if (editorEl) closeEditor(); }, { signal: sig });
function fitTextBox(o) {
  const m = textMetrics(o);
  o.w = m.w; o.h = m.h;
}

/* double click: edit whatever is under the cursor, or make new text */
stage.addEventListener('dblclick', (e) => {
  if (e.target.closest('.editor')) return;
  if (!boardIsEditable()) return;
  const { sx, sy } = eventPoint(e);
  const p = toWorld(sx, sy);
  const hit = pickAt(p.x, p.y);
  if (hit && (hit.type === 'text' || hit.type === 'sticky' || hit.type === 'node')) {
    selection.set([hit.id]);
    editText(hit, { original: hit.text || '', diagram: hit.type === 'node' });
    return;
  }
  if (!hit && (tool === 'select' || tool === 'hand')) {
    setTool('text', { hint: false });
    openTextTool(p);
  }
});

/* ============================================================================
   WHEEL  —  trackpad pan, ctrl/⌘ + wheel or plain wheel zooms
   ========================================================================== */
/* A mouse wheel and a trackpad both arrive as "wheel", but people expect
   different things from them: a wheel should zoom (that is what the old build
   did, and what a teacher with a mouse reaches for), while two fingers on a
   trackpad should slide the board around. A wheel notch sends a large, whole,
   purely-vertical delta; a trackpad sends small ones and usually some deltaX. */
function looksLikeMouseWheel(e) {
  if (e.deltaMode !== 0) return true;                 // line/page mode is always a wheel
  if (e.deltaX !== 0) return false;
  const dy = Math.abs(e.deltaY);
  return dy >= 45 && Number.isInteger(e.deltaY);
}
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const d = activeDoc();
  if (!d) return;
  const { sx, sy } = eventPoint(e);

  if (e.ctrlKey || e.metaKey) {                        // pinch-zoom gesture, or ⌘+scroll
    setZoom(d.zoom * Math.exp(-e.deltaY * 0.0125), { x: sx, y: sy });
    return;
  }
  if (e.shiftKey) {                                    // sideways
    d.pan.x -= (e.deltaY || e.deltaX);
    requestRender('view'); touch();
    return;
  }
  if (looksLikeMouseWheel(e)) {
    const step = e.deltaMode === 0 ? e.deltaY / 100 : e.deltaY;
    smoothZoomBy(Math.pow(0.9, step), { x: sx, y: sy });
    return;
  }
  d.pan.x -= e.deltaX;
  d.pan.y -= e.deltaY;
  requestRender('view');
  touch();
}, { passive: false });

/* ============================================================================
   KEYBOARD
   ========================================================================== */
const TOOL_KEYS = { v: 'select', h: 'hand', p: 'pen', d: 'highlighter', e: 'eraser', r: 'rect',
                    o: 'ellipse', l: 'line', a: 'arrow', t: 'text', s: 'sticky', m: 'mindmap',
                    c: 'connector', x: 'laser' };

window.addEventListener('keydown', (e) => {
  if (e.key === 'Shift') { shiftDown = true; }
  const tag = e.target.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable;
  const mod = e.metaKey || e.ctrlKey;
  const editable = boardIsEditable();

  if (typing) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }

  if (e.key === 'Escape') {
    if (anyModalOpen()) { dismissTopModal(); return; }
    if (present) { setPresent(false); return; }
    if (draft.linkFrom) { draft.linkFrom = draft.linkTo = draft.linkHover = null; requestRender('ov'); return; }
    if (selection.size) { selection.clear(); syncStyleBar(); requestRender('ov'); return; }
    if (tool !== 'select') setTool('select');
    return;
  }
  if (anyModalOpen()) return;

  if (e.key === ' ' && !spaceDown) {
    spaceDown = true; updateStageCursor(); e.preventDefault(); return;
  }

  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (!editable) return;
    if (e.shiftKey) redo(); else undo();
    return;
  }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); if (editable) redo(); return; }
  if (mod && e.key.toLowerCase() === 'c') { if (copySelection()) flashHint('Copied'); return; }
  if (mod && e.key.toLowerCase() === 'x') {
    if (!editable) return;
    if (copySelection()) { deleteObjects(Array.from(selection.ids)); flashHint('Cut'); }
    return;
  }
  if (mod && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    if (editable && selection.size) duplicateObjects(Array.from(selection.ids));
    return;
  }
  if (mod && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    const d = activeDoc();
    if (d) { selection.set(d.objects.map(o => o.id)); syncStyleBar(); requestRender('ov'); }
    return;
  }
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); exportBoardFile(); return; }
  if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); smoothZoomBy(1.25); return; }
  if (mod && e.key === '-') { e.preventDefault(); smoothZoomBy(1 / 1.25); return; }
  if (mod && e.key === '0') { e.preventDefault(); resetView(); return; }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (editable && selection.size) { e.preventDefault(); deleteObjects(Array.from(selection.ids)); }
    return;
  }
  if (e.key === 'Tab') {
    if (!editable) return;
    const sel = selection.objects();
    if (sel.length === 1 && sel[0].type === 'node') {
      e.preventDefault();
      const n = growNode(sel[0], 'child');
      if (n) setTimeout(() => editText(n, { diagram: true, original: '' }), 20);
    }
    return;
  }
  if (e.key === 'Enter') {
    if (!editable) return;
    const sel = selection.objects();
    if (sel.length === 1) {
      e.preventDefault();
      const o = sel[0];
      if (o.type === 'node') {
        const n = growNode(o, 'sibling');
        if (n) setTimeout(() => editText(n, { diagram: true, original: '' }), 20);
      } else if (o.type === 'text' || o.type === 'sticky') {
        editText(o, { original: o.text || '' });
      }
    }
    return;
  }
  if (e.key === 'F2') {
    if (!editable) return;
    const d = activeDoc();
    if (d) startRename(d);
    return;
  }
  if (e.key === '?' || (e.key === '/' && e.shiftKey)) { openModal('m-help'); return; }
  if (e.key === 'f' || e.key === 'F') { setPresent(!present); return; }
  if (e.key === 'b' || e.key === 'B') { ringBell(); return; }
  if (e.key === '[') {
    if (!editable) return;
    if (selection.size && !e.shiftKey) reorder(Array.from(selection.ids), 'back');
    else { prefs.eraserRadius = clamp(eraserRadius() - 4, 4, 120); savePrefs(); syncStyleBar(); requestRender('ov'); }
    return;
  }
  if (e.key === ']') {
    if (!editable) return;
    if (selection.size && !e.shiftKey) reorder(Array.from(selection.ids), 'front');
    else { prefs.eraserRadius = clamp(eraserRadius() + 4, 4, 120); savePrefs(); syncStyleBar(); requestRender('ov'); }
    return;
  }
  if (e.shiftKey && e.key === '!') { zoomToFit(); return; }         // ⇧1
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const d = activeDoc();
    if (!d) return;
    const step = (e.shiftKey ? 10 : 1);
    const dx = (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0);
    const dy = (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
    if (selection.size && editable) {
      e.preventDefault();
      const objs = selection.objects();
      beginEdit(objs);
      for (const o of objs) moveObj(o, dx, dy);
      commitEdit('Nudge');
      requestRender('main');
    } else {
      e.preventDefault();
      const panStep = e.shiftKey ? 24 : 60;
      d.pan.x -= dx * panStep; d.pan.y -= dy * panStep;
      requestRender('view'); touch();
    }
    return;
  }
  // Plain keys zoom and navigate too: = / + in, − out, 0 back to 100%, Home to the start.
  if (!mod && !e.altKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); smoothZoomBy(1.25); return; }
  if (!mod && !e.altKey && e.key === '-') { e.preventDefault(); smoothZoomBy(1 / 1.25); return; }
  if (!mod && !e.altKey && (e.key === '0' || e.key === 'Home')) { e.preventDefault(); resetView(); return; }
  if (!mod && !e.altKey && TOOL_KEYS[e.key.toLowerCase()]) {
    const nextTool = TOOL_KEYS[e.key.toLowerCase()];
    if (editable || VIEWER_TOOLS.includes(nextTool)) setTool(nextTool);
    return;
  }
  if (!mod && e.key >= '1' && e.key <= '9') {
    const idx = parseInt(e.key, 10) - 1;
    if (ws.docs[idx]) setActiveDoc(ws.docs[idx].id);
  }
}, { signal: sig });
window.addEventListener('keyup', (e) => {
  if (e.key === 'Shift') shiftDown = false;
  if (e.key === ' ') { spaceDown = false; updateStageCursor(); }
}, { signal: sig });
window.addEventListener('blur', () => { spaceDown = false; shiftDown = false; updateStageCursor(); }, { signal: sig });

/* ============================================================================
   PASTE / DROP
   ========================================================================== */
window.addEventListener('paste', async (e) => {
  if (!boardIsEditable()) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const items = e.clipboardData ? Array.from(e.clipboardData.items) : [];
  const center = toWorld(viewW / 2, viewH / 2);
  let handled = false;

  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) { handled = true; await insertImageFile(file, center); }
    }
  }
  if (handled) return;

  const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
  const pastedVideoId = parseYouTubeId(text);
  if (pastedVideoId) {
    const w = Math.min(640, Math.max(260, viewW / view().zoom * 0.6));
    const h = w * 9 / 16 + GRAB_BAR_H;
    addObjects([{ id: uid(), type: 'embed', provider: 'youtube', videoId: pastedVideoId, name: 'YouTube video', x: center.x - w / 2, y: center.y - h / 2, w, h }],
      { label: 'Add YouTube video' });
    setTool('select', { hint: false });
    requestRender('main');
    toast('Đã chèn video YouTube (phát trực tiếp từ YouTube, không tốn bộ nhớ máy).', { kind: 'good', ms: 5500 });
    return;
  }
  if (text && text.trim()) {
    const o = { id: uid(), type: 'text', x: center.x, y: center.y, text: text.replace(/\r/g, ''), color: prefs.color, size: prefs.textSize };
    fitTextBox(o);
    o.x -= o.w / 2; o.y -= o.h / 2;
    addObjects([o], { label: 'Dán văn bản' });
    toast('Đã dán văn bản lên bảng');
    return;
  }
  if (clipboard && clipboard.length) pasteClipboard(center);
}, { signal: sig });

stage.addEventListener('dragover', (e) => {
  if (!boardIsEditable()) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
});
stage.addEventListener('drop', async (e) => {
  if (!boardIsEditable()) return;
  e.preventDefault();
  const files = Array.from(e.dataTransfer.files || []);
  if (!files.length) {
    // Dragging a YouTube link in from another tab makes a video box, not text.
    const dropped = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '';
    const videoId = parseYouTubeId(dropped);
    if (videoId) {
      const { sx: dx, sy: dy } = eventPoint(e);
      const at = toWorld(dx, dy);
      const w = Math.min(640, Math.max(260, viewW / view().zoom * 0.6));
      const h = w * 9 / 16 + GRAB_BAR_H;
      addObjects([{ id: uid(), type: 'embed', provider: 'youtube', videoId, name: 'YouTube video', x: at.x - w / 2, y: at.y - h / 2, w, h }],
        { label: 'Add YouTube video' });
      setTool('select', { hint: false });
      requestRender('main');
      toast('Đã chèn video YouTube (phát trực tiếp từ YouTube, không tốn bộ nhớ máy).', { kind: 'good', ms: 5500 });
    }
    return;
  }
  const { sx, sy } = eventPoint(e);
  let at = toWorld(sx, sy);
  for (const f of files) {
    if (f.type.startsWith('image/')) { await insertImageFile(f, at); at = { x: at.x + 30, y: at.y + 30 }; }
    else if (f.type === 'application/pdf') await importPdfFile(f);
    else if (f.type.startsWith('video/')) { await insertPlayableFile(f, at, 'video'); at = { x: at.x + 30, y: at.y + 30 }; }
    else if (f.type.startsWith('audio/')) { await insertPlayableFile(f, at, 'audio'); at = { x: at.x + 30, y: at.y + 30 }; }
    else if (f.name.endsWith('.json')) await openBoardFile(f);
    else toast(`Tệp “${f.name}” không được hỗ trợ trên bảng trắng.`, { kind: 'err' });
  }
});

/* ============================================================================
   TOASTS
   ========================================================================== */

function toast(msg, opts) {
  opts = opts || {};
  const host = byId('toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (opts.kind === 'err' ? ' err' : opts.kind === 'good' ? ' good' : '');
  const icon = opts.kind === 'err' ? 'i-warn' : opts.kind === 'good' ? 'i-check' : 'i-info';
  el.innerHTML = `<svg class="lead"><use href="#${icon}"/></svg><span class="msg"></span>`;
  el.querySelector('.msg').textContent = msg;
  if (opts.action) {
    const b = document.createElement('button');
    b.textContent = opts.action.label;
    b.onclick = () => { close(); opts.action.run(); };
    el.appendChild(b);
  }
  host.appendChild(el);
  let t = setTimeout(close, opts.ms || (opts.action ? 7000 : 3000));
  function close() {
    clearTimeout(t);
    if (!el.parentNode) return;
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  }
  el.addEventListener('pointerdown', () => { clearTimeout(t); t = setTimeout(close, 2500); });
  return close;
}

/* One toast that stays put and rewrites itself, for jobs with steps. */
function progressToast(msg) {
  const host = byId('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<svg class="lead"><use href="#i-info"/></svg><span class="msg"></span>`;
  const span = el.querySelector('.msg');
  span.textContent = msg;
  host.appendChild(el);
  return {
    set(next) { span.textContent = next; },
    done() {
      if (!el.parentNode) return;
      el.classList.add('out');
      setTimeout(() => el.remove(), 220);
    },
  };
}

/* ============================================================================
   MODALS
   ========================================================================== */
const modalStack = [];
function openModal(id) {
  const el = byId(id);
  if (!el || el.classList.contains('show')) return;
  el.classList.remove('closing');
  el.classList.add('show');
  modalStack.push(id);
  const f = el.querySelector('input:not([type=checkbox]), textarea, .btn.primary');
  if (f) setTimeout(() => f.focus(), 60);
}
function closeModal(id) {
  const el = byId(id);
  if (!el || !el.classList.contains('show')) return;
  el.classList.add('closing');
  setTimeout(() => { el.classList.remove('show', 'closing'); }, 170);
  const i = modalStack.lastIndexOf(id);
  if (i >= 0) modalStack.splice(i, 1);
}
function anyModalOpen() { return modalStack.length > 0; }
/* The confirm sheet has a promise waiting on it, so dismissing it has to go
   through "Cancel" — otherwise whatever asked the question waits for ever. */
function dismissTopModal() {
  if (!modalStack.length) return;
  const top = modalStack[modalStack.length - 1];
  if (top === 'm-confirm') byId('confirm-no').click();
  else closeModal(top);
}
$$('.overlay').forEach(ov => {
  ov.addEventListener('pointerdown', (e) => {
    if (e.target !== ov) return;
    if (ov.id === 'm-confirm') byId('confirm-no').click();
    else closeModal(ov.id);
  });
  $$('[data-close]', ov).forEach(b => b.addEventListener('click', () => closeModal(ov.id)));
});

function confirmAsk(title, msg, okLabel) {
  return new Promise(resolve => {
    byId('confirm-title').textContent = title;
    byId('confirm-msg').textContent = msg;
    const yes = byId('confirm-yes');
    const no = byId('confirm-no');
    yes.textContent = okLabel || 'Confirm';
    const done = (v) => { closeModal('m-confirm'); yes.onclick = null; no.onclick = null; resolve(v); };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    openModal('m-confirm');
  });
}

/* ============================================================================
   MENUS
   ========================================================================== */
let menuCtx = null;
function openMenu(id, x, y, ctx) {
  closeAllMenus();
  const el = byId(id);
  el.classList.add('show');
  menuCtx = ctx || null;
  const r = el.getBoundingClientRect();
  el.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
  el.style.top = Math.min(y, window.innerHeight - r.height - 8) + 'px';
}
function closeAllMenus() {
  $$('.menu.show').forEach(m => m.classList.remove('show'));
  menuCtx = null;
}
window.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.menu')) closeAllMenus();
}, { capture: true, signal: sig });
window.addEventListener('resize', closeAllMenus, { signal: sig });

/* ============================================================================
   BOARD TABS
   ========================================================================== */
function renderTabs() {
  const strip = byId('tabstrip');
  strip.innerHTML = '';
  ws.docs.forEach((d, i) => {
    const el = document.createElement('div');
    el.className = 'tab' + (d.id === ws.activeId ? ' active' : '');
    el.dataset.id = d.id;
    el.setAttribute('role', 'tab');
    el.draggable = true;
    el.title = d.name + (i < 9 ? `   (${MOD.replace('⌘', '')}${i + 1})`.replace('Ctrl', '') : '');
    const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = d.color;
    const nm = document.createElement('span'); nm.className = 'label'; nm.textContent = d.name;
    el.append(sw, nm);
    let x = null;
    if (ws.manageBoards && !d.isStudentCopy) {
      x = document.createElement('span'); x.className = 'x'; x.innerHTML = '&times;'; x.title = 'Đóng bảng';
      el.append(x);
    } else if (d.isStudentCopy) {
      x = document.createElement('span'); x.className = 'x'; x.innerHTML = '&times;'; x.title = 'Stop looking at this copy';
      el.append(x);
    }
    // a teacher can see at a glance which boards the class can reach
    if (ws.manageBoards && !d.isStudentCopy) {
      const mode = boardShareMode(d);
      if (mode !== 'private') {
        const mark = document.createElement('span');
        mark.className = 'tab-share';
        mark.innerHTML = `<svg><use href="#${mode === 'view' ? 'i-eye' : mode === 'shared' ? 'i-users' : 'i-pencil'}"/></svg>`;
        mark.title = SHARE_LABELS[mode];
        el.insertBefore(mark, x);
      }
    }

    el.addEventListener('click', (e) => {
      if (x && e.target === x) {
        if (d.isStudentCopy) { closeStudentCopy(d.id); return; }
        closeBoard(d.id);
        return;
      }
      setActiveDoc(d.id);
    });
    el.addEventListener('dblclick', (e) => { if (ws.manageBoards && !d.isStudentCopy && e.target !== x) startRename(d); });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!ws.manageBoards || d.isStudentCopy) return;
      prepareTabMenu(d);
      openMenu('tab-menu', e.clientX, e.clientY, d.id);
    });
    el.draggable = ws.manageBoards && !d.isStudentCopy;
    el.addEventListener('dragstart', (e) => {
      dragTabId = d.id; el.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', d.id); } catch (err) {}
    });
    el.addEventListener('dragend', () => { dragTabId = null; el.classList.remove('dragging'); clearDropMarks(); });
    el.addEventListener('dragover', (e) => {
      if (!dragTabId || dragTabId === d.id) return;
      e.preventDefault();
      clearDropMarks();
      const r = el.getBoundingClientRect();
      el.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
    });
    el.addEventListener('drop', (e) => {
      if (!dragTabId || dragTabId === d.id) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      moveTab(dragTabId, d.id, e.clientX < r.left + r.width / 2);
      clearDropMarks();
    });
    strip.appendChild(el);
  });
  const act = strip.querySelector('.tab.active');
  if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
let dragTabId = null;
function clearDropMarks() { $$('.tab').forEach(t => t.classList.remove('drop-before', 'drop-after')); }
function moveTab(id, targetId, before) {
  const from = ws.docs.findIndex(d => d.id === id);
  if (from < 0) return;
  const [d] = ws.docs.splice(from, 1);
  let to = ws.docs.findIndex(x => x.id === targetId);
  if (to < 0) to = ws.docs.length;
  ws.docs.splice(before ? to : to + 1, 0, d);
  renderTabs();
  touchMeta();
}

function startRename(d) {
  const el = $(`.tab[data-id="${d.id}"]`);
  if (!el) return;
  const label = el.querySelector('.label');
  if (!label) return;
  const inp = document.createElement('input');
  inp.value = d.name;
  label.replaceWith(inp);
  inp.focus(); inp.select();
  let done = false;
  const finish = (save) => {
    if (done) return; done = true;
    if (save) {
      const v = inp.value.trim();
      if (v && v !== d.name) { d.name = v; touch(d.id); }
    }
    renderTabs();
  };
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
}

function closeStudentCopy(id) {
  const i = ws.docs.findIndex(d => d.id === id);
  if (i < 0) return;
  ws.docs.splice(i, 1);
  if (ws.activeId === id) ws.activeId = ws.docs[Math.max(0, i - 1)].id;
  renderTabs();
  applyPermissions();
}

function setActiveDoc(id, opts) {
  if (ws.activeId === id && (!opts || !opts.force)) return;
  closeEditor();
  abortGesture();
  ws.activeId = id;
  selection.clear();
  renderTabs();
  updateZoomLabel();
  syncStyleBar();
  applyPermissions();
  requestRender('all');
  touchMeta();
  const d = activeDoc();
  if (d) ensureDocAssets(d);
}

function newBoard(name) {
  const d = makeDoc(name);
  ws.docs.push(d);
  ws.activeId = d.id;
  selection.clear();
  renderTabs();
  updateZoomLabel();
  syncStyleBar();
  requestRender('all');
  touch(d.id); touchMeta();
  return d;
}

async function closeBoard(id) {
  if (ws.docs.length === 1) { toast('This class needs at least one board, so this one can’t be closed.'); return; }
  const d = docById(id);
  if (!d) return;
  if (d.objects.length > 0) {
    const ok = await confirmAsk('Close this board?',
      `“${d.name}” has ${d.objects.length} item${d.objects.length === 1 ? '' : 's'} on it and will be removed. You can bring it back straight away with Undo close.`,
      'Đóng bảng');
    if (!ok) return;
  }
  const idx = ws.docs.findIndex(x => x.id === id);
  const record = docRecord(d);
  ws.docs.splice(idx, 1);
  if (ws.activeId === id) ws.activeId = ws.docs[Math.max(0, idx - 1)].id;
  clearHistoryForDoc(id);
  renderTabs();
  requestRender('all');
  touchMeta();
  if (db && !dbBroken) { try { await idbDel('boards', id); } catch (e) {} }
  const d2 = activeDoc();
  if (d2) ensureDocAssets(d2);
  toast(`Closed “${record.name}”`, {
    action: {
      label: 'Undo close',
      run: () => {
        const back = {
          id: record.id, name: record.name, color: record.color,
          zoom: record.zoom, pan: { x: record.pan.x, y: record.pan.y },
          objects: record.objects.map(o => ({ ...o })),
          createdAt: record.createdAt, updatedAt: nowMs(),
        };
        ws.docs.splice(Math.min(idx, ws.docs.length), 0, back);
        ws.activeId = back.id;
        renderTabs(); requestRender('all');
        touch(back.id); touchMeta();
        ensureDocAssets(back);
      },
    },
  });
}

function duplicateBoard(id) {
  const src = docById(id);
  if (!src) return;
  const rec = docRecord(src);
  const copy = {
    id: uid(),
    name: src.name + ' copy',
    color: BOARD_COLORS[ws.docs.length % BOARD_COLORS.length],
    zoom: rec.zoom, pan: { x: rec.pan.x, y: rec.pan.y },
    // the copies point at the same stored pictures — nothing is uploaded twice
    objects: rec.objects.map(o => ({ ...o, id: uid() })),
    createdAt: nowMs(), updatedAt: nowMs(),
  };
  const idx = ws.docs.findIndex(x => x.id === id);
  ws.docs.splice(idx + 1, 0, copy);
  ws.activeId = copy.id;
  renderTabs(); requestRender('all');
  touch(copy.id); touchMeta();
  ensureDocAssets(copy);
  toast(`Duplicated “${src.name}”`, { kind: 'good' });
}

async function clearBoard(id) {
  const d = docById(id);
  if (!d || !d.objects.length) { toast('This board is already empty.'); return; }
  const ok = await confirmAsk('Xóa sạch bảng này?',
    `Everything on “${d.name}” will be removed. Undo (${MOD}Z) puts it straight back.`, 'Clear board');
  if (!ok) return;
  if (ws.activeId !== id) setActiveDoc(id);
  const removed = d.objects.map((o, i) => { const c = cloneObj(o); c._idx = i; return c; });
  d.objects = [];
  selection.clear();
  recordRemove(removed, 'Clear board');
  requestRender('all');
}

/* tab menu actions */
byId('tab-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !menuCtx) return;
  const id = menuCtx;
  const act = b.dataset.act;
  const color = b.dataset.color;
  closeAllMenus();
  if (color) { const d = docById(id); if (d) { d.color = color; renderTabs(); touch(id); } return; }
  if (act === 'rename') { const d = docById(id); if (d) { setActiveDoc(id); setTimeout(() => startRename(d), 30); } }
  else if (act === 'duplicate') duplicateBoard(id);
  else if (act === 'close') closeBoard(id);
  else if (act === 'clear') clearBoard(id);
  else if (act === 'export') exportBoardFile(id);
  else if (act === 'history') openHistory(id);
});

// Boards here are never linked to a template, so the tab menu has nothing extra.
function prepareTabMenu() {}

/* ============================================================================
   STYLE BAR
   ========================================================================== */
const PALETTE = ['#1b1f27', '#e5484d', '#f0821e', '#f5c518', '#2ba24c', '#2f7dd1', '#8b5bff', '#ffffff'];
const HIGHLIGHTS = ['#ffe066', '#a7f3a0', '#ffb3c7', '#9ad9ff', '#ffc48a', '#d5b3ff'];
const STICKIES = ['#ffe57f', '#c8f0c0', '#bde3ff', '#ffc9d6', '#e2d1ff', '#e6e9ef'];
const SIZE_LIMITS = {
  text: { min: 8, max: 180, step: 1 },
  high: { min: 4, max: 120, step: 1 },
  stroke: { min: 1, max: 64, step: 1 },
  eraser: { min: 4, max: 120, step: 1 },
  boxtext: { min: 10, max: 72, step: 1 },
};
const STYLEBAR_MARGIN = 8;

const SIZE_MODE_CONFIG = {
  text: { kind: 'text', label: 'Cỡ chữ', current: (sel, objs) => sel ? (objs[0].size || prefs.textSize) : prefs.textSize },
  high: { kind: 'high', label: 'Độ rộng', current: (sel, objs) => sel ? (objs[0].width || prefs.highWidth) : prefs.highWidth },
  eraser: { kind: 'eraser', label: 'Cỡ tẩy', current: () => eraserRadius() },
  ink: { kind: 'stroke', label: 'Nét vẽ', current: (sel, objs) => sel ? (objs[0].width || prefs.penWidth) : prefs.penWidth },
  sticky: { kind: 'boxtext', label: 'Cỡ chữ', current: (sel, objs) => sel ? (objs[0].size || 17) : 17 },
  node: { kind: 'boxtext', label: 'Cỡ chữ', current: (sel, objs) => sel ? (objs[0].size || 17) : 17 },
};

const STROKE_SIZE_TYPES = new Set(['path', 'rect', 'ellipse', 'triangle', 'line', 'arrow', 'link']);
const SIZE_KIND_BEHAVIOR = {
  text: { pref: 'textSize', apply: (o, value) => { if (o.type === 'text') { o.size = value; fitTextBox(o); } } },
  high: { pref: 'highWidth', apply: (o, value) => { if (STROKE_SIZE_TYPES.has(o.type)) o.width = value; } },
  stroke: { pref: 'penWidth', apply: (o, value) => { if (STROKE_SIZE_TYPES.has(o.type)) o.width = value; } },
  eraser: { pref: 'eraserRadius', overlay: true },
  boxtext: { apply: (o, value) => { if (o.type === 'sticky' || o.type === 'node') o.size = value; } },
};

function svgUse(id, cls) {
  return `<svg class="${cls || ''}"><use href="#${id}"/></svg>`;
}

function selectionKinds() {
  const objs = selection.objects();
  const kinds = new Set(objs.map(o => o.type));
  return { objs, kinds };
}

const styleBar = byId('stylebar');
const styleBarDragHandle = byId('stylebar-drag');
const styleBarCollapse = byId('stylebar-collapse');
let styleBarDrag = null;

function positionStyleBar(nextX, nextY, persist) {
  if (!styleBar || !stage.clientWidth || !stage.clientHeight) return;
  const rawX = Number(nextX);
  const rawY = Number(nextY);
  const hasX = nextX !== null && nextX !== '' && Number.isFinite(rawX);
  const hasY = nextY !== null && nextY !== '' && Number.isFinite(rawY);
  const fallbackX = Math.max(STYLEBAR_MARGIN, (stage.clientWidth - styleBar.offsetWidth) / 2);
  const fallbackY = stage.clientWidth <= 720 ? STYLEBAR_MARGIN : 12;
  const x = clamp(hasX ? rawX : fallbackX, STYLEBAR_MARGIN,
    Math.max(STYLEBAR_MARGIN, stage.clientWidth - styleBar.offsetWidth - STYLEBAR_MARGIN));
  const y = clamp(hasY ? rawY : fallbackY, STYLEBAR_MARGIN,
    Math.max(STYLEBAR_MARGIN, stage.clientHeight - styleBar.offsetHeight - STYLEBAR_MARGIN));
  styleBar.classList.add('positioned');
  styleBar.style.left = `${Math.round(x)}px`;
  styleBar.style.top = `${Math.round(y)}px`;
  if (persist) {
    prefs.stylebarX = Math.round(x);
    prefs.stylebarY = Math.round(y);
    savePrefs();
  }
}

function setStyleBarCollapsed(collapsed, persist) {
  const next = !!collapsed;
  styleBar.classList.toggle('collapsed', next);
  styleBarCollapse.setAttribute('aria-expanded', String(!next));
  styleBarCollapse.setAttribute('aria-label', next ? 'Mở rộng thanh định dạng' : 'Thu gọn thanh định dạng');
  styleBarCollapse.title = next ? 'Mở rộng thanh định dạng' : 'Thu gọn thanh định dạng';
  if (persist !== false) {
    prefs.stylebarCollapsed = next;
    savePrefs();
  }
  requestAnimationFrame(() => positionStyleBar(prefs.stylebarX, prefs.stylebarY, persist !== false));
}

styleBarCollapse.addEventListener('click', () => setStyleBarCollapsed(!styleBar.classList.contains('collapsed')));
styleBar.addEventListener('pointerdown', (e) => e.stopPropagation());
styleBar.addEventListener('pointermove', (e) => e.stopPropagation());
styleBarDragHandle.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const barRect = styleBar.getBoundingClientRect();
  styleBarDrag = { id: e.pointerId, dx: e.clientX - barRect.left, dy: e.clientY - barRect.top };
  styleBarDragHandle.setPointerCapture && styleBarDragHandle.setPointerCapture(e.pointerId);
  styleBar.classList.add('dragging');
  e.preventDefault();
  e.stopPropagation();
});
styleBarDragHandle.addEventListener('pointermove', (e) => {
  if (!styleBarDrag || e.pointerId !== styleBarDrag.id) return;
  const stageRect = stage.getBoundingClientRect();
  positionStyleBar(e.clientX - styleBarDrag.dx - stageRect.left, e.clientY - styleBarDrag.dy - stageRect.top, false);
  e.preventDefault();
  e.stopPropagation();
});
function endStyleBarDrag(e) {
  if (!styleBarDrag || (e && e.pointerId !== styleBarDrag.id)) return;
  styleBarDrag = null;
  styleBar.classList.remove('dragging');
  positionStyleBar(styleBar.offsetLeft, styleBar.offsetTop, true);
}
styleBarDragHandle.addEventListener('pointerup', endStyleBarDrag);
styleBarDragHandle.addEventListener('pointercancel', endStyleBarDrag);
styleBarDragHandle.addEventListener('dblclick', () => {
  prefs.stylebarX = null;
  prefs.stylebarY = null;
  savePrefs();
  positionStyleBar(null, null, false);
});
styleBarDragHandle.addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const amount = e.shiftKey ? 24 : 8;
  const dx = e.key === 'ArrowLeft' ? -amount : e.key === 'ArrowRight' ? amount : 0;
  const dy = e.key === 'ArrowUp' ? -amount : e.key === 'ArrowDown' ? amount : 0;
  positionStyleBar(styleBar.offsetLeft + dx, styleBar.offsetTop + dy, true);
  e.preventDefault();
  e.stopPropagation();
});

function syncStyleBar() {
  const bar = byId('stylebar');
  const colorsEl = byId('sb-colors');
  const sizesEl = byId('sb-sizes');
  const extraEl = byId('sb-extra');
  const sepEl = byId('sb-sep-extra');
  if (!bar) return;

  const { objs, kinds } = selectionKinds();
  const has = t => kinds.has(t);
  const sel = objs.length > 0;

  if (!boardIsEditable() || tool === 'hand' || tool === 'laser') { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');

  /* ---- which controls does this context want? ---- */
  let mode;
  if (sel) {
    if (has('sticky') && kinds.size === 1) mode = 'sticky';
    else if (has('text') && kinds.size === 1) mode = 'text';
    else if (has('node') && kinds.size === 1) mode = 'node';
    else if (objs.every(o => o.type === 'path' && o.mode === 'highlighter')) mode = 'high';
    else if (has('image') && kinds.size === 1) mode = 'plain';
    else mode = 'ink';
  } else {
    mode = tool === 'highlighter' ? 'high'
         : tool === 'text' ? 'text'
         : tool === 'sticky' ? 'sticky'
         : tool === 'eraser' ? 'eraser'
         : tool === 'mindmap' ? 'plain'
         : 'ink';
  }

  /* ---- colours ---- */
  colorsEl.innerHTML = '';
  const palette = mode === 'high' ? HIGHLIGHTS : mode === 'sticky' ? STICKIES : PALETTE;
  const current = mode === 'high' ? (sel ? (objs[0].color || prefs.highColor) : (prefs.highColor || HIGHLIGHTS[0]))
                : mode === 'sticky' ? (sel ? objs[0].bg : (prefs.stickyColor || STICKIES[0]))
                : (sel ? (objs[0].color || prefs.color) : prefs.color);
  if (mode !== 'plain') {
    for (const col of palette) {
      const b = document.createElement('button');
      b.className = 'swatch-btn' + (col.toLowerCase() === String(current).toLowerCase() ? ' active' : '');
      b.innerHTML = `<i style="background:${col}"></i>`;
      b.title = col;
      b.onclick = () => applyColor(col, mode);
      colorsEl.appendChild(b);
    }
    if (mode !== 'sticky' && mode !== 'high') {
      const wrap = document.createElement('button');
      wrap.className = 'swatch-btn custom';
      wrap.title = 'Chọn màu tùy ý';
      wrap.innerHTML = '<i></i><input type="color" id="custom-color">';
      const inp = wrap.querySelector('input');
      inp.value = /^#[0-9a-f]{6}$/i.test(current) ? current : '#1b1f27';
      inp.oninput = () => applyColor(inp.value, mode);
      colorsEl.appendChild(wrap);
    }
    colorsEl.style.display = '';
  } else {
    colorsEl.style.display = 'none';
  }

  /* ---- sizes ---- */
  sizesEl.innerHTML = '';
  const sizeMode = SIZE_MODE_CONFIG[mode];
  const sizeKind = sizeMode?.kind || null;
  const sizeLabel = sizeMode?.label || '';
  let sizeCur = sizeMode ? sizeMode.current(sel, objs) : 0;
  if (sizeKind) {
    const limits = SIZE_LIMITS[sizeKind];
    sizeCur = normalizeSize(sizeCur, sizeKind);
    const lab = document.createElement('span'); lab.className = 'sb-label'; lab.textContent = sizeLabel;
    sizesEl.appendChild(lab);
    const control = document.createElement('div'); control.className = 'sb-size-control';
    const range = document.createElement('input');
    range.className = 'sb-size-range';
    range.type = 'range';
    range.min = String(limits.min); range.max = String(limits.max); range.step = String(limits.step); range.value = String(sizeCur);
    range.setAttribute('aria-label', `${sizeLabel} size`);
    range.title = `${sizeLabel}: ${sizeCur}px`;
    const number = document.createElement('input');
    number.className = 'sb-size-number';
    number.type = 'number';
    number.min = String(limits.min); number.max = String(limits.max); number.step = String(limits.step); number.value = String(sizeCur);
    number.setAttribute('aria-label', `${sizeLabel} size in pixels`);
    const unit = document.createElement('span'); unit.className = 'sb-size-unit'; unit.textContent = 'px';
    range.addEventListener('input', () => {
      const value = normalizeSize(range.value, sizeKind);
      number.value = String(value);
      range.title = `${sizeLabel}: ${value}px`;
      previewSize(value, sizeKind);
    });
    range.addEventListener('change', () => finishSizePreview(normalizeSize(range.value, sizeKind), sizeKind));
    const commitNumber = () => {
      const value = normalizeSize(number.value, sizeKind);
      number.value = String(value); range.value = String(value);
      applySize(value, sizeKind);
    };
    number.addEventListener('change', commitNumber);
    number.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      commitNumber();
    });
    control.append(range, number, unit);
    sizesEl.appendChild(control);
    sizesEl.style.display = '';
  } else sizesEl.style.display = 'none';

  const summary = byId('stylebar-summary');
  const summaryLabel = mode === 'high' ? 'Bút nhớ' : mode === 'eraser' ? 'Tẩy'
    : mode === 'text' ? 'Văn bản' : mode === 'sticky' ? 'Ghi chú' : mode === 'node' ? 'Sơ đồ tư duy' : 'Bút vẽ';
  const summaryColor = mode === 'plain' || mode === 'eraser' ? 'var(--ink-2)' : current;
  summary.innerHTML = `<span class="stylebar-summary-color" style="background:${summaryColor}"></span><span>${escapeHtml(summaryLabel)}${sizeKind ? ` · ${sizeCur}px` : ''}</span>`;

  /* ---- extras ---- */
  extraEl.innerHTML = '';
  const addBtn = (label, icon, on, fn, tip) => {
    const b = document.createElement('button');
    b.className = 'sb-btn' + (on ? ' on' : '');
    b.innerHTML = (icon ? svgUse(icon) : '') + (label ? `<span>${label}</span>` : '');
    if (tip) b.title = tip;
    b.onclick = fn;
    extraEl.appendChild(b);
    return b;
  };
  let extras = 0;
  const shapeSel = objs.filter(o => o.type === 'rect' || o.type === 'ellipse' || o.type === 'triangle');
  if ((!sel && (tool === 'rect' || tool === 'ellipse' || tool === 'triangle')) || shapeSel.length) {
    const on = sel ? shapeSel.every(o => o.fill) : prefs.fill;
    addBtn('Tô nền', null, on, () => {
      if (sel) {
        beginEdit(shapeSel);
        const next = !shapeSel.every(o => o.fill);
        for (const o of shapeSel) o.fill = next;
        commitEdit('Fill');
        requestRender('main');
      } else { prefs.fill = !prefs.fill; savePrefs(); }
      syncStyleBar();
    }, 'Tô màu nền dịu cho hình');
    extras++;
  }
  if (sel) {
    addBtn('', 'i-front', false, () => reorder(Array.from(selection.ids), 'front'), 'Đưa lên trên cùng  ]');
    addBtn('', 'i-back', false, () => reorder(Array.from(selection.ids), 'back'), 'Đưa xuống dưới cùng  [');
    addBtn('', 'i-copy', false, () => duplicateObjects(Array.from(selection.ids)), `Nhân bản  ${MOD}D`);
    const del = addBtn('', 'i-trash', false, () => deleteObjects(Array.from(selection.ids)), 'Xóa  ⌫');
    del.style.color = 'var(--danger)';
    extras += 4;
  }
  sepEl.style.display = extras ? '' : 'none';
  extraEl.style.display = extras ? '' : 'none';
  requestAnimationFrame(() => positionStyleBar(prefs.stylebarX, prefs.stylebarY, false));
}

function applyColor(col, mode) {
  if (!boardIsEditable()) return;
  const objs = selection.objects();
  if (objs.length) {
    beginEdit(objs);
    for (const o of objs) {
      if (o.type === 'sticky') o.bg = col;
      else if (o.type === 'node') { o.color = col; }
      else o.color = col;
    }
    commitEdit('Colour');
    requestRender('main');
  }
  if (mode === 'high') prefs.highColor = col;
  else if (mode === 'sticky') prefs.stickyColor = col;
  else prefs.color = col;
  savePrefs();
  syncStyleBar();
}
function normalizeSize(v, kind) {
  const limits = SIZE_LIMITS[kind] || SIZE_LIMITS.stroke;
  const numeric = Number(v);
  const safe = Number.isFinite(numeric) ? numeric : limits.min;
  return clamp(Math.round(safe / limits.step) * limits.step, limits.min, limits.max);
}
function mutateSize(v, kind) {
  if (!boardIsEditable()) return normalizeSize(v, kind);
  const value = normalizeSize(v, kind);
  const behavior = SIZE_KIND_BEHAVIOR[kind] || SIZE_KIND_BEHAVIOR.stroke;
  const objs = selection.objects();
  if (objs.length && behavior.apply) {
    for (const o of objs) behavior.apply(o, value);
    requestRender('main');
  }
  if (behavior.pref) prefs[behavior.pref] = value;
  if (behavior.overlay) requestRender('ov');
  savePrefs();
  return value;
}
let sizePreviewActive = false;
function previewSize(v, kind) {
  const objs = selection.objects();
  if (objs.length && !sizePreviewActive) {
    beginEdit(objs);
    sizePreviewActive = true;
  }
  mutateSize(v, kind);
}
function finishSizePreview(v, kind) {
  mutateSize(v, kind);
  if (sizePreviewActive) commitEdit('Size');
  sizePreviewActive = false;
  syncStyleBar();
}
function applySize(v, kind) {
  const objs = selection.objects();
  if (objs.length) beginEdit(objs);
  mutateSize(v, kind);
  if (objs.length) commitEdit('Size');
  syncStyleBar();
}

/* ============================================================================
   OBJECT MENU
   ========================================================================== */
function openObjectMenu(x, y) { openMenu('obj-menu', x, y, 'obj'); }
byId('obj-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (!boardIsEditable()) { closeAllMenus(); return; }
  const ids = Array.from(selection.ids);
  closeAllMenus();
  if (!ids.length) return;
  switch (b.dataset.act) {
    case 'duplicate': duplicateObjects(ids); break;
    case 'front': reorder(ids, 'front'); break;
    case 'back': reorder(ids, 'back'); break;
    case 'delete': deleteObjects(ids); break;
  }
});

/* ============================================================================
   WHAT THIS PERSON MAY DO
   ----------------------------------------------------------------------------
   The same page serves the teacher, a student going over the lesson at home,
   and anyone who is not signed in. Rather than three layouts, the controls that
   do not apply are simply taken away, and the chip in the header says plainly
   what you are looking at.
   ========================================================================== */
const STUDENT_TOOLS = ['select', 'hand', 'pen', 'highlighter', 'eraser', 'rect', 'ellipse',
                       'line', 'arrow', 'text', 'sticky', 'mindmap', 'connector', 'laser'];
const VIEWER_TOOLS = ['select', 'hand', 'laser'];

function applyPermissions() {
  const d = activeDoc();
  const mode = boardShareMode(d);
  const editable = canEditBoard(d) && !ws.readOnly;
  const allowed = editable
    ? (ws.role === 'teacher' ? null : STUDENT_TOOLS)   // null = everything
    : VIEWER_TOOLS;

  root.classList.toggle('is-viewer', !editable);
  $$('#dock-inner .tool').forEach(b => {
    const ok = !allowed || allowed.includes(b.dataset.tool);
    b.hidden = !ok;
  });
  $$('#present-dock .tool').forEach(b => {
    const ok = !allowed || allowed.includes(b.dataset.tool);
    b.hidden = !ok;
  });
  if (allowed && !allowed.includes(tool)) setTool('select', { hint: false });

  const show = (id, on) => { const el = byId(id); if (el) el.hidden = !on; };
  show('btn-new-tab', ws.manageBoards);
  show('btn-pdf', ws.manageBoards);
  show('btn-media', ws.manageBoards);
  show('btn-undo', editable);
  show('btn-redo', editable);

  const bar = byId('stylebar');
  if (bar && !editable) bar.classList.add('hidden');

  // items in the ⋯ menu that only make sense for one of the two roles
  const menuItem = (act, on) => {
    const el = $(`#more-menu [data-act="${act}"]`);
    if (el) el.hidden = !on;
  };
  menuItem('load', ws.manageBoards);
  menuItem('image', editable);
  menuItem('storage', ws.manageBoards);

  // the chip
  const chip = byId('mode-chip');
  if (chip) {
    if (ws.role === 'teacher' || !d) {
      chip.hidden = true;
    } else {
      chip.hidden = false;
      chip.dataset.mode = editable ? mode : 'view';
      const icon = editable ? (mode === 'shared' ? 'i-users' : 'i-pencil') : 'i-eye';
      const label = !editable ? 'View only'
        : mode === 'shared' ? 'Shared with your class'
        : 'Your own copy';
      chip.innerHTML = `<svg><use href="#${icon}"/></svg><span></span>`;
      chip.querySelector('span').textContent = label;
      chip.title = !editable
        ? 'Your teacher shared this board so you can look back over the lesson. It cannot be changed.'
        : mode === 'shared'
          ? 'Everyone in your class draws on this one board.'
          : 'Anything you add is saved to your own copy. Your teacher’s board stays as it was.';
    }
  }
  // the indicator must describe this board, not the workspace: a student can be
  // perfectly signed in and still be looking at something they may not change
  if (!dirtyDocs.size && !pendingServer.size) {
    setSaveState(!editable ? 'readonly' : ws.online ? 'saved' : 'offline');
  }
  moveDockMarker();
  renderTabs();
  requestRender('all');
}

/* ============================================================================
   THEME / PAPER / PRESENT
   ========================================================================== */
/* Board background is one setting the user cycles: three paper styles on white,
   then a dark board for a darkened classroom. */
const PAPERS = [
  { paper: 'light', grid: 'dots',  label: 'Chấm bi' },
  { paper: 'light', grid: 'lines', label: 'Ô ly' },
  { paper: 'light', grid: 'plain', label: 'Trắng trơn' },
  { paper: 'dark',  grid: 'dots',  label: 'Bảng tối' },
];
function paperIndex() {
  const i = PAPERS.findIndex(p => p.paper === prefs.paper && p.grid === prefs.grid);
  return i < 0 ? 0 : i;
}
function applyTheme() {
  root.setAttribute('data-wb-theme', prefs.theme);
  root.style.setProperty('--paper', paperColors().paper);
  const mm = byId('mm-theme');
  if (mm) mm.textContent = prefs.theme === 'dark' ? 'Tối' : 'Sáng';
  const mg = byId('mm-grid');
  if (mg) mg.textContent = PAPERS[paperIndex()].label;
  gridTile = null;
  requestRender('view');
}
function cycleGrid() {
  const next = PAPERS[(paperIndex() + 1) % PAPERS.length];
  prefs.paper = next.paper;
  prefs.grid = next.grid;
  savePrefs(); applyTheme();
  flashHint(next.paper === 'dark' ? 'Bảng tối — dễ nhìn khi trình chiếu trong phòng tối' : 'Nền bảng: ' + next.label);
}
function toggleTheme() {
  options.onToggleTheme();
}

let present = false;
let presentTimer = null;
function setPresent(on) {
  present = !!on;
  byId('app')?.classList.toggle('present', present);
  byId('btn-present')?.classList.toggle('on', present);
  clearTimeout(presentTimer);
  presentTimer = setTimeout(() => { if (!destroyed) resizeCanvases(); }, 320);
  if (present) {
    flashHint('Chế độ trình chiếu — nhấn Esc hoặc F để hiện lại thanh công cụ');
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } else if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && present) setPresent(false);
}, { signal: sig });

/* ============================================================================
   BELL
   ========================================================================== */
let audioCtx = null;
function ringBell() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime;
    [[988, 0], [1319, 0.008], [1976, 0.016]].forEach(([f, delay], i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0 + delay);
      const peak = i === 0 ? 0.34 : i === 1 ? 0.2 : 0.08;
      gain.gain.setValueAtTime(0, t0 + delay);
      gain.gain.linearRampToValueAtTime(peak, t0 + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + delay + 2.2);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(t0 + delay); osc.stop(t0 + delay + 2.3);
    });
  } catch (e) {}
  const btn = byId('btn-bell');
  if (btn) {
    btn.animate(
      [{ transform: 'rotate(0)' }, { transform: 'rotate(-16deg)' }, { transform: 'rotate(13deg)' },
       { transform: 'rotate(-8deg)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(0)' }],
      { duration: 620, easing: 'ease-out' });
  }
}

/* ============================================================================
   COUNTDOWN TIMER
   ========================================================================== */
const timer = { total: 300, remaining: 300, running: false, tick: null, endAt: 0, size: prefs.timerSize || 46 };
const timerEl = byId('timer');
const timerDisplay = byId('timer-display');
const timerProg = byId('timer-prog');
const TIMER_R = 66, TIMER_CIRC = 2 * Math.PI * TIMER_R;
timerProg.style.strokeDasharray = TIMER_CIRC;

function fmtClock(s) {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = n => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}
function paintTimer() {
  timerDisplay.textContent = fmtClock(timer.remaining);
  const frac = timer.total > 0 ? clamp(timer.remaining / timer.total, 0, 1) : 0;
  timerProg.style.strokeDashoffset = String(TIMER_CIRC * (1 - frac));
  const t = byId('timer-toggle');
  if (t) {
    t.querySelector('span').textContent = timer.running ? 'Tạm dừng' : (timer.remaining < timer.total ? 'Tiếp tục' : 'Bắt đầu');
    t.querySelector('use').setAttribute('href', timer.running ? '#i-pause' : '#i-play');
  }
  applyTimerSize();
}
function applyTimerSize() {
  const s = timer.size;
  timerDisplay.style.fontSize = s + 'px';
  const box = clamp(Math.round(s * 3.3), 130, 460);
  timerEl.style.setProperty('--timer-box', box + 'px');
}
function startTimer() {
  if (timer.remaining <= 0) timer.remaining = timer.total;
  timer.running = true;
  timer.endAt = performance.now() + timer.remaining * 1000;
  timerEl.classList.remove('finished');
  clearInterval(timer.tick);
  timer.tick = setInterval(() => {
    timer.remaining = (timer.endAt - performance.now()) / 1000;
    if (timer.remaining <= 0) {
      timer.remaining = 0;
      stopTimer();
      timerEl.classList.add('finished');
      if (prefs.chime) ringBell();
      setTimeout(() => timerEl.classList.remove('finished'), 8000);
    }
    paintTimer();
  }, 200);
  paintTimer();
}
function stopTimer() { timer.running = false; clearInterval(timer.tick); timer.tick = null; paintTimer(); }
function resetTimer() { stopTimer(); timer.remaining = timer.total; timerEl.classList.remove('finished'); paintTimer(); }
function setTimerTotal(secs) {
  timer.total = Math.max(1, Math.round(secs));
  timer.remaining = timer.total;
  stopTimer();
  timerEl.classList.remove('finished');
  paintTimer();
}
function showTimer(on) {
  const show = on == null ? !timerEl.classList.contains('show') : on;
  timerEl.classList.toggle('show', show);
  byId('btn-timer').classList.toggle('on', show);
  if (show && !timerEl.style.left) {
    timerEl.style.left = Math.max(20, (stage.clientWidth - 220) / 2) + 'px';
    timerEl.style.top = '86px';
  }
}
byId('btn-timer').onclick = () => showTimer();
byId('timer-hide').onclick = () => showTimer(false);
byId('timer-toggle').onclick = () => timer.running ? stopTimer() : startTimer();
byId('timer-reset').onclick = resetTimer;
byId('timer-edit').onclick = () => {
  byId('t-hr').value = Math.floor(timer.total / 3600);
  byId('t-min').value = Math.floor((timer.total % 3600) / 60);
  byId('t-sec').value = timer.total % 60;
  byId('t-chime').checked = !!prefs.chime;
  openModal('m-timer');
};
byId('t-ok').onclick = () => {
  const h = parseInt(byId('t-hr').value, 10) || 0;
  const m = parseInt(byId('t-min').value, 10) || 0;
  const s = parseInt(byId('t-sec').value, 10) || 0;
  prefs.chime = byId('t-chime').checked;
  savePrefs();
  const total = h * 3600 + m * 60 + s;
  if (total <= 0) { toast('Hãy nhập thời gian lớn hơn 0.'); return; }
  setTimerTotal(total);
  closeModal('m-timer');
};
$$('#timer-presets button').forEach(b => b.onclick = () => { setTimerTotal(+b.dataset.secs); startTimer(); });
byId('timer-bigger').onclick = () => { timer.size = clamp(timer.size + 14, 24, 140); prefs.timerSize = timer.size; savePrefs(); paintTimer(); };
byId('timer-smaller').onclick = () => { timer.size = clamp(timer.size - 14, 24, 140); prefs.timerSize = timer.size; savePrefs(); paintTimer(); };

/* drag the timer around */
let timerDrag = null;
timerEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  const r = timerEl.getBoundingClientRect();
  const sr = stage.getBoundingClientRect();
  timerDrag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, sr };
  timerEl.setPointerCapture && timerEl.setPointerCapture(e.pointerId);
  timerEl.classList.add('dragging');
});
timerEl.addEventListener('pointermove', (e) => {
  if (!timerDrag || e.pointerId !== timerDrag.id) return;
  const sr = stage.getBoundingClientRect();
  timerEl.style.left = clamp(e.clientX - timerDrag.dx - sr.left, -40, sr.width - 80) + 'px';
  timerEl.style.top = clamp(e.clientY - timerDrag.dy - sr.top, 0, sr.height - 60) + 'px';
});
const endTimerDrag = (e) => { if (timerDrag && (!e || e.pointerId === timerDrag.id)) { timerDrag = null; timerEl.classList.remove('dragging'); } };
timerEl.addEventListener('pointerup', endTimerDrag);
timerEl.addEventListener('pointercancel', endTimerDrag);

/* ============================================================================
   RANDOM PICKER
   ========================================================================== */
const picker = { mode: 'num', numPool: null, namePool: null, last: null, rolling: false };
const pickerOut = byId('picker-out');

function pickerNames() {
  return byId('name-list').value.split(/[\n,]/).map(s => s.trim()).filter(Boolean);
}
function pickerRange() {
  const a = Math.floor(Number(byId('num-from').value));
  const b = Math.floor(Number(byId('num-to').value));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  if (hi - lo > 100000) return [];
  const out = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}
function updatePools() {
  const nEl = byId('num-pool'), mEl = byId('name-pool');
  if (byId('num-norepeat').checked) {
    const total = pickerRange().length;
    nEl.textContent = picker.numPool ? `Còn ${picker.numPool.length} / ${total} số` : `${total} số trong danh sách`;
  } else nEl.textContent = '';
  if (byId('name-norepeat').checked) {
    const total = pickerNames().length;
    mEl.textContent = picker.namePool ? `Còn ${picker.namePool.length} / ${total} học sinh` : `${total} học sinh trong danh sách`;
  } else mEl.textContent = '';
}
$$('#picker-seg button').forEach(b => b.onclick = () => {
  picker.mode = b.dataset.pane;
  $$('#picker-seg button').forEach(x => x.classList.toggle('on', x === b));
  $$('#m-random .pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + picker.mode));
  updatePools();
});
['num-from', 'num-to', 'num-norepeat', 'name-norepeat', 'name-list'].forEach(id => {
  const el = byId(id);
  el.addEventListener('input', () => {
    picker.numPool = null; picker.namePool = null;
    if (id === 'name-list') { prefs.names = el.value; savePrefs(); }
    updatePools();
  });
});
byId('btn-random').onclick = () => {
  byId('name-list').value = prefs.names || '';
  updatePools();
  openModal('m-random');
};
byId('picker-reset').onclick = () => {
  picker.numPool = null; picker.namePool = null; picker.last = null;
  pickerOut.textContent = 'Nhấn Chọn ngẫu nhiên để bắt đầu';
  pickerOut.className = 'idle';
  updatePools();
  toast('Đã đặt lại danh sách chọn.');
};
byId('picker-pick').onclick = () => doPick();

function doPick() {
  if (picker.rolling) return;
  let pool, pick;
  if (picker.mode === 'num') {
    const all = pickerRange();
    if (!all.length) { pickerOut.className = 'idle'; pickerOut.textContent = 'Hãy nhập khoảng số hợp lệ trước'; return; }
    if (byId('num-norepeat').checked) {
      if (!picker.numPool || !picker.numPool.length) { picker.numPool = all; if (picker.last !== null) toast('Đã chọn hết lượt — bắt đầu vòng mới.'); }
      pool = picker.numPool;
    } else pool = all;
  } else {
    const all = pickerNames();
    if (!all.length) { pickerOut.className = 'idle'; pickerOut.textContent = 'Hãy dán danh sách tên trước'; return; }
    if (byId('name-norepeat').checked) {
      if (!picker.namePool || !picker.namePool.length) { picker.namePool = all.slice(); if (picker.last !== null) toast('Đã chọn hết lượt — bắt đầu vòng mới.'); }
      pool = picker.namePool;
    } else pool = all;
  }
  const idx = Math.floor(Math.random() * pool.length);
  pick = pool[idx];

  // little roll before it settles
  picker.rolling = true;
  pickerOut.className = 'rolling';
  const spinFrom = picker.mode === 'num' ? pickerRange() : pickerNames();
  let n = 0;
  const total = 11;
  const spin = () => {
    if (n < total) {
      pickerOut.textContent = String(spinFrom[Math.floor(Math.random() * spinFrom.length)]);
      n++;
      setTimeout(spin, 26 + n * 6);
    } else {
      picker.rolling = false;
      picker.last = pick;
      if (pool === picker.numPool || pool === picker.namePool) pool.splice(idx, 1);
      pickerOut.className = '';
      pickerOut.textContent = String(pick);
      pickerOut.animate(
        [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1 }, { transform: 'scale(1)' }],
        { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1)' });
      updatePools();
    }
  };
  spin();
}
byId('picker-send').onclick = () => {
  if (picker.rolling) { flashHint('Đợi kết quả dừng lại trước.'); return; }
  if (picker.last == null) { toast('Hãy chọn ngẫu nhiên trước.'); return; }
  closeModal('m-random');
  const d = activeDoc();
  if (!d) return;
  const text = String(picker.last);
  const size = Math.max(28, Math.round(110 / d.zoom));
  const o = { id: uid(), type: 'text', x: 0, y: 0, text, color: prefs.color === '#ffffff' ? '#1b1f27' : prefs.color, size };
  fitTextBox(o);
  const c = toWorld(viewW / 2, viewH / 2 - 30);
  o.x = c.x - o.w / 2; o.y = c.y - o.h / 2;
  addObjects([o], { label: 'Picked name' });
  setTool('select', { hint: false });
  requestRender('main');
  toast(`Đã đưa “${text}” lên bảng`, { kind: 'good' });
};

/* ============================================================================
   IMAGES
   ========================================================================== */
async function blobFromCanvas(cv, type, quality) {
  return new Promise(res => {
    if (cv.toBlob) cv.toBlob(b => res(b), type, quality);
    else res(null);
  });
}
/* Big photos are re-encoded before they are stored: a 12-megapixel phone photo
   on a whiteboard is wasted bytes, and keeping them small is what keeps the
   board quick to reopen. */
async function normaliseImage(file) {
  const MAXDIM = 2200;
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch (e) {
    const url = URL.createObjectURL(file);
    bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
  }
  const w = bmp.width, h = bmp.height;
  const scale = Math.min(1, MAXDIM / Math.max(w, h));
  if (scale >= 1 && file.size < 900 * 1024) return { blob: file, w, h };
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * scale));
  cv.height = Math.max(1, Math.round(h * scale));
  const c = cv.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(bmp, 0, 0, cv.width, cv.height);
  let blob = await blobFromCanvas(cv, 'image/webp', 0.9);
  if (!blob) blob = await blobFromCanvas(cv, 'image/jpeg', 0.9);
  if (!blob) return { blob: file, w, h };
  return { blob, w: cv.width, h: cv.height };
}
async function insertImageFile(file, at) {
  const d = activeDoc();
  if (!d) return;
  const progress = progressToast('Adding the picture…');
  try {
    const { blob, w, h } = await normaliseImage(file);
    const src = await uploadImage(blob, file.name || 'picture');
    await decodeAsset(src);
    const maxW = Math.min(620, viewW / view().zoom * 0.7);
    const scale = w > maxW ? maxW / w : 1;
    const o = {
      id: uid(), type: 'image', src,
      x: at.x - (w * scale) / 2, y: at.y - (h * scale) / 2,
      w: w * scale, h: h * scale,
    };
    addObjects([o], { label: 'Add picture' });
    setTool('select', { hint: false });
    requestRender('main');
  } catch (e) {
    console.error(e);
    toast(e && e.message ? e.message : 'That picture could not be added.', { kind: 'err', ms: 7000 });
  } finally {
    progress.done();
  }
}

/* ============================================================================
   VIDEO, AUDIO AND YOUTUBE BOXES
   ----------------------------------------------------------------------------
   Same bargain as pictures: the file is uploaded once and the board keeps only
   its `/media/<id>` address. A YouTube box keeps just the 11-character video id
   and costs no storage at all, which is the right answer for a full-length
   lesson video.
   ========================================================================== */
const GRAB_BAR_H = 26;   // room for the drag strip, so the picture keeps its shape

/* Read a clip's real shape and grab a still from it, all before anything is
   uploaded. The still matters more than it looks: a <video> is a black rectangle
   until someone presses play, and the same frame is what the canvas draws on the
   board's card — so it is also what shows in a PNG export, in the minimap, and
   whenever a board is zoomed too far out to mount players.

   A file the browser cannot decode still uploads perfectly well; it just gets the
   default 16:9 box and a plain card. */
function probeVideoFile(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    let settled = false;
    const done = (out) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = setTimeout(() => done({}), 8000);

    const grabFrame = async () => {
      const w = el.videoWidth || 0, h = el.videoHeight || 0;
      if (!w || !h) return done({});
      const shape = { w, h, duration: el.duration || 0 };
      try {
        const scale = Math.min(1, 720 / Math.max(w, h));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * scale));
        cv.height = Math.max(1, Math.round(h * scale));
        cv.getContext('2d').drawImage(el, 0, 0, cv.width, cv.height);
        let blob = await blobFromCanvas(cv, 'image/webp', 0.78);
        if (!blob) blob = await blobFromCanvas(cv, 'image/jpeg', 0.8);
        shape.posterBlob = blob;
      } catch (e) { /* a frame we cannot read is not worth failing the upload for */ }
      done(shape);
    };

    el.preload = 'metadata';
    el.muted = true;
    el.playsInline = true;
    el.onloadeddata = () => {
      // A frame a second in is far more representative than a black opening fade.
      const at = Math.min(1, (el.duration || 0) / 10);
      if (at > 0.05 && el.currentTime < at) { el.onseeked = grabFrame; el.currentTime = at; }
      else grabFrame();
    };
    el.onerror = () => done({});
    el.src = url;
  });
}

async function insertPlayableFile(file, at, kind) {
  const d = activeDoc();
  if (!d) return;
  const limit = kind === 'video' ? MEDIA_LIMITS.video : MEDIA_LIMITS.audio;
  if (file.size > limit * 1024 * 1024) {
    toast(kind === 'video'
      ? `That video is ${fmtBytes(file.size)} — the limit is ${limit} MB. Trim it, or add it as a YouTube link instead.`
      : `That audio file is ${fmtBytes(file.size)} — the limit is ${limit} MB.`,
      { kind: 'err', ms: 8000 });
    return;
  }
  const progress = progressToast(kind === 'video' ? 'Adding the video…' : 'Adding the audio…');
  try {
    const shape = kind === 'video' ? await probeVideoFile(file) : {};
    const uploaded = await uploadMedia(file, file.name || (kind === 'video' ? 'video' : 'audio'), kind);
    const name = String(file.name || '').replace(/\.[^.]+$/, '').slice(0, 80) || (kind === 'video' ? 'Video' : 'Audio');

    // The still is a separate, tiny picture in the media store. It is worth its
    // few dozen kilobytes: without it the board shows a black rectangle wherever
    // a video sits, including in exports.
    let poster = '';
    if (shape.posterBlob) {
      try { poster = (await uploadMedia(shape.posterBlob, name + ' still', 'image')).url; }
      catch (e) { /* the video is what matters; a missing still only costs the preview */ }
    }

    let w, h;
    if (kind === 'video') {
      w = Math.min(640, Math.max(260, viewW / view().zoom * 0.6));
      const ratio = shape.w && shape.h ? shape.h / shape.w : 9 / 16;
      h = w * ratio + GRAB_BAR_H;
    } else {
      w = 360; h = 96;
    }
    const o = {
      id: uid(), type: kind, src: uploaded.url, name,
      x: at.x - w / 2, y: at.y - h / 2, w, h,
    };
    if (poster) { o.poster = poster; await decodeAsset(poster); }
    addObjects([o], { label: kind === 'video' ? 'Add video' : 'Add audio' });
    setTool('select', { hint: false });
    requestRender('main');
    toast(uploaded.reused
      ? `“${name}” was already saved in this browser — added without a second copy.`
      : `Added “${name}”.`, { kind: 'good' });
  } catch (e) {
    console.error(e);
    toast(e && e.message ? e.message : 'That file could not be added.', { kind: 'err', ms: 8000 });
  } finally {
    progress.done();
  }
}

let pendingYouTubeAt = null;
function insertYouTubeBox(at) {
  const d = activeDoc();
  if (!d) return;
  pendingYouTubeAt = at || toWorld(viewW / 2, viewH / 2);
  const inp = byId('yt-url');
  const err = byId('yt-err');
  if (inp) inp.value = '';
  if (err) { err.textContent = ''; err.hidden = true; }
  openModal('m-youtube');
  requestAnimationFrame(() => inp && inp.focus());
}
function submitYouTubeModal() {
  const d = activeDoc();
  if (!d) return;
  const inp = byId('yt-url');
  const err = byId('yt-err');
  const videoId = parseYouTubeId(inp ? inp.value : '');
  if (!videoId) {
    if (err) {
      err.textContent = 'Liên kết YouTube không hợp lệ. Hãy dán trọn đường dẫn từ thanh địa chỉ trình duyệt.';
      err.hidden = false;
    }
    return;
  }
  closeModal('m-youtube');
  const at = pendingYouTubeAt || toWorld(viewW / 2, viewH / 2);
  const w = Math.min(640, Math.max(260, viewW / view().zoom * 0.6));
  const h = w * 9 / 16 + GRAB_BAR_H;
  const o = {
    id: uid(), type: 'embed', provider: 'youtube', videoId,
    name: 'Video YouTube',
    x: at.x - w / 2, y: at.y - h / 2, w, h,
  };
  addObjects([o], { label: 'Thêm video YouTube' });
  setTool('select', { hint: false });
  requestRender('main');
  toast('Đã chèn video YouTube (phát trực tiếp từ YouTube, không tốn bộ nhớ máy).', { kind: 'good', ms: 5500 });
}
byId('yt-ok')?.addEventListener('click', submitYouTubeModal);
byId('yt-url')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); submitYouTubeModal(); }
});

/* ============================================================================
   PDF IMPORT
   ========================================================================== */
let pdfjsPromise = null;
async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      return mod;
    });
  }
  return pdfjsPromise;
}
async function importPdfFile(file) {
  const d = activeDoc();
  if (!d) return;
  const progress = progressToast(`Đang đọc “${file.name}”…`);
  let pdf = null;
  try {
    const pdfjs = await getPdfJs();
    const buf = await file.arrayBuffer();
    pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    const created = [];
    const cb = contentBounds(d);
    let y = cb ? cb.y + cb.h + 60 : 0;
    const x = cb ? cb.x : 0;
    const PAGE_W = 850;

    for (let i = 1; i <= pdf.numPages; i++) {
      if (destroyed) break;
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = clamp(1500 / base.width, 1, 2.4);
      const vp = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx2d = cv.getContext('2d');
      if (!ctx2d) throw new Error('Không khởi tạo được canvas vẽ PDF.');
      await page.render({ canvasContext: ctx2d, canvas: cv, viewport: vp }).promise;
      let blob = await blobFromCanvas(cv, 'image/webp', 0.85);
      if (!blob) blob = await blobFromCanvas(cv, 'image/jpeg', 0.88);
      const src = await uploadImage(blob, `${file.name} p${i}`);
      const h = PAGE_W * (cv.height / cv.width);
      const o = { id: uid(), type: 'image', src, x, y, w: PAGE_W, h, pdfPage: i };
      d.objects.push(o);
      created.push(o);
      y += h + 46;
      if (i === 1) await decodeAsset(src);
      requestRender('main');
      touch(d.id);
      progress.set(`Đang nhập trang ${i} / ${pdf.numPages}…`);
    }
    if (created.length) {
      recordAdd(created, 'Nhập PDF');
      selection.clear();
      ensureDocAssets(d);
      zoomToFit({ x, y: created[0].y, w: PAGE_W, h: created[0].h });
      toast(`Đã nhập ${created.length} trang từ “${file.name}”`, { kind: 'good' });
    }
  } catch (e) {
    console.error(e);
    toast(e && e.message && /bộ nhớ|quá lớn|chặn/i.test(e.message)
      ? e.message
      : 'Không đọc được tệp PDF này. Nếu tệp có mật khẩu, hãy gỡ mật khẩu rồi thử lại.',
      { kind: 'err', ms: 8000 });
  } finally {
    if (pdf && typeof pdf.destroy === 'function') { try { await pdf.destroy(); } catch (err) {} }
    progress.done();
  }
}

/* ============================================================================
   SAVE / OPEN / EXPORT
   ========================================================================== */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function boardToJSON(d) {
  // A saved file has to stand on its own, so every file the board shows
  // (pictures, PDF pages, video and audio) is written into it.
  const assets = {};
  for (const src of docFileIds(d)) {
    const blob = await mediaBlob(src);
    if (blob) assets[src] = await blobToDataURL(blob);
  }
  return {
    format: 'gv-star-whiteboard', version: 1, savedAt: new Date().toISOString(),
    board: docRecord(d), assets,
  };
}
function docFileIds(d) {
  const s = docAssetIds(d);
  for (const o of d.objects) if ((o.type === 'video' || o.type === 'audio') && o.src) s.add(o.src);
  return s;
}
function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}
function safeFileName(name) {
  return String(name || 'board').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'board';
}
async function exportBoardFile(id) {
  const d = docById(id || ws.activeId);
  if (!d) return;
  const progress = progressToast('Đang chuẩn bị tệp…');
  try {
    const data = await boardToJSON(d);
    downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${safeFileName(d.name)}.bang-trang.json`);
    toast('Đã lưu tệp bảng trắng về máy.', { kind: 'good' });
  } finally { progress.done(); }
}
async function backupEverything() {
  const progress = progressToast('Đang đóng gói tất cả bảng…');
  try {
    const boards = [];
    const assets = {};
    for (const d of ws.docs) {
      boards.push(docRecord(d));
      for (const src of docFileIds(d)) {
        if (assets[src]) continue;
        const blob = await mediaBlob(src);
        if (blob) assets[src] = await blobToDataURL(blob);
      }
    }
    const data = {
      format: 'gv-star-whiteboard', version: 1, kind: 'all',
      savedAt: new Date().toISOString(), boards, assets,
    };
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }),
      `gv-star-bang-trang-sao-luu-${stamp}.json`);
    toast(`Đã sao lưu ${boards.length} bảng trắng.`, { kind: 'good' });
  } finally { progress.done(); }
}

async function openBoardFile(file) {
  const progress = progressToast(`Opening “${file.name}”…`);
  try {
    const data = JSON.parse(await file.text());
    // Files inside a saved file are stored once in this browser, so the board
    // that lands here holds references, never megabytes of base64.
    const srcMap = new Map();
    const assets = data.assets || {};
    for (const oldSrc in assets) {
      try {
        const blob = dataUrlToBlob(assets[oldSrc]);
        const kind = /^video\//.test(blob.type) ? 'video' : /^audio\//.test(blob.type) ? 'audio' : 'image';
        srcMap.set(oldSrc, (await uploadMedia(blob, 'imported file', kind)).url);
      } catch (e) {}
    }
    const incoming = data.boards ? data.boards : [data.board || data];
    let firstId = null;
    for (const raw of incoming) {
      const source = raw.data && typeof raw.data === 'object' ? raw.data : raw;
      const objects = (source.objects || []).map(o => {
        const c = { ...o };
        if (c.src && srcMap.has(c.src)) c.src = srcMap.get(c.src);
        if (c.poster && srcMap.has(c.poster)) c.poster = srcMap.get(c.poster);
        else if (typeof c.src === 'string' && c.src.startsWith('data:')) delete c.src;
        if (c.assetId) delete c.assetId;
        if (typeof c.img === 'string') delete c.img;
        c.id = c.id || uid();
        return c;
      });
      const d = {
        id: uid(),
        name: raw.name || file.name.replace(/\.(whiteboard\.)?json$/i, ''),
        color: raw.color || BOARD_COLORS[ws.docs.length % BOARD_COLORS.length],
        zoom: Number.isFinite(Number(source.zoom)) ? clamp(Number(source.zoom), .04, 8) : 1,
        pan: source.pan || { x: 0, y: 0 },
        objects,
        createdAt: nowMs(), updatedAt: nowMs(),
      };
      ws.docs.push(d);
      touch(d.id);
      if (!firstId) firstId = d.id;
    }
    touchMeta();
    if (firstId) ws.activeId = firstId;
    renderTabs();
    const d = activeDoc();
    if (d) await ensureDocAssets(d);
    requestRender('all');
    toast(`Đã mở ${incoming.length} bảng trắng.`, { kind: 'good' });
  } catch (e) {
    console.error(e);
    toast('Không mở được tệp này — có thể không đúng định dạng tệp Bảng trắng.', { kind: 'err' });
  } finally {
    progress.done();
  }
}

/* ------------------------------------------------------------ PNG export */
async function exportPNG() {
  const d = activeDoc();
  if (!d || !d.objects.length) { toast('Bảng này chưa có nội dung để xuất ảnh.'); return; }
  const box = contentBounds(d);
  const pad = 48;
  const maxPix = 22e6;
  let scale = 2;
  while ((box.w + pad * 2) * scale * (box.h + pad * 2) * scale > maxPix && scale > 0.35) scale -= 0.15;
  const W = Math.max(1, Math.round((box.w + pad * 2) * scale));
  const H = Math.max(1, Math.round((box.h + pad * 2) * scale));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = paperColors().paper;
  c.fillRect(0, 0, W, H);
  c.save();
  c.scale(scale, scale);
  c.translate(-box.x + pad, -box.y + pad);
  await ensureDocAssets(d);
  for (const o of d.objects) drawObject(c, o, scale);
  c.restore();
  const blob = await blobFromCanvas(cv, 'image/png');
  if (!blob) { toast('Export failed.', { kind: 'err' }); return; }
  downloadBlob(blob, `${d.name.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'board'}.png`);
  toast('Image saved to your Downloads folder', { kind: 'good' });
}

/* ============================================================================
   VERSION HISTORY
   ========================================================================== */
let historyDocId = null;
async function openHistory(docId) {
  historyDocId = docId || ws.activeId;
  const d = docById(historyDocId);
  const editable = Boolean(d && canEditBoard(d) && !ws.readOnly);
  const list = byId('history-list');
  list.innerHTML = '<div class="empty">Đang tải…</div>';
  openModal('m-history');
  const snaps = await listSnapshots(historyDocId);
  if (!snaps.length) {
    const empty = Object.assign(document.createElement('div'), { className: 'empty' });
    empty.append(`Chưa có phiên bản cũ nào cho “${d ? d.name : 'bảng này'}”.`, document.createElement('br'), 'Hệ thống sẽ tự động chụp bản lưu khi bạn giảng dạy.');
    list.replaceChildren(empty);
    return;
  }
  list.innerHTML = '';
  for (const s of snaps) {
    const row = document.createElement('div');
    row.className = 'hist-row';
    row.innerHTML = `<div class="meta"><div class="when"></div><div class="what"></div></div>`;
    row.querySelector('.when').textContent = fmtWhen(s.at);
    row.querySelector('.what').textContent =
      `${s.count} đối tượng${s.name && d && s.name !== d.name ? ' · tên cũ: “' + s.name + '”' : ''}`;
    if (editable) {
      const b = document.createElement('button');
      b.className = 'btn ghost';
      b.textContent = 'Khôi phục';
      b.onclick = () => restoreSnapshot(s);
      row.appendChild(b);
    }
    list.appendChild(row);
  }
}
async function restoreSnapshot(s) {
  const d = docById(s.docId);
  if (!d || !canEditBoard(d) || ws.readOnly) return;
  const ok = await confirmAsk('Khôi phục phiên bản này?',
    `“${d.name}” sẽ quay lại trạng thái lúc ${fmtWhen(s.at).toLowerCase()}. Bảng hiện tại sẽ được chụp lưu trước nên không lo mất dữ liệu.`,
    'Khôi phục');
  if (!ok) return;
  lastSnapAt.set(d.id, 0);
  await maybeSnapshot(d.id);
  if (ws.activeId !== d.id) setActiveDoc(d.id);
  d.objects = s.objects.map(o => ({ ...o }));
  if (s.pan) d.pan = { x: s.pan.x, y: s.pan.y };
  if (Number.isFinite(s.zoom)) d.zoom = s.zoom;
  selection.clear();
  clearHistoryForDoc(d.id);   // a whole-board swap is not expressible as a delta
  touch(d.id);
  await ensureDocAssets(d);
  updateZoomLabel();
  requestRender('all');
  closeModal('m-history');
  toast(`Đã khôi phục phiên bản lúc ${fmtWhen(s.at).toLowerCase()}`, { kind: 'good' });
}

/* ============================================================================
   STORAGE PANEL
   ========================================================================== */
async function openStorage() {
  const body = byId('storage-body');
  body.innerHTML = '<div class="empty">Đang kiểm tra…</div>';
  openModal('m-storage');

  const objCount = ws.docs.reduce((a, d) => a + d.objects.length, 0);
  const pictures = new Set();
  for (const d of ws.docs) for (const src of docAssetIds(d)) pictures.add(src);
  const boardBytes = ws.docs.reduce((a, d) => a + JSON.stringify(docObjects(d)).length, 0);
  const biggest = ws.docs.slice().sort((a, b) =>
    JSON.stringify(docObjects(b)).length - JSON.stringify(docObjects(a)).length)[0];

  let fileCount = 0, fileBytes = 0;
  if (db && !dbBroken) {
    try { for (const rec of await idbAll('media')) { fileCount++; fileBytes += rec.size || 0; } } catch (e) {}
  }
  let quota = '';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      if (est && est.quota) quota = `${fmtBytes(est.usage || 0)} of about ${fmtBytes(est.quota)}`;
    }
  } catch (e) {}
  const rows = [
    ['Số bảng đang mở', String(ws.docs.length)],
    ['Tổng số đối tượng', String(objCount)],
    ['Ảnh &amp; trang PDF trên bảng', String(pictures.size)],
    ['Tệp đa phương tiện lưu cục bộ', `${fileCount} · ${fmtBytes(fileBytes)}`],
    ['Dữ liệu nét vẽ', fmtBytes(boardBytes)],
    ['Ảnh đang nạp trong RAM', fmtBytes(decodedBitmapBytes())],
  ];
  if (quota) rows.push(['Dung lượng trình duyệt đã dùng', quota]);

  body.innerHTML = `
    <div style="display:grid;grid-template-columns:1fr auto;gap:8px 16px;font-size:13px;margin-bottom:16px">
      ${rows.map(([k, v]) => `<div style="color:var(--ink-3)">${k}</div><div style="text-align:right;color:var(--ink)">${v}</div>`).join('')}
    </div>
    <p class="hint">Mọi bảng trắng đều được tự động lưu cục bộ trong trình duyệt trên máy này, không tải lên máy chủ.</p>
    ${biggest && JSON.stringify(docObjects(biggest)).length > 900000
      ? `<p class="hint" style="margin-top:12px;color:var(--warn)">Bảng “${escapeHtml(biggest.name)}” đang có nhiều nội dung. Hãy tạo bảng mới cho tiết học tiếp theo để thao tác luôn mượt mà.</p>` : ''}
    <p class="hint" style="margin-top:12px">Nếu xóa dữ liệu trình duyệt, các bảng sẽ bị xóa theo. Hãy dùng <strong>Sao lưu tất cả</strong> định kỳ để tải tệp JSON về lưu trữ và dùng <strong>Mở bảng đã lưu</strong> khi cần khôi phục.</p>`;
}
byId('btn-backup-all').onclick = backupEverything;

/* ============================================================================
   HELP
   ========================================================================== */
function buildHelp() {
  const K = s => `<kbd style="display:inline-block;min-width:20px;text-align:center;padding:2px 6px;border-radius:5px;background:var(--chrome-2);box-shadow:inset 0 0 0 1px var(--line-strong);font:600 11.5px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)">${s}</kbd>`;
  const sec = (title, rows) => `
    <h3 style="font-size:12px;font-weight:650;color:var(--ink-3);text-transform:uppercase;letter-spacing:.06em;margin:18px 0 8px">${title}</h3>
    <div style="display:grid;grid-template-columns:1fr auto;gap:7px 14px;font-size:13px;align-items:center">
      ${rows.map(([a, b]) => `<div style="color:var(--ink-2)">${a}</div><div style="text-align:right;white-space:nowrap">${b}</div>`).join('')}
    </div>`;
  byId('help-body').innerHTML =
    `<p class="hint" style="font-size:13px;color:var(--ink-2);line-height:1.6">
       Mọi nội dung giảng dạy đều được lưu tự động theo từng bảng ngay trên trình duyệt này. Đóng tab hoặc mở lại vào tiết học sau, bảng vẫn giữ nguyên như cũ.
     </p>` +
    sec('Công cụ vẽ', [
      ['Chọn và di chuyển', K('V')], ['Kéo mặt bảng', K('H') + ' hoặc giữ ' + K('Space')],
      ['Bút vẽ', K('P')], ['Bút đánh dấu', K('D')], ['Tẩy', K('E')],
      ['Hình chữ nhật · Bầu dục', K('R') + ' ' + K('O')], ['Đường thẳng · Mũi tên', K('L') + ' ' + K('A')],
      ['Văn bản · Ghi chú', K('T') + ' ' + K('S')], ['Sơ đồ tư duy · Đường nối', K('M') + ' ' + K('C')],
      ['Bút chỉ laser', K('X')],
    ]) +
    sec('Thao tác đối tượng', [
      ['Hoàn tác · Làm lại', K(MOD + ' Z') + ' ' + K('⇧' + MOD + ' Z')],
      ['Chọn tất cả', K(MOD + ' A')],
      ['Sao chép · Cắt · Dán', K(MOD + ' C') + ' ' + K(MOD + ' X') + ' ' + K(MOD + ' V')],
      ['Nhân bản', K(MOD + ' D')],
      ['Xóa đối tượng', K('⌫')],
      ['Dịch chuyển nhỏ (giữ Shift đi xa hơn)', K('↑ ↓ ← →')],
      ['Đưa lên trên · Xuống dưới', K(']') + ' ' + K('[')],
      ['Vẽ vuông, tròn, thẳng góc 45°', 'giữ ' + K('⇧') + ' khi kéo'],
      ['Sửa chữ trong ghi chú / sơ đồ', 'nhấn đúp chuột'],
    ]) +
    sec('Di chuyển &amp; Thu phóng', [
      ['Thu phóng', 'chụm hai ngón hoặc ' + K(MOD) + ' + cuộn'],
      ['Trượt bảng', 'cuộn hai ngón hoặc giữ ' + K('Space') + ' + kéo'],
      ['Phóng to · Thu nhỏ · 100%', K(MOD + ' +') + ' ' + K(MOD + ' −') + ' ' + K(MOD + ' 0')],
      ['Vừa toàn bộ nội dung', K('⇧ 1')],
      ['Chuyển nhanh bảng 1–9', K('1') + '…' + K('9')],
    ]) +
    sec('Lớp học', [
      ['Rung chuông', K('B')],
      ['Chế độ trình chiếu (ẩn thanh công cụ)', K('F')],
      ['Đổi tên bảng hiện tại', K('F2')],
      ['Mở hướng dẫn này', K('?')],
    ]) +
    sec('Sơ đồ tư duy', [
      ['Thêm nhánh con', K('Tab')],
      ['Thêm nhánh ngang hàng', K('Enter')],
      ['', '<span style="color:var(--ink-3);font-size:12px">Các nhánh tự động sắp xếp bố cục và phối màu theo cấp độ.</span>'],
    ]) +
    `<h3 style="font-size:12px;font-weight:650;color:var(--ink-3);text-transform:uppercase;letter-spacing:.06em;margin:18px 0 8px">Đưa bài giảng PDF vào bảng</h3>
     <p class="hint" style="font-size:13px;line-height:1.6">Xuất PowerPoint hoặc Google Slides ra PDF rồi bấm nút
     <svg style="width:15px;height:15px;vertical-align:-3px"><use href="#i-pdf"/></svg>&nbsp;PDF. Mỗi trang sẽ trở thành ảnh để bạn viết chú thích trực tiếp, di chuyển và phóng to/nhỏ. Bạn cũng có thể kéo thả tệp PDF, ảnh, video, âm thanh hoặc tệp <code>.bang-trang.json</code> trực tiếp vào bảng.</p>`;
}

/* ============================================================================
   WIRING
   ========================================================================== */
$$('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
byId('btn-new-tab').onclick = () => newBoard();
byId('btn-undo').onclick = undo;
byId('btn-redo').onclick = redo;
byId('btn-bell').onclick = ringBell;
byId('btn-present').onclick = () => setPresent(!present);
byId('present-exit').onclick = () => setPresent(false);
byId('help-btn').onclick = () => openModal('m-help');
byId('zoom-in').onclick = () => smoothZoomBy(1.25);
byId('zoom-out').onclick = () => smoothZoomBy(1 / 1.25);
byId('zoom-val').onclick = openZoomMenu;
byId('zoom-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  closeAllMenus();
  if (b.dataset.zoom) smoothZoomTo(Number(b.dataset.zoom) / 100);
  else if (b.dataset.act === 'fit') focusContent();
  else if (b.dataset.act === 'reset') resetView();
});
byId('zoom-fit').onclick = focusContent;

const minimapHost = byId('board-minimap');
const navigatorHud = byId('navigator-hud');
const zoomFitBtn = byId('zoom-fit');
let minimapPointer = null;

/* ---------------------------------------------------------- showing the map */
// The map is revealed by the button next to the zoom controls and stays up while the
// pointer (or keyboard focus) is on either the button or the map itself, so there is a
// path from one to the other. A short delay covers the gap between them.
let mapHideTimer = null;
function openBoardMap() {
  clearTimeout(mapHideTimer);
  if (!boardMapOpen) {
    boardMapOpen = true;
    navigatorHud.classList.add('map-visible');
    zoomFitBtn.setAttribute('aria-expanded', 'true');
  }
  requestRender('mini');
}
function closeBoardMap() {
  clearTimeout(mapHideTimer);
  if (minimapPointer !== null) return;
  boardMapOpen = false;
  minimapHost.classList.remove('is-panning');
  navigatorHud.classList.remove('map-visible');
  zoomFitBtn.setAttribute('aria-expanded', 'false');
}
function scheduleBoardMapClose(delay = 280) {
  clearTimeout(mapHideTimer);
  mapHideTimer = setTimeout(() => {
    if (minimapPointer !== null) return;
    if (minimapHost.matches(':hover') || zoomFitBtn.matches(':hover')) return;
    if (document.activeElement === minimapHost || document.activeElement === zoomFitBtn) return;
    closeBoardMap();
  }, delay);
}
for (const host of [zoomFitBtn, minimapHost]) {
  host.addEventListener('pointerenter', openBoardMap);
  host.addEventListener('pointerleave', () => scheduleBoardMapClose());
  host.addEventListener('focus', openBoardMap);
  host.addEventListener('blur', () => scheduleBoardMapClose(0));
}

/* ------------------------------------------------------- panning by the map */
// Press and hold to move the board. The pointer id alone is not enough to tell a drag
// from a hover: a mouse always reports the same id, so a drag that ended off the window
// (or a capture that was never released) used to leave the map panning the board on
// every later mouse move — the board then ran away from the teacher.
const stopMinimap = event => {
  if (minimapPointer === null) return;
  if (event && event.pointerId != null && event.pointerId !== minimapPointer) return;
  try { minimapHost.releasePointerCapture?.(minimapPointer); } catch (error) { /* already released */ }
  minimapPointer = null;
  minimapHost.classList.remove('is-panning');
};
minimapHost.addEventListener('pointerdown', event => {
  if (!minimapView) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  minimapPointer = event.pointerId;
  minimapHost.setPointerCapture?.(event.pointerId);
  minimapHost.classList.add('is-panning');
  openBoardMap();
  moveFromMinimap(event);
  event.preventDefault();
});
minimapHost.addEventListener('pointermove', event => {
  if (event.pointerId !== minimapPointer) return;
  if (!event.buttons) { stopMinimap(event); return; }
  moveFromMinimap(event);
});
minimapHost.addEventListener('pointerup', stopMinimap);
minimapHost.addEventListener('pointercancel', stopMinimap);
minimapHost.addEventListener('lostpointercapture', stopMinimap);
window.addEventListener('blur', () => { stopMinimap(); scheduleBoardMapClose(0); }, { signal: sig });
minimapHost.addEventListener('keydown', event => {
  if (event.key === 'Escape') { minimapHost.blur(); closeBoardMap(); return; }
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focusContent(); }
});

byId('btn-more').onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  openMenu('more-menu', r.right - 200, r.bottom + 6, 'more');
};
byId('more-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const act = b.dataset.act;
  if (act !== 'grid' && act !== 'theme') closeAllMenus();
  switch (act) {
    case 'save':    exportBoardFile(); break;
    case 'load':    byId('f-board').click(); break;
    case 'png':     exportPNG(); break;
    case 'image':   byId('f-image').click(); break;
    case 'history': openHistory(); break;
    case 'grid':    cycleGrid(); break;
    case 'theme':   toggleTheme(); break;
    case 'storage': openStorage(); break;
    case 'help':    openModal('m-help'); break;
  }
});

byId('btn-pdf').onclick = () => {
  byId('f-pdf').click();
};

byId('mm-video-cap').textContent = MEDIA_LIMITS.video + ' MB';
byId('mm-audio-cap').textContent = MEDIA_LIMITS.audio + ' MB';
byId('btn-media').onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  openMenu('media-menu', r.right - 210, r.bottom + 6, 'media');
};
byId('media-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  closeAllMenus();
  if (!canEditBoard(activeDoc()) || ws.readOnly) { toast('This board is view-only.', { kind: 'err' }); return; }
  switch (b.dataset.act) {
    case 'image':   byId('f-image').click(); break;
    case 'pdf':
      byId('f-pdf').click();
      break;
    case 'video':   byId('f-video').click(); break;
    case 'audio':   byId('f-audio').click(); break;
    case 'youtube': insertYouTubeBox(toWorld(viewW / 2, viewH / 2)); break;
  }
});
byId('f-video').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await insertPlayableFile(f, toWorld(viewW / 2, viewH / 2), 'video');
});
byId('f-audio').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await insertPlayableFile(f, toWorld(viewW / 2, viewH / 2), 'audio');
});
byId('f-pdf').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await importPdfFile(f);
});
byId('f-board').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await openBoardFile(f);
});
byId('f-image').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  let at = toWorld(viewW / 2, viewH / 2);
  for (const f of files) { await insertImageFile(f, at); at = { x: at.x + 34, y: at.y + 34 }; }
});

/* board colour swatches inside the tab menu */
(function () {
  const host = byId('tab-colors');
  for (const c of BOARD_COLORS) {
    const b = document.createElement('button');
    b.style.background = c;
    b.dataset.color = c;
    b.title = 'Màu thẻ bảng';
    host.appendChild(b);
  }
})();

/* Keep every canvas and floating control in the same coordinate space. A
   long-lived Chromium tab can briefly retain compositor geometry from its old
   screen when it crosses displays or the browser zoom changes. Wait until two
   paint frames after those changes so the stage rect and DPR have both settled. */
let stageLayoutRefreshQueued = false;
let stageLayoutRaf1 = 0;
let stageLayoutRaf2 = 0;
let orientTimer = null;
function refreshStageLayout() {
  stageLayoutRefreshQueued = false;
  if (destroyed) return;
  resizeCanvases();
  positionStyleBar(prefs.stylebarX, prefs.stylebarY, false);
}
function queueStageLayoutRefresh() {
  if (stageLayoutRefreshQueued || destroyed) return;
  stageLayoutRefreshQueued = true;
  stageLayoutRaf1 = requestAnimationFrame(() => {
    if (destroyed) return;
    stageLayoutRaf2 = requestAnimationFrame(refreshStageLayout);
  });
}

let stageRO = null;
if (window.ResizeObserver) {
  stageRO = new ResizeObserver(queueStageLayoutRefresh);
  stageRO.observe(stage);
}
window.addEventListener('resize', queueStageLayoutRefresh, { signal: sig });
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', queueStageLayoutRefresh, { signal: sig });
}
window.addEventListener('orientationchange', () => {
  clearTimeout(orientTimer);
  orientTimer = setTimeout(queueStageLayoutRefresh, 250);
}, { signal: sig });
window.addEventListener('pageshow', queueStageLayoutRefresh, { signal: sig });

let devicePixelRatioQuery = null;
function watchDevicePixelRatio() {
  if (!window.matchMedia) return;
  if (devicePixelRatioQuery) {
    if (devicePixelRatioQuery.removeEventListener) devicePixelRatioQuery.removeEventListener('change', handleDevicePixelRatioChange);
    else if (devicePixelRatioQuery.removeListener) devicePixelRatioQuery.removeListener(handleDevicePixelRatioChange);
  }
  devicePixelRatioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  if (devicePixelRatioQuery.addEventListener) devicePixelRatioQuery.addEventListener('change', handleDevicePixelRatioChange);
  else if (devicePixelRatioQuery.addListener) devicePixelRatioQuery.addListener(handleDevicePixelRatioChange);
}
function handleDevicePixelRatioChange() {
  watchDevicePixelRatio();
  queueStageLayoutRefresh();
}
watchDevicePixelRatio();

/* write pending work out when the page is being put away — these are small
   IndexedDB writes, not a multi-megabyte blocking string like before */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSave();
  if (document.visibilityState === 'visible') queueStageLayoutRefresh();
}, { signal: sig });
window.addEventListener('pagehide', () => flushSave(), { signal: sig });
window.addEventListener('beforeunload', () => { flushSave(); }, { signal: sig });

/* the browser can drop IndexedDB under storage pressure; say so rather than
   silently losing work like the old build did */
if (navigator.storage && navigator.storage.persist && navigator.storage.persisted) {
  navigator.storage.persisted().then(p => { if (!p) navigator.storage.persist().catch(() => {}); }).catch(() => {});
}

/* ============================================================================
   BOOT
   ========================================================================== */
async function boot() {
  const bootEl = byId('boot');
  const setLabel = (t) => { const l = byId('boot-label'); if (l) l.textContent = t; };

  applyTheme();
  buildHelp();
  resizeCanvases();

  await loadWorkspace(setLabel);

  renderTabs();
  updateZoomLabel();
  setTool(prefs.lastTool && prefs.lastTool !== 'laser' ? prefs.lastTool : 'select', { hint: false });
  $$('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  moveDockMarker();
  setStyleBarCollapsed(!!prefs.stylebarCollapsed, false);
  syncStyleBar();
  syncHistoryButtons();
  paintTimer();
  applyPermissions();
  requestRender('all');

  if (destroyed) return;
  bootEl?.classList.add('done');
  bootTimer = setTimeout(() => { if (bootEl && bootEl.parentNode) bootEl.remove(); }, 400);

  const d = activeDoc();
  if (d) {
    const total = docAssetIds(d).size;
    if (total > 3) flashHint(`Đang tải ${total} hình ảnh trên bảng…`, 4000);
    await ensureDocAssets(d);
    if (!destroyed) requestRender('main');
  }

  if (dbBroken && !destroyed) {
    toast('Trình duyệt đang chặn lưu trữ cục bộ (thường do ẩn danh). Hãy chọn Lưu bảng thành tệp để không mất bài giảng.',
      { kind: 'err', ms: 12000 });
  }
  tidyTimer = setTimeout(() => { if (!destroyed) tidyMedia(); }, 20000);

  window.addEventListener('beforeunload', () => {
    prefs.lastTool = tool;
    prefs.lastBoard = ws.activeId;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
    flushSave();
  }, { signal: sig });
}

let bootTimer = null;
let tidyTimer = null;

const handleGoHome = async (e) => {
  if (e) e.preventDefault();
  closeEditor();
  prefs.lastTool = tool;
  prefs.lastBoard = ws.activeId;
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (err) {}
  await flushSave();
  options.onGoHome();
};
byId('btn-wb-home')?.addEventListener('click', handleGoHome);
byId('brand')?.addEventListener('click', handleGoHome);

boot();

return {
  setTheme(nextTheme) {
    if (destroyed) return;
    prefs.theme = nextTheme;
    applyTheme();
  },
  flushSave,
  destroy() {
    if (destroyed) return;
    destroyed = true;
    closeEditor();
    prefs.lastTool = tool;
    prefs.lastBoard = ws.activeId;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
    void flushSave();
    ac.abort();
    if (stageRO) stageRO.disconnect();
    if (devicePixelRatioQuery) {
      if (devicePixelRatioQuery.removeEventListener) devicePixelRatioQuery.removeEventListener('change', handleDevicePixelRatioChange);
      else if (devicePixelRatioQuery.removeListener) devicePixelRatioQuery.removeListener(handleDevicePixelRatioChange);
    }
    if (frameRafId) cancelAnimationFrame(frameRafId);
    if (zoomAnim) cancelAnimationFrame(zoomAnim);
    if (viewAnim) cancelAnimationFrame(viewAnim);
    if (stageLayoutRaf1) cancelAnimationFrame(stageLayoutRaf1);
    if (stageLayoutRaf2) cancelAnimationFrame(stageLayoutRaf2);
    stopTimer();
    clearTimeout(saveTimer);
    clearTimeout(saveMaxTimer);
    clearTimeout(prefsTimer);
    clearTimeout(mapHideTimer);
    clearTimeout(hintTimer);
    clearTimeout(bootTimer);
    clearTimeout(tidyTimer);
    clearTimeout(presentTimer);
    clearTimeout(orientTimer);
    if (present && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    clearMediaLayer();
    for (const [, url] of mediaURLs) {
      try { URL.revokeObjectURL(url); } catch (e) {}
    }
    mediaURLs.clear();
    for (const [, entry] of assetCache) {
      if (entry.bmp && entry.bmp.close) { try { entry.bmp.close(); } catch (e) {} }
    }
    assetCache.clear();
    if (audioCtx && audioCtx.close) {
      try { audioCtx.close().catch(() => {}); } catch (e) {}
    }
    if (db) {
      setTimeout(() => { try { db.close(); } catch (e) {} }, 350);
    }
  },
};
}
