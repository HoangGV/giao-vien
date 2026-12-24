import { h, open, close, toast, ask, askText, menu, seg, check, plural, size, isTop } from './ui.js';
import * as db from './db.js';
import * as S from './store.js';
import { FILTERS } from '../core/filters.js';
import { KINDS, FILTER_FOR } from '../core/kind.js';
import { openCamera } from './camera.js';
import { openCrop } from './crop.js';
import { openMarkup } from './markup.js';
import { terms, consent } from './terms.js';

const { docs, pages, prefs, setPref, bus } = S;
const arrow = d => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" style="display:block"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`; return t.content.firstChild; };
const page = id => pages.get(id);
const lazy = f => async (...a) => { try { return await f(...a); } catch (e) { console.error(e); toast(e.message || 'Something went wrong'); } };

/* thumbnails: only the ones on screen are held in memory */
const urls = new Map();
async function show(el) {
  const id = el.dataset.id, r = await db.blob(id, 't');
  if (!r || !el.isConnected || !el.dataset.seen) return;
  hide(el);
  const u = URL.createObjectURL(r);
  urls.set(el, u); el.style.backgroundImage = `url(${u})`;
}
function hide(el) { const u = urls.get(el); if (u) { URL.revokeObjectURL(u); urls.delete(el); el.style.backgroundImage = ''; } }
const eye = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.dataset.seen = 1; show(e.target); } else { delete e.target.dataset.seen; hide(e.target); } }), { rootMargin: '500px' });
const picture = id => { const el = h('span', { class: 'pic' }); if (id) { el.dataset.id = id; eye.observe(el); } return el; };
const unwatch = root => root.querySelectorAll('.pic').forEach(p => { eye.unobserve(p); hide(p); });

/* files: buttons, drops and paste */
const picker = h('input', { type: 'file', multiple: true, hidden: true, accept: 'image/*,.heic,.heif,.tif,.tiff,.bmp,.webp,.avif,application/pdf' });
document.body.append(picker);
let onpick = null;
picker.onchange = () => { const f = [...picker.files]; picker.value = ''; if (f.length) (onpick || take)(f); };
const choose = fn => { onpick = fn; picker.click(); };
const PIC = /\.(jpe?g|png|gif|webp|avif|bmp|hei[cf]|tiff?|svg|pdf|jfif|ico)$/i;
const usable = f => /^image\/|pdf$/.test(f.type) || PIC.test(f.name);

async function dropped(dt) {
  const roots = [...dt.items].filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.() || i.getAsFile()), out = [];
  const walk = async e => {
    if (!e) return;
    if (e instanceof File) return out.push(e);
    if (e.isFile) return out.push(await new Promise((ok, no) => e.file(ok, no)));
    const r = e.createReader();
    for (;;) { const b = await new Promise((ok, no) => r.readEntries(ok, no)); if (!b.length) break; for (const x of b) await walk(x); }
  };
  for (const e of roots) await walk(e);
  const good = out.filter(usable);
  if (good.length < out.length) toast(`Skipped ${plural(out.length - good.length, 'file')} that ${out.length - good.length === 1 ? 'is' : 'are'} not a picture or PDF`);
  return good.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}
let current = null; // open document, receives drops
async function take(files) {
  if (!files.length || !await consent()) return;
  let d = current && docs.get(current);
  if (!d) { d = await S.newDoc(files.length === 1 ? files[0].name?.replace(/\.\w+$/, '') : ''); await openDoc(d.id); }
  navigator.storage?.persist?.();
  await S.addFiles(files, d.id);
}
let veil = null;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
const canDrop = () => !document.querySelector('.veil,.tool,.camera');
addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); if (!veil && canDrop()) { veil = h('div', { class: 'dropveil' }, current ? 'Drop to add pages' : 'Drop to scan'); document.body.append(veil); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) { veil?.remove(); veil = null; } });
addEventListener('drop', lazy(async e => { if (!hasFiles(e)) return; e.preventDefault(); veil?.remove(); veil = null; if (canDrop()) await take(await dropped(e.dataTransfer)); }));
addEventListener('paste', lazy(async e => { const f = [...(e.clipboardData?.files || [])].filter(usable); if (f.length && canDrop()) { e.preventDefault(); await take(f); } }));

/* camera */
async function scan(docId) {
  if (!await consent()) return;
  let made = null;
  const d = docId ? docs.get(docId) : null;
  navigator.storage?.persist?.();
  const cam = openCamera({
    count: d?.pages.length || 0,
    onshot: lazy(async (b, quad, kept) => {
      const u = URL.createObjectURL(b); cam.thumb(u); setTimeout(() => URL.revokeObjectURL(u), 20000);
      made ||= d ? Promise.resolve(d) : S.newDoc();
      await S.addFiles([new File([b], 'Photo', { type: b.type })], (await made).id, { hint: quad, kept });
    }),
    onclose: async () => { if (made && !d) openDoc((await made).id); },
  });
}

