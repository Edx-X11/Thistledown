/* Spaces: servers that live with their members. (MIT)
   A space is a list of signed events (messages, edits, channels, roles...). Everyone keeps the list, and two people who
   meet swap what the other is missing. Who may do what is worked out from the list itself, so nobody has to be in
   charge of a computer somewhere. A conversation with a friend is the same thing with two people in it. */
'use strict';
/** Where the web version lives. What comes after the # stays in the browser: the website never sees it. */
const WEB = 'https://edx-x11.github.io/Thistledown/app/', webLink = part => (Store.core || location.protocol !== 'https:' ? WEB : location.origin + location.pathname) + '#' + part;
const OWNER = 3, ADMIN = 2, MOD = 1, RANKS = ['Member', 'Moderator', 'Admin', 'Owner'];
const LOOKS = ['msg', 'edit', 'del', 'react', 'pin'], RULES = ['space', 'chan', 'role', 'ban', 'emoji', 'key', 'srv'], OLD_KEYS = 30 * 864e5;
const Reads = { m: {}, async load() { this.m = await Store.load('reads', {}); }, save: soon(() => Store.save('reads', Reads.m).catch(oops), 500), get: k => Reads.m[k] || 0, set(k, t) { if (t > (this.m[k] || 0)) { this.m[k] = t; this.save(); } } };

const size = n => Number.isFinite(n) && n > 0 ? Math.min(n, 30000) : 0;
/** What someone says about being in a call. */
const tidyVoice = v => plainObj(v) && typeof v.c === 'string' ? { c: v.c.slice(0, 40), mute: !!v.mute, deaf: !!v.deaf, cam: !!v.cam, screen: !!v.screen, since: Number.isFinite(v.since) ? Math.min(v.since, Date.now()) : Date.now(), ...(v.pick ? { pick: 1 } : {}) } : undefined;

