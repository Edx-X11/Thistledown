/* A Matrix client, written against the client-server API (spec v1.11 and later, with the older media addresses as a
   fallback). Rooms with end-to-end encryption can be seen but not read: that needs Olm and Megolm, which shouldn't be
   home-made, so nothing is ever sent to one from here. (MIT) */
'use strict';
const MX_ID = /^@[^:\s]{1,200}:[^\s/]{1,200}$/, MX_ROOM = /^[!#][^\s]{1,250}$/, MXC = /^mxc:\/\/([A-Za-z0-9.:[\]-]+)\/([A-Za-z0-9_-]+)$/;
const mxPath = (...p) => '/_matrix/client/v3/' + p.map(encodeURIComponent).join('/');

/** Matrix's HTML into the marks people type here. It's parsed in a document that can't load or run anything. */
function mxText(html) {
  const doc = new DOMParser().parseFromString(String(html).slice(0, 60000), 'text/html'), kids = (n, d, pre) => [...n.childNodes].map(x => go(x, d + 1, pre)).join(''), around = (m, s) => s.trim() ? s.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, b, c) => a + m + b + m + c) : s;
  function go(n, d, pre) {
    if (d > 60) return ''; if (n.nodeType === 3) return pre ? n.data : n.data.replace(/\s+/g, ' '); if (n.nodeType !== 1) return ''; const t = n.tagName.toLowerCase(), k = () => kids(n, d, pre);
    switch (t) {
      case 'mx-reply': case 'script': case 'style': case 'head': case 'title': return ''; case 'br': return '\n';
      case 'b': case 'strong': return around('**', k()); case 'i': case 'em': return around('*', k()); case 'u': return around('__', k()); case 's': case 'del': case 'strike': return around('~~', k());
      case 'code': return pre ? k() : n.textContent ? '`' + n.textContent.replace(/`/g, '\'') + '`' : ''; case 'pre': { const c = n.querySelector('code'), l = /language-(\w{1,20})/.exec(c?.className || '')?.[1]; return '\n```' + (l || '') + '\n' + kids(n, d, true).replace(/```/g, '\'\'\'').replace(/\n$/, '') + '\n```\n'; }
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return `\n${'#'.repeat(Math.min(3, +t[1]))} ${k().trim()}\n`; case 'p': case 'div': return '\n' + k().trim() + '\n'; case 'hr': return '\n---\n';
      case 'blockquote': return '\n' + k().trim().replace(/\n{2,}/g, '\n').split('\n').map(x => '> ' + x).join('\n') + '\n'; case 'li': return '\n- ' + k().trim().replace(/\n+/g, ' ');
      case 'span': return n.hasAttribute('data-mx-spoiler') ? around('||', k()) : k(); case 'img': return n.getAttribute('alt') || n.getAttribute('title') || '';
      case 'a': { const u = n.getAttribute('href') || '', s = k().trim(); if (/^https:\/\/matrix\.to\/#\/(@|%40)/i.test(u)) return '@' + s.replace(/^@/, ''); return !/^https?:\/\//i.test(u) || !s ? s : s === u || u === s + '/' || u.replace(/^https?:\/\//, '') === s ? u : `${s} (${u} )`; }
      case 'tr': return '\n' + k().trim(); case 'td': case 'th': return k().trim() + '  '; default: return k();
    }
  }
  return go(doc.body, 0, false).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\n\n(```)/g, '\n$1').replace(/^\n+|\s+$/g, '');
}
/** And the other way. Everything is escaped first, so only these marks can turn into tags. */
function mxHtml(text, names = new Map()) {
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), line = s => {
    const keep = [], put = x => `\u0001${keep.push(x) - 1}\u0002`; s = s.replace(/[\u0001\u0002]/g, '').replace(/`([^`\n]+)`/g, (_, c) => put(`<code>${esc(c)}</code>`)).replace(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]']/g, u => put(`<a href="${esc(u)}">${esc(u)}</a>`));
    for (const [n, id] of names) s = s.split('@' + n).join(put(`<a href="https://matrix.to/#/${encodeURIComponent(id)}">${esc(n)}</a>`)); s = esc(s);
    s = s.replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '<strong>$1</strong>').replace(/__(\S(?:.*?\S)?)__/g, '<u>$1</u>').replace(/~~(\S(?:.*?\S)?)~~/g, '<del>$1</del>').replace(/\|\|(.+?)\|\|/g, '<span data-mx-spoiler>$1</span>').replace(/\*(\S(?:.*?\S)?)\*/g, '<em>$1</em>'); return s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[i]);
  }, o = [];
  for (const [i, part] of text.split(/```([\s\S]+?)```/).entries()) {
    if (i % 2) { const m = /^(\w{1,20})\n([\s\S]*)$/.exec(part); o.push(`<pre><code${m ? ` class="language-${m[1]}"` : ''}>${esc((m ? m[2] : part).replace(/^\n|\n$/g, ''))}</code></pre>`); continue; } let was = '';
    for (const l of part.replace(/^\n|\n$/g, '').split('\n')) { let m; const kind = (m = /^> ?(.*)$/.exec(l)) ? 'blockquote' : (m = /^[-*] (.+)$/.exec(l)) ? 'ul' : (m = /^(#{1,3}) (.+)$/.exec(l)) ? 'h' : ''; if (was && was !== kind && was !== 'h') o.push(`</${was}>`); if (kind === 'h') o.push(`<h${m[1].length}>${line(m[2])}</h${m[1].length}>`); else if (kind) o.push(was === kind ? kind === 'ul' ? '' : '<br>' : `<${kind}>`, kind === 'ul' ? `<li>${line(m[1])}</li>` : line(m[1])); else o.push(was === '' && o.length && !/<\/(pre|h\d)>$/.test(o.at(-1)) ? '<br>' : '', line(l)); was = kind || ''; if (kind === 'h') was = 'h'; }
    if (was && was !== 'h') o.push(`</${was}>`);
  }
  const s = o.join(''); return s === esc(text) ? null : s;
}

class Matrix {
  constructor(d) { this.d = d; this.id = 'mx' + d.id; this.kind = 'matrix'; this.app = 'matrix'; this.cmds = ['join', 'leave', 'msg', 'nick', 'topic', 'invite', 'kick', 'ban']; this.rooms = new Map(); this.spaces = new Map(); this.unread = new Map(); this.up = false; this.status = 'Not connected'; this.direct = {}; this.ignored = new Set(); this.names = new Map(); this.pics = new Map(); this.txn = 0; this.files = true; d.nick ||= d.user.slice(1).split(':')[0]; }
  get name() { return this.d.name || this.d.user.split(':').slice(1).join(':'); } get icon() { return null; } get dm() { return false; } get me() { return this.d.user; }
  key(c) { return this.id + '/' + c; } chan(c) { return this.rooms.get(c); } commands() { return []; } level() { return 0; } read(c) { Space.prototype.read.call(this, c); this.seen(c); } get msgs() { return { get: c => this.rooms.get(c)?.lines }; }
  get chans() { const rank = r => r.invite ? 0 : r.type === 'dm' ? 2 : r.cat ? 3 : 1; return [...this.rooms.values()].filter(r => !r.gone).sort((a, b) => rank(a) - rank(b) || (a.cat || '').localeCompare(b.cat || '') || (a.type === 'dm' ? b.last - a.last : 0) || a.name.localeCompare(b.name)); }

  // ---- asking the server
  async ask(method, path, body, { query, signal, raw, type, quiet } = {}) {
    for (let tries = 0; ; tries++) {
      let r; const u = this.d.hs + path + (query ? '?' + new URLSearchParams(query) : ''); try { r = await fetch(u, { method, signal, redirect: 'follow', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Authorization: 'Bearer ' + this.d.token, ...(body != null ? { 'Content-Type': type || 'application/json' } : {}) }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); } catch (e) { if (e.name === 'AbortError') throw e; throw Object.assign(new Error(`Can't reach ${this.name} right now.`), { far: true }); }
      if (r.ok) return raw ? r : tame(await r.text()); const j = await r.json().catch(() => ({})); if (r.status === 429 && tries < 4) { await wait(Math.min(30000, +j.retry_after_ms || 1500 * 2 ** tries)); continue; }
      if (j.errcode === 'M_UNKNOWN_TOKEN') this.out(); throw Object.assign(new Error(j.errcode === 'M_FORBIDDEN' ? 'You don\'t have permission to do that here.' : r.status === 413 ? 'That file is bigger than your server allows.' : oneLine(j.error, 200) || `The server said no (${r.status}).`), { code: j.errcode, status: r.status });
    }
  }
  out() { this.stopped = true; this.halt?.abort(); this.d.token = ''; Mxs.save(); this.set('Signed out. Sign in again from the menu', false); }
  set(s, up = this.up) { if (this.status === s && this.up === up) return; this.status = s; this.up = up; tellAll('spaces'); tellAll('people', this); }
  open() { if (this.d.token) this.connect(); else this.set('Signed out. Sign in again from the menu', false); }
  async close() { this.stopped = true; this.halt?.abort(); for (const p of this.pics.values()) if (p?.d) URL.revokeObjectURL(p.d); }
  connect() { this.stopped = true; this.halt?.abort(); this.stopped = false; const h = this.halt = new AbortController(); this.loop(h).catch(e => { if (e.name !== 'AbortError') console.warn(e); }); }
  async loop(h) {
    let since = '', bad = 0; this.set('Getting your rooms', false); const filter = JSON.stringify({ presence: { types: [] }, account_data: { types: ['m.direct', 'm.ignored_user_list'] }, room: { account_data: { types: [] }, timeline: { limit: 30, lazy_load_members: true }, state: { lazy_load_members: true } } });
    while (this.halt === h && !this.stopped) {
      try { const j = await this.ask('GET', '/_matrix/client/v3/sync', null, { signal: h.signal, query: { filter, timeout: since ? '30000' : '0', ...(since ? { since } : {}) } }); await mxReady(Object.values(j.rooms?.join || {}).flatMap(x => x.timeline?.events || [])); if (this.halt !== h) return; this.take(j, !since); since = j.next_batch; bad = 0; this.set('Connected', true); }
      catch (e) { if (e.name === 'AbortError' || this.stopped) return; console.warn(e); bad++; this.set(e.far ? 'Can\'t reach the server. Trying again' : e.message, false); await wait(Math.min(60000, 2000 * 2 ** bad)); }
    }
  }

  // ---- what came back
  room(id) { let r = this.rooms.get(id); if (!r) { r = { id, name: id, type: 'text', topic: '', cat: '', lines: [], ids: new Map(), who: new Map(), typists: new Map(), state: {}, edits: new Map(), re: new Map(), pins: [], power: null, enc: false, invite: null, last: 0, prev: null, counts: { n: 0, p: 0 } }; this.rooms.set(id, r); } return r; }
  /** One odd event from a stranger must not stop the ones after it. */
  try1(f) { try { return f(); } catch (x) { console.warn('matrix', x); return null; } }
  take(j, first) {
    let moved = false; for (const e of j.account_data?.events || []) { if (e.type === 'm.direct') { this.direct = e.content || {}; moved = true; } else if (e.type === 'm.ignored_user_list') { this.ignored = new Set(Object.keys(e.content?.ignored_users || {})); moved = true; } }
    for (const [id, x] of Object.entries(j.rooms?.invite || {})) { const r = this.room(id), ev = x.invite_state?.events || []; r.invite = { by: '', name: '' }; for (const e of ev) this.try1(() => this.fact(r, e)); const mine = ev.find(e => e.type === 'm.room.member' && e.state_key === this.me); if (mine) { r.invite.by = mine.sender; if (mine.content?.is_direct) r.invite.direct = true; } if (this.ignored.has(r.invite.by)) { this.rooms.delete(id); continue; } this.title(r); moved = true; if (!first) toast(`${this.called(r, r.invite.by)} invited you to ${r.name}`, 'Look', 9000).then(y => y && UI.go(this, id)); }
    for (const [id, x] of Object.entries(j.rooms?.join || {})) {
      const r = this.room(id), t = x.timeline || {}; r.invite = null; r.gone = false; if (t.limited || first) { r.lines = []; r.ids.clear(); r.prev = t.prev_batch || null; } else r.prev ??= t.prev_batch || null; if (x.summary) Object.assign(r.sum ||= {}, x.summary);
      for (const e of x.state?.events || []) this.try1(() => this.fact(r, e)); const fresh = []; for (const e of t.events || []) { if (e?.state_key != null) this.try1(() => { this.fact(r, e); this.told(r, e); }); else { const m = this.try1(() => this.event(r, e)); if (m) fresh.push(m); } }
      for (const e of x.ephemeral?.events || []) this.try1(() => { if (e.type === 'm.typing') { const on = new Set((e.content?.user_ids || []).filter(u => u !== this.me && !this.ignored.has(u)).map(u => this.called(r, u))); r.typists = new Map([...on].map(n => [n, { t: Date.now() + 25000 }])); tellAll('typing', this); } else if (e.type === 'm.receipt') for (const [ev, kinds] of Object.entries(e.content || {})) for (const k of ['m.read', 'm.read.private']) { const mine = kinds[k]?.[this.me]; if (mine) Reads.set(this.key(id), Math.max(r.ids.get(ev)?.t || 0, r.ids.has(ev) ? 0 : +mine.ts || 0)); } });
      if (x.unread_notifications) r.counts = { n: x.unread_notifications.notification_count || 0, p: x.unread_notifications.highlight_count || 0 }; this.title(r); this.count(id); moved = true;
      if (!first) for (const m of fresh) tellAll('arrived', { src: this, c: id, m: this.view(r, m), fresh: !m.own && Date.now() - m.t < 120000 }); tellAll('change', { src: this, c: id });
    }
    for (const id of Object.keys(j.rooms?.leave || {})) if (this.rooms.has(id)) { const r = this.rooms.get(id); r.gone = true; this.rooms.delete(id); this.spaces.delete(id); this.unread.delete(id); moved = true; if (UI.src === this && UI.at.c === id) { UI.at.c = null; UI.go(this); } }
    if (moved || first) { this.sort(); tellAll('spaces'); tellAll('people', this); }
  }
  /** One piece of a room's state. */
  fact(r, e) {
    const c = e.content || {}; switch (e.type) {
      case 'm.room.member': if (!MX_ID.test(e.state_key || '')) return; if (c.membership === 'join' || c.membership === 'invite') r.who.set(e.state_key, { n: oneLine(c.displayname, 60) || e.state_key.slice(1).split(':')[0], av: MXC.test(c.avatar_url || '') ? c.avatar_url : '', in: c.membership === 'join' }); else { const w = r.who.get(e.state_key); if (w) w.in = false; if (c.membership === 'leave' && r.ids.size === 0) return; r.left ||= new Map(); if (w) r.left.set(e.state_key, w); r.who.delete(e.state_key); } if (e.state_key === this.me && c.displayname) this.d.nick = oneLine(c.displayname, 60); return;
      case 'm.room.name': r.state.name = oneLine(c.name, 100); return; case 'm.room.canonical_alias': r.state.alias = oneLine(c.alias, 200); return; case 'm.room.topic': r.topic = oneLine(c.topic, 600); return;
      case 'm.room.encryption': r.enc = true; return; case 'm.room.create': r.space = c.type === 'm.space'; r.maker = e.sender; r.v = c.room_version; r.makers = Array.isArray(c.additional_creators) ? c.additional_creators : []; return; case 'm.room.power_levels': r.power = c; return;
      case 'm.room.pinned_events': r.pins = Array.isArray(c.pinned) ? c.pinned.filter(x => typeof x === 'string').slice(-50) : []; return; case 'm.room.tombstone': if (MX_ROOM.test(c.replacement_room || '')) r.moved = c.replacement_room; return;
      case 'm.space.child': { const k = this.spaces.get(r.id) || new Set(); Array.isArray(c.via) ? k.add(e.state_key) : k.delete(e.state_key); this.spaces.set(r.id, k); return; }
    }
  }
  /** The few changes worth a line in the conversation. */
  told(r, e) { const n = this.called(r, e.sender), c = e.content || {}, p = e.unsigned?.prev_content || {}; let s = ''; if (e.type === 'm.room.name') s = `${n} called this room ${oneLine(c.name, 100) || 'nothing'}`; else if (e.type === 'm.room.topic') s = `${n} changed the topic`; else if (e.type === 'm.room.encryption') s = `${n} turned on end-to-end encryption`; else if (e.type === 'm.room.tombstone') s = 'This room has moved to a new one'; else if (e.type === 'm.room.member' && e.sender !== e.state_key && ['leave', 'ban'].includes(c.membership) && p.membership !== 'ban') s = `${n} removed ${this.called(r, e.state_key)}${c.reason ? ': ' + oneLine(c.reason, 200) : ''}`; else if (r.type === 'dm' && e.type === 'm.room.member' && e.state_key !== this.me && p.membership !== c.membership && ['join', 'leave'].includes(c.membership)) s = `${oneLine(c.displayname || p.displayname, 60) || n} ${c.membership === 'join' ? 'joined' : 'left'}`; if (s) this.put(r, { id: e.event_id, t: +e.origin_server_ts || Date.now(), sys: true, text: s }); }
  put(r, m, back) { if (r.ids.has(m.id)) return null; m.c = r.id; r.ids.set(m.id, m); if (m.enc && !back) { const l = r.lines.at(-1); if (l?.enc) { l.t = m.t; l.n++; l.text = `${l.n} encrypted messages. This version can't open them.`; return null; } } let i = back ? 0 : r.lines.length; if (!back) while (i && r.lines[i - 1].t > m.t + 60000) i--; r.lines.splice(i, 0, m); if (!back) r.last = Math.max(r.last, m.t); if (!back && r.lines.length > 3000) for (const x of r.lines.splice(0, 1000)) r.ids.delete(x.id); return m; }
  /** A message, or something about one. Gives it back if it's a new one. */
  event(r, e, back) {
    const c = e.content || {}, t = Math.min(+e.origin_server_ts || Date.now(), Date.now() + 60000), rel = c['m.relates_to'] || {}, own = e.sender === this.me; if (typeof e.event_id !== 'string' || !MX_ID.test(e.sender || '')) return null; if (e.unsigned?.redacted_because) return null;
    if (e.type === 'm.room.encrypted') { if (!back) return void this.put(r, { id: e.event_id, t, sys: true, enc: true, n: 1, text: 'An encrypted message. This version can\'t open it.' }); const f = r.lines[0]; if (f?.enc) { f.n++; f.text = `${f.n} encrypted messages. This version can't open them.`; } else this.put(r, { id: e.event_id, t, sys: true, enc: true, n: 1, text: 'An encrypted message. This version can\'t open it.' }, true); return null; }
    if (e.type === 'm.room.redaction') { const id = e.redacts || c.redacts, x = r.ids.get(id); if (x) { r.ids.delete(id); r.lines = r.lines.filter(m => m !== x); } for (const o of r.re.values()) for (const w of o.values()) for (const [u, ev] of w) if (ev === id) w.delete(u); return null; }
    if (e.type === 'm.reaction') { const k = oneLine(rel.key, 30); if (rel.rel_type !== 'm.annotation' || !k || typeof rel.event_id !== 'string') return null; const o = r.re.get(rel.event_id) || new Map(); r.re.set(rel.event_id, o); if (!o.has(k) && o.size >= 60) return null; const w = o.get(k) || new Map(); o.set(k, w); w.set(e.sender, e.event_id); return null; }
    const sticker = e.type === 'm.sticker'; if (e.type !== 'm.room.message' && !sticker) return null;
    if (rel.rel_type === 'm.replace' && typeof rel.event_id === 'string') { const n = c['m.new_content'] || {}, was = r.edits.get(rel.event_id); if (!was || was.t <= t) r.edits.set(rel.event_id, { a: e.sender, t, text: this.words(n) }); return null; }
    const m = { id: e.event_id, t, a: e.sender, own, text: '', kind: c.msgtype === 'm.emote' ? 'me' : c.msgtype === 'm.notice' ? 'notice' : 'msg', re: typeof rel['m.in_reply_to']?.event_id === 'string' && !(rel.rel_type === 'm.thread' && rel.is_falling_back) ? rel['m.in_reply_to'].event_id : rel.rel_type === 'm.thread' && typeof rel.event_id === 'string' ? rel.event_id : null, files: [], top: rel.rel_type === 'm.thread' ? rel.event_id : null };
    if (sticker || ['m.image', 'm.video', 'm.audio', 'm.file'].includes(c.msgtype)) { const f = this.fileOf(c, sticker); if (f) m.files.push(f); else m.text = c.file ? 'An encrypted file. This version can\'t open it.' : 'A file with a broken address.'; if (c.filename && c.body && c.body !== c.filename) m.text = this.words(c); } else if (c.msgtype === 'm.location') m.text = `A place: ${oneLine(c.body, 300)}`; else m.text = this.words(c); if (!m.text && !m.files.length) return null;
    const say = c['m.mentions']; m.ping = !own && (r.type === 'dm' || (say && typeof say === 'object' ? (Array.isArray(say.user_ids) && say.user_ids.includes(this.me)) || (!!say.room && this.may(r, 'room', e.sender)) : this.pings(m.text))) && !this.ignored.has(e.sender); return this.put(r, m, back);
  }
  words(c) { let t = c.format === 'org.matrix.custom.html' && typeof c.formatted_body === 'string' ? mxText(c.formatted_body) : ''; if (!t) { t = String(c.body ?? ''); if (c['m.relates_to']?.['m.in_reply_to'] && /^> <@/.test(t)) t = t.replace(/^(> .*\n?)+\n?/, ''); } return manyLines(t, 20000); }
  fileOf(c, sticker) { if (!MXC.test(c.url || '')) return null; const i = c.info || {}, type = String(i.mimetype || (sticker || c.msgtype === 'm.image' ? 'image/png' : 'application/octet-stream')).toLowerCase(), n = x => Number.isFinite(+x) && +x > 0 ? Math.round(+x) : 0; return { root: '', mx: c.url, size: n(i.size) || 1, type: /^[a-z]+\/[a-z0-9.+-]{1,60}$/.test(type) ? type : 'application/octet-stream', name: oneLine(c.filename || c.body, 120) || 'file', w: n(i.w), h: n(i.h), tiny: '', voice: !!c['org.matrix.msc3245.voice'] }; }
  pings(t) { const e = [this.d.nick, this.me, this.me.slice(1).split(':')[0]].filter(x => x && x.length > 1).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'); return new RegExp(`(^|[^\\p{L}\\p{N}_])(${e})($|[^\\p{L}\\p{N}_])`, 'iu').test(t); }
  called(r, u) { return r.who.get(u)?.n || r.left?.get(u)?.n || (u || '').slice(1).split(':')[0] || 'Someone'; } nameOf(u) { return this.here ? this.called(this.here, u) : u; } get here() { return UI.at?.src === this ? this.rooms.get(UI.at.c) : null; }
  title(r) { const dm = Object.entries(this.direct).find(([, l]) => Array.isArray(l) && l.includes(r.id))?.[0] || (r.invite?.direct ? r.invite.by : ''); r.type = dm ? 'dm' : 'text'; r.with = dm || null; const hs = (r.sum?.['m.heroes'] || [...r.who.keys()].filter(u => u !== this.me)).slice(0, 4).map(u => this.called(r, u)); r.name = r.state.name || r.state.alias || (dm ? this.called(r, dm) : hs.length ? hs.join(', ') : 'Empty room'); if (!dm && hs.length === 1 && !r.state.name && !r.state.alias && (r.sum?.['m.joined_member_count'] || 2) + (r.sum?.['m.invited_member_count'] || 0) <= 2) { r.type = 'dm'; r.with = r.sum?.['m.heroes']?.[0] || null; } }
  /** Matrix's own spaces become the groups in the list. */
  sort() { for (const r of this.rooms.values()) { r.cat = ''; if (r.space) { r.hidden = true; } } for (const [id, kids] of this.spaces) { const s = this.rooms.get(id); if (s) for (const k of kids) { const r = this.rooms.get(k); if (r && !r.cat && r.type !== 'dm') r.cat = s.state.name || s.name; } } for (const r of this.rooms.values()) { if (r.space && !r.invite) r.gone = true; else if (!r.space) r.gone = false; } }
  count(c) { const r = this.rooms.get(c), t = Reads.get(this.key(c)); let n = 0, p = 0; if (!r || r.space) return; if (r.invite) { this.unread.set(c, { n: 1, p: 1 }); return; } for (let i = r.lines.length; i-- && r.lines[i].t > t;) { const m = r.lines[i]; if (!m.sys && !m.own && !this.ignored.has(m.a)) { n++; if (m.ping) p++; } } this.unread.set(c, n ? { n, p: Math.max(p, Math.min(n, r.counts.p)) } : { n: 0, p: 0 }); }

  // ---- what's on the screen
  view(r, m) { if (m.sys) return m; const ed = r.edits.get(m.id), on = ed && ed.a === m.a, re = [...(r.re.get(m.id) || [])].map(([e, w]) => ({ e, who: [...w.keys()], mine: w.has(this.me) })).filter(x => x.who.length); for (const f of m.files) f.root ||= mxRoots.get(f.mx); return { ...m, nick: this.called(r, m.a), av: this.pic(r.who.get(m.a)?.av || r.left?.get(m.a)?.av), text: on ? ed.text : m.text, edited: !!on, reacts: re, pics: {}, pinned: r.pins.includes(m.id) }; }
  list(c, max = 1e9) { const r = this.rooms.get(c); if (!r) return []; return r.lines.filter(m => m.sys || !this.ignored.has(m.a)).slice(-max).map(m => this.view(r, m)); }
  pinned(c) { return this.list(c).filter(m => m.pinned); }
  people(c) { const r = this.rooms.get(c); if (!r) return []; this.everyone(r); return [...r.who].filter(([, w]) => w.in).map(([u, w]) => { const l = this.power(r, u); return { pub: u, name: w.n, av: this.pic(w.av), on: true, status: 'none', level: 0, group: l >= 100 ? 'Admins' : l >= 50 ? 'Moderators' : 'In this room', rank: l >= 100 ? 0 : l >= 50 ? 1 : 2, me: u === this.me, matrix: true }; }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)); }
  /** The server only names people as they speak, so the whole list is asked for when a room is opened. */
  everyone(r) { if (r.asked || !this.up || r.invite || UI.at?.src !== this || UI.at.c !== r.id) return; r.asked = true; this.ask('GET', mxPath('rooms', r.id, 'joined_members')).then(j => { for (const [u, x] of Object.entries(j.joined || {})) if (MX_ID.test(u)) r.who.set(u, { n: oneLine(x.display_name, 60) || u.slice(1).split(':')[0], av: MXC.test(x.avatar_url || '') ? x.avatar_url : '', in: true }); this.title(r); tellAll('people', this); }).catch(() => { r.asked = false; }); }
  /** A small picture for somebody, through your own server. Undefined until it's here. */
  pic(mx) { if (!mx) return null; if (this.pics.has(mx)) return this.pics.get(mx); this.pics.set(mx, null); (this.wants ||= []).push(mx); this.fetchPics(); return null; }
  async fetchPics() { if ((this.going || 0) >= 4) return; this.going = (this.going || 0) + 1; try { while (this.wants?.length) { const mx = this.wants.pop(), b = await this.media(mx, 96).catch(() => null); if (b && /^image\//.test(b.type)) { this.pics.set(mx, { d: URL.createObjectURL(b) }); this.redraw(); } } } finally { this.going--; } }
  redraw = soon(() => { tellAll('people', this); }, 300);
  async media(mx, small) { const m = MXC.exec(mx); if (!m) throw new Error('That file\'s address is broken.'); const q = small ? { query: { width: small, height: small, method: 'crop' } } : {}, go = base => this.ask('GET', `${base}/${small ? 'thumbnail' : 'download'}/${encodeURIComponent(m[1])}/${encodeURIComponent(m[2])}`, null, { ...q, raw: true }); let r; try { r = await go('/_matrix/client/v1/media'); } catch (e) { if (e.code !== 'M_UNRECOGNIZED' && e.status !== 404 && e.status !== 405) throw e; r = await go('/_matrix/media/v3'); } return r.blob(); }
  async fetchFile(f) { const b = await this.media(f.mx); if (b.size > 2e9) throw new Error('That file is too big to open here.'); await Files.keepAs(f.root, b); f.size = b.size; }

  // ---- going back
  hasOlder(c) { const r = this.rooms.get(c); return !!r?.prev && !r.invite; }
  async older(c) { const r = this.rooms.get(c); if (!r?.prev || r.loading) return; r.loading = true; try { const want = r.lines.length + 20; for (let i = 0; i < 6 && r.prev && r.lines.length < want; i++) { const j = await this.ask('GET', mxPath('rooms', r.id, 'messages'), null, { query: { dir: 'b', from: r.prev, limit: '60', filter: JSON.stringify({ lazy_load_members: true }) } }); for (const e of j.state || []) if (e.type === 'm.room.member' && !r.who.has(e.state_key)) { (r.left ||= new Map()).set(e.state_key, { n: oneLine(e.content?.displayname, 60) || e.state_key.slice(1).split(':')[0], av: MXC.test(e.content?.avatar_url || '') ? e.content.avatar_url : '' }); } await mxReady(j.chunk); for (const e of j.chunk || []) if (e?.state_key == null) this.try1(() => this.event(r, e, true)); r.prev = j.end && j.chunk?.length ? j.end : null; } } finally { r.loading = false; } }

  // ---- what you're allowed
  power(r, u) { if (+r.v >= 12 && (u === r.maker || r.makers?.includes(u))) return 1000; const p = r.power; return p ? +(p.users?.[u] ?? p.users_default ?? 0) : u === r.maker ? 100 : 0; }
  may(r, what, u = this.me) { const p = r.power || {}, l = this.power(r, u), need = { post: p.events?.['m.room.message'] ?? p.events_default ?? 0, react: p.events?.['m.reaction'] ?? p.events_default ?? 0, del: p.redact ?? 50, kick: p.kick ?? 50, ban: p.ban ?? 50, invite: p.invite ?? 0, pin: p.events?.['m.room.pinned_events'] ?? p.state_default ?? 50, topic: p.events?.['m.room.topic'] ?? p.state_default ?? 50, room: p.notifications?.room ?? 50 }[what]; return l >= need; }
  can(w, c) { if (w === 'post') { const r = this.rooms.get(c); return !!r && !r.invite && !r.enc && !r.moved && this.may(r, 'post'); } const r = this.here; return !!r && ({ pin: 1, del: 1, ban: 1 })[w] === 1 && this.may(r, w); }
  why(c) { const r = this.rooms.get(c); return r?.invite ? 'Join to talk here' : r?.enc ? 'This room is encrypted, and this version can\'t write there yet' : r?.moved ? 'This room has moved' : 'You can\'t post in this room'; }

  // ---- talking
  async put1(r, type, content) { return (await this.ask('PUT', mxPath('rooms', r.id, 'send', type, `t${Date.now()}.${++this.txn}`), content)).event_id; }
  body(r, text, me) { const names = new Map(), to = []; for (const [u, w] of r.who) if (w.in && u !== this.me && w.n.length > 1 && text.includes('@' + w.n)) { names.set(w.n, u); to.push(u); } const o = new Map([...names].sort((a, b) => b[0].length - a[0].length)), html = mxHtml(text, o), all = /(^|\s)@room\b/.test(text) && this.may(r, 'room'); return { msgtype: me ? 'm.emote' : 'm.text', body: text, ...(html ? { format: 'org.matrix.custom.html', formatted_body: html } : {}), 'm.mentions': { ...(to.length ? { user_ids: to } : {}), ...(all ? { room: true } : {}) } }; }
  async send(c, { text = '', files = [], re = null, me = false }) {
    const r = this.rooms.get(c); if (!r) throw new Error('That room isn\'t here any more.'); if (!this.can('post', c)) throw new Error(this.why(c) + '.'); text = manyLines(text, 4000).trim(); const was = re && r.ids.get(re), rel = x => { if (!was) return x; x['m.relates_to'] = was.top ? { rel_type: 'm.thread', event_id: was.top, is_falling_back: false, 'm.in_reply_to': { event_id: re } } : { 'm.in_reply_to': { event_id: re } }; if (was.a && was.a !== this.me) { const k = x['m.mentions'] ||= {}; k.user_ids = [...new Set([...(k.user_ids || []), was.a])]; } return x; };
    for (const f of files) { const b = f.file || await Files.blob(f); if (!b) throw new Error('That file isn\'t here yet.'); const type = b.type || f.type || 'application/octet-stream', u = (await this.ask('POST', '/_matrix/media/v3/upload', b, { query: { filename: f.name }, type })).content_uri, kind = Files.shown({ type }) || 'file', i = kind === 'image' ? await Files.look(new File([b], f.name, { type })) : {}, x = { msgtype: 'm.' + kind, body: f.name, filename: f.name, url: u, info: { mimetype: type, size: b.size, ...(i.w ? { w: i.w, h: i.h } : {}) }, 'm.mentions': {}, ...(f.voice ? { 'org.matrix.msc3245.voice': {}, 'org.matrix.msc1767.audio': {} } : {}) }; await this.put1(r, 'm.room.message', text ? x : rel(x)); if (!text) re = null; }
    if (text) await this.put1(r, 'm.room.message', rel(this.body(r, text, me)));
  }
  async edit(m, text) { const r = this.rooms.get(m.c), b = this.body(r, text, m.kind === 'me'); await this.put1(r, 'm.room.message', { ...b, body: '* ' + text, ...(b.formatted_body ? { formatted_body: '* ' + b.formatted_body } : {}), 'm.new_content': b, 'm.mentions': {}, 'm.relates_to': { rel_type: 'm.replace', event_id: m.id } }); }
  async redact(r, id) { await this.ask('PUT', mxPath('rooms', r.id, 'redact', id, `t${Date.now()}.${++this.txn}`), {}); } async remove(m) { await this.redact(this.rooms.get(m.c), m.id); }
  async react(m, e) { const r = this.rooms.get(m.c); if (r.enc) throw new Error(this.why(m.c) + '.'); const mine = r.re.get(m.id)?.get(e)?.get(this.me); if (mine) return this.redact(r, mine); await this.put1(r, 'm.reaction', { 'm.relates_to': { rel_type: 'm.annotation', event_id: m.id, key: e } }); }
  async pin(m, on) { const r = this.rooms.get(m.c), pinned = on ? [...r.pins.filter(x => x !== m.id), m.id] : r.pins.filter(x => x !== m.id); await this.ask('PUT', mxPath('rooms', r.id, 'state', 'm.room.pinned_events') + '/', { pinned }); }
  typing(c) { const r = this.rooms.get(c); if (!r || !this.can('post', c) || Date.now() - (r.typed || 0) < 8000) return; r.typed = Date.now(); this.ask('PUT', mxPath('rooms', c, 'typing', this.me), { typing: true, timeout: 12000 }).catch(() => {}); }
  /** Tells the server how far you've read, and the others too unless you'd rather not. */
  seen(c) { const r = this.rooms.get(c), m = r?.lines.findLast(m => !m.sys && !m.own); if (!m || r.told_ === m.id || !this.up || r.invite) return; r.told_ = m.id; r.counts = { n: 0, p: 0 }; this.ask('POST', mxPath('rooms', c, 'receipt', this.d.hush ? 'm.read.private' : 'm.read', m.id), {}).catch(() => {}); }

  // ---- rooms and people
  async join(name) { name = name.trim().replace(/^https:\/\/matrix\.to\/#\//, ''); try { name = decodeURIComponent(name); } catch {} name = name.split('?')[0]; if (/^[^#!@:\s]+$/.test(name)) name = `#${name}:${this.me.split(':').slice(1).join(':')}`; if (MX_ID.test(name)) return this.query(name); if (!MX_ROOM.test(name) || !(name.includes(':') || name[0] === '!')) throw new Error('A room\'s address looks like #room:matrix.org.'); const j = await this.ask('POST', mxPath('join', name), {}), r = await this.came(j.room_id); return r; }
  async came(id) { for (let i = 0; i < 40 && !(this.rooms.has(id) && !this.rooms.get(id).invite); i++) await wait(250); const r = this.room(id); if (!r.ids.size && r.name === id) r.name = 'New room'; return r; }
  async decline(c) { await this.ask('POST', mxPath('rooms', c, 'leave'), {}); this.rooms.delete(c); this.unread.delete(c); tellAll('spaces'); } async part(c) { await this.decline(c); }
  async query(u) { if (!MX_ID.test(u)) throw new Error('A person\'s address looks like @name:matrix.org.'); if (u === this.me) throw new Error('That\'s you.'); const old = [...this.rooms.values()].find(r => r.with === u && !r.invite && !r.gone); if (old) return old; const j = await this.ask('POST', '/_matrix/client/v3/createRoom', { is_direct: true, preset: 'trusted_private_chat', invite: [u] }); this.direct = { ...this.direct, [u]: [...(this.direct[u] || []), j.room_id] }; await this.ask('PUT', mxPath('user', this.me, 'account_data', 'm.direct'), this.direct); return this.came(j.room_id); }
  async make(name, open) { const j = await this.ask('POST', '/_matrix/client/v3/createRoom', { name, preset: open ? 'public_chat' : 'private_chat', visibility: 'private' }); return this.came(j.room_id); }
  async ignore(u, on) { on ? this.ignored.add(u) : this.ignored.delete(u); await this.ask('PUT', mxPath('user', this.me, 'account_data', 'm.ignored_user_list'), { ignored_users: Object.fromEntries([...this.ignored].map(x => [x, {}])) }); tellAll('change', { src: this, c: UI.at?.c }); }
  async browse(words, server) { const j = await this.ask('POST', '/_matrix/client/v3/publicRooms', { limit: 60, filter: words ? { generic_search_term: words } : {} }, server ? { query: { server } } : {}); return (j.chunk || []).map(r => ({ id: r.room_id, to: MX_ROOM.test(r.canonical_alias || '') ? r.canonical_alias : r.room_id, name: oneLine(r.name || r.canonical_alias || r.room_id, 100), n: +r.num_joined_members || 0, topic: oneLine(r.topic, 300), space: r.room_type === 'm.space' })).filter(r => MX_ROOM.test(r.to)); }
  command(line, c) {
    const m = /^(\S+)\s*([\s\S]*)$/.exec(line), a = m[2].trim(), [x, ...rest] = a.split(/\s+/), r = this.rooms.get(c), why = rest.join(' '), who = () => { const u = MX_ID.test(x) ? x : [...r.who].find(([, w]) => w.n.toLowerCase() === x.replace(/^@/, '').toLowerCase())?.[0]; if (!u) throw new Error(`Nobody called ${x} is here.`); return u; }, act = (w, b) => this.ask('POST', mxPath('rooms', c, w), b);
    const go = { join: async () => UI.go(this, (await this.join(x)).id), leave: () => this.part(c), part: () => this.part(c), msg: async () => { const q = await this.query(who()); UI.go(this, q.id); if (why) await this.send(q.id, { text: why }); }, invite: () => act('invite', { user_id: x }), kick: () => act('kick', { user_id: who(), reason: why }), ban: () => act('ban', { user_id: who(), reason: why }), unban: () => act('unban', { user_id: x }), topic: () => this.ask('PUT', mxPath('rooms', c, 'state', 'm.room.topic') + '/', { topic: a }), nick: () => this.ask('PUT', mxPath('profile', this.me, 'displayname'), { displayname: a }) }[m[1].toLowerCase()];
    if (!go) return false; Promise.resolve().then(go).catch(oops); return true;
  }
}
/** A name for the saved copy of a file, so it can be found again. Made ahead of time, since hashing takes a moment. */
const mxRoots = new Map();
async function mxReady(events) { const u = new Set(); for (const e of events || []) { const x = e?.content?.url; if (typeof x === 'string' && MXC.test(x) && !mxRoots.has(x)) u.add(x); } await Promise.all([...u].map(async x => mxRoots.set(x, hex(await sha('matrix:' + x))))); }

/** Every Matrix account, and signing in to one. */
const Mxs = {
  all: [], async load() { for (const d of await Store.load('matrix', [])) this.all.push(new Matrix(d)); for (const m of this.all) m.open(); }, save() { return Store.save('matrix', this.all.map(m => m.d)); },
  /** From "matrix.org", "@me:example.org" or an address to where its server really is. */
  async find(text) {
    let t = text.trim(); if (t[0] === '@') t = t.split(':').slice(1).join(':'); t = t.replace(/\/+$/, ''); const own = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(t); if (/^http:/.test(t) && !own) throw new Error('That server would send your password unencrypted. Use its https address.'); if (!t) throw new Error('Type the server\'s name, such as matrix.org.'); let base = /^https?:/.test(t) ? t : 'https://' + t; try { base = new URL(base).origin; } catch { throw new Error('That isn\'t a server\'s name.'); }
    const get = async u => { const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error(String(r.status)); return r.json(); }; let hs = base; if (!own) try { const w = (await get(base + '/.well-known/matrix/client'))['m.homeserver']?.base_url; if (/^https:\/\//.test(w || '')) hs = w.replace(/\/+$/, ''); } catch {}
    try { const v = await get(hs + '/_matrix/client/versions'); if (!Array.isArray(v.versions)) throw 0; } catch { throw new Error(`No Matrix server answered at ${new URL(hs).host}. Check the name.`); } const f = (await get(hs + '/_matrix/client/v3/login').catch(() => ({}))).flows || []; return { hs, pass: f.some(x => x.type === 'm.login.password'), sso: f.find(x => x.type === 'm.login.sso') || null };
  },
  async enter(hs, how) {
    const r = await fetch(hs + '/_matrix/client/v3/login', { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...how, initial_device_display_name: 'Thistledown' }) }).catch(() => { throw new Error('The server can\'t be reached right now.'); }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.errcode === 'M_FORBIDDEN' ? 'That name or password is wrong.' : j.errcode === 'M_LIMIT_EXCEEDED' ? 'Too many tries. Wait a few minutes.' : oneLine(j.error, 200) || 'The server didn\'t let you in.'); if (!MX_ID.test(j.user_id || '') || typeof j.access_token !== 'string') throw new Error('The server\'s answer made no sense.');
    const old = this.all.find(m => m.me === j.user_id); if (old) { Object.assign(old.d, { hs, token: j.access_token, device: j.device_id }); await this.save(); old.connect(); return old; } const m = new Matrix({ id: b64(rnd(6)).replace(/[^\w]/g, 'x'), hs, user: j.user_id, token: j.access_token, device: j.device_id }); this.all.push(m); await this.save(); m.open(); tellAll('spaces'); return m;
  },
  /** Signs in on the server's own page. It sends you back with a code that works once, and only the address made here is listened to. */
  async browser(hs, idp) {
    const n = b64(rnd(18)), back = Store.core ? `${location.origin}/matrix/${n}` : `${location.origin}${location.pathname}?matrix=${n}`, u = `${hs}/_matrix/client/v3/login/sso/redirect${idp ? '/' + encodeURIComponent(idp) : ''}?redirectUrl=${encodeURIComponent(back)}`; await Store.save('matrix-sso', { n, hs, t: Date.now() });
    if (Store.core) { await Store.post('matrix', { key: n }); await Store.post('open', { url: u }); } else location.href = u;
  },
  async back(n, token) { const w = await Store.load('matrix-sso', null); await Store.save('matrix-sso', null); if (!w || w.n !== n || Date.now() - w.t > 15 * 6e4) throw new Error('That sign-in has run out. Start it again.'); const m = await this.enter(w.hs, { type: 'm.login.token', token }); document.querySelector('dialog.mxsign')?.close(); UI.go(m); return m; },
  async drop(m) { await m.close(); if (m.d.token) await m.ask('POST', '/_matrix/client/v3/logout', {}).catch(() => {}); this.all = this.all.filter(x => x !== m); await this.save(); tellAll('spaces'); },
};
