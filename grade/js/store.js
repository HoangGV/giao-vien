/* Lưu trữ. Trong Claude: kho riêng của từng người (chỉ người đó đọc được). Ở nơi khác: IndexedDB trên máy (Dexie).
   Ảnh bài làm và khoá AI luôn chỉ nằm trên máy này. */
(function (root) {
  'use strict';
  const D = root.Dexie ? new root.Dexie('chambai') : null;
  if (D) D.version(1).stores({ classes: 'id', exams: 'id', papers: 'id,ex', photos: 'id', local: 'id', settings: 'id' });
  const mem = { photos: {}, local: {} };
  let shared = null, who = null, remote = null, mode = 'local', onError = () => {};
  const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), ms))]);

  async function init(errCb) {
    onError = errCb || onError;
    if (root.claude && root.claude.use) {
      try {
        const [db, user] = await withTimeout(Promise.all([root.claude.use('db'), root.claude.use('user')]), 15000) || [];
        shared = db || null; who = user || null;
        const id = user && await withTimeout(user.id(), 8000);
        // người chỉ được xem không ghi được vào kho của trang: lưu lớp, đề, điểm ngay trên máy họ
        const ghi = id && user.can ? await withTimeout(user.can('data.write').catch(() => null), 8000) : null;
        if (db && id && ghi !== false) { remote = (kind) => db.collection(`data/users/${id}/lists/${kind}`); mode = 'claude'; }
      } catch (e) { /* dùng bộ nhớ máy */ }
    }
    return mode;
  }
  const parse = (d) => { try { return JSON.parse(d.j); } catch (e) { return null; } };
  async function load(kind, ex) {
    if (remote) {
      let q = remote(kind); if (ex) q = q.where('ex', '==', ex);
      const s = await q.get(); return s.docs.map((d) => parse(d.data())).filter(Boolean);
    }
    if (!D) return [];
    const t = D.table(kind); const r = ex ? await t.where('ex').equals(ex).toArray() : await t.toArray();
    return r.map(parse).filter(Boolean);
  }
  // mỗi tài liệu chỉ một lượt ghi tại một thời điểm; ghi dồn thì lấy bản mới nhất
  const jobs = {};
  function put(kind, obj) {
    const k = kind + '/' + obj.id, rec = { id: obj.id, j: JSON.stringify(obj) }; if (obj.examId) rec.ex = obj.examId;
    const job = jobs[k] || (jobs[k] = { run: null, next: null });
    job.next = rec; if (!job.run) job.run = pump(kind, k, job);
    return job.run;
  }
  async function pump(kind, k, job) {
    while (job.next) {
      const r = job.next; job.next = null;
      try { if (r.del) { remote ? await remote(kind).doc(r.id).delete() : D && await D.table(kind).delete(r.id); } else if (remote) { const b = { j: r.j }; if (r.ex) b.ex = r.ex; await remote(kind).doc(r.id).set(b); } else if (D) await D.table(kind).put(r); }
      catch (e) { onError(e); }
    }
    job.run = null; delete jobs[k];
  }
  function del(kind, id) { const k = kind + '/' + id, job = jobs[k] || (jobs[k] = { run: null, next: null }); job.next = { id, del: true }; if (!job.run) job.run = pump(kind, k, job); return job.run; }

  const photo = {
    async put(id, blob) { mem.photos[id] = blob; try { if (D) { await D.photos.put({ id, blob }); delete mem.photos[id]; } } catch (e) { /* giữ trong bộ nhớ tạm */ } },
    async get(id) { if (mem.photos[id]) return mem.photos[id]; try { const r = D && await D.photos.get(id); return r ? r.blob : null; } catch (e) { return null; } },
    async del(id) { delete mem.photos[id]; try { if (D) await D.photos.delete(id); } catch (e) { /* bỏ qua */ } },
  };
  const local = {
    async get(id) { try { const r = D && await D.local.get(id); return r ? r.v : mem.local[id]; } catch (e) { return mem.local[id]; } },
    async put(id, v) { mem.local[id] = v; try { if (D) await D.local.put({ id, v }); } catch (e) { /* bỏ qua */ } },
  };
  /* Góp ý: lưu vào kho chung, chỉ tác giả đọc trong app.
     Trong Claude: kho của trang. Bản phát hành rộng: Google Trang tính của tác giả (kho_gop_y). */
  const kho = () => (root.TAC_GIA && root.TAC_GIA.kho_gop_y) || '';
  async function goi(body) {
    let r; try { r = await (await fetch(kho(), { method: 'POST', body: JSON.stringify(body) })).json(); } catch (e) { throw { vi: 'Chưa lưu được, kiểm tra mạng rồi thử lại.' }; }
    if (!r || !r.ok) throw { vi: (r && r.loi) || 'Chưa lưu được, thử lại sau.' }; return r;
  }
  const gopy = {
    kieu: () => (root.claude && root.claude.use ? (shared ? 'trang' : '') : kho() ? 'kho' : ''),
    laTacGia: async () => { try { return !!(who && await who.isOwner()); } catch (e) { return false; } },
    async gui(nd) {
      if (gopy.kieu() === 'kho') return goi({ viec: 'gui', nd });
      if (gopy.kieu() !== 'trang') throw { vi: 'Bản app này chưa nối với kho góp ý.' };
      // mỗi người một ngăn gopy/<mã người dùng>, để quy tắc kho giấu được góp ý của người khác
      try {
        const d = shared.collection('gopy').doc(await who.id()), cu = await d.get();
        if (!cu.exists && cu.metadata && cu.metadata.fromCache) throw 0;
        const ds = (cu.exists && cu.data().ds) || [];
        await d.set({ ds: [...ds, { nd, at: Date.now() }].slice(-100) });
      } catch (e) { throw { vi: 'Chưa lưu được góp ý ở nơi đang mở app. Nội dung vẫn còn trong ô.' }; }
    },
    async doc(ma) {
      if (gopy.kieu() === 'kho') return (await goi({ viec: 'doc', ma })).ds;
      const s = await shared.collection('gopy').get(); return s.docs.flatMap((d) => d.data().ds || []).filter((x) => x && x.nd).map((x) => ({ nd: String(x.nd), at: +x.at })).sort((x, y) => y.at - x.at);
    },
  };
  root.Store = { gopy, init, load, put, del, photo, local, mode: () => mode };
})(self);
