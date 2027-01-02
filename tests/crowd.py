"""Eight people in one space and one call, coming and going. python3 tests/crowd.py"""
import os, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = tempfile.mkdtemp(); exe, fake = tmp + '/thistledown', tmp + '/fake'; bad = []; R = 'ws://127.0.0.1:17784'; N = int(sys.argv[1]) if len(sys.argv) > 1 else 8
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
procs = [subprocess.Popen([fake, '16674', '17784'])]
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
            q = subprocess.Popen([exe, '--serve', '--folder', f'{tmp}/{n}'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q); c = b.new_context(permissions=['microphone', 'camera'], viewport={'width': 1200, 'height': 800}); c.add_init_script(f"addEventListener('DOMContentLoaded', () => PatchRelay.RELAYS.splice(0, 99, '{R}')); window.PWNED = () => {{ window.pwned = 1; }};"); p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{n}: {e.message[:200]} {(e.stack or "")[:300]}')); p.goto(q.stdout.readline().strip()); p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); p.evaluate("Settings.v.lan = false"); return p
        PP = [person(n) for n in ['Morag', 'Callum', 'Isla', 'Ewan', 'Ailsa', 'Struan', 'Catriona', 'Hamish', 'Eilidh', 'Rory', 'Fiona', 'Angus'][:N]]; A = PP[0]; A.evaluate("async () => { UI.go(await Spaces.create('Highland Crew')); }"); u = A.evaluate('Spaces.invite(Spaces.spaces[0])'); t = time.time()
        for p in PP[1:]: p.evaluate("async u => UI.go(await Spaces.join(Spaces.parse(u).join))", u)
        UP = "[...Spaces.spaces[0].mesh.peers.values()].filter(p => p.up).length"; ok('everyone is connected to everyone', lambda: until(lambda: all(p.evaluate(UP) == N - 1 for p in PP), 60)); print(f'     {time.time() - t:.1f} s, {[p.evaluate(UP) for p in PP]}'); until(lambda: all(p.evaluate('Spaces.spaces[0].chans.length') == 3 for p in PP))
        for p in PP: p.evaluate("UI.go(Spaces.spaces[0], Spaces.spaces[0].chans[0].id)")
        t = time.time(); [p.evaluate("async n => { const s = Spaces.spaces[0]; for (let i = 0; i < 12; i++) { await s.send(s.chans[0].id, { text: n + ' says ' + i }); await wait(40); } }", str(i)) for i, p in enumerate(PP)]; L = "(() => { const s = Spaces.spaces[0]; return s.list(s.chans[0].id).map(m => m.text).join(); })()"
        ok('everyone has every message once, in the same order', lambda: until(lambda: (lambda l: l[0].count('says') == 12 * N and len(set(l)) == 1)([p.evaluate(L) for p in PP]), 30)); print(f'     {time.time() - t:.1f} s')
        t = time.time()
        for p in PP: p.evaluate("async () => { const s = Spaces.spaces[0], c = s.chans.find(c => c.type === 'voice').id; UI.go(s, c); await s.call.join(c); }")
        HEAR = "async () => { const c = Calls.now; if (!c) return -1; const go = async () => { const a = {}; for (const [id, p] of c.space.mesh.peers) (await p.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') a[id] = (a[id] || 0) + r.packetsReceived; }); return a; }; const x = await go(); await wait(1000); const y = await go(); return Object.keys(y).filter(k => y[k] - (x[k] || 0) > 5).length; }"
        ok('in a call, everyone hears everyone', lambda: until(lambda: all(p.evaluate(HEAR) == N - 1 for p in PP), 60)); print(f'     {time.time() - t:.1f} s, {[p.evaluate(HEAR) for p in PP]}')
        PP[1].evaluate('Calls.now.leave()'); PP[2].close(); ok('two leave, one without a word: the others carry on', lambda: until(lambda: all(p.evaluate(HEAR) == N - 3 and p.evaluate('Calls.now.peers.length') == N - 3 for p in [A] + PP[3:]), 40)); print('     hear and peers:', [(p.evaluate(HEAR), p.evaluate('Calls.now.peers.length')) for p in [A] + PP[3:]]); PP[1].evaluate("async () => { const s = Spaces.spaces[0]; await s.call.join(s.chans.find(c => c.type === 'voice').id); }"); ok('one comes back', lambda: until(lambda: all(p.evaluate(HEAR) == N - 2 for p in [A, PP[1]] + PP[3:]), 40)); print('     hear:', [p.evaluate(HEAR) for p in [A, PP[1]] + PP[3:]]); A.wait_for_timeout(400); A.screenshot(path=tmp + '/crowd.png'); print('     ' + tmp + '/crowd.png')
        # one is removed in the middle of it
        x = PP[3].evaluate('Me.pub'); A.evaluate("x => Spaces.spaces[0].write('ban', '', { who: x, on: true })", x); ok('someone removed is out of the call and the space', lambda: until(lambda: all(p.evaluate('Calls.now?.peers.length') == N - 3 for p in [A, PP[1]] + PP[4:]) and not PP[3].evaluate('!!Calls.now'), 30)); ok('no errors', lambda: not errs or bool(print('\n'.join(sorted(set(errs))[:10]))))
finally: [p.terminate() for p in procs]
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
