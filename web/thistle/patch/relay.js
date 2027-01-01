/* The Patch's way round: when two people's networks won't let them connect directly, their messages go through public
   Nostr relays instead. The relays pass them on without keeping them, and see only scrambled text: it's locked with a
   key made from the room, on top of a private room's own password. (MIT) */
(function (root) {
'use strict';
const RELAYS = ['wss://relay.snort.social', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://nostr.mom', 'wss://relay.nostr.net', 'wss://nostr.data.haus'];
const KIND = 25117, sub = crypto.subtle, te = new TextEncoder(), td = new TextDecoder(); // 20000 to 29999 are never stored
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join(''), sha = async (...p) => new Uint8Array(await sub.digest('SHA-256', new Uint8Array(p.flatMap(x => [...x]))));
const num = b => BigInt('0x' + hex(b)), b32 = n => Uint8Array.from(n.toString(16).padStart(64, '0').match(/../g), x => parseInt(x, 16));
const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }, unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// Relays want each message signed the way Bitcoin does it (BIP 340). The key is new every time and says nothing about you
const P = 2n ** 256n - 2n ** 32n - 977n, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n, mod = (a, m = P) => { const r = a % m; return r < 0n ? r + m : r; };
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n, 1n];
const inv = a => { let [x, y, u, v] = [mod(a), P, 1n, 0n]; while (x > 1n) { const q = y / x; [x, y] = [y - q * x, x]; [u, v] = [v - q * u, u]; } return mod(u); };
const dbl = ([x, y, z]) => { if (!y) return [0n, 1n, 0n]; const a = mod(x * x), b = mod(y * y), c = mod(b * b), d = mod(2n * ((x + b) * (x + b) - a - c)), e = 3n * a, X = mod(e * e - 2n * d); return [X, mod(e * (d - X) - 8n * c), mod(2n * y * z)]; };
const add = (p, q) => { if (!p[2]) return q; if (!q[2]) return p; const z1 = mod(p[2] * p[2]), z2 = mod(q[2] * q[2]), u1 = mod(p[0] * z2), u2 = mod(q[0] * z1), s1 = mod(p[1] * q[2] * z2), s2 = mod(q[1] * p[2] * z1); if (u1 === u2) return s1 === s2 ? dbl(p) : [0n, 1n, 0n]; const h = mod(u2 - u1), r = mod(s2 - s1), h2 = mod(h * h), h3 = mod(h * h2), v = mod(u1 * h2), X = mod(r * r - h3 - 2n * v); return [X, mod(r * (v - X) - s1 * h3), mod(h * p[2] * q[2])]; };
const POW = []; const times = k => { if (!POW.length) for (let p = G, i = 0; i < 256; i++, p = dbl(p)) POW.push(p); let r = [0n, 1n, 0n]; for (let i = 0; k; i++, k >>= 1n) if (k & 1n) r = add(r, POW[i]); const z = inv(r[2]), z2 = mod(z * z); return [mod(r[0] * z2), mod(r[1] * z2 * z)]; };
const tagged = async (t, ...p) => { const h = await sha(te.encode(t)); return sha(h, h, ...p); };
class Key {
  constructor(secret) { let d = secret ? num(secret) : 0n; while (d < 1n || d >= N) d = num(crypto.getRandomValues(new Uint8Array(32))); const [x, y] = times(d); this.d = y & 1n ? N - d : d; this.x = b32(x); this.pub = hex(this.x); }
  async sign(m, aux = crypto.getRandomValues(new Uint8Array(32))) {
    const t = b32(this.d ^ num(await tagged('BIP0340/aux', aux))), k0 = mod(num(await tagged('BIP0340/nonce', t, this.x, m)), N), [rx, ry] = times(k0), k = ry & 1n ? N - k0 : k0, r = b32(rx);
    return hex(r) + hex(b32(mod(k + mod(num(await tagged('BIP0340/challenge', r, this.x, m)), N) * this.d, N)));
  }
}

class Relay {
  /** room: the room's secret number. heard(wire) gets each message, changed() runs when a relay comes or goes. */
  constructor(room, heard, changed, urls = RELAYS) { Object.assign(this, { room, heard, changed, urls }); this.socks = new Map(); this.seen = new Set(); this.on = false; }
  async start() {
    this.on = true; const r = te.encode(this.room); this.me = new Key(); this.tag = hex((await sha(te.encode('thistle-patch-tag:'), r)).slice(0, 20)); this.aes = await sub.importKey('raw', await sha(te.encode('thistle-patch-seal:'), r), 'AES-GCM', false, ['encrypt', 'decrypt']);
    if (this.on) for (const u of this.urls) this.connect(u, 0);
  }
  stop() { this.on = false; for (const s of this.socks.values()) s.close(); this.socks.clear(); }
  connect(url, tries) {
    if (!this.on) return; let ws; try { ws = new WebSocket(url); } catch { return; }
    ws.onopen = () => { if (!this.on) return ws.close(); tries = 0; ws.send(JSON.stringify(['REQ', 'patch', { kinds: [KIND], '#t': [this.tag], limit: 1 }])); this.socks.set(url, ws); this.changed(); };
    ws.onmessage = e => { if (typeof e.data === 'string' && e.data.length < 40000) this.read(e.data).catch(() => {}); };
    ws.onclose = () => { this.socks.delete(url); this.changed(); if (this.on) setTimeout(() => this.connect(url, tries + 1), Math.min(300000, 5000 * 2 ** tries)); };
    ws.onerror = () => {};
  }
  async read(text) {
    const m = JSON.parse(text), ev = m[2]; if (m[0] !== 'EVENT' || !ev || ev.kind !== KIND || ev.pubkey === this.me.pub || typeof ev.id !== 'string' || typeof ev.content !== 'string' || this.seen.has(ev.id)) return;
    this.seen.add(ev.id); if (this.seen.size > 3000) this.seen.delete(this.seen.values().next().value);
    const b = unb64(ev.content); this.heard(td.decode(await sub.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, this.aes, b.slice(12)))); // the Patch checks who wrote it
  }
  /** How many relays took it. */
  async send(wire) {
    if (!this.socks.size) return 0; const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv }, this.aes, te.encode(wire)));
    const ev = { pubkey: this.me.pub, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [['t', this.tag]], content: b64(new Uint8Array([...iv, ...c])) }, id = await sha(te.encode(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content])));
    const text = JSON.stringify(['EVENT', { id: hex(id), ...ev, sig: await this.me.sign(id) }]); let n = 0; for (const s of this.socks.values()) if (s.readyState === 1) { s.send(text); n++; } return n;
  }
}
root.PatchRelay = { Relay, Key, RELAYS, hex };
})(globalThis);