/* the small readers are fetched quietly after first use, so everything also works with no connection */
const offline = h('span', {}, S.recall('scan-offline') ? 'Ready to use offline.' : '');
async function stock() {
  if (S.recall('scan-offline') || !navigator.onLine || navigator.connection?.saveData || navigator.connection?.type === 'cellular' || !navigator.serviceWorker?.controller) return;
  try {
    await (await import('./ocr.js')).warm();
    for (const f of ['heic/libheif.mjs', 'tiff/utif.mjs', 'pdf/pdf.min.mjs', 'pdf/pdf.worker.min.mjs']) await (await fetch('vendor/' + f)).arrayBuffer();
    S.keep('scan-offline', 1); offline.textContent = 'Ready to use offline.';
  } catch {}
}
bus.addEventListener('job', () => { if (!S.busy()) setTimeout(() => S.busy() || stock(), 4000); });

/* home */
const home = h('main', { class: 'view home' });
let find = '';
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const texts = new Map(); // searchable text per document, loaded once when someone searches
function drawHome() {
  unwatch(home);
  const list = h('ul', { class: 'docs' });
  const fill = () => {
    unwatch(list);
    const q = find.toLowerCase();
    const all = [...docs.values()].filter(d => !q || d.name.toLowerCase().includes(q) || texts.get(d.id)?.includes(q)).sort((a, b) => b.updated - a.updated);
    list.replaceChildren(...all.map(d => h('li', {}, h('button', { class: 'open', onclick: () => openDoc(d.id) }, picture(d.pages[0]),
      h('span', {}, h('b', {}, d.name), h('small', {}, `${plural(d.pages.length, 'page')}, ${new Date(d.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`))),
    h('button', { class: 'more', 'aria-label': `Options for ${d.name}`, onclick: () => docMenu(d) }, 'More'))));
    if (!all.length) list.replaceChildren(h('li', { class: 'empty' }, 'Nothing matches that search.'));
  };
  const box = h('input', { class: 'field', type: 'search', placeholder: 'Search names and text', 'aria-label': 'Search your scans', value: find, oninput: async () => {
    find = box.value.trim();
    if (find && !texts.size) for (const p of await db.all('pages')) if (p.ocr?.text) texts.set(p.doc, (texts.get(p.doc) || '') + ' ' + p.ocr.text.toLowerCase());
    fill();
  } });
  home.replaceChildren(...[
    h('header', { class: 'head' }, standalone ? null : h('a', { class: 'home-link', href: '../' }, h('img', { src: 'icons/logo.svg', alt: '' }), 'Tools'), h('h1', {}, h('span', { class: 'stroke' }, 'Scanner')), h('button', { onclick: settings }, 'Settings')),
    h('section', { class: 'drop' }, h('h2', {}, 'Drop pictures here'), h('p', {}, 'Papers, IDs, receipts or whiteboards. Any image type, as many as you like. Each one is cropped and cleaned for you.'),
      h('div', { class: 'row' }, S.isPhone ? [h('button', { class: 'main', onclick: () => scan() }, 'Scan with camera'), h('button', { onclick: () => choose(take) }, 'Choose pictures')]
        : [h('button', { class: 'main', onclick: () => choose(take) }, 'Choose pictures'), h('button', { onclick: () => scan() }, 'Use the camera')])),
    docs.size ? [h('div', { class: 'sec' }, h('h2', {}, 'Your scans'), docs.size > 3 && box), list] : [],
    h('p', { class: 'privacy' }, h('mark', {}, 'This page does not collect any personal data.'), ' Your pictures ', h('b', {}, 'stay on this device'), ' and are ', h('b', {}, 'never uploaded'), '. Export the scans you want to keep. ', offline),
    h('p', { class: 'privacy' }, h('span', { lang: 'vi' }, h('mark', {}, 'Trang này không thu thập bất kỳ dữ liệu cá nhân nào.'), ' Ảnh và bản scan ', h('b', {}, 'chỉ nằm trên thiết bị của bạn'), '. '), h('button', { class: 'link', onclick: terms }, 'Quyền riêng tư và điều khoản · Privacy and terms')),
    h('p', { class: 'credit' }, 'Made by ', h('a', { href: 'https://www.facebook.com/lkhoang.gnaohkl/', target: '_blank', rel: 'noopener' }, 'Hoàng Lê'), ' for English teachers and students. Free to use.')].flat().filter(Boolean));
  fill();
}
function docMenu(d) {
  menu(d.name, [
    ['Export or share', async () => { await S.loadDoc(d.id); exporter(d, d.pages); }],
    ['Rename', () => rename(d)],
    docs.size > 1 && ['Join with another scan', () => join(d)],
    ['Free up space', async () => { if (await ask('Delete the original photos?', 'Finished pages stay. You will not be able to undo crops or filters already applied.', 'Delete originals')) { await S.settled(d.pages); await db.dropOriginals(d.pages); toast('Original photos deleted'); } }],
    ['Delete', () => trash(d), 'danger'],
  ]);
}
const rename = async d => { const n = await askText('Rename', d.name); if (n) S.editDoc(d.id, x => { x.name = n; }); };
async function trash(d) {
  const finish = await S.removeDoc(d.id);
  let undone = false;
  toast(`Deleted ${d.name}`, 'Undo', () => { undone = true; finish(true); }, 7000);
  setTimeout(() => undone || finish(false), 7200);
}
function join(d) {
  menu('Add its pages to the end of', [...docs.values()].filter(x => x !== d).sort((a, b) => b.updated - a.updated).slice(0, 40).map(t => [t.name, lazy(async () => {
    await S.loadDoc(d.id); await S.loadDoc(t.id);
    await S.settled(d.pages);
    const ids = [...d.pages];
    for (const id of ids) { page(id).doc = t.id; await db.put('pages', page(id)); }
    await S.editDoc(t.id, x => x.pages.push(...ids));
    await S.removeDoc(d.id);
    toast(`Joined into ${t.name}`);
  })]));
}

