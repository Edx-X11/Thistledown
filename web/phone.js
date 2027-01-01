/* Inside the Android app: notifications, staying connected, files, the Back button and links go through the app around this
   page. On every other device nothing here does anything. (MIT) */
'use strict';
const Phone = {
  on: !!Shell, n: 0, goes: new Map(), front: true,
  /** What the app around us says: may it notify, does it stay on, is it spared from battery saving. */
  state() { try { return JSON.parse(TDShell.state()); } catch { return {}; } },
  notify(title, text, go, kind = 'message') { const id = ++this.n; if (go) { this.goes.set(id, go); if (this.goes.size > 60) this.goes.delete(this.goes.keys().next().value); } Shell.send({ op: 'notify', id, title, text, kind }); },
  /** Somebody tapped one. */
  tapped(id) { const go = this.goes.get(id); this.goes.delete(id); go?.(); },
  /** Back: closes what's open, then goes from people to the chat to the channels. False when there's nothing left. */
  back() {
    const m = document.querySelector('.menu'); if (m) { dispatchEvent(new PointerEvent('pointerdown')); m.remove(); return true; } const d = [...document.querySelectorAll('dialog[open]')].pop(); if (d) { d.close(); return true; } const p = document.querySelector('.picker:not([hidden])'); if (p) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (p.isConnected && !p.hidden) p.remove(); return true; }
    if ($('app').hidden || innerWidth >= 1000) return false; const at = $('app').dataset.pane; if (at === 'people') { UI.pane('chat'); return true; } if (at === 'chat') { UI.pane('nav'); return true; } return false;
  },
  paint() { const s = getComputedStyle(document.documentElement), c = h('canvas', { width: 1, height: 1 }).getContext('2d'); c.fillStyle = s.getPropertyValue('--deep').trim() || '#0f080c'; c.fillRect(0, 0, 1, 1); const [r, g, b] = c.getImageData(0, 0, 1, 1).data, k = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join(''); if (k !== this.was) { this.was = k; Shell.send({ op: 'paint', c: k, light: r * .3 + g * .59 + b * .11 > 140 }); } },
  call() { const on = !!Calls.now; if (on !== this.calling) { this.calling = on; Shell.send({ op: 'call', on, cam: !!Calls.now?.mine.cam }); } },
  start() {
    if (!this.on) return; document.documentElement.classList.add('phone'); this.paint(); new MutationObserver(soon(() => this.paint(), 200)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'], childList: true, subtree: false }); new MutationObserver(soon(() => this.paint(), 200)).observe(document.head, { childList: true, subtree: true, characterData: true });
    hear('call', () => this.call()); hear('ringing', s => { if (!this.front) this.notify(s.name, 'Is calling you', () => UI.go(s, 'dm'), 'call'); }); hear('asked', () => { if (!this.front) this.notify('A friend request', 'Somebody wants to add you', () => UI.home()); }); Shell.send({ op: 'ready' });
  },
  settings(show) {
    const s = this.state(); return [!s.notify && h('div', { class: 'acts left' }, h('button', { type: 'button', class: 'main', onclick: () => { Shell.send({ op: 'ask-notify' }); setTimeout(() => show('notes'), 4000); } }, 'Allow notifications')),
      sw('Stay connected in the background', s.stay, v => { Shell.send({ op: 'stay', on: v }); setTimeout(() => show('notes'), 400); }, 'Messages, calls and IRC reach you with the app closed. Android shows a small notice while it\'s on, and it uses some battery.'),
      s.stay && !s.battery && [h('p', { class: 'quiet' }, 'Android may still cut the connection to save battery when the phone lies still.'), h('div', { class: 'acts left' }, h('button', { type: 'button', onclick: () => { Shell.send({ op: 'battery' }); setTimeout(() => show('notes'), 6000); } }, 'Let it run without limits'))]];
  },
};
/** Saves a file where the person keeps files: the browser's way, or the phone's Downloads. */
async function saveFile(blob, name) {
  if (!Shell) { const u = URL.createObjectURL(blob), a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return; }
  const id = ++Phone.n, size = 3 << 18; for (let i = 0; i < blob.size || !i; i += size) { const b = new Uint8Array(await blob.slice(i, i + size).arrayBuffer()); Shell.send({ op: 'save', id, name, data: b64(b), end: i + size >= blob.size }); await wait(0); }
}
