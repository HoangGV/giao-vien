import { h, open, close, askText, ask } from './ui.js';
import { drawMark } from '../core/marks.js';
import * as db from './db.js';

const COLOURS = [['#1e1e1e', 'Black'], ['#c62828', 'Red'], ['#1f4fbf', 'Blue'], ['#1d7a3a', 'Green'], ['#ffffff', 'White']];
const HL = [['#ffe45c', 'Yellow'], ['#8de29a', 'Green'], ['#9ed8ff', 'Blue'], ['#ffb3c7', 'Pink']];

export function signPad() {
  return new Promise(ok => {
    let out = null;
    const strokes = [], c = h('canvas', { class: 'pad', width: 1200, height: 500, 'aria-label': 'Draw your signature here' });
    const x = c.getContext('2d');
    const paint = () => { x.clearRect(0, 0, 1200, 500); for (const s of strokes) drawMark(x, 1200, 500, { t: 'pen', c: '#1e1e1e', s: 0.008, p: s }); };
    const pt = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    c.onpointerdown = e => { e.preventDefault(); c.setPointerCapture(e.pointerId); strokes.push([pt(e)]); c.onpointermove = m => { for (const k of m.getCoalescedEvents?.() || [m]) strokes.at(-1).push(pt(k)); paint(); }; paint(); };
    c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; };
    open(h('div', { class: 'sheet' }, h('h2', {}, 'Draw your signature'), c, h('div', { class: 'row end' },
      h('button', { onclick: () => { strokes.length = 0; paint(); } }, 'Clear'), h('button', { onclick: () => close() }, 'Cancel'),
      h('button', { class: 'main', onclick: () => {
        const all = strokes.flat();
        if (all.length < 3) return;
        const xs = all.map(p => p[0]), ys = all.map(p => p[1]), a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), u = Math.max(...ys);
        const w = Math.max(0.02, b - a), g = Math.max(0.02, u - t);
        out = { id: db.uid(), aspect: (w * 1200) / (g * 500), strokes: strokes.map(s => s.map(p => [+((p[0] - a) / w).toFixed(4), +((p[1] - t) / g).toFixed(4)])) };
        close();
      } }, 'Save'))), { sheet: true, onclose: () => ok(out) });
  });
}

