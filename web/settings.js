/* Settings, kept on this device. (MIT) */
'use strict';
const Settings = {
  v: { theme: 'auto', mood: '', size: 15, dense: false, lan: true, relays: null, turn: null, strip: true, auto: 8, notify: 'mentions', fresh: true, sounds: true, mic: '', cam: '', out: '', noise: true, ptt: false, pttKey: 'Backquote', blocked: [], fx: true, glow: true, css: '', themes: [], wall: null, extras: {}, swaps: [], pals: [], hide: false, cards: true, carry: true, notHere: [], act: null, seeGames: false, seePrograms: false, seeMusic: false, programs: [], names: {} },
  async load() { Object.assign(this.v, await Store.load('settings', {})); }, save: soon(() => Store.save('settings', Settings.v).catch(oops), 200),
  set(k, v) { this.v[k] = v; this.save(); tellAll('settings', k); },
  get lan() { return this.v.lan; }, get strip() { return this.v.strip; }, get relays() { return this.v.relays || Relays.DEFAULT; },
  ice() { const l = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]; if (this.v.turn?.urls) l.push({ urls: this.v.turn.urls, username: this.v.turn.user || '', credential: this.v.turn.pass || '' }); return l; },
  blocked(pub) { return this.v.blocked.includes(pub); },
};
