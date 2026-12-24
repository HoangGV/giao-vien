import { h, open, close, toast } from './ui.js';
import { front } from './store.js';
import { KINDS } from '../core/kind.js';
import { isConvex } from '../core/geometry.js';

const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
export function openCrop({ blob, quad, kind, title, done }) {
  let result = null;
  let q = structuredClone(quad || FULL), box = { x: 0, y: 0, w: 1, h: 1 };
  const url = URL.createObjectURL(blob), img = h('img', { src: url, alt: 'Original picture', draggable: false });
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.innerHTML = '<path class="shade" fill-rule="evenodd"/><polygon class="edge"/>';
  const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
  const dots = q.map((_, i) => h('button', { class: 'dot', 'aria-label': `${names[i]} corner. Use the arrow keys to move it` }));
  const bars = q.map(() => h('span', { class: 'dot bar' }));
  const loupe = h('canvas', { class: 'loupe', width: 260, height: 260, hidden: true });
  const stage = h('div', { class: 'stage' }, img, svg, bars, dots, loupe);
  const at = p => [box.x + p[0] * box.w, box.y + p[1] * box.h];
  function paint() {
    const sw = stage.clientWidth, sh = stage.clientHeight, pad = 26, s = Math.min((sw - 2 * pad) / img.naturalWidth, (sh - 2 * pad) / img.naturalHeight);
    if (!img.naturalWidth) return;
    box = { w: img.naturalWidth * s, h: img.naturalHeight * s };
    box.x = (sw - box.w) / 2; box.y = (sh - box.h) / 2;
    Object.assign(img.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
    svg.setAttribute('viewBox', `0 0 ${sw} ${sh}`);
    const pts = q.map(at);
    svg.children[1].setAttribute('points', pts.map(p => p.join()).join(' '));
    svg.children[1].classList.toggle('bad', !isConvex(q));
    svg.children[0].setAttribute('d', `M${box.x} ${box.y}h${box.w}v${box.h}h${-box.w}ZM${pts.map(p => p.join(' ')).join('L')}Z`);
    pts.forEach((p, i) => {
      const n = pts[(i + 1) % 4];
      Object.assign(dots[i].style, { left: p[0] + 'px', top: p[1] + 'px' });
      Object.assign(bars[i].style, { left: (p[0] + n[0]) / 2 + 'px', top: (p[1] + n[1]) / 2 + 'px', transform: `translate(-50%,-50%) rotate(${Math.atan2(n[1] - p[1], n[0] - p[0])}rad)` });
    });
  }
  function magnify(p) {
    const c = loupe.getContext('2d'), z = 2.6 * img.naturalWidth / box.w / 2.6 * 44; // source pixels across half the view
    c.fillStyle = '#000'; c.fillRect(0, 0, 260, 260);
    c.drawImage(img, p[0] * img.naturalWidth - z, p[1] * img.naturalHeight - z, 2 * z, 2 * z, 0, 0, 260, 260);
    c.beginPath(); c.moveTo(130, 100); c.lineTo(130, 160); c.moveTo(100, 130); c.lineTo(160, 130);
    c.strokeStyle = '#1e1e1e'; c.lineWidth = 7; c.stroke(); // dark edge, so the cross also shows on white paper
    c.strokeStyle = '#ffe45c'; c.lineWidth = 3; c.stroke();
    loupe.hidden = false;
    loupe.style.left = at(p)[0] > stage.clientWidth / 2 ? '10px' : 'auto';
    loupe.style.right = at(p)[0] > stage.clientWidth / 2 ? 'auto' : '10px';
  }
  const lim = v => Math.min(1, Math.max(0, v));
  const drag = (el, idx) => el.addEventListener('pointerdown', e => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.focus?.();
    const sx = e.clientX, sy = e.clientY, was = structuredClone(q);
    const move = m => {
      const dx = (m.clientX - sx) / box.w, dy = (m.clientY - sy) / box.h;
      for (const i of idx) q[i] = [lim(was[i][0] + dx), lim(was[i][1] + dy)];
      paint();
      if (idx.length === 1) magnify(q[idx[0]]);
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); loupe.hidden = true; };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    if (idx.length === 1) magnify(q[idx[0]]);
  });
  dots.forEach((d, i) => {
    drag(d, [i]);
    d.addEventListener('keydown', e => {
      const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!m) return;
      e.preventDefault();
      const k = e.shiftKey ? 10 : 1;
      q[i] = [lim(q[i][0] + m[0] * k / box.w), lim(q[i][1] + m[1] * k / box.h)];
      paint();
    });
  });
  bars.forEach((b, i) => drag(b, [i, (i + 1) % 4]));
  const auto = h('button', { onclick: async () => {
    auto.disabled = ok.disabled = true;
    const r = await front.run('detect', { blob }).catch(() => null);
    auto.disabled = ok.disabled = false;
    if (r) { q = r; paint(); } else toast('No page edges found. Drag the corners by hand.');
  } }, 'Find page');
  const type = h('select', { class: 'field', style: 'width:auto;flex:none', 'aria-label': 'What is this?', onchange: e => { kind = e.target.value; } }, KINDS.map(([v, t]) => h('option', { value: v, selected: v === kind }, t)));
  const ok = h('button', { class: 'main', onclick: async () => {
    if (!isConvex(q)) return toast('The corners cross over. Move them apart first.');
    const whole = q.every((p, i) => Math.hypot(p[0] - FULL[i][0], p[1] - FULL[i][1]) < 0.004);
    result = { quad: whole ? null : q, kind };
    close();
  } }, 'Done');
  const el = h('div', { class: 'tool' }, h('div', { class: 'bar' }, h('button', { onclick: () => close() }, 'Cancel'), h('h1', {}, title), ok), stage, h('div', { class: 'foot' }, type, auto, h('button', { onclick: () => { q = structuredClone(FULL); paint(); } }, 'Whole picture')));
  const ro = new ResizeObserver(paint);
  img.onload = paint;
  ro.observe(stage);
  open(el, { onclose() { ro.disconnect(); URL.revokeObjectURL(url); done(result); } });
}
