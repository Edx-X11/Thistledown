/* A full IRC client: RFC 1459/2812 with the modern IRCv3 parts where a server has them. The Thistledown program carries the
   lines over TLS; on a plain web page, servers that speak WebSocket work. (MIT) */
'use strict';
// name, address, port, TLS, channels to suggest, and whether its certificates can't be checked (EFnet's servers sign their own)
const IRC_NETS = [['Libera.Chat', 'irc.libera.chat', 6697, true, '#libera, #archlinux, #linux'], ['OFTC', 'irc.oftc.net', 6697, true, '#debian'], ['hackint', 'irc.hackint.org', 6697, true, ''], ['EFnet', 'irc.efnet.org', 6697, true, '', true], ['Rizon', 'irc.rizon.net', 6697, true, ''], ['Snoonet', 'irc.snoonet.org', 6697, true, ''], ['DALnet', 'irc.dal.net', 6697, true, ''], ['QuakeNet', 'irc.quakenet.org', 6667, false, '']];
const IRC_CAPS = ['message-tags', 'server-time', 'echo-message', 'batch', 'multi-prefix', 'away-notify', 'account-notify', 'extended-join', 'account-tag', 'chghost', 'setname', 'invite-notify', 'cap-notify', 'userhost-in-names', 'draft/chathistory', 'sasl'];
/** Splits a line into its tags, source, command and parameters. */
function ircParse(l) {
  const m = { tags: {}, from: '', nick: '', cmd: '', p: [] }; let i = 0; const word = () => { let j = l.indexOf(' ', i); if (j < 0) j = l.length; const w = l.slice(i, j); i = j; while (l[i] === ' ') i++; return w; };
  if (l[0] === '@') for (const t of word().slice(1).split(';')) { const q = t.indexOf('='), k = q < 0 ? t : t.slice(0, q); if (k !== '__proto__') m.tags[k] = q < 0 ? '' : t.slice(q + 1).replace(/\\(.?)/g, (_, c) => ({ ':': ';', s: ' ', r: '\r', n: '\n' })[c] ?? c); }
  if (l[i] === ':') { m.from = word().slice(1); m.nick = m.from.split(/[!@]/)[0]; } m.cmd = word().toUpperCase(); while (i < l.length) { if (l[i] === ':') { m.p.push(l.slice(i + 1)); break; } m.p.push(word()); } return m;
}
const ircTag = s => String(s).replace(/[\\; \r\n]/g, c => ({ '\\': '\\\\', ';': '\\:', ' ': '\\s', '\r': '\\r', '\n': '\\n' })[c]);

class Irc {
  constructor(d) { this.d = d; this.id = 'irc' + d.id; this.kind = 'irc'; this.rooms = new Map(); this.unread = new Map(); this.up = false; this.status = 'Not connected'; this.reset(); this.room('*', this.d.name); }
  reset() { this.caps = new Set(); this.offer = ''; this.sup = { CHANTYPES: '#&', PREFIX: '(ov)@+' }; this.modes(); this.nick = this.d.nick; this.batches = new Map(); this.queue = []; this.tokens = 5; this.sasl = false; this.whois = {}; }
  modes() { const m = /^\((.*)\)(.*)$/.exec(this.sup.PREFIX) || [0, '', '']; this.pm = m[1]; this.ps = m[2]; }
  get name() { return this.d.name; } get icon() { return null; } get dm() { return false; }
  get chans() { return [...this.rooms.values()].sort((a, b) => (a.id !== '*') - (b.id !== '*') || (a.type === 'dm') - (b.type === 'dm') || a.name.localeCompare(b.name)); }
  chan(c) { return this.rooms.get(c); } key(c) { return this.id + '/' + c; } can(w) { return w === 'post'; } level() { return 0; } commands() { return []; } read = Space.prototype.read; get msgs() { return { get: c => this.rooms.get(c)?.lines }; }
  low(s) { s = s.toLowerCase(); return this.sup.CASEMAPPING === 'ascii' ? s : s.replace(/[{}|^]/g, c => ({ '{': '[', '}': ']', '|': '\\', '^': '~' })[c]); }
  isChan(s) { return !!s && this.sup.CHANTYPES.includes(s[0]); }
  room(id, name, type) { const k = id === '*' ? '*' : this.low(id); let r = this.rooms.get(k); if (!r) { r = { id: k, name: name || id, type: k === '*' ? 'log' : type || (this.isChan(id) ? 'text' : 'dm'), lines: [], who: new Map(), topic: '', in: false, ids: new Set(), typists: new Map() }; this.rooms.set(k, r); if (k !== '*') r.ready = Store.log(`irc.${this.d.id}.${this.safe(k)}`).then(l => { for (const x of l.slice(-500)) if (!r.ids.has(x.id)) { r.ids.add(x.id); r.lines.push(x); } r.lines.sort((a, b) => a.t - b.t); this.count(k); tellAll('change', { src: this, c: k }); }).catch(oops); } return r; }
  safe(k) { return b64(te.encode(k)).slice(0, 120); }
  async open() { for (const c of this.d.join || []) this.room(c.name, c.name); for (const n of this.d.chats || []) this.room(n, n, 'dm'); if (this.d.auto !== false) this.connect(); }
  async close(forget) { this.quit = true; if (this.up) this.raw('QUIT :' + 'Thistledown'); await wait(100); this.pipe?.close(); clearTimeout(this.again); clearInterval(this.ping); if (forget) for (const k of this.rooms.keys()) if (k !== '*') await Store.forget(`irc.${this.d.id}.${this.safe(k)}`); }

