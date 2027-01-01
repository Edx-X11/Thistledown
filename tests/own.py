"""One person, two devices: Thistledown at home keeps IRC connected, and the web version on a phone uses it from there.
python3 tests/own.py"""
import functools, http.server, json, os, re, socket, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = tempfile.mkdtemp(); exe, fake = tmp + '/thistledown', tmp + '/fake'; bad = []
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
R = 'ws://127.0.0.1:17779'; procs = [subprocess.Popen([fake, '16669', '17779'])]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
web = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=here + '/web')); threading.Thread(target=web.serve_forever, daemon=True).start(); url = f'http://127.0.0.1:{web.server_port}/'
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, str(e)[:400]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=30):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(.2)
    return False
class Bot:
    """Somebody else on the network."""
    def __init__(s, nick):
        s.c = socket.create_connection(('127.0.0.1', 16669)); s.got = ''; s.nick = nick; s.say(f'NICK {nick}', f'USER {nick} 0 * :{nick}', 'JOIN #test'); threading.Thread(target=s.run, daemon=True).start()
    def say(s, *l): s.c.sendall(''.join(x + '\r\n' for x in l).encode())
    def run(s):
        while True:
            b = s.c.recv(4096)
            if not b: return
            s.got += b.decode(errors='replace')
NET = "Nets.all.find(n => n.d.name === 'Test')"
texts = lambda p, c='#test': p.evaluate("c => (" + NET + "?.rooms.get(c)?.lines || []).filter(m => !m.sys).map(m => m.nick + ': ' + m.text)", c)
send = lambda p, t, c='#test': p.evaluate("([c, t]) => " + NET + ".send(c, { text: t })", [c, t])
up = lambda p: p.evaluate('!!' + NET + '?.up')
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns']); errs = []
        def page(name, u, script=''):
            c = b.new_context(viewport={'width': 390, 'height': 844} if name != 'home' else {'width': 1200, 'height': 800}, color_scheme='dark'); c.add_init_script(f"addEventListener('DOMContentLoaded', () => {{ PatchRelay.RELAYS.splice(0, 99, '{R}'); Patch.TRACKERS.splice(0, 99); }}); {script}"); p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{name}: {e}')); p.goto(u); return p
        ready = lambda p: expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000)
        q = subprocess.Popen([exe, '--serve', '--folder', tmp + '/home'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q); home_url = q.stdout.readline().strip()
        H = page('home', home_url); H.get_by_placeholder('What should people call you?').fill('Morag'); H.get_by_role('button', name='Start', exact=True).click(); ready(H)
        bot = Bot('Callum'); H.evaluate("Nets.add({ name: 'Test', host: '127.0.0.1', port: 16669, tls: false, nick: 'Morag', join: [{ name: '#test' }] })"); ok('home is on IRC', lambda: until(lambda: H.evaluate(NET + "?.rooms.get('#test')?.in")))
        bot.say('PRIVMSG #test :said before the phone came', 'PRIVMSG Morag :a private hello'); until(lambda: len(texts(H)) == 1 and len(texts(H, 'callum')) == 1)

        # the phone gets the account from a backup, as a person would
        back = H.evaluate("async () => { await Nets.save(); return Backup.make('correct horse battery'); }")
        def phone(name, script='', only=False):
            p = page(name, url, script); p.evaluate("async ([t, only]) => { await Backup.use(t, 'correct horse battery'); if (only) await Store.save('networks', []); }", [back, only]); p.reload(); ready(p); return p
        P = phone('phone'); ok('the phone is on IRC through home', lambda: until(lambda: up(P))); ok('with one connection, not two', lambda: 'Morag_' not in bot.got)
        ok('it catches up on the channel', lambda: until(lambda: texts(P) == ['Callum: said before the phone came'])); ok('and on private chats', lambda: until(lambda: texts(P, 'callum') == ['Callum: a private hello'])); ok('it knows the topic and who is there', lambda: until(lambda: P.evaluate(NET + ".people('#test').length") == 2 and 'testing' in P.evaluate(NET + ".rooms.get('#test').topic")))
        ok('the two devices are connected directly', lambda: until(lambda: P.evaluate('Own.direct(Own.home.id)')))
        bot.say('PRIVMSG #test :live now'); ok('new messages reach both', lambda: until(lambda: texts(P)[-1] == texts(H)[-1] == 'Callum: live now'))
        send(P, 'from the phone'); ok('the phone can talk', lambda: until(lambda: ':from the phone' in bot.got)); ok('home shows it once', lambda: until(lambda: texts(H).count('Morag: from the phone') == 1)); ok('and so does the phone', lambda: until(lambda: texts(P).count('Morag: from the phone') == 1))
        send(H, 'from home'); ok('what home says shows on the phone', lambda: until(lambda: texts(P).count('Morag: from home') == 1)); send(P, 'psst', 'callum'); ok('private messages go both ways', lambda: until(lambda: 'PRIVMSG Morag' not in bot.got and ':psst' in bot.got and texts(H, 'callum')[-1] == texts(P, 'callum')[-1] == 'Morag: psst'))
        P.evaluate(NET + ".join('#other')"); ok('joining on the phone joins at home', lambda: until(lambda: H.evaluate(NET + "?.rooms.get('#other')?.in") and P.evaluate(NET + "?.rooms.get('#other')?.in"))); P.evaluate(NET + ".part('#other')"); ok('leaving too', lambda: until(lambda: not H.evaluate(NET + ".rooms.has('#other')") and not P.evaluate(NET + ".rooms.has('#other')")))
        P.evaluate("async () => { window.found = await " + NET + ".browse(); }"); ok('the channel list works', lambda: P.evaluate('found.length') == 2)
        P.evaluate("UI.go(" + NET + ", '#test')"); P.wait_for_timeout(500); P.screenshot(path='/tmp/own1.png')
        P.evaluate(NET + ".command('nick Morag2', '#test')"); ok('a new nickname counts on both', lambda: until(lambda: H.evaluate(NET + '.nick') == P.evaluate(NET + '.nick') == 'Morag2'))

        # the phone sleeps and comes back
        P.reload(); ready(P); bot.say('PRIVMSG #test :while it reloaded'); ok('back after a reload, with nothing missing or doubled', lambda: until(lambda: up(P) and texts(P) == texts(H) and texts(P)[-1] == 'Callum: while it reloaded')); print('    ', texts(P), texts(H)) if texts(P) != texts(H) else None
        # home loses IRC
        H.evaluate(NET + '.pipe.close()'); ok('the phone notices when home drops off', lambda: until(lambda: not up(P), 12)); ok('and is back when home is', lambda: until(lambda: up(P) and P.evaluate(NET + "?.rooms.get('#test')?.in")))
        bot.say('PRIVMSG #test :after the drop'); ok('still talking', lambda: until(lambda: texts(P).count('Callum: after the drop') == 1))

        # a phone with no networks of its own, on a network that only lets relays through, and a server that doesn't echo
        H.evaluate("() => { IRC_CAPS.splice(IRC_CAPS.indexOf('echo-message'), 1); " + NET + ".connect(); }"); ok('reconnecting while connected works', lambda: until(lambda: H.evaluate(NET + "?.rooms.get('#test')?.in && " + NET + ".up && !" + NET + ".caps.has('echo-message')")))
        S = phone('second', 'delete window.RTCPeerConnection;', True); ok('a device with no networks gets them from home', lambda: until(lambda: up(S))); ok('through a relay only', lambda: not S.evaluate('Own.direct(Own.home.id)')); ok('and catches up', lambda: until(lambda: texts(S)[-1:] == ['Callum: after the drop']))
        bot.say(*[f'PRIVMSG #test :fast {i}' for i in range(40)]); ok('a burst arrives whole and in order', lambda: until(lambda: [t for t in texts(S) if 'fast' in t] == [f'Callum: fast {i}' for i in range(40)])); 
        send(S, 'through the relay'); ok('it can talk as well', lambda: until(lambda: ':through the relay' in bot.got)); ok('and all three show it once', lambda: until(lambda: [texts(x).count('Morag2: through the relay') for x in (H, P, S)] == [1, 1, 1]))
        send(H, 'no echo here'); ok('home\'s words reach both phones once', lambda: until(lambda: [texts(x).count('Morag2: no echo here') for x in (H, P, S)] == [1, 1, 1]))

        # adding one from the phone, and a stranger
        P.evaluate('Panels.net()'); P.wait_for_timeout(300); P.screenshot(path='/tmp/own2.png'); P.locator('dialog details').first.evaluate('e => e.open = true'); P.get_by_label('Name here').fill('Second'); P.get_by_label('Address', exact=True).fill('127.0.0.1'); P.get_by_label('Port').fill('16669'); P.get_by_text('Encrypt with TLS').click(); P.get_by_label('Nickname').fill('Morag3'); P.get_by_role('button', name='Connect', exact=True).click()
        ok('a network added on the phone opens at home', lambda: until(lambda: H.evaluate("Nets.all.some(n => n.d.name === 'Second' && n.up)") and P.evaluate("Nets.all.some(n => n.d.name === 'Second' && n.up)")))
        P.evaluate("Nets.drop(Nets.all.find(n => n.d.name === 'Second'))"); P.wait_for_timeout(1500); H.evaluate('Own.mesh.hello()'); P.wait_for_timeout(1500); ok('taken off the phone, it stays off, and stays at home', lambda: P.evaluate("!Nets.all.some(n => n.d.name === 'Second')") and H.evaluate("Nets.all.some(n => n.d.name === 'Second' && n.up)"))
        X = page('stranger', url); X.get_by_placeholder('What should people call you?').fill('Nosy'); X.get_by_role('button', name='Start', exact=True).click(); ready(X)
        ok('a stranger can\'t get in, even knowing the secret', lambda: X.evaluate("async s => { await Own.stop(); Own.mesh = new Mesh(s, { presence: () => ({ own: 1 }), barred: () => false, event: () => {} }); await Own.mesh.start(); await wait(3000); return [...Own.mesh.people.values()].length; }", H.evaluate('Own.mesh.secret')) is not None and not H.evaluate("k => [...Own.mesh.people.values()].some(w => w.pub === k)", X.evaluate('Me.pub')))
        # the Android app: it can be on IRC by itself, and uses the computer when that's around
        q2 = subprocess.Popen([exe, '--serve', '--folder', tmp + '/android'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q2); a_url = q2.stdout.readline().strip()
        shell = "window.sent = []; window.TDShell = { post: t => sent.push(JSON.parse(t)), state: () => JSON.stringify({ notify: false, stay: true, battery: false }) }; { const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); if (!String(a[0]).endsWith('api/start')) return r; const j = await r.json(); j.info.platform = 'android'; return new Response(JSON.stringify(j), { headers: { 'Content-Type': 'application/json' } }); }; }"
        A = page('android', a_url, shell); expect(A.get_by_placeholder('What should people call you?')).to_be_visible(); A.evaluate("async t => { await Backup.use(t, 'correct horse battery'); }", back); A.reload(); ready(A); ok('the app knows it\'s on a phone', lambda: A.evaluate('Store.mobile && !Own.base'))
        ok('it uses the computer', lambda: until(lambda: up(A) and A.evaluate('!!' + NET + '.via'))); ok('so nobody appears twice', lambda: ':Morag_!' not in bot.got and ':Morag2_!' not in bot.got)
        H.evaluate("Own.stop()"); ok('with the computer gone, it goes on IRC itself', lambda: until(lambda: up(A) and not A.evaluate('!!' + NET + '.via') and A.evaluate(NET + "?.rooms.get('#test')?.in"), 60)); bot.say('PRIVMSG #test :to the phone alone'); ok('and hears people', lambda: until(lambda: texts(A).count('Callum: to the phone alone') == 1))
        H.evaluate("Own.start()"); ok('and goes back to it after', lambda: until(lambda: up(A) and A.evaluate('!!' + NET + '.via'), 60)); ok('with nothing doubled', lambda: until(lambda: texts(A).count('Callum: to the phone alone') == 1)); send(A, 'from android'); ok('still talking', lambda: until(lambda: [texts(x)[-1].split(': ')[1] for x in (H, A)] == ['from android'] * 2))
        A.evaluate("UI.go(" + NET + ", '#test'), UI.pane('people'), Phone.front = false"); bot.say('PRIVMSG #test :Morag2 are you there'); ok('a mention becomes a notice', lambda: until(lambda: any(x['op'] == 'notify' and 'are you there' in x['text'] for x in A.evaluate('sent')))); A.evaluate("UI.home(), Phone.tapped(sent.filter(x => x.op === 'notify').pop().id)"); ok('and a tap on it opens the channel', lambda: A.evaluate("UI.at?.c") == '#test')
        A.evaluate("UI.pane('people'), Panels.settings('notes')"); A.wait_for_timeout(400); A.screenshot(path='/tmp/own4.png'); ok('Back closes the box, then goes back by steps', lambda: A.evaluate("[Phone.back(), !document.querySelector('dialog[open]'), Phone.back(), $('app').dataset.pane, Phone.back(), $('app').dataset.pane, Phone.back()]") == [True, True, True, 'chat', True, 'nav', False])
        A.evaluate("saveFile(new Blob(['x'.repeat(900000)]), 'big.txt')"); ok('files go to the phone in pieces', lambda: until(lambda: [x['end'] for x in A.evaluate("sent.filter(x => x.op === 'save').map(x => ({ end: x.end }))")] == [False, True])); ok('the bars take the theme\'s colour', lambda: A.evaluate("sent.some(x => x.op === 'paint' && /^#[0-9a-f]{6}$/.test(x.c))"))
        H.evaluate("async () => { Settings.set('carry', false); await Own.stop(); }"); ok('turned off at home, the phones are off IRC', lambda: until(lambda: not up(P) and not up(S))); P.evaluate("UI.go(" + NET + ", '#test'), UI.pane('nav')"); P.wait_for_timeout(400); P.screenshot(path='/tmp/own3.png')
        ok('nobody has a chat with themselves', lambda: not any(p.evaluate(NET + ".rooms.has('morag')") for p in (H, P, S))); ok('no errors', lambda: not errs or bool(print(errs)))
finally:
    for p in procs: p.terminate()
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
