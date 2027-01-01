/* Twitch chat. It's IRC with Twitch's own additions, so this is the IRC client with those on top. Reading needs no
   account: a name like justinfan123 is let in to listen. (MIT) */
'use strict';
const TWITCH = 'wss://irc-ws.chat.twitch.tv:443';
class Twitch extends Irc {
  constructor(d) { super(d); d.nick ||= 'justinfan' + (10000 + Math.floor(Math.random() * 89999)); d.ws ||= TWITCH; this.nick = d.nick; this.keep = false; this.protocols = []; }
  get twitch() { return true; } get chans() { return super.chans.filter(c => c.id !== '*'); } get reads() { return !this.d.token; }
  can(w) { return w === 'post' && !this.reads && this.up; } why() { return !this.reads ? this.status : 'You\'re only reading. Add a token under Twitch settings to talk'; }
  static clean(s) { const m = /^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/(\w+)/i.exec(s.trim()), n = (m ? m[1] : s.trim().replace(/^#/, '')).toLowerCase(); if (!/^[a-z0-9_]{2,25}$/.test(n)) throw new Error('A Twitch channel\'s name has only letters, numbers and _.'); return n; }
  begin() { this.raw('CAP REQ :twitch.tv/tags twitch.tv/commands'); if (this.d.token) this.raw('PASS oauth:' + this.d.token.replace(/^oauth:/, '')); this.raw('NICK ' + this.nick); this.beat(); }
  join(name) { return super.join('#' + Twitch.clean(name)); }
  query() { throw new Error('Twitch doesn\'t let other apps send whispers.'); }
  command(line, c) { const m = /^(\S+)\s*(.*)$/.exec(line), w = m[1].toLowerCase(); if (w === 'join' || w === 'j') UI.go(this, this.join(m[2]).id); else if (w === 'part' || w === 'leave') this.part(c); else if (Scripts.commands.some(x => x.name === w)) return false; else throw new Error('Twitch only takes its own commands on its own site.'); return true; }
  async part(c, forget) { await super.part(c, forget); if (!this.chans.length) { if (UI.src === this) UI.home(); await Nets.drop(this); } else if (UI.src === this && UI.at.c === c) UI.go(this); }
  async send(c, { text = '', re = null, me = false, files = [] }) {
    if (files.length) throw new Error('Twitch chat only carries text.'); if (this.reads) throw new Error(this.why() + '.'); if (!this.up) throw new Error('You\'re not connected to Twitch.'); const r = this.rooms.get(c); for (const part of this.cut(text.replace(/\s*\n\s*/g, ' '), 480)) { if (!part.trim()) continue; this.slow(`${re ? `@reply-parent-msg-id=${ircTag(re)} ` : ''}PRIVMSG ${r.name} :${me ? `\x01ACTION ${part}\x01` : part}`); this.line(c, { nick: this.nick, a: this.nick, text: part, kind: me ? 'me' : 'msg', own: true, re }); re = null; }
  }
  /** Goes with every message: where the emotes are. */
  extra(m) { return { em: m.tags.emotes || '', bits: +m.tags.bits || 0 }; }
  hear(m, l) {
    const t = m.tags, c = this.low(m.p[0] || ''), r = this.rooms.get(c); this.heard = Date.now(); if (t['tmi-sent-ts']) t.time = new Date(+t['tmi-sent-ts']).toISOString(); if (t.id) t.msgid = t.id; if (t['reply-parent-msg-id']) t['+reply'] = t['reply-parent-msg-id'];
    switch (m.cmd) {
      case 'CAP': case '353': case '366': case 'USERSTATE': case 'GLOBALUSERSTATE': case 'HOSTTARGET': case 'WHISPER': return;
      case 'RECONNECT': return this.pipe?.close();
      case 'PRIVMSG': { const n = oneLine(t['display-name'], 40), b = t.badges || ''; if (n) m.nick = this.low(n) === this.low(m.nick) ? n : `${n} (${m.nick})`; if (r) { const pre = /broadcaster\//.test(b) ? '~' : /moderator\//.test(b) ? '@' : /vip\//.test(b) ? '+' : ''; const k = this.low(m.nick), was = r.who.get(k); if (!was || was.pre !== pre) { r.who.set(k, { nick: m.nick, pre }); if (r.who.size > 500) r.who.delete(r.who.keys().next().value); this.folk(); } } return super.hear(m, l); }
      case 'NOTICE': { const s = m.p[1] || ''; if (c[0] === '#') return this.say(c, s); if (/authentication failed|improperly formatted/i.test(s)) { this.quit = this.stop = true; this.pipe?.close(); this.set('Twitch didn\'t accept your token'); return toast('Twitch didn\'t accept your token. Make a new one, or empty the box to go back to reading.', 'Settings', 12000).then(y => y && Panels.twitch(this)); } return this.say('*', s); }
      case 'USERNOTICE': { if (t['system-msg']) this.line(c, { id: 'n' + (t.id || b64(rnd(9))), sys: true, text: oneLine(t['system-msg'], 400), t: +t['tmi-sent-ts'] || Date.now() }); if (m.p[1]) { m.cmd = 'PRIVMSG'; m.nick = t.login || m.nick; m.from = `${m.nick}!${m.nick}@twitch`; this.hear(m, l); } return; }
      case 'CLEARMSG': if (r) { const id = t['target-msg-id']; r.lines = r.lines.filter(x => x.id !== id); tellAll('change', { src: this, c }); } return;
      case 'CLEARCHAT': { if (!r) return; const who = m.p[1] && this.low(m.p[1]), mine = x => this.low(x.nick || '').replace(/^.*\((.*)\)$/, '$1') === who; r.lines = who ? r.lines.filter(x => x.sys || !mine(x)) : []; return this.say(c, who ? `${m.p[1]} was ${t['ban-duration'] ? `timed out for ${t['ban-duration']} seconds` : 'banned'}` : 'A moderator cleared the chat'); }
      case 'ROOMSTATE': { if (!r) return; r.rs = { ...r.rs, ...t }; const f = +r.rs['followers-only']; r.topic = [r.rs['emote-only'] === '1' && 'Emotes only', r.rs['subs-only'] === '1' && 'Subscribers only', f >= 0 && r.rs['followers-only'] != null && (f ? `Followers of ${f} minutes or more` : 'Followers only'), +r.rs.slow > 0 && `One message every ${r.rs.slow} seconds`].filter(Boolean).join(' · '); return tellAll('spaces'); }
    }
    return super.hear(m, l);
  }
  folk = soon(() => tellAll('people', this), 3000);
  people(c) { return super.people(c).map(p => ({ ...p, status: 'none', group: { '~': 'Streaming', '@': 'Moderators', '+': 'VIPs' }[p.pre] || 'Talked here', rank: '~@+'.indexOf(p.pre || '!') })).sort((a, b) => (a.rank < 0 ? 9 : a.rank) - (b.rank < 0 ? 9 : b.rank)); }
  /** Emotes arrive as positions in the text, counted in whole characters. They become pictures like a space's own emoji. */
  list(c, max) { return super.list(c, max).map(m => { if (!m.em || m.sys) return m.bits ? { ...m, text: m.text } : m; const s = [...m.text], pics = {}, cuts = []; for (const e of m.em.split('/')) { const [id, at] = e.split(':'); if (!/^[\w-]{1,80}$/.test(id) || !at) continue; for (const q of at.split(',')) { const [a, b] = q.split('-').map(Number); if (a >= 0 && b >= a && b < s.length) cuts.push([a, b, id]); } } for (const [a, b, id] of cuts.sort((x, y) => y[0] - x[0]).slice(0, 200)) { const w = s.slice(a, b + 1).join(''), n = /^[\p{L}\p{N}_]{2,32}$/u.test(w) ? w : 'tw_' + id.replace(/-/g, '_').slice(0, 29); pics[n] = { d: `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0` }; s.splice(a, b - a + 1, `:${n}:`); } return { ...m, text: s.join(''), pics }; }); }
}