/* document */
async function openDoc(id) {
  await S.loadDoc(id);
  current = id;
  const d = () => docs.get(id);
  let picked = null, cards = new Map();
  const grid = h('div', { class: 'grid' }), name = h('button', { title: 'Rename', onclick: () => rename(d()) }), sub = h('div', { class: 'sub' }), dock = h('div', { class: 'dock' }), meter = h('div', { class: 'meter', hidden: true }, h('i'));
  const el = h('main', { class: 'layer' }, h('header', { class: 'bar' }, h('button', { onclick: () => (picked ? pick(null) : close()) }, 'Back'), h('h1', {}, name), h('button', { class: 'main', onclick: () => exporter(d(), picked?.size ? d().pages.filter(p => picked.has(p)) : d().pages) }, 'Export')), sub, grid, dock);
  function pick(set) { picked = set; draw(); }
  function drawBars() {
    const n = d().pages.length, wait = d().pages.filter(p => page(p)?.status === 'wait').length, unsure = d().pages.filter(p => page(p)?.check && page(p).status === 'ready'), soft = d().pages.filter(p => page(p)?.blur && page(p).status === 'ready').length;
    name.textContent = d().name;
    meter.hidden = !wait; meter.firstChild.style.width = `${100 * (n - wait) / Math.max(1, n)}%`;
    sub.replaceChildren(...[h('span', { class: 'lab grow', role: 'status' }, picked ? `${picked.size} selected` : wait ? `Working on ${wait} of ${plural(n, 'page')}` : `${plural(n, 'page')}${soft ? `. ${soft} ${soft === 1 ? 'looks' : 'look'} blurry.` : n > 1 ? '. Hold and drag to reorder.' : ''}`),
      n > 0 && (picked ? h('button', { onclick: () => pick(picked.size === n ? new Set() : new Set(d().pages)) }, picked.size === n ? 'Select none' : 'Select all') : null),
      n > 0 && h('button', { onclick: () => pick(picked ? null : new Set()) }, picked ? 'Done' : 'Select'),
      unsure.length > 0 && !picked && !wait && h('button', { class: 'main', onclick: () => review(unsure) }, `Check ${plural(unsure.length, 'crop')}`), meter].filter(Boolean));
    const off = !picked?.size;
    dock.replaceChildren(...(picked ? [
      h('button', { disabled: off, onclick: lazy(() => Promise.all([...picked].map(p => S.turn(page(p))))) }, 'Rotate'),
      h('button', { disabled: off, onclick: () => filterAll([...picked]) }, 'Filter'),
      h('button', { disabled: off, onclick: () => moveTo() }, 'Move'),
      h('button', { disabled: picked.size < 2 || picked.size > 8, onclick: combine }, 'Put on one page'),
      h('button', { disabled: off, class: 'danger', onclick: () => { const ids = [...picked]; pick(null); drop(d(), ids); } }, 'Delete'),
    ] : [h('button', { class: S.isPhone ? 'main' : '', onclick: () => scan(id) }, 'Camera'), h('button', { class: S.isPhone ? '' : 'main', onclick: () => choose(take) }, 'Add pictures')]));
  }
  function paint(c, p) {
    c.className = `card ${p.status === 'ready' ? '' : p.status}`;
    c.firstChild.dataset.err = p.err || '';
    const f = c.querySelector('.flag'), need = p.status !== 'ready' ? '' : p.blur ? 'Blurry' : p.check ? 'Check' : '';
    if (need && !f) c.append(h('span', { class: 'flag' }, need)); else if (need) f.textContent = need; else f?.remove();
    if (p.status === 'ready' && c.firstChild.dataset.seen && c.dataset.v !== `${p.v}|${p.w}`) show(c.firstChild);
    c.dataset.v = p.status === 'ready' ? `${p.v}|${p.w}` : '';
    if (p.status !== 'ready') hide(c.firstChild);
  }
  function draw() {
    if (!d()) return;
    const old = cards; cards = new Map();
    const list = d().pages.map((pid, i) => {
      const p = page(pid);
      let c = old.get(pid);
      if (!c) { c = h('button', { class: 'card' }, picture(pid), h('span', { class: 'num' })); c.dataset.page = pid; }
      old.delete(pid); cards.set(pid, c);
      c.children[1].textContent = i + 1;
      c.setAttribute('aria-label', `Page ${i + 1}`);
      if (picked) c.setAttribute('aria-pressed', picked.has(pid)); else c.removeAttribute('aria-pressed');
      if (p) paint(c, p);
      return c;
    });
    for (const c of old.values()) { eye.unobserve(c.firstChild); hide(c.firstChild); c.remove(); }
    list.forEach((c, i) => { if (grid.children[i] !== c) grid.insertBefore(c, grid.children[i] || null); });
    grid.querySelector('.empty')?.remove();
    if (!list.length) grid.append(h('p', { class: 'empty', style: 'grid-column:1/-1' }, 'No pages yet. Drop pictures here, or use the buttons below.'));
    drawBars();
  }
  async function moveTo() {
    const v = parseInt(await askText(`Move ${plural(picked.size, 'page')} so the first one becomes page number`, '1', 'Move'), 10);
    if (!v) return;
    const set = picked;
    pick(null);
    S.editDoc(id, x => { const m = x.pages.filter(p => set.has(p)), r = x.pages.filter(p => !set.has(p)); r.splice(Math.min(r.length, Math.max(0, v - 1)), 0, ...m); x.pages = r; });
  }
  const combine = lazy(async () => {
    const ids = d().pages.filter(p => picked.has(p));
    pick(null);
    await S.settled(ids);
    const o = await S.back.run('combine', { blobs: await Promise.all(ids.map(p => db.blob(p, 'p'))) });
    await S.addReady(id, d().pages.indexOf(ids.at(-1)) + 1, o);
    toast('Added a new page with your selection');
  });

  /* tap to open, hold (or drag with a mouse) to reorder */
  let held = null, press = null;
  const cardAt = (x, y) => document.elementsFromPoint(x, y).find(n => n.classList?.contains('card') && n !== held?.c);
  grid.addEventListener('pointerdown', e => {
    const c = e.target.closest('.card');
    if (!c || picked || e.button || d().pages.length < 2) return;
    press = { c, x: e.clientX, y: e.clientY, id: e.pointerId, mouse: e.pointerType === 'mouse', t: 0 };
    if (!press.mouse) press.t = setTimeout(() => press && lift(press.x, press.y), 380);
  });
  function lift(x, y) {
    const c = press.c, g = h('div', { class: 'ghost' });
    g.style.backgroundImage = c.firstChild.style.backgroundImage;
    document.body.append(g);
    held = { c, g, x, y, id: press.id }; c.classList.add('held'); navigator.vibrate?.(15);
    follow(x, y); scroll();
  }
  function follow(x, y) {
    Object.assign(held, { x, y });
    held.g.style.left = x + 'px'; held.g.style.top = y + 'px';
    const t = cardAt(x, y);
    if (t) { const r = t.getBoundingClientRect(), after = x > r.left + r.width / 2, ref = after ? t.nextSibling : t; if (ref !== held.c && held.c.nextSibling !== ref) grid.insertBefore(held.c, ref); }
  }
  function scroll() { // keeps moving through long batches while a page is held near the edge
    if (!held) return;
    const b = 110, v = held.y < b ? held.y - b : held.y > innerHeight - b ? held.y - innerHeight + b : 0;
    if (v) { el.scrollTop += v / 6; follow(held.x, held.y); }
    requestAnimationFrame(scroll);
  }
  const move = e => {
    if (held && e.pointerId === held.id) return follow(e.clientX, e.clientY);
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { if (press.mouse) lift(e.clientX, e.clientY); else { clearTimeout(press.t); press = null; } }
  };
  let moved = 0;
  const end = () => {
    clearTimeout(press?.t); press = null;
    if (!held) return;
    const order = [...grid.children].map(c => c.dataset.page);
    held.g.remove(); held.c.classList.remove('held'); held = null; moved = Date.now();
    S.editDoc(id, x => { const s = new Set(x.pages); x.pages = [...order.filter(p => s.has(p)), ...x.pages.filter(p => !order.includes(p))]; });
  };
  grid.addEventListener('touchmove', e => held && e.preventDefault(), { passive: false });
  grid.addEventListener('contextmenu', e => e.target.closest('.card') && e.preventDefault());
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  grid.addEventListener('click', e => {
    const c = e.target.closest('.card');
    if (!c || Date.now() - moved < 350) return;
    const pid = c.dataset.page;
    if (picked) { picked.has(pid) ? picked.delete(pid) : picked.add(pid); c.setAttribute('aria-pressed', picked.has(pid)); return drawBars(); }
    openPage(id, pid);
  });

  let queued = false;
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (docs.has(id)) drawBars(); }); } };
  const onDoc = e => { if (e.detail === id && !held) draw(); };
  const onPage = e => { const c = cards.get(e.detail); if (c) { paint(c, page(e.detail)); soon(); } };
  bus.addEventListener('doc', onDoc); bus.addEventListener('page', onPage);
  open(el, { onclose() {
    bus.removeEventListener('doc', onDoc); bus.removeEventListener('page', onPage);
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    unwatch(el); current = null; texts.clear();
    if (d() && !d().pages.length) S.removeDoc(id).then(f => f(false));
    drawHome();
  } });
  draw();
}
// Walks through the crops the scanner was not sure about, one after another.
async function review(ids) {
  for (const [i, id] of ids.entries()) {
    const p = page(id);
    if (!p?.check) continue;
    const go = await cropPage(p, ids.length > 1 ? `Check ${i + 1} of ${ids.length}` : 'Check the crop');
    if (!go) return;
  }
}
async function cropPage(p, title) {
  await S.settled([p.id]);
  await S.ensureOriginal(p);
  const was = { kind: p.kind, quad: p.quad }, blob = await db.blob(p.id, 'o');
  const r = await new Promise(ok => openCrop({ blob, quad: p.quad || p.maybe, kind: p.kind, title, done: ok }));
  if (!r) return false;
  const next = { quad: r.quad, kind: r.kind, check: false, maybe: null };
  if (r.kind !== was.kind && prefs.filter === 'smart') next.filter = FILTER_FOR[r.kind];
  if (JSON.stringify([r.quad, r.kind]) !== JSON.stringify([was.quad, was.kind])) S.reprocess(p, next);
  else { Object.assign(p, next); await db.savePage(p); bus.dispatchEvent(new CustomEvent('page', { detail: p.id })); }
  return true;
}
async function drop(d, ids) {
  const was = [...d.pages], set = new Set(ids);
  await S.editDoc(d.id, x => { x.pages = x.pages.filter(p => !set.has(p)); });
  let undone = false;
  toast(`Deleted ${plural(ids.length, 'page')}`, 'Undo', async () => { undone = true; await S.reviveDoc(d); S.editDoc(d.id, x => { const now = new Set(x.pages); x.pages = [...was.filter(p => now.has(p) || set.has(p)), ...x.pages.filter(p => !was.includes(p))]; }); }, 7000);
  setTimeout(() => { if (!undone) { ids.forEach(p => pages.delete(p)); db.dropPages(ids); } }, 7200);
}
function filterAll(ids) {
  menu(`Filter for ${plural(ids.length, 'page')}`, FILTERS.map(([f, n]) => [n, lazy(async () => {
    for (const id of ids) { const p = page(id); if (p.status === 'wait' && !p.w) { p.filter = f; p.chosen = true; continue; } await S.ensureOriginal(p); S.reprocess(p, { filter: f }, true); }
  })]));
}

