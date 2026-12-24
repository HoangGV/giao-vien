// Everything lives in this browser's IndexedDB. Pictures sit in their own store so that
// listing a 500-page document never loads a single image.
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('scanner-t3', 1);
  r.onupgradeneeded = () => {
    const d = r.result;
    d.createObjectStore('docs', { keyPath: 'id' });
    d.createObjectStore('pages', { keyPath: 'id' }).createIndex('doc', 'doc');
    d.createObjectStore('blobs');
    d.createObjectStore('kv');
  };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; ok(r.result); };
  r.onerror = () => no(r.error);
});
const run = async (store, mode, fn) => {
  const d = await open();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode), out = fn(t);
    t.oncomplete = () => ok(out && 'result' in out ? out.result : out);
    t.onerror = t.onabort = () => no(t.error || new Error('Storage failed'));
  });
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const get = (s, k) => run(s, 'readonly', t => t.objectStore(s).get(k));
export const all = s => run(s, 'readonly', t => t.objectStore(s).getAll());
export const put = (s, v, k) => run(s, 'readwrite', t => { t.objectStore(s).put(v, k); });
export const del = (s, k) => run(s, 'readwrite', t => { t.objectStore(s).delete(k); });
export const pagesOf = doc => run('pages', 'readonly', t => t.objectStore('pages').index('doc').getAll(doc));
// kind: o = original photo, p = finished page, t = thumbnail
export const blob = (id, kind) => get('blobs', `${id}:${kind}`);
export const savePage = (page, blobs = {}) => run(['pages', 'blobs'], 'readwrite', t => {
  t.objectStore('pages').put(page);
  for (const k in blobs) if (blobs[k]) t.objectStore('blobs').put(blobs[k], `${page.id}:${k}`);
});
export const dropPages = ids => run(['pages', 'blobs'], 'readwrite', t => {
  for (const id of ids) {
    t.objectStore('pages').delete(id);
    for (const k of 'opt') t.objectStore('blobs').delete(`${id}:${k}`);
  }
});
export const dropOriginals = ids => run('blobs', 'readwrite', t => { for (const id of ids) t.objectStore('blobs').delete(`${id}:o`); });
