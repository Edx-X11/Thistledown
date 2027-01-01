/* Who you are: a signing key made on this device. The same key is used for your friend code, your messages and the
   private line to each friend. (MIT) */
'use strict';
const te = new TextEncoder(), td = new TextDecoder(), sub = crypto.subtle, rnd = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async x => new Uint8Array(await sub.digest('SHA-256', typeof x === 'string' ? te.encode(x) : x));
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' }, PUB = /^[A-Za-z0-9_-]{87}$/;
const aesKey = (raw, use = ['encrypt', 'decrypt']) => sub.importKey('raw', raw, 'AES-GCM', false, use);
const seal = async (k, text) => { const iv = rnd(12), c = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv }, k, te.encode(text))), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return b64(o); };
const unseal = async (k, s) => { const b = unb64(s); return td.decode(await sub.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, k, b.slice(12))); };
/** One line of somebody's own words: no line breaks, control characters or direction tricks. */
/** Reads what somebody else wrote. An object that says what "toString" is would throw wherever it's treated as text. */
const tame = t => /toString|valueOf|toJSON|__proto__|\\u/.test(t) ? JSON.parse(t, (k, v) => ['toString', 'valueOf', 'toJSON', '__proto__'].includes(k) ? undefined : v) : JSON.parse(t);
const plainObj = o => !!o && typeof o === 'object' && !Array.isArray(o), asText = s => typeof s === 'string' ? s : typeof s === 'number' ? String(s) : '';
const oneLine = (s, n) => asText(s).normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const manyLines = (s, n) => asText(s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, n);
const colour = s => /^#[0-9a-f]{6}$/i.test(s || '') ? s.toLowerCase() : '';

const Me = {
  pub: '', fp: '', key: null, jwk: null, p: null, keys: new Map(), fps: new Map(),
  async load() { const j = await Store.load('me', null); if (!j) return false; await this.take(j); return true; },
  async create(name) { const k = await sub.generateKey(EC, true, ['sign', 'verify']); await this.take({ jwk: await sub.exportKey('jwk', k.privateKey), pub: b64(await sub.exportKey('raw', k.publicKey)), since: Date.now(), p: { name: oneLine(name, 32), bio: '', c1: '#c46b78', c2: '#331a26', status: 'on', say: '', t: Date.now() } }); await this.save(); },
  async take(j) { this.jwk = j.jwk; this.pub = j.pub; this.since = j.since; this.p = j.p; this.key = await sub.importKey('jwk', j.jwk, EC, false, ['sign']); const { key_ops, ext, alg, use, ...d } = j.jwk; this.dh = await sub.importKey('jwk', d, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']); this.fp = await this.print(this.pub); },
  save() { return Store.save('me', { jwk: this.jwk, pub: this.pub, since: this.since, p: this.p }); },
  sign: async function (text) { return b64(await sub.sign(SIG, this.key, te.encode(text))); },
  async check(pub, sig, text) { let k = this.keys.get(pub); if (!k) { k = await sub.importKey('raw', unb64(pub), EC, false, ['verify']); if (this.keys.size > 5000) this.keys.clear(); this.keys.set(pub, k); } return sub.verify(SIG, k, unb64(sig), te.encode(text)); },
  /** A short fingerprint two people can read to each other. */
  async print(pub) { let f = this.fps.get(pub); if (!f) { f = hex(await sha(unb64(pub))).slice(0, 24).replace(/(.{4})(?=.)/g, '$1 '); this.fps.set(pub, f); } return f; },
  /** The secret only the two of you can work out (ECDH). Neither side has to send it. */
  async with(pub) { const k = await sub.importKey('raw', unb64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []), bits = new Uint8Array(await sub.deriveBits({ name: 'ECDH', public: k }, this.dh, 256)), two = [this.pub, pub].sort().join(); return hex(await sha(new Uint8Array([...bits, ...te.encode('thistledown-dm:' + two)]))); },
};

/* A backup: everything about you in one file, locked with a password (PBKDF2, 600,000 rounds, then AES-256-GCM). */
const Backup = {
  ROUNDS: 600000,
  async key(pw, salt, rounds) { return sub.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, await sub.importKey('raw', te.encode(pw.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); },
  KEYS: ['me', 'spaces', 'friends', 'networks', 'settings', 'scripts', 'apps', 'patch', 'gifs'],
  async make(pw) { if (pw.length < 10) throw new Error('Use at least 10 characters. A few random words work well.'); const d = {}; for (const k of this.KEYS) d[k] = await Store.load(k, null); const salt = rnd(16); return JSON.stringify({ app: 'thistledown', v: 1, rounds: this.ROUNDS, salt: b64(salt), box: await seal(await this.key(pw, salt, this.ROUNDS), JSON.stringify(d)) }); },
  async use(text, pw) { let a; try { a = JSON.parse(text); } catch {} if (a?.app !== 'thistledown' || a.v !== 1 || !(a.rounds >= 100000 && a.rounds <= 5e6)) throw new Error("That isn't a Thistledown backup."); let d; try { d = JSON.parse(await unseal(await this.key(pw, unb64(a.salt), a.rounds), a.box)); } catch { throw new Error('That password is wrong, or the file is damaged.'); } for (const k of this.KEYS) if (d[k] != null) await Store.save(k, d[k]); },
};