  // ---- the connection
  connect() {
    clearTimeout(this.again); this.quit = false; this.pipe?.close(); this.reset(); const d = this.d, id = this.id + '.' + Date.now(); this.say('*', `Connecting to ${d.ws || d.host + ':' + d.port}${d.ws || d.tls ? d.any && !d.ws ? ' (encrypted, but without checking who the server is)' : '' : ' (not encrypted)'}`); this.set('Connecting');
    let gone = false; const shut = why => { if (gone) return; gone = true; Core.pipe(id, null); if (this.pipe === p) this.down(why); }, begin = () => this.begin(), line = l => { try { this.hear(ircParse(l), l); } catch (e) { console.warn(l, e); } }; let p;
    if (d.ws) { const w = new WebSocket(d.ws, this.protocols || ['text.ircv3.net']); p = { send: l => w.readyState === 1 && w.send(l), close: () => w.close(1000) }; w.onopen = begin; w.onmessage = e => String(e.data).split(/\r?\n/).filter(Boolean).forEach(line); w.onclose = () => shut(''); }
    else { p = { send: l => Core.say({ op: 'irc.line', id, line: l }), close: () => Core.say({ op: 'irc.close', id }) }; if (!Store.core) { this.pipe = p; return shut(`${d.name} can\'t be reached from a web page. It works in the Thistledown app for computers.`); } Core.pipe(id, m => m.op === 'irc.line' ? line(m.line) : m.op === 'irc.opened' ? begin() : shut(m.error)); if (!Core.say({ op: 'irc.open', id, host: d.host, port: +d.port, tls: !!d.tls, any: !!d.any })) setTimeout(() => shut('Thistledown is still starting.'), 300); }
    this.pipe = p;
  }
  begin() { this.raw('CAP LS 302'); if (this.d.pass) this.raw('PASS ' + this.d.pass); this.raw('NICK ' + this.nick); this.raw(`USER ${(this.d.user || this.d.nick).replace(/[^\w.-]/g, '') || 'edx'} 0 * :${this.d.real || this.d.nick}`); this.beat(); }
  beat() { clearInterval(this.ping); this.heard = Date.now(); this.ping = setInterval(() => { if (Date.now() - this.heard > 150000) return this.pipe.close(); if (Date.now() - this.heard > 50000) this.raw('PING :edx'); }, 20000); }
  down(why) { const was = this.up; this.up = false; clearInterval(this.ping); for (const r of this.rooms.values()) { if (r.in) this.say(r.id, 'Disconnected'); r.in = false; r.who.clear(); } if (why || was) this.say('*', why || 'Disconnected', 'err'); this.set(why && !was ? 'Couldn\'t connect' : 'Disconnected'); if (!this.quit && (Store.core || this.d.ws) && !this.stop) { this.tries = (this.tries || 0) + 1; const s = Math.min(300, 4 * 2 ** this.tries); this.say('*', `Trying again in ${s} seconds`); this.again = setTimeout(() => this.connect(), s * 1000); } }
  set(s) { this.status = s; tellAll('spaces'); tellAll('people', this); }
  raw(l) { this.pipe?.send(String(l).replace(/[\r\n\0]/g, ' ')); }
  /** Lines from people wait their turn, so the server doesn't throw us off for flooding. */
  slow(l) { this.queue.push(l); if (!this.pump) this.pump = setInterval(() => { if (this.tokens < 5) this.tokens += .25; while (this.tokens >= 1 && this.queue.length && this.up) { this.tokens--; this.raw(this.queue.shift()); } if (!this.queue.length && this.tokens >= 5) { clearInterval(this.pump); this.pump = 0; } }, 250); if (this.tokens >= 1 && this.up && this.queue.length === 1) { this.tokens--; this.raw(this.queue.shift()); } }

