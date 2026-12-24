/* Xuất PDF (pdfmake), Excel (SheetJS) và lưu tệp. Thư viện nặng chỉ nạp khi cần. */
(function (root) {
  'use strict';
  const C = root.Core, S = root.Sheet, RED = '#B8143A';
  const loaded = {};
  const script = (src) => loaded[src] || (loaded[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; no({ vi: 'Không nạp được thư viện, kiểm tra mạng rồi thử lại.' }); }; document.head.append(s); }));
  const needPDF = async () => { await script('vendor/pdfmake.min.js'); await script('vendor/vfs_fonts.js'); };
  const needXLSX = () => script('vendor/xlsx.min.js');
  const needDocx = () => script('vendor/mammoth.browser.min.js');
  const safe = (s) => String(s || '').normalize('NFC').replace(/[^\p{L}\p{N}\s._-]/gu, ' ').replace(/\s+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'tep';

  async function save(filename, blob) {
    if (root.claude && root.claude.use) {
      const d = await root.claude.use('downloads');
      if (!d) throw { vi: 'Nơi đang mở trang không cho lưu tệp. Mở trang bằng trình duyệt rồi thử lại.' };
      try { await d.save({ filename, data: blob }); return true; } catch (e) {
        if (e.code === 'declined') return false;
        throw { vi: e.code === 'host_unavailable' ? 'Ứng dụng Claude trên máy này chưa lưu được tệp. Mở trang bằng trình duyệt (Chrome, Safari) để tải.' : 'Chưa lưu được tệp, thử lại sau ít giây.' };
      }
    }
    const cap = root.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
      const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
      const f = await cap.Plugins.Filesystem.writeFile({ path: filename, data, directory: 'CACHE' });
      try { await cap.Plugins.Share.share({ title: filename, files: [f.uri] }); } catch (e) { return false; }
      return true;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
  }
  const pdfBlob = (doc) => new Promise((ok, no) => { try { root.pdfMake.createPdf(doc).getBlob(ok); } catch (e) { no(e); } });
  const base = (cfg, landscape) => ({ pageSize: 'A4', pageOrientation: landscape ? 'landscape' : 'portrait', pageMargins: [36, 36, 36, 44], defaultStyle: { font: 'Roboto', fontSize: 10, color: '#17110f' }, footer: (p, n) => ({ text: `Trang ${p}/${n}`, alignment: 'center', fontSize: 8.5, color: '#666', margin: [0, 14, 0, 0] }) });
  const th = (t, o) => Object.assign({ text: t, bold: true, color: '#fff', fillColor: RED, alignment: 'center', fontSize: 9, margin: [0, 2, 0, 2] }, o || {});
  const layout = { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => '#d9a9b3', vLineColor: () => '#d9a9b3', paddingTop: () => 3, paddingBottom: () => 3 };

  async function classPDF({ exam, cls, papers, cfg }) {
    await needPDF();
    const rs = C.rows(papers, exam, cls), st = C.stats(papers, exam, cls), f = C.fmt, mid = (t, o) => Object.assign({ text: t, alignment: 'center' }, o || {});
    const body = [[th('STT'), th('SBD'), th('Họ và tên', { alignment: 'left' }), th('Mã đề'), th('Phần I\n(câu đúng)'), th('Điểm\nPhần I'), th('Điểm\nPhần II'), th('Điểm\nPhần III'), th('Tổng')]];
    rs.forEach((r, i) => {
      const g = r.g, n = r.s ? r.s.name : `Chưa rõ học sinh (SBD ${(r.p.sbd && r.p.sbd.s) || '?'})`;
      body.push([mid(r.s ? String(r.s.stt || i + 1) : '–'), mid(r.s ? r.s.sbd : ''), n, ...(g && g.key ? [mid(g.code), mid(`${g.tnOK}/${exam.nTN}`), mid(f(g.tnP)), mid(f(g.dsP)), mid(g.tlP == null ? 'chưa chấm' : f(g.tlP), g.tlP == null ? { fontSize: 8, color: '#a33' } : {}), mid((g.total == null ? '' : f(g.total)) + (r.star ? ' *' : ''), { bold: true })] : g ? [mid('?'), '', '', '', '', mid('*', { bold: true })] : [{ text: 'chưa có bài', colSpan: 6, alignment: 'center', color: '#888', italics: true }, '', '', '', '', ''])]);
    });
    const doc = base(cfg); const star = rs.some((r) => r.star);
    doc.info = { title: `Bảng điểm ${cls.name} – ${exam.name}` };
    doc.content = [
      { columns: [{ text: (cfg.school || '').toUpperCase(), bold: true }, { text: `Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`, alignment: 'right', color: '#555' }] },
      { text: 'BẢNG ĐIỂM', alignment: 'center', fontSize: 17, bold: true, margin: [0, 10, 0, 2] },
      { text: exam.name + (exam.subject ? ` – Môn ${exam.subject}` : ''), alignment: 'center', fontSize: 12 },
      { text: `Lớp ${cls.name}` + (cfg.teacher ? ` – Giáo viên: ${cfg.teacher}` : ''), alignment: 'center', margin: [0, 2, 0, 10] },
      { table: { headerRows: 1, dontBreakRows: true, widths: [24, 54, '*', 36, 46, 38, 38, 44, 38], body }, layout },
      star ? { text: '* Bài còn mục chưa được giáo viên kiểm tra, điểm là điểm tạm.', italics: true, fontSize: 9, margin: [0, 5, 0, 0], color: RED } : '',
      { unbreakable: true, margin: [0, 12, 0, 0], columns: [
        { width: '*', stack: [{ text: 'Tổng hợp', bold: true, fontSize: 11, margin: [0, 0, 0, 3] }, `Sĩ số: ${cls.students.length}    Số bài đã chấm: ${st.n}    Có điểm: ${st.done}`, `Điểm trung bình: ${f(st.avg)}    Cao nhất: ${f(st.max)}    Thấp nhất: ${f(st.min)}`, { margin: [0, 5, 0, 0], table: { widths: [86, 46, 46], body: [[th('Mức điểm'), th('Số bài'), th('Tỉ lệ')], ...st.bands.map((b) => [b.n, mid(String(b.c)), mid(st.done ? Math.round(b.c * 100 / st.done) + '%' : '–')])] }, layout }] },
        { width: '*', stack: [{ text: 'Các câu sai nhiều nhất', bold: true, fontSize: 11, margin: [0, 0, 0, 3] }, st.hard.length ? { ol: st.hard.map((h) => `${h.n}: ${h.w}/${h.t} bài sai`) } : { text: 'Chưa có dữ liệu', color: '#888' }, { text: 'Giáo viên', alignment: 'center', margin: [0, 18, 0, 34] }, { text: cfg.teacher || '', alignment: 'center', bold: true }] }], columnGap: 20 },
    ];
    return [`Bang_diem_${safe(cls.name)}_${safe(exam.name)}.pdf`, await pdfBlob(doc)];
  }

  // chữ Roboto trong tệp PDF thiếu vài kí hiệu toán: đổi sang cách viết có sẵn
  const GL = { '⇒': '=>', '→': '->', '⇔': '<=>', '∈': ' thuộc ', '∉': ' không thuộc ', '∠': 'góc ', '△': 'Δ', '⊥': ' vuông góc ', '∥': '//', '⫽': '//', '✓': 'đúng', '✗': 'sai', '⋅': '·', '∙': '·', '∶': ':', '∽': ' đồng dạng ', '∼': '~', '∪': ' hợp ', '∩': ' giao ', '∅': 'rỗng', '⩽': '≤', '⩾': '≥', '\u0302': '' };
  const gl = (t) => String(t == null ? '' : t).normalize('NFC').replace(/[⇒→⇔∈∉∠△⊥∥⫽✓✗⋅∙∶∽∼∪∩∅⩽⩾\u0302]/g, (c) => GL[c]).replace(/\s+/g, ' ').trim();
  const xe = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let pen = null;                                               // đo độ rộng chữ bằng đúng phông trong tệp PDF
  async function ruler() {
    if (pen) return pen; const v = root.pdfMake.vfs || {}, by = (n) => Uint8Array.from(atob(v[n]), (c) => c.charCodeAt(0)).buffer;
    try { for (const [n, w] of [['Roboto-Regular.ttf', '400'], ['Roboto-Medium.ttf', '700']]) document.fonts.add(await new FontFace('RobotoPDF', by(n), { weight: w }).load()); } catch (e) { /* đo bằng phông gần giống */ }
    const x = document.createElement('canvas').getContext('2d'); return (pen = (t, z, bold) => { x.font = `${bold ? 700 : 400} ${z}px RobotoPDF, Roboto, Arial, sans-serif`; return x.measureText(t).width; });
  }
  function wrap(w, t, z, most, bold) {
    const L = [], ks = gl(t).replace(/ ([=+−<>≤≥≈·:×/-]+) /g, '\u00a0$1\u00a0').split(' ').flatMap((k) => (w(k, z, bold) > most ? k.split('\u00a0') : [k])); let s = ''; for (let k of ks) {   // không ngắt giữa biểu thức ngắn
      if (s && w(s + ' ' + k, z, bold) > most) { L.push(s); s = ''; } while (w(k, z, bold) > most) { let i = k.length - 1; while (i > 1 && w(k.slice(0, i), z, bold) > most) i--; L.push(k.slice(0, i)); k = k.slice(i); } s = s ? s + ' ' + k : k; } if (s) L.push(s); return L;
  }

  /* PDF từng em: ảnh bài làm bên trái, cột Điểm nới rộng bên phải ghi điểm từng câu và lời giải thích từng chỗ sai.
     getPhoto(id) → Blob; onStep(i, n) báo tiến độ. Bài nào không có ảnh trên máy này thì in bảng điểm thay thế. */
  const RW = 1020, CX = 692, CR = 1012, PW = 555.28, KK = PW / RW, TOP = 62;
  async function detailPDF({ exam, cls, papers, cfg, getPhoto, onStep }) {
    await needPDF(); const W = await ruler();
    const f = C.fmt, L = C.LETTER, rs = C.rows(papers, exam, cls).filter((r) => r.g && r.g.key), doc = base(cfg), cont = [], RC = '#D0021B', OKC = '#1B7F4B';
    if (!rs.length) throw { vi: 'Lớp này chưa có bài nào đọc được mã đề.' };
    doc.pageMargins = [20, 24, 20, 40]; let no = 0;
    const cell = (t, a) => ({ text: t, alignment: 'center', fontSize: 9, color: a == null ? '#17110f' : a ? OKC : RC, bold: a === false });
    async function shot(id) {
      const b = await getPhoto(id); if (!b) return null; const u = URL.createObjectURL(b);
      try { const im = await new Promise((ok, no2) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no2; i.src = u; }), c = document.createElement('canvas'); c.width = 1240; c.height = Math.round(1240 * im.naturalHeight / im.naturalWidth); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); const o = c.toDataURL('image/jpeg', 0.7); c.width = c.height = 1; return o; } catch (e) { return null; } finally { URL.revokeObjectURL(u); }
    }
    const T = (o, x, y, t, z, a) => o.push(`<text x="${x}" y="${y.toFixed(1)}" font-family="Roboto" font-size="${z}" ${a || ''}${/fill=/.test(a || '') ? '' : ' fill="#17110f"'}>${xe(gl(t))}</text>`), BO = 'font-weight="bold"', RE = `fill="${RC}"`;
    const oval = (o, b, no2) => { const p = 5, x = Math.max(24, b.x - p), y = b.y - p, w = Math.min(CX - 4 - x, b.w + 2 * p), h = b.h + 2 * p; o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(14, h / 2)}" ry="${Math.min(14, h / 2)}" fill="none" stroke="${RC}" stroke-width="2.4"/>`); if (no2) badge(o, Math.max(20, x), y + 1, no2); };
    const badge = (o, x, y, n) => { o.push(`<circle cx="${x}" cy="${y}" r="9.5" fill="${RC}"/>`); T(o, x, y + 4.6, String(n), 13, `${BO} text-anchor="middle" fill="#ffffff"`); };

    // trắc nghiệm, đúng sai: câu nào sai hoặc bỏ trống thì khoanh đỏ đáp án đúng; mép phải chỉ ghi điểm từng phần
    function front(o, r) {
      const g = r.g, ring = (p) => o.push(`<circle cx="${p.x}" cy="${p.y}" r="9" fill="none" stroke="${RC}" stroke-width="2.6"/>`);
      g.tn.forEach((a, q) => { const k = L.indexOf(a.key); if (!a.good && k >= 0) ring(S.tn(q, k)); });
      g.ds.forEach((row, q) => row.forEach((a, y) => { const k = C.DS.indexOf(a.key); if (!a.good && k >= 0) ring(S.ds(q, y, k)); }));
      if (exam.nTN) T(o, 800, 269, `Phần I: ${f(g.tnP)}/${f(C.maxTN(exam))}`, 18, `${BO} ${RE}`); if (exam.nDS) T(o, 800, 415, `Phần II: ${f(g.dsP)}/${f(C.maxDS(exam))}`, 18, `${BO} ${RE}`);
    }
    function column(o, box, items, z) {
      o.push(`<rect x="${CX}" y="${box.y}" width="${CR - CX}" height="${box.h}" fill="#ffffff" stroke="${RED}" stroke-width="1"/>`); T(o, (CX + CR) / 2, box.y + 16, 'Điểm và chỗ sai', 13, `${BO} text-anchor="middle" fill="${RED}"`);
      for (const m of items) {
        let y = m.y + z;
        if (m.k === 'cau') { const t = `Câu ${gl(m.so)}: `, u = `${f(m.p)}/${f(m.max)}`; T(o, CX + 8, y, t, z + 1, BO); T(o, CX + 8 + W(t, z + 1, true) + 3, y, u, z + 3, `${BO} ${RE}`); if (!m.lam || m.gv) T(o, CX + 20 + W(t, z + 1, true) + W(u, z + 3, true), y, !m.lam ? 'Không làm' : 'Thầy cô chấm lại', z - 2, 'fill="#666666"'); m.L.forEach((s) => { y += z * 1.25; T(o, CX + 8, y, s, z - 2, 'fill="#555555"'); }); } else { if (m.no) badge(o, CX + 16, y - z * .32, m.no); m.L.forEach((s, i) => T(o, CX + 30, y + i * z * 1.25, s, z, '')); }
        if (m.box) oval(o, m.box, m.no);
      }
    }
    // chọn cỡ chữ lớn nhất mà mọi lời giải thích của em này vẫn nằm gọn trong cột
    function marks(p, pages) {
      let M, z; for (z of [15, 13.5, 12, 10.5, 9]) { const zz = z; M = C.marksOf(p, pages, (m) => { m.L = m.k === 'cau' ? (m.sub && m.p < m.max && m.lam ? wrap(W, 'Từng bước: ' + m.sub.map((s) => `${f(s.p)}/${f(s.max)}`).join('; '), zz - 2, CR - CX - 16) : []) : wrap(W, m.t, zz, CR - CX - 38); return m.k === 'cau' ? zz * 1.35 + m.L.length * zz * 1.25 : m.L.length * zz * 1.25 + 2; }); if (!M.tran) break; } return [M, z];
    }
    function bang(r) {                                           // không có ảnh trên máy này
      const g = r.g, p = r.p, o = [{ text: 'Ảnh bài làm của em này không có trên máy đang dùng, nên chỉ in bảng điểm. Mở app trên máy đã chụp để có ảnh.', italics: true, color: '#555', margin: [0, 0, 0, 6] }];
      if (exam.nTN) { o.push({ text: `Phần I: đúng ${g.tnOK}/${exam.nTN} câu, ${f(g.tnP)} điểm`, bold: true, margin: [0, 4, 0, 3] }); for (let s = 0; s < exam.nTN; s += 15) { const a = g.tn.slice(s, s + 15); o.push({ margin: [0, 0, 0, 4], table: { widths: [46, ...a.map(() => 24)], body: [[{ text: 'Câu', fontSize: 9 }, ...a.map((_, k) => cell(String(s + k + 1)))], [{ text: 'Chọn', fontSize: 9 }, ...a.map((x) => cell(x.v < 0 ? (x.f === 'nhieu' ? '≥2 ô' : '–') : L[x.v], x.good))], [{ text: 'Đáp án', fontSize: 9 }, ...a.map((x) => cell(x.key))]] }, layout }); } }
      if (exam.nDS) { o.push({ text: `Phần II: đúng ${g.dsOK}/${exam.nDS * 4} ý, ${f(g.dsP)} điểm`, bold: true, margin: [0, 6, 0, 3] }); for (let s = 0; s < exam.nDS; s += 5) { const a = g.ds.slice(s, s + 5); o.push({ margin: [0, 0, 0, 4], table: { widths: a.map(() => 92), body: [a.map((_, k) => cell(`Câu ${s + k + 1}`)), a.map((row) => ({ fontSize: 9, alignment: 'center', text: row.map((x, y) => ({ text: ` ${'abcd'[y]}) ${x.v < 0 ? '–' : C.DS[x.v]} `, color: x.good ? OKC : RC, bold: !x.good })) }))] }, layout }); } }
      if (g.cau) { const mo = {}; C.rubricOf(exam, g.code).forEach((c) => c.y.forEach((y) => { mo[y.id] = y.mota; })); o.push({ text: `Phần III: ${f(g.tlP)}/${f(g.tlMax)} điểm`, bold: true, margin: [0, 6, 0, 3] }, { table: { headerRows: 1, widths: [34, '*', '*', 46], body: [[th('Câu'), th('Yêu cầu', { alignment: 'left' }), th('Nhận xét', { alignment: 'left' }), th('Điểm')], ...p.tl.cau.flatMap((c) => c.y.map((y, k) => [k ? '' : cell(c.so), { text: gl(mo[y.id]), fontSize: 9 }, { text: c.lam ? gl(y.ly) : 'Không làm', fontSize: 9 }, cell(`${f(C.tlPoint(p, y))}/${f(y.max)}`)]))] }, layout }); }
      return o;
    }
    for (const r of rs) {
      const g = r.g, p = r.p, max = C.maxAll(exam, g.code), name = r.s ? r.s.name : 'Chưa rõ học sinh', tot = g.total == null ? 'Chưa đủ' : f(g.total) + (r.star ? ' *' : ''); if (onStep) onStep(++no, rs.length); await new Promise((ok) => setTimeout(ok, 0));
      const pages = [{ id: p.id + '_f', n: 0, box: S.ESSAY.front }, ...C.pagesOf(p).map((t) => ({ id: `${p.id}_b${t.n}`, n: t.n, box: S.ESSAY[t.side], name: t.name }))].map((t) => ({ ...t, top: t.box.y + 26, bot: t.box.y + t.box.h - 6 })), use = g.hasTL ? pages : pages.slice(0, 1), pics = []; for (const t of use) pics.push(await shot(t.id));
      const sub = [exam.nTN ? `Phần I: ${f(g.tnP)}` : '', exam.nDS ? `Phần II: ${f(g.dsP)}` : '', g.hasTL ? `Phần III: ${g.tlP == null ? 'chưa chấm' : f(g.tlP)}` : ''].filter(Boolean).join('    ');
      const cap = (t, i) => [{ columns: [{ width: '*', stack: [{ text: name + (i ? ` (trang ${i + 1})` : ''), fontSize: 15, bold: true }, { text: `Lớp ${cls.name}    SBD: ${r.s ? r.s.sbd : '?'}    Mã đề: ${g.code}    ${exam.name}`, fontSize: 9, color: '#555' }] }, { width: 190, stack: [{ text: [{ text: tot, fontSize: 21, bold: true, color: RC }, { text: `  /${f(max)}`, fontSize: 10 }], alignment: 'right' }, { text: sub, alignment: 'right', fontSize: 9 }] }], pageBreak: cont.length ? 'before' : undefined }];
      const nx = C.nhanXet(p, exam, g), loi = [nx.tot ? { text: [{ text: 'Nhận xét: ', bold: true }, gl(nx.tot)], margin: [0, 6, 0, 0] } : '', nx.ren ? { text: [{ text: 'Lời khuyên: ', bold: true }, gl(nx.ren)], margin: [0, 3, 0, 0] } : '', r.star ? { text: '* Bài còn mục chưa được giáo viên kiểm tra, điểm là điểm tạm.', italics: true, fontSize: 9, color: RC, margin: [0, 4, 0, 0] } : ''];
      if (!pics[0]) { cont.push(...cap(0, 0), { text: '', margin: [0, 6, 0, 0] }, ...bang(r), ...loi); continue; }
      const ok = use.filter((_, i) => pics[i]), [M, z] = marks(p, ok);
      use.forEach((t, i) => {
        if (!pics[i]) return; cont.push(...cap(t, i)); const o = [];
        if (!i) { front(o, r); if (g.total != null) T(o, 127, 152, f(g.total), 34, `${BO} ${RE} text-anchor="middle"`); }
        if (g.hasTL) { if (g.cau) column(o, t.box, M[t.n], z); else { column(o, t.box, [], z); T(o, CX + 8, t.box.y + 44, 'Tự luận chưa chấm.', 14, 'fill="#666666"'); } }
        const h = S.H * KK; cont.push({ image: pics[i], width: S.W * KK, absolutePosition: { x: 20, y: TOP } }, { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${RW} ${S.H}" width="${RW}" height="${S.H}">${o.join('')}</svg>`, width: PW, absolutePosition: { x: 20, y: TOP } });
        if (t === ok[ok.length - 1]) cont.push({ text: '', fontSize: 1, margin: [0, TOP + h - 24 - 44, 0, 0] }, ...loi);
      });
    }
    doc.content = cont; doc.info = { title: `Bài làm từng em ${cls.name} – ${exam.name}` };
    return [`Bai_lam_tung_em_${safe(cls.name)}_${safe(exam.name)}.pdf`, await pdfBlob(doc)];
  }

  async function classXLSX({ exam, cls, papers, cfg }) {
    await needXLSX();
    const X = root.XLSX, rs = C.rows(papers, exam, cls), wb = X.utils.book_new(), round1 = (x) => Math.round((x + 1e-9) * 10) / 10, A = (c) => X.utils.encode_col(c), nTN = exam.nTN || 0, nDS = exam.nDS || 0;
    const seen = new Map(); (exam.codes || []).forEach((k) => C.rubricOf(exam, k.code).forEach((c) => seen.set(c.so, 1))); papers.forEach((p) => ((p.tl && p.tl.cau) || []).forEach((c) => seen.set(c.so, 1))); const so = [...seen.keys()];
    const pTN = exam.pTN == null ? 0.25 : exam.pTN, pDS = exam.pDS == null ? 0.25 : exam.pDS;
    // cột: thông tin | từng câu phần I, điểm | từng ý phần II, điểm | từng câu phần III, điểm | tổng | nhận xét
    const cols = [['STT', 5], ['SBD', 9], ['Họ và tên', 26], ['Ngày sinh', 12], ['Mã đề', 7]].map(([t, w]) => ({ t, w })), grp = [], part = [];
    const add = (name, list, max) => { if (!list.length) return; const s = cols.length; list.forEach((t) => cols.push({ t, w: 6.5, pt: 1 })); part.push({ s, e: cols.length - 1, sum: cols.length }); cols.push({ t: 'Cộng', w: 7.5, pt: 1, b: 1 }); grp.push([name + (max ? ` (${C.fmt(max)} điểm)` : ''), s, cols.length - 1]); };
    add('Phần I. Trắc nghiệm', Array.from({ length: nTN }, (_, i) => 'Câu ' + (i + 1)), C.maxTN(exam)); add('Phần II. Đúng sai', Array.from({ length: nDS * 4 }, (_, i) => `${(i >> 2) + 1}${'abcd'[i % 4]}`), C.maxDS(exam)); add('Phần III. Tự luận', so.map((t) => 'Câu ' + t), so.length ? C.rubricMax(C.rubricOf(exam, exam.codes[0] && exam.codes[0].code)) : 0);
    const cT = cols.length; cols.push({ t: 'Tổng', w: 8, pt: 1, b: 1 }, { t: 'Làm tròn', w: 8, r: 1 }, { t: 'Nhận xét', w: 48, l: 1 }, { t: 'Lời khuyên', w: 60, l: 1 }, { t: 'Ghi chú', w: 20, l: 1 });
    const n = cols.length, H = 4, ws = {}, bd = { style: 'thin', color: { rgb: 'D9A9B3' } }, B = { top: bd, bottom: bd, left: bd, right: bd }, put = (r, c, v, o) => { ws[A(c) + (r + 1)] = Object.assign(typeof v === 'number' ? { t: 'n', v } : { t: 's', v: v == null ? '' : String(v) }, o || {}); }, mer = [];
    const hs = { border: B, font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: 'B8143A' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } };
    put(0, 0, cfg.school || '', { s: { font: { bold: true } } }); put(1, 0, `BẢNG ĐIỂM LỚP ${cls.name} – ${exam.name}${exam.subject ? ' – MÔN ' + exam.subject.toUpperCase() : ''}`, { s: { font: { bold: true, sz: 14 } } });
    for (let c = 0; c < n; c++) { put(H - 1, c, '', { s: hs }); put(H, c, '', { s: hs }); } const inG = new Set();
    grp.forEach(([t, a, b]) => { put(H - 1, a, t, { s: hs }); mer.push({ s: { r: H - 1, c: a }, e: { r: H - 1, c: b } }); for (let c = a; c <= b; c++) { inG.add(c); put(H, c, cols[c].t, { s: hs }); } });
    cols.forEach((k, c) => { if (!inG.has(c)) { put(H - 1, c, k.t, { s: hs }); mer.push({ s: { r: H - 1, c }, e: { r: H, c } }); } });
    const rowsH = [{}, { hpt: 24 }, {}, { hpt: 22 }, { hpt: 22 }];
    rs.forEach((r, i) => {
      const g = r.g, k = g && g.key, R = H + 1 + i, nx = k ? C.nhanXet(r.p, exam, g) : { tot: '', ren: '' }, v = [r.s ? r.s.stt || i + 1 : '', r.s ? r.s.sbd : (r.p.sbd && r.p.sbd.s) || '', r.s ? r.s.name : 'Chưa rõ học sinh', r.s ? r.s.birth : '', k ? g.code : ''];
      if (k) { v.push(...g.tn.map((x) => (x.good ? pTN : 0))); if (nTN) v.push(g.tnP); v.push(...g.ds.flat().map((x) => (x.good ? pDS : 0))); if (nDS) v.push(g.dsP); if (so.length) { const m = {}; (g.cau || []).forEach((c) => { m[c.so] = c.p; }); v.push(...so.map((t) => (m[t] == null ? '' : m[t])), g.tlP == null ? '' : g.tlP); } v.push(g.total == null ? '' : g.total, g.total == null ? '' : round1(g.total)); }
      while (v.length < cT + 2) v.push(''); v.push(nx.tot, nx.ren, !g ? 'Chưa có bài' : r.star ? 'Cần kiểm tra' + (r.dup ? ' (trùng học sinh)' : '') : !k ? 'Chưa rõ mã đề' : g.total == null ? 'Chưa chấm tự luận' : '');
      v.forEach((x, c) => { const q = cols[c], o = { s: { border: B, font: { bold: !!q.b }, fill: q.b ? { fgColor: { rgb: 'FCE9EC' } } : undefined, alignment: { horizontal: c === 2 || q.l ? 'left' : 'center', vertical: q.l ? 'top' : 'center', wrapText: !!q.l } } }; if (q.pt || q.r) o.z = q.r ? '0.0' : '0.##'; if (q.b && typeof x === 'number') o.z = '0.00'; put(R, c, x, o); });
      if (k) { const y = R + 1; part.forEach((p) => { const c = ws[A(p.sum) + y]; if (c.t === 'n') c.f = `SUM(${A(p.s)}${y}:${A(p.e)}${y})`; }); const t = ws[A(cT) + y]; if (t.t === 'n') { t.f = part.map((p) => A(p.sum) + y).join('+'); ws[A(cT + 1) + y].f = `ROUND(${A(cT)}${y},1)`; } }
      rowsH[R] = { hpt: Math.max(20, 15.5 * Math.max(Math.ceil(nx.tot.length / 50), Math.ceil(nx.ren.length / 62))) };
    });
    ws['!ref'] = `A1:${A(n - 1)}${H + 1 + rs.length}`; ws['!cols'] = cols.map((k) => ({ wch: k.w })); ws['!rows'] = rowsH; ws['!merges'] = mer;
    X.utils.book_append_sheet(wb, ws, 'Bảng điểm');
    const h2 = ['SBD', 'Họ và tên', 'Mã đề', ...Array.from({ length: nTN }, (_, i) => `TN${i + 1}`), ...Array.from({ length: nDS }, (_, i) => [0, 1, 2, 3].map((y) => `ĐS${i + 1}${'abcd'[y]}`)).flat()];
    const a2 = [h2]; rs.filter((r) => r.g && r.g.key).forEach((r) => a2.push([r.s ? r.s.sbd : '', r.s ? r.s.name : '?', r.g.code, ...r.g.tn.map((x) => (x.v < 0 ? '' : C.LETTER[x.v])), ...r.g.ds.flat().map((x) => (x.v < 0 ? '' : C.DS[x.v]))]));
    if (nTN + nDS) { const w2 = X.utils.aoa_to_sheet(a2); w2['!cols'] = h2.map((h, i) => ({ wch: i === 1 ? 28 : 7 })); X.utils.book_append_sheet(wb, w2, 'Đáp án đã chọn'); }
    let out = X.write(wb, { type: 'array', bookType: 'xlsx' });
    try {                                                       // giữ cố định cột họ tên và hàng tiêu đề khi cuộn
      const z = X.CFB.read(new Uint8Array(out), { type: 'array' }), e = X.CFB.find(z, '/xl/worksheets/sheet1.xml'), t = new TextDecoder().decode(new Uint8Array(e.content)), pane = `<pane xSplit="3" ySplit="${H + 1}" topLeftCell="D${H + 2}" activePane="bottomRight" state="frozen"/>`;
      const u = /<sheetView [^>]*\/>/.test(t) ? t.replace(/<sheetView ([^>]*)\/>/, `<sheetView $1>${pane}</sheetView>`) : t.replace(/(<sheetView [^>]*>)/, `$1${pane}`);
      if (u !== t) { e.content = new TextEncoder().encode(u); e.size = e.content.length; out = X.CFB.write(z, { fileType: 'zip', type: 'array' }); }
    } catch (e) { console.warn('không cố định được hàng tiêu đề', e); }
    return [`Bang_diem_${safe(cls.name)}_${safe(exam.name)}.xlsx`, new Blob([out instanceof ArrayBuffer ? out : new Uint8Array(out)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })];
  }

  // Phiếu làm bài: trống, hoặc in sẵn tên và tô sẵn số báo danh cho cả lớp
  async function sheetPDF(list, name, sides) {
    sides = sides || ['front', 'back'];
    await needPDF();
    const content = []; (list && list.length ? list : [{}]).forEach((f, i) => sides.forEach((s, k) => content.push({ svg: S.svg(s, f), width: 595.28, absolutePosition: { x: 0, y: 0 }, pageBreak: undefined }, i === (list && list.length ? list : [{}]).length - 1 && k === sides.length - 1 ? '' : { text: '', pageBreak: 'after' })));
    return [name || 'Phieu_lam_bai.pdf', await pdfBlob({ pageSize: 'A4', pageMargins: 0, content, defaultStyle: { font: 'Roboto', fontSize: 1 }, info: { title: 'Phiếu làm bài' } })];
  }
  async function readTable(file) {
    if (/\.docx$/i.test(file.name)) { await needDocx(); const h = (await root.mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })).value; const d = new DOMParser().parseFromString(h, 'text/html'); const t = [...d.querySelectorAll('tr')].map((r) => [...r.cells].map((c) => c.textContent.trim())); return t.length ? t : [...d.querySelectorAll('p')].map((p) => [p.textContent]); }
    await needXLSX(); const wb = root.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false }); let best = [];
    for (const n of wb.SheetNames) { const a = root.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '', dateNF: 'dd/mm/yyyy' }); if (C.parseStudents(a).length > C.parseStudents(best).length) best = a; } return best;
  }
  async function readDocx(file) { await needDocx(); const buf = await file.arrayBuffer(); const h = (await root.mammoth.convertToHtml({ arrayBuffer: buf })).value; const d = new DOMParser().parseFromString(h, 'text/html'); d.querySelectorAll('tr').forEach((r) => r.append('\n')); d.querySelectorAll('td,th').forEach((c) => c.append(' | ')); d.querySelectorAll('p,li').forEach((c) => c.append('\n')); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim(); }
  // ---- đọc đề, đáp án: PDF (pdf.js) → từng trang gồm chữ và ảnh --------
  async function pdfPages(file, onPage, most) {
    most = most || 30;
    let lib; try { lib = await import(new URL('vendor/pdf.min.js', document.baseURI).href); } catch (e) { throw { vi: 'Không nạp được bộ đọc PDF, kiểm tra mạng rồi thử lại.' }; }
    lib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href;
    let doc; try { doc = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise; } catch (e) { throw { vi: e && e.name === 'PasswordException' ? 'Tệp PDF này có mật khẩu. Bỏ mật khẩu rồi tải lại.' : 'Không mở được tệp PDF này, có thể tệp bị hỏng.' }; }
    if (doc.numPages > most) { const n = doc.numPages; doc.destroy(); throw { vi: `Tệp có ${n} trang, app chỉ nhận tối đa ${most} trang mỗi lần. Tách tệp thành các phần nhỏ hơn.` }; }
    const out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      if (onPage) onPage(i, doc.numPages);
      const p = await doc.getPage(i), t = await p.getTextContent(); let s = ''; for (const it of t.items) s += (it.str || '') + (it.hasEOL ? '\n' : ' ');
      const v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: 1600 / Math.max(v0.width, v0.height) }), c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: x, viewport: v, background: '#fff' }).promise;
      out.push({ text: s.replace(/[ \t]+/g, ' ').trim(), blob: await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88)) }); p.cleanup();
    }
    doc.destroy(); return out;
  }
  /* Chọn trang gửi cho AI: đủ chỗ thì gửi hết; tệp dài có chữ thì chỉ gửi ảnh từ trang đáp án trở đi; tệp quét thì chia nhiều phần. */
  function planPages(pages, max) {
    const all = pages.map((p, i) => i), text = (ix) => ix.map((i) => (pages[i].text ? `[Trang ${i + 1}]\n${pages[i].text}` : '')).filter(Boolean).join('\n\n');
    const chunk = (ix) => { const o = []; for (let i = 0; i < ix.length; i += max) o.push(ix.slice(i, i + max)); return o; };
    if (pages.length <= max) return [{ pages: all, text: text(all) }];
    const scanned = pages.filter((p) => p.text.length < 80).length > pages.length / 3;
    const first = pages.findIndex((p, i) => i > 0 && /hướng\s*dẫn\s*(chấm|giải)|biểu\s*điểm|thang\s*điểm|bảng\s*đáp\s*án|đáp\s*án\s*(và|chi\s*tiết|[-–:]|đề|mã)|^\s*đáp\s*án/im.test(p.text.normalize('NFC')));
    if (!scanned && first > 0) { const g = chunk(all.slice(first)); return g.map((ix, i) => ({ pages: ix, text: i ? text(ix) : text(all.slice(0, first).concat(ix)) })); }
    return chunk(all).map((ix) => ({ pages: ix, text: text(ix) }));
  }
  root.Export = { pdfPages, planPages, save, classPDF, detailPDF, classXLSX, sheetPDF, readTable, readDocx, safe };
})(self);
