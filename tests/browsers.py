"""Two browsers of different kinds talk to each other. python3 tests/browsers.py firefox chromium [folder for pictures]
Needs: python3 -m playwright install firefox webkit"""
import os, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = tempfile.mkdtemp(); ext = '.exe' if os.name == 'nt' else ''; exe, fake = tmp + '/thistledown' + ext, tmp + '/fake' + ext; bad = []; R = 'ws://127.0.0.1:17783'; kinds = (sys.argv[1:3] + ['chromium', 'chromium'])[:2]; pics = sys.argv[3] if len(sys.argv) > 3 else tmp; os.makedirs(pics, exist_ok=True)
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
procs = [subprocess.Popen([fake, '16673', '17783'])]
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, repr(e)[:700]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=20):
    t = time.time()
    while time.time() - t < s:
        if f(): return True
        time.sleep(.25)
    return False
HEARS = "async () => { const c = Calls.now; if (!c) return -1; const n = async () => { let x = 0; for (const p of c.space.mesh.peers.values()) if (p.pc.connectionState !== 'closed') (await p.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') x += r.packetsReceived; }); return x; }, a = await n(); await wait(900); return await n() - a; }"
NAMELESS = "() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')].filter(e => e.offsetParent && !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title || e.textContent.trim() || e.placeholder || e.labels?.length || e.querySelector('img[alt]:not([alt=\"\"])'))).map(e => e.outerHTML.slice(0, 140))"
def launch(pw, k):
    if k == 'firefox': return pw.firefox.launch(firefox_user_prefs={'media.navigator.streams.fake': True, 'media.navigator.permission.disabled': True, 'media.peerconnection.ice.loopback': True, 'media.peerconnection.ice.obfuscate_host_addresses': False, 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0})
    if k == 'webkit': return pw.webkit.launch()
    return pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required'])
