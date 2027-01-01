/* RBIScript in EDX Chat: your own commands, bots for your spaces, and moods. (MIT)
   The language is Thistle's own copy. A script reaches only what's listed here: it can't read files, see your keys or
   use the network, except to ask for the weather. Bots run on your device, and every message says whose bot it is. */
'use strict';
const Scripts = (() => {
  const R = globalThis.RBIS, { Host, fail, arg, sArg, fnA, str, bare, toJson, fromJson } = R; let all = [], running = []; const logs = new Map(), CMD = /^[\p{L}\p{N}_-]{1,24}$/u, own = [];
  const about = code => { const m = { name: '', description: '' }; for (const l of code.split('\n')) { if (!l.trim()) continue; const c = /^\s*\/\/\s*(?:@(\w+)\s+(.*))?/.exec(l); if (!c) break; if (c[1] in m) m[c[1]] = c[2].trim().slice(0, 160); } return m; };
  const log = (s, text, bad) => { const l = logs.get(s.id) || []; l.push({ text: String(text).slice(0, 2000), bad }); if (l.length > 100) l.shift(); logs.set(s.id, l); tellAll('script', s.id); };
  const word = v => typeof v === 'string' ? v : str(v?.name ?? v), live = f => { const g = () => f(); g.live = true; return g; };
  const MESSAGE = { name: 'Message', show: m => `<Message from ${m.m.nick}: ${m.m.text.slice(0, 60)}>`, props: bare({ text: m => m.m.text, from: m => m.m.nick, channel: m => m.src.chan(m.c)?.name || '', space: m => m.src.name, mine: m => !!m.m.own, mention: m => !!m.m.ping, files: m => (m.m.files || []).map(f => f.name), args: m => m.args ?? m.m.text, irc: m => m.src.kind === 'irc' }),
    methods: bare({ reply: async (m, a) => { await m.r.say(m.src, m.c, sArg(a, 0), m.m.id); return null; }, send: async (m, a) => { await m.r.say(m.src, m.c, sArg(a, 0)); return null; }, react: async (m, a) => { m.r.pace(); const v = m.src.kind === 'irc' ? m.m : m.src.view(m.src.byId?.get(m.m.id)); if (v && !v.reacts?.some(x => x.e === sArg(a, 0) && x.mine)) await m.src.react(v, sArg(a, 0)); return null; } }) };
  function begin(s) {
    const r = { s, on: [], bot: null, cmds: new Map(), sent: [], pace() { const n = Date.now(); r.sent = r.sent.filter(t => n - t < 10000); if (r.sent.length >= 8) throw fail('StateError', 'That\'s more than 8 messages in 10 seconds, so the script was held back.'); r.sent.push(n); }, async say(src, c, text, re) { r.pace(); await src.send(c, { text, ...(re && src.kind !== 'patch' ? { re } : {}), ...(r.bot && src.kind === 'space' ? { bot: r.bot } : {}) }); } };
    const I = r.I = new R.Interp({ print: t => log(s, t.replace(/\n$/, '')), error: e => log(s, `${e.kind}: ${e.message}${e.line ? ` (line ${e.line})` : ''}${e.hint ? '\n' + e.hint : ''}`, true) });
    const on = (a, bot) => { const k = word(arg(a, 0)); if (!['message', 'mention', 'join'].includes(k)) throw fail('ValueError', `There's no event called :${k}.`, 'Use :message, :mention or :join.'); r.on.push({ k, f: fnA(a, 1), bot }); return null; }, name = a => { const n = sArg(a, 0).replace(/^\//, '').toLowerCase(); if (!CMD.test(n)) throw fail('ValueError', 'Command names are one word.'); return n; };
    I.addModule('chat', { on: a => on(a, false), command: a => { const n = name(a), help = a.pos.length > 1 && typeof a.pos[1] === 'string' ? a.pos[1] : ''; own.push({ name: n, help: help.slice(0, 100), r, f: fnA(a, help ? 2 : 1) }); return null; }, send: async a => { const v = UI.at; if (!v?.src) throw fail('StateError', 'Open a channel first.'); await r.say(v.src, v.c, sArg(a, 0)); return null; }, notify: a => { Notes.show(sArg(a, 0).slice(0, 100), a.pos.length > 1 ? sArg(a, 1).slice(0, 300) : ''); return null; }, toast: a => { toast(sArg(a, 0).slice(0, 300)); return null; }, me: live(() => Me.p.name), now: live(() => BigInt(Math.floor(Date.now() / 1000))) }, true);
    I.addModule('bot', { name: a => { r.bot = { name: oneLine(sArg(a, 0), 32), ...(s.av ? { av: s.av } : {}) }; return null; }, on: a => on(a, true), command: a => { const n = name(a), help = a.pos.length > 1 && typeof a.pos[1] === 'string' ? a.pos[1] : ''; r.bot ||= { name: about(s.code).name || 'Bot' }; r.cmds.set(n, { help: help.slice(0, 100), f: fnA(a, help ? 2 : 1) }); return null; } }, true);
    const pres = k => a => { const n = { k: word(arg(a, 0)), n: sArg(a, 1), d: a.named.get('details') == null ? '' : str(a.named.get('details')), s: a.named.get('state') == null ? '' : str(a.named.get('state')), t0: a.named.get('since') == null ? Date.now() : Number(a.named.get('since')) * 1000 }, by = { playing: 'play', listening: 'listen', watching: 'watch', building: 'build', streaming: 'stream' }; if (!by[n.k]) throw fail('ValueError', `There's no activity called :${n.k}.`, 'Use :playing, :listening, :watching, :building or :streaming.'); n.k = by[n.k]; Activity.auto.script = { ...n, by: s.id }; Activity.changed(); return null; };
    I.addModule('presence', { set: pres(), clear: () => { if (Activity.auto.script?.by === s.id) { Activity.auto.script = null; Activity.changed(); } return null; } }, true);
    I.addModule('store', { get: async a => { const v = (await Store.load('script.' + s.id, {}))[sArg(a, 0)]; return v == null ? a.pos[1] ?? null : fromJson(v); }, set: async a => { const v = toJson(arg(a, 1)); if (v.length > 1e5) throw fail('StateError', 'One saved value can be up to 100 kB.'); const o = await Store.load('script.' + s.id, {}); o[sArg(a, 0)] = v; await Store.save('script.' + s.id, o); return a.pos[1]; } }, true);
    I.addModule('weather', { now: async a => { const p = await WeatherBot.find(sArg(a, 0)).catch(() => null); if (!p) throw fail('ValueError', `There's no report for "${sArg(a, 0)}".`); return (await WeatherBot.lines([p]))[0]; } }, true);
    running.push(r); return Promise.resolve(I.run(s.code)).catch(e => I.report(e)).then(() => tellAll('bots'));
  }
  function end(id) { for (const r of running) if (r.s.id === id) r.I.stop(); running = running.filter(r => r.s.id !== id); if (Activity.auto.script?.by === id) { Activity.auto.script = null; Activity.changed(); } for (let i = own.length; i--;) if (own[i].r.s.id === id) own.splice(i, 1); }
  const hello = soon(() => { for (const s of Spaces.spaces) s.mesh.hello(); }, 500); hear('bots', hello);
  async function restart(s) { end(s.id); if (s.on) await begin(s); else tellAll('bots'); }
  hear('arrived', async ({ src, c, m, fresh }) => { if (fresh) await heardOne(src, c, m); });
  async function heardOne(src, c, m) {
    if (m.bot || m.kind === 'notice') return; for (const r of running.slice()) { const here = src.kind === 'space' && (r.s.spaces || []).includes(src.id), box = args => new Host(MESSAGE, { src, c, m, r, args }); const q = here && /^\/(\S+)\s*([\s\S]*)$/.exec(m.text), k = q && r.cmds.get(q[1].toLowerCase()); if (k) await r.I.fire(k.f, box(q[2].trim()));
      for (const o of r.on) if (o.bot ? here : !m.own) { if (o.k === 'message' || (o.k === 'mention' && (o.bot ? r.bot && m.text.toLowerCase().includes('@' + r.bot.name.toLowerCase()) : m.ping))) await r.I.fire(o.f, box()); } }
  }
  return {
    async load() { all = await Store.load('scripts', []); const code = await (await fetch('starters/commands.rbis')).text(); await begin({ id: 'builtin', code, on: true, builtin: true }); for (const s of all) if (s.on) await begin(s); }, save: () => Store.save('scripts', all), get all() { return all; }, set all(v) { all = v; }, about, logs, restart, end,
    START: ['dice', 'weather', 'welcome', 'poll', 'quotes', 'away'], check: code => { try { R.parse(code); return null; } catch (e) { return e; } },
    offers: s => running.filter(r => r.bot && r.cmds.size && (r.s.spaces || []).includes(s.id)).map(r => ({ name: r.bot.name, cmds: [...r.cmds].map(([n, c]) => [n, c.help]) })), get commands() { return own; },
    /** Runs one of your own commands. What it gives back is sent as you. */
    async run(name, args) { const k = own.findLast(x => x.name === name); if (!k) return false; const v = await k.r.I.fire(k.f, args); if (v != null && typeof v === 'string' && v && UI.at?.src) await UI.at.src.send(UI.at.c, { text: v }); return true; },
  };
})();

globalThis.Scripts = Scripts;

/* Notifications. */
const Notes = { show(title, body, go) { if (globalThis.Notification?.permission !== 'granted') return; try { const n = new Notification(title, { body, icon: 'icon.png', silent: true }); n.onclick = () => { window.focus(); go?.(); n.close(); }; } catch {} } };
hear('arrived', ({ src, c, m, fresh }) => { if (!fresh || m.own) return; const seen = document.hasFocus() && UI.at?.src === src && UI.at.c === c, want = Settings.v.notify === 'all' || (Settings.v.notify === 'mentions' && m.ping); if (seen || !want || Me.p.status === 'busy' || src.d?.quiet) return; Beep.msg(); Notes.show(src.dm ? m.nick : `${m.nick} in ${src.chan(c)?.name?.replace(/^#?/, '#')}`, Rich.plain(m.text).slice(0, 200) || (m.files?.length ? 'Sent ' + m.files[0].name : ''), () => UI.go(src, c)); });
