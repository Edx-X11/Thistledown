/* Bots written in any language. (MIT)
   Another program on this computer asks the Thistledown program, which asks this page. A bot has its own key and sees only
   the spaces it was given. What it says carries its name and whose device it runs on, like every other bot. */
'use strict';
const Apps = {
  all: [], here: {}, sent: new Map(), cmds: new Map(),
  async load() { if (!Store.core) return; this.all = await Store.load('apps', []); this.tell(); hear('core', on => { if (on) this.tell(); else this.saw({}); }); },
  async save() { await Store.save('apps', this.all); this.tell(); },
  tell() { Core.say({ op: 'bot.keys', data: JSON.stringify(Object.fromEntries(this.all.filter(a => a.on).map(a => [a.key, a.id]))) }); },
  /** Which bots are listening. Their commands are only offered while they are. */
  saw(h) { this.here = h; for (const id of this.cmds.keys()) if (!h[id]) this.cmds.delete(id); tellAll('bots'); },
  get address() { return location.origin + '/bot'; }, key: () => hex(rnd(24)),
  spaces(a) { return Spaces.spaces.filter(s => (a.spaces || []).includes(s.id)); },
  offers(s) { return this.all.filter(a => a.on && this.here[a.id] && a.spaces?.includes(s.id)).map(a => ({ name: a.name, cmds: this.cmds.get(a.id) || [] })); },
  chans: s => s.chans.filter(c => c.type !== 'log' && !c.gone),

  async asked({ id, tag, line, data }) { let r; try { const a = this.all.find(a => a.id === tag && a.on); if (!a) throw this.no(401, 'This bot is turned off.'); r = { data: JSON.stringify(await this.do(a, line || '', JSON.parse(data))) }; } catch (e) { r = { error: e.message, port: e.code || 400 }; } Core.say({ op: 'bot.done', id, ...r }); },
  no(code, text) { return Object.assign(new Error(text), { code }); },
  /** At most 8 messages and reactions in 10 seconds, the same as scripts. */
  pace(a) { const n = Date.now(), l = (this.sent.get(a.id) || []).filter(t => n - t < 10000); if (l.length >= 8) throw this.no(429, 'That\'s more than 8 messages in 10 seconds. Wait a moment.'); l.push(n); this.sent.set(a.id, l); },
  where(a, x) {
    const s = this.spaces(a), want = x.space == null ? s : s.filter(y => y.id === x.space || y.name.toLowerCase() === String(x.space).toLowerCase()); if (x.space != null && !want.length) throw this.no(404, 'This bot isn\'t in a space called that.'); const n = String(x.channel ?? '').replace(/^#/, '').toLowerCase(); if (!n) throw this.no(400, 'Say which channel: "channel".');
    for (const y of want) { if (/^t\./.test(x.channel) && y.chan(x.channel)) return [y, x.channel]; const c = this.chans(y).find(c => c.id === x.channel); if (c) return [y, c.id]; } const l = want.flatMap(y => this.chans(y).filter(c => c.name.replace(/^#/, '').toLowerCase() === n).map(c => [y, c.id])); if (l.length > 1) throw this.no(409, 'More than one space has a channel called that. Add "space", or use the channel\'s id.'); if (!l.length) throw this.no(404, 'There\'s no channel called that.'); return l[0];
  },
  async do(a, what, x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw this.no(400, 'The body should be a JSON object.');
    switch (what) {
      case '': return { name: a.name, run_by: Me.p.name, spaces: this.spaces(a).map(s => ({ id: s.id, name: s.name, channels: this.chans(s).map(c => ({ id: c.id, name: c.name.replace(/^#/, ''), type: c.type })) })) };
      case 'send': { if (typeof x.text !== 'string' || !x.text.trim()) throw this.no(400, 'Say something: "text".'); if (x.text.length > 4000) throw this.no(400, 'A message can be up to 4000 letters.'); const [s, c] = this.where(a, x); this.pace(a); const e = await s.send(c, { text: x.text, re: typeof x.reply_to === 'string' && s.byId.has(x.reply_to) ? x.reply_to : null, bot: { name: a.name, ...(a.av ? { av: a.av } : {}) } }); return { id: e.i, space_id: s.id, channel_id: c }; }
      case 'react': { const e = String(x.emoji ?? ''); if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e) || e.length > 16) throw this.no(400, '"emoji" should be one emoji.'); for (const s of this.spaces(a)) { const m = s.byId.get(x.message); if (!m) continue; this.pace(a); const v = s.view(m); if (!v) break; if (!v.reacts.some(r => r.e === e && r.mine)) await s.react(v, e); return { ok: true }; } throw this.no(404, 'There\'s no message with that id.'); }
      case 'commands': { const l = Object.entries(x).slice(0, 30).map(([n, t]) => [n.replace(/^\//, '').toLowerCase(), oneLine(t, 100)]); const bad = l.find(([n]) => !/^[\p{L}\p{N}_-]{1,24}$/u.test(n)); if (bad) throw this.no(400, 'Command names are one word, up to 24 letters.'); if (!this.here[a.id]) throw this.no(409, 'Open /bot/events first. Commands are only offered while the bot is listening.'); this.cmds.set(a.id, l); tellAll('bots'); return { ok: true }; }
      default: throw this.no(404, 'There\'s no /bot/' + what + '. There are /bot, /bot/events, /bot/send, /bot/react and /bot/commands.');
    }
  },
  /** Passes on what people say, but never what another bot says, so two bots can't talk each other into the ground. */
  heard({ src, c, m, fresh }) {
    if (!fresh || m.bot || m.sys || src.kind !== 'space') return; for (const a of this.all) {
      if (!a.on || !this.here[a.id] || !a.spaces?.includes(src.id)) continue; const q = /^\/(\S+)\s*([\s\S]*)$/.exec(m.text), k = q && (this.cmds.get(a.id) || []).some(([n]) => n === q[1].toLowerCase()), ch = src.chan(c);
      Core.say({ op: 'bot.event', tag: a.id, data: JSON.stringify({ type: k ? 'command' : 'message', ...(k ? { command: q[1].toLowerCase(), args: q[2].trim() } : {}), id: m.id, text: m.text, from: m.nick, from_id: m.a, owner: !!m.own, space: src.name, space_id: src.id, channel: (ch?.name || '').replace(/^#/, ''), channel_id: c, mention: m.text.toLowerCase().includes('@' + a.name.toLowerCase()), reply_to: m.re || null, files: (m.files || []).map(f => f.name), time: Math.floor(m.t / 1000) }) });
    }
  },

  // ---- in settings
  page(show) {
    if (!Store.core) return null; const row = a => h('div', { class: 'script' }, h('label', { class: 'switch' }, h('span', {}, h('b', {}, a.name), h('small', {}, !a.on ? 'Off' : this.here[a.id] ? 'Listening' : 'Not running right now')), h('input', { type: 'checkbox', role: 'switch', checked: a.on, onchange: busy(async e => { a.on = e.target.checked; await this.save(); show('bots'); }) })),
      h('div', { class: 'where' }, h('small', {}, 'Works in:'), Spaces.spaces.length ? Spaces.spaces.map(s => h('label', {}, h('input', { type: 'checkbox', checked: (a.spaces || []).includes(s.id), onchange: async e => { a.spaces = e.target.checked ? [...(a.spaces || []), s.id] : (a.spaces || []).filter(i => i !== s.id); await this.save(); tellAll('bots'); } }), s.name)) : h('small', {}, 'make or join a space first')),
      h('div', { class: 'acts left' }, h('button', { type: 'button', onclick: () => this.code(a) }, 'Key and example'), h('button', { type: 'button', onclick: busy(async () => { const [f] = await chooseFile('image/*'); if (f) { a.av = await Files.pic(f, 96, 5000); await this.save(); toast('The bot has a new picture'); } }) }, 'Picture'), h('button', { type: 'button', class: 'risk', onclick: async () => { if (await ask(`Delete ${a.name}?`, 'Its key stops working. Your own program isn\'t touched.', 'Delete', true)) { this.all = this.all.filter(x => x !== a); await this.save(); show('bots'); } } }, 'Delete')));
    return [h('h3', {}, 'Bots in other languages'), h('p', { class: 'quiet' }, 'Write a bot in Python, JavaScript or anything that can open a web address. It runs on this computer, next to Thistledown.'), h('div', { class: 'acts left' }, h('button', { type: 'button', onclick: async () => { const n = oneLine(await prompt1('A new bot', 'Its name', '', 'Make it', { max: 32, hint: 'Loch Bot' }), 32); if (!n) return; const a = { id: hex(rnd(6)), name: n, key: this.key(), on: true, spaces: Spaces.spaces.filter(s => s.can('space')).map(s => s.id) }; this.all.push(a); await this.save(); await show('bots'); this.code(a); } }, 'New bot')), this.all.map(row)];
  },
  async code(a) {
    const L = [['py', 'Python', 'python3 bot.py'], ['js', 'JavaScript', 'node bot.js'], ['sh', 'Shell', 'sh bot.sh']], box = h('pre', { class: 'mono botcode' }), how = h('small', { class: 'quiet' }); let now = ''; const pickL = async ([x, , run]) => { now = (await (await fetch(`starters/bot.${x}`)).text()).replaceAll('ADDRESS', this.address).replaceAll('KEY_HERE', a.key); fill(box, now); fill(how, `Save it as bot.${x} and run: ${run}`); for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.x === x)); tabs.dataset.x = x; };
    const tabs = h('div', { class: 'chips' }, L.map(l => h('button', { type: 'button', data: { x: l[0] }, onclick: () => pickL(l).catch(oops) }, l[1]))), d = dialog(a.name, '', h('p', {}, 'Anyone with this key can speak as the bot, from this computer. Keep it to yourself.'), field('Address', this.box(this.address)), field('Key', this.box(a.key)), tabs, box, how, h('div', { class: 'acts' }, h('button', { type: 'button', class: 'risk', onclick: async () => { if (!await ask('Make a new key?', 'The old one stops working straight away.', 'Make a new key', true)) return; a.key = this.key(); await this.save(); d.close(); this.code(a); } }, 'New key'), link('https://github.com/Edx-X11/Thistledown/wiki/Bots-in-Any-Language', 'Everything it can do'), h('button', { type: 'button', onclick: busy(() => saveFile(new Blob([now]), 'bot.' + tabs.dataset.x)) }, 'Save the file'), h('button', { type: 'button', class: 'main', onclick: () => copyText(now) }, 'Copy the code'))); await pickL(L[0]);
  },
  box(t) { return h('div', { class: 'copybox' }, h('code', { tabindex: '0' }, t), h('button', { type: 'button', onclick: () => copyText(t) }, 'Copy')); },
};
hear('arrived', x => Apps.heard(x));