try:
    with sync_playwright() as pw:
        errs = []; us = []
        for n, k in zip(('Morag', 'Callum'), kinds):
            q = subprocess.Popen([exe, '--serve', '--folder', f'{tmp}/{n}'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q); b = launch(pw, k); print(f'     {n}: {k} {b.version}'); c = b.new_context(viewport={'width': 1200, 'height': 800}, **({'permissions': ['microphone', 'camera']} if k == 'chromium' else {})); c.add_init_script(f"addEventListener('DOMContentLoaded', () => PatchRelay.RELAYS.splice(0, 99, '{R}'))"); p = c.new_page(); p.on('pageerror', lambda e, n=n: 'Navigated away' in e.message or 'PatchRelay is not' in e.message or errs.append(f'{n}: {e.message[:300]}')); p.on('console', lambda m, n=n: m.type in ('error', 'warning') and print(f'     [{n}] {m.text[:900]}')); p.goto(q.stdout.readline().strip()); p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=20000); p.evaluate("Settings.v.lan = false"); us.append(p)
        A, B = us; rtc = all(p.evaluate('!!window.RTCPeerConnection') for p in us); print('     direct connections possible:', rtc)
        A.evaluate("async () => { UI.go(await Spaces.create('Highland Crew')); }"); B.evaluate("async u => UI.go(await Spaces.join(Spaces.parse(u).join))", A.evaluate('Spaces.invite(Spaces.spaces[0])'))
        ok('they find each other', lambda: until(lambda: all(p.evaluate('Spaces.spaces[0].mesh.people.size') == 1 for p in us), 30)); ok('the channels arrive', lambda: until(lambda: B.evaluate('Spaces.spaces[0].chans.length') == 3, 40))
        if rtc: ok('a direct connection', lambda: until(lambda: all(p.evaluate('[...Spaces.spaces[0].mesh.peers.values()].some(p => p.up)') for p in us), 40))
        for p in us: p.evaluate("UI.go(Spaces.spaces[0], Spaces.spaces[0].chans[0].id)")
        def send(p, t): p.locator('#text').click(); p.keyboard.type(t); p.keyboard.press('Enter')
        send(A, 'Hello **there** :thistle: https://example.com'); ok('a message, with formatting', lambda: expect(B.locator('.msg', has_text='Hello').locator('b', has_text='there')).to_be_visible(timeout=15000)); send(B, 'Aye, hello'); ok('and back', lambda: expect(A.locator('.msg', has_text='Aye, hello')).to_be_visible(timeout=15000))
        m = A.locator('.msg', has_text='Aye, hello'); m.hover(); A.evaluate("() => { const s = Spaces.spaces[0], m = s.list(s.chans[0].id).find(m => m.text === 'Aye, hello'); return s.react(m, '👍'); }"); ok('a reaction', lambda: expect(B.locator('.msg', has_text='Aye, hello').locator('.reacts')).to_contain_text('👍', timeout=10000))
        if rtc:
            A.evaluate("async () => { const c = Object.assign(document.createElement('canvas'), { width: 800, height: 500 }), g = c.getContext('2d'); g.fillStyle = '#b4637a'; g.fillRect(0, 0, 800, 500); for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${i * 7} 60% 60%)`; g.fillRect(Math.random() * 800, Math.random() * 500, 9, 9); } const b = await new Promise(r => c.toBlob(r, 'image/png')), f = new File([b], 'loch.png', { type: 'image/png' }), s = Spaces.spaces[0]; await s.send(s.chans[0].id, { text: 'A picture', files: [{ ...await Files.add(f), ...await Files.look(f) }] }); }"); ok('a picture arrives and shows', lambda: until(lambda: B.evaluate("[...document.querySelectorAll('#log .file img[src^=blob]')].some(i => i.naturalWidth === 800)"), 30))
            for p in us: p.evaluate("async () => { const s = Spaces.spaces[0], c = s.chans.find(c => c.type === 'voice').id; UI.go(s, c); await s.call.join(c); }")
            mic = [p.evaluate('!!Calls.now?.mine.mic') for p in us]; print('     microphones:', mic); ok('a call: each hears the other', lambda: until(lambda: all(p.evaluate(HEARS) > 5 for p, o in zip(us, mic[::-1]) if o), 30))
            for p, y in zip(us, mic): y and p.evaluate("Calls.now.show('cam')")
            ok('with video', lambda: until(lambda: all(p.evaluate("Calls.now.peers.some(id => Calls.now.stream(id, 'cam')?.getVideoTracks().length)") and p.evaluate("[...document.querySelectorAll('video')].some(v => v.videoWidth > 0 && v.currentTime > 0)") for p, o in zip(us, mic[::-1]) if o), 30)); [p.screenshot(path=f'{pics}/{k}-{i}-call.png') for i, (p, k) in enumerate(zip(us, kinds))]
            for p in us: p.evaluate("async () => { await Calls.now?.leave(); UI.go(Spaces.spaces[0], Spaces.spaces[0].chans[0].id); }")
        for i, (p, k) in enumerate(zip(us, kinds)):
            p.wait_for_timeout(500); p.screenshot(path=f'{pics}/{k}-{i}-wide.png'); ok(f'{k}: every button says what it is', lambda: (lambda l: not l or bool(print('    ', l)))(p.evaluate(NAMELESS)))
            for w in (320, 360, 412, 768): p.set_viewport_size({'width': w, 'height': 740}); p.wait_for_timeout(200); ok(f'{k}: nothing sticks out at {w}', lambda: (lambda l: not l or bool(print('    ', l)))(p.evaluate("() => document.documentElement.scrollWidth > innerWidth ? [document.documentElement.scrollWidth] : [...document.querySelectorAll('#chat *, #compose *, #head *')].filter(e => { const r = e.getBoundingClientRect(); return e.offsetParent && r.width && r.left >= 0 && r.left < innerWidth && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'absolute'; }).slice(0, 4).map(e => e.outerHTML.slice(0, 120))"))); w == 360 and p.screenshot(path=f'{pics}/{k}-{i}-phone.png')
            p.evaluate("Panels.settings('you')"); p.wait_for_timeout(300); ok(f'{k}: settings fit a small screen', lambda: p.evaluate("() => { const d = document.querySelector('dialog[open]'), r = d.getBoundingClientRect(); return r.right <= innerWidth + 1 && d.scrollWidth <= d.clientWidth + 1; }")); p.evaluate("document.querySelectorAll('dialog').forEach(d => d.close())")
        if kinds[0] != 'chromium' or True: A.reload(); expect(A.locator('body[data-ready=yes]')).to_be_attached(timeout=20000); ok('everything is still there after a restart', lambda: until(lambda: A.evaluate("[...(Spaces.spaces[0]?.byId.values() || [])].some(m => m.text === 'Aye, hello')")))
        ok('no errors', lambda: not errs or bool(print('\n'.join(sorted(set(errs))[:10]))))
finally: [p.terminate() for p in procs]
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
