// Every RBIScript file that ships has to run. node tests/scripts.mjs
import fs from 'node:fs'; import vm from 'node:vm';
const c = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, TextEncoder, TextDecoder, Math, Date, URL, Promise }); c.globalThis = c;
for (const f of ['parser', 'interp']) vm.runInContext(fs.readFileSync(`web/thistle/shared/${f}.js`, 'utf8'), c);
const R = c.RBIS; let bad = 0; const cmds = {}, on = [], out = [], kept = {};
const ok = (n, x, more = '') => { console.log(x ? 'ok  ' : 'BAD ', n, x ? '' : more); if (!x) bad++; };
async function run(file) {
  const errs = []; const I = new R.Interp({ print() {}, error: e => errs.push(`${e.message} line ${e.line}`) }), cmd = a => { cmds[a.pos[0]] = { I, f: R.fnA(a, a.pos.length > 1 && typeof a.pos[1] === 'string' ? 2 : 1), errs }; return null; };
  I.addModule('chat', { command: cmd, on: a => { on.push({ I, f: R.fnA(a, 1), file, errs }); return null; }, toast: () => null, now: Object.assign(() => 1000000n, { live: true }) }, true); I.addModule('bot', { name: () => null, command: cmd, on: a => { on.push({ I, f: R.fnA(a, 1), file, errs }); return null; } }, true);
  I.addModule('server', { status: async () => R.fromJson('{"up":true,"players":7,"max":40}') }, true); I.addModule('weather', { now: async a => 'sunny in ' + a.pos[0] }, true); I.addModule('store', { get: async a => kept[a.pos[0]] ?? a.pos[1], set: async a => { kept[a.pos[0]] = a.pos[1]; return null; } }, true);
  try { await I.run(fs.readFileSync(file, 'utf8')); } catch (e) { errs.push(e.message); } ok(file, !errs.length, errs.join('; ')); return errs;
}
for (const f of fs.readdirSync('web/starters').filter(f => f.endsWith('.rbis'))) await run('web/starters/' + f);
const M = { name: 'Message', props: Object.assign(Object.create(null), { args: m => m.args, text: m => m.args, from: () => 'Morag' }), methods: Object.assign(Object.create(null), { reply: async (m, a) => { out.push(a.pos[0]); return null; }, react: async () => null }) };
const use = async (n, args) => { const k = cmds[n]; out.length = 0; const v = await k.I.fire(k.f, 'web/starters'.length && ['dice', 'forecast', 'poll', 'addquote', 'quote', 'players'].includes(n) ? new R.Host(M, { args }) : args); return [v ?? out[0], k.errs.splice(0).join('; ')]; };
for (const [n, a, re] of [['roll', '2d6', /^🎲 2d6: \*\*\d+\*\* \(\d, \d\)$/], ['roll', '', /^🎲 1d6/], ['flip', '', /Heads|Tails/], ['choose', 'tea, coffee', /tea|coffee/], ['shrug', 'eh', /eh `¯\\_\(ツ\)_\/¯`/], ['weather', 'Oban', /sunny in Oban/], ['dice', '3d4', /Morag rolled/], ['forecast', 'Dresden', /sunny in Dresden/], ['poll', 'Pizza?', /Pizza/], ['addquote', 'och aye', /.*/], ['quote', '', /och aye/], ['players', '', /7 of 40/]]) { const [v, e] = await use(n, a); ok(`/${n} ${a}`, n === 'addquote' ? !e : re.test(v), `${v} ${e}`); }
for (const o of on) { out.length = 0; await o.I.fire(o.f, new R.Host(M, { args: 'hello there' })); ok(o.file + ' answers', out.length === 1 && !o.errs.length, out + o.errs.join()); }
process.exit(bad ? 1 : 0);
