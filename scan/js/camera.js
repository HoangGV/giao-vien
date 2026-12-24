import { h, open, close, toast, plural } from './ui.js';
import { front, prefs, setPref } from './store.js';
import { newTally, addTile, sharpness, BLURRY, CRISP } from '../core/sharp.js';

const wait = ms => new Promise(r => setTimeout(r, ms));

export function openCamera({ onshot, single, onclose, count = 0 }) {
  let stream, track, live = true, armed = true, shooting = false, steady = 0, lost = 0, last = null, lastSig = null, shotSig = null, lock, torch = false, starting = false, answer = null, since = 0, best = 0;
  const video = h('video', { playsInline: true, muted: true, autoplay: true });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = '<polygon class="edge"/>';
  const poly = svg.firstChild, flash = h('div', { class: 'flash' });
  let again = false;
  // Leaving while a blurry picture waits for an answer keeps that picture.
  const quit = async () => { if (answer) { answer(true); await saved; } if (live) close(); };
  let saved = null;
  const stage = h('div', { class: 'stage' }, video, svg, flash);
  const tip = h('div', { class: 'tip', role: 'status' }, 'Starting the camera');
  const ring = h('button', { class: 'shutter', 'aria-label': 'Take picture', onclick: () => { if (answer) { again = true; answer(false); } else shoot(); } }, h('i'));
  const thumb = h('button', { class: 'last', style: 'visibility:hidden', 'aria-label': 'Finish and see pages', onclick: quit });
  const done = h('button', { class: 'main', style: count ? '' : 'visibility:hidden', onclick: quit }, count ? `Done (${count})` : 'Done');
  const autoB = h('button', { onclick: () => { setPref('auto', !prefs.auto); steady = 0; showAuto(); } });
  const torchB = h('button', { hidden: true, onclick: async () => { torch = !torch; try { await track.applyConstraints({ advanced: [{ torch }] }); } catch { torch = false; } torchB.setAttribute('aria-pressed', torch); } }, 'Light');
  const native = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: e => { const f = e.target.files[0]; if (f) finish(f, null); e.target.value = ''; } });
  native.setAttribute('capture', 'environment');
  const showAuto = () => { autoB.textContent = prefs.auto ? 'Auto on' : 'Auto off'; autoB.setAttribute('aria-pressed', prefs.auto); };
  showAuto();
  const el = h('div', { class: 'camera' },
    h('div', { class: 'cambar' }, h('button', { onclick: quit }, 'Close'), h('span', { class: 'grow' }), torchB, autoB,
      // iPhone Home Screen apps on iOS 26 can show the camera sideways, so offer a turn there.
      navigator.standalone && h('button', { onclick: () => { setPref('turn', (prefs.turn + 1) % 4); place(); } }, 'Turn')),
    stage, h('div', { class: 'camlow' }, tip, h('div', { class: 'camfoot' }, thumb, ring, single ? h('span') : done)), native);

  // Fills the screen. What falls outside it is cut from the photo too, so the photo is exactly what was on screen.
  // The enlargement is capped, so a wide webcam in a tall window does not lose most of its picture.
  let box = null, scale = 1;
  function place() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    const t = prefs.turn % 2, W = t ? vh : vw, H = t ? vw : vh, sw = stage.clientWidth, sh = stage.clientHeight, fit = Math.min(sw / W, sh / H), s = Math.min(Math.max(sw / W, sh / H), fit * 1.6);
    const w = Math.min(sw, W * s), hh = Math.min(sh, H * s);
    scale = s; box = { x: (sw - w) / 2, y: (sh - hh) / 2, w, h: hh };
    Object.assign(video.style, { width: vw * s + 'px', height: vh * s + 'px', left: (sw - vw * s) / 2 + 'px', top: (sh - vh * s) / 2 + 'px', transform: `rotate(${prefs.turn * 90}deg)` });
    svg.setAttribute('viewBox', `0 0 ${sw} ${sh}`);
  }
  function grab(max) {
    if (!box) place();
    const vw = video.videoWidth, vh = video.videoHeight, W = box.w / scale, H = box.h / scale, s = Math.min(1, max / Math.max(W, H));
    const c = document.createElement('canvas');
    c.width = Math.round(W * s); c.height = Math.round(H * s);
    const x = c.getContext('2d', { willReadFrequently: max < 1000 });
    x.translate(c.width / 2, c.height / 2); x.rotate(prefs.turn * Math.PI / 2); x.scale(s, s);
    x.drawImage(video, -vw / 2, -vh / 2);
    return c;
  }

  // How crisp the page is right now, read from small full-size patches spread over it.
  const T = 160, eyes = [0.17, 0.39, 0.61, 0.83].flatMap(v => [0.2, 0.5, 0.8].map(u => [u, v]));
  const probe = document.createElement('canvas'), px = probe.getContext('2d', { willReadFrequently: true }), grey = new Uint8Array(T * T);
  probe.width = T * 3; probe.height = T * 4;
  function crispness() {
    if (!box) place();
    const q = last || [[0, 0], [1, 0], [1, 1], [0, 1]], vw = video.videoWidth, vh = video.videoHeight, a = -prefs.turn * Math.PI / 2, tally = newTally();
    eyes.forEach(([u, v], i) => {
      const at = k => (q[0][k] * (1 - u) + q[1][k] * u) * (1 - v) + (q[3][k] * (1 - u) + q[2][k] * u) * v - 0.5;
      const x = at(0) * box.w / scale, y = at(1) * box.h / scale, cx = vw / 2 + x * Math.cos(a) - y * Math.sin(a), cy = vh / 2 + x * Math.sin(a) + y * Math.cos(a);
      const lim = (n, m) => Math.round(Math.max(0, Math.min(m - T, n - T / 2)));
      px.drawImage(video, lim(cx, vw), lim(cy, vh), T, T, i % 3 * T, (i / 3 | 0) * T, T, T);
    });
    const d = px.getImageData(0, 0, T * 3, T * 4).data;
    for (let i = 0; i < 12; i++) {
      for (let y = 0; y < T; y++) for (let x = 0, o = (((i / 3 | 0) * T + y) * T * 3 + i % 3 * T) * 4; x < T; x++, o += 4) grey[y * T + x] = (d[o] * 77 + d[o + 1] * 150 + d[o + 2] * 29) >> 8;
      addTile(tally, grey, T, T);
    }
    return sharpness(tally);
  }
  // Some lenses never get past "good", so aim for close to the best this one has managed.
  const enough = () => (best ? Math.max(BLURRY, Math.min(CRISP, best * 0.92)) : CRISP);
  const frame = () => Promise.race([new Promise(r => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(r) : requestAnimationFrame(r))), wait(200)]);
  // Watches a short run of frames and keeps the crispest one.
  async function sharpest(ms) {
    const t0 = performance.now();
    let c = null, top = -1, n = 0;
    do {
      const s = crispness() ?? 0;
      if (s > top) { if (c) c.width = c.height = 0; c = grab(4096); top = s; }
      n++;
      if (n > 2 && (!top || top >= enough())) break;
      await frame();
    } while (stream && performance.now() - t0 < ms);
    if (top > best) best = top;
    return { c, score: top || null };
  }

  // A real photo of the same shape as the video holds a little more than the screen showed: cut it to match.
  async function trimToView(b) {
    const m = await createImageBitmap(b, { imageOrientation: 'from-image' }), vw = video.videoWidth, vh = video.videoHeight, fx = box.w / scale / vw, fy = box.h / scale / vh;
    if (Math.abs(m.width / m.height / (vw / vh) - 1) > 0.02 || Math.min(fx, fy) > 0.98) { m.close(); return b; }
    const c = document.createElement('canvas');
    c.width = Math.round(m.width * fx); c.height = Math.round(m.height * fy);
    c.getContext('2d').drawImage(m, (c.width - m.width) / 2, (c.height - m.height) / 2);
    m.close();
    const o = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93));
    c.width = c.height = 0;
    return o || b;
  }
  async function start() {
    if (starting || stream) return;
    starting = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      if (!live) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s; track = s.getVideoTracks()[0];
      video.srcObject = s;
      await video.play().catch(() => {});
      torchB.hidden = !track.getCapabilities?.().torch;
      track.addEventListener('ended', stop);
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      place();
    } catch (e) {
      const no = e.name === 'NotAllowedError';
      tip.replaceChildren(h('b', {}, no ? 'The camera is blocked for this site.' : 'The live camera is not available here.'),
        h('p', {}, no ? 'Allow the camera in your browser settings, or take pictures with the phone\'s own camera.' : 'You can still take pictures with the phone\'s own camera, or add them from your files.'),
        h('button', { class: 'main', onclick: () => native.click() }, 'Use the phone\'s camera'));
      tip.classList.add('block');
      ring.hidden = true;
    } finally { starting = false; }
  }
  function stop() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; lock?.release?.(); lock = null; }

  const mark = d => { // tiny grey copy, to notice when the page has been changed
    const o = new Uint8Array(24 * 24);
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) { const i = (((y + 0.5) * d.height / 24 | 0) * d.width + ((x + 0.5) * d.width / 24 | 0)) * 4; o[y * 24 + x] = (d.data[i] + 2 * d.data[i + 1] + d.data[i + 2]) >> 2; }
    return o;
  };
  const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  const hint = t => { if (!tip.classList.contains('block') && tip.textContent !== t) tip.textContent = t; };

  async function loop() {
    while (live) {
      if (!stream || !video.videoWidth || shooting || document.hidden) { await wait(150); continue; }
      const t0 = performance.now(), c = grab(420), d = c.getContext('2d').getImageData(0, 0, c.width, c.height), sig = mark(d);
      let r = null;
      try { r = await front.run('live', { data: d.data, w: c.width, h: c.height }, [d.data.buffer]); } catch {}
      if (!live || shooting) continue;
      const still = lastSig && diff(sig, lastSig) < 5;
      lastSig = sig;
      if (!armed && shotSig && diff(sig, shotSig) > 13) armed = true;
      if (r) {
        lost = 0;
        const move = last ? Math.max(...r.quad.map((p, i) => Math.hypot(p[0] - last[i][0], p[1] - last[i][1]))) : 1;
        const k = move < 0.05 ? 0.5 : 1;
        last = last ? r.quad.map((p, i) => [last[i][0] + (p[0] - last[i][0]) * k, last[i][1] + (p[1] - last[i][1]) * k]) : r.quad;
        const q = r.quad, area = Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;
        steady = move < 0.025 && still && r.score > 0.66 ? steady + 1 : 0;
        place();
        poly.setAttribute('points', last.map(p => `${box.x + p[0] * box.w},${box.y + p[1] * box.h}`).join(' '));
        if (area < 0.14) { hint('Move closer'); steady = 0; }
        else if (!armed && prefs.auto) hint('Saved. Show the next page');
        else hint(prefs.auto ? 'Hold still' : 'Page found. Tap the button');
        if (prefs.auto && armed && steady >= 3) {
          // A page that lies still can yet be smeared by hand shake or focus: wait for a crisp view, but not for ever.
          since ||= performance.now();
          const s = steady >= 4 ? crispness() : 0;
          if (s === null ? steady >= 6 : s >= enough() || performance.now() - since > 4000) shoot();
        }
      } else if (++lost > 3) {
        last = null; steady = 0; since = 0; armed = true;
        poly.setAttribute('points', '');
        hint(lost > 25 ? 'No clear edges. Tap to take it anyway' : 'Point the camera at a page');
      }
      ring.style.setProperty('--p', prefs.auto && armed ? Math.min(1, steady / 6) : 0);
      await wait(Math.max(30, 130 - (performance.now() - t0)));
    }
  }

  let release = () => {};
  async function shoot() {
    if (shooting || !stream || !video.videoWidth) return;
    shooting = true; armed = false; steady = 0; since = 0;
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    navigator.vibrate?.(20);
    try {
      let b = null;
      const near = last;
      // Video frames are sharp enough at 1440 lines and up. Below that, ask for a real photo.
      if (Math.min(video.videoWidth, video.videoHeight) < 1400 && 'ImageCapture' in window && !prefs.turn) {
        b = await Promise.race([new ImageCapture(track).takePhoto().catch(() => null), wait(4000).then(() => null)]);
      }
      if (b) b = await trimToView(b);
      const whole = !b;
      let kept = false;
      if (!b) { const { c, score } = await sharpest(700); if (score !== null && score < BLURRY) { if (!await keepIt()) { c.width = c.height = 0; armed = true; return; } kept = true; } b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93)); c.width = c.height = 0; }
      shotSig = lastSig;
      await finish(b, whole ? near : null, kept);
    } catch (e) { console.warn(e); toast('That picture did not work. Try again.'); } finally { shooting = false; release(); if (again) { again = false; setTimeout(shoot); } }
  }
  // Asks about a blurry picture. The camera waits until this is answered.
  async function keepIt() {
    let end;
    saved = new Promise(r => { end = r; }); release = end;
    const bar = h('div', { class: 'warn', role: 'alert' }, h('span', { class: 'grow' }, torchB.hidden || torch ? 'That picture is blurry.' : 'That picture is blurry. More light helps.'),
      h('button', { onclick: () => answer(true) }, 'Keep'), h('button', { class: 'main', onclick: () => answer(false) }, 'Retake'));
    tip.hidden = true; tip.after(bar); navigator.vibrate?.([40, 60, 40]);
    const yes = await new Promise(r => { answer = r; });
    answer = null; bar.remove(); tip.hidden = false;
    return yes;
  }
  async function finish(b, quad, kept) {
    if (single) { if (live) await close(); return onshot(b, quad, kept); }
    count++;
    done.style.visibility = ''; done.textContent = `Done (${count})`;
    return onshot(b, quad, kept);
  }
  const seen = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', seen);
  const ro = new ResizeObserver(place);
  ro.observe(stage);
  video.addEventListener('resize', place);
  open(el, { onclose() { live = false; answer?.(false); stop(); ro.disconnect(); document.removeEventListener('visibilitychange', seen); onclose?.(); } });
  start().then(loop);
  return { thumb(url) { thumb.style.visibility = ''; thumb.style.backgroundImage = `url(${url})`; } };
}