class Space {
  constructor(d) { this.d = d; this.id = d.id; this.kind = d.kind; this.events = new Map(); this.days = new Map(); this.msgs = new Map(); this.byId = new Map(); this.edits = new Map(); this.dels = new Map(); this.reacts = new Map(); this.pins = new Map(); this.profiles = new Map(); this.rules = []; this.roots = new Set(); this.typists = new Map(); this.unread = new Map(); this.waiting = new Map(); this.state = this.blank();
    this.mesh = this.join(); this.call = new Call(this); }
  join() { return new Mesh(this.d.secret + ':' + (this.d.owner || ''), { presence: () => this.presence(), event: (k, x, who, id, via) => this.on(k, x, who, id, via), barred: p => this.state.bans.has(p) || Settings.blocked(p) }); }
  blank() { return { name: this.d.name, icon: null, chans: new Map(), roles: new Map(), bans: new Set(), emoji: new Map(), servers: new Map(), about: '', rules: '' }; }
  get dm() { return this.kind === 'dm'; }
  get name() { return this.dm ? this.nameOf(this.d.with) : this.state.name; }
  get icon() { return this.dm ? this.profile(this.d.with)?.av : this.state.icon; }
  get chans() { return this.dm ? [{ id: 'dm', name: this.name, type: 'text' }] : [...this.state.chans.values()].filter(c => !c.gone).sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99) || a.t - b.t); }
  chan(c) { return this.thread(c) || (this.dm ? c === 'dm' ? this.chans[0] : undefined : this.state.chans.get(c)); }
  /** A thread is a channel that hangs from one message. */
  thread(c) { if (!c?.startsWith?.('t.')) return null; const m = this.byId.get(c.slice(2)); if (!m) return null; const up = this.chan(m.c); return up && { id: c, name: Rich.plain(m.text).slice(0, 60) || m.files[0]?.name || 'Thread', type: 'text', thread: m, up: m.c, ro: up.ro, gone: up.gone, topic: 'A thread in ' + (this.dm ? 'this chat' : up.name) }; }
  get threads() { const o = []; for (const [c, l] of this.msgs) { const t = l.length && this.thread(c); if (t && !t.gone && this.view(t.thread)) o.push({ ...t, last: l[l.length - 1].t, n: l.length }); } return o.sort((a, b) => b.last - a.last); }
  level(pub) { return this.dm ? 0 : pub === this.d.owner ? OWNER : this.state.roles.get(pub) || 0; }
  can(what, other) { const l = this.level(Me.pub); return what === 'pin' ? this.dm || l >= MOD : what === 'del' ? l >= MOD && (!other || this.level(other) < l) : what === 'ban' ? l >= MOD && this.level(other) < l : what === 'role' ? l >= ADMIN && this.level(other) < l : what === 'post' ? !this.chan(other)?.ro || l >= MOD : l >= ADMIN; }
  key(c) { return this.id + '/' + c; }

  async open() { this.d.base ||= hex(await sha('thistledown-tag:' + this.mesh.secret)).slice(0, 40); for (const e of await Store.log('space.' + this.id)) this.place(e); this.judge(); for (const c of this.msgs.keys()) this.count(c); await this.mesh.start(); this.ready = true; this.listenBack(); this.turnKey(); }
  async close(forget) { await this.call.leave(); await this.mesh.stop(); for (const m of this.back || []) m.stop(); if (forget) await Store.forget('space.' + this.id); }

  // ---- the list of events
  words(e) { return JSON.stringify(['edx-ev1', this.d.base, e.c, e.k, e.a, e.t, e.b]); }
  async write(k, c, body) { const e = { c, k, a: Me.pub, t: Math.max(Date.now(), (this.mine || 0) + 1), b: JSON.stringify(body) }; this.mine = e.t; if (e.b.length > 20000) throw new Error('That\'s too long to send.'); const w = this.words(e); e.i = hex(await sha(w)).slice(0, 32); e.s = await Me.sign(w); this.keep(e); this.mesh.say('ev', e).then(n => { if (!n && k === 'msg') tellAll('change', { src: this, c }); }); return e; }
  async check(e) { if (!e || ![e.i, e.c, e.k, e.a, e.b, e.s].every(x => typeof x === 'string') || !PUB.test(e.a) || e.c.length > 40 || e.b.length > 20000 || !Number.isSafeInteger(e.t) || e.t < 16e11 || e.t > Date.now() + SKEW || ![...LOOKS, ...RULES, 'profile'].includes(e.k) || this.events.has(e.i)) return false; const w = this.words(e); return hex(await sha(w)).slice(0, 32) === e.i && await Me.check(e.a, e.s, w); }
  keep(e) { if (this.events.has(e.i)) return false; Store.add('space.' + this.id, e); this.place(e); if (RULES.includes(e.k)) this.judge(); this.after(e); return true; }
  /** One broken event must never stop the ones after it, now or when the list is read again. */
  place(e) { if (this.events.has(e.i)) return; let b; try { b = tame(e.b); } catch { return; } if (!plainObj(b)) return; this.events.set(e.i, e); try { this.put(e, b); } catch (x) { console.warn('event', e.i, x); } }
  put(e, b) {
    const day = Math.floor(e.t / 864e5), d = this.days.get(day) || { x: 0, ids: [] }; d.x = (d.x ^ parseInt(e.i.slice(0, 8), 16)) >>> 0; d.ids.push(e.i); this.days.set(day, d);
    const roots = (o, n = 0) => { if (o && typeof o === 'object' && n < 6) { if (ROOT.test(o.root)) this.roots.add(o.root); for (const v of Object.values(o)) roots(v, n + 1); } }; roots(b);
    if (RULES.includes(e.k)) return void this.rules.push(e);
    if (e.k === 'profile') { const o = this.profiles.get(e.a); if (!o || o.t < e.t) this.profiles.set(e.a, { ...this.tidy(b), t: e.t, joined: Math.min(e.t, o?.joined || e.t) }); else o.joined = Math.min(o.joined, e.t); return; }
    if (e.k === 'msg') {
      const m = { id: e.i, c: e.c, a: e.a, t: e.t, text: manyLines(b.text, 4000), me: !!b.me, re: typeof b.re === 'string' ? b.re : null, files: (Array.isArray(b.files) ? b.files : []).slice(0, 10).filter(Files.good).map(f => ({ root: f.root, size: f.size, type: String(f.type || ''), name: oneLine(f.name, 120), w: size(f.w), h: size(f.h), tiny: typeof f.tiny === 'string' && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]{1,1200}$/.test(f.tiny) ? f.tiny : '', voice: !!f.voice })), pics: this.picsIn(b.pics), bot: b.bot && typeof b.bot === 'object' ? { name: oneLine(b.bot.name, 32) || 'Bot', av: Files.goodPic(b.bot.av) } : null };
      if (!m.text && !m.files.length) return; this.byId.set(m.id, m); const l = this.msgs.get(e.c) || []; this.msgs.set(e.c, l); let i = l.length; while (i && (l[i - 1].t > m.t || (l[i - 1].t === m.t && l[i - 1].id > m.id))) i--; l.splice(i, 0, m); return;
    }
    if (typeof b.of !== 'string') return;
    if (e.k === 'edit') { const o = this.edits.get(b.of) || []; o.push({ a: e.a, t: e.t, text: manyLines(b.text, 4000), pics: this.picsIn(b.pics) }); this.edits.set(b.of, o); }
    else if (e.k === 'del') { const o = this.dels.get(b.of) || []; o.push(e.a); this.dels.set(b.of, o); }
    else if (e.k === 'pin') { const o = this.pins.get(b.of) || []; o.push({ a: e.a, t: e.t, on: !!b.on, c: e.c }); this.pins.set(b.of, o); }
    else if (e.k === 'react') { const name = oneLine(b.e, 40); if (!name) return; const o = this.reacts.get(b.of) || new Map(); this.reacts.set(b.of, o); if (!o.has(name) && o.size >= 60) return; const r = o.get(name) || { pic: null, who: new Map() }; o.set(name, r); r.pic ||= Files.goodPic(b.pic); const w = r.who.get(e.a); if (!w || w.t < e.t) r.who.set(e.a, { t: e.t, on: !!b.on }); }
  }
  picsIn(p) { const o = {}; if (p && typeof p === 'object') for (const [k, v] of Object.entries(p).slice(0, 12)) { const g = /^[\p{L}\p{N}_]{2,32}$/u.test(k) && Files.goodPic(v); if (g) o[k] = g; } return o; }
  tidy(b) { return { name: oneLine(b.name, 32) || 'Someone', nick: oneLine(b.nick, 32), bio: manyLines(b.bio, 300), av: Files.goodPic(b.av), c1: colour(b.c1), c2: colour(b.c2), since: Number.isFinite(b.since) && b.since > 17e11 ? Math.min(b.since, Date.now()) : 0, say: oneLine(b.say, 80), link: /^https:\/\/[^\s]{3,120}$/.test(b.link || '') ? b.link : '', links: Connections.tidy(b.links), look: Cards.tidy(b.look), servers: Servers.list(b.servers), mine: Badges.own(b.mine), given: Badges.given(b.given) }; }
  /** Plays every rule-changing event in order and ignores the ones their author had no right to make. */
  judge() {
    const s = this.state = this.blank(); if (this.dm) return; const lv = p => p === this.d.owner ? OWNER : s.bans.has(p) ? -1 : s.roles.get(p) || 0;
    this.keys = []; for (const e of this.rules.sort((a, b) => a.t - b.t || (a.i < b.i ? -1 : 1))) try {
      const b = tame(e.b), l = lv(e.a);
      if (e.k === 'role') { if (l >= ADMIN && PUB.test(b.who) && [0, 1, 2].includes(b.to) && b.to < l && lv(b.who) < l) b.to ? s.roles.set(b.who, b.to) : s.roles.delete(b.who); }
      else if (e.k === 'ban') { if (l >= MOD && PUB.test(b.who) && (s.bans.has(b.who) || lv(b.who) < l)) b.on ? (s.bans.add(b.who), s.roles.delete(b.who)) : s.bans.delete(b.who); }
      else if (l < ADMIN) continue;
      else if (e.k === 'key') this.keys.push(e);
      else if (e.k === 'srv') { const v = Servers.tidy(b), i = String(b.i || ''); if (b.gone) s.servers.delete(i); else if (v && s.servers.size < 30) s.servers.set(v.i, { ...v, by: s.servers.get(v.i)?.a === v.a ? s.servers.get(v.i).by : e.a }); }
      else if (e.k === 'space') { s.name = oneLine(b.name, 50) || s.name; if ('icon' in b) s.icon = Files.goodPic(b.icon); if ('about' in b) s.about = manyLines(b.about, 500); }
      else if (e.k === 'chan') { const o = s.chans.get(e.c) || { id: e.c, t: e.t, type: b.type === 'voice' ? 'voice' : 'text', topic: '', cat: '' }; o.name = oneLine(b.name, 40) || o.name; if ('topic' in b) o.topic = oneLine(b.topic, 300); if ('cat' in b) o.cat = oneLine(b.cat, 40); if ('ro' in b) o.ro = !!b.ro; if ('gone' in b) o.gone = !!b.gone; if (Number.isFinite(b.pos)) o.pos = b.pos; if (o.name && s.chans.size < 200) s.chans.set(e.c, o); }
      else if (e.k === 'emoji') { const n = String(b.name || ''), p = Files.goodPic(b.pic); if (/^[\p{L}\p{N}_]{2,32}$/u.test(n)) p && s.emoji.size < 200 ? s.emoji.set(n, p) : s.emoji.delete(n); }
    } catch (x) { console.warn('event', e.i, x); }
    for (const [id, p] of this.mesh?.peers || []) if (s.bans.has(p.pub)) this.mesh.drop(id);
    if (s.name !== this.d.name) { this.d.name = s.name; Spaces.save(); } if (s.bans.has(Me.pub)) this.call.leave(); if (this.ready) this.turnKey();
  }

  // ---- changing the key, so someone who was removed can't listen in any more
  /** Everyone who may stay, as far as this device knows. */
  kept() { return [...new Set([...this.profiles.keys(), ...[...this.events.values()].map(e => e.a), ...this.mesh.here().keys(), Me.pub])].filter(p => !this.state.bans.has(p)); }
  /** Makes a new key and seals a copy for each person who stays. Nobody else can open one. */
  async rekey() {
    if (!this.can('space')) throw new Error('Only the owner and admins can change the key.'); const secret = b64(rnd(32)), all = this.kept(); for (let i = 0; i < all.length; i += 70) { const box = {}; for (const p of all.slice(i, i + 70)) box[p] = await seal(await this.boxKey(p), secret); await this.write('key', '', { box }); } }
  async boxKey(pub) { return aesKey(await sha(`thistledown-key:${this.id}:${await Me.with(pub)}`)); }
  turnKey() { this.turning = (this.turning || Promise.resolve()).then(() => this.turn()).catch(e => console.warn('key', e)); return this.turning; }
  async turn() {
    const now = this.d.keyT || 0; for (const e of this.keys.slice().reverse()) { if (e.t <= now) return; const box = tame(e.b).box?.[Me.pub]; if (typeof box !== 'string') continue; let s; try { s = await unseal(await this.boxKey(e.a), box); } catch { continue; } if (!/^[A-Za-z0-9_-]{43}$/.test(s)) continue; this.d.keyT = e.t; if (s === this.d.secret) return Spaces.save();
      await wait(700); // long enough for it to reach the others the old way
      this.d.old = [{ secret: this.d.secret, t: Date.now() }, ...(this.d.old || [])].filter(o => Date.now() - o.t < OLD_KEYS).slice(0, 3); this.d.secret = s; await Spaces.save(); const call = this.call.at; await this.call.leave(); const was = this.mesh; this.mesh = this.join(); await was.stop(); await this.mesh.start(); this.listenBack(); if (call) await this.call.join(call).catch(() => {}); tellAll('change', { src: this, c: null, what: 'key' }); return; }
  }
  /** Keeps an ear on the old addresses for a month, and hands the new key to anyone who was away. */
  listenBack() {
    for (const m of this.back || []) m.stop(); this.back = (this.d.old || []).filter(o => Date.now() - o.t < OLD_KEYS).map(o => { const told = new Map(), m = new Mesh(o.secret + ':' + (this.d.owner || ''), { presence: () => ({ moved: true }), barred: p => this.state.bans.has(p) || Settings.blocked(p), event: k => { if (k !== 'people') return; for (const [id, w] of m.people) if (!w.state.moved && Date.now() - (told.get(id) || 0) > 60000) { told.set(id, Date.now()); setTimeout(async () => { const mine = this.keys.filter(e => tame(e.b).box?.[w.pub]).at(-1); if (mine && m.on) for (const e of [...this.rules.filter(r => r.k === 'role' && tame(r.b).who === mine.a), mine]) await m.say('ev', e); }, 300 + Math.random() * 1500); } } }); m.reach = () => {}; m.signal = async () => {}; m.start(); return m; });
  }
  after(e) {
    if (e.k === 'msg') { this.typists.delete(e.a); const m = this.byId.get(e.i); if (m) { this.count(e.c); const v = this.view(m); if (v && e.t > Date.now() - 864e5) tellAll('arrived', { src: this, c: e.c, m: v, fresh: Date.now() - e.t < 120000 }); } }
    if (e.k === 'role' || e.k === 'ban') this.mesh.hello(); tellAll('change', { src: this, c: LOOKS.includes(e.k) ? e.c : null, what: e.k });
  }

  // ---- what people see
  profile(pub) { return pub === Me.pub ? { ...this.tidy({ ...Me.p, since: Me.since }), nick: this.d.nick || '', joined: this.profiles.get(pub)?.joined } : this.profiles.get(pub) || (this.dm && pub === this.d.with ? { name: this.d.name, av: this.d.av || null } : null); }
  nameOf(pub) { const p = this.profile(pub); return p?.nick || p?.name || oneLine([...this.mesh.people.values()].find(w => w.pub === pub)?.state?.name, 32) || 'Someone'; }
  view(m) {
    if (!m || Settings.blocked(m.a) || (this.dels.get(m.id) || []).some(a => a === m.a || this.level(a) >= MOD && this.level(a) > this.level(m.a))) return null; if (this.chan(m.c)?.ro && this.level(m.a) < MOD) return null;
    const ed = (this.edits.get(m.id) || []).filter(x => x.a === m.a).sort((a, b) => b.t - a.t)[0], pn = (this.pins.get(m.id) || []).filter(x => this.dm || this.level(x.a) >= MOD).sort((a, b) => b.t - a.t)[0], r = []; for (const [e, x] of this.reacts.get(m.id) || []) { const who = [...x.who].filter(([p, w]) => w.on && !this.state.bans.has(p)).map(([p]) => p); if (who.length) r.push({ e, pic: x.pic, who, mine: who.includes(Me.pub) }); }
    const text = ed ? ed.text : m.text, own = m.a === Me.pub; return { ...m, text, pics: ed ? ed.pics : m.pics, edited: !!ed, replies: this.msgs.get('t.' + m.id)?.length || 0, pinned: !!pn?.on, reacts: r, own, nick: m.bot?.name || this.nameOf(m.a), av: m.bot ? m.bot.av : this.profile(m.a)?.av, level: this.level(m.a), ping: !own && this.pings(text, m), alone: own && !this.mesh.people.size && m.t > (this.d.met || 0) };
  }
  pings(text, m) { const l = text.toLowerCase(), me = [Me.p.name, this.d.nick].filter(Boolean).map(x => '@' + x.toLowerCase()); return this.dm || me.some(x => l.includes(x)) || (/@(everyone|here)\b/.test(l) && this.level(m.a) >= MOD) || (m.re && this.byId.get(m.re)?.a === Me.pub); }
  list(c, max = 1e9) { const l = this.msgs.get(c) || [], o = []; for (let i = l.length; i-- && o.length < max;) { const v = this.view(l[i]); if (v) o.push(v); } return o.reverse(); }
  pinned(c) { return this.list(c).filter(m => m.pinned); }
  count(c) { const t = Reads.get(this.key(c)) || this.d.joined || 0, l = this.msgs.get(c) || []; let n = 0, p = 0; for (let i = l.length; i-- && l[i].t > t;) { const v = l[i].a !== Me.pub && this.view(l[i]); if (v) { n++; if (v.ping) p++; } } this.unread.set(c, { n, p }); }
  read(c) { const l = this.msgs.get(c); if (l?.length) { Reads.set(this.key(c), l[l.length - 1].t); if (this.unread.get(c)?.n) { this.unread.set(c, { n: 0, p: 0 }); tellAll('unread'); } } }
  /** Everyone known here: who's around first, then by rank. */
  people() {
    const here = this.mesh.here(), all = new Set([...this.profiles.keys(), ...here.keys(), Me.pub]); if (this.dm) { all.clear(); all.add(Me.pub); all.add(this.d.with); } const o = [];
    for (const p of all) { if (this.state.bans.has(p)) continue; const w = here.get(p), me = p === Me.pub, s = me ? this.presence() : w?.state || {}; o.push({ pub: p, name: this.nameOf(p), av: this.profile(p)?.av, level: this.level(p), on: me || !!w, status: ['on', 'away', 'busy'].includes(s.status) ? s.status : 'on', say: oneLine(s.say, 80), act: Activity.tidy(s.act), keep: !!s.keep, voice: me ? s.voice : tidyVoice(s.voice), direct: me || w?.direct, me, bots: (Array.isArray(s.bots) ? s.bots : []).filter(plainObj).slice(0, 20) }); }
    return o.sort((a, b) => b.on - a.on || b.level - a.level || a.name.localeCompare(b.name));
  }
  /** Bot commands people here are offering right now. */
  commands() { return this.people().filter(p => p.on).flatMap(p => p.bots.flatMap(b => (Array.isArray(b?.cmds) ? b.cmds : []).slice(0, 30).map(c => ({ name: oneLine(c?.[0], 24).replace(/\s/g, ''), help: oneLine(c?.[1], 100), bot: oneLine(b.name, 32) })))).filter(c => c.name); }
  presence() { return { name: Me.p.name, ...(Store.stay ? { keep: true } : {}), status: Me.p.status === 'gone' ? 'away' : Me.p.status, say: Me.p.say, ...(Activity.now && !this.d.noact ? { act: Activity.now } : {}), ...Servers.share(this), ...(this.call.at ? { voice: this.call.state() } : {}), ...(this.dm ? {} : { bots: [...(globalThis.Scripts?.offers(this) || []), ...Apps.offers(this)] }) }; }

  // ---- doing things
  async send(c, { text = '', files = [], re = null, me = false, pics = {}, bot = null }) { text = manyLines(text, 4000).trim(); if (!text && !files.length) return; if (!bot && !this.can('post', c)) throw new Error('Only moderators can post here.'); return this.write('msg', c, { text, ...(files.length ? { files } : {}), ...(re ? { re } : {}), ...(me ? { me } : {}), ...(Object.keys(pics).length ? { pics } : {}), ...(bot ? { bot } : {}) }); }
  edit(m, text, pics) { return this.write('edit', m.c, { of: m.id, text, ...(Object.keys(pics || {}).length ? { pics } : {}) }); }
  remove(m) { return this.write('del', m.c, { of: m.id }); }
  react(m, e, pic) { const r = m.reacts.find(x => x.e === e); return this.write('react', m.c, { of: m.id, e, on: !r?.mine, ...(pic || r?.pic ? { pic: pic || r.pic } : {}) }); }
  pin(m, on) { return this.write('pin', m.c, { of: m.id, on }); }
  typing(c) { if (Date.now() - (this.typed || 0) < 4000) return; this.typed = Date.now(); this.mesh.say('type', { c }); }
  /** Your profile as this space should see it. Written only when something changed. */
  async introduce() { const p = { name: Me.p.name, nick: this.d.nick || '', bio: Me.p.bio, av: Me.p.av || null, c1: Me.p.c1, c2: Me.p.c2, link: Me.p.link || '', links: Me.p.links || [], look: Me.p.look || null, servers: Me.p.servers || [], ...(Me.p.mine?.length ? { mine: Me.p.mine } : {}), ...(Me.p.given?.length ? { given: Me.p.given } : {}), since: Me.since }, j = JSON.stringify(p), last = [...this.events.values()].filter(e => e.k === 'profile' && e.a === Me.pub).sort((a, b) => b.t - a.t)[0]; if (last?.b !== j) await this.write('profile', '', p); }

  // ---- with the others
  on(k, x, who, id, via) {
    if (k === 'people') { if (this.mesh.people.size) { this.d.met = Date.now(); this.noted ||= setTimeout(() => { this.noted = 0; Spaces.save(); }, 5000); } this.call.check(); return tellAll('people', this); }
    if (k === 'up') { this.compare(id); this.call.meet(id); return; }
    if (k === 'down') return this.call.lost(id);
    if (k === 'track') return this.call.track(id, x);
    if (k === 'bytes') return Files.bytesIn(id, x);
    if (k === 'direct') return this.direct(x, who, id);
    if (k === 'hi' || !who) return;
    if (k === 'ev') return this.take([x], null);
    if (k === 'type') { if (typeof x.c === 'string') { this.typists.set(who.pub, { c: x.c, t: Date.now() }); tellAll('typing', this); setTimeout(() => tellAll('typing', this), 7000); } return; }
    if (k === 'ring') return this.call.rung(who, x);
    // the long way round: someone we can't connect to asks for what they missed
    if (k === 'want' && Number.isFinite(x.since) && Date.now() - (who.helped || 0) > 12000) { who.helped = Date.now(); return this.help(id, Math.max(x.since, Date.now() - 7 * 864e5)); }
    if (k === 'batch' && Array.isArray(x.ev)) return this.take(x.ev, null);
  }
  /** Tells people what we have, one number for each day, so either side can see what it's missing. Again every few minutes, in case something got lost. */
  compare(id) { const days = {}; for (const [d, v] of this.days) days[d] = v.x; for (const i of id ? [id] : this.mesh.peers.keys()) this.mesh.tell(i, { k: 'days', days }); }
  async help(id, since) { const e = [...this.events.values()].filter(e => e.t > since || RULES.includes(e.k) || e.k === 'profile').sort((a, b) => a.t - b.t).slice(-400); let part = [], n = 0; const go = async () => { await this.mesh.say('batch', { ev: part }, id); part = []; n = 0; await wait(600); }; for (const x of e) { const l = x.b.length + 400; if (n + l > 22000 && part.length) await go(); part.push(x); n += l; } if (part.length) await go(); }
  /** Called now and then for people only a relay can reach. */
  farSync() { const now = Date.now(); for (const [id, w] of this.mesh.people) if (!this.mesh.peers.get(id)?.up && now - w.since > 9000 && !this.waiting.has(id)) { this.waiting.set(id, now); let last = 0; for (const e of this.events.values()) if (e.a !== Me.pub && e.t > last) last = e.t; this.mesh.say('want', { since: last ? last - 36e5 : 0 }, id); } }
  async direct(m, who, id) {
    if (m.k === 'days' && m.days && typeof m.days === 'object') { for (const d of new Set([...Object.keys(m.days).map(Number), ...this.days.keys()])) { const mine = this.days.get(d); if (Number.isInteger(d) && m.days[d] !== mine?.x && m.days[d] !== undefined) this.ids(id, d, mine?.ids || []); else if (m.days[d] === undefined && mine) this.give(id, mine.ids); } return; }
    if (m.k === 'ids' && Array.isArray(m.ids)) { const has = new Set(m.ids), p = typeof m.p === 'string' ? m.p : ''; return this.give(id, (this.days.get(m.day)?.ids || []).filter(i => i.startsWith(p) && !has.has(i.slice(0, 12)))); }
    if (m.k === 'evs' && Array.isArray(m.ev)) return this.take(m.ev, id);
    if (m.k === 'tracks') return this.call.names(id, m.map, m.watch);
    return Files.asked(this, id, m);
  }
  /** What we have from one day. A very busy day goes in parts, as one message can only be so long. */
  ids(id, day, l) { const n = l.length > 5000 ? l.length > 80000 ? 2 : 1 : 0, by = new Map(n ? Array.from({ length: 16 ** n }, (_, i) => [i.toString(16).padStart(n, '0'), []]) : [['', []]]); for (const i of l) by.get(i.slice(0, n)).push(i.slice(0, 12)); for (const [p, ids] of by) this.mesh.pour(id, { k: 'ids', day, ids, ...(p ? { p } : {}) }); }
  give(id, ids) { let part = [], n = 0; const go = () => { const l = part; this.mesh.pour(id, () => ({ k: 'evs', ev: l.map(i => this.events.get(i)) })); part = []; n = 0; }; for (const i of ids) { part.push(i); n += this.events.get(i).b.length + 400; if (n > 60000) go(); } if (part.length) go(); }
  async take(l, from) {
    const good = []; for (const e of l.slice(0, 2000)) if (await this.check(e).catch(() => false)) { const c = { i: e.i, c: e.c, k: e.k, a: e.a, t: e.t, b: e.b, s: e.s }; if (this.keep(c)) good.push(c); }
    if (from && good.length) for (const [id, p] of this.mesh.peers) if (id !== from && p.up) this.mesh.tell(id, { k: 'evs', ev: good });
    if (good.length && this.dm && this.d.state !== 'friends' && good.some(e => e.a === this.d.with)) Spaces.friends(this);
  }
}

