/* Small helpers everything else uses: elements, icons, notices, dialogs and dates. (MIT) */
'use strict';
const $ = id => document.getElementById(id);
/** Makes an element. Text always goes in as text, never as HTML. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag), later = [];
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k === 'value' && tag !== 'option') later.push(() => e.value = v); // a text area has no value attribute
    else if (k in e && typeof v !== 'string' && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false)); for (const f of later) f(); return e;
}
/** Empties an element and fills it again, leaving out anything that isn't there. */
const fill = (e, ...kids) => e.replaceChildren(...kids.flat(9).filter(x => x != null && x !== false && x !== ''));
const PATHS = {
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', back: 'M15 5l-7 7 7 7', hash: 'M9 4L7 20M17 4l-2 16M4 9h16M3.5 15h16', voice: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3', micoff: 'M9 9v3a3 3 0 0 0 5 2.2M15 11V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.7 3M12 18v3M3 3l18 18', ear: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 4 0v3a2 2 0 0 1-4 0zM16 15a2 2 0 0 1 4 0v3a2 2 0 0 1-4 0z', earoff: 'M4 15v-3a8 8 0 0 1 12.6-6.5M19.4 9A8 8 0 0 1 20 12v3M4 15a2 2 0 0 1 4 0v3a2 2 0 0 1-4 0zM16 16v2a2 2 0 0 0 3.5 1M3 3l18 18',
  cam: 'M3 7h12v10H3zM15 11l6-4v10l-6-4', screen: 'M3 5h18v12H3zM8 21h8M12 17v4M12 14V8M9 11l3-3 3 3', hang: 'M4 14c4-5 12-5 16 0l-2.5 2.5-3-1.5v-2a9 9 0 0 0-5 0v2l-3 1.5z', phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1', people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.700 3.500 5.500', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', clip: 'M19 11l-7 7a4 4 0 0 1-6-6l8-8a3 3 0 0 1 4 4l-8 8a1 1 0 0 1-2-2l7-7',
  weak: 'M4 19h1M9 19v-4M14 19v-8M19 19V7M3 4l18 16', thistle: 'M12 21v-6M8 9.500c-1 3.500 1 6 4 6s5-2.500 4-6M7 4l2.500 5M12 3v6M17 4l-2.500 5M7.500 9.500h9M12 19c-2 0-3.500-1-4-2.500M12 20c2 0 3.500-1 4-2.500', crown: 'M4 18h16M4.500 15L3 7l5 3.500L12 5l4 5.500L21 7l-1.500 8z', heart: 'M12 20C5 15.500 3.500 12 3.500 9a4.300 4.300 0 0 1 8.500-1.500A4.300 4.300 0 0 1 20.500 9c0 3-1.500 6.500-8.500 11z', bolt: 'M13 3L5 13.500h6L10 21l8-10.500h-6z', bug: 'M12 8a4 4 0 0 1 4 4v3a4 4 0 0 1-8 0v-3a4 4 0 0 1 4-4zM9 8L7.500 5M15 8l1.500-3M8 12H4M20 12h-4M8 16l-3 2.500M16 16l3 2.500M12 11v7', brush: 'M20 4L10 14M10 14c-3-1-5 1-5 3.500 0 1-.5 1.500-1.500 2 3 1 8 .5 8.500-3.500zM13.500 7.500l3 3', spanner: 'M14.500 6.500a4.500 4.500 0 0 0-5.800 5.800L3.500 17.500l3 3 5.200-5.200a4.500 4.500 0 0 0 5.800-5.800L14.500 12 12 9.500z', sprout: 'M12 21v-9M12 13c0-4-3-6-8-6 0 4 3 6 8 6zM12 11c0-4 3-6.500 8-6.500 0 4.500-3 6.500-8 6.500z',
  smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.500 14c1.500 2.500 5.500 2.500 7 0M9 9.500v.1M15 9.500v.1', send: 'M4 12l16-8-6 16-3-7z', reply: 'M10 7L4 12l6 5v-3c5 0 8 1 10 4-.5-6-4-8-10-8z', edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13', more: 'M6 12v.1M12 12v.1M18 12v.1', down: 'M6 9l6 6 6-6', invite: 'M10 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3.500 20c0-4 3-6 6.500-6 1.500 0 2.800.4 4 1.100M18 14v6M15 17h6', star: 'M12 4l2.500 5.200 5.500.7-4 3.900 1 5.600-5-2.800-5 2.800 1-5.600-4-3.900 5.500-.7z', bot: 'M5 9h14v10H5zM12 9V5M9 13v2M15 13v2M2.500 12v4M21.500 12v4', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', file: 'M6 3h8l4 4v14H6zM14 3v4h4', get: 'M12 4v11M7 11l5 5 5-5M5 20h14', home: 'M4 11l8-7 8 7M6 10v10h12V10', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.500 2h-15zM10 21h4', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', flag: 'M6 21V4h11l-2 4 2 4H6', xmpp: 'M4 5l6.500 7L4 19M20 5l-6.500 7 6.500 7', matrix: 'M7 4H4v16h3M17 4h3v16h-3M8.500 16v-6M8.500 11.500c0-2 3.500-2 3.500 0V16M12 11.500c0-2 3.500-2 3.500 0V16' };
function icon(n) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', PATHS[n] || ''); s.append(p); return s; }
/** A round button with only an icon. Its name is what screen readers and the tooltip say. */
const ib = (n, label, onclick, more = {}) => h('button', { type: 'button', class: 'ib ' + (more.class || ''), 'aria-label': label, title: label, onclick, ...(more.pressed != null ? { 'aria-pressed': String(more.pressed) } : {}), disabled: more.disabled }, icon(n));

function toast(text, action, ms = 5000) {
  let t; const done = new Promise(res => { const off = v => { clearTimeout(t); d.remove(); res(v); }, d = h('div', { class: 'toast' }, h('span', {}, text), action && h('button', { type: 'button', onclick: () => off(true) }, action)); $('toasts').append(d); try { $('toasts').hidePopover(); } catch {} try { $('toasts').showPopover(); } catch {} while ($('toasts').children.length > 4) $('toasts').firstChild.remove(); t = setTimeout(() => off(false), ms); }); return done;
}
const oops = e => { console.warn(e); toast(e?.message || String(e), null, 8000); };
/** Runs something from a button: no double presses, and mistakes are said out loud. */
const busy = f => async function (ev) { ev?.preventDefault?.(); const b = ev?.submitter || ev?.currentTarget; if (b?.disabled) return; if (b && 'disabled' in b) b.disabled = true; try { return await f.call(this, ev); } catch (e) { oops(e); } finally { if (b && 'disabled' in b) b.disabled = false; } };

/** A dialog that closes with Escape or a press outside, and cleans up after itself. */
function dialog(title, cls, ...kids) {
  const d = h('dialog', { 'aria-label': title, class: cls || '' }, h('header', {}, h('h2', {}, title), ib('close', 'Close', () => d.close())), h('div', { class: 'sheet' }, kids));
  d.addEventListener('close', () => d.remove()); d.addEventListener('pointerdown', e => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } });
  document.body.append(d); d.showModal(); return d;
}
const ask = (title, text, yes, risk) => new Promise(r => { let v = false; const d = dialog(title, 'small', h('p', {}, text), h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'button', class: risk ? 'risk' : 'main', onclick: () => { v = true; d.close(); } }, yes))); d.addEventListener('close', () => r(v)); });
/** One question with one answer, or null. */
const prompt1 = (title, label, value, yes, opt = {}) => new Promise(r => { let v = null; const i = h('input', { value: value || '', maxlength: String(opt.max || 200), placeholder: opt.hint || '', autocomplete: 'off', required: !opt.empty, type: opt.type || 'text' }), d = dialog(title, 'small', h('form', { onsubmit: e => { e.preventDefault(); v = i.value.trim(); d.close(); } }, h('label', {}, label, i), h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'main' }, yes || 'Save')))); i.select(); d.addEventListener('close', () => r(v)); });
/** A menu beside a button or the pointer: [[label, run, risk]], null for a line. */
function menu(at, items) {
  document.querySelector('.menu')?.remove(); const was = document.activeElement;
  const m = h('div', { class: 'menu', role: 'menu' }, items.map(i => i ? h('button', { type: 'button', role: 'menuitem', class: i[2] ? 'risk' : '', onclick: () => { off(); i[1](); } }, i[0]) : h('hr')));
  const off = () => { m.remove(); removeEventListener('pointerdown', out, true); was?.focus?.(); }, out = e => { if (!m.contains(e.target)) off(); };
  (document.querySelector('dialog[open]:last-of-type') || document.body).append(m); const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.clientX, bottom: at.clientY, top: at.clientY, right: at.clientX };
  m.style.left = Math.max(6, Math.min(r.left, innerWidth - m.offsetWidth - 6)) + 'px'; m.style.top = (r.bottom + m.offsetHeight + 8 > innerHeight ? Math.max(6, r.top - m.offsetHeight - 4) : r.bottom + 4) + 'px';
  m.onkeydown = e => { const b = [...m.querySelectorAll('button')], i = b.indexOf(document.activeElement); if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); off(); } else if (e.key === 'ArrowDown') { e.preventDefault(); b[(i + 1) % b.length].focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); } };
  m.querySelector('button')?.focus(); setTimeout(() => addEventListener('pointerdown', out, true));
}
/** Makes a parent hold exactly these children, moving only what's out of place, so a playing video isn't disturbed. */
function keepIn(parent, kids) { let at = parent.firstChild; for (const k of kids) { if (k === at) at = at.nextSibling; else parent.insertBefore(k, at); } while (at) { const n = at.nextSibling; at.remove(); at = n; } }

const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const short = t => clock(t).replace(/\s?[AP]\.?M\.?$/i, '');
const dayName = t => { const d = new Date(t), n = new Date(), y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }) }); };
const bytes = n => n < 1000 ? n + ' B' : n < 1e6 ? Math.round(n / 1e3) + ' kB' : n < 1e9 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e9).toFixed(2) + ' GB';
const copyText = async t => { try { await navigator.clipboard.writeText(t); } catch { const a = h('textarea', { value: t }); (document.querySelector('dialog[open]') || document.body).append(a); a.select(); document.execCommand('copy'); a.remove(); } toast('Copied'); };
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Runs soon, once, however often it's asked. */
const soon = (f, ms = 0) => { let t = 0; return () => { if (!t) t = ms ? setTimeout(() => { t = 0; f(); }, ms) : requestAnimationFrame(() => { t = 0; f(); }); }; };
/** The app's own messages between its parts. */
const Wire = new EventTarget(), tellAll = (type, detail) => Wire.dispatchEvent(Object.assign(new Event(type), { detail })), hear = (type, f) => Wire.addEventListener(type, e => f(e.detail));
