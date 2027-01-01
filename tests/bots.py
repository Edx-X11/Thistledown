"""Bots in Python, JavaScript and the shell, for real: the examples people get are run as they are. python3 tests/bots.py [folder for pictures]"""
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); shots = sys.argv[1] if len(sys.argv) > 1 else None; tmp = tempfile.mkdtemp(); exe, fake = tmp + '/thistledown', tmp + '/fake'; bad = []; R = 'ws://127.0.0.1:17780'
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
procs = [subprocess.Popen([fake, '16670', '17780'])]; os.environ['NO_PROXY'] = os.environ['no_proxy'] = '127.0.0.1'
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, repr(e)[:400]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=20):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(.2)
    return False
def call(u, key=None, body=None, method=None, **h):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, None if body is None else json.dumps(body).encode(), {**({'Authorization': 'Bearer ' + key} if key else {}), **h}, method=method), timeout=25) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns']); errs = []
        def person(n):
            q = subprocess.Popen([exe, '--serve', '--folder', f'{tmp}/{n}'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q); c = b.new_context(viewport={'width': 1280, 'height': 820}, color_scheme='dark'); c.add_init_script(f"addEventListener('DOMContentLoaded', () => PatchRelay.RELAYS.splice(0, 99, '{R}'))"); p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{n}: {e}')); p.goto(q.stdout.readline().strip()); p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); return p
        A, B = person('Morag'), person('Callum'); A.evaluate("async () => { const s = await Spaces.create('Highland Crew'); await Spaces.create('Private things'); UI.go(s); }"); S = "Spaces.spaces.find(s => s.name === 'Highland Crew')"; B.evaluate("async u => UI.go(await Spaces.join(Spaces.parse(u).join))", A.evaluate(f'Spaces.invite({S})')); until(lambda: B.evaluate(f"[...{S}.mesh.peers.values()].some(p => p.up)"))
        say = lambda p, t: p.evaluate("async t => { const s = " + S + "; return (await s.send(s.chans.find(c => c.name === 'general').id, { text: t })).i; }", t); texts = lambda p: p.evaluate("(() => { const s = " + S + "; return s.list(s.chans.find(c => c.name === 'general').id).map(m => (m.bot ? '[bot] ' : '') + m.nick + ': ' + m.text); })()")
        # made the way a person would
        A.evaluate("Panels.settings('bots')"); A.get_by_role('button', name='New bot').click(); A.get_by_placeholder('Loch Bot').fill('Nessie'); A.get_by_role('button', name='Make it', exact=True).click(); d = A.locator('dialog', has_text='Anyone with this key').last; expect(d.locator('.botcode')).to_contain_text('urllib', timeout=8000); ok('a new bot comes with code', lambda: 'KEY_HERE' not in d.locator('.botcode').inner_text() and 'ADDRESS"' not in d.locator('.botcode').inner_text())
        if shots: os.makedirs(shots, exist_ok=True); A.wait_for_timeout(300); A.screenshot(path=shots + '/bot-code.png')
        files = {}
        for n, x in (('Python', 'py'), ('JavaScript', 'js'), ('Shell', 'sh')): d.get_by_role('button', name=n, exact=True).click(); A.wait_for_timeout(400); files[x] = tmp + '/bot.' + x; open(files[x], 'w').write(d.locator('.botcode').inner_text())
        d.get_by_role('button', name='Close').click(); A.locator('.script', has_text='Nessie').get_by_label('Private things').uncheck(); A.keyboard.press('Escape'); key, url = A.evaluate('Apps.all[0].key'), A.evaluate('Apps.address')
        ok('it knows where it may be, and only that', lambda: [s['name'] for s in call(url, key)[1]['spaces']] == ['Highland Crew'])
        for x, run in (('py', [sys.executable, '-u']), ('js', ['node'])):
            p = subprocess.Popen([*run, files[x]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True); procs.append(p); ok(f'{x}: B is offered its commands', lambda: until(lambda: B.evaluate(f"{S}.commands().some(c => c.name === 'shout' && c.bot === 'Nessie')")))
            say(B, '/hello'); ok(f'{x}: it answers B', lambda: until(lambda: texts(B)[-1] == '[bot] Nessie: Hello, Callum!')); say(B, '/shout och aye'); ok(f'{x}: with what came after the command', lambda: until(lambda: texts(B)[-1] == '[bot] Nessie: OCH AYE')); i = say(B, 'hi @Nessie'); ok(f'{x}: and reacts to its name', lambda: until(lambda: B.evaluate("i => { const s = " + S + "; return s.view(s.byId.get(i)).reacts.some(r => r.e === '👋'); }", i)))
            p.terminate(); p.wait(); ok(f'{x}: stopped, its commands go', lambda: until(lambda: not B.evaluate(f"{S}.commands().some(c => c.bot === 'Nessie')")))
        if shutil.which('curl'): print('    ', subprocess.run(['sh', files['sh'], 'general', 'The "backup" is done'], capture_output=True, text=True).stdout.strip()); ok('the shell can say something', lambda: until(lambda: texts(B)[-1] == '[bot] Nessie: The "backup" is done'))
        B.evaluate(f"UI.go({S}, {S}.chans.find(c => c.name === 'general').id)"); ok('and B sees whose it is', lambda: expect(B.locator('.msg', has_text='The "backup" is done').last.locator('xpath=ancestor-or-self::article').first).to_be_visible()); ok('in so many words', lambda: expect(B.locator('.msg .badge', has_text='run by Morag').first).to_be_visible())
        if shots: B.wait_for_timeout(300); B.screenshot(path=shots + '/bot-chat.png')
        # no further than it was let
        A.wait_for_timeout(10500); g = {'channel': 'general', 'text': 'x'}
        ok('not into other spaces', lambda: call(url + '/send', key, {**g, 'space': 'Private things'})[0] == 404); ok('not without a key', lambda: call(url + '/send', None, g)[0] == 401); ok('not with a wrong one', lambda: call(url + '/send', 'x' * 48, g)[0] == 401); ok('not from a website', lambda: call(url + '/send', key, g, Origin='https://evil.example')[0] == 403); ok('not with the key to anything else', lambda: urllib.request.Request and subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'POST', '-H', 'Content-Type: application/json', '-H', 'Authorization: Bearer ' + key, '-d', '{"key":"me"}', url.replace('/bot', '/api/load')], capture_output=True, text=True).stdout == '403')
        ok('mistakes are explained', lambda: [call(url + '/send', key, {'channel': 'nowhere', 'text': 'x'}), call(url + '/send', key, {'channel': 'general'}), call(url + '/dance', key, {})] == [(404, {'error': "There's no channel called that."}), (400, {'error': 'Say something: "text".'}), (404, {'error': "There's no /bot/dance. There are /bot, /bot/events, /bot/send, /bot/react and /bot/commands."})])
        ok('a flood is held back', lambda: [call(url + '/send', key, {**g, 'text': f'flood {i}'})[0] for i in range(10)] == [200] * 8 + [429] * 2)
        p = subprocess.Popen([sys.executable, '-u', files['py']], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True); procs.append(p); until(lambda: A.evaluate('!!Apps.here[Apps.all[0].id]')); A.reload(); expect(A.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); ok('it\'s still there after the window was opened again', lambda: until(lambda: A.evaluate('!!Apps.here[Apps.all[0].id]')))
        A.evaluate("Panels.settings('bots')"); A.locator('.script', has_text='Nessie').get_by_role('switch').uncheck(); ok('turned off, it\'s let go', lambda: until(lambda: p.poll() is not None)); ok('and its key does nothing', lambda: call(url, key)[0] == 401)
        if shots: A.wait_for_timeout(300); A.screenshot(path=shots + '/bot-settings.png')
        A.close(); time.sleep(1); ok('with no window, it says so', lambda: call(url, key)[0] in (401, 503)); ok('no errors', lambda: not errs or bool(print(errs)))
finally:
    for p in procs: p.terminate()
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
