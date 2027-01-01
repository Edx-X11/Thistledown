"""A space with 300 people and tens of thousands of messages: it stays quick, and a newcomer gets all of it. python3 tests/big.py"""
import os, random, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = tempfile.mkdtemp(); exe, fake = tmp + '/thistledown', tmp + '/fake'; bad = []; R = 'ws://127.0.0.1:17782'; seed = int(sys.argv[1]) if len(sys.argv) > 1 else random.randrange(1 << 30); print('seed', seed)
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
procs = [subprocess.Popen([fake, '16672', '17782'])]
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, repr(e)[:400]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=20):
    t = time.time()
    while time.time() - t < s:
        if f(): return True
        time.sleep(.25)
    return False
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required']); errs = []
        def person(n):
            q = subprocess.Popen([exe, '--serve', '--folder', f'{tmp}/{n}'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q); c = b.new_context(permissions=['microphone', 'camera'], viewport={'width': 1200, 'height': 800}); c.add_init_script(f"addEventListener('DOMContentLoaded', () => PatchRelay.RELAYS.splice(0, 99, '{R}')); window.PWNED = () => {{ window.pwned = 1; }};"); p = c.new_page(); p.on('pageerror', lambda e: 'PatchRelay is not' in e.message or errs.append(f'{n}: {e.message[:200]}')); p.goto(q.stdout.readline().strip()); p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); p.evaluate("Settings.v.lan = false"); return p
        A, B = person('Morag'), person('Callum'); B.evaluate("async () => { UI.go(await Spaces.create('Highland Crew')); }"); A.evaluate("async u => UI.go(await Spaces.join(Spaces.parse(u).join))", B.evaluate('Spaces.invite(Spaces.spaces[0])'))
        ok('connected', lambda: until(lambda: A.evaluate("[...Spaces.spaces[0].mesh.peers.values()].some(p => p.up)"))); until(lambda: A.evaluate("Spaces.spaces[0].chans.length === 3"))
        N = int(os.environ.get('N', 25000)); P = 300
        t0 = time.time(); made = A.evaluate(r"""async ([N, P]) => { const s = Spaces.spaces[0], chans = s.chans.filter(c => c.type === 'text'), ks = []; for (let i = 0; i < P; i++) { const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); ks.push({ k: k.privateKey, p: b64(await crypto.subtle.exportKey('raw', k.publicKey)) }); }
          const out = [], t0 = Math.floor(Date.now() / 864e5 - 2) * 864e5, step = 864e5 / N, words = 'the harbour lights are on and the boat is late again tonight so we wait by the slipway with tea'.split(' '); let last = ''; const mk = async (k, c, body, w, t) => { const e = { c, k, a: w.p, t: Math.round(t), b: JSON.stringify(body) }, x = s.words(e); e.i = hex(await sha(x)).slice(0, 32); e.s = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, w.k, te.encode(x))); out.push(e); return e; };
          for (const [i, w] of ks.entries()) await mk('profile', '', { name: 'Person ' + i, bio: 'hi', c1: '#123456' }, w, t0);
          for (let i = 0; i < N; i++) { const w = ks[(i * 7919) % P], t = t0 + i * step, c = chans[i % 3 ? 0 : 1].id; if (i % 9 === 8 && last) await mk('react', c, { of: last, e: '👍', on: true }, w, t); else last = (await mk('msg', c, { text: words.slice(i % 7, 4 + i % 15).join(' ') + ' ' + i }, w, t)).i; }
          const a = performance.now(); await s.take(out.slice(0, 2000)); const took = performance.now() - a; for (let i = 2000; i < out.length; i += 2000) await s.take(out.slice(i, i + 2000)); return { check2000: Math.round(took), all: Math.round(performance.now() - a), events: s.events.size }; }""", [N, P]); print('     taking them in, ms:', made); t0 = time.time(); print('     saved:', A.evaluate("async () => { try { await Store.flush(); } catch (e) { return String(e); } return (await Store.log('space.' + Spaces.spaces[0].id)).length; }"), f'{time.time() - t0:.1f} s', A.locator('#toasts').inner_text())
        A.reload(); expect(A.locator('body[data-ready=yes]')).to_be_attached(timeout=90000); print(f'     opening the app: {time.time() - t0:.1f} s'); ok('it opens with all of it', lambda: A.evaluate('Spaces.spaces[0].events.size') > N)
        T = r"""async () => { const s = Spaces.spaces[0], o = {}, t = async (k, f, n = 3) => { let m = 1e9; for (let i = 0; i < n; i++) { const a = performance.now(); await f(); m = Math.min(m, performance.now() - a); } o[k] = +m.toFixed(1); }, c = s.chans[0].id, c2 = s.chans[1].id; UI.go(s, c); await wait(500);
          await t('log', () => UI.log()); await t('people list', () => s.people()); await t('draw people', () => UI.people()); await t('nav', () => UI.nav()); await t('rail', () => UI.rail()); await t('switch', () => { UI.go(s, c2); UI.go(s, c); }); await t('judge', () => s.judge()); await t('count', () => s.count(c)); await t('list 80', () => s.list(c, 80)); await t('pinned', () => s.pinned(c)); await t('threads', () => s.threads); await t('kept', () => s.kept()); await t('farSync', () => { s.waiting.clear(); s.farSync(); }); await t('send', () => s.send(c, { text: 'hello' })); await t('UI.all', () => UI.all()); await t('commands', () => s.commands()); await t('introduce', () => s.introduce()); await t('presence', () => s.presence()); o.mb = Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6); o.dom = document.querySelectorAll('*').length; return o; }"""
        ms = A.evaluate(T); print('     ms each:', ms); ok('nothing on the screen takes long', lambda: not [k for k, v in ms.items() if k not in ('mb', 'dom') and v > 250] or bool(print(ms)))
        t0 = time.time(); ok('the other one gets everything', lambda: until(lambda: B.evaluate('Spaces.spaces[0].events.size') == A.evaluate('Spaces.spaces[0].events.size'), 90)); print(f'     after {time.time() - t0:.0f} s more')
        ok('an event that got lost is noticed', lambda: (B.evaluate("() => { const s = Spaces.spaces[0], e = [...s.events.values()].find(e => e.k === 'msg'), d = s.days.get(Math.floor(e.t / 864e5)); window.lost = e.i; s.events.delete(e.i); d.ids.splice(d.ids.indexOf(e.i), 1); d.x = (d.x ^ parseInt(e.i.slice(0, 8), 16)) >>> 0; }"), A.evaluate('Spaces.spaces[0].compare()'), until(lambda: B.evaluate("Spaces.spaces[0].events.has(lost)"), 20))[2])
        # said, and the window closed in the same moment
        ctx = A.context; url = A.url; A.evaluate("async () => { const s = Spaces.spaces[0]; await s.send(s.chans[0].id, { text: 'Last words' }); location.href = 'about:blank'; }"); time.sleep(1); A.goto(url); expect(A.locator('body[data-ready=yes]')).to_be_attached(timeout=60000); ok('what was said just before closing is kept', lambda: until(lambda: A.evaluate("[...Spaces.spaces[0].byId.values()].some(m => m.text === 'Last words')"), 1)); ok('no errors', lambda: not errs or bool(print(errs)))
finally: [p.terminate() for p in procs]
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
