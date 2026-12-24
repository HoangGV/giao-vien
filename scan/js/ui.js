export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? (k.startsWith('aria-') ? 'true' : '') : v);
  }
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const size = b => (b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');

// Layers: every screen, sheet and dialog. The phone's Back button closes the top one.
// The address never changes, because iPhone asks for the camera again when it does.
const stack = [], KEY = Math.random();
let waiting = [], leaving = -1e4, sure = false;
// guard: returns [title, text, yes] while closing would lose work, so Back, Escape or a stray tap asks first.
export function open(el, { onclose, onshow, sheet, guard } = {}) {
  // A sheet closes on a tap outside it, but only a tap that began there: the tap that opened it must not also close it.
  let down = null;
  const host = sheet ? h('div', { class: 'veil', onpointerdown: e => { down = e.target; }, onclick: e => { if (e.target === host && down === host) close(); down = null; } }, el) : el;
  const top = stack.at(-1);
  if (!sheet && top) top.host.inert = true;
  if (sheet) { el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); }
  stack.push({ host, onclose, onshow, sheet, guard });
  document.body.append(host);
  if (stack.length > 1) history.pushState({ n: stack.length, k: KEY }, '');
  (el.querySelector('[autofocus]') || (sheet && el.querySelector('button,input')))?.focus?.({ preventScroll: true });
  return host;
}
// A second press while a layer is still closing waits for it instead of closing the next layer too.
export const close = force => new Promise(ok => {
  if (stack.length < 2) return ok();
  waiting.push(ok);
  if (force === true) sure = true;
  if (performance.now() - leaving < 600) return;
  leaving = performance.now(); history.back();
});
addEventListener('popstate', () => {
  leaving = -1e4;
  // Back closes the top layer. Forward cannot bring a closed layer back, so the address steps straight back to match.
  const s = history.state, depth = s && s.k === KEY ? s.n : 1, yes = sure;
  sure = false;
  if (depth > stack.length) return history.go(stack.length - depth);
  while (stack.length > Math.max(1, depth)) {
    const top = stack.at(-1), g = !yes && top.guard?.();
    if (g) {
      history.pushState({ n: stack.length, k: KEY }, '');
      if (!top.asking) { top.asking = true; ask(g[0], g[1], g[2], true).then(go => { top.asking = false; if (go) close(true); }); }
      break;
    }
    const l = stack.pop();
    l.host.remove();
    l.onclose?.();
    const t = stack.at(-1);
    t.host.inert = false;
    t.onshow?.();
  }
  ghost = tap && performance.now() - tap.t < 450 ? tap : null;
  waiting.splice(0).forEach(f => f());
});
// A double tap on Back or Cancel must not also press the button that appears underneath it.
let tap = null, ghost = null;
addEventListener('click', e => {
  if (!e.isTrusted || !e.detail) return;
  const t = performance.now();
  if (ghost && (t - ghost.t < 350 || (e.detail > 1 && t - ghost.t < 700)) && Math.hypot(e.clientX - ghost.x, e.clientY - ghost.y) < 30) { e.stopPropagation(); e.preventDefault(); return; }
  tap = { x: e.clientX, y: e.clientY, t };
}, true);
export const isTop = host => stack.at(-1)?.host === host || stack.at(-1)?.host.contains(host);
addEventListener('keydown', e => { if (e.key === 'Escape' && stack.length > 1) close(); });

const tray = h('div', { class: 'toasts', role: 'status' });
export function toast(text, action, fn, ms = 5000) {
  document.body.append(tray);
  const t = h('div', { class: 'toast' }, h('span', {}, text), action && h('button', { onclick: () => { t.remove(); fn(); } }, action));
  tray.append(t);
  setTimeout(() => t.remove(), ms);
  return t;
}
export function ask(title, text, yes, danger) {
  return new Promise(ok => {
    let r = false;
    open(h('div', { class: 'sheet small' }, h('h2', {}, title), text && h('p', {}, text),
      h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Cancel'),
        h('button', { class: danger ? 'danger' : 'main', onclick: () => { r = true; close(); } }, yes))), { sheet: true, onclose: () => ok(r) });
  });
}
export function askText(title, value, yes = 'Save', multi) {
  return new Promise(ok => {
    let r = null;
    const i = h(multi ? 'textarea' : 'input', { value, class: 'field', autofocus: true, 'aria-label': title, rows: 3, enterKeyHint: 'done' });
    const f = h('form', { class: 'sheet small', onsubmit: e => { e.preventDefault(); r = i.value.trim(); close(); } }, h('h2', {}, title), i,
      h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'main' }, yes)));
    open(f, { sheet: true, onclose: () => ok(r) });
    i.focus(); i.select();
  });
}
export function menu(title, items) {
  open(h('div', { class: 'sheet small' }, h('h2', {}, title), h('div', { class: 'menu' }, items.filter(Boolean).map(([t, fn, cls]) =>
    h('button', { class: cls, onclick: async () => { await close(); fn(); } }, t))), h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Cancel'))), { sheet: true });
}
export const seg = (label, opts, value, on) => {
  const set = v => { value = v; [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', opts[i][0] === v)); };
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', onclick: () => { set(v); on(v); } }, t)));
  set(value);
  return h('div', { class: 'opt' }, h('span', { class: 'lab' }, label), box);
};
export const check = (label, note, value, on) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: value, onchange: e => on(e.target.checked) }), h('span', {}, h('b', {}, label), note && h('small', {}, note)));
