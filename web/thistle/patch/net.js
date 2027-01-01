/* The Patch: IRC-style rooms straight between browsers. (MIT)
   Finding each other: WebTorrent trackers pass on the WebRTC handshake (they see a room's hash, never its messages).
   Talking: WebRTC data channels. Every message is signed by its sender and passed along to everyone connected, so a
   room works even when some people can't reach each other directly. When nobody can connect someone, relay.js carries
   their messages. Rooms with a password are encrypted as well. */
(function (root) {
'use strict';
const TRACKERS = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev'];
const ICE = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const MAX_PEERS = 12, MAX_TEXT = 2000, MAX_CODE = 4000, MAX_WIRE = 12000, SKEW = 10 * 60e3;
const te = new TextEncoder(), td = new TextDecoder(), sub = crypto.subtle;
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const bin = b => String.fromCharCode(...new Uint8Array(b)), rnd = n => crypto.getRandomValues(new Uint8Array(n));
const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const cleanNick = s => String(s ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}_\-[\]\\^{}|]/gu, '').slice(0, 20);
const cleanRoom = s => { s = String(s ?? '').trim().toLowerCase().normalize('NFKC').replace(/^#*/, ''); return /^[\p{L}\p{N}_-]{1,32}$/u.test(s) ? '#' + s : null; };
// line breaks, control characters and direction overrides can't be used to fake somebody else's line
const cleanText = s => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, MAX_TEXT);

// code keeps its lines and tabs; its first line is the language
const cleanCode = s => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, MAX_CODE);
const SHOWN = ['msg', 'me', 'code'];

class Identity {
  static async load(store) {
    const me = new Identity(); let j = await store.get('patch.key');
    if (!j) { const k = await sub.generateKey(ALG, true, ['sign', 'verify']); j = { priv: await sub.exportKey('jwk', k.privateKey), pub: b64(await sub.exportKey('raw', k.publicKey)) }; await store.set('patch.key', j); }
    me.key = await sub.importKey('jwk', j.priv, ALG, false, ['sign']); me.pub = j.pub; me.id = await Identity.idOf(j.pub);
    me.nick = cleanNick(await store.get('patch.nick')) || 'guest' + Math.floor(Math.random() * 9000 + 1000); return me;
  }
  static async idOf(pub) { return b64(await sub.digest('SHA-256', unb64(pub))).slice(0, 12); }
}
const body = m => te.encode(JSON.stringify([m.room, m.kind, m.id, m.pub, m.nick, m.ts, m.text]));

