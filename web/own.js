/* Your own devices, together. (MIT)
   Every device with your account works out the same secret from your account's key, so they find each other and nobody
   else can. A copy of the Thistledown program keeps IRC connected; your phone, which can't open IRC by itself, uses it
   from there. Both are one person on the network: one nickname, the same channels, and what was missed is filled in. */
'use strict';
const Own = {
  /** Only a computer keeps IRC for the others. The Android app can be on IRC by itself, but uses the computer when it's around. */
  get base() { return Store.core && !Store.mobile; },
  mesh: null, began: 0, links: new Map(), users: new Map(), told: '',
  async start() {
    if (this.mesh || (this.base && !Settings.v.carry) || !Me.jwk?.d) return; const secret = hex(await sha('thistledown-own:' + Me.jwk.d)); if (this.mesh) return;
    this.mesh = new Mesh(secret, { presence: () => this.presence(), barred: p => p !== Me.pub, event: (k, d, who, id) => { if (k === 'people') this.look(); else if (k === 'own' && who?.pub === Me.pub) this.hear(id, d); } }); this.began = Date.now(); await this.mesh.start();
  },
  async stop() { const m = this.mesh; this.mesh = null; this.users.clear(); this.links.clear(); await m?.stop(); },
  get nets() { return Nets.all.filter(n => !n.twitch); },
  presence() { return { own: 1, core: this.base, name: ({ darwin: 'your Mac', windows: 'your PC', linux: 'your Linux computer' })[Store.info.platform] || 'your computer', nets: this.base ? this.nets.slice(0, 20).map(n => ({ id: n.d.id, name: n.d.name, host: n.d.host || '', port: n.d.port, tls: !!n.d.tls, any: !!n.d.any, nick: n.nick, up: n.up })) : [] }; },
  /** The computer that carries IRC for this device, if one is around. */
  get home() { if (this.base || !this.mesh) return null; let b = null; for (const [id, w] of this.mesh.people) if (w.pub === Me.pub && w.state.core && Array.isArray(w.state.nets) && (!b || (w.state.nets.length - b.nets.length || w.since - b.since) > 0)) b = { id, name: oneLine(w.state.name, 30) || 'your computer', nets: w.state.nets, since: w.since }; return b; },
  direct(id) { return !!this.mesh?.peers.get(id)?.up; },

  /** Somebody came, left or changed. */
  look() {
    if (!this.mesh) return; if (this.base) { for (const id of this.users.keys()) if (!this.mesh.people.has(id)) this.users.delete(id); return; }
    const h = this.home, gone = Settings.v.notHere || [];
    for (const n of this.nets) if (n.via && (!h || n.via !== h.id)) { n.via = null; n.down('Lost touch with your computer'); if (!Store.core) n.set('Waiting for your computer'); }
    if (!h) return; for (const o of h.nets.slice(0, 20)) {
      if (!o || !/^[\w-]{1,40}$/.test(o.id || '') || gone.includes(o.id)) continue; const n = this.nets.find(x => x.d.id === o.id) || this.nets.find(x => !x.d.ws && !x.carries && x.d.host && x.d.host === o.host && !h.nets.some(y => y?.id === x.d.id));
      if (!n) { Nets.add({ id: o.id, name: oneLine(o.name, 40) || 'IRC', host: oneLine(o.host, 120), port: +o.port || 6697, tls: o.tls !== false, any: !!o.any, nick: oneLine(o.nick, 40) || 'me', auto: true, join: [] }).catch(oops); continue; }
      n.carries = o.id; if (n.d.ws || n.quit) continue; if (o.up && (!n.via || (!n.up && Date.now() - n.asked > 20000))) n.connect(); else if (!o.up && (n.via || !Store.core)) { if (n.via) { n.via = null; n.down(''); } if (!Store.core) n.set(`Not connected on ${h.name}`); }
    }
    tellAll('people', this);
  },
  /** Does the computer have this network, connected? */
  offer(n, h = this.home) { return h?.nets.find(o => o?.id === (n.carries || n.d.id)) || h?.nets.find(o => o && n.d.host && o.host === n.d.host); },
  offers(n) { return !!this.offer(n)?.up; },
  /** Just opened: the computer may not have answered yet. */
  early() { return Store.mobile && Date.now() - (this.began || (this.began = Date.now())) < 7000; },
  /** This device wants a network it can't open itself. */
  attach(n) {
    const h = this.home, o = this.offer(n, h); clearInterval(n.ping); n.pipe = null; n.via = null; if (!o?.up) return n.set(h && o ? `Not connected on ${h.name}` : 'Waiting for your computer');
    n.carries = o.id; n.via = h.id; n.asked = Date.now(); n.set('Connecting'); let last = 0; for (const r of n.rooms.values()) for (const m of r.lines) if (!m.sys && m.t > last) last = m.t;
    n.pipe = { send: l => this.send(h.id, { n: o.id, l }), close: () => { if (n.via === h.id) { n.via = null; this.send(h.id, { off: o.id }); n.down(''); } } }; this.send(h.id, { at: o.id, s: last });
  },
  add(d) { const h = this.home; if (!h) throw new Error('Your computer isn\'t around any more.'); this.send(h.id, { add: { name: d.name, host: d.host, port: d.port, tls: !!d.tls, any: !!d.any, ws: d.ws || '', nick: d.nick, acct: d.acct || '', sasl: d.sasl || '', pass: d.pass || '', real: d.real || '', perform: d.perform || '', join: d.join || [] } }); Settings.set('notHere', []); return h; },

  // ---- lines between the two: numbered, because relays don't keep them in order
  link(id) { let l = this.links.get(id); if (!l) this.links.set(id, l = { out: 0, next: 0, wait: new Map(), q: [], t: 0, gap: 0 }); return l; },
  send(id, x) { const l = this.link(id); l.q.push(x); if (!l.t) l.t = setTimeout(() => this.flush(id), this.direct(id) ? 120 : 400); },
  flush(id) {
    const l = this.link(id), near = this.direct(id), max = near ? 40000 : 12000, x = []; let size = 0; l.t = 0; if (!this.mesh) return;
    while (l.q.length) { const s = JSON.stringify(l.q[0]).length; if (x.length && size + s > max) break; size += s; x.push(l.q.shift()); } if (!x.length) return; this.mesh.say('own', { q: l.out++, x }, id).catch(() => {}); if (l.q.length) l.t = setTimeout(() => this.flush(id), near ? 120 : 1100);
  },
  hear(id, d) {
    if (!Number.isInteger(d?.q) || !Array.isArray(d.x)) return; const l = this.link(id); if (d.q < l.next || l.wait.size > 400) return; l.wait.set(d.q, d.x);
    const go = () => { while (l.wait.has(l.next)) { const x = l.wait.get(l.next); l.wait.delete(l.next++); for (const y of x) try { this.take(id, y); } catch (e) { console.warn(e); } } clearTimeout(l.gap); if (l.wait.size) l.gap = setTimeout(() => { if (l.wait.size) { l.next = Math.min(...l.wait.keys()); go(); } }, 8000); }; go();
  },
  take(id, x) {
    if (!x || typeof x !== 'object') return; if (this.base) return this.serve(id, x);
    const n = this.nets.find(n => n.via === id && n.carries === x.n); if (!n) return; if (x.down !== undefined) { n.via = null; n.down(oneLine(x.down, 300)); if (!Store.core) n.set('Not connected on your computer'); return; } if (typeof x.l === 'string') n.hear(ircParse(x.l), x.l);
  },

  // ---- on the computer
  serve(id, x) {
    if (x.add) { const a = x.add, s = (k, n = 200) => String(a[k] ?? '').replace(/[\r\n\0]/g, ' ').slice(0, n), d = { name: oneLine(a.name, 40) || 'IRC', host: s('host').trim(), port: +a.port || 6697, tls: !!a.tls, any: !!a.any, ws: /^wss?:\/\//.test(a.ws || '') ? s('ws') : '', nick: s('nick', 40), acct: s('acct'), sasl: s('sasl'), pass: s('pass'), real: s('real'), perform: manyLines(a.perform, 2000), auto: true, join: (Array.isArray(a.join) ? a.join : []).slice(0, 50).filter(c => typeof c?.name === 'string').map(c => ({ name: c.name.split(/[\s,]/)[0].slice(0, 100), key: '' })) }; if ((!d.host && !d.ws) || !d.nick || this.nets.length >= 20) return; toast(`Your other device added ${d.name}`); return Nets.add(d).catch(oops); }
    const n = this.nets.find(n => n.d.id === (x.at || x.off || x.n)); if (!n) return; let on = this.users.get(id); if (!on) this.users.set(id, on = new Set());
    if (x.off) return on.delete(n); if (x.at) { on.add(n); if (n.up && n.nick !== n.d.nick) setTimeout(() => n.up && n.raw('NICK ' + n.d.nick), 4000); return n.up ? this.snap(n, id, +x.s || 0) : this.send(id, { n: n.d.id, down: '' }); } if (typeof x.l !== 'string' || !on.has(n) || !n.up || x.l.length > 4000 || /[\r\n\0]/.test(x.l)) return;
    const m = ircParse(x.l), p = m.p; switch (m.cmd) {
      case 'PING': case 'PONG': case 'QUIT': case 'USER': case 'PASS': case 'CAP': case 'AUTHENTICATE': case 'CHATHISTORY': return;
      case 'JOIN': for (const c of (p[0] || '').split(',')) if (c) n.join(c, p[1]); return; case 'PART': return n.part(n.low(p[0] || ''));
      case 'NICK': n.d.nick = p[0]; Nets.save(); return n.raw(x.l);
      case 'LIST': if (!this.direct(id)) { this.send(id, { n: n.d.id, l: ':home 323 me :End' }); return this.send(id, { n: n.d.id, l: ':home NOTICE * :The channel list is too long to send through a relay. Your two devices need a direct connection for it.' }); } return n.raw(x.l);
      case 'TAGMSG': { const e = m.tags['+draft/react'], re = m.tags['+draft/reply'], r = n.rooms.get(n.low(p[0] || '')); n.slow(x.l); if (e && re && r) n.gotReact(r, re, oneLine(e, 20), n.nick); return; }
      case 'PRIVMSG': n.slow(x.l); if (!n.caps.has('echo-message')) { const t = p[1] || '', a = /^\x01ACTION (.*?)\x01?$/.exec(t); if (a || t[0] !== '\x01') this.mine(n, n.isChan(p[0]) ? n.room(p[0], p[0]) : n.query(p[0]), a ? a[1] : t, a ? 'me' : 'msg', m.tags['+draft/reply']); } return;
      default: n.raw(x.l);
    }
  },
  /** Says something of ours on both devices, where the server doesn't repeat it to us. */
  mine(n, r, text, kind, re = null) { const m = { nick: n.nick, a: n.nick, text, kind, own: true, re: re || null }; n.line(r.id, m); this.all(n, this.say(n, r, m)); },
  say(n, r, m, batch) { const t = [batch && 'batch=' + batch, 'time=' + new Date(m.t).toISOString(), (m.real ? 'msgid=' : 'td/id=') + ircTag(m.id), m.re && '+draft/reply=' + ircTag(m.re)].filter(Boolean).join(';'); return `@${t} :${m.own ? n.nick : m.nick}!u@home ${m.kind === 'notice' ? 'NOTICE' : 'PRIVMSG'} ${r.type === 'dm' && !m.own ? n.nick : r.name} :${m.kind === 'me' ? `\x01ACTION ${m.text}\x01` : m.text}`.replace(/[\r\n\0]/g, ' '); },
  all(n, l) { for (const [id, on] of this.users) if (on.has(n)) this.send(id, { n: n.d.id, l }); },
  /** Gives every message a name and a time, so both devices know it's the same one. */
  mark(l) { if (!this.base) return l; const m = ircParse(l); if ((m.cmd !== 'PRIVMSG' && m.cmd !== 'NOTICE') || m.tags.batch) return l; const t = [!m.tags.msgid && 'td/id=' + b64(rnd(9)), !m.tags.time && 'time=' + new Date().toISOString()].filter(Boolean).join(';'); return !t ? l : l[0] === '@' ? `@${t};${l.slice(1)}` : `@${t} ${l}`; },
  /** A line from the server, on its way to your other devices. */
  pass(n, m, l) { if (!this.users.size || !n.up) return; if (m.cmd === '001') { for (const [id, on] of this.users) if (on.has(n)) this.snap(n, id, Date.now() - 36e5); return; } if (['PING', 'PONG', 'CAP', 'AUTHENTICATE', '005', '900', '903', '904', '376', '422', '372', '375'].includes(m.cmd)) return; this.all(n, l); },
  lost(n, why) { for (const [id, on] of this.users) if (on.has(n)) { on.delete(n); this.send(id, { n: n.d.id, down: why || '' }); } this.news(); },
  /** Everything a device needs to pick up where this one is. Names go last: they can be long. */
  snap(n, id, since) {
    const k = n.nick, o = [`:home 001 ${k} :On ${n.d.name}, through your computer`], sup = Object.entries(n.sup).map(([a, b]) => b === '' ? a : a + '=' + b); while (sup.length) o.push(`:home 005 ${k} ${sup.splice(0, 12).join(' ')} :are supported`); o.push(`:home CAP * ACK :echo-message server-time batch${n.caps.has('message-tags') ? ' message-tags' : ''}`);
    const rooms = [...n.rooms.values()].filter(r => r.id !== '*'), names = []; for (const r of rooms) if (r.in) { o.push(`:${k}!u@home JOIN ${r.name}`); if (r.topic) o.push(`:home 332 ${k} ${r.name} :${r.topic}`); const w = [...r.who.values()].map(w => w.pre + w.nick); while (w.length) names.push(`:home 353 ${k} = ${r.name} :${w.splice(0, 60).join(' ')}`); names.push(`:home 366 ${k} ${r.name} :End`); }
    let left = this.direct(id) ? 1500 : 250; rooms.forEach((r, i) => { const l = r.lines.filter(m => !m.sys && m.t > since - 60000 && m.text).slice(-Math.min(left, this.direct(id) ? 200 : 40)); left -= l.length; if (!l.length) return; o.push(`:home BATCH +h${i} chathistory ${r.name}`); for (const m of l) o.push(this.say(n, r, m, 'h' + i)); o.push(`:home BATCH -h${i}`); });
    for (const l of [...o, ...names]) this.send(id, { n: n.d.id, l });
  },
  /** Tells the others when a network comes, goes or connects. */
  news() { if (!this.base || !this.mesh) return; const j = JSON.stringify(this.presence()); if (j !== this.told) { this.told = j; this.mesh.hello(); } },
};
hear('spaces', soon(() => Own.news(), 300));
addEventListener('pagehide', () => { Own.mesh?.say('bye', {}); });
