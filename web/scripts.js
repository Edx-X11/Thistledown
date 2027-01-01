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
    I.addModule('store', { get: async a => { const v = (await Store.load('script.' + s.id, {}))[sArg(a, 0)]; return v == null ? a.pos[1] ?? null : fromJson(v); }, set: async a => { const v = toJson(arg(a, 1)); if (v.length > 1e5) throw fail('StateError', 'One saved value can be up to 100 kB.'); const o = await Store.load('script.' + s.id, {}); o[sArg(a, 0)] = v; await Store.save('script.' + s.id, o); return a.pos[1]; } }, true);
    I.addModule('weather', { now: async a => { const p = await WeatherBot.find(sArg(a, 0)).catch(() => null); if (!p) throw fail('ValueError', `There's no report for "${sArg(a, 0)}".`); return (await WeatherBot.lines([p]))[0]; } }, true);
    running.push(r); return Promise.resolve(I.run(s.code)).catch(e => I.report(e)).then(() => tellAll('bots'));
  }
  function end(id) { for (const r of running) if (r.s.id === id) r.I.stop(); running = running.filter(r => r.s.id !== id); for (let i = own.length; i--;) if (own[i].r.s.id === id) own.splice(i, 1); }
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

/* Moods: Thistle's own, worn by this window. */
const Look = (() => {
  const R = globalThis.RBIS, VARS = ['bg', 'deep', 'panel', 'raised', 'line', 'fog', 'ink', 'bright', 'rose', 'fill', 'onfill']; let fx = 0, out = null;
  const lum = c => { const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }, contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); }, mix = MoodDraw.mix;
  const reach = (want, on, least) => { const to = contrast(on, '#ffffff') > contrast(on, '#000000') ? '#ffffff' : '#000000'; let x = want; for (let i = 0; i < 14 && contrast(x, on) < least; i++) x = mix(x, to, .14); return x; };
  async function read(code) {
    const o = { colors: {}, picture: null, effect: null, bad: null }, word = v => typeof v === 'string' ? v : R.str(v?.name ?? v), live = f => { const g = () => f(); g.live = true; return g; }, now = new Date(), I = new R.Interp({ print() {}, error: e => o.bad ||= e });
    I.addModule('mood', { hour: live(() => BigInt(now.getHours())), minute: live(() => BigInt(now.getMinutes())), month: live(() => BigInt(now.getMonth() + 1)), weekday: live(() => now.toLocaleDateString('en-GB', { weekday: 'long' }).toLowerCase()), night: live(() => now.getHours() < 6 || now.getHours() >= 20), colors: a => { for (const [k, v] of a.named) if (['bar', 'tab', 'text', 'accent', 'field'].includes(R.str(k)) && colour(R.str(v))) o.colors[R.str(k)] = colour(R.str(v)); return null; }, picture: a => { const k = word(R.arg(a, 0)); if (a.named.get('on') || !MoodDraw.KINDS.includes(k)) return null; o.picture = { kind: k }; for (const q of ['sky', 'low', 'land', 'light']) if (colour(a.named.get(q))) o.picture[q] = a.named.get(q); if (a.named.get('seed') != null) o.picture.seed = Number(a.named.get('seed')); return null; }, effect: a => { const k = word(R.arg(a, 0)); o.effect = ['rain', 'snow'].includes(k) ? { kind: k, n: Math.min(1, Number(a.pos[1] ?? .5)) } : null; return null; }, sound: () => null, greeting: () => null, dim: () => null, shortcuts: () => null, weather: () => null }, true);
    const t = setTimeout(() => { o.bad ||= { message: 'This mood took too long.' }; I.stop(); }, 5000); try { await I.run(code); } catch (e) { o.bad ||= e; } clearTimeout(t); I.stop(); return o;
  }
  const dark = () => Settings.v.theme === 'rose' || (Settings.v.theme === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
  async function wear() {
    const r = document.documentElement, s = r.style; s.setProperty('--size', Settings.v.size + 'px'); document.body.classList.toggle('dense', Settings.v.dense); for (const v of VARS) s.removeProperty('--' + v); r.dataset.theme = dark() ? 'rose' : 'dawn'; out = null; const m = Settings.v.mood;
    if (m) { const code = m.startsWith('code:') ? m.slice(5) : await (await fetch(`moods/${m}.rbis`)).text().catch(() => ''); out = await read(code); const c = out.colors, page = c.field || (dark() ? '#160c12' : '#fbf4f5'), night = contrast(page, '#ffffff') > contrast(page, '#000000'), ac = c.accent || '#c46b78', ink = reach(c.text || (night ? '#f1dfe3' : '#3a2430'), page, 8), panel = mix(page, c.tab || ac, c.tab ? .6 : .1), side = c.bar ? mix(c.bar, page, .35) : page;
      r.dataset.theme = night ? 'rose' : 'dawn'; const set = { bg: page, deep: contrast(ink, side) >= 7 ? side : mix(page, '#000000', night ? .3 : .05), panel, raised: mix(panel, ac, .16), line: mix(page, ac, .28), ink, bright: mix(ink, night ? '#ffffff' : '#000000', .5), fog: reach(mix(ink, page, .4), panel, 4.6), rose: reach(ac, panel, 4.6), fill: ac, onfill: contrast(ac, '#000000') > contrast(ac, '#ffffff') ? '#12080c' : '#ffffff' }; for (const [k, v] of Object.entries(set)) s.setProperty('--' + k, v); if (out.bad) toast('That mood has a mistake in it: ' + out.bad.message, null, 9000); }
    document.querySelector('meta[name=theme-color]').content = getComputedStyle(r).getPropertyValue('--deep').trim(); scene();
  }
  function scene() {
    const c = $('scene'), f = $('fx'), p = out?.picture, e = out?.effect; cancelAnimationFrame(fx); document.body.classList.toggle('scenic', !!p); c.hidden = !p; f.hidden = !e || !Settings.v.fx || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (p) { c.width = Math.min(1920, innerWidth * Math.min(2, devicePixelRatio)); c.height = Math.round(c.width * innerHeight / innerWidth); MoodDraw.paint(c.getContext('2d'), c.width, c.height, p.kind, p); } if (f.hidden) return;
    const W = f.width = innerWidth, H = f.height = innerHeight, g = f.getContext('2d'), snow = e.kind === 'snow', d = Array.from({ length: Math.round((snow ? 120 : 180) * e.n) }, () => ({ x: Math.random() * W, y: Math.random() * H, v: .5 + Math.random() })); let last = 0;
    const step = t => { fx = requestAnimationFrame(step); if (document.hidden || t - last < 33) return; const k = Math.min(3, (t - last) / 16); last = t; g.clearRect(0, 0, W, H); g.strokeStyle = g.fillStyle = 'rgb(225 235 255 / .35)'; g.beginPath(); for (const q of d) { q.y += (snow ? 1.1 : 12) * q.v * k; if (q.y > H) { q.y = -20; q.x = Math.random() * W; } g.moveTo(q.x, q.y); snow ? g.arc(q.x, q.y, 1 + q.v, 0, 7) : g.lineTo(q.x + 1.5, q.y - 12 * q.v); } snow ? g.fill() : g.stroke(); }; fx = requestAnimationFrame(step);
  }
  let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(scene, 250); }); matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => wear()); hear('settings', k => ['theme', 'mood', 'size', 'dense', 'fx'].includes(k) && wear());
  return { wear, MOODS: [['', 'E_DX Rose'], ['rainy-tower', 'Rainy Tower'], ['harbour', 'Harbour'], ['glen', 'Glen'], ['neon', 'Neon'], ['study', 'The Study'], ['campfire', 'Campfire'], ['night-drive', 'Night Drive'], ['green-screen', 'Green Screen']] };
})();

/* Notifications. */
const Notes = { show(title, body, go) { if (globalThis.Notification?.permission !== 'granted') return; try { const n = new Notification(title, { body, icon: 'icon.png', silent: true }); n.onclick = () => { window.focus(); go?.(); n.close(); }; } catch {} } };
hear('arrived', ({ src, c, m, fresh }) => { if (!fresh || m.own) return; const seen = document.hasFocus() && UI.at?.src === src && UI.at.c === c, want = Settings.v.notify === 'all' || (Settings.v.notify === 'mentions' && m.ping); if (seen || !want || Me.p.status === 'busy' || src.d?.quiet) return; Beep.msg(); Notes.show(src.dm ? m.nick : `${m.nick} in ${src.chan(c)?.name?.replace(/^#?/, '#')}`, Rich.plain(m.text).slice(0, 200) || (m.files?.length ? 'Sent ' + m.files[0].name : ''), () => UI.go(src, c)); });