export function openMarkup(blob, start, save) {
  let marks = structuredClone(start || []), tool = 'pen', colour = '#1e1e1e', hl = '#ffe45c', width = 0.004, sel = null, W = 1, H = 1;
  const undo = [], url = URL.createObjectURL(blob), base = document.createElement('canvas'); // the page at screen size, under the marks
  const img = h('img', { src: url, alt: 'Page', draggable: false }), cv = h('canvas'), grip = h('span', { class: 'grip', hidden: true });
  const page = h('div', { class: 'sheetpage' }, img, cv, grip), stage = h('div', { class: 'stage' }, page), opts = h('div', { class: 'foot sub' });
  const keep = () => { undo.push(structuredClone(marks)); if (undo.length > 60) undo.shift(); };
  const bounds = m => {
    if (m.w !== undefined) return [m.x, m.y, m.w, m.h];
    if (m.t === 'text') {
      const c = cv.getContext('2d'); c.font = `${m.s * 1000}px Verdana, sans-serif`;
      const L = m.v.split('\n'), w = Math.max(...L.map(l => c.measureText(l).width)) / 1000, g = L.length * m.s * 1.25 * W / H;
      return m.r === 1 ? [m.x - g * H / W, m.y, g * H / W, w * W / H] : m.r === 2 ? [m.x - w, m.y - g, w, g] : m.r === 3 ? [m.x, m.y - w * W / H, g * H / W, w * W / H] : [m.x, m.y, w, g];
    }
    const xs = m.p.map(p => p[0]), ys = m.p.map(p => p[1]), a = Math.min(...xs), b = Math.min(...ys);
    return [a, b, Math.max(...xs) - a, Math.max(...ys) - b];
  };
  function fit() {
    if (!img.naturalWidth) return;
    const s = Math.min((stage.clientWidth - 16) / img.naturalWidth, (stage.clientHeight - 16) / img.naturalHeight);
    W = img.naturalWidth * s; H = img.naturalHeight * s;
    page.style.width = W + 'px'; page.style.height = H + 'px';
    const d = devicePixelRatio || 1;
    cv.width = base.width = W * d; cv.height = base.height = H * d;
    base.getContext('2d').drawImage(img, 0, 0, base.width, base.height);
    paint();
  }
  function paint() {
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    if (base.width) c.drawImage(base, 0, 0); // so the highlighter lets the words show through, as it will in the file
    for (const m of marks) drawMark(c, cv.width, cv.height, m);
    grip.hidden = true;
    if (sel && marks.includes(sel)) {
      const [x, y, w, g] = bounds(sel), d = cv.width / W;
      c.strokeStyle = '#c62828'; c.lineWidth = 1.5 * d; c.setLineDash([6 * d, 4 * d]);
      c.strokeRect(x * cv.width - 4 * d, y * cv.height - 4 * d, w * cv.width + 8 * d, g * cv.height + 8 * d);
      c.setLineDash([]);
      if (sel.w !== undefined || (sel.t === 'text' && !sel.r)) { grip.hidden = false; grip.style.left = (x + w) * W + 'px'; grip.style.top = (y + g) * H + 'px'; }
    }
  }
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const shift = (m, dx, dy) => { if (m.p) m.p = m.p.map(p => [p[0] + dx, p[1] + dy]); else { m.x += dx; m.y += dy; } };
  cv.onpointerdown = e => {
    e.preventDefault();
    const a = pt(e);
    if (tool === 'move') {
      sel = [...marks].reverse().find(m => { const [x, y, w, g] = bounds(m), p = 14 / W; return a[0] > x - p && a[0] < x + w + p && a[1] > y - p && a[1] < y + g + p; }) || null;
      if (sel) { keep(); let l = a; hold(e, m => { const b = pt(m); shift(sel, b[0] - l[0], b[1] - l[1]); l = b; paint(); }); }
      options(); return paint();
    }
    if (tool === 'text') return; // placed on the finished tap, below
    keep();
    const m = tool === 'box' ? { t: 'box', c: '#000000', x: a[0], y: a[1], w: 0, h: 0 } : tool === 'hl' ? { t: 'hl', c: hl, s: 0.026, p: [a] } : { t: 'pen', c: colour, s: width, p: [a] };
    marks.push(m);
    hold(e, k => {
      if (m.t === 'box') { const b = pt(k); m.x = Math.min(a[0], b[0]); m.y = Math.min(a[1], b[1]); m.w = Math.abs(a[0] - b[0]); m.h = Math.abs(a[1] - b[1]); }
      else for (const z of k.getCoalescedEvents?.() || [k]) m.p.push(pt(z).map(v => +v.toFixed(5)));
      paint();
    }, () => { if (m.t === 'box' && (m.w < 0.005 || m.h < 0.003)) { marks.pop(); undo.pop(); paint(); } });
    paint();
  };
  // Text is added when the tap is over. Opening the box while the finger is still down let the same tap close it again on phones.
  cv.onclick = async e => {
    if (tool !== 'text') return;
    const a = pt(e), v = await askText('Add text', '', 'Add', true);
    if (v) { keep(); sel = { t: 'text', c: colour, s: +(0.028 * Math.max(1, Math.sqrt(H / W / 1.414))).toFixed(4), x: a[0], y: a[1], v, r: 0 }; marks.push(sel); pick('move'); }
  };
  function hold(e, move, end) {
    cv.setPointerCapture(e.pointerId);
    const up = () => { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); end?.(); };
    cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  grip.onpointerdown = e => {
    e.preventDefault(); keep(); grip.setPointerCapture(e.pointerId);
    const m = sel, w0 = m.w, h0 = m.h, s0 = m.s, b0 = bounds(m);
    grip.onpointermove = k => {
      const p = pt(k), f = Math.max(0.15, (p[0] - b0[0]) / b0[2]);
      if (m.t === 'box') { m.w = Math.max(0.01, p[0] - m.x); m.h = Math.max(0.005, p[1] - m.y); }
      else if (m.t === 'sign') { m.w = w0 * f; m.h = h0 * f; m.s = s0 * f; } else m.s = s0 * f;
      paint();
    };
    grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; };
  };
  async function sign() {
    const list = (await db.get('kv', 'signs')) || [];
    const place = s => { keep(); const w = 0.32; sel = { t: 'sign', c: '#1e1e1e', s: 0.004, x: 0.55, y: 0.75, w, h: w / s.aspect * W / H, strokes: s.strokes }; marks.push(sel); pick('move'); };
    const fresh = async () => { const s = await signPad(); if (s) { await db.put('kv', [...list, s], 'signs'); place(s); } };
    if (!list.length) return fresh();
    const show = s => { const c = h('canvas', { width: 300, height: 110 }), k = Math.min(280 / s.aspect, 90), w = k * s.aspect; drawMark(c.getContext('2d'), 300, 110, { t: 'sign', c: '#1e1e1e', s: 0.01, x: (300 - w) / 600, y: (110 - k) / 220, w: w / 300, h: k / 110, strokes: s.strokes }); return c; };
    open(h('div', { class: 'sheet small' }, h('h2', {}, 'Your signatures'), list.map(s => h('div', { class: 'signrow' },
      h('button', { 'aria-label': 'Use this signature', onclick: async () => { await close(); place(s); } }, show(s)),
      h('button', { onclick: async () => { await close(); if (await ask('Delete this signature?', '', 'Delete', true)) await db.put('kv', list.filter(z => z !== s), 'signs'); } }, 'Delete'))),
      h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Cancel'), h('button', { class: 'main', onclick: async () => { await close(); fresh(); } }, 'New signature'))), { sheet: true });
  }
  const tools = h('div', { class: 'foot six' });
  const T = [['pen', 'Pen'], ['hl', 'Highlight'], ['text', 'Text'], ['sign', 'Sign'], ['box', 'Black out'], ['move', 'Move']];
  function pick(t) { if (t === 'sign') return sign(); tool = t; if (t !== 'move') sel = null; [...tools.children].forEach((b, i) => b.setAttribute('aria-pressed', T[i][0] === t)); cv.style.cursor = t === 'move' ? 'grab' : 'crosshair'; options(); paint(); }
  tools.append(...T.map(([t, n]) => h('button', { onclick: () => pick(t) }, n)));
  const swatch = (list, cur, on) => list.map(([c, n]) => h('button', { class: 'sw', style: `background:${c}`, 'aria-label': n, 'aria-pressed': c === cur, onclick: () => { on(c); options(); } }));
  function options() {
    const k = [];
    if (tool === 'pen' || tool === 'text') k.push(...swatch(COLOURS, colour, c => { colour = c; }));
    if (tool === 'pen') k.push(...[[0.0025, 'Thin'], [0.004, 'Medium'], [0.009, 'Thick']].map(([v, n]) => h('button', { 'aria-pressed': v === width, onclick: () => { width = v; options(); } }, n)));
    if (tool === 'hl') k.push(...swatch(HL, hl, c => { hl = c; }));
    if (tool === 'box') k.push(h('span', { class: 'lab' }, 'Drag over anything you want hidden in the exported file.'));
    if (tool === 'move') k.push(sel ? h('button', { class: 'danger', onclick: () => { keep(); marks = marks.filter(m => m !== sel); sel = null; options(); paint(); } }, 'Delete') : h('span', { class: 'lab' }, 'Tap a mark to move, resize or delete it.'),
      sel && sel.t !== 'box' && sel.t !== 'hl' && swatch(COLOURS, sel.c, c => { keep(); sel.c = c; paint(); }));
    opts.replaceChildren(...k.flat().filter(Boolean));
  }
  const el = h('div', { class: 'tool' }, h('div', { class: 'bar' }, h('button', { onclick: () => close() }, 'Cancel'), h('h1', {}, 'Mark up'),
    h('button', { onclick: () => { if (undo.length) { marks = undo.pop(); sel = null; options(); paint(); } } }, 'Undo'),
    h('button', { class: 'main', onclick: async () => { await close(true); save(marks); } }, 'Done')), stage, opts, tools);
  const ro = new ResizeObserver(fit);
  img.onload = fit;
  ro.observe(stage);
  open(el, { onclose() { ro.disconnect(); URL.revokeObjectURL(url); base.width = base.height = 0; }, guard: () => undo.length > 0 && ['Discard your marks?', 'What you just added to this page will be lost.', 'Discard'] });
  pick('pen');
}