  // ---- what's on the screen
  line(c, m, quiet) {
    const r = this.room(c, c); m.id ||= b64(rnd(9)); m.t ||= Date.now(); m.c = r.id; if (r.ids.has(m.id)) return; r.ids.add(m.id); let i = r.lines.length; while (i && r.lines[i - 1].t > m.t) i--; r.lines.splice(i, 0, m); if (r.lines.length > 2000) for (const x of r.lines.splice(0, 500)) r.ids.delete(x.id);
    if (r.id !== '*' && !m.sys && this.keep !== false) Store.add(`irc.${this.d.id}.${this.safe(r.id)}`, { id: m.id, t: m.t, c: m.c, a: m.a, nick: m.nick, text: m.text, kind: m.kind, re: m.re, own: m.own, ping: m.ping }); if (!m.sys) { r.typists.delete(m.nick); this.count(r.id); if (!quiet && !m.own) tellAll('arrived', { src: this, c: r.id, m, fresh: Date.now() - m.t < 120000 }); } tellAll('change', { src: this, c: r.id });
  }
  say(c, text, kind = '') { this.line(c, { sys: true, text: oneLine(text, 600), kind }); }
  count(c) { const t = Reads.get(this.key(c)), r = this.rooms.get(c); let n = 0, p = 0; for (let i = r.lines.length; i-- && r.lines[i].t > t;) { const m = r.lines[i]; if (!m.sys && !m.own && !Settings.blocked(this.id + ':' + this.low(m.nick))) { n++; if (m.ping) p++; } } this.unread.set(c, { n, p }); }
  list(c, max = 1e9) { const r = this.rooms.get(c); return (r?.lines || []).filter(m => m.sys || !Settings.blocked(this.id + ':' + this.low(m.nick))).slice(-max).map(m => ({ reacts: this.reacts(r, m.id), files: [], pics: {}, ...m, irc: true })); }
  reacts(r, id) { return [...(r.re?.get(id) || [])].map(([e, w]) => ({ e, who: [...w], mine: w.has(this.nick) })); }
  people(c) { const r = this.rooms.get(c); if (!r) return []; if (r.type === 'dm') return [{ pub: r.name, name: r.name, on: true, level: 0, irc: true }]; const rank = x => { const i = x.pre ? this.ps.indexOf(x.pre[0]) : 99; return i < 0 ? 99 : i; }; return [...r.who.values()].map(w => ({ pub: w.nick, name: w.nick, pre: w.pre[0] || '', rank: rank(w), on: true, status: w.away ? 'away' : 'on', level: 0, me: w.nick === this.nick, irc: true })).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)); }
  pings(t) { const e = this.nick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp(`(^|[^\\w])${e}($|[^\\w])`, 'i').test(t); }

  // ---- talking
  async send(c, { text = '', re = null, me = false, files = [] }) {
    if (files.length) throw new Error('IRC only carries text. Files and calls work in spaces and with friends.'); if (!this.up) throw new Error('You\'re not connected to ' + this.name + '.'); const r = this.rooms.get(c); if (r.type === 'log') { this.slow(text); this.say('*', '> ' + text); return; }
    for (const l of text.split('\n')) for (const part of this.cut(l, 400)) { if (!part.trim()) continue; const tag = re && this.caps.has('message-tags') ? `@+draft/reply=${ircTag(re)} ` : ''; re = null; this.slow(`${tag}PRIVMSG ${r.name} :${me ? `\x01ACTION ${part}\x01` : part}`); if (!this.caps.has('echo-message')) this.line(c, { nick: this.nick, a: this.nick, text: part, kind: me ? 'me' : 'msg', own: true, re: tag ? re : null }); }
  }
  cut(s, n) { const o = []; let now = '', len = 0; for (const w of s.split(/(?<= )/)) { const l = te.encode(w).length; if (len + l > n && now) { o.push(now); now = ''; len = 0; } if (l > n) { for (const ch of w) { const k = te.encode(ch).length; if (len + k > n) { o.push(now); now = ''; len = 0; } now += ch; len += k; } } else { now += w; len += l; } } if (now) o.push(now); return o; }
  react(m, e) { const r = this.rooms.get(m.c); if (!this.caps.has('message-tags') || !m.real) throw new Error('This server doesn\'t pass reactions on.'); this.slow(`@+draft/react=${ircTag(e)};+draft/reply=${ircTag(m.id)} TAGMSG ${r.name}`); this.gotReact(r, m.id, e, this.nick); }
  gotReact(r, id, e, nick) { r.re ||= new Map(); const o = r.re.get(id) || new Map(); r.re.set(id, o); const w = o.get(e) || new Set(); o.set(e, w); w.add(nick); tellAll('change', { src: this, c: r.id }); }
  typing(c) { const r = this.rooms.get(c); if (this.up && this.caps.has('message-tags') && r.type !== 'log' && Date.now() - (r.typed || 0) > 3500) { r.typed = Date.now(); this.raw(`@+typing=active TAGMSG ${r.name}`); } }
  join(name, key) { name = name.trim().split(/[\s,]/)[0]; if (!name) return; if (!this.isChan(name)) name = '#' + name; const r = this.room(name, name); this.d.join = [...(this.d.join || []).filter(x => this.low(x.name) !== r.id), { name, key: key || '' }]; Nets.save(); if (this.up) this.raw(`JOIN ${name}${key ? ' ' + key : ''}`); tellAll('spaces'); return r; }
  async part(c, forget) { const r = this.rooms.get(c); if (!r || c === '*') return; if (r.in && this.up) this.raw(`PART ${r.name}`); this.d.join = (this.d.join || []).filter(x => this.low(x.name) !== c); this.d.chats = (this.d.chats || []).filter(x => this.low(x) !== c); this.rooms.delete(c); Nets.save(); if (forget) await Store.forget(`irc.${this.d.id}.${this.safe(c)}`); tellAll('spaces'); }
  query(nick) { const r = this.room(nick, nick, 'dm'); if (!(this.d.chats || []).some(x => this.low(x) === r.id)) { this.d.chats = [...(this.d.chats || []), nick]; Nets.save(); } tellAll('spaces'); return r; }
  /** Every channel on the server, for the browser. */
  browse() { return new Promise((ok, no) => { if (!this.up) return no(new Error('Connect first.')); this.found = []; this.foundAll = () => { clearTimeout(t); ok(this.found.sort((a, b) => b.n - a.n)); }; const t = setTimeout(this.foundAllSoon = () => { this.foundAll?.(); this.foundAll = null; }, 25000); this.raw(/U/.test(this.sup.ELIST || '') ? 'LIST >1' : 'LIST'); }); }
  command(line, c) {
    const m = /^(\S+)\s*([\s\S]*)$/.exec(line), w = m[1].toLowerCase(), a = m[2].trim(), r = this.rooms.get(c), [x, ...rest] = a.split(/\s+/), tail = rest.join(' '), here = r.type === 'text' ? r.name : '';
    const go = { join: () => this.join(x, rest[0]), j: () => this.join(x, rest[0]), part: () => this.part(a && this.isChan(x) ? this.low(x) : c), nick: () => { this.raw('NICK ' + x); this.d.nick = x; Nets.save(); }, msg: () => this.send(this.query(x).id, { text: tail }), query: () => this.query(x), notice: () => this.slow(`NOTICE ${x} :${tail}`), topic: () => this.raw(a ? `TOPIC ${here} :${a}` : `TOPIC ${here}`), kick: () => this.raw(`KICK ${here} ${x} :${tail}`), ban: () => this.raw(`MODE ${here} +b ${/[!@]/.test(x) ? x : x + '!*@*'}`), unban: () => this.raw(`MODE ${here} -b ${/[!@]/.test(x) ? x : x + '!*@*'}`), op: () => this.raw(`MODE ${here} +o ${x}`), deop: () => this.raw(`MODE ${here} -o ${x}`), voice: () => this.raw(`MODE ${here} +v ${x}`), devoice: () => this.raw(`MODE ${here} -v ${x}`), mode: () => this.raw('MODE ' + (this.isChan(x) || !here ? a : here + ' ' + a)), whois: () => this.raw(`WHOIS ${x || this.nick}`), invite: () => this.raw(`INVITE ${x} ${rest[0] || here}`), away: () => this.raw(a ? 'AWAY :' + a : 'AWAY'), back: () => this.raw('AWAY'), ctcp: () => this.raw(`PRIVMSG ${x} :\x01${tail.toUpperCase()}\x01`), names: () => this.raw('NAMES ' + here), quote: () => this.raw(a), raw: () => this.raw(a), ns: () => this.raw('PRIVMSG NickServ :' + a), cs: () => this.raw('PRIVMSG ChanServ :' + a), reconnect: () => { this.tries = 0; this.connect(); }, disconnect: () => { this.quit = true; this.pipe?.close(); } }[w];
    if (!go) return false; go(); return true;
  }

  // ---- listening
  hear(m, l) {
    this.heard = Date.now(); const p = m.p, t = m.tags.time ? Date.parse(m.tags.time) || Date.now() : Date.now(), own = m.nick && this.low(m.nick) === this.low(this.nick), b = m.tags.batch && this.batches.get(m.tags.batch), old = b?.type === 'chathistory', each = f => { for (const r of this.rooms.values()) { const w = r.who.get(this.low(m.nick)); if (w) f(r, w); } }, tell = (c, s) => old || this.line(c, { sys: true, text: oneLine(s, 600), t });
    switch (m.cmd) {
      case 'PING': return this.raw('PONG :' + (p[0] || '')); case 'PONG': return;
      case 'CAP': return this.cap(p);
      case 'AUTHENTICATE': if (p[0] === '+') { const s = b64std(te.encode(`${this.d.acct || this.d.nick}\0${this.d.acct || this.d.nick}\0${this.d.sasl}`)); for (let i = 0; i <= s.length; i += 400) this.raw('AUTHENTICATE ' + (s.slice(i, i + 400) || '+')); } return;
      case '903': case '907': return this.raw('CAP END'); case '902': case '904': case '905': case '906': case '908': this.say('*', 'Signing in didn\'t work: ' + (p[p.length - 1] || ''), 'err'); if (m.cmd !== '908') this.raw('CAP END'); return;
      case '900': return this.say('*', p[p.length - 1]);
      case '001': { this.nick = p[0]; this.up = true; this.tries = 0; this.set('Connected'); this.say('*', p[1] || 'Welcome'); return; }
      case '005': for (const x of p.slice(1, -1)) { const [k, v = ''] = x.split(/=(.*)/s); if (k[0] !== '-') this.sup[k] = v; } return this.modes();
      case '376': case '422': { if (this.d.sasl && !this.caps.has('sasl')) this.raw(`PRIVMSG NickServ :IDENTIFY ${this.d.acct ? this.d.acct + ' ' : ''}${this.d.sasl}`); for (const c of (this.d.perform || '').split('\n')) if (c.trim()) this.raw(c.trim().replace(/^\//, '')); setTimeout(() => { if (this.up) for (const c of this.d.join || []) this.raw(`JOIN ${c.name}${c.key ? ' ' + c.key : ''}`); }, this.d.sasl && !this.caps.has('sasl') ? 2500 : 0); return; }
      case '433': case '432': case '436': if (this.up) return this.say('*', `The name ${p[1]} is taken or not allowed.`, 'err'); this.nick = (this.nick.slice(0, 14) + '_').replace(/^[^a-z[\]\\`_^{|}]/i, '_'); return this.raw('NICK ' + this.nick);
      case '353': { const r = this.room(p[2], p[2]); if (!r.names) r.names = new Map(); for (const x of p[3].split(' ').filter(Boolean)) { let i = 0; while (this.ps.includes(x[i])) i++; const n = x.slice(i).split('!')[0]; r.names.set(this.low(n), { nick: n, pre: x.slice(0, i) }); } return; }
      case '366': { const r = this.rooms.get(this.low(p[1])); if (r?.names) { r.who = r.names; r.names = null; tellAll('people', this); } return; }
      case '332': this.room(p[1], p[1]).topic = oneLine(p[2].replace(/[\x02\x1d\x1f\x16\x0f]|\x03(\d{1,2}(,\d{1,2})?)?/g, ''), 400); return tellAll('spaces');
      case '333': case '329': case '305': case '306': case '321': return;
      case '322': if (this.found) this.found.push({ name: p[1], n: +p[2] || 0, topic: oneLine(p[3], 200) }); return; case '323': return this.foundAllSoon?.();
      case '301': return this.say(this.rooms.has(this.low(p[1])) ? this.low(p[1]) : '*', `${p[1]} is away: ${p[2]}`);
      case '403': case '471': case '473': case '474': case '475': case '477': { const k = this.low(p[1] || '*'); return this.say(this.rooms.has(k) ? k : '*', `${p[1]}: ${p[p.length - 1]}`, 'err'); }
      case '401': case '404': case '482': { const k = this.low(p[1] || '*'); return this.say(this.rooms.has(k) ? k : '*', p[p.length - 1], 'err'); }
      case 'BATCH': if (p[0][0] === '+') this.batches.set(p[0].slice(1), { type: p[1], c: p[2] }); else this.batches.delete(p[0].slice(1)); return;
      case 'JOIN': { const r = this.room(p[0], p[0]); if (own && !old) { r.in = true; r.name = p[0]; this.say(r.id, 'You joined ' + p[0]); if (this.caps.has('draft/chathistory')) this.raw(`CHATHISTORY LATEST ${p[0]} * ${Math.min(100, +this.sup.CHATHISTORY || 100)}`); tellAll('spaces'); } else if (!old) { r.who.set(this.low(m.nick), { nick: m.nick, pre: '' }); tell(r.id, `${m.nick} joined`); } return tellAll('people', this); }
      case 'PART': case 'KICK': { const r = this.rooms.get(this.low(p[0])); if (!r || old) return; const who = m.cmd === 'KICK' ? p[1] : m.nick, why = m.cmd === 'KICK' ? p[2] : p[1]; r.who.delete(this.low(who)); if (this.low(who) === this.low(this.nick)) { r.in = false; r.who.clear(); } tell(r.id, m.cmd === 'KICK' ? `${who} was removed by ${m.nick}${why ? ': ' + why : ''}` : `${who} left${why ? ': ' + why : ''}`); return tellAll('people', this); }
      case 'QUIT': each(r => { r.who.delete(this.low(m.nick)); tell(r.id, `${m.nick} quit${p[0] ? ': ' + p[0] : ''}`); }); return tellAll('people', this);
      case 'NICK': each((r, w) => { r.who.delete(this.low(m.nick)); w.nick = p[0]; r.who.set(this.low(p[0]), w); tell(r.id, `${m.nick} is now ${p[0]}`); }); if (own) this.nick = p[0]; return tellAll('people', this);
      case 'AWAY': each((r, w) => w.away = !!p[0]); return tellAll('people', this);
      case 'TOPIC': { const r = this.room(p[0], p[0]); r.topic = oneLine(p[1], 400); tell(r.id, `${m.nick} changed the topic: ${p[1]}`); return tellAll('spaces'); }
      case 'MODE': { const r = this.rooms.get(this.low(p[0])); if (!r) return; let on = true, i = 2; const args = (this.sup.CHANMODES || 'b,k,l,').split(','); for (const c of p[1] || '') { if (c === '+' || c === '-') { on = c === '+'; continue; } const k = this.pm.indexOf(c); if (k >= 0) { const w = r.who.get(this.low(p[i++] || '')); if (w) { const s = new Set(w.pre); on ? s.add(this.ps[k]) : s.delete(this.ps[k]); w.pre = [...this.ps].filter(x => s.has(x)).join(''); } } else if (args[0].includes(c) || args[1]?.includes(c) || (on && args[2]?.includes(c))) i++; } tell(r.id, `${m.nick} set ${p.slice(1).join(' ')}`); return tellAll('people', this); }
      case 'INVITE': if (this.low(p[0]) === this.low(this.nick)) { this.say('*', `${m.nick} invited you to ${p[1]}`); toast(`${m.nick} invited you to ${p[1]}`, 'Join', 12000).then(y => y && this.join(p[1])); } return;
      case 'TAGMSG': { const k = this.low(this.isChan(p[0]) ? p[0] : own ? p[0] : m.nick), r = this.rooms.get(k); if (!r) return; const ty = m.tags['+typing'] || m.tags['+draft/typing']; if (ty && !own) { ty === 'done' ? r.typists.delete(m.nick) : r.typists.set(m.nick, { t: Date.now() }); tellAll('typing', this); setTimeout(() => tellAll('typing', this), 7000); } if (m.tags['+draft/react'] && m.tags['+draft/reply'] && !own) this.gotReact(r, m.tags['+draft/reply'], oneLine(m.tags['+draft/react'], 20), m.nick); return; }
      case 'PRIVMSG': case 'NOTICE': return this.message(m, t, own, old);
      case 'ERROR': return this.say('*', p[0], 'err');
    }
    if (/^\d{3}$/.test(m.cmd)) { const n = +m.cmd, s = p.slice(1).join(' '); if (n >= 311 && n <= 319 || [330, 335, 338, 378, 671, 276].includes(n)) return this.say(tellAll.irc?.(this) || '*', s); this.say('*', s, n >= 400 && n < 600 ? 'err' : ''); }
  }
  message(m, t, own, old) {
    let [to, text = ''] = m.p; const note = m.cmd === 'NOTICE'; if (to[0] && this.ps.includes(to[0]) && this.isChan(to[1])) to = to.slice(1); let kind = note ? 'notice' : 'msg';
    if (text[0] === '\x01') { const q = text.replace(/\x01/g, ''), [w, ...r] = q.split(' '); if (w === 'ACTION') { kind = 'me'; text = r.join(' '); } else { if (!note && !own && !old && ({ VERSION: 1, PING: 1, TIME: 1 })[w] && Date.now() - (this.ctcp || 0) > 2000) { this.ctcp = Date.now(); this.slow(`NOTICE ${m.nick} :\x01${w} ${w === 'VERSION' ? 'Thistledown ' + Store.info.version : w === 'PING' ? r.join(' ') : new Date().toUTCString()}\x01`); } return this.say('*', `${m.nick} sent ${q}`); } }
    const pub = this.isChan(to), server = !m.from.includes('!') && !this.rooms.has(this.low(m.nick)) && note; if (server || to === '*') return this.say('*', text); let c; if (pub) c = this.room(to, to).id; else { const o = own ? to : m.nick; if (note && !this.rooms.has(this.low(o))) return this.say(o.toLowerCase().endsWith('serv') ? '*' : '*', `${m.nick}: ${text}`); if (Settings.blocked(this.id + ':' + this.low(o))) return; c = this.query(o).id; }
    this.line(c, { id: m.tags.msgid || (old ? 'h' + t + m.nick + text.slice(0, 20) : undefined), real: !!m.tags.msgid, t, nick: m.nick, a: m.nick, text: text.slice(0, 4000), kind, own, re: m.tags['+draft/reply'] || m.tags['+reply'] || null, ping: !own && !note && (!pub || this.pings(text)), ...this.extra?.(m) }, old);
  }
  cap(p) {
    const sub = p[1].toUpperCase(), list = p[p.length - 1] || ''; if (sub === 'LS') { this.offer += ' ' + list; if (p[2] === '*' && p.length > 3) return; const o = new Map(this.offer.trim().split(/\s+/).map(x => x.split(/=(.*)/s))), want = IRC_CAPS.filter(c => o.has(c) && (c !== 'sasl' || (this.d.sasl && (this.d.tls || this.d.ws) && (!o.get('sasl') || /PLAIN/.test(o.get('sasl')))))); want.length ? this.raw('CAP REQ :' + want.join(' ')) : this.raw('CAP END'); }
    else if (sub === 'ACK') { for (const c of list.split(/\s+/)) c[0] === '-' ? this.caps.delete(c.slice(1)) : c && this.caps.add(c); if (!this.up) this.caps.has('sasl') ? this.raw('AUTHENTICATE PLAIN') : this.raw('CAP END'); } else if (sub === 'NAK') this.raw('CAP END'); else if (sub === 'DEL') for (const c of list.split(/\s+/)) this.caps.delete(c);
  }
}
const b64std = b => btoa(String.fromCharCode(...b));
const Nets = { all: [], async load() { for (const d of await Store.load('networks', [])) this.all.push(new (d.twitch ? Twitch : Irc)(d)); for (const n of this.all) n.open(); }, save() { return Store.save('networks', this.all.map(n => n.d)); }, async add(d) { const n = new (d.twitch ? Twitch : Irc)({ id: b64(rnd(6)).replace(/[^\w]/g, 'x'), ...d }); this.all.push(n); await this.save(); n.open(); tellAll('spaces'); return n; }, async drop(n) { await n.close(true); this.all = this.all.filter(x => x !== n); await this.save(); tellAll('spaces'); } };

/* The Patch: Thistle's and Thistle Mail's open rooms, in the same place as everything else. Thistle's own code, unchanged. */
const PatchRooms = {
  id: 'patch', kind: 'patch', name: 'The Patch', icon: null, dm: false, rooms: new Map(), unread: new Map(), up: true, level: () => 0, commands: () => [], key: c => 'patch/' + c, can: w => w === 'post',
  TRY: [['#thistle', 'Anything at all'], ['#coding', 'Code, bugs and what you\'re making'], ['#rbiscript', 'Page scripts and moods'], ['#linux', 'Distros, desktops and dotfiles'], ['#vrchat', 'Worlds, avatars and Udon'], ['#games', 'What you\'re playing'], ['#music', 'What you\'re listening to']],
  get chans() { return [...this.rooms.values()]; }, chan(c) { return this.rooms.get(c); }, get msgs() { return { get: c => this.rooms.get(c)?.lines }; }, read: Space.prototype.read,
  async load() { for (const r of await Store.load('patch', [])) await this.join(r.name, r.pass, true); }, save() { return Store.save('patch', this.chans.map(r => ({ name: r.name, pass: r.pass }))); },
  async join(name, pass, quiet) {
    name = Patch.cleanRoom(name); if (!name) throw new Error('Room names use letters, numbers, - and _.'); if (this.rooms.has(name)) return this.rooms.get(name); const me = new Patch.Identity(); me.key = Me.key; me.pub = Me.pub; me.id = await Patch.Identity.idOf(Me.pub); me.nick = Patch.cleanNick(Me.p.name.replace(/\s+/g, '_')) || 'guest'; this.me = me;
    const room = new Patch.Room(name, pass || '', me), r = { id: name, name, pass: pass || '', type: 'text', topic: (this.TRY.find(x => x[0] === name) || [])[1] || '', lines: [], room, typists: new Map() }; this.rooms.set(name, r);
    const line = m => { r.lines.push({ id: b64(rnd(9)), c: name, t: Date.now(), files: [], pics: {}, reacts: [], irc: true, ...m }); if (r.lines.length > 800) r.lines.shift(); tellAll('change', { src: this, c: name }); };
    room.addEventListener('message', e => { const d = e.detail; if (Settings.blocked('patch:' + d.from)) return; const text = d.kind === 'code' ? '```' + d.text + '\n```' : d.text, m = { nick: d.nick, a: d.from, text, kind: d.kind === 'me' ? 'me' : 'msg', own: !!d.own, t: Math.min(d.ts || Date.now(), Date.now()), ping: !d.own && d.text.toLowerCase().includes(me.nick.toLowerCase()) }; line(m); if (!d.own) { this.count(name); tellAll('arrived', { src: this, c: name, m, fresh: true }); } });
    for (const k of ['join', 'part', 'nick']) room.addEventListener(k, e => { line({ sys: true, text: k === 'nick' ? `${e.detail.old} is now ${e.detail.nick}` : `${e.detail.nick} ${k === 'join' ? 'joined' : 'left'}` }); tellAll('people', this); }); room.addEventListener('state', () => tellAll('people', this)); await room.join(); if (!quiet) await this.save(); tellAll('spaces'); return r;
  },
  async part(c) { const r = this.rooms.get(c); this.rooms.delete(c); await this.save(); tellAll('spaces'); await r?.room.leave(); }, async close() { for (const r of this.chans) r.room.leave(); },
  count(c) { const t = Reads.get(this.key(c)); let n = 0, p = 0; for (const m of this.rooms.get(c).lines) if (m.t > t && !m.own && !m.sys) { n++; if (m.ping) p++; } this.unread.set(c, { n, p }); },
  list(c, max = 1e9) { return (this.rooms.get(c)?.lines || []).slice(-max); }, people(c) { const r = this.rooms.get(c); return r ? [{ pub: this.me.id, name: this.me.nick, on: true, level: 0, me: true, irc: true }, ...[...r.room.members].map(([id, m]) => ({ pub: id, name: m.nick, on: true, level: 0, irc: true }))] : []; }, typing() {},
  async send(c, { text, me, files = [] }) { if (files.length) throw new Error('Patch rooms only carry text. Files and calls work in spaces and with friends.'); const r = this.rooms.get(c).room, code = /^```(\w*)\n([\s\S]*?)\n?```$/.exec(text); if (code) return r.say('code', (code[1] || 'Text') + '\n' + code[2]); for (const l of text.split('\n')) if (l.trim()) await r.say(me ? 'me' : 'msg', l); },
};