class Room extends EventTarget {
  constructor(name, password, me, opt = {}) {
    super(); this.name = name; this.password = password || ''; this.me = me; this.trackers = opt.trackers || TRACKERS; this.ice = opt.ice || ICE; this.relays = opt.relays || root.PatchRelay?.RELAYS || [];
    this.peers = new Map(); this.offers = new Map(); this.socks = new Map(); this.seen = new Map(); this.members = new Map(); this.keys = new Map(); this.rates = new Map(); this.open = false;
    this.peerId = bin(rnd(20));
  }
  emit(t, d) { this.dispatchEvent(Object.assign(new Event(t), { detail: d })); }
  async join() {
    this.open = true;
    if (this.password) {
      const k = await sub.importKey('raw', te.encode(this.password), 'PBKDF2', false, ['deriveBits']), bits = new Uint8Array(await sub.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('thistle-patch:' + this.name), iterations: 310000 }, k, 512));
      this.hash = bin(bits.slice(0, 20)); this.aes = await sub.importKey('raw', bits.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    } else this.hash = bin((await sub.digest('SHA-256', te.encode('thistle-patch:v1:' + this.name))).slice(0, 20));
    if (!this.open) return;
    for (const t of this.trackers) this.connect(t, 0);
    if (this.relays.length) { this.relay = new root.PatchRelay.Relay(this.hash, w => this.receive(w, 'relay').catch(() => {}), () => { this.emit('state'); clearTimeout(this.hello); this.hello = setTimeout(() => this.say('here', ''), 700); }, this.relays); this.relay.start(); }
    this.beat = setInterval(() => { this.say('here', ''); this.prune(); }, 25000);
    this.again = setInterval(() => { if (this.peers.size < MAX_PEERS) for (const s of this.socks.values()) this.announce(s); }, 45000);
  }
  leave() { if (!this.open) return Promise.resolve(); return Promise.race([this.say('part', ''), new Promise(r => setTimeout(r, 500))]).then(() => new Promise(r => setTimeout(r, 100))).then(() => { this.open = false; clearTimeout(this.hello); this.relay?.stop(); clearInterval(this.beat); clearInterval(this.again); for (const s of this.socks.values()) s.close(); for (const p of this.peers.values()) p.pc.close(); for (const o of this.offers.values()) { clearTimeout(o.t); o.pc.close(); } this.peers.clear(); this.offers.clear(); }); }

  // ---- finding people
  connect(url, tries) {
    if (!this.open) return; let ws; try { ws = new WebSocket(url); } catch { return; }
    ws.onopen = () => { tries = 0; this.socks.set(url, ws); this.emit('state'); this.announce(ws); };
    ws.onmessage = e => { if (typeof e.data === 'string' && e.data.length < 65536) this.signal(ws, e.data).catch(() => {}); };
    ws.onclose = () => { this.socks.delete(url); this.emit('state'); if (this.open) setTimeout(() => this.connect(url, tries + 1), Math.min(120000, 4000 * 2 ** tries)); };
    ws.onerror = () => {};
  }
  pc() { return new RTCPeerConnection({ iceServers: this.ice }); }
  gathered(pc) { return pc.iceGatheringState === 'complete' ? Promise.resolve() : new Promise(r => { const t = setTimeout(r, 3000); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); }); }
  async announce(ws) {
    const offers = [];
    if (this.offers.size < 20) await Promise.all(Array.from({ length: 4 }, async () => {
      const pc = this.pc(), dc = pc.createDataChannel('patch'); await pc.setLocalDescription(await pc.createOffer()); await this.gathered(pc); if (!this.open) return pc.close();
      const id = bin(rnd(20)); this.offers.set(id, { pc, dc, t: setTimeout(() => { if (this.offers.delete(id)) pc.close(); }, 60000) }); offers.push({ offer_id: id, offer: { type: 'offer', sdp: pc.localDescription.sdp } });
    }));
    this.tell(ws, { numwant: offers.length, uploaded: 0, downloaded: 0, left: 1, event: 'started', offers });
  }
  tell(ws, m) { if (ws.readyState === 1) ws.send(JSON.stringify({ action: 'announce', info_hash: this.hash, peer_id: this.peerId, ...m })); }
  async signal(ws, text) {
    const m = JSON.parse(text); if (m.info_hash !== this.hash || typeof m.peer_id !== 'string' || m.peer_id === this.peerId || !this.open) return;
    if (m.offer && typeof m.offer.sdp === 'string') {
      if (this.peers.has(m.peer_id) || this.peers.size >= MAX_PEERS) return; const pc = this.pc(); pc.ondatachannel = e => this.attach(m.peer_id, pc, e.channel, false);
      await pc.setRemoteDescription({ type: 'offer', sdp: m.offer.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await this.gathered(pc);
      this.tell(ws, { to_peer_id: m.peer_id, offer_id: m.offer_id, answer: { type: 'answer', sdp: pc.localDescription.sdp } }); setTimeout(() => { if (pc.connectionState !== 'connected') pc.close(); }, 40000);
    } else if (m.answer && typeof m.answer.sdp === 'string') {
      const o = this.offers.get(m.offer_id); if (!o) return; this.offers.delete(m.offer_id); clearTimeout(o.t); if (this.peers.has(m.peer_id)) return o.pc.close();
      this.attach(m.peer_id, o.pc, o.dc, true); await o.pc.setRemoteDescription({ type: 'answer', sdp: m.answer.sdp });
    }
  }
  attach(id, pc, dc, mine) {
    const up = () => {
      const old = this.peers.get(id); if (old) { if (mine === (this.peerId < id)) { old.pc.close(); } else return pc.close(); } // both sides called: keep the same one
      this.peers.set(id, { pc, dc, n: 0, t: 0 }); this.emit('state'); this.say('here', '');
    };
    if (dc.readyState === 'open') up(); else dc.onopen = up;
    dc.onmessage = e => { const p = this.peers.get(id); if (!p || p.dc !== dc || typeof e.data !== 'string' || e.data.length > MAX_WIRE) return; const now = Date.now(); if (now - p.t > 10000) { p.t = now; p.n = 0; } if (++p.n > 400) return pc.close(); this.receive(e.data, id).catch(() => {}); };
    const gone = () => { const p = this.peers.get(id); if (p && p.pc === pc) { this.peers.delete(id); this.emit('state'); } };
    dc.onclose = gone; pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { pc.close(); gone(); } };
  }

  // ---- talking
  async say(kind, text) {
    const m = { room: this.name, kind, id: b64(rnd(12)), pub: this.me.pub, nick: this.me.nick, ts: Date.now(), text: (kind === 'code' ? cleanCode : cleanText)(text) }; m.sig = b64(await sub.sign(SIG, this.me.key, body(m))); this.seen.set(m.id, m.ts);
    let wire = JSON.stringify(m); if (this.aes) { const iv = rnd(12); wire = JSON.stringify({ iv: b64(iv), c: b64(await sub.encrypt({ name: 'AES-GCM', iv }, this.aes, te.encode(wire))) }); }
    let n = this.pass(wire, null); if (this.relay && (kind === 'here' || kind === 'part' || this.apart())) n += await this.relay.send(wire).catch(() => 0);
    if (SHOWN.includes(kind)) this.emit('message', { ...m, from: this.me.id, own: true, sent: n }); return n;
  }
  /** Is somebody here whose messages only come the long way round? Then ours have to go that way too. */
  apart() { const now = Date.now(); return !this.members.size || [...this.members.values()].some(m => now - m.direct > 60000); }
  pass(wire, except) { let n = 0; for (const [id, p] of this.peers) if (id !== except && p.dc.readyState === 'open' && p.dc.bufferedAmount < 1e6) { try { p.dc.send(wire); n++; } catch {} } return n; }
  async receive(wire, via) {
    let m = JSON.parse(wire); if (this.aes) { if (typeof m.iv !== 'string') return; m = JSON.parse(td.decode(await sub.decrypt({ name: 'AES-GCM', iv: unb64(m.iv) }, this.aes, unb64(m.c)))); }
    if (m.room !== this.name || !['msg', 'me', 'code', 'watch', 'here', 'part'].includes(m.kind) || ![m.id, m.pub, m.sig, m.nick, m.text].every(x => typeof x === 'string') || m.id.length > 24 || m.pub.length > 120 || !Number.isFinite(m.ts) || Math.abs(Date.now() - m.ts) > SKEW || this.seen.has(m.id) || m.text.length > (m.kind === 'code' ? MAX_CODE : MAX_TEXT)) return;
    let k = this.keys.get(m.pub); if (!k) { k = { key: await sub.importKey('raw', unb64(m.pub), ALG, false, ['verify']), id: await Identity.idOf(m.pub) }; if (this.keys.size > 2000) this.keys.clear(); this.keys.set(m.pub, k); }
    if (!await sub.verify(SIG, k.key, unb64(m.sig), body(m)) || this.seen.has(m.id)) return; this.seen.set(m.id, m.ts);
    const r = this.rates.get(k.id) || { t: 0, n: 0 }, now = Date.now(); if (now - r.t > 10000) { r.t = now; r.n = 0; } r.n++; this.rates.set(k.id, r); if (r.n > 15) return; // a flood stops here instead of being passed on
    this.pass(wire, via); if (k.id === this.me.id) return;
    const nick = cleanNick(m.nick) || 'guest', old = this.members.get(k.id);
    if (m.kind === 'part') { if (old && old.at <= m.ts) { this.members.delete(k.id); this.emit('part', { from: k.id, nick }); } return; }
    const direct = via === 'relay' ? old?.direct || 0 : now; if (!old || old.at <= m.ts) this.members.set(k.id, { nick, at: m.ts, heard: now, direct }); else { old.heard = now; old.direct = direct; }
    if (!old && via === 'relay' && !this.wave) this.wave = setTimeout(() => { this.wave = 0; if (this.open) this.say('here', ''); }, 200 + Math.random() * 1200);
    if (!old) this.emit('join', { from: k.id, nick }); else if (old.nick !== nick && old.at <= m.ts) this.emit('nick', { from: k.id, old: old.nick, nick });
    if (m.kind === 'watch') return this.emit('watch', { from: k.id, nick, text: m.text });
    if (SHOWN.includes(m.kind)) { const text = (m.kind === 'code' ? cleanCode : cleanText)(m.text); if (text) this.emit('message', { kind: m.kind, text, nick, from: k.id, ts: m.ts }); }
  }
  prune() { const now = Date.now(); for (const [id, m] of this.members) if (now - m.heard > 90000) { this.members.delete(id); this.emit('part', { from: id, nick: m.nick }); } for (const [id, t] of this.seen) if (now - t > 2 * SKEW) this.seen.delete(id); }
}
root.Patch = { Room, Identity, cleanNick, cleanRoom, cleanText, cleanCode, TRACKERS };
})(globalThis);
