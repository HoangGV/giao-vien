/* Giao diện và luồng chấm bài. */
(function () {
  'use strict';
  const { html, render, useState, useEffect, useRef } = window.htmPreact;
  const C = window.Core, G = window.Sheet, fmt = C.fmt;
  const num = (s) => { const v = parseFloat(String(s).replace(',', '.')); return isFinite(v) ? v : 0; };

  // ---------------- trạng thái ------------------------------------------------
  const S = {
    ready: false, tab: 'cham', examId: '', classId: '', classes: [], exams: [], papers: {}, loadedEx: {},
    view: null, toast: null, work: null, fails: [], lastId: '', filter: 'all', scanner: 'idle', ai: 'none', zoom: null, busy: '', gy: '', draft: null, read: null, loose: null, xem: null, huong: false, anLuu: true, ask: null, lopMoi: null, chon: {},
    cfg: { school: '', teacher: '', full: 30, faint: 10, two: false, auto: true, step: 0.25, cung: 2 }, key: { provider: 'gemini', key: '', model: '' },
  };
  let draw = () => {};
  const up = (o) => { if (o) Object.assign(S, o); draw(); };
  const toast = (t, bad) => { up({ toast: { t, bad } }); clearTimeout(toast.h); toast.h = setTimeout(() => up({ toast: null }), bad ? 7000 : 3200); };
  const oops = (e) => { console.error(e); toast((e && e.vi) || 'Có lỗi, thử lại giúp tôi.', true); };
  const timers = {}, late = {};
  const save = (kind, obj, wait) => { clearTimeout(timers[obj.id]); const go = () => { delete late[obj.id]; return Store.put(kind, obj); }; if (wait) { late[obj.id] = go; timers[obj.id] = setTimeout(go, 500); } else go(); draw(); };
  const flush = () => Object.values(late).forEach((f) => f());
  window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  const cls = () => S.classes.find((c) => c.id === S.classId), exam = () => { const e = S.exams.find((x) => x.id === S.examId), c = cls(); return e && c && c.trial ? C.looseExam(e) : e; };
  const papersOf = (ex, cl) => (S.papers[ex] || []).filter((p) => p.classId === cl);
  const findPaper = (id) => Object.values(S.papers).flat().find((p) => p.id === id);
  const classOf = (p) => S.classes.find((c) => c.id === p.classId), examOf = (p) => { const e = S.exams.find((x) => x.id === p.examId); return e && p.loose ? C.looseExam(e) : e; };
  const remember = () => Store.local.put('ui', { examId: S.examId, classId: S.classId });
  async function openExam(id) {
    S.examId = id; remember(); draw();
    if (id && !S.loadedEx[id]) { S.loadedEx[id] = true; try { const ps = await Store.load('papers', id); ps.forEach((p) => { if (p.tl && p.tl.st === 'running') p.tl.st = 'pending'; }); const have = new Set((S.papers[id] || []).map((p) => p.id)); S.papers[id] = (S.papers[id] || []).concat(ps.filter((p) => !have.has(p.id))); } catch (e) { S.loadedEx[id] = false; oops({ vi: 'Chưa tải được bài đã chấm, kiểm tra mạng.' }); } }
    draw();
  }
  const go = (view) => { try { history.pushState({ v: 1 }, ''); } catch (e) { /* bỏ qua */ } up({ view }); window.scrollTo(0, 0); };
  const chuaLuu = () => { const t = S.view && S.view.t, c = S.lopMoi, d = S.draft; return t === 'class' && !S.view.id && c && (c.name.trim() || c.students.length) ? 'Lớp này chưa lưu.' : t === 'draft' && d && d.tay && coNoiDung(d.e) ? 'Khung điểm này chưa lưu.' : ''; };
  const boNhap = (t) => { if (t === 'class') S.lopMoi = null; else if (S.draft && S.draft.tay) { S.draft = null; Store.local.put('nhap', null); } };
  const back = () => {
    const w = chuaLuu(), t = S.view && S.view.t;
    if (w) { try { history.pushState({ v: 1 }, ''); } catch (e) { /* bỏ qua */ } return up({ ask: { t: w, sub: 'Quay lại bây giờ thì phần vừa nhập sẽ mất.', yes: 'Bỏ, không lưu', no: 'Nhập tiếp', on: () => { boNhap(t); up({ view: null }); } } }); }
    if (t === 'read') readNo++; if (t === 'xem') dongXem(); if (t === 'draft' || t === 'class') boNhap(t); up({ view: null, read: null });
  };
  // khung điểm tự nhập đã có gì đáng giữ chưa
  const coNoiDung = (e) => !!((e.name || '').trim() || C.maxAll(e, e.codes[0] && e.codes[0].code) > 0 || e.codes.some((k) => /[A-D]/.test(k.tn || '')) || Object.values(e.rubrics || {}).some((r) => r.length));
  const trongKhong = (e) => !(e.name || '').trim() && !(e.codes || []).some((k) => /[A-D]/.test(k.tn || '') || (k.ds || []).some((d) => /[ĐS]/.test(d))) && !Object.values(e.rubrics || {}).some((r) => r.length);
  window.addEventListener('popstate', () => { if (S.ask) up({ ask: null }); else if (S.huong) up({ huong: false }); else if (S.zoom) up({ zoom: null }); else if (S.view) back(); });

  // ---------------- bộ đọc phiếu (luồng riêng) ---------------------------------
  const scanner = (() => {
    let w = null, boot = null, n = 0; const wait = {};
    const add = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
    async function inline() { await add('vendor/opencv.js'); await add('js/omr.js'); while (!(window.cv && window.cv.Mat)) await new Promise((r) => setTimeout(r, 60)); w = null; }
    function start() {
      if (boot) return boot;
      up({ scanner: 'loading' });
      boot = new Promise((ok, no) => {
        let done = false; const fall = () => { if (done) return; done = true; inline().then(ok, no); };
        try {
          w = new Worker('js/worker.js');
          w.onerror = (e) => { if (!done) fall(); else Object.values(wait).forEach((p) => p.no(e)); };
          w.onmessage = (e) => { if (e.data.ready) { done = true; ok(); return; } const p = wait[e.data.id]; delete wait[e.data.id]; if (p) e.data.err ? p.no(new Error(e.data.err)) : p.ok(e.data.r); };
        } catch (e) { fall(); }
      }).then(() => up({ scanner: 'ready' }), (e) => { boot = null; up({ scanner: 'idle' }); throw { vi: 'Không nạp được bộ đọc phiếu, kiểm tra mạng rồi thử lại.' }; });
      return boot;
    }
    async function scan(image) {
      await start(); const th = { full: S.cfg.full / 100, faint: S.cfg.faint / 100 };
      if (!w) { await new Promise((r) => setTimeout(r, 30)); return window.OMR.scan(window.cv, image, th); }
      return new Promise((ok, no) => { const id = ++n; wait[id] = { ok, no }; w.postMessage({ id, image, th }, [image.data.buffer]); });
    }
    return { start, scan };
  })();

  async function toImageData(src) {
    let bmp;
    try { bmp = src instanceof Blob ? await createImageBitmap(src, { imageOrientation: 'from-image' }) : src; }
    catch (e) { bmp = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no({ vi: 'Không mở được ảnh này. Hãy dùng ảnh JPG hoặc chụp trực tiếp.' }); i.src = URL.createObjectURL(src); }); }
    const W = bmp.width, H = bmp.height, k = Math.min(1, 2600 / Math.max(W, H)), c = document.createElement('canvas');
    c.width = Math.round(W * k); c.height = Math.round(H * k); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return x.getImageData(0, 0, c.width, c.height);
  }
  const toBlob = (c, q) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q || 0.85));
  const canvasOf = (im) => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0); return c; };
  const photoCache = new Map();
  async function photoURL(id) { if (photoCache.has(id)) return photoCache.get(id); const b = await Store.photo.get(id); if (!b) return null; const u = URL.createObjectURL(b); photoCache.set(id, u); if (photoCache.size > 60) { const k = photoCache.keys().next().value; URL.revokeObjectURL(photoCache.get(k)); photoCache.delete(k); } return u; }
  const loadImg = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });

  // ---------------- nhận ảnh → chấm --------------------------------------------
  let extra = null;                                            // tờ làm thêm vừa chụp mặt trước
  const nextTo = (p) => C.pagesOf(p).reduce((m, g) => Math.max(m, g.k === 'b' ? 0 : g.to), 0) + 1;
  const photosOf = (p) => [p.id + '_f', ...C.pagesOf(p).map((g) => `${p.id}_b${g.n}`)];
  // thêm một trang vào bài; chụp lại đúng trang đã có của tờ làm thêm thì thay ảnh cũ
  async function attach(p, g, blob, soft, manual) {
    p.pg = C.pagesOf(p).map(({ k, n, to, f, sbd }) => ({ k, n, to, f, sbd }));
    const old = g.k !== 'b' && p.pg.findIndex((x) => x.k === g.k && x.to === g.to), n = old > -1 && g.k !== 'b' ? p.pg[old].n : p.pg.reduce((m, x) => Math.max(m, x.n), 0) + 1, id = `${p.id}_b${n}`;
    if (g.k !== 'b' && old > -1) p.pg[old] = { ...g, n }; else p.pg.push({ ...g, n });
    if (p.ok['pg:' + n]) { p.ok = { ...p.ok }; delete p.ok['pg:' + n]; }
    photoCache.delete(id); await Store.photo.put(id, blob); p.pages = p.pg.length; p.soft = p.soft || soft; p.rev = (p.rev || 0) + 1;
    const hold = !manual && examOf(p).multi && waiting === p.id;
    if (p.tl.st !== 'none') p.tl = { st: hold ? 'wait' : 'pending' };
    if (!hold && waiting === p.id) waiting = ''; if (!manual) S.lastId = p.id; save('papers', p);
  }
  async function dropPage(p, n) { p.pg = C.pagesOf(p).filter((x) => x.n !== n).map(({ k, n: m, to, f, sbd }) => ({ k, n: m, to, f, sbd })); p.pages = p.pg.length; p.rev = (p.rev || 0) + 1; photoCache.delete(`${p.id}_b${n}`); Store.photo.del(`${p.id}_b${n}`); if (p.tl.st !== 'none' && p.tl.st !== 'wait') p.tl = { st: 'pending' }; save('papers', p); pump(); }
  let waiting = '';                                            // bài đang chờ mặt sau
  const needTL = (p, e) => { const k = C.keyOf(e, p.code || p.made.s); return C.rubricOf(e, k && k.code).length > 0 || (!k && Object.values(e.rubrics || {}).some((r) => r.length)); };
  // chọn nhiều ảnh: cho xem trước thứ tự, sửa chỗ lộn rồi mới chấm
  const XEP = { gio: (a, b) => (a.f.lastModified - b.f.lastModified) || XEP.ten(a, b), ten: (a, b) => a.f.name.localeCompare(b.f.name, 'vi', { numeric: true }) };
  function dongXem() { const L = S.xem; S.xem = null; if (L) { L.a.forEach((x) => x.u && URL.revokeObjectURL(x.u)); L.to.forEach((u) => URL.revokeObjectURL(u)); } }
  async function anhNho(f) {
    let b; try { b = await createImageBitmap(f, { resizeWidth: 300, resizeQuality: 'medium', imageOrientation: 'from-image' }); } catch (e) { const u = URL.createObjectURL(f); try { b = await loadImg(u); } finally { URL.revokeObjectURL(u); } }
    const w = b.naturalWidth || b.width, h = b.naturalHeight || b.height, c = document.createElement('canvas'); c.width = 300; c.height = Math.round(300 * h / w); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); if (b.close) b.close(); return URL.createObjectURL(await toBlob(c, 0.7));
  }
  async function moXem(files) {
    const e = exam(), c = cls(); if (!e || !c) return toast('Chọn bài kiểm tra và lớp trước khi chụp.', true);
    if (files.length < 2) return takePhotos(files);
    dongXem(); const L = S.xem = { a: files.map((f) => ({ id: C.uid(), f, u: '' })).sort(XEP.gio), kieu: 'gio', sel: '', to: [] }; go({ t: 'xem' });
    for (let x; S.xem === L && (x = L.a.find((y) => !y.u && !y.hong));) { try { const u = await anhNho(x.f); if (S.xem === L) x.u = u; else URL.revokeObjectURL(u); } catch (err) { x.hong = true; } draw(); await new Promise((r) => setTimeout(r, 0)); }
    // đọc luôn từng ảnh để biết trang nào của em nào; lúc chấm dùng lại kết quả này, không đọc lần hai
    for (let x; S.xem === L && (x = L.a.find((y) => !y.k));) { try { const kq = await docAnh(x.f); Object.assign(x, { k: kq.r.ok ? kq.r.side : 'loi', kq }); } catch (err) { if (!x.k) x.k = 'loi'; } draw(); await new Promise((r) => setTimeout(r, 0)); }
  }
  async function docAnh(f) { const r = await scanner.scan(await toImageData(f)), blob = r.ok ? await toBlob(canvasOf(r.warped), 0.82) : null; delete r.warped; return { r, blob }; }
  // gom theo từng em: gặp mặt trước là sang em mới, mỗi em bao nhiêu trang cũng được
  function gomEm(a) {
    const o = []; a.forEach((x, i) => { if (x.k === 'front' || !o.length) o.push({ truoc: x.k === 'front' ? x : null, t: [] }); o[o.length - 1].t.push({ x, so: i + 1 }); });
    o.forEach((g) => { const k = g.t.map((y) => y.x.k), sau = k.filter((v) => v === 'back').length; g.nhac = !g.truoc && k[0] ? 'Không có mặt trước ở đầu.' : sau > 1 ? 'Có hai mặt sau, có thể thiếu mặt trước của một em.' : ''; });
    return o;
  }
  async function takePhotos(files, daXep) {
    const e = exam(), c = cls(); if (!e || !c) return toast('Chọn bài kiểm tra và lớp trước khi chụp.', true);
    const list = daXep ? files.map((x) => x.f) : [...files]; if (!daXep && list.length > 1) list.sort((a, b) => (a.lastModified - b.lastModified) || a.name.localeCompare(b.name, 'vi', { numeric: true }));
    for (let i = 0; i < list.length; i++) {
      up({ work: { i: i + 1, n: list.length, load: S.scanner !== 'ready' } });
      try { await onePhoto(list[i], e, c, i + 1, daXep && files[i].kq); } catch (err) { console.error(err); S.fails.unshift({ id: C.uid(), t: (err && err.vi) || `Không xử lý được ảnh ${list.length > 1 ? i + 1 : 'này'}, chụp lại giúp tôi.` }); }
      await new Promise((r) => setTimeout(r, 10));
    }
    up({ work: null }); pump();
  }
  async function onePhoto(file, e, c, idx, san) {
    const { r, blob } = san || await docAnh(file);
    if (!r.ok) throw { vi: `Ảnh ${idx}: không thấy đủ các ô vuông đen ở mép phiếu. Chụp thẳng từ trên xuống, lấy trọn 4 góc, tránh bóng tay.` };
    const soft = r.sharp < 60;
    if (r.side === 'front') {
      release(waiting); extra = null;
      const p = { id: C.uid(), examId: e.id, classId: c.id, at: Date.now(), sbd: r.sbd, made: r.made, tn: r.tn.slice(0, G.MAX_TN), ds: r.ds, ov: {}, ok: {}, pages: 0, pg: [], soft, tl: { st: 'none' } };
      if (needTL(p, e)) p.tl.st = e.oneSide ? 'pending' : 'wait';
      await Store.photo.put(p.id + '_f', blob);
      (S.papers[e.id] = S.papers[e.id] || []).push(p); S.lastId = p.id; waiting = p.tl.st === 'wait' ? p.id : '';
      save('papers', p);
    } else {
      const here = (p) => p && p.examId === e.id && p.classId === c.id, near = [findPaper(waiting), S.lastId && findPaper(S.lastId)].find(here);
      if (r.side === 'back') {
        if (near && C.pagesOf(near).some((g) => g.k === 'b')) throw { vi: `Ảnh ${idx} là mặt sau, nhưng bài vừa rồi đã có mặt sau. Có thể thầy cô quên chụp mặt trước của bài tiếp theo. Nếu đúng là trang viết thêm, mở bài đó và bấm "Chụp thêm trang".` };
        if (!near) throw { vi: `Ảnh ${idx} là mặt sau nhưng chưa có mặt trước đi kèm. Chụp mặt trước trước, rồi đến mặt sau.` };
        extra = null; await attach(near, { k: 'b' }, blob, soft);
      } else if (r.side === 'x1') {
        const id = C.normId(r.sbd.s), clear = id && !/\?/.test(id), same = (p) => { const st = C.studentOf(p, c); return C.normId(p.sbd.s) === id || (st && C.normId(st.sbd) === id); };
        const mine = clear ? (near && same(near) ? near : papersOf(e.id, c.id).filter(same).pop()) : null;
        if (clear && !r.sbd.f && !mine) throw { vi: `Ảnh ${idx} là tờ làm thêm của số báo danh ${r.sbd.s}, nhưng chưa có phiếu chính của em này. Chụp phiếu chính trước.` };
        const p = mine || near; if (!p) throw { vi: `Ảnh ${idx} là tờ làm thêm chưa tô rõ số báo danh. Chụp phiếu chính của em này trước, rồi chụp lại tờ này.` };
        const g = { k: 'x1', to: r.to || nextTo(p), f: mine ? '' : 'sbd', sbd: r.sbd.s }; await attach(p, g, blob, soft); extra = { id: p.id, to: g.to };
      } else {
        const p = extra && findPaper(extra.id);
        if (!here(p) || C.pagesOf(p).some((g) => g.k === 'x2' && g.to === extra.to)) throw { vi: `Ảnh ${idx} là mặt sau của tờ làm thêm. Chụp mặt trước của chính tờ đó trước, để app biết tờ này của em nào.` };
        await attach(p, { k: 'x2', to: extra.to }, blob, soft);
      }
    }
    if (navigator.vibrate) try { navigator.vibrate(40); } catch (x) { /* bỏ qua */ }
  }
  function release(id) { const p = id && findPaper(id); if (p && p.tl.st === 'wait') { p.tl.st = 'pending'; save('papers', p); } if (id === waiting) waiting = ''; }

  // ---------------- hàng đợi chấm tự luận ----------------------------------------
  let running = 0, halted = false;
  let nhip = 0, nghi = 0, hen = 0, lanCho = 0, tot = 0;         // AI báo quá nhanh: nghỉ tới lúc nghi, rồi chấm tiếp với nhịp chậm hơn
  const cungLuc = () => (!AI.inClaude() && [5, 10].includes(S.cfg.cung) ? S.cfg.cung : 2), soLuong = () => Math.min(cungLuc(), nhip || 99);
  function choAI(giay, vi) {
    if (Date.now() < nghi) return;                             // các bài gửi cùng đợt báo lỗi theo nhau: chỉ tính một lần
    if (++lanCho > 8) { halted = true; lanCho = 0; return toast(`${vi} Việc chấm đang dừng, bấm "Chấm tiếp" khi sẵn sàng.`, true); }
    nghi = Date.now() + 1000 * (giay > 0 ? giay : Math.min(60, 8 * 2 ** (lanCho - 1))); nhip = Math.max(1, Math.floor(soLuong() / 2)); tot = 0;
  }
  async function pump(force) {
    if (force) halted = false;
    if (halted || !S.cfg.auto && !force) return draw();
    const con = nghi - Date.now(); if (con > 0) { clearTimeout(hen); hen = setTimeout(() => pump(force), con + 30); return draw(); }
    while (running < soLuong()) {
      const p = (S.papers[S.examId] || []).find((q) => q.tl && q.tl.st === 'pending'); if (!p) break;
      running++; runTL(p).finally(() => { running--; pump(force); });
    }
    draw();
  }
  /* Trả về ảnh từng trang theo thứ tự đọc. Không bao giờ bỏ bớt trang: đủ chỗ thì cắt đôi trang cho rõ chữ,
     chật hơn thì mỗi trang một ảnh, nhiều trang hơn giới hạn thì long = true để chép lại theo từng đợt. */
  async function essayImages(p) {
    const pages = [...(p.loose ? [] : [{ id: p.id + '_f', box: G.ESSAY.front, name: 'trang 1', n: 0 }]), ...C.pagesOf(p).map((g, i) => ({ id: `${p.id}_b${g.n}`, box: G.ESSAY[g.side], name: `trang ${i + (p.loose ? 1 : 2)}`, k: g.k, n: g.n }))];
    const max = AI.maxImages(), long = pages.length > max, split = (p.loose ? 2 * pages.length : 1 + 2 * (pages.length - 1)) <= max, imgs = [], labels = [], meta = []; let hasBack = false;
    for (const g of pages) {
      const u = await photoURL(g.id); if (!u) throw { vi: 'Ảnh bài này không có trên máy đang mở. Chụp lại bài để chấm tự luận.' };
      const im = await loadImg(u), k = im.naturalWidth / G.W; if (!g.box) g.box = { x: 0, y: 0, w: G.W, h: im.naturalHeight / k }; const half = g.box.h / 2 + 22, cut = split && g.k && g.box.h > 500 ? [[{ ...g.box, h: half }, ' nửa trên'], [{ ...g.box, y: g.box.y + g.box.h - half, h: half }, ' nửa dưới']] : [[g.box, '']];
      for (let i = 0; i < cut.length; i++) {
        const [b, t] = cut[i], strip = !long && g.k === 'b' && !hasBack && i === cut.length - 1, I = G.BACK_ID, c = document.createElement('canvas');
        c.width = Math.round(b.w * k); c.height = Math.round((b.h + (strip ? I.h + 14 : 0)) * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(im, b.x * k, b.y * k, b.w * k, b.h * k, 0, 0, b.w * k, b.h * k);
        if (strip) { x.drawImage(im, I.x * k, I.y * k, I.w * k, I.h * k, 20 * k, (b.h + 8) * k, I.w * k, I.h * k); hasBack = true; }
        meta.push({ n: g.n, x: b.x, y: b.y, w: b.w, h: c.height / k }); imgs.push(await toBlob(c, 0.88)); labels.push(g.name + t + (strip ? ' (kèm ô số báo danh)' : ''));
      }
    }
    return { imgs, labels, hasBack, long, meta };
  }
  async function copyPages(imgs, labels) {
    const max = AI.maxImages(), out = [], lines = [];
    for (let i = 0; i < imgs.length; i += max) {
      const L = labels.slice(i, i + max), r = await AI.ask(AI.copyPrompt(L), imgs.slice(i, i + max), true);
      if (!r || !Array.isArray(r.trang) || r.trang.length !== L.length) throw { vi: 'AI chép thiếu trang của bài dài, bấm chấm lại.' };
      r.trang.forEach((t, k) => out.push(`[${L[k]}]\n${(t && Array.isArray(t.dong) ? t.dong : String((t && t.chep) || '').split('\n').map((chep) => ({ chep }))).filter((d) => d && d.chep).map((d) => `#${lines.push({ anh: i + k + 1, box_2d: d.box_2d })} ${d.chep}`).join('\n')}`));
    }
    return { text: out.join('\n\n'), lines };
  }
  async function runTL(p) {
    const e = examOf(p), key = C.keyOf(e, p.code || p.made.s);
    if (!key) { p.tl = { st: 'hold' }; save('papers', p); return; }                      // chờ giáo viên chọn mã đề
    const rb = C.rubricOf(e, key.code); if (!rb.length) { p.tl = { st: 'none' }; save('papers', p); return; }
    const rev = p.rev || 0; p.tl = { st: 'running' }; draw();
    try {
      const { imgs, labels, hasBack, long, meta } = await essayImages(p); const one = async () => { if (!long) return AI.ask(AI.gradePrompt(e, rb, S.cfg.step, labels, hasBack, '', p.loose), imgs, true); const t = await copyPages(imgs, labels), r = await AI.ask(AI.gradePrompt(e, rb, S.cfg.step, labels, false, t.text, p.loose), [], true); if (r) r.dongChep = t.lines; return r; };
      const rs = await Promise.allSettled(S.cfg.two ? [one(), one()] : [one()]);
      if ((p.rev || 0) !== rev) return;                         // có trang mới thêm vào khi đang chấm: bỏ kết quả cũ, lượt sau chấm đủ trang
      const good = rs.filter((r) => r.status === 'fulfilled' && r.value && Array.isArray(r.value.cau)).map((r) => r.value);
      if (!good.length) throw (rs.find((r) => r.status === 'rejected') || { reason: { vi: 'AI trả lời không đúng mẫu, bấm chấm lại.' } }).reason;
      const tl = C.placeTL(C.mergeTL(rb, good[0], good[1], S.cfg.step), meta, good[0].dongChep); if (S.cfg.two && good.length < 2) tl.one = true; if (long) tl.co.push('dai');
      if (hasBack && !C.checkBack(p.sbd.s, good[0].sbd_mat_sau)) { tl.co.push('matsau'); tl.sbdSau = String(good[0].sbd_mat_sau).slice(0, 12); }
      for (const k in p.ok) if (/^tl/.test(k)) delete p.ok[k]; for (const k in p.ov) if (/^y:/.test(k)) delete p.ov[k];
      p.tl = tl; lanCho = 0; if (nhip && ++tot % 5 === 0 && ++nhip >= cungLuc()) nhip = 0;
    } catch (err) { if ((p.rev || 0) !== rev) return; if (err.cho) { choAI(err.cho, err.vi); p.tl = { st: 'pending' }; save('papers', p); return; } p.tl = { st: 'error', err: err.vi || 'lỗi kết nối AI' }; delete p.ok.tlerr; if (err.stop) { halted = true; toast(p.tl.err, true); } }
    save('papers', p);
  }
  function regrade(p) { p.rev = (p.rev || 0) + 1; p.tl = { st: 'pending' }; save('papers', p); halted = false; if (running < soLuong()) { running++; runTL(p).finally(() => { running--; pump(); }); } }

  // ---------------- đề + đáp án (PDF, Word, ảnh) → khung điểm --------------------------
  const isPDF = (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf', isDocx = (f) => /\.docx$/i.test(f.name), isImg = (f) => /^image\//.test(f.type);
  async function readPages(files, onPage, most) {
    const out = [];
    for (const f of files) {
      if (isPDF(f)) out.push(...await Export.pdfPages(f, onPage, most));
      else if (isDocx(f)) out.push({ text: await Export.readDocx(f), blob: null });
      else if (isImg(f)) out.push({ text: '', blob: await toBlob(canvasOf(await toImageData(f)), 0.88) });
      else throw { vi: /\.doc$/i.test(f.name) ? 'Tệp .doc đời cũ chưa đọc được. Mở bằng Word rồi lưu thành PDF.' : 'Chỉ nhận tệp PDF, Word .docx hoặc ảnh.' };
    }
    return out;
  }
  let readNo = 0;
  async function importExam(files, old) {
    const no = ++readNo, live = () => no === readNo, step = (o) => { if (!live()) throw { quiet: 1 }; up({ read: { ...S.read, ...o } }); };
    S.read = { name: files.length > 1 ? `${files.length} tệp` : files[0].name, at: Date.now(), k: 0, t: 'Đang mở tệp' }; go({ t: 'read' });
    try {
      const pages = await readPages(files, (i, n) => step({ t: `Đang mở trang ${i}/${n}` }));
      const pics = pages.filter((p) => p.blob); if (!pages.length) throw { vi: 'Tệp này không có trang nào.' };
      step({ k: 1, t: 'AI đang đọc đáp án và điểm từng câu', n: pages.length });
      const plan = Export.planPages(pages, AI.maxImages()), A = [], B = [];
      for (let i = 0; i < plan.length; i++) {
        if (plan.length > 1) step({ t: `AI đang đọc phần ${i + 1}/${plan.length} của tệp` });
        const q = AI.examPrompt(plan[i].text, i + 1, plan.length), im = plan[i].pages.map((x) => pages[x].blob).filter(Boolean);
        const rs = await Promise.allSettled(S.cfg.two ? [AI.ask(q, im, true), AI.ask(q, im, true)] : [AI.ask(q, im, true)]); step({});
        const ok = rs.filter((x) => x.status === 'fulfilled' && x.value && typeof x.value === 'object').map((x) => x.value); if (!ok.length) throw (rs.find((x) => x.status === 'rejected') || { reason: { vi: 'AI trả lời không đúng mẫu, thử tải lại.' } }).reason;
        A.push(ok[0]); if (ok[1]) B.push(ok[1]);
      }
      step({ k: 2, t: 'Đang dựng khung điểm' });
      const { exam: e, notes } = C.buildExam(C.joinParts(A), B.length === plan.length ? C.joinParts(B) : null, old);
      if (!e.codes.some((c) => /[A-D]/.test(c.tn) || c.ds.some((d) => /[ĐS]/.test(d))) && !Object.values(e.rubrics).some((x) => x.length)) throw { vi: 'Không tìm thấy đáp án hay hướng dẫn chấm trong tệp này. Kiểm tra lại tệp có kèm đáp án chưa.' };
      if (S.cfg.two && B.length !== plan.length) notes.unshift('Lượt đọc đối chiếu bị lỗi nên đáp án mới được đọc một lượt. Thầy cô dò kĩ bảng đáp án.');
      if (!e.name) e.name = files[0].name.replace(/\.[^.]+$/, '').slice(0, 80);
      e.src = { name: S.read.name, n: pics.length }; S.draft = { e, notes, pics: pics.map((p) => p.blob), old: old ? old.id : '' };
      for (let i = 0; i < pics.length; i++) await Store.photo.put(`src_${e.id}_new${i}`, pics[i].blob);
      up({ read: null, view: { t: 'draft' } }); window.scrollTo(0, 0);
    } catch (x) { if (!x || !x.quiet) { up({ read: null, view: old ? { t: 'exam', id: old.id } : null }); oops(x); } }
  }
  async function saveDraft() {
    const { e, pics, old } = S.draft, i = S.exams.findIndex((x) => x.id === e.id), again = old && (S.papers[old] || []).length;
    if (i < 0) S.exams.unshift(e); else { e.date = S.exams[i].date; S.exams[i] = e; }
    S.loadedEx[e.id] = i < 0 ? true : S.loadedEx[e.id]; save('exams', e); S.draft = null;
    for (let k = 0; k < pics.length; k++) { photoCache.delete(`src_${e.id}_${k}`); await Store.photo.put(`src_${e.id}_${k}`, pics[k]); Store.photo.del(`src_${e.id}_new${k}`); }
    const tay = !old && !pics.length && !e.src; e.name = e.name.trim(); Store.local.put('nhap', null); await openExam(e.id); if (tay) { up({ view: null, tab: 'de' }); window.scrollTo(0, 0); return toast('Đã lưu khung điểm.'); } up({ view: null, tab: 'cham' }); window.scrollTo(0, 0); toast(again ? 'Đã lưu. Mở đề này và bấm "Chấm lại tự luận mọi bài" nếu hướng dẫn chấm có đổi.' : 'Đã lưu khung điểm. Chụp phiếu để chấm.');
  }
  const ACC = '.pdf,.docx,image/*,application/pdf';

  // ---------------- bài mẫu để dùng thử -------------------------------------------
  async function demo() {
    up({ busy: 'Đang tạo bài mẫu…' });
    try {
      let c = S.classes.find((x) => x.demo), e = S.exams.find((x) => x.demo);
      if (!c) { c = { id: 'demo-lop', demo: true, name: 'Lớp mẫu', students: ['Nguyễn Minh Anh', 'Trần Quốc Bảo', 'Lê Thu Cúc', 'Phạm Gia Duy', 'Võ Ngọc Hân'].map((n, i) => ({ id: 'demo-hs' + i, stt: i + 1, sbd: '0' + (i + 1), name: n, birth: '' })) }; S.classes.push(c); save('classes', c); }
      if (!e) { e = { id: 'demo-de', demo: true, name: 'Bài kiểm tra mẫu', subject: 'Toán', date: '', nTN: 12, nDS: 2, pTN: 0.25, pDS: 0.25, oneSide: true, codes: [{ code: '101', tn: 'BADCABDCCABD', ds: ['ĐSĐS', 'SĐĐS'] }], rubrics: { '*': [{ so: '1', y: [{ id: 'd1a', mota: 'Giải phương trình 2x + 3 = 11. Chuyển vế: 2x = 11 − 3 = 8', diem: 1 }, { id: 'd1b', mota: 'x = 8 : 2 = 4. Kết luận nghiệm x = 4', diem: 1 }] }, { so: '2', y: [{ id: 'd2a', mota: 'Một cửa hàng giảm giá 20% cho áo giá 150 000 đồng. Tính số tiền được giảm: 150 000 × 20% = 30 000 (đồng)', diem: 1.5 }, { id: 'd2b', mota: 'Giá sau khi giảm: 150 000 − 30 000 = 120 000 (đồng)', diem: 1.5 }] }] } }; S.exams.push(e); save('exams', e); }
      await openExam(e.id); S.classId = c.id; remember();
      const who = c.students[papersOf(e.id, c.id).length % 5], k = e.codes[0], dots = [], ink = '#33363d';
      const put = (p, a) => dots.push({ x: p.x + Math.random() - .5, y: p.y + Math.random() - .5, r: 5.4, c: ink, a: a || .92 });
      [...who.sbd].forEach((d, i) => put(G.sbd(i, +d))); [...k.code].forEach((d, i) => put(G.made(i, +d)));
      [...k.tn].forEach((a, i) => { const o = 'ABCD'.indexOf(a), w = (o + 1) % 4; if (i === 4) put(G.tn(i, o), .26); else if (i === 7) { put(G.tn(i, o)); put(G.tn(i, w)); } else put(G.tn(i, i === 9 ? w : o)); });
      k.ds.forEach((s, q) => [...s].forEach((a, y) => put(G.ds(q, y, (a === 'Đ' ? 0 : 1) ^ (q === 1 && y === 2 ? 1 : 0)))));
      const font = "'Segoe Script','Bradley Hand','Comic Sans MS','Dancing Script',cursive", H = (x, y, t) => ({ x, y, t, font, s: 19 });
      const hand = [H(68, 611, 'Câu 1: 2x + 3 = 11'), H(120, 641, '2x = 11 − 3 = 8'), H(120, 671, 'x = 8 : 2 = 4. Vậy x = 4'), H(68, 731, 'Câu 2: Giá áo sau khi giảm còn 100% − 20% = 80%'), H(120, 761, 'Vậy giá áo là 150 000 × 80% = 120 000 (đồng)')];
      const svg = G.svg('front', { font: 'Be Vietnam Pro, Arial, sans-serif', width: 1588, height: 2246, dots, hand, name: who.name, className: c.name, sbd: '', subject: 'Toán', test: e.name });
      const im = await loadImg(URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
      const cv = document.createElement('canvas'); cv.width = 1800; cv.height = 2500; const x = cv.getContext('2d'); x.fillStyle = '#6d5a49'; x.fillRect(0, 0, 1800, 2500); x.translate(900, 1250); x.rotate(0.025); x.drawImage(im, -794, -1123, 1588, 2246);
      const g = x.createLinearGradient(-800, -1100, 800, 1100); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.28)'); x.fillStyle = g; x.fillRect(-900, -1250, 1800, 2500);
      up({ busy: '', tab: 'cham', view: null }); await takePhotos([new File([await toBlob(cv, .9)], 'mau.jpg', { type: 'image/jpeg' })]);
    } catch (err) { oops(err); } up({ busy: '' });
  }

  // ---------------- mảnh giao diện dùng chung -------------------------------------
  const I = {
    cam: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', list: 'M4 6h16M4 12h16M4 18h16', doc: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', up: 'M6 3h8l5 5v13H6zM12.500 18v-7M9.500 13.500l3-3 3 3', chat: 'M4 5h16v11H11l-5 4v-4H4zM8 9h8M8 12h5', users: 'M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M17 14c3 .4 5 2.400 5 6', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5', back: 'M15 5l-7 7 7 7', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  };
  const Icon = ({ n }) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${I[n]} /></svg>`;
  const Pick = ({ onFiles, cap, multi, accept, cls: k, children, disabled }) => { const ref = useRef(); return html`<label class=${k + (disabled ? ' off' : '')}>${children}<input ref=${ref} type="file" accept=${accept || 'image/*'} capture=${cap ? 'environment' : undefined} multiple=${!!multi} disabled=${disabled} onChange=${(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); }} /></label>`; };
  const Sure = ({ label, onYes, k, yes }) => { const [a, set] = useState(false); useEffect(() => { if (a) { const t = setTimeout(() => set(false), 4000); return () => clearTimeout(t); } }, [a]); return html`<button class=${'txt danger ' + (k || '')} onClick=${() => (a ? onYes() : set(true))}>${a ? yes || 'Chạm lần nữa để xóa' : label}</button>`; };
  const Num = ({ v, set, min, max, label, id }) => html`<div class="step"><span id=${id}>${label}</span><div role="group" aria-labelledby=${id}><button aria-label="Giảm" onClick=${() => set(Math.max(min, v - 1))}>−</button><input inputmode="numeric" aria-labelledby=${id} value=${v} onChange=${(e) => set(Math.min(max, Math.max(min, Math.round(num(e.target.value)))))} /><button aria-label="Tăng" onClick=${() => set(Math.min(max, v + 1))}>+</button></div></div>`;
  const Txt = ({ label, v, set, id, ph, type }) => html`<label class="fld" for=${id}><span>${label}</span><input id=${id} type=${type || 'text'} value=${v || ''} placeholder=${ph || ''} autocomplete="off" onInput=${(e) => set(e.target.value)} /></label>`;
  const Check = ({ v, set, children, id }) => html`<label class="chk" for=${id}><input id=${id} type="checkbox" checked=${v} onChange=${(e) => set(e.target.checked)} /><span>${children}</span></label>`;
  const doExport = async (fn, msg) => { if (S.busy) return; up({ busy: msg }); try { const [n, b] = await fn(); up({ busy: '' }); if (await Export.save(n, b)) toast('Đã lưu ' + n); } catch (e) { oops(e); } up({ busy: '' }); };
  const ST = { xong: 'Đã xong', kt: 'Cần kiểm tra', cho: 'Chờ tự luận' };
  const tlText = (p) => ({ wait: 'Chờ chụp thêm trang', pending: 'Chờ chấm tự luận', running: 'Đang chấm tự luận…', hold: 'Cần chọn mã đề', error: 'Tự luận lỗi' }[p.tl.st] || '');

  // ---------------- xóa lớp, đề; hộp hỏi lại; ô chọn có nút xóa ---------------------
  async function xoaBai(ps) { for (const q of ps) { Store.del('papers', q.id); photosOf(q).forEach((x) => { photoCache.delete(x); Store.photo.del(x); }); if (waiting === q.id) waiting = ''; if (S.lastId === q.id) S.lastId = ''; } }
  const baiCua = async (exId) => (S.loadedEx[exId] ? S.papers[exId] || [] : Store.load('papers', exId));
  async function xoaDe(e) {
    let ps; try { ps = await baiCua(e.id); } catch (x) { return oops({ vi: 'Chưa tải được bài đã chấm, kiểm tra mạng rồi thử lại.' }); }
    up({ ask: { t: `Xóa ${e.name ? `đề "${e.name}"` : 'đề chưa đặt tên'}?`, sub: ps.length ? `${ps.length} bài đã chấm của đề này cũng bị xóa, không lấy lại được.` : 'Đề này chưa có bài chấm nào.', yes: 'Xóa đề', on: () => {
      xoaBai(ps); delete S.papers[e.id]; S.exams = S.exams.filter((x) => x.id !== e.id); if (S.examId === e.id) S.examId = ''; clearTimeout(timers[e.id]); delete late[e.id]; Store.del('exams', e.id);
      for (let i = 0; i < ((e.src && e.src.n) || 0); i++) Store.photo.del(`src_${e.id}_${i}`); remember(); up({ view: null }); toast('Đã xóa đề');
    } } });
  }
  async function xoaLop(list) {
    const ids = new Set(list.map((c) => c.id)), all = []; try { for (const e of S.exams) all.push([e.id, (await baiCua(e.id)).filter((p) => ids.has(p.classId))]); } catch (x) { return oops({ vi: 'Chưa tải được bài đã chấm, kiểm tra mạng rồi thử lại.' }); }
    const n = all.reduce((s, [, p]) => s + p.length, 0), hs = list.reduce((s, c) => s + c.students.length, 0);
    up({ ask: { t: list.length > 1 ? `Xóa ${list.length} lớp đã chọn?` : `Xóa ${list[0].name ? `lớp ${list[0].name}` : 'lớp chưa đặt tên'}?`, sub: `Gồm ${hs} học sinh${n ? ` và ${n} bài đã chấm, không lấy lại được` : ', chưa có bài chấm nào'}.`, yes: 'Xóa lớp', on: () => {
      for (const [ex, ps] of all) { xoaBai(ps); if (S.papers[ex]) S.papers[ex] = S.papers[ex].filter((p) => !ids.has(p.classId)); }
      S.classes = S.classes.filter((c) => !ids.has(c.id)); if (ids.has(S.classId)) S.classId = ''; ids.forEach((id) => { clearTimeout(timers[id]); delete late[id]; Store.del('classes', id); }); S.chon = {}; remember(); up({ view: null }); toast('Đã xóa lớp');
    } } });
  }
  function Ask() {
    const a = S.ask, ref = useRef(), close = () => up({ ask: null });
    useEffect(() => { const cu = document.activeElement; ref.current && ref.current.focus(); const k = (e) => e.key === 'Escape' && close(); addEventListener('keydown', k); return () => { removeEventListener('keydown', k); if (cu && cu.isConnected) cu.focus(); }; }, []);
    return html`<div class="ask" onClick=${(e) => e.target === e.currentTarget && close()}><div role="alertdialog" aria-modal="true" aria-labelledby="ask-t" aria-describedby="ask-s"><h2 id="ask-t">${a.t}</h2><p id="ask-s">${a.sub}</p><div class="row"><button class="sec" ref=${ref} onClick=${close}>${a.no || 'Giữ lại'}</button><button class="pri red" onClick=${() => { S.ask = null; a.on(); }}>${a.yes}</button></div></div></div>`;
  }
  const X = ({ label, on }) => html`<button class="x" aria-label=${label} title=${label} onClick=${on}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg></button>`;
  // ô chọn: mỗi mục có nút xóa ở cuối
  function Drop({ id, label, ph, list, val, on, del }) {
    const [mo, set] = useState(false), cur = list.find((x) => x.id === val);
    useEffect(() => { if (!mo) return; const k = (e) => e.key === 'Escape' && set(false), out = (e) => { if (!e.target.closest('.drop.on')) set(false); }; addEventListener('keydown', k); addEventListener('pointerdown', out); return () => { removeEventListener('keydown', k); removeEventListener('pointerdown', out); }; }, [mo]);
    return html`<div class=${'drop' + (mo ? ' on' : '')}><span id=${id + '-l'}>${label}</span><button id=${id} class=${'dbtn' + (cur ? '' : ' ph')} aria-expanded=${mo} aria-labelledby=${`${id}-l ${id}`} disabled=${!list.length} onClick=${() => set(!mo)}><b>${cur ? cur.name : list.length ? ph : 'Chưa có'}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>
      ${mo ? html`<ul class="dl">${list.map((x) => html`<li key=${x.id}><button aria-current=${x.id === val ? 'true' : undefined} onClick=${() => { set(false); on(x.id); }}>${x.name}</button><${X} label=${`Xóa ${x.name}`} on=${() => { set(false); del(x); }} /></li>`)}</ul>` : ''}</div>`;
  }

  // ---------------- tab Chấm -----------------------------------------------------
  const coTen = (l, cur) => l.filter((x) => (x.name || '').trim() || x.id === cur).map((x) => (x.name ? x : { ...x, name: 'Chưa đặt tên' }));
  function Pickers() {
    return html`<div class="pickers">
      <${Drop} id="p-ex" label="Bài kiểm tra" ph="Chọn bài" list=${coTen(S.exams, S.examId)} val=${S.examId} on=${openExam} del=${(x) => xoaDe(S.exams.find((e) => e.id === x.id))} />
      <${Drop} id="p-cl" label="Lớp" ph="Chọn lớp" list=${coTen(S.classes, S.classId)} val=${S.classId} on=${(id) => { S.classId = id; remember(); draw(); }} del=${(x) => xoaLop([S.classes.find((c) => c.id === x.id)])} /></div>`;
  }
  function Parts({ g, e }) {
    if (!g.key) return html`<p class="warn">Chưa xác định được mã đề nên chưa ra điểm. Mở bài để chọn mã đề.</p>`;
    const B = ({ n, a, m, sub }) => html`<div class="part"><b>${a}</b><small>/${fmt(m)}</small><span>${n}</span><em>${sub}</em></div>`;
    return html`<div class="parts">${e.nTN ? html`<${B} n="Trắc nghiệm" a=${fmt(g.tnP)} m=${C.maxTN(e)} sub=${`${g.tnOK}/${e.nTN} câu đúng`} />` : ''}${e.nDS ? html`<${B} n="Đúng sai" a=${fmt(g.dsP)} m=${C.maxDS(e)} sub=${`${g.dsOK}/${e.nDS * 4} ý đúng`} />` : ''}${g.hasTL ? html`<${B} n="Tự luận" a=${g.tlP == null ? '…' : fmt(g.tlP)} m=${g.tlMax} sub=${g.tlP == null ? 'chưa có điểm' : 'theo hướng dẫn chấm'} />` : ''}</div>`;
  }
  function Last({ p }) {
    const e = examOf(p), g = C.grade(p, e, classOf(p));
    return html`<section class="last" aria-live="polite"><div class="lasthead"><div><h2>${g.student ? g.student.name : 'Chưa rõ học sinh'}</h2><p>SBD ${p.sbd.s || '–'}, mã đề ${g.code || p.made.s || '–'}</p></div><output class="big">${g.total == null ? (g.partial == null ? '?' : fmt(g.partial)) : fmt(g.total)}<small>${g.total == null && g.partial != null ? 'chưa gồm tự luận' : 'điểm'}</small></output></div>
      <${Parts} g=${g} e=${e} />
      ${p.soft ? html`<p class="warn">Ảnh hơi mờ. Nếu chữ khó đọc, chụp lại bài này.</p>` : ''}
      ${g.issues.length ? html`<ul class="flags">${g.issues.slice(0, 5).map((i) => html`<li>${i.label}</li>`)}${g.issues.length > 5 ? html`<li>và ${g.issues.length - 5} mục khác</li>` : ''}</ul>` : ''}
      ${p.tl.st === 'wait' ? html`<div class="row"><p class="hint grow">${C.pagesOf(p).length ? `Đã có ${C.pagesOf(p).length + 1} trang. Chụp tiếp tờ làm thêm, hoặc:` : 'Chụp tiếp mặt sau, hoặc:'}</p><button class="sec" onClick=${() => { release(p.id); pump(true); }}>${C.pagesOf(p).length ? 'Đủ trang rồi, chấm luôn' : 'Không có mặt sau, chấm luôn'}</button></div>` : tlText(p) ? html`<p class="hint">${tlText(p)}</p>` : ''}
      <button class="sec wide" onClick=${() => go({ t: 'paper', id: p.id })}>${g.issues.length ? `Kiểm tra ${g.issues.length} mục` : 'Xem chi tiết'}</button></section>`;
  }
  function Cham() {
    const e = exam(), c = cls(), ps = e && c ? papersOf(e.id, c.id) : [], dup = C.markDup(ps, c);
    const all = ps.map((p) => ({ p, g: C.grade(p, e, c) })).sort((a, b) => b.p.at - a.p.at), need = all.filter((x) => x.g.issues.length || dup[x.p.id]), tlq = all.filter((x) => ['pending', 'running', 'error', 'wait'].includes(x.p.tl.st));
    const list = S.filter === 'kt' ? need : S.filter === 'tl' ? tlq : all, last = S.lastId && ps.find((p) => p.id === S.lastId), ok = e && c && e.codes.length && !c.trial, show = e && c && e.codes.length;
    if (!S.exams.length && !S.classes.length) return html`<${LuuApp} /><div class="hello"><div class="finder"><i></i><i></i><i></i><i></i><p class="lead">Tải đề lên, chụp phiếu, có điểm</p><p>Đưa tệp PDF gồm đề và đáp án. App tự dựng khung điểm từng phần để thầy cô duyệt.</p><${Pick} cls="pri shot" multi accept=${ACC} onFiles=${(f) => importExam(f)}><${Icon} n="up" />Tải đề và đáp án<//><button class="txt" onClick=${demo}>Xem thử với bài mẫu</button><button class="txt" onClick=${() => go({ t: 'loose' })}>Chấm thử tự luận từ phiếu khác</button></div>
      <ol class="steps"><li><b>Tải đề và đáp án</b><span>PDF, Word hoặc ảnh chụp. Duyệt khung điểm rồi lưu.</span></li><li><b>Thêm lớp</b><span>Dán hoặc tải danh sách từ Excel.</span><button class="sec" onClick=${() => up({ tab: 'lop' })}>Thêm lớp</button></li><li><b>In phiếu làm bài</b><span>Phiếu trống, hoặc tô sẵn số báo danh cho cả lớp.</span><button class="sec" onClick=${() => doExport(() => Export.sheetPDF(), 'Đang tạo phiếu…')}>Tải phiếu</button></li></ol></div>`;
    return html`<${LuuApp} />${S.draft && (!S.draft.tay || coNoiDung(S.draft.e)) ? html`<div class="fail"><p>${S.draft.tay ? 'Có một khung điểm nhập dở, chưa lưu' : 'Có một khung điểm đang duyệt dở'}${S.draft.e.name ? ': ' + S.draft.e.name : ''}</p><button class="sec" onClick=${() => go({ t: 'draft' })}>Duyệt tiếp</button></div>` : ''}<${Pickers} />
      ${e && !e.codes.length ? html`<p class="warn">Bài này chưa có đáp án. <button class="txt" onClick=${() => go({ t: 'exam', id: e.id })}>Nhập đáp án</button></p>` : ''}
      ${e && Object.keys(e.chk || {}).length ? html`<p class="warn">Đáp án còn ${Object.keys(e.chk).length} chỗ đọc chưa chắc. <button class="txt" onClick=${() => go({ t: 'exam', id: e.id })}>Xác nhận trước khi chấm</button></p>` : ''}
      ${c && c.trial ? html`<div class="finder slim2"><i></i><i></i><i></i><i></i><p class="lead">Chấm thử từ phiếu khác</p><p>Điểm ở đây chỉ để so với điểm thầy cô chấm tay, không lẫn vào bảng điểm các lớp.</p><button class="pri shot" onClick=${() => go({ t: 'loose' })}>Thêm bài chấm thử</button><button class="txt" onClick=${() => up({ tab: 'diem' })}>So với điểm chấm tay</button></div>` : html`<div class="finder"><i></i><i></i><i></i><i></i>
        ${S.work ? html`<p class="lead">${S.work.n > 1 ? `Đang đọc ảnh ${S.work.i}/${S.work.n}` : 'Đang đọc phiếu…'}</p><p>${S.scanner === 'loading' ? 'Lần đầu cần nạp bộ đọc phiếu, chờ một chút.' : 'Giữ nguyên màn hình này.'}</p><progress max=${S.work.n} value=${S.work.i - 1}></progress>` : html`
        <p class="lead">${!(waiting && findPaper(waiting)) ? 'Chụp mặt trước của phiếu' : C.pagesOf(findPaper(waiting)).length ? 'Chụp tờ làm thêm, hoặc phiếu em kế tiếp' : 'Lật phiếu, chụp mặt sau'}</p><p>Lấy trọn các ô vuông đen ở mép giấy.${e && !e.multi && !e.oneSide ? ' Có tờ làm thêm thì cứ chụp tiếp.' : ''}</p>
        <${Pick} cls="pri shot" cap disabled=${!ok} onFiles=${takePhotos}><${Icon} n="cam" />Chụp phiếu<//>
        <${Pick} cls="txt" multi disabled=${!ok} onFiles=${moXem}>Chọn nhiều ảnh có sẵn<//>`}</div>
      <button class="txt" onClick=${() => go({ t: 'loose' })}>Chấm thử tự luận từ phiếu khác</button>`}
      ${S.fails.map((f) => html`<div class="fail" role="alert"><p>${f.t}</p><button class="txt" onClick=${() => up({ fails: S.fails.filter((x) => x !== f) })}>Đã hiểu</button></div>`)}
      ${last ? html`<${Last} p=${last} />` : ''}
      ${show ? html`<section><div class="tabs" role="group" aria-label="Lọc bài">${[['all', c.trial ? `Tất cả ${all.length}` : `Tất cả ${all.length}/${c.students.length}`], ['kt', `Cần kiểm tra ${need.length}`], ['tl', `Đang chờ ${tlq.length}`]].map(([k, t]) => html`<button aria-pressed=${S.filter === k} onClick=${() => up({ filter: k })}>${t}</button>`)}</div>
        ${tlq.some((x) => x.p.tl.st === 'pending' || x.p.tl.st === 'error') && (halted || !S.cfg.auto || S.ai === 'none' || !tlq.some((x) => x.p.tl.st === 'pending' || x.p.tl.st === 'running')) ? html`<div class="row"><p class="hint grow">${S.ai === 'none' ? 'Chưa dùng được AI để chấm tự luận.' : 'Việc chấm tự luận đang dừng.'}</p>${S.ai === 'none' ? html`<button class="sec" onClick=${() => go({ t: 'cfg' })}>Cài đặt AI</button>` : html`<button class="sec" onClick=${() => { tlq.forEach((x) => { if (x.p.tl.st === 'error') x.p.tl = { st: 'pending' }; }); pump(true); }}>Chấm tiếp</button>`}</div>` : ''}
        ${!halted && nghi > Date.now() && tlq.some((x) => x.p.tl.st === 'pending') ? html`<p class="warn" role="status">Chưa gửi được bài cho AI (gửi quá nhanh hoặc mạng yếu). App đang chờ, tự chấm tiếp trong khoảng một phút. Thầy cô cứ để màn hình mở.</p>` : ''}
        <${PaperList} list=${list} dup=${dup} /></section>` : ''}`;
  }
  function PaperList({ list, dup }) {
    if (!list.length) return html`<p class="empty">${S.filter === 'kt' ? 'Không có bài nào cần kiểm tra.' : S.filter === 'tl' ? 'Không có bài nào đang chờ.' : 'Chưa có bài nào. Chụp phiếu đầu tiên để bắt đầu.'}</p>`;
    return html`<ul class="papers">${list.map(({ p, g }) => { const bad = g.issues.length || dup[p.id]; return html`<li key=${p.id}><button onClick=${() => go({ t: 'paper', id: p.id })}><span class="nm"><b>${g.student ? g.student.name : 'Chưa rõ học sinh'}</b><small>${dup[p.id] ? 'Trùng học sinh, giữ một bài. ' : ''}${g.issues.length ? g.issues[0].label + (g.issues.length > 1 ? ` (+${g.issues.length - 1})` : '') : tlText(p) || (p.loose ? (p.gv == null ? 'Chấm thử' : `Thầy cô chấm ${fmt(p.gv)}`) : `SBD ${p.sbd.s || '–'}, mã ${g.code}`)}</small></span><span class=${'pt ' + (bad ? 'kt' : g.status)}>${g.total != null ? fmt(g.total) : g.partial != null ? fmt(g.partial) + '…' : '?'}</span></button></li>`; })}</ul>`;
  }

  // ---------------- xem thứ tự ảnh trước khi chấm ------------------------------------
  const TRANG = { front: 'Mặt trước', back: 'Mặt sau', x1: 'Tờ thêm', x2: 'Tờ thêm, mặt sau', loi: 'Không đọc được' };
  function Xem() {
    const L = S.xem, c = cls(); if (!L) return html`<p class="empty">Chưa chọn ảnh nào.</p>`;
    const n = L.a.length, i = L.a.findIndex((x) => x.id === L.sel), set = (o) => { Object.assign(L, o); draw(); }, doi = (k) => { const x = L.a.splice(i, 1)[0]; L.a.splice(Math.min(n - 1, Math.max(0, k)), 0, x); draw(); };
    const nhom = gomEm(L.a), doc = L.a.filter((x) => x.k).length, em = nhom.filter((g) => g.truoc).length, loi = L.a.filter((x) => x.k === 'loi').length, xong = doc === n;
    return html`<article class="xem"><div class="lede"><h2>${n} ảnh${xong ? `, ${em} em` : ''}</h2><p>App tự gom trang theo từng em, mỗi em bao nhiêu trang cũng được. Chạm vào ảnh nằm sai chỗ để chuyển.</p></div>
      ${xong ? '' : html`<div class="dang" role="status"><p class="hint">Đang nhận dạng trang ${doc + 1}/${n}…</p><progress max=${n} value=${doc}></progress></div>`}
      ${loi ? html`<p class="warn">${loi} ảnh không đọc được, có thể mờ hoặc thiếu ô vuông đen ở mép phiếu. Bỏ ảnh đó và chụp lại trước khi chấm.</p>` : ''}
      <label class="fld" for="xe-x"><span>Xếp ảnh</span><select id="xe-x" value=${L.kieu} onChange=${(ev) => { L.a.sort(XEP[ev.target.value]); set({ kieu: ev.target.value }); }}><option value="gio">Theo giờ chụp</option><option value="ten">Theo tên ảnh</option></select></label>
      <ol class="nhom">${nhom.map((g, k) => { const h = g.truoc && C.studentOf({ sbd: g.truoc.kq.r.sbd }, c), cho = !g.truoc && !g.t[0].x.k; return html`<li key=${k}>${cho ? '' : html`<p class="ten"><b>${g.truoc ? (h ? h.name : `Số báo danh ${g.truoc.kq.r.sbd.s || '?'}`) : 'Chưa rõ của em nào'}</b>${xong ? html`<small>${g.t.length} trang</small>` : ''}</p>`}${g.nhac ? html`<p class="flagline">${g.nhac}</p>` : ''}<div>${g.t.map(({ x, so }) => html`<button key=${x.id} class=${x.k === 'loi' ? 'hu' : ''} aria-pressed=${x.id === L.sel} aria-label=${`Ảnh ${so}${x.k ? ', ' + TRANG[x.k] : ''}`} onClick=${() => set({ sel: x.id === L.sel ? '' : x.id })}>${x.u ? html`<img src=${x.u} alt="" />` : html`<span>${x.hong ? 'Không mở được' : '…'}</span>`}<i>${so}</i>${x.k ? html`<em>${TRANG[x.k]}</em>` : ''}</button>`)}</div></li>`; })}</ol>
      <div class="stick cot">${i > -1 ? html`<div class="doi"><button class="sec" aria-label="Chuyển ảnh lên trước" disabled=${!i} onClick=${() => doi(i - 1)}>◀</button><label for="xe-v">Vị trí<input id="xe-v" inputmode="numeric" value=${i + 1} onChange=${(ev) => { const v = Math.round(num(ev.target.value)); if (v > 0) doi(v - 1); else draw(); }} /></label><button class="sec" aria-label="Chuyển ảnh ra sau" disabled=${i === n - 1} onClick=${() => doi(i + 1)}>▶</button><button class="txt" onClick=${() => { const u = URL.createObjectURL(L.a[i].f); L.to.push(u); up({ zoom: { u, ten: `Ảnh ${i + 1}` } }); }}>Xem to</button><button class="txt danger" onClick=${() => { const [x] = L.a.splice(i, 1); if (x.u) URL.revokeObjectURL(x.u); set({ sel: '' }); if (!L.a.length) back(); }}>Bỏ ảnh</button></div>` : ''}<button class="pri" disabled=${!xong} onClick=${() => { const a = L.a; dongXem(); up({ view: null }); window.scrollTo(0, 0); takePhotos(a, true); }}>${xong ? `Đúng thứ tự, chấm ${n} ảnh` : 'Đang nhận dạng trang…'}</button></div></article>`;
  }

  // ---------------- lưu app ra màn hình chính ------------------------------------------
  const UA = navigator.userAgent || '', IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1), DI_DONG = IOS || /Android/.test(UA);
  const daLuu = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, laWeb = () => !AI.inClaude() && !window.Capacitor;
  // trình duyệt nằm bên trong Zalo, Facebook… không có mục đưa ra màn hình chính, và dữ liệu ở đó tách riêng
  const NHUNG = /Zalo/i.test(UA) ? 'Zalo' : /FBAN|FBAV|FB_IAB|Messenger/i.test(UA) ? 'Facebook' : /; wv\)/.test(UA) || (IOS && !/Safari\//.test(UA)) ? 'một ứng dụng khác' : '';
  let moiCai = null;                                           // lời mời cài của Chrome, chỉ dùng được một lần
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); moiCai = e; draw(); });
  window.addEventListener('appinstalled', () => { moiCai = null; S.anLuu = true; toast('Đã lưu app ra màn hình chính.'); });
  const luuDuoc = () => laWeb() && !daLuu() && !NHUNG && (DI_DONG || !!moiCai);
  async function luuApp() { const m = moiCai; if (!m) return up({ huong: true }); moiCai = null; try { await m.prompt(); await m.userChoice; } catch (e) { S.huong = true; } draw(); }
  function LuuApp() {
    if (laWeb() && !daLuu() && NHUNG) return html`<div class="fail" role="note"><p><b>App đang mở trong ${NHUNG}.</b> Bấm ⋮ hoặc … ở góc trên bên phải, chọn <b>Mở bằng trình duyệt</b>, rồi mới nhập lớp và đề. Mở ở đây thì không lưu app ra màn hình chính được.</p><button class="sec" onClick=${async () => { const u = location.origin + location.pathname; try { await navigator.clipboard.writeText(u); toast('Đã sao chép link. Mở Chrome hoặc Safari rồi dán vào.'); } catch (e) { toast('Link của app: ' + u); } }}>Sao chép link</button></div>`;
    if (!luuDuoc() || S.anLuu) return '';
    return html`<div class="luu"><button class="sec" onClick=${luuApp}><${Icon} n="down" />Lưu app ra màn hình chính</button><${X} label="Ẩn nút này" on=${() => { Store.local.put('anluu', 1); up({ anLuu: true }); }} /></div>`;
  }
  function Huong() {
    const ref = useRef(), dong = () => up({ huong: false }); useEffect(() => { ref.current && ref.current.focus(); const k = (e) => e.key === 'Escape' && dong(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
    const b = IOS ? ['Bấm nút **Chia sẻ** (hình vuông có mũi tên lên). Không thấy thì bấm dấu **…** trước.', 'Kéo xuống, chọn **Thêm vào MH chính**.', 'Bấm **Thêm**.'] : /SamsungBrowser/.test(UA) ? ['Bấm **☰** ở góc dưới bên phải.', 'Chọn **Thêm trang vào**, rồi **Màn hình chính**.', 'Bấm **Thêm**.'] : DI_DONG ? ['Bấm **⋮** ở góc trên bên phải.', 'Chọn **Thêm vào màn hình chính** hoặc **Cài đặt ứng dụng**.', 'Bấm **Cài đặt** hoặc **Thêm**.'] : ['Mở trang này bằng **Chrome** hoặc **Edge**.', 'Bấm biểu tượng cài đặt ở cuối thanh địa chỉ.', 'Bấm **Cài đặt**.'];
    return html`<div class="ask" onClick=${(e) => e.target === e.currentTarget && dong()}><div role="dialog" aria-modal="true" aria-labelledby="hg-t"><h2 id="hg-t">Lưu app ra màn hình chính</h2><ol class="buoc">${b.map((t) => html`<li>${t.split('**').map((s, i) => (i % 2 ? html`<b>${s}</b>` : s))}</li>`)}</ol><p>Lần sau chỉ cần bấm biểu tượng Chấm Bài.</p><div class="row"><button class="pri" ref=${ref} onClick=${dong}>Đã hiểu</button></div></div></div>`;
  }

  // ---------------- một bài làm ----------------------------------------------------
  function Crop({ id, box, rings, label, onZoom }) {
    const ref = useRef(); const [miss, set] = useState(false); const key = JSON.stringify([id, box, rings]);
    useEffect(() => { let on = true; (async () => { const u = await photoURL(id); if (!on) return; if (!u) return set(true); const im = await loadImg(u); const c = ref.current; if (!on || !c) return; const k = im.naturalWidth / G.W; if (!box) { c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); return; } c.width = box.w * k; c.height = box.h * k; const x = c.getContext('2d'); x.drawImage(im, box.x * k, box.y * k, box.w * k, box.h * k, 0, 0, c.width, c.height); for (const r of rings || []) { x.beginPath(); x.lineWidth = (r.b ? 2 : 1.7) * k; x.strokeStyle = r.c; if (r.d) x.setLineDash([2.5 * k, 2 * k]); else x.setLineDash([]); if (r.b) x.strokeRect((r.x - box.x) * k, (r.y - box.y) * k, r.w * k, r.h * k); else { x.arc((r.x - box.x) * k, (r.y - box.y) * k, 8.2 * k, 0, 7); x.stroke(); } } })().catch(() => on && set(true)); return () => { on = false; }; }, [key]);
    if (miss) return html`<p class="hint">Ảnh này nằm ở máy đã chụp hoặc đã tải lên nên không xem được ở đây.</p>`;
    return html`<canvas ref=${ref} class="crop" role="img" aria-label=${label} onClick=${onZoom}></canvas>`;
  }
  const GOOD = '#12924f', BAD = '#e11d48', AMB = '#e08a00';
  function ringsOf(p, g, e) {
    const o = []; if (!g.key) return o;
    g.tn.forEach((a, q) => { const r = 'ABCD'.indexOf(a.key); if (a.v >= 0) o.push({ ...G.tn(q, a.v), c: a.good ? GOOD : BAD }); if (!a.good && r >= 0) o.push({ ...G.tn(q, r), c: GOOD, d: 1 }); if (a.f && !p.ok['tn' + q]) { const s = G.tn(q, 0), t = G.tn(q, 3); o.push({ b: 1, x: s.x - 11, y: s.y - 8, w: t.x - s.x + 22, h: 16, c: AMB }); } });
    g.ds.forEach((row, q) => row.forEach((a, y) => { const r = C.DS.indexOf(a.key); if (a.v >= 0) o.push({ ...G.ds(q, y, a.v), c: a.good ? GOOD : BAD }); if (!a.good && r >= 0) o.push({ ...G.ds(q, y, r), c: GOOD, d: 1 }); if (a.f && !p.ok[`ds${q}${'abcd'[y]}`]) { const s = G.ds(q, y, 0); o.push({ b: 1, x: s.x - 11, y: s.y - 8.5, w: 48, h: 17, c: AMB }); } }));
    return o;
  }
  function Paper({ id }) {
    const p = findPaper(id); if (!p) return html`<p class="empty">Bài này đã được xóa.</p>`;
    const e = examOf(p), c = classOf(p), g = C.grade(p, e, c), S2 = () => save('papers', p);
    const done = (k) => { p.ok = { ...p.ok, [k]: 1 }; S2(); };
    const set = (k, v) => { p.ov = { ...p.ov, [k]: v }; p.ok = { ...p.ok, [k]: 1 }; S2(); };
    const isTN = (i) => /^tn\d/.test(i.k), isDS = (i) => /^ds\d/.test(i.k), bub = g.issues.filter((i) => isTN(i) || isDS(i));
    const hdr = g.issues.filter((i) => ['sbd', 'made'].includes(i.k)), rb = C.rubricOf(e, g.code), mo = {}; rb.forEach((r) => r.y.forEach((y) => { mo[y.id] = y.mota; }));
    const ps = papersOf(p.examId, p.classId), dup = C.markDup(ps, c)[p.id];
    const order = ps.map((q) => ({ q, g: C.grade(q, e, c) })).filter((x) => x.q.id !== p.id && x.g.issues.length), rings = ringsOf(p, g, e);
    const zoom = (pid, r) => up({ zoom: { id: pid, rings: r } });
    const reText = { mo: 'Tô mờ, đang tạm tính.', nhieu: 'Tô từ 2 ô, đang tính 0 điểm.', tay: 'Có vết tẩy, đang tính ô đậm.' };
    return html`<article class="paper">
      <div class="lasthead"><div><h2>${g.student ? g.student.name : 'Chưa rõ học sinh'}</h2><p>${c.name}${p.loose ? '' : `, mã đề ${g.code || '?'}`}, ${ST[g.status].toLowerCase()}</p></div><output class="big">${g.total == null ? (g.partial == null ? '?' : fmt(g.partial)) : fmt(g.total)}<small>${g.key ? `/${fmt(C.maxAll(e, g.code))}` : ''}</small></output></div>
      <${Parts} g=${g} e=${e} />
      ${dup ? html`<p class="warn">Học sinh này có hơn một bài trong cùng bài kiểm tra. Xóa bài chụp thừa, hoặc sửa lại số báo danh.</p>` : ''}
      ${g.noKey ? html`<p class="warn">Đáp án của mã ${g.code} còn câu bỏ trống, các câu đó đang tính là sai.</p>` : ''}

      ${p.loose ? html`<section class="gvbox"><label class="fld" for="pp-gv"><span>Điểm tự luận thầy cô đã chấm tay</span><input id="pp-gv" inputmode="decimal" value=${p.gv == null ? '' : String(p.gv).replace('.', ',')} onChange=${(ev) => { const t = ev.target.value.trim(); if (t) p.gv = C.r2(Math.max(0, num(t))); else delete p.gv; S2(); }} /></label>${p.gv != null && g.total != null ? html`<p class="hint">AI chấm ${g.total === p.gv ? 'bằng điểm thầy cô' : `${g.total > p.gv ? 'cao' : 'thấp'} hơn ${fmt(Math.abs(g.total - p.gv))} điểm`}.</p>` : ''}</section>` : html`<section class=${hdr.length ? 'need' : ''}><h3>Học sinh và mã đề</h3>
        ${hdr.map((i) => html`<p class="flagline">${i.label}</p>`)}
        <${Crop} id=${p.id + '_f'} box=${{ x: 530, y: 28, w: 244, h: 222 }} label="Phần số báo danh và mã đề" onZoom=${() => zoom(p.id + '_f', rings)} />
        <div class="pickers"><label for="pp-st"><span>Học sinh</span><select id="pp-st" value=${g.student ? g.student.id : ''} onChange=${(ev) => { p.student = ev.target.value; p.ok = { ...p.ok, sbd: p.student ? 1 : 0 }; S2(); }}><option value="">Chọn học sinh</option>${c.students.map((s) => html`<option value=${s.id}>${s.sbd} – ${s.name}</option>`)}</select></label>
        <label for="pp-ma"><span>Mã đề</span><select id="pp-ma" value=${g.code} onChange=${(ev) => { p.code = ev.target.value; p.ok = { ...p.ok, made: p.code ? 1 : 0 }; if (p.code && needTL(p, e) && p.tl.st !== 'wait') p.tl = { st: 'pending' }; S2(); pump(); }}><option value="">Chọn mã đề</option>${e.codes.map((k) => html`<option value=${k.code}>${k.code}</option>`)}</select></label></div>
        ${hdr.some((i) => !i.hard) ? html`<button class="sec" onClick=${() => { hdr.filter((i) => !i.hard).forEach((i) => { p.ok = { ...p.ok, [i.k]: 1 }; }); S2(); }}>Đúng rồi, xác nhận</button>` : ''}</section>`}

      ${bub.length ? html`<section class="need"><h3>Ô tô cần kiểm tra (${bub.length})</h3>${bub.map((i) => { const tn = isTN(i), q = +i.k.match(/\d+/)[0], y = tn ? 0 : 'abcd'.indexOf(i.k.slice(-1)), a = tn ? g.tn[q] : g.ds[q][y], s = tn ? G.tn(q, 0) : G.ds(q, y, 0), opts = tn ? C.LETTER : C.DS;
        return html`<div class="chk1" key=${i.k}><p><b>${tn ? `Trắc nghiệm câu ${q + 1}` : `Đúng sai câu ${q + 1}${'abcd'[y]}`}</b> ${reText[a.f]}</p><${Crop} id=${p.id + '_f'} box=${tn ? { x: s.x - 34, y: s.y - 12, w: 124, h: 24 } : { x: s.x - 26, y: s.y - 12, w: 76, h: 24 }} label="Ô học sinh đã tô" /><div class="opts" role="group" aria-label="Chọn lại đáp án">${opts.map((t, o) => html`<button aria-pressed=${a.v === o} onClick=${() => set(i.k, o)}>${tn ? t : o ? 'Sai' : 'Đúng'}</button>`)}<button aria-pressed=${a.v < 0} onClick=${() => set(i.k, -1)}>Không tính</button></div></div>`; })}</section>` : ''}

      ${g.hasTL || p.tl.st === 'hold' ? html`<section class=${g.issues.some((i) => i.part === 'tl') ? 'need' : ''}><h3>Tự luận ${g.tlP == null ? '' : `${fmt(g.tlP)}/${fmt(g.tlMax)}`}</h3>
        ${p.tl.st === 'error' ? html`<p class="flagline">${p.tl.err}</p>` : ''}${tlText(p) && p.tl.st !== 'error' ? html`<p class="hint">${tlText(p)}</p>` : ''}
        ${(p.tl.co || []).filter((f) => !p.ok[`tl:*:${f}`]).map((f) => html`<div class="flagbox"><p>${C.CO[f]}${f === 'matsau' ? ` (mặt sau ghi ${p.tl.sbdSau}, mặt trước ${p.sbd.s})` : ''}.</p><button class="sec" onClick=${() => done(`tl:*:${f}`)}>Đã xem, vẫn đúng</button></div>`)}
        ${p.tl.one ? html`<p class="hint">Lượt chấm thứ hai bị lỗi nên bài này chỉ được chấm một lượt.</p>` : ''}
        <div class="essay">${p.loose ? '' : html`<${Crop} id=${p.id + '_f'} box=${G.ESSAY.front} label="Bài làm tự luận mặt trước" onZoom=${() => zoom(p.id + '_f', rings)} />`}${C.pagesOf(p).map((t) => html`<div class="pgh" key=${t.n}><b>${t.name}</b><${Sure} label="Gỡ trang này" yes="Chạm lần nữa để gỡ" onYes=${() => dropPage(p, t.n)} /></div><${Crop} id=${`${p.id}_b${t.n}`} box=${G.ESSAY[t.side] || null} label=${'Bài làm tự luận, ' + t.name} onZoom=${() => up({ zoom: { id: `${p.id}_b${t.n}`, rings: [], full: p.loose } })} />`)}</div>
        ${(p.pg || []).filter((t) => t.f && !p.ok['pg:' + t.n]).map((t) => html`<div class="flagbox"><p>${t.f === 'khac' ? `Tờ thêm ${t.to} ghi số báo danh ${t.sbd}, khác phiếu chính.` : `Tờ thêm ${t.to} chưa tô rõ số báo danh, app gắn vào bài chụp ngay trước.`} Nhìn nét chữ xem có đúng của em này không.</p><button class="sec" onClick=${() => done('pg:' + t.n)}>Đúng của em này</button></div>`)}
        ${(p.tl.cau || []).map((k) => { const cos = (k.co || []).filter((f) => !p.ok[`tl:${k.so}:${f}`]); return html`<div class=${'cau' + (cos.length ? ' hot' : '')} key=${k.so}><h4>Câu ${k.so}<span>${fmt(k.y.reduce((s, y) => s + (C.tlPoint(p, y) || 0), 0))}/${fmt(k.y.reduce((s, y) => s + y.max, 0))}</span></h4>
          ${cos.map((f) => html`<p class="flagline">${C.CO[f][0].toUpperCase() + C.CO[f].slice(1)}${f === 'khac' && k.khac ? ': ' + k.khac : ''}</p>`)}
          ${k.lam ? html`<details open=${cos.length > 0}><summary>AI đọc được</summary><p class="chep">${k.chep || 'Không có chữ nào đọc được.'}</p></details>` : html`<p class="hint">Học sinh không làm câu này.</p>`}
          ${k.y.map((y) => { const d = C.tlPoint(p, y), st = S.cfg.step, w = (v) => { p.ov = { ...p.ov, ['y:' + y.id]: C.r2(Math.min(y.max, Math.max(0, v))) }; S2(); }; return html`<div class="yy" key=${y.id}><div><p>${mo[y.id] || 'Ý này đã bị sửa trong hướng dẫn chấm'}</p>${y.ly ? html`<small>${y.ly}</small>` : ''}${y.d2 != null && y.d2 !== y.d ? html`<small class="amb">Lượt 1 cho ${fmt(y.d)}, lượt 2 cho ${fmt(y.d2)}</small>` : ''}</div><div class="pts"><button aria-label="Bớt điểm" onClick=${() => w(d - st)}>−</button><b>${fmt(d)}<small>/${fmt(y.max)}</small></b><button aria-label="Thêm điểm" onClick=${() => w(d + st)}>+</button></div></div>`; })}
          ${cos.length ? html`<button class="sec" onClick=${() => { cos.forEach((f) => { p.ok = { ...p.ok, [`tl:${k.so}:${f}`]: 1 }; }); S2(); }}>Đã chấm lại câu ${k.so}</button>` : ''}</div>`; })}
        ${p.tl.nx ? html`<p class="hint">Nhận xét: ${p.tl.nx}</p>` : ''}${p.tl.lk ? html`<p class="hint">Lời khuyên: ${p.tl.lk}</p>` : ''}
        <div class="row">${p.tl.st === 'wait' ? html`<button class="sec" onClick=${() => { release(p.id); pump(true); }}>${C.pagesOf(p).length ? 'Đủ trang rồi, chấm luôn' : 'Không có mặt sau, chấm luôn'}</button>` : ['done', 'error', 'hold', 'pending', 'none'].includes(p.tl.st) && g.key ? html`<button class="sec" onClick=${() => regrade(p)}>${p.tl.st === 'done' ? 'Cho AI chấm lại' : 'Chấm tự luận'}</button>` : ''}
        ${p.loose ? '' : html`<${Pick} cls="sec" cap onFiles=${async (fs) => { try { up({ busy: 'Đang đọc trang…' }); const r = await scanner.scan(await toImageData(fs[0])); if (!r.ok) throw { vi: 'Không thấy đủ các ô vuông đen ở mép phiếu, chụp lại giúp tôi.' }; if (r.side === 'front') throw { vi: 'Đây là mặt trước của phiếu chính, không phải trang viết thêm.' };
          const b = await toBlob(canvasOf(r.warped), .82), P = C.pagesOf(p), id = C.normId(r.sbd && r.sbd.s), mine = [p.sbd.s, g.student && g.student.sbd].map(C.normId); let t = { k: 'b' };
          if (r.side === 'x1') t = { k: 'x1', to: r.to || nextTo(p), sbd: r.sbd.s, f: id && !/\?/.test(id) && !mine.includes(id) ? 'khac' : '' };
          if (r.side === 'x2') { const open = P.filter((x) => x.k === 'x1' && !P.some((y) => y.k === 'x2' && y.to === x.to)).pop(); t = { k: 'x2', to: open ? open.to : nextTo(p) }; }
          await attach(p, t, b, r.sharp < 60, true); pump(true); } catch (x) { oops(x); } up({ busy: '' }); }}>Chụp thêm trang<//>`}</div></section>` : ''}

      ${p.loose ? '' : html`<section><h3>Ảnh phiếu</h3><${Crop} id=${p.id + '_f'} box=${{ x: 46, y: 250, w: 704, h: 290 }} rings=${rings} label="Phần trắc nghiệm và đúng sai đã chấm" onZoom=${() => zoom(p.id + '_f', rings)} /><p class="hint">Xanh: đúng. Đỏ: sai. Nét đứt: đáp án đúng. Khung cam: cần kiểm tra. Chạm ảnh để phóng to.</p></section>`}
      <div class="row end">${order.length ? html`<button class="pri" onClick=${() => { up({ view: { t: 'paper', id: order[0].q.id } }); window.scrollTo(0, 0); }}>Bài cần kiểm tra tiếp theo (${order.length})</button>` : ''}
      <${Sure} label="Xóa bài này" onYes=${() => { S.papers[p.examId] = S.papers[p.examId].filter((q) => q.id !== p.id); Store.del('papers', p.id); photosOf(p).forEach((x) => Store.photo.del(x)); if (waiting === p.id) waiting = ''; if (S.lastId === p.id) S.lastId = ''; back(); toast('Đã xóa bài'); }} /></div></article>`;
  }
  function Zoom() {
    const z = S.zoom; useEffect(() => { const k = (e) => e.key === 'Escape' && up({ zoom: null }); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
    return html`<div class="zoom" role="dialog" aria-label="Ảnh phiếu phóng to"><button class="pri" onClick=${() => up({ zoom: null })}>Đóng ảnh</button><div>${z.u ? html`<img class="crop" src=${z.u} alt=${z.ten} />` : html`<${Crop} id=${z.id} box=${z.full ? null : { x: 0, y: 0, w: G.W, h: G.H }} rings=${z.rings} label="Ảnh phóng to" />`}</div></div>`;
  }

  // ---------------- chấm thử tự luận từ phiếu khác --------------------------------------
  const TRIAL = 'chamthu';
  async function addLoose(files) {
    const L = S.loose || (S.loose = { pages: [], per: 1, cur: 0, red: true, code: '' }); up({ busy: 'Đang mở ảnh…' });
    try {
      const list = [...files]; if (list.length > 1) list.sort((a, b) => (a.lastModified - b.lastModified) || a.name.localeCompare(b.name, 'vi', { numeric: true }));
      for (const f of list) { if (!isPDF(f) && !isImg(f)) throw { vi: 'Chỉ nhận ảnh hoặc tệp PDF quét bài làm.' }; for (const g of await readPages([f], (i, n) => up({ busy: `Đang mở trang ${i}/${n}…` }), 120)) if (g.blob) L.pages.push({ id: C.uid(), blob: g.blob, url: URL.createObjectURL(g.blob), rot: 0, box: [0.03, 0.03, 0.97, 0.97] }); }
    } catch (x) { oops(x); } up({ busy: '' });
  }
  async function looseCanvas(g, most) {                       // xoay đúng chiều, thu nhỏ nếu cần
    const im = await loadImg(g.url), t = g.rot % 2, W = t ? im.naturalHeight : im.naturalWidth, H = t ? im.naturalWidth : im.naturalHeight, k = Math.min(1, most / Math.max(W, H)), c = document.createElement('canvas');
    c.width = Math.round(W * k); c.height = Math.round(H * k); const x = c.getContext('2d', { willReadFrequently: true }); x.translate(c.width / 2, c.height / 2); x.rotate(g.rot * Math.PI / 2); x.drawImage(im, -im.naturalWidth * k / 2, -im.naturalHeight * k / 2, im.naturalWidth * k, im.naturalHeight * k); return c;
  }
  // xoá nét bút đỏ (điểm, lời phê cũ) để AI không bị ảnh hưởng: điểm ảnh ngả đỏ rõ rệt → màu giấy gần đó
  function dropRed(c) {
    const x = c.getContext('2d'), im = x.getImageData(0, 0, c.width, c.height), d = im.data, W = c.width, H = c.height, m = new Uint8Array(W * H); let n = 0;
    for (let i = 0, j = 0; j < m.length; i += 4, j++) { const o = Math.max(d[i + 1], d[i + 2]); if (d[i] > 80 && d[i] > o * 1.28 && d[i] - o > 28) { m[j] = 1; n++; } }
    if (!n) return;
    const near = new Uint8Array(m), R = 2;                     // nới 2px để lấy cả viền nhoè quanh nét đỏ
    for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) if (m[y * W + q]) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const yy = y + a, xx = q + b; if (yy >= 0 && xx >= 0 && yy < H && xx < W) near[yy * W + xx] = 1; }
    // màu giấy từng ô 48px: trung bình các điểm sáng không dính nét đỏ; ô nào không có thì mượn màu chung
    const B = 48, bw = Math.ceil(W / B), bh = Math.ceil(H / B), bg = [], all = [0, 0, 0, 0], N = (v) => (v[3] ? [v[0] / v[3], v[1] / v[3], v[2] / v[3]] : null);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { const px = []; let top = 0; for (let y = by * B; y < Math.min(H, by * B + B); y += 3) for (let q = bx * B; q < Math.min(W, bx * B + B); q += 3) { const k = y * W + q; if (near[k]) continue; const z = k * 4, l = d[z] + d[z + 1] + d[z + 2]; px.push([l, z]); if (l > top) top = l; } const v = [0, 0, 0, 0]; for (const [l, z] of px) if (l > top * 0.93) for (let h = 0; h < 4; h++) { const t = h < 3 ? d[z + h] : 1; v[h] += t; all[h] += t; } bg.push(N(v)); }
    const base = N(all) || [250, 250, 250];
    for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) {
      const k = y * W + q; if (!near[k]) continue; const z = k * 4, g = bg[(y / B | 0) * bw + (q / B | 0)] || base;
      // giữ nét mực xanh, chì đi sát hoặc đè lên nét đỏ: tối và không ngả đỏ
      if (!m[k] && d[z] + d[z + 1] + d[z + 2] < (g[0] + g[1] + g[2]) * 0.72 && d[z] < Math.max(d[z + 1], d[z + 2]) * 1.12) continue;
      d[z] = g[0]; d[z + 1] = g[1]; d[z + 2] = g[2];
    }
    x.putImageData(im, 0, 0);
  }
  async function runLoose() {
    const L = S.loose, e = S.exams.find((x) => x.id === S.examId), n = L.pages.length / L.per; up({ busy: 'Đang chuẩn bị bài…' });
    try {
      let c = S.classes.find((x) => x.id === TRIAL); if (!c) { c = { id: TRIAL, trial: true, name: 'Chấm thử', students: [] }; S.classes.push(c); }
      const used = new Set(papersOf(e.id, TRIAL).map((p) => p.student)), code = L.code || (e.codes[0] && e.codes[0].code) || '1'; S.papers[e.id] = S.papers[e.id] || [];
      for (let i = 0; i < n; i++) {
        let st = c.students.find((s) => !used.has(s.id)); if (!st) { const k = c.students.length + 1; st = { id: 'thu' + C.uid() + k, stt: k, sbd: String(k).padStart(2, '0'), name: 'Bài ' + String(k).padStart(2, '0'), birth: '' }; c.students.push(st); } used.add(st.id);
        const p = { id: C.uid(), loose: true, examId: e.id, classId: TRIAL, student: st.id, at: Date.now() + i, sbd: { s: '', f: '' }, made: { s: code, f: '' }, code, tn: [], ds: [], ov: {}, ok: {}, pages: L.per, pg: [], tl: { st: 'pending' } };
        for (let k = 0; k < L.per; k++) {
          const g = L.pages[i * L.per + k], src = await looseCanvas(g, 2600), [x0, y0, x1, y1] = g.box, o = document.createElement('canvas'), w = (x1 - x0) * src.width, h = (y1 - y0) * src.height; o.width = Math.round(w); o.height = Math.round(h); o.getContext('2d', { willReadFrequently: true }).drawImage(src, x0 * src.width, y0 * src.height, w, h, 0, 0, o.width, o.height);
          if (L.red) dropRed(o); await Store.photo.put(`${p.id}_b${k + 1}`, await toBlob(o, 0.88)); p.pg.push({ k: 'l', n: k + 1 });
        }
        S.papers[e.id].push(p); save('papers', p); up({ busy: `Đang chuẩn bị bài ${i + 1}/${n}…` });
      }
      save('classes', c); L.pages.forEach((g) => URL.revokeObjectURL(g.url)); S.loose = null; S.classId = TRIAL; S.lastId = ''; remember(); up({ busy: '', view: null, tab: 'cham', filter: 'all' }); window.scrollTo(0, 0); pump(true);
    } catch (x) { up({ busy: '' }); oops(x); }
  }
  function Cropper({ g }) {
    const cv = useRef(), wrap = useRef(), b = g.box;
    useEffect(() => { let on = true; looseCanvas(g, 1400).then((c) => { const t = cv.current; if (!on || !t) return; t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); }, () => {}); return () => { on = false; }; }, [g.id, g.rot]);
    const move = (i, dx, dy) => { const M = 0.08, n = b.slice(); if (i === 4) { const w = b[2] - b[0], h = b[3] - b[1]; n[0] = Math.min(1 - w, Math.max(0, b[0] + dx)); n[1] = Math.min(1 - h, Math.max(0, b[1] + dy)); n[2] = n[0] + w; n[3] = n[1] + h; } else { const X = i === 1 || i === 2 ? 2 : 0, Y = i > 1 ? 3 : 1; n[X] = X ? Math.min(1, Math.max(b[0] + M, b[2] + dx)) : Math.max(0, Math.min(b[2] - M, b[0] + dx)); n[Y] = Y === 3 ? Math.min(1, Math.max(b[1] + M, b[3] + dy)) : Math.max(0, Math.min(b[3] - M, b[1] + dy)); } for (let k = 0; k < 4; k++) b[k] = n[k]; draw(); };
    const drag = (i) => (ev) => { ev.preventDefault(); ev.stopPropagation(); const t = ev.currentTarget, R = wrap.current.getBoundingClientRect(); let x = ev.clientX, y = ev.clientY; t.setPointerCapture(ev.pointerId); t.onpointermove = (q) => { move(i, (q.clientX - x) / R.width, (q.clientY - y) / R.height); x = q.clientX; y = q.clientY; }; t.onpointerup = t.onpointercancel = () => { t.onpointermove = null; }; };
    const key = (i) => (ev) => { const d = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01] }[ev.key]; if (d) { ev.preventDefault(); move(i, ...d); } };
    return html`<div class="crp" ref=${wrap}><canvas ref=${cv} role="img" aria-label="Trang bài làm"></canvas><div class="sel" style=${`left:${b[0] * 100}%;top:${b[1] * 100}%;width:${(b[2] - b[0]) * 100}%;height:${(b[3] - b[1]) * 100}%`} onPointerDown=${drag(4)}>${['trên trái', 'trên phải', 'dưới phải', 'dưới trái'].map((t, i) => html`<button class=${'h' + i} aria-label=${`Góc ${t} của khung, dùng phím mũi tên để chỉnh`} onPointerDown=${drag(i)} onKeyDown=${key(i)}></button>`)}</div></div>`;
  }
  function Loose() {
    const L = S.loose || { pages: [], per: 1, cur: 0, red: true, code: '' }, e = S.exams.find((x) => x.id === S.examId), g = L.pages[Math.min(L.cur, L.pages.length - 1)], cur = g ? L.pages.indexOf(g) : 0, n = L.pages.length / L.per, whole = Number.isInteger(n), hasR = e && (Object.values(e.rubrics || {}).some((x) => x.length)), set = (o) => { S.loose = Object.assign(L, o); draw(); };
    return html`<article><div class="lede"><h2>Chấm thử phần tự luận</h2><p>Dùng bài làm trên phiếu hay giấy thi bất kỳ. App chỉ chấm tự luận, không đọc phần trắc nghiệm.</p></div>
      <section><h3>1. Đề và hướng dẫn chấm</h3><label class="fld" for="lo-e"><span>Bài kiểm tra</span><select id="lo-e" value=${S.examId} onChange=${(ev) => openExam(ev.target.value)}><option value="">Chọn bài</option>${coTen(S.exams, S.examId).map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></label>
        ${e && !hasR ? html`<p class="warn">Bài này chưa có hướng dẫn chấm tự luận. <button class="txt" onClick=${() => go({ t: 'exam', id: e.id })}>Thêm hướng dẫn chấm</button></p>` : ''}
        ${e && e.codes.length > 1 && e.codes.some((c) => (e.rubrics[c.code] || []).length) ? html`<label class="fld" for="lo-c"><span>Mã đề của các bài này</span><select id="lo-c" value=${L.code || e.codes[0].code} onChange=${(ev) => set({ code: ev.target.value })}>${e.codes.map((c) => html`<option value=${c.code}>${c.code}</option>`)}</select></label>` : ''}
        <${Pick} cls="sec" multi accept=${ACC} onFiles=${(f) => importExam(f)}>Tải đề và đáp án của đợt thi đó<//></section>
      <section><h3>2. Ảnh bài làm ${L.pages.length ? html`<span>${L.pages.length} trang</span>` : ''}</h3><div class="row"><${Pick} cls=${g ? 'sec' : 'pri'} multi accept="image/*,.pdf,application/pdf" disabled=${!!S.busy} onFiles=${addLoose}>Chọn ảnh hoặc PDF quét<//><${Pick} cls="sec" cap disabled=${!!S.busy} onFiles=${addLoose}>Chụp từng trang<//></div><p class="hint">Xếp đúng thứ tự: hết các trang của em này rồi mới đến em khác.</p></section>
      ${g ? html`<section><h3>3. Khoanh phần tự luận <span>trang ${cur + 1}/${L.pages.length}</span></h3><p class="hint">Kéo bốn góc để khung chỉ ôm phần tự luận. Để họ tên ở ngoài khung, vì phần trong khung sẽ gửi cho AI.</p>
        <${Cropper} g=${g} key=${g.id} />
        <div class="row"><button class="sec" disabled=${!cur} onClick=${() => set({ cur: cur - 1 })}>Trang trước</button><button class="sec" disabled=${cur >= L.pages.length - 1} onClick=${() => set({ cur: cur + 1 })}>Trang sau</button><button class="sec" onClick=${() => { g.rot = (g.rot + 1) % 4; g.box = [0.03, 0.03, 0.97, 0.97]; draw(); }}>Xoay</button><${Sure} label="Bỏ trang này" yes="Chạm lần nữa để bỏ" onYes=${() => { URL.revokeObjectURL(g.url); set({ pages: L.pages.filter((x) => x !== g), cur: Math.max(0, cur - 1) }); }} /></div>
        ${L.pages.length > 1 ? html`<button class="sec" onClick=${() => { L.pages.forEach((x, i) => { if (i % L.per === cur % L.per) { x.box = g.box.slice(); x.rot = g.rot; } }); draw(); toast(L.per > 1 ? `Đã áp dụng cho trang ${cur % L.per + 1} của mọi bài` : 'Đã áp dụng cho mọi trang'); }}>Dùng khung này cho ${L.per > 1 ? `trang ${cur % L.per + 1} của mọi bài` : 'mọi trang'}</button>` : ''}</section>
      <section><h3>4. Chia bài</h3><${Num} id="lo-n" label="Số trang mỗi em" min=${1} max=${8} v=${L.per} set=${(v) => set({ per: v })} /><${Check} id="lo-r" v=${L.red} set=${(v) => set({ red: v })}>Xóa nét bút đỏ của giáo viên, để AI không nhìn theo điểm cũ<//>
        ${whole ? html`<p class="good">${L.pages.length} trang = ${n} bài.</p>` : html`<p class="warn">${L.pages.length} trang không chia đều cho ${L.per} trang mỗi em. Thêm hoặc bỏ trang cho đủ.</p>`}
        <button class="pri wide" disabled=${!whole || !n || !e || !hasR || !!S.busy} onClick=${runLoose}>Chấm thử ${whole ? n : ''} bài</button></section>` : ''}</article>`;
  }
  function Trial({ e, c, ps }) {
    const list = ps.map((p) => { const g = C.grade(p, e, c); return { p, g, ai: g.total, gv: p.gv }; }).sort((a, b) => a.p.at - b.p.at), k = C.compare(list), max = C.maxAll(e, e.codes[0].code);
    return html`<${Pickers} />${k ? html`<div class="sum"><div><b>${fmt(k.mean)}</b><span>lệch trung bình</span></div><div><b>${k.near}/${k.n}</b><span>bài lệch từ 0,25 trở xuống</span></div><div class=${k.max > 0.5 ? 'amb' : ''}><b>${fmt(k.max)}</b><span>lệch nhiều nhất</span></div></div><p class="hint">${Math.abs(k.bias) < 0.05 ? 'AI không thiên về cao hay thấp.' : `Trung bình AI chấm ${k.bias > 0 ? 'cao' : 'thấp'} hơn thầy cô ${fmt(Math.abs(k.bias))} điểm.`}</p>` : html`<p class="good">Nhập điểm tự luận thầy cô đã chấm tay vào cột bên phải, app sẽ tính độ lệch.</p>`}
      ${list.length ? html`<div class="scroll"><table><thead><tr><th class="l">Bài</th><th>AI</th><th>Thầy cô</th><th>Lệch</th></tr></thead><tbody>${list.map(({ p, g, ai, gv }) => { const d = ai != null && gv != null ? C.r2(ai - gv) : null; return html`<tr key=${p.id}><td class="l"><button class="lnk go" onClick=${() => go({ t: 'paper', id: p.id })}>${g.student ? g.student.name : '?'}</button>${g.issues.length ? html`<small class="amb">cần xem</small>` : ''}</td><td>${ai == null ? '…' : fmt(ai)}</td><td><input class="gv" inputmode="decimal" aria-label=${`Điểm thầy cô chấm ${g.student ? g.student.name : ''}`} value=${gv == null ? '' : String(gv).replace('.', ',')} onChange=${(ev) => { const t = ev.target.value.trim(); if (t) p.gv = C.r2(Math.min(max, Math.max(0, num(t)))); else delete p.gv; save('papers', p); }} /></td><td class=${d != null && Math.abs(d) > 0.5 ? 'amb' : ''}><b>${d == null ? '' : (d > 0 ? '+' : '') + fmt(d)}</b></td></tr>`; })}</tbody></table></div><p class="hint">Tính trên thang ${fmt(max)} điểm của phần tự luận. Chạm tên bài để xem AI đọc và chấm từng ý.</p>` : html`<p class="empty">Chưa có bài chấm thử nào cho đề này.</p>`}
      <button class="sec" onClick=${() => go({ t: 'loose' })}>Thêm bài chấm thử</button>`;
  }

  // ---------------- tab Điểm --------------------------------------------------------
  function Diem() {
    const e = exam(), c = cls(); if (!S.exams.length || !S.classes.length) return html`<p class="empty">Cần có lớp và bài kiểm tra thì mới có bảng điểm.</p>`;
    if (!e || !c) return html`<${Pickers} /><p class="empty">Chọn bài kiểm tra và lớp để xem điểm.</p>`;
    if (c.trial) return html`<${Trial} e=${e} c=${c} ps=${papersOf(e.id, c.id)} />`;
    const ps = papersOf(e.id, c.id), rs = C.rows(ps, e, c), st = C.stats(ps, e, c), a = { exam: e, cls: c, papers: ps, cfg: S.cfg }, top = Math.max(1, ...st.bands.map((b) => b.c)), chk = rs.filter((r) => r.star).length;
    return html`<${Pickers} />
      <div class="sum"><div><b>${fmt(st.avg)}</b><span>điểm trung bình</span></div><div><b>${st.n}/${c.students.length}</b><span>bài đã chụp</span></div><div class=${chk ? 'amb' : ''}><b>${chk}</b><span>cần kiểm tra</span></div></div>
      <div class="row"><button class="pri" disabled=${!ps.length} onClick=${() => doExport(() => Export.classPDF(a), 'Đang tạo PDF…')}><${Icon} n="down" />PDF bảng điểm</button><button class="sec" disabled=${!ps.length} onClick=${() => doExport(() => Export.classXLSX(a), 'Đang tạo Excel…')}>Excel</button><button class="sec" disabled=${!ps.length} onClick=${() => doExport(() => Export.detailPDF({ ...a, getPhoto: Store.photo.get, onStep: (i, n) => up({ busy: `Đang ghép bài ${i}/${n}…` }) }), 'Đang tạo PDF chi tiết…')}>PDF chi tiết từng em</button></div>
      ${chk && ps.length ? html`<p class="hint">Bài còn mục cần kiểm tra có dấu * cạnh điểm trong tệp xuất.</p>` : ''}
      <div class="scroll"><table><thead><tr><th>SBD</th><th class="l">Họ và tên</th>${e.nTN ? html`<th>Phần I</th>` : ''}${e.nDS ? html`<th>Phần II</th>` : ''}<th>Phần III</th><th>Tổng</th></tr></thead><tbody>${rs.map((r) => html`<tr class=${r.p ? 'tap' : 'no'} onClick=${() => r.p && go({ t: 'paper', id: r.p.id })}><td>${r.s ? r.s.sbd : (r.p.sbd.s || '?')}</td><td class="l">${r.p ? html`<button class="lnk">${r.s ? r.s.name : 'Chưa rõ học sinh'}</button>` : r.s.name}</td>${r.g && r.g.key ? html`${e.nTN ? html`<td>${fmt(r.g.tnP)}</td>` : ''}${e.nDS ? html`<td>${fmt(r.g.dsP)}</td>` : ''}<td>${r.g.tlP == null ? '…' : fmt(r.g.tlP)}</td><td class=${r.star ? 'amb' : ''}><b>${r.g.total == null ? '–' : fmt(r.g.total)}${r.star ? '*' : ''}</b></td>` : html`<td colspan=${2 + !!e.nTN + !!e.nDS} class="mut">${r.p ? 'cần chọn mã đề *' : 'chưa có bài'}</td>`}</tr>`)}</tbody></table></div>
      ${st.done ? html`<section><h3>Phân bố điểm</h3><div class="bars">${st.bands.map((b) => html`<div><span>${b.n}</span><i><u style=${`width:${b.c * 100 / top}%`}></u></i><b>${b.c}</b></div>`)}</div></section>` : ''}
      ${st.hard.length ? html`<section><h3>Câu sai nhiều nhất</h3><ul class="hard">${st.hard.map((h) => html`<li><span>${h.n}</span><b>${h.w}/${h.t} bài sai</b></li>`)}</ul></section>` : ''}`;
  }

  // ---------------- tab Đề ------------------------------------------------------------
  const newExam = () => { S.draft = { tay: true, e: { id: C.uid(), name: '', subject: '', date: '', nTN: 0, nDS: 0, pTN: 0.25, pDS: 0.25, codes: [], rubrics: { '*': [] }, oneSide: false }, notes: [], pics: [], old: '' }; go({ t: 'draft' }); };
  const De = () => html`<div class="finder slim"><i></i><i></i><i></i><i></i><p class="lead">Tạo bài từ tệp đề</p><p>Tệp PDF gồm đề và đáp án. App đọc đáp án từng mã đề, hướng dẫn chấm và điểm từng phần.</p><${Pick} cls="pri shot" multi accept=${ACC} onFiles=${(f) => importExam(f)}><${Icon} n="up" />Tải đề và đáp án<//></div>
    <div class="row"><button class="sec" onClick=${() => (S.draft && S.draft.tay ? go({ t: 'draft' }) : S.draft ? up({ ask: { t: 'Còn một khung điểm đang duyệt dở', sub: `${S.draft.e.name} chưa lưu. Tự nhập khung điểm mới thì bản đó sẽ mất.`, yes: 'Bỏ bản đó', no: 'Quay lại', on: newExam } }) : newExam())}>Tự nhập khung điểm</button></div>
    <section class="print"><h3>In phiếu làm bài</h3><div class="row">${[['Phiếu 2 trang', 'Phieu_lam_bai_2_trang.pdf', ['front', 'back']], ['Phiếu 4 trang', 'Phieu_lam_bai_4_trang.pdf', ['front', 'back', 'x1', 'x2']], ['Chỉ tờ làm thêm', 'To_lam_them.pdf', ['x1', 'x2']]].map(([t, n, sd]) => html`<button class="sec" onClick=${() => doExport(() => Export.sheetPDF(null, n, sd), 'Đang tạo phiếu…')}>${t}</button>`)}</div><p class="hint">Phiếu 4 trang gồm phiếu chính và một tờ làm thêm. Em nào vẫn hết chỗ thì phát thêm tờ làm thêm, tối đa 3 tờ.</p></section>
    ${S.exams.length ? html`<ul class="exams">${S.exams.map((e) => html`<li key=${e.id}><button class="main" onClick=${() => go({ t: 'exam', id: e.id })}><span class="nm"><b>${e.name || 'Chưa đặt tên'}</b><small>${[e.subject, e.codes.length ? `mã ${e.codes.map((c) => c.code).join(', ')}` : 'chưa có đáp án'].filter(Boolean).join(', ')}</small></span><span class=${'pt ' + (C.maxAll(e, e.codes[0] && e.codes[0].code) === 10 ? '' : 'kt')}>${fmt(C.maxAll(e, e.codes[0] && e.codes[0].code))} điểm</span><${Bar} e=${e} code=${e.codes[0] && e.codes[0].code} /></button><${X} label=${`Xóa đề ${e.name || 'chưa đặt tên'}`} on=${() => xoaDe(e)} /></li>`)}</ul>` : html`<p class="empty">Chưa có bài kiểm tra nào.</p>`}`;

  // ---------------- khung điểm ---------------------------------------------------------
  const partsOf = (e, code) => [['p1', 'Phần I. Trắc nghiệm', C.maxTN(e), `${e.nTN} câu × ${fmt(e.pTN)} điểm`], ['p2', 'Phần II. Đúng sai', C.maxDS(e), `${e.nDS} câu × 4 ý × ${String(e.pDS).replace('.', ',')} điểm`], ['p3', 'Phần III. Tự luận', C.rubricMax(C.rubricOf(e, code)), `${C.rubricOf(e, code).length} câu theo hướng dẫn chấm`]].filter((p) => p[2] > 0);
  const Bar = ({ e, code }) => { const t = Math.max(10, C.maxAll(e, code)); return html`<span class="bar" aria-hidden="true">${partsOf(e, code).map(([k, , v]) => html`<i class=${k} style=${`width:${v * 100 / t}%`}></i>`)}</span>`; };
  function Frame({ e, code }) {
    const m = C.maxAll(e, code), rb = C.rubricOf(e, code); if (!m) return '';
    return html`<section class="frame"><div class="ftop"><h3>Khung điểm${e.codes.length > 1 && code ? ` mã ${code}` : ''}</h3><output class=${m === 10 ? '' : 'amb'}>${fmt(m)}<small>điểm</small></output></div><${Bar} e=${e} code=${code} />
      <ul>${partsOf(e, code).map(([k, n, v, sub]) => html`<li class=${k}><span><b>${n}</b><small>${sub}</small></span><strong>${fmt(v)}</strong></li>${k === 'p3' ? html`<li class="subs">${rb.map((c) => html`<span>Câu ${c.so}<b>${fmt(c.y.reduce((s, y) => s + y.diem, 0))}</b></span>`)}</li>` : ''}`)}</ul>
      ${m === 10 ? '' : html`<p class="warn">Tổng đang là ${fmt(m)} điểm, khác 10. Kiểm tra số câu và điểm từng phần.</p>`}</section>`;
  }
  function Source({ id, n, name, fresh }) {
    if (!n) return '';
    return html`<details class="src" open=${!!fresh}><summary>Xem tệp gốc: ${name} (${n} trang)</summary><div>${Array.from({ length: n }, (_, i) => html`<${Crop} id=${`src_${id}_${fresh ? 'new' : ''}${i}`} box=${null} label=${`Trang ${i + 1} của tệp đề`} onZoom=${() => up({ zoom: { id: `src_${id}_${fresh ? 'new' : ''}${i}`, full: 1, rings: [] } })} />`)}</div><p class="hint">Chạm vào trang để phóng to.</p></details>`;
  }
  function Reading() {
    const r = S.read, [, t] = useState(0); useEffect(() => { const h = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(h); }, []); if (!r) return '';
    const sec = Math.round((Date.now() - r.at) / 1000);
    return html`<div class="reading" role="status"><p class="lead">${r.t}…</p><p>${r.name}</p><ol>${['Mở tệp', 'AI đọc đáp án và điểm', 'Dựng khung điểm'].map((x, i) => html`<li class=${i < r.k ? 'ok' : i === r.k ? 'on' : ''}>${x}</li>`)}</ol><p class="hint">Đã chạy ${sec} giây. ${r.k === 1 ? 'Bước này thường mất từ nửa phút đến vài phút, đừng đóng trang.' : ''}</p><button class="sec" onClick=${() => { readNo++; up({ read: null, view: null }); }}>Dừng lại</button></div>`;
  }
  function Draft() {
    const d = S.draft; if (!d) return html`<p class="empty">Không còn bản nháp nào.</p>`;
    if (d.tay) { const thieu = !(d.e.name || '').trim() ? 'Nhập tên bài kiểm tra.' : !(C.maxAll(d.e, d.e.codes[0] && d.e.codes[0].code) > 0) ? 'Nhập số câu hoặc hướng dẫn chấm để có điểm.' : ''; return html`<${Exam} e0=${d.e} key=${d.e.id} /><div class="stick"><button class="pri" onClick=${() => (thieu ? toast(thieu, true) : saveDraft())}>Lưu khung điểm</button><button class="txt danger" onClick=${back}>Bỏ</button></div>`; }
    return html`<div class="lede"><h2>${d.e.name}</h2><p>App vừa dựng khung điểm từ tệp. Đối chiếu với tệp gốc, sửa chỗ sai rồi lưu.</p></div>
      ${d.notes.length ? html`<section class="need box"><h3>Cần thầy cô xem (${d.notes.length})</h3><ul class="flags">${d.notes.map((n) => html`<li>${n}</li>`)}</ul></section>` : html`<p class="good">${S.cfg.two ? 'Hai lượt đọc khớp nhau, tổng đủ 10 điểm. Thầy cô vẫn nên dò nhanh bảng đáp án.' : 'Tổng đủ 10 điểm. Thầy cô dò lại bảng đáp án trước khi lưu.'}</p>`}
      <${Exam} e0=${d.e} /><div class="stick"><button class="pri" onClick=${saveDraft}>Lưu khung điểm này</button><${Sure} label="Bỏ" yes="Chạm lần nữa để bỏ" onYes=${() => { for (let i = 0; i < d.pics.length; i++) Store.photo.del(`src_${d.e.id}_new${i}`); S.draft = null; up({ view: d.old ? { t: 'exam', id: d.old } : null }); }} /></div>`;
  }

  function KeyGrid({ e, k, S2 }) {
    const tn = (k.tn || '').padEnd(e.nTN, '-'), chk = e.chk || {}, seen = (x) => { if (e.chk) delete e.chk[`${k.code}|${x}`]; };
    return html`${e.nTN ? html`<h4>Trắc nghiệm</h4><label class="fld" for=${'kt' + k.code}><span>Gõ hoặc dán cả dãy, ví dụ ABCDA…</span><input id=${'kt' + k.code} class="mono" value=${(k.tn || '').replace(/-+$/, '')} autocapitalize="characters" autocomplete="off" onChange=${(ev) => { k.tn = C.parseTN(ev.target.value, e.nTN); S2(); }} /></label>
      <div class="kg">${Array.from({ length: e.nTN }, (_, q) => html`<div role="group" class=${chk[`${k.code}|tn${q}`] ? 'ask' : ''} aria-label=${`Câu ${q + 1}${chk[`${k.code}|tn${q}`] ? ', đọc chưa chắc' : ''}`}><span>${q + 1}</span>${C.LETTER.map((l) => html`<button aria-pressed=${tn[q] === l} onClick=${() => { const a = tn.split(''); a[q] = a[q] === l && !chk[`${k.code}|tn${q}`] ? '-' : l; seen('tn' + q); k.tn = a.join('').slice(0, 30); S2(); }}>${l}</button>`)}</div>`)}</div>` : ''}
      ${e.nDS ? html`<h4>Đúng sai</h4><div class="kd">${Array.from({ length: e.nDS }, (_, q) => html`<div role="group" aria-label=${`Câu ${q + 1}`}><span>Câu ${q + 1}</span>${[0, 1, 2, 3].map((y) => { const r = ((k.ds || [])[q] || '----').split(''); const n = r[y] === 'Đ' ? 'S' : r[y] === 'S' ? '-' : 'Đ'; return html`<button class=${(r[y] === 'Đ' ? 'd' : r[y] === 'S' ? 's' : '') + (chk[`${k.code}|ds${q}${'abcd'[y]}`] ? ' ask' : '')} aria-label=${`Ý ${'abcd'[y]}: ${r[y] === 'Đ' ? 'Đúng' : r[y] === 'S' ? 'Sai' : 'chưa chọn'}`} onClick=${() => { const id = `ds${q}${'abcd'[y]}`; if (chk[`${k.code}|${id}`]) { seen(id); S2(); return; } r[y] = n; k.ds = Array.from({ length: e.nDS }, (_, i) => (k.ds || [])[i] || '----'); k.ds[q] = r.join(''); S2(); }}><small>${'abcd'[y]}</small>${r[y] === '-' ? '·' : r[y]}</button>`; })}</div>`)}</div><p class="hint">Chạm vào từng ý để đổi Đúng, Sai.</p>` : ''}${Object.keys(chk).some((x) => x.startsWith(k.code + '|')) ? html`<p class="flagline">Ô khoanh cam: hai lượt đọc ra khác nhau. Trắc nghiệm: chạm đáp án đúng. Đúng sai: chạm một lần để xác nhận, chạm nữa để đổi.</p>` : ''}`;
  }
  async function importRubric(e, where, files, text, S2) {
    up({ busy: 'AI đang đọc hướng dẫn chấm…' });
    try {
      let t = text || '', imgs = [];
      for (const pg of await readPages(files || [])) { if (pg.text) t += '\n' + pg.text; if (pg.blob) imgs.push(pg.blob); } if (imgs.length > AI.maxImages()) throw { vi: `Tệp có ${imgs.length} trang, mỗi lần chỉ đọc được ${AI.maxImages()} trang. Tách riêng phần hướng dẫn chấm.` };
      const r = await AI.ask(AI.RUBRIC_PROMPT + (t ? `\n\nNỘI DUNG TÀI LIỆU:\n"""\n${t.slice(0, 40000)}\n"""` : ''), imgs.slice(0, AI.maxImages()), true);
      const cau = ((r && r.cau) || []).map((c) => ({ so: String(c.so || '').replace(/^câu\s*/i, '').slice(0, 8), kt: String(c.kien_thuc || '').trim().slice(0, 80), y: (c.y || []).map((y) => ({ id: C.uid() + Math.random().toString(36).slice(2, 5), mota: String(y.noi_dung || '').slice(0, 2000), diem: C.r2(Math.max(0, num(y.diem))) })) })).filter((c) => c.so && c.y.length);
      if (!cau.length) throw { vi: 'Không tìm thấy phần tự luận trong tài liệu này.' };
      e.rubrics[where] = cau; S2(); toast(`Đã nhập ${cau.length} câu. Đối chiếu lại nội dung và điểm từng ý.`);
    } catch (x) { oops(x); } up({ busy: '' });
  }
  function Rubric({ e, S2 }) {
    const [w, setW] = useState('*'), [paste, setP] = useState(null), rb = e.rubrics[w] || [], tot = C.rubricMax(rb);
    const addC = () => { e.rubrics[w] = [...rb, { so: String(rb.length + 1), y: [{ id: C.uid(), mota: '', diem: 0.5 }] }]; S2(); };
    return html`<section><h3>Hướng dẫn chấm tự luận <span>${fmt(tot)} điểm</span></h3>
      ${e.codes.length > 1 ? html`<div class="tabs" role="group" aria-label="Áp dụng cho mã đề">${['*', ...e.codes.map((c) => c.code)].map((c) => html`<button aria-pressed=${w === c} onClick=${() => setW(c)}>${c === '*' ? 'Dùng chung' : 'Mã ' + c}${c !== '*' && !(e.rubrics[c] || []).length ? '' : ''}</button>`)}</div>${w !== '*' && !rb.length ? html`<p class="hint">Mã ${w} đang dùng hướng dẫn chung. Chỉ nhập ở đây nếu câu tự luận của mã này khác.</p>` : ''}` : ''}
      <div class="row"><${Pick} cls="sec" multi accept=${ACC} disabled=${!!S.busy} onFiles=${(f) => importRubric(e, w, f, '', S2)}>Nhập từ PDF, Word, ảnh<//><button class="sec" onClick=${() => setP(paste == null ? '' : null)}>Dán văn bản</button></div>
      ${paste != null ? html`<label class="fld" for="rb-p"><span>Dán phần hướng dẫn chấm tự luận</span><textarea id="rb-p" rows="5" value=${paste} onInput=${(ev) => setP(ev.target.value)}></textarea></label><button class="pri" disabled=${!paste.trim() || S.busy} onClick=${async () => { await importRubric(e, w, [], paste, S2); setP(null); }}>Tách thành từng ý</button>` : ''}
      <p class="hint">Công thức soạn bằng MathType trong Word có thể không đọc được. Khi đó chụp ảnh trang hướng dẫn chấm.</p>
      ${rb.map((c, i) => html`<div class="cau" key=${i}><div class="row"><label class="so" for=${`so${w}${i}`}>Câu <input id=${`so${w}${i}`} value=${c.so} onInput=${(ev) => { c.so = ev.target.value.trim(); S2(); }} /></label><span class="grow"></span><b>${fmt(c.y.reduce((s, y) => s + y.diem, 0))} điểm</b></div>
        ${c.y.map((y, j) => html`<div class="yy ed" key=${y.id}><textarea aria-label=${`Câu ${c.so} ý ${j + 1}`} rows="2" placeholder="Nội dung cần đạt" value=${y.mota} onInput=${(ev) => { y.mota = ev.target.value; S2(1); }}></textarea><div><input aria-label="Điểm của ý" inputmode="decimal" value=${String(y.diem).replace('.', ',')} onChange=${(ev) => { y.diem = C.r2(Math.max(0, num(ev.target.value))); S2(); }} /><button class="txt danger" onClick=${() => { c.y = c.y.filter((z) => z !== y); if (!c.y.length) e.rubrics[w] = rb.filter((z) => z !== c); S2(); }}>Xóa ý</button></div></div>`)}
        <button class="txt" onClick=${() => { c.y.push({ id: C.uid(), mota: '', diem: 0.25 }); S2(); }}>Thêm ý</button></div>`)}
      <button class="sec" onClick=${addC}>Thêm câu tự luận</button></section>`;
  }
  // xóa trắng tên rồi thoát ra: giữ tên cũ, để danh sách không có dòng "Chưa đặt tên"
  const giuTen = (kind, o, on) => { const cu = useRef(o && o.name).current; useEffect(() => () => { if (on && o && cu && !(o.name || '').trim() && S[kind].includes(o)) { o.name = cu; save(kind, o); } }, []); };
  function Exam({ id, e0 }) {
    const e = e0 || S.exams.find((x) => x.id === id), [code, setC] = useState(''), [cur, setCur] = useState(0); giuTen('exams', e, !e0); if (!e) return '';
    const S2 = () => { if (!e0) return save('exams', e, true); if (S.draft && S.draft.tay) Store.local.put('nhap', coNoiDung(e) ? e : null); draw(); }, k = e.codes[Math.min(cur, e.codes.length - 1)], has = !e0 && (S.papers[e.id] || []).length, dec = (f) => (ev) => { const v = num(ev.target.value); if (v > 0) e[f] = Math.round(v * 1000) / 1000; S2(); };
    const addCode = (v, extra) => { const n = String(v || '').replace(/\D/g, '').slice(0, 4); if (!n) return toast('Mã đề gồm 1 đến 4 chữ số.', true); let x = e.codes.find((c) => C.normId(c.code) === C.normId(n)); if (!x) { x = { code: n, tn: '', ds: [] }; e.codes.push(x); } Object.assign(x, extra || {}); setCur(e.codes.indexOf(x)); setC(''); S2(); };
    return html`<article>
      <${Frame} e=${e} code=${k && k.code} />
      <${Source} id=${e.id} n=${e.src && e.src.n} name=${e.src && e.src.name} fresh=${!!e0} />
      <section><h3>Thông tin</h3><${Txt} id="ex-n" label="Tên bài kiểm tra" ph="Giữa học kì I, Toán 8" v=${e.name} set=${(v) => { e.name = v; S2(); }} /><${Txt} id="ex-s" label="Môn" ph="Toán" v=${e.subject} set=${(v) => { e.subject = v; S2(); }} />
        <${Num} id="ex-tn" label="Số câu trắc nghiệm" min=${0} max=${30} v=${e.nTN} set=${(v) => { e.nTN = v; S2(); }} /><${Num} id="ex-ds" label="Số câu đúng sai" min=${0} max=${10} v=${e.nDS} set=${(v) => { e.nDS = v; S2(); }} />
        <div class="pickers">${e.nTN ? html`<label for="ex-p1"><span>Điểm mỗi câu trắc nghiệm</span><input id="ex-p1" inputmode="decimal" value=${String(e.pTN).replace('.', ',')} onChange=${dec('pTN')} /></label>` : ''}${e.nDS ? html`<label for="ex-p2"><span>Điểm mỗi ý đúng sai</span><input id="ex-p2" inputmode="decimal" value=${String(e.pDS).replace('.', ',')} onChange=${dec('pDS')} /></label>` : ''}</div>
        <label class="fld" for="ex-pg"><span>Phần tự luận học sinh viết mấy trang</span><select id="ex-pg" value=${e.oneSide ? '1' : e.multi ? '3' : '2'} onChange=${(ev) => { e.oneSide = ev.target.value === '1'; e.multi = ev.target.value === '3'; S2(); }}><option value="1">Chỉ mặt trước</option><option value="2">Mặt trước và mặt sau</option><option value="3">Nhiều em dùng tờ làm thêm (từ 3 trang)</option></select></label>
        <p class="hint">${e.multi ? 'App chờ đủ các tờ của một em rồi mới chấm tự luận. Chụp phiếu em kế tiếp là bài trước tự chấm.' : e.oneSide ? 'App chấm tự luận ngay sau khi chụp mặt trước.' : 'App chấm tự luận ngay sau khi chụp mặt sau. Em nào có tờ làm thêm, chụp tiếp thì app chấm lại đủ trang.'}</p></section>
      <section><h3>Đáp án từng mã đề</h3>${e.codes.length ? html`<div class="tabs" role="group" aria-label="Mã đề">${e.codes.map((c, i) => html`<button aria-pressed=${c === k} onClick=${() => setCur(i)}>${c.code}</button>`)}</div>` : html`<p class="hint">Thêm mã đề đầu tiên. Nếu cả lớp dùng chung một đề, học sinh không cần tô mã đề.</p>`}
        <div class="row"><label class="so grow" for="ex-c">Mã đề mới <input id="ex-c" inputmode="numeric" value=${code} placeholder="101" onInput=${(ev) => setC(ev.target.value)} /></label><button class="sec" onClick=${() => addCode(code)}>Thêm</button></div>
        <${Pick} cls="sec" cap disabled=${!!S.busy} onFiles=${async (fs) => { up({ busy: 'Đang đọc phiếu đáp án…' }); try { const r = await scanner.scan(await toImageData(fs[0])); if (!r.ok || r.side !== 'front') throw { vi: 'Không đọc được mặt trước của phiếu đáp án, chụp lại giúp tôi.' }; const cc = r.made.s.replace(/\?/g, '') || (k && k.code) || '101'; addCode(cc, { tn: r.tn.slice(0, e.nTN).map((a) => (a.v < 0 ? '-' : C.LETTER[a.v])).join(''), ds: r.ds.slice(0, e.nDS).map((d) => d.map((a) => (a.v < 0 ? '-' : C.DS[a.v])).join('')) }); toast(`Đã nhập đáp án mã ${cc}. Kiểm tra lại bảng đáp án.`); } catch (x) { oops(x); } up({ busy: '' }); }}>Chụp phiếu đáp án đã tô<//>
        ${k ? html`<${KeyGrid} e=${e} k=${k} S2=${S2} /><${Sure} label=${`Xóa mã ${k.code}`} onYes=${() => { e.codes = e.codes.filter((c) => c !== k); delete e.rubrics[k.code]; setCur(0); S2(); }} />` : ''}</section>
      <${Rubric} e=${e} S2=${S2} />
      ${has ? html`<p class="hint">Sửa đáp án thì điểm trắc nghiệm, đúng sai tự cập nhật. Sửa hướng dẫn chấm thì cần cho AI chấm lại tự luận.</p><button class="sec" onClick=${() => { let n = 0; (S.papers[e.id] || []).forEach((p) => { if (p.tl.st !== 'wait' && needTL(p, e)) { p.tl = { st: 'pending' }; save('papers', p); n++; } }); S.examId = e.id; pump(true); toast(`Đang chấm lại tự luận ${n} bài`); }}>Chấm lại tự luận mọi bài</button>` : ''}
      ${e0 ? '' : html`<div class="row"><${Pick} cls="sec" multi accept=${ACC} disabled=${!!S.busy} onFiles=${(f) => importExam(f, e)}>Dựng lại khung điểm từ tệp khác<//></div><div class="row end"><button class="pri" onClick=${back}>Xong</button><button class="txt danger" onClick=${() => xoaDe(e)}>Xóa bài kiểm tra</button></div>`}</article>`;
  }

  // ---------------- tab Lớp -------------------------------------------------------------
  const newClass = () => { S.lopMoi = { id: C.uid(), name: '', students: [] }; go({ t: 'class', id: '' }); };
  const Lop = () => {
    const ch = S.classes.filter((c) => S.chon[c.id]);
    return html`<div class="row"><button class="pri" onClick=${newClass}>Thêm lớp</button>${ch.length ? html`<button class="sec redl" onClick=${() => xoaLop(ch)}>Xóa ${ch.length} lớp đã chọn</button>` : ''}</div>${S.classes.length ? html`<ul class="papers lops">${S.classes.map((c) => html`<li key=${c.id}><label class="tick"><input type="checkbox" aria-label=${`Chọn lớp ${c.name || 'chưa đặt tên'}`} checked=${!!S.chon[c.id]} onChange=${(e) => { S.chon = { ...S.chon, [c.id]: e.target.checked }; draw(); }} /></label><button class="main" onClick=${() => go({ t: 'class', id: c.id })}><span class="nm"><b>${c.name || 'Chưa đặt tên'}</b><small>${c.students.length} học sinh</small></span></button><${X} label=${`Xóa lớp ${c.name || 'chưa đặt tên'}`} on=${() => xoaLop([c])} /></li>`)}</ul>` : html`<p class="empty">Chưa có lớp nào.</p>`}`;
  };
  function ClassV({ id }) {
    const moi = !id, c = moi ? S.lopMoi : S.classes.find((x) => x.id === id), [txt, setT] = useState(null), [pre, setPre] = useState(null); giuTen('classes', c, !moi); if (!c) return '';
    const S2 = () => (moi ? draw() : save('classes', c, true)), luu = () => { if (!c.name.trim()) return toast('Nhập tên lớp trước khi lưu.', true); c.name = c.name.trim(); S.classes.push(c); save('classes', c); S.classId = c.id; S.lopMoi = null; remember(); up({ view: null, tab: 'lop' }); window.scrollTo(0, 0); toast(`Đã lưu lớp ${c.name}`); }, apply = (l) => { const by = {}; c.students.forEach((s) => { by[s.name + '|' + s.birth] = s.id; }); l.forEach((s) => { s.id = by[s.name + '|' + s.birth] || s.id; }); c.students = l; setPre(null); setT(null); S2(); toast(moi ? `Đã nhận ${l.length} học sinh. Bấm "Lưu lớp" để giữ lại.` : `Đã lưu ${l.length} học sinh`); };
    const dupS = c.students.map((s) => C.normId(s.sbd)), bad = new Set(dupS.filter((x, i) => dupS.indexOf(x) !== i)), one = S.exams.length && exam() && exam().codes.length === 1 ? exam().codes[0].code : '';
    return html`<article><section><${Txt} id="cl-n" label="Tên lớp" ph="7A3" v=${c.name} set=${(v) => { c.name = v; S2(); }} />
      <div class="row"><${Pick} cls="sec" accept=".xlsx,.xls,.csv,.docx" onFiles=${async (f) => { up({ busy: 'Đang đọc danh sách…' }); try { const l = C.parseStudents(await Export.readTable(f[0])); if (!l.length) throw { vi: 'Không tìm thấy cột họ tên trong tệp này.' }; setPre(l); } catch (x) { oops(x); } up({ busy: '' }); }}>Tải danh sách Excel<//><button class="sec" onClick=${() => setT(txt == null ? '' : null)}>Dán danh sách</button></div>
      ${txt != null ? html`<label class="fld" for="cl-p"><span>Mỗi học sinh một dòng, dán thẳng từ Excel cũng được</span><textarea id="cl-p" rows="6" value=${txt} onInput=${(e) => setT(e.target.value)}></textarea></label><button class="pri" disabled=${!txt.trim()} onClick=${() => { const l = C.parseStudents(txt.split(/\r?\n/).map((r) => r.split('\t'))); l.length ? setPre(l) : toast('Chưa đọc được tên nào.', true); }}>Đọc danh sách</button>` : ''}
      ${pre ? html`<div class="need box"><h3>Đọc được ${pre.length} học sinh</h3><p>${pre.slice(0, 4).map((s) => `${s.sbd} ${s.name}`).join(', ')}${pre.length > 4 ? '…' : ''}</p>${c.students.length ? html`<p class="hint">Danh sách này sẽ thay cho danh sách hiện tại. Em nào trùng tên và ngày sinh vẫn giữ bài đã chấm.</p>` : ''}<div class="row"><button class="pri" onClick=${() => apply(pre)}>${moi ? 'Dùng danh sách này' : 'Lưu danh sách'}</button><button class="txt" onClick=${() => setPre(null)}>Bỏ qua</button></div></div>` : ''}</section>
      <section><h3>Học sinh <span>${c.students.length}</span></h3>${bad.size ? html`<p class="flagline">Có số báo danh bị trùng: ${[...bad].join(', ')}</p>` : ''}
        ${c.students.length ? html`<ul class="studs">${c.students.map((s, i) => html`<li key=${s.id}><input aria-label=${`Số báo danh của ${s.name}`} class="mono" inputmode="numeric" value=${s.sbd} onChange=${(e) => { s.sbd = e.target.value.replace(/\D/g, '').slice(0, 8); S2(); }} /><input aria-label=${`Tên học sinh ${i + 1}`} value=${s.name} onChange=${(e) => { s.name = e.target.value.trim(); S2(); }} /><button class="txt danger" aria-label=${`Xóa ${s.name}`} onClick=${() => { c.students = c.students.filter((x) => x !== s); S2(); }}>Xóa</button></li>`)}</ul>` : html`<p class="hint">Chưa có học sinh. Số báo danh sẽ tự lấy theo số thứ tự nếu danh sách không có.</p>`}
        <button class="sec" onClick=${() => { const n = c.students.length + 1; c.students.push({ id: C.uid(), stt: n, sbd: String(n).padStart(2, '0'), name: 'Học sinh mới', birth: '' }); S2(); }}>Thêm học sinh</button></section>
      ${c.students.length && !moi ? html`<section><h3>In phiếu cho lớp này</h3><p class="hint">Mỗi em một phiếu hai mặt, in sẵn họ tên và tô sẵn số báo danh${one ? `, mã đề ${one}` : ''}. Cách này giúp không còn lỗi tô sai số báo danh.</p><div class="row">${[['Phiếu 2 trang', 2, ['front', 'back']], ['Phiếu 4 trang', 4, ['front', 'back', 'x1', 'x2']]].map(([t, k, sd]) => html`<button class="sec" disabled=${!!S.busy} onClick=${() => doExport(() => Export.sheetPDF(c.students.map((s) => ({ name: s.name, birth: s.birth, className: c.name, school: S.cfg.school, sbd: s.sbd, made: one, to: 1, test: one ? exam().name : '', subject: one ? exam().subject : '' })), `Phieu_lam_bai_${Export.safe(c.name)}_${k}_trang.pdf`, sd), 'Đang tạo phiếu cả lớp…')}>Tải ${t.toLowerCase()} tô sẵn</button>`)}</div></section>` : ''}
      ${moi ? html`<div class="stick"><button class="pri" onClick=${luu}>Lưu lớp</button><button class="txt danger" onClick=${back}>Bỏ</button></div>` : html`<div class="row end"><button class="pri" onClick=${back}>Xong</button><button class="txt danger" onClick=${() => xoaLop([c])}>Xóa lớp</button></div>`}</article>`;
  }

  // ---------------- góp ý và tác giả -------------------------------------------------------
  const TG = window.TAC_GIA || { ten: '' };
  function GopY() {
    const t = S.gy, [tg, setTg] = useState(false), [ds, setDs] = useState(null), [ma, setMa] = useState(''), [mo, setMo] = useState(false), kho = Store.gopy.kieu() === 'kho';
    const doc = async (m) => { try { setDs(await Store.gopy.doc(m)); } catch (e) { oops(e); } };
    useEffect(() => { Store.gopy.laTacGia().then((x) => { if (x) { setTg(true); doc(); } }); }, []);
    const gui = async () => { const nd = t.trim().slice(0, 2000); up({ busy: 'Đang lưu góp ý…' }); try { await Store.gopy.gui(nd); S.gy = ''; Store.local.put('gopy', ''); up({ busy: '' }); toast('Đã lưu góp ý. Cảm ơn thầy cô!'); if (tg) doc(); else if (ds && kho) doc(ma); } catch (e) { up({ busy: '' }); oops(e); } };
    return html`<label class="fld" for="gy-n"><span>Thầy cô muốn góp ý điều gì cho app?</span><textarea id="gy-n" rows="6" maxlength="2000" value=${t} onInput=${(e) => { S.gy = e.target.value; Store.local.put('gopy', S.gy); draw(); }}></textarea></label>
      <button class="pri wide" disabled=${!t.trim() || !!S.busy} onClick=${gui}>Gửi góp ý</button>
      <section class="author"><div><small>Tác giả</small><b>${TG.ten}</b></div></section>
      ${ds ? html`<section><h3>Góp ý đã nhận <span>${ds.length}</span></h3>${ds.length ? html`<ul class="gyl">${ds.map((x) => html`<li><small>${new Date(x.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</small><p>${x.nd}</p></li>`)}</ul>` : html`<p class="hint">Chưa có góp ý nào.</p>`}</section>` : kho ? (mo ? html`<form class="row" onSubmit=${(e) => { e.preventDefault(); doc(ma); }}><label class="fld grow" for="gy-m"><span>Mã tác giả</span><input id="gy-m" type="password" autocomplete="off" value=${ma} onInput=${(e) => setMa(e.target.value)} /></label><button class="sec" disabled=${!ma}>Xem góp ý</button></form>` : html`<button class="txt danger" onClick=${() => setMo(true)}>Dành cho tác giả</button>`) : ''}`;
  }

  // ---------------- cài đặt ---------------------------------------------------------------
  function Cfg() {
    const c = S.cfg, [ms, setMs] = useState(null), put = (k, v) => { c[k] = v; Store.put('settings', { id: 'cfg', ...c }); draw(); }, kput = (k, v) => { S.key = { ...S.key, [k]: v }; Store.local.put('aikey', S.key); AI.init(S.key).then((ai) => up({ ai })); };
    return html`<article><section><h3>Thông tin in trên bảng điểm</h3><${Txt} id="cf-s" label="Trường" v=${c.school} set=${(v) => put('school', v)} /><${Txt} id="cf-t" label="Giáo viên" v=${c.teacher} set=${(v) => put('teacher', v)} /></section>
      <section><h3>AI chấm tự luận</h3>${AI.inClaude() ? html`<p>${S.ai === 'claude-page' ? 'Đang dùng tài khoản Claude của người đang mở trang. Mỗi bài tính vào lượt dùng của tài khoản đó.' : 'Claude chưa sẵn sàng. Đăng nhập Claude rồi mở lại trang này.'}</p>` : html`<label class="fld" for="cf-p"><span>Dịch vụ AI</span><select id="cf-p" value=${S.key.provider} onChange=${(e) => { S.key.model = ''; kput('provider', e.target.value); }}><option value="gemini">Google Gemini</option><option value="claude">Claude (Anthropic)</option></select></label><${Txt} id="cf-k" type="password" label="Khoá API (chỉ lưu trên máy này)" v=${S.key.key} set=${(v) => kput('key', v.trim())} /><${Txt} id="cf-m" label="Tên mẫu AI" ph=${AI.DEF[S.key.provider]} v=${S.key.model} set=${(v) => kput('model', v.trim())} />${S.key.provider === 'gemini' && S.key.key ? html`<button class="sec" onClick=${() => AI.models().then(setMs, oops)}>Xem các mẫu dùng được</button>` : ''}${ms ? html`<div class="chips">${ms.map((m) => html`<button class="sec" onClick=${() => kput('model', m)}>${m}</button>`)}</div>` : ''}<p class="hint">Lấy khoá Gemini tại aistudio.google.com, khoá Claude tại platform.claude.com. Phí do nhà cung cấp tính theo lượt dùng.</p>`}
        ${!AI.inClaude() && S.key.provider === 'gemini' ? html`<details class="src huong"><summary>Cách lấy khoá Gemini miễn phí</summary><ol>
          <li>Mở <b>aistudio.google.com</b>, đăng nhập bằng Gmail.</li>
          <li>Bấm <b>Get API key</b> (Lấy khoá API), rồi <b>Create API key</b> (Tạo khoá API).</li>
          <li>Sao chép khoá, dán vào ô Khoá API ở trên.</li></ol>
          <p class="hint">Khoá miễn phí chấm được khoảng 10 bài mỗi ngày, mỗi phút vài bài. Lượt được tính lại mỗi ngày vào khoảng 14–15 giờ chiều. Ở mức miễn phí, Google được dùng nội dung gửi lên để cải thiện sản phẩm. Không gửi khoá cho người khác.</p></details>
        <details class="src huong"><summary>Chấm nhiều bài: bật thanh toán</summary><ol>
          <li>Trong AI Studio, mở trang <b>API keys</b> (Khoá API).</li>
          <li>Ở dự án chứa khoá đang dùng, bấm <b>Set up billing</b> (Thiết lập thanh toán).</li>
          <li>Làm theo các bước tạo tài khoản thanh toán và thêm thẻ. Thường cần thẻ thanh toán quốc tế.</li>
          <li>Nạp trước tối thiểu 5 USD (khoảng 130.000 đồng). <b>Tiền đã nạp chỉ dùng được trong 12 tháng. Sau 12 tháng, số tiền chưa dùng hết sẽ mất và không được hoàn trả</b>, nên chỉ nạp vừa đủ dùng.</li>
          <li>Không bật <b>Auto-reload</b> (tự động nạp tiền). Khi hết tiền đã nạp, khoá tạm ngừng, không bị trừ thêm.</li></ol>
          <p class="hint">Khoá giữ nguyên, không cần dán lại. Tiền tính theo số bài chấm, xem trong mục Billing của AI Studio. Người có gói Google AI Pro được Google tặng tín dụng hằng tháng, xem trong mục Billing.</p></details>` : ''}
        <${Check} id="cf-a" v=${c.auto} set=${(v) => { put('auto', v); if (v) pump(); }}>Tự chấm tự luận ngay khi chụp xong bài<//>
        <${Check} id="cf-2" v=${c.two} set=${(v) => put('two', v)}>Chấm hai lượt và đánh dấu bài lệch điểm (tốn gấp đôi lượt AI)<//>
        ${AI.inClaude() ? '' : html`<label class="fld" for="cf-c"><span>Số bài AI chấm cùng lúc</span><select id="cf-c" value=${String(cungLuc())} onChange=${(e) => { put('cung', +e.target.value); nhip = 0; pump(); }}><option value="2">2 bài</option><option value="5">5 bài</option><option value="10">10 bài</option></select></label><p class="hint">Khoá miễn phí nên để 2 bài. Khoá đã bật thanh toán có thể chọn 5 hoặc 10 bài cho nhanh. Khi AI báo quá giới hạn, app tự chờ rồi chấm tiếp.</p>`}
        <label class="fld" for="cf-st"><span>Bước điểm tự luận</span><select id="cf-st" value=${String(c.step)} onChange=${(e) => put('step', num(e.target.value))}><option value="0.25">0,25</option><option value="0.1">0,1</option><option value="0.5">0,5</option></select></label>
        <p class="hint">Ảnh gửi cho AI chỉ gồm khung bài làm và ô số báo danh mặt sau, không có họ tên và lớp.</p></section>
      <section><h3>Độ nhạy ô tô</h3><label class="rng" for="cf-f"><span>Ô được coi là tô rõ từ <b>${c.full}%</b> độ đậm</span><input id="cf-f" type="range" min="20" max="50" value=${c.full} onInput=${(e) => put('full', +e.target.value)} /></label><label class="rng" for="cf-g"><span>Ô được coi là tô mờ từ <b>${c.faint}%</b></span><input id="cf-g" type="range" min="5" max="18" value=${c.faint} onInput=${(e) => put('faint', +e.target.value)} /></label><p class="hint">Nếu nhiều bài tô bình thường vẫn bị báo tô mờ, giảm mức đầu. Áp dụng cho bài chụp sau khi đổi.</p></section>
      ${luuDuoc() ? html`<section><h3>App trên máy này</h3><button class="sec" onClick=${luuApp}>Lưu app ra màn hình chính</button></section>` : ''}
      <section><h3>Dữ liệu</h3><p class="hint">${Store.mode() === 'claude' ? 'Lớp, đề và điểm lưu trong kho riêng của thầy cô tại trang này. Ảnh bài làm chỉ nằm trên máy đã chụp.' : 'Mọi dữ liệu chỉ nằm trên máy này. Nên sao lưu định kì.'}</p>
        <div class="row"><button class="sec" onClick=${() => doExport(async () => { const papers = []; for (const e of S.exams) papers.push(...await Store.load('papers', e.id)); const d = new Date(); return [`Sao_luu_cham_bai_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`, new Blob([JSON.stringify({ app: 'chambai', v: 1, classes: S.classes, exams: S.exams, papers })], { type: 'application/json' })]; }, 'Đang sao lưu…')}>Sao lưu</button>
        <${Pick} cls="sec" accept=".json" onFiles=${async (f) => { up({ busy: 'Đang khôi phục…' }); try { const d = JSON.parse(await f[0].text()); if (d.app !== 'chambai') throw 0; for (const k of ['classes', 'exams']) for (const o of d[k]) { const i = S[k].findIndex((x) => x.id === o.id); i < 0 ? S[k].push(o) : (S[k][i] = o); await Store.put(k, o); } for (const p of d.papers) await Store.put('papers', p); S.papers = {}; S.loadedEx = {}; if (S.examId) await openExam(S.examId); toast('Đã khôi phục dữ liệu'); } catch (x) { oops({ vi: 'Tệp này không phải bản sao lưu của app.' }); } up({ busy: '' }); }}>Khôi phục<//></div>
        <button class="txt" onClick=${demo}>Thêm một bài mẫu để thử</button></section>
      <div class="row end"><button class="pri" onClick=${back}>Xong</button></div></article>`;
  }

  // ---------------- khung ngoài ------------------------------------------------------------
  const TABS = [['cham', 'Chấm bài', 'cam'], ['diem', 'Bảng điểm', 'list'], ['de', 'Đề', 'doc'], ['lop', 'Lớp', 'users'], ['gopy', 'Góp ý', 'chat']];
  function App() {
    const [, tick] = useState(0); draw = () => tick((n) => n + 1);
    const v = S.view, T = { cham: Cham, diem: Diem, de: De, lop: Lop, gopy: GopY }[S.tab];
    const title = v ? { paper: 'Bài làm', exam: 'Bài kiểm tra', class: v.id ? 'Lớp' : 'Lớp mới', cfg: 'Cài đặt', read: 'Đang đọc tệp', loose: 'Phiếu khác', xem: 'Xem thứ tự ảnh', draft: S.draft && S.draft.tay ? 'Khung điểm mới' : 'Duyệt khung điểm' }[v.t] : TABS.find((t) => t[0] === S.tab)[1];
    return html`<header>${v ? html`<button class="ic" aria-label="Quay lại" onClick=${back}><${Icon} n="back" /></button>` : html`<img class="logo" src="icon.svg" alt="" width="34" height="34" />`}<h1>${title}</h1><claude-share></claude-share>${v && v.t === 'cfg' ? '' : html`<button class="ic" aria-label="Cài đặt" onClick=${() => go({ t: 'cfg' })}><${Icon} n="gear" /></button>`}</header>
      <main>${!S.ready ? html`<p class="empty">Đang mở dữ liệu…</p>` : v ? (v.t === 'paper' ? html`<${Paper} id=${v.id} key=${v.id} />` : v.t === 'exam' ? html`<${Exam} id=${v.id} key=${v.id} />` : v.t === 'loose' ? html`<${Loose} />` : v.t === 'xem' ? html`<${Xem} />` : v.t === 'read' ? html`<${Reading} />` : v.t === 'draft' ? html`<${Draft} />` : v.t === 'class' ? html`<${ClassV} id=${v.id} key=${v.id} />` : html`<${Cfg} />`) : html`<${T} key=${S.tab} />`}</main>
      ${v ? '' : html`<nav aria-label="Mục chính">${TABS.map(([k, t, i]) => html`<button aria-current=${S.tab === k ? 'page' : undefined} onClick=${() => { up({ tab: k }); window.scrollTo(0, 0); }}><${Icon} n=${i} />${t}</button>`)}</nav>`}
      ${S.zoom ? html`<${Zoom} />` : ''}${S.ask ? html`<${Ask} />` : ''}${S.huong ? html`<${Huong} />` : ''}${S.busy ? html`<div class="busy" role="status"><span></span>${S.busy}</div>` : S.toast ? html`<div class=${'busy' + (S.toast.bad ? ' bad' : '')} role=${S.toast.bad ? 'alert' : 'status'}>${S.toast.t}</div>` : ''}`;
  }
  async function boot(saved) {
    Object.assign(S, saved && saved.tab ? { tab: saved.tab } : {});
    const el = document.getElementById('app'); el.textContent = ''; render(html`<${App} />`, el);
    await Store.init((e) => oops({ vi: e && e.code === 'quota_exceeded' ? 'Kho dữ liệu đã đầy. Sao lưu rồi xóa bớt bài cũ.' : 'Chưa lưu được thay đổi. Kiểm tra mạng, đừng đóng trang.' }));
    try { const [cl, ex, st] = await Promise.all([Store.load('classes'), Store.load('exams'), Store.load('settings')]); S.classes = cl.filter((c) => (c.name || '').trim() || c.students.length); S.exams = ex.filter((e) => !trongKhong(e)); Object.assign(S.cfg, st.find((x) => x.id === 'cfg') || {}); delete S.cfg.id; if (!S.cfg.mot) { S.cfg.two = false; S.cfg.mot = 1; Store.put('settings', { id: 'cfg', ...S.cfg }).catch(() => {}); } } catch (e) { oops({ vi: 'Chưa tải được dữ liệu. Kiểm tra mạng rồi mở lại trang.' }); }
    const ui = await Store.local.get('ui'); S.anLuu = !!(await Store.local.get('anluu')); S.key = Object.assign(S.key, await Store.local.get('aikey') || {});
    const nhap = await Store.local.get('nhap'); if (nhap && nhap.id && coNoiDung(nhap) && !S.exams.some((e) => e.id === nhap.id)) S.draft = { tay: true, e: nhap, notes: [], pics: [], old: '' };
    const gy = await Store.local.get('gopy'); S.gy = typeof gy === 'string' ? gy : (gy && gy.nd) || '';
    if (ui) { if (S.classes.some((c) => c.id === ui.classId)) S.classId = ui.classId; if (S.exams.some((e) => e.id === ui.examId)) await openExam(ui.examId); }
    if (!S.examId && S.exams.length === 1) await openExam(S.exams[0].id); if (!S.classId && S.classes.length === 1) S.classId = S.classes[0].id;
    up({ ready: true }); AI.init(S.key).then((ai) => up({ ai })); if (S.exams.length) setTimeout(() => scanner.start().catch(() => {}), 1200);
  }
  if (window.claude && claude.hot && claude.hot.snapshot) claude.hot.snapshot(() => ({ tab: S.tab }));
  window.claude && claude.hot && claude.hot.ready ? claude.hot.ready(boot) : boot((window.claude && claude.hot && claude.hot.data) || {});
  window.__cham = { C, S, takePhotos, essayImages, AI };
})();