/* one page */
function openPage(docId, pid) {
  let url = null, panel = null, live = 0, draft = null;
  const d = () => docs.get(docId), p = () => page(pid), at = () => d().pages.indexOf(pid);
  const img = h('img', { alt: 'Page', draggable: false, hidden: true }), oops = h('div', { class: 'oops', hidden: true }), stage = h('div', { class: 'stage' }, img, oops), title = h('h1'), extra = h('div'), foot = h('nav', { class: 'foot six', 'aria-label': 'Page tools' });
  const el = h('div', { class: 'tool pageview' }, h('header', { class: 'bar' }, h('button', { onclick: () => close() }, 'Back'), title,
    h('button', { class: 'quiet', 'aria-label': 'Previous page', onclick: () => go(-1) }, arrow('M15 5l-7 7 7 7')), h('button', { class: 'quiet', 'aria-label': 'Next page', onclick: () => go(1) }, arrow('M9 5l7 7-7 7'))), stage, extra, foot);
  const setImg = b => { if (!b) return; const u = URL.createObjectURL(b); img.src = u; if (url) URL.revokeObjectURL(url); url = u; };
  async function draw() {
    const i = at();
    if (i < 0) return;
    title.textContent = `Page ${i + 1} of ${d().pages.length}`;
    const me = pid, x = p(), bad = x.status === 'error';
    stage.dataset.state = x.status;
    warn();
    oops.hidden = !bad;
    if (bad) oops.replaceChildren(h('b', {}, 'This page could not be read'), h('p', {}, x.err || ''), h('div', { class: 'row' },
      x.w > 0 && h('button', { class: 'main', onclick: lazy(async () => { await S.ensureOriginal(x); S.reprocess(x, {}, true); }) }, 'Try again'),
      h('button', { onclick: replace }, 'Replace from files'), h('button', { class: 'danger', onclick: lazy(bin) }, 'Delete')));
    const b = bad ? null : await db.blob(me, 'p');
    if (me !== pid || draft) return;
    if (b) setImg(b); else if (url) { URL.revokeObjectURL(url); url = null; img.removeAttribute('src'); }
    img.hidden = !b;
  }
  async function commit() { if (draft) { const c = draft; draft = null; const x = p(); if (['filter', 'brightness', 'contrast'].some(k => c[k] !== x[k])) await S.reprocess(x, c, true); } }
  async function go(n) { const i = at() + n; if (i < 0 || i >= d().pages.length) return; await commit(); pid = d().pages[i]; stage.classList.remove('zoom'); shut(); draw(); }
  function shut() { panel = null; warn(); buttons(); }
  const replace = () => { const x = p(); choose(lazy(f => S.replacePage(x, f[0]))); };
  const retake = () => { const x = p(); openCamera({ single: true, onshot: lazy((b, q, kept) => S.replacePage(x, b, q, kept)) }); };
  function warn() {
    if (panel) return;
    const x = p();
    extra.replaceChildren(...(x?.blur && x.status === 'ready' ? [h('div', { class: 'warn' }, h('span', { class: 'grow' }, 'This page looks blurry.'),
      h('button', { onclick: lazy(async () => { x.blur = false; await db.savePage(x); bus.dispatchEvent(new CustomEvent('page', { detail: x.id })); }) }, 'Keep'), h('button', { class: 'main', onclick: retake }, 'Retake'))] : []));
  }
  function buttons() {
    const b = (t, fn, cls) => h('button', { class: cls, 'aria-pressed': panel === t ? 'true' : null, onclick: lazy(fn) }, t);
    foot.replaceChildren(b('Crop', crop), b('Filter', filter), b('Rotate', async () => { await commit(); shut(); if (p().status === 'error' && !p().w) throw new Error(p().err); S.turn(p()); }), b('Delete', bin), b('More', more));
  }
  const ready = async () => { await commit(); shut(); await S.settled([pid]); if (p().status === 'error') throw new Error(p().err); await S.ensureOriginal(p()); };
  async function crop() { await ready(); await cropPage(p(), 'Crop'); }
  async function mark() {
    await ready();
    const x = p(), b = await S.front.run('preview', { blob: await db.blob(pid, 'o'), spec: S.spec(x), key: S.srcKey(x) + 'L', side: 2000, noMarks: true });
    openMarkup(b, x.marks, m => S.reprocess(x, { marks: m }));
  }
  async function filter() {
    if (panel === 'Filter') { await commit(); return shut(); }
    await ready();
    panel = 'Filter'; buttons();
    const x = p(), blob = await db.blob(pid, 'o'), key = S.srcKey(x);
    draft = { filter: x.filter, brightness: x.brightness, contrast: x.contrast };
    const look = async () => { const n = ++live, me = pid, b = await S.front.run('preview', { blob, spec: { ...S.spec(x), ...draft }, key }); if (n === live && me === pid && panel === 'Filter') setImg(b); };
    let pend = false;
    const soon = () => { if (!pend) { pend = true; setTimeout(() => { pend = false; if (draft) look(); }, 90); } };
    const slide = (k, n) => { const i = h('input', { type: 'range', min: -100, max: 100, value: x[k], oninput: () => { draft[k] = +i.value; soon(); } }); return h('label', {}, h('span', {}, n), i); };
    const chips = h('div', { class: 'foot chips' });
    extra.replaceChildren(chips, h('div', { class: 'sliders' }, slide('brightness', 'Brightness'), slide('contrast', 'Contrast')),
      h('div', { class: 'foot' }, h('button', { onclick: lazy(async () => { const f = { ...draft }; await commit(); shut(); for (const id of d().pages) if (id !== pid) { const y = page(id); await S.ensureOriginal(y); S.reprocess(y, f, true); } toast('Applied to every page'); }) }, 'Use on all pages'), h('button', { class: 'main', onclick: async () => { await commit(); shut(); } }, 'Done')));
    const draws = pics => chips.replaceChildren(...FILTERS.map(([f, n]) => { const s = h('span', { class: 'pic' }); if (pics) { const u = URL.createObjectURL(pics[f]); s.style.backgroundImage = `url(${u})`; } return h('button', { class: 'chip', 'aria-pressed': draft?.filter === f, onclick: e => { draft.filter = f; [...chips.children].forEach(c => c.setAttribute('aria-pressed', c === e.currentTarget)); look(); } }, s, n); }));
    draws();
    chips.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); // on a phone the current look can be off to the side
    const pics = await S.front.run('chips', { blob, spec: S.spec(x), key });
    if (panel === 'Filter' && draft) { const at = chips.scrollLeft; draws(pics); chips.scrollLeft = at; }
  }
  async function text() {
    await commit(); shut(); await S.settled([pid]);
    const x = p(), t = toast('Reading the text. The first time takes longer.', null, null, 120000);
    let r;
    try { r = await (await import('./ocr.js')).read(x); } catch { throw new Error(navigator.onLine ? 'The text could not be read' : 'Reading text needs to be used once online first'); } finally { t.remove(); }
    open(h('div', { class: 'sheet' }, h('h2', {}, 'Text on this page'), h('div', { class: 'out', tabIndex: 0 }, r.text || 'No text was found on this page.'),
      h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Close'), r.text && h('button', { class: 'main', onclick: async () => { try { await navigator.clipboard.writeText(r.text); toast('Copied'); } catch { toast('Copying was blocked. Select the text and copy it yourself.'); } } }, 'Copy'))), { sheet: true });
  }
  async function bin() {
    await commit(); shut();
    const i = at(), id = pid;
    if (d().pages.length === 1) { await close(); return drop(d(), [id]); }
    pid = d().pages[i + 1] || d().pages[i - 1];
    await drop(d(), [id]); draw();
  }
  async function more() {
    await commit(); shut();
    menu(`Page ${at() + 1}`, [
      ['Sign, write or black out', lazy(mark)],
      ['Copy the text', lazy(text)],
      ['Export this page', () => exporter(d(), [pid])],
      ['Retake with camera', retake],
      ['Replace from files', replace],
      ['Make a copy', lazy(() => S.copyPage(p(), docId, at() + 1))],
    ]);
  }
  /* swipe, keys, double tap */
  let sx = null, sy, many = false;
  stage.addEventListener('touchstart', e => { many = e.touches.length > 1; sx = many ? null : e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', e => { if (sx === null || stage.classList.contains('zoom') || (visualViewport?.scale || 1) > 1.05) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1); });
  img.addEventListener('dblclick', e => { const r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height; if (stage.classList.toggle('zoom')) { stage.scrollLeft = fx * img.offsetWidth - stage.clientWidth / 2; stage.scrollTop = fy * img.offsetHeight - stage.clientHeight / 2; } });
  const keys = e => { if (!isTop(host) || /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
  addEventListener('keydown', keys);
  const onPage = e => { if (e.detail === pid) draw(); }, onDoc = e => { if (e.detail === docId && at() >= 0) draw(); };
  bus.addEventListener('page', onPage); bus.addEventListener('doc', onDoc);
  const host = open(el, { onclose() { commit(); removeEventListener('keydown', keys); bus.removeEventListener('page', onPage); bus.removeEventListener('doc', onDoc); if (url) URL.revokeObjectURL(url); } });
  buttons(); draw();
}

/* export */
const QUALITY = { high: {}, medium: { side: 1754, q: 0.72 }, small: { side: 1240, q: 0.55 } };
function exporter(d, ids) {
  ids = [...ids];
  if (!ids.length) return toast('There are no pages to export');
  const o = { format: 'pdf', size: prefs.size, quality: prefs.quality, searchable: prefs.searchable, split: 0 };
  const name = h('input', { class: 'field', value: d.name, 'aria-label': 'File name' });
  const pdfOnly = h('div', { style: 'display:grid;gap:14px' },
    seg('Page size', [['fit', 'Same as scan'], ['a4', 'A4'], ['letter', 'Letter']], o.size, v => { o.size = v; setPref('size', v); }),
    check('Searchable text', 'Lets you search and copy the words. Adds a few seconds a page.', o.searchable, v => { o.searchable = v; setPref('searchable', v); }),
    ids.length > 20 && h('label', { class: 'opt' }, h('span', { class: 'lab' }, 'Split into files of'), h('select', { class: 'field', onchange: e => { o.split = +e.target.value; } }, [[0, 'Do not split'], [10, '10 pages'], [20, '20 pages'], [50, '50 pages'], [100, '100 pages']].filter(x => x[0] < ids.length).map(([v, t]) => h('option', { value: v }, t)))));
  const more = h('details', {}, h('summary', {}, 'More options'), h('div', {}, seg('Quality', [['high', 'Best'], ['medium', 'Medium'], ['small', 'Smallest file']], o.quality, v => { o.quality = v; setPref('quality', v); }), pdfOnly));
  const body = h('div', { class: 'sheet' }, h('h2', {}, `Export ${plural(ids.length, 'page')}`), h('label', { class: 'opt' }, h('span', { class: 'lab' }, 'Name'), name),
    seg('Save as', [['pdf', 'PDF'], ['jpg', 'Pictures'], ['txt', 'Text']], 'pdf', v => { o.format = v === 'jpg' && !S.isPhone && ids.length > 5 ? 'zip' : v; pdfOnly.hidden = v !== 'pdf'; more.hidden = v === 'txt'; }),
    more, h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Cancel'), h('button', { class: 'main', onclick: () => go() }, 'Create')));
  let gone = false, w = null, making = false, unsaved = false;
  open(body, { sheet: true, onclose: () => { gone = true; w?.terminate(); }, guard: () => (making ? ['Stop creating the file?', 'It is not finished yet.', 'Stop'] : unsaved && ['Close without saving?', 'The file has not been saved or shared yet.', 'Close']) });
  async function go() {
    const title = (name.value.trim() || d.name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'Scan';
    const bar = h('i', { style: 'width:0' }), what = h('p', { role: 'status' }, 'Finishing pages');
    body.replaceChildren(h('h2', {}, 'Creating your file'), what, h('div', { class: 'meter' }, bar), h('div', { class: 'row end' }, h('button', { onclick: () => close(true) }, 'Cancel')));
    making = true;
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      await S.settled(ids);
      const bad = ids.filter(i => page(i).status === 'error');
      ids = ids.filter(i => !bad.includes(i));
      if (bad.length) toast(`Left out ${plural(bad.length, 'page')} that could not be read`);
      if (!ids.length) throw new Error('There are no finished pages to export');
      if (o.format === 'txt' || (o.format === 'pdf' && o.searchable)) {
        const R = await import('./ocr.js');
        for (let i = 0; i < ids.length; i++) {
          if (gone) return;
          what.textContent = `Reading text on page ${i + 1} of ${ids.length}`; bar.style.width = `${100 * i / ids.length}%`;
          await R.read(page(ids[i])).catch(e => { console.error(e); throw new Error(navigator.onLine ? 'The text could not be read' : 'Reading text needs to be used once online first'); });
        }
        await R.stop();
      }
      if (gone) return;
      let files;
      if (o.format === 'txt') { const t = ids.map((i, k) => (ids.length > 1 ? `Page ${k + 1}\n\n` : '') + page(i).ocr.text).join('\n\n\n'), b = new Blob(['\ufeff' + t], { type: 'text/plain' }); files = [{ name: `${title}.txt`, type: 'text/plain', blob: b, size: b.size }]; }
      else {
        what.textContent = 'Building the file';
        files = await new Promise((ok, no) => {
          w = new Worker(new URL('./export.worker.js', import.meta.url), { type: 'module' });
          w.onmessage = ({ data: m }) => { if (m.progress) bar.style.width = `${m.progress * 100}%`; else if (m.files) ok(m.files); else no(new Error(m.err)); };
          w.onerror = () => no(new Error('The file could not be built'));
          w.postMessage({ ids, o: { ...o, title, quality: QUALITY[o.quality] } });
        });
        w.terminate(); w = null;
      }
      const ready = [];
      for (const f of files) {
        let b = f.blob;
        if (f.opfs) b = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('exports')).getFileHandle(f.opfs)).getFile();
        ready.push(new File([b], f.name, { type: f.type }));
      }
      making = false;
      if (!gone) finished(ready);
    } catch (e) {
      console.error(e); making = false;
      if (!gone) body.replaceChildren(h('h2', {}, 'That did not work'), h('p', {}, e.message), h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Close')));
    } finally { lock?.release?.(); }
  }
  function finished(files) {
    const total = files.reduce((s, f) => s + f.size, 0);
    unsaved = true;
    const save = async () => { unsaved = false; for (const f of files) { const u = URL.createObjectURL(f), a = h('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 120000); if (files.length > 1) await new Promise(r => setTimeout(r, 350)); } };
    const share = navigator.canShare?.({ files }) && lazy(async () => { try { await navigator.share({ files }); unsaved = false; } catch (e) { if (e.name !== 'AbortError') { toast('Sharing was refused, so the file is being saved instead'); save(); } } });
    body.replaceChildren(...[h('h2', {}, files.length > 1 ? 'Your files are ready' : 'Your file is ready'), h('p', {}, `${files.length > 1 ? plural(files.length, 'file') : files[0].name}, ${size(total)}`),
      share && S.isPhone && h('p', { class: 'note' }, 'Share opens your phone\'s list of apps, such as OneDrive, Files, Drive, Zalo or Mail.'),
      h('div', { class: 'row end' }, h('button', { onclick: () => close(true) }, 'Close'), h('button', { class: share && S.isPhone ? '' : 'main', onclick: save }, 'Save'), share && h('button', { class: S.isPhone ? 'main' : '', onclick: share }, 'Share'))].filter(Boolean));
  }
}

/* settings */
async function settings() {
  const e = await navigator.storage?.estimate?.() || {}, n = [...docs.values()].reduce((s, d) => s + d.pages.length, 0);
  open(h('div', { class: 'sheet' }, h('h2', {}, 'Settings'),
    h('label', { class: 'opt' }, h('span', { class: 'lab' }, 'Look of new pages'), h('select', { class: 'field', onchange: x => setPref('filter', x.target.value) }, [['smart', 'Automatic'], ...FILTERS].map(([v, t]) => h('option', { value: v, selected: v === prefs.filter }, t)))),
    check('Crop pictures automatically', 'Finds the page and straightens it when you add a picture.', prefs.crop, v => setPref('crop', v)),
    seg('Language of the text', [['eng+vie', 'Both'], ['eng', 'English'], ['vie', 'Vietnamese']], prefs.langs, v => setPref('langs', v)),
    h('p', { class: 'note' }, `${plural(docs.size, 'scan')} with ${plural(n, 'page')}, using ${size(e.usage || 0)}${e.quota ? ` of about ${size(e.quota)} available` : ''}. `, h('a', { href: 'licences.txt', target: '_blank' }, 'Open source licences'), '. ', h('button', { class: 'link', onclick: terms }, 'Privacy and terms · Quyền riêng tư và điều khoản')),
    install && h('button', { onclick: async () => { install.prompt(); await install.userChoice; install = null; } }, 'Install as an app'),
    !install && /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone && h('p', { class: 'note' }, 'To add an icon: open the Share menu in Safari, then choose Add to Home Screen. Scans made in Safari and in the Home Screen app are kept separately.'),
    h('div', { class: 'row end' }, h('button', { class: 'main', onclick: () => close() }, 'Done'))), { sheet: true });
}
let install = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; });

/* start */
bus.addEventListener('doc', () => { if (!current) drawHome(); });
bus.addEventListener('full', () => toast('This device is out of space. Export and delete some scans, then try again.', null, null, 12000));
open(home);
if (!window.OffscreenCanvas || !window.indexedDB || !window.CompressionStream) home.append(h('p', { class: 'empty' }, 'This browser is too old for the scanner. Please update it (iPhone needs iOS 16.4 or later).'));
else { let take = false; try { take = !!sessionStorage.getItem('take'); sessionStorage.removeItem('take'); } catch {} begin(take); }
async function begin(steal) {
  const lost = () => document.body.replaceChildren(h('main', { class: 'view home' }, h('h1', {}, 'Scanner is open in another tab'), h('p', {}, 'Your scans are safe. Use the scanner in one tab at a time.'), h('button', { class: 'main', onclick: () => { try { sessionStorage.setItem('take', 1); } catch {} location.reload(); } }, 'Use it here')));
  if (!await S.claim(steal, lost)) {
    const again = h('p', { class: 'empty' }, 'The scanner is already open in another tab. ', h('button', { class: 'main', onclick: () => { again.remove(); begin(true); } }, 'Use it here'));
    return home.append(again);
  }
  try {
    await S.boot();
    drawHome(); S.front.run('ready');
    if (docs.size) setTimeout(() => S.busy() || stock(), 8000);
    if (new URLSearchParams(location.search).has('camera')) scan();
  } catch (e) { console.error(e); home.append(h('p', { class: 'empty' }, 'Scans cannot be stored here. If this is a private window, use a normal one.')); }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => r.active.postMessage('stock')).catch(() => {});
// A new version was just fetched: show it straight away, unless someone is in the middle of something.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!current && !S.busy() && !document.querySelector('.layer,.tool,.camera,.veil')) location.reload(); });