/* Every space and friend you have. */
const Spaces = {
  all: [], asks: new Map(),
  async load() {
    for (const d of await Store.load('spaces', [])) this.all.push(new Space(d)); await Promise.all(this.all.map(s => s.open().catch(oops))); for (const s of this.all) s.introduce().catch(oops);
    this.inbox = new Line('inbox:' + Me.pub, t => this.knock(t).catch(() => {})); await this.inbox.start();
    let turn = 0; setInterval(() => { turn++; for (const s of this.all) { if (turn % 16 === 0) s.compare(); if (s.dm && s.d.state === 'asked' && !s.mesh.people.size) this.ask(s); s.farSync(); } }, 15000);
  },
  save() { return Store.save('spaces', this.all.map(s => s.d)); }, get: id => Spaces.all.find(s => s.id === id), get spaces() { return this.all.filter(s => !s.dm); }, get dms() { return this.all.filter(s => s.dm); },
  async begin(d) { const s = new Space(d); this.all.push(s); await this.save(); await s.open(); await s.introduce(); tellAll('spaces'); return s; },
  async create(name, icon) {
    const secret = b64(rnd(32)), s = await this.begin({ id: hex(await sha(secret + ':' + Me.pub)).slice(0, 24), kind: 'space', name: oneLine(name, 50), secret, owner: Me.pub, joined: Date.now() }), c = () => b64(rnd(6));
    await s.write('space', '', { name: s.d.name, ...(icon ? { icon } : {}) }); await s.write('chan', c(), { name: 'general', type: 'text', topic: 'Anything at all', pos: 1 }); await s.write('chan', c(), { name: 'media', type: 'text', topic: 'Pictures, clips and music', pos: 2 }); await s.write('chan', c(), { name: 'Lounge', type: 'voice', pos: 3 }); return s;
  },
  invite(s) { const code = b64(te.encode(JSON.stringify({ n: s.name, s: s.d.secret, o: s.d.owner, ...(s.d.keyT ? { i: s.id, b: s.d.base } : {}) }))); return webLink('join/' + code); },
  friendCode() { const code = Me.pub + '/' + encodeURIComponent(Me.p.name); return webLink('friend/' + code); },
  parse(text) { const bd = /(?:thistledown:(?:\/\/)?|#)badge\/([A-Za-z0-9_-]{20,900})/.exec(text || ''), g = bd && Badges.parse(bd[1]); if (g) return { badge: g, name: 'a badge' }; const m = /(?:thistledown:(?:\/\/)?|#)(join|friend)\/([A-Za-z0-9_-]+)(?:\/([^\s#]*))?/.exec(text || ''); if (!m) return null; if (m[1] === 'friend') { let name = ''; try { name = oneLine(decodeURIComponent(m[3] || ''), 32); } catch {} return PUB.test(m[2]) ? { friend: m[2], name: name || 'Someone' } : null; } try { const j = tame(td.decode(unb64(m[2]))); if (typeof j.s === 'string' && j.s.length >= 40 && j.s.length < 100 && PUB.test(j.o) && (!j.i || (/^[a-f0-9]{24}$/.test(j.i) && /^[a-f0-9]{40}$/.test(j.b)))) return { join: j, name: oneLine(j.n, 50) || 'A space' }; } catch {} return null; },
  async join(j) { const id = j.i || hex(await sha(j.s + ':' + j.o)).slice(0, 24), old = this.get(id); if (old && old.d.secret !== j.s && old.d.owner === j.o && j.i && old.d.base === j.b) { old.d.secret = j.s; old.d.keyT = Date.now(); await this.save(); await old.close(); this.all = this.all.filter(x => x !== old); const s = new Space(old.d); this.all.push(s); await s.open(); tellAll('spaces'); return s; } return old || this.begin({ id, kind: 'space', name: oneLine(j.n, 50) || 'A space', secret: j.s, owner: j.o, joined: Date.now(), ...(j.i ? { base: j.b, keyT: Date.now() } : {}) }); },
  async leave(s) { await s.close(true); this.all = this.all.filter(x => x !== s); await this.save(); tellAll('spaces'); },
  async befriend(pub, name, state = 'asked') { if (pub === Me.pub) throw new Error('That\'s your own friend code. Send it to someone else.'); let s = this.dms.find(s => s.d.with === pub); if (!s) s = await this.begin({ id: 'dm' + hex(await sha(unb64(pub))).slice(0, 22), kind: 'dm', name, with: pub, secret: await Me.with(pub), state, joined: Date.now() }); this.asks.delete(pub); Settings.set('blocked', Settings.v.blocked.filter(x => x !== pub)); if (state === 'asked') this.ask(s); return s; },
  friends(s) { if (s.d.state !== 'friends') { s.d.state = 'friends'; this.save(); tellAll('spaces'); } },
  /** Knocks on a friend's door, sealed so that only people with their friend code could even look. */
  async ask(s) { const m = { p: Me.pub, to: s.d.with, t: Date.now(), n: Me.p.name }; m.s = await Me.sign(JSON.stringify(['edx-knock', m.p, m.to, m.t, m.n])); const l = new Line('inbox:' + s.d.with, () => {}); l.tag = hex(await sha('thistledown-tag:' + l.secret)).slice(0, 40); l.key = await aesKey(await sha('thistledown-seal:' + l.secret)); await l.say(JSON.stringify(m)); },
  async knock(t) { const m = tame(t); if (!PUB.test(m.p) || m.p === Me.pub || m.to !== Me.pub || typeof m.n !== 'string' || !(Math.abs(Date.now() - m.t) < SKEW) || Settings.blocked(m.p) || !await Me.check(m.p, m.s, JSON.stringify(['edx-knock', m.p, m.to, m.t, m.n]))) return; const s = this.dms.find(s => s.d.with === m.p); if (s) return this.friends(s); if (!this.asks.has(m.p) && this.asks.size < 50) { this.asks.set(m.p, { name: oneLine(m.n, 32) || 'Someone', t: m.t }); tellAll('spaces'); tellAll('asked', m.p); } },
};
globalThis.Spaces = Spaces;
hear('people', s => { if (s.dm && s.d.state !== 'friends' && [...s.mesh.people.values()].some(w => w.pub === s.d.with)) Spaces.friends(s); if (s.dm) { const p = s.profiles.get(s.d.with); if (p && (p.name !== s.d.name)) { s.d.name = p.name; Spaces.save(); } } });
