"""Two people, two copies of Thistledown, for real: python3 tests/ui.py [folder for pictures]
Everything goes over WebRTC between two browsers. The first half finds people over the local network only, the second
through a relay with the local network off."""
import json, os, shutil, struct, subprocess, sys, tempfile, time, zlib
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); shots = sys.argv[1] if len(sys.argv) > 1 else None
tmp = tempfile.mkdtemp(); exe, fake = tmp + '/thistledown', tmp + '/fake'
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
IRC, RELAY = '16667', '17777'; procs = [subprocess.Popen([fake, IRC, RELAY])]; bad = []
def app(name):
    p = subprocess.Popen([exe, '--serve', '--folder', f'{tmp}/{name}'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(p); return p.stdout.readline().strip()
def png(w, h):
    raw = b''.join(b'\0' + b''.join(bytes((x * 255 // w, 90, y * 255 // h)) for x in range(w)) for y in range(h)); c = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw)) + c(b'IEND', b'')
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, str(e).split('Call log')[0][:500]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True)
    if not good: bad.append(name)
def until(f, s=20):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(.2)
    return False
def shot(p, n):
    if shots: os.makedirs(shots, exist_ok=True); p.wait_for_timeout(350); p.screenshot(path=f'{shots}/{n}.png')
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required'])
        errs = []
        def person(name, url, **k):
            c = b.new_context(permissions=['microphone', 'camera', 'clipboard-read', 'clipboard-write'], color_scheme='dark', **k); p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{name}: {e}')); p.on('console', lambda m: errs.append(f'{name}: {m.text}') if m.type == 'error' and 'ERR_' not in m.text and 'WebSocket' not in m.text else None)
            p.goto(url); return p
        ua, ub = app('a'), app('b'); A = person('A', ua, viewport={'width': 1380, 'height': 860}); B = person('B', ub, viewport={'width': 1380, 'height': 860})
        shot(A, 'welcome')
        for p, n in ((A, 'Morag'), (B, 'Callum')):
            p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000)
            p.evaluate("Settings.v.relays = ['ws://127.0.0.1:9'], Relays.start(Settings.relays)")
        A.evaluate("async () => { Object.assign(Me.p, { bio: 'Hillwalker. Makes **voxel** things.', c1: '#c46b78', c2: '#3b2160', say: 'Building a world' }); Me.since = Date.now() - 2.3 * 365.25 * 864e5; await Me.save(); UI.all(); }")
        A.evaluate('Panels.net()'); A.get_by_role('button', name='EFnet', exact=True).click(); ok('EFnet signs its own certificates, so they\'re allowed', lambda: A.evaluate("[...document.querySelectorAll('dialog label')].find(l => l.textContent.startsWith('Accept a cert')).querySelector('input').checked")); A.get_by_role('button', name='Libera.Chat', exact=True).click(); ok('and nobody else\'s are', lambda: not A.evaluate("[...document.querySelectorAll('dialog label')].find(l => l.textContent.startsWith('Accept a cert')).querySelector('input').checked")); A.get_by_role('button', name='Close').last.click()
        A.get_by_role('button', name='Add a space, friend or network').first.click(); A.get_by_role('button', name='Make a space').last.click(); A.get_by_placeholder('The Krusty Crew').fill('Highland Crew'); A.get_by_role('button', name='Make it').click(); expect(A.locator('.copybox code')).to_be_visible(timeout=15000); inv = A.locator('.copybox code').inner_text(); shot(A, 'invite'); A.keyboard.press('Escape')
        ok('the invite is a link', lambda: inv.startswith('https://edx-x11.github.io/Thistledown/app/#join/'))
        send = lambda p, t: (p.locator('#text').fill(t), p.keyboard.press('Enter')); send(A, 'Written before **anyone** else was here')
        B.evaluate("u => tellAll('link', u)", inv); B.get_by_role('button', name='Join', exact=True).click()
        ok('B catches up with what was said before', lambda: expect(B.locator('.msg b', has_text='anyone')).to_be_visible(timeout=40000))
        direct = lambda p: p.evaluate("[...Spaces.spaces[0].mesh.peers.values()].filter(p => p.up).length")
        ok('connected directly over the local network', lambda: until(lambda: direct(A) == 1 and direct(B) == 1))
        ok('space name and channels came across', lambda: expect(B.locator('#navhead h2')).to_have_text('Highland Crew'))
        send(B, 'Hello @Morag! `code` ||secret|| :fire: https://etworks.xyz')
        ok('A is mentioned', lambda: expect(A.locator('.msg.ping', has_text='Hello')).to_be_visible(timeout=10000)); ok('emoji, spoiler and link', lambda: A.locator('.msg.ping .spoiler').count() == 1 and '🔥' in A.locator('.msg.ping .text').inner_text() and A.locator('.msg.ping a').count() == 1)
        send(B, '<img src=x onerror=alert(1)><script>alert(1)</script>'); ok('HTML stays text', lambda: (expect(A.locator('.msg', has_text='onerror')).to_be_visible(timeout=10000), A.locator('#log img[src=x]').count() == 0)[1])
        m = A.locator('.msg', has_text='Hello'); m.hover(); m.get_by_role('button', name='React', exact=True).click(); A.get_by_role('button', name='up', exact=True).click(); ok('a reaction arrives', lambda: expect(B.locator('.reacts button', has_text='👍')).to_be_visible(timeout=10000))
        m.hover(); m.get_by_role('button', name='Reply').click(); send(A, 'Evening! Did you see the new build?'); ok('a reply arrives with what it answers', lambda: expect(B.locator('.msg .re', has_text='Hello')).to_be_visible(timeout=10000))
        B.locator('#text').focus(); B.keyboard.press('ArrowUp'); B.locator('#text').fill('This was changed'); B.keyboard.press('Enter'); ok('a change arrives', lambda: expect(A.locator('.msg', has_text='This was changed')).to_be_visible(timeout=10000))
        # files
        B.evaluate("UI.attach([new File([Uint8Array.from(atob(%s), c => c.charCodeAt(0))], 'hills.png', { type: 'image/png' })])" % json.dumps(__import__('base64').b64encode(png(640, 400)).decode())); send(B, 'The view from the top')
        ok('a picture arrives and shows', lambda: until(lambda: A.evaluate("[...document.querySelectorAll('.file.image .open img')].some(i => i.naturalWidth === 640)")))
        B.evaluate("() => { const u = new Uint8Array(21e6); for (let i = 0; i < u.length; i += 65536) crypto.getRandomValues(u.subarray(i, i + 65536)); globalThis.big = u; UI.attach([new File([u], 'world.zip')]); }"); send(B, 'And the world file'); get = A.locator('.file', has_text='world.zip').get_by_role('button', name='Get', exact=True); expect(get).to_be_visible(timeout=30000); t = time.time(); get.click()
        ok('a 21 MB file arrives whole', lambda: until(lambda: A.evaluate("async () => { const f = Spaces.spaces[0].list(UI.at.c).flatMap(m => m.files).find(f => f.name === 'world.zip'); return await Files.have(f.root); }"), 60)); print('     took %.1f s' % (time.time() - t))
        want = B.evaluate("async () => hex(await sha(big))"); ok('and every byte is right', lambda: A.evaluate("async () => { const f = Spaces.spaces[0].list(UI.at.c).flatMap(m => m.files).find(f => f.name === 'world.zip'); return hex(await sha(await (await Files.blob(f)).arrayBuffer())); }") == want)
        # emoji and bots
        A.evaluate("async () => { const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d'); g.fillStyle = '#e7a3ad'; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fill(); const f = new File([await new Promise(r => c.toBlob(r))], 'x.png', { type: 'image/png' }); await Spaces.spaces[0].write('emoji', '', { name: 'rosie', pic: await Files.pic(f, 64) }); }"); send(A, 'Our own :rosie:'); ok('a custom emoji shows for B', lambda: expect(B.locator('.msg .emo[alt=":rosie:"]')).to_be_visible(timeout=10000))
        A.evaluate("async () => { const s = { id: 'dice1', on: true, spaces: [Spaces.spaces[0].id], code: await (await fetch('starters/dice.rbis')).text() }; Scripts.all.push(s); await Scripts.restart(s); }"); ok('B is offered the bot', lambda: until(lambda: B.evaluate("Spaces.spaces[0].commands().some(c => c.name === 'dice')"))); send(B, '/dice 2d6'); ok('the bot answers B', lambda: expect(B.locator('.msg', has_text='Callum rolled')).to_be_visible(timeout=10000)); ok('and says whose it is', lambda: expect(B.locator('.msg', has_text='Callum rolled').locator('.badge')).to_contain_text('run by Morag'))
        send(A, '/roll 2d6'); ok('a command of your own', lambda: expect(B.locator('.msg', has_text='2d6:')).to_be_visible(timeout=10000)); send(A, '```rbis\nchat.command("hi") { |a| "Hello" }\n```'); shot(A, 'space')
        B.locator('#people .person', has_text='Morag').first.click(); ok('profile with years and bio', lambda: (expect(B.locator('dialog .badge.y2')).to_have_text('2 years'), expect(B.locator('dialog .bio b')).to_have_text('voxel'))[0]); shot(B, 'profile'); B.keyboard.press('Escape')
        # roles
        ok('a member can\'t change channels', lambda: B.evaluate("async () => { const s = Spaces.spaces[0]; await s.write('chan', 'bad', { name: 'mine', type: 'text' }); return ![...s.chans].some(c => c.name === 'mine'); }")); time.sleep(1); ok('and nobody else is fooled', lambda: A.evaluate("!Spaces.spaces[0].chans.some(c => c.name === 'mine')"))
        ok('somebody else\'s message can\'t be faked', lambda: A.evaluate("async () => { const s = Spaces.spaces[0], e = { ...[...s.events.values()].find(e => e.k === 'msg' && e.a !== Me.pub) }; e.b = JSON.stringify({ text: 'forged' }); e.i = hex(await sha(s.words(e))).slice(0, 32); return !(await s.check(e)); }"))
        # voice and video
        A.locator('.chan', has_text='Lounge').click(); B.locator('.chan', has_text='Lounge').click(); inv_ = "(w) => { const c = Calls.now; if (!c) return false; return c.peers.some(id => { const s = c.stream(id, w); return s && s.getTracks().length > 0; }); }"
        ok('both hear each other', lambda: until(lambda: A.evaluate(inv_, 'mic') and B.evaluate(inv_, 'mic')))
        heard = "async () => { const p = [...Spaces.spaces[0].mesh.peers.values()][0], get = async () => { let n = 0; (await p.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === KIND) n += KIND === 'audio' ? r.packetsReceived : r.framesDecoded; }); return n; }, a = await get(); await wait(1500); return await get() - a; }"
        ok('sound is really flowing', lambda: B.evaluate(heard.replace('KIND', "'audio'")) > 20)
        A.locator('#stage').get_by_role('button', name='Turn the camera on').click(); B.locator('#stage').get_by_role('button', name='Turn the camera on').click(); ok('video is really flowing both ways', lambda: until(lambda: A.evaluate(inv_, 'cam') and B.evaluate(inv_, 'cam')) and until(lambda: A.evaluate(heard.replace('KIND', "'video'")) > 10 and B.evaluate(heard.replace('KIND', "'video'")) > 10, 15))
        ok('and on the screen', lambda: until(lambda: B.evaluate("[...document.querySelectorAll('.tile video')].filter(v => v.videoWidth > 0 && !v.paused).length") == 2)); shot(A, 'call')
        A.evaluate("() => { navigator.mediaDevices.getDisplayMedia = async () => { const c = Object.assign(document.createElement('canvas'), { width: 800, height: 450 }), g = c.getContext('2d'); let i = 0; setInterval(() => { g.fillStyle = '#331a26'; g.fillRect(0, 0, 800, 450); g.fillStyle = '#e7a3ad'; g.font = '40px sans-serif'; g.fillText('A shared screen ' + i++, 60, 220); }, 60); return c.captureStream(20); }; }"); A.locator('#stage').get_by_role('button', name='Share your screen').click(); A.get_by_role('menuitem', name='1080p').click(); W = B.locator('#stage').get_by_role('button', name='Watch', exact=True); ok('B is asked first', lambda: expect(W).to_be_visible(timeout=10000)); ok('and nothing is sent until then', lambda: not A.evaluate("[...Calls.now.space.mesh.peers.values()].some(p => p.pc.getSenders().some(s => s.track && Calls.now.mine.screen.getTracks().includes(s.track)))")); ok('A sees that nobody watches', lambda: expect(A.locator('.tile.wide footer')).to_contain_text('Nobody is watching yet')); shot(B, 'offer'); W.click(); ok('a shared screen arrives', lambda: until(lambda: B.evaluate("[...document.querySelectorAll('.tile.wide video')].some(v => v.videoWidth >= 400)"))); shot(B, 'screen'); ok('A sees somebody watching', lambda: expect(A.locator('.tile.wide footer')).to_contain_text('1 watching')); B.locator('.tile.wide').get_by_role('button', name='Stop watching').click(); ok('B stops, and the sending stops', lambda: until(lambda: not A.evaluate("[...Calls.now.space.mesh.peers.values()].some(p => p.pc.getSenders().some(s => s.track && Calls.now.mine.screen.getTracks().includes(s.track)))"))); W.click(); ok('and can start again', lambda: until(lambda: B.evaluate("[...document.querySelectorAll('.tile.wide video')].some(v => v.videoWidth >= 400)"))); B.evaluate("() => { const s = Calls.now.state; window.st = s; Calls.now.state = function () { const { pick, ...o } = s.call(this); return o; }; Calls.now.look(Calls.now.peers[0], false); Calls.now.space.mesh.hello(); }"); ok('an older version still gets it', lambda: until(lambda: A.evaluate("Calls.now.sees(Calls.now.peers[0]) && !Calls.now.viewers.size"))); B.evaluate('delete Calls.now.state')
        B.locator('#stage').get_by_role('button', name='Mute', exact=True).click(); ok('A sees that B is muted', lambda: until(lambda: A.evaluate("Calls.now.peers.some(id => Calls.now.space.mesh.people.get(id).state.voice.mute)")))
        B.locator('#stage').get_by_role('button', name='Leave the call').click(); ok('B leaving is noticed', lambda: until(lambda: A.evaluate("Calls.now.peers.length") == 0)); A.locator('#stage').get_by_role('button', name='Leave the call').click()
        # a friend, through the relay, with the local network off
        for p in (A, B): p.evaluate("u => { Settings.v.lan = false; Settings.v.relays = [u]; Settings.save(); Core.tag = () => {}; Relays.start([u]); }", f'ws://127.0.0.1:{RELAY}')
        code = B.evaluate('Spaces.friendCode()'); A.evaluate("u => tellAll('link', u)", code); A.get_by_role('button', name='Add friend').click(); ok('B gets a friend request through the relay', lambda: until(lambda: B.evaluate('Spaces.asks.size') == 1, 40))
        B.evaluate('UI.home()'); shot(B, 'request'); B.get_by_role('button', name='Accept').click(); ok('they\'re friends', lambda: until(lambda: A.evaluate("Spaces.dms[0].d.state") == 'friends' and B.evaluate("Spaces.dms[0].d.state") == 'friends', 40))
        send(A, 'Just between us'); ok('a private message', lambda: expect(B.locator('.msg', has_text='Just between us')).to_be_visible(timeout=20000)); ok('directly, introduced by the relay', lambda: until(lambda: A.evaluate("[...Spaces.dms[0].mesh.peers.values()].some(p => p.up)"), 40))
        A.locator('#head').get_by_role('button', name='Call', exact=True).click(); ok('B\'s app rings', lambda: expect(B.get_by_role('button', name='Answer')).to_be_visible(timeout=10000)); shot(B, 'ringing'); B.get_by_role('button', name='Answer').click(); ok('the call connects', lambda: until(lambda: A.evaluate(inv_, 'mic') and B.evaluate(inv_, 'mic'))); B.evaluate('Calls.now.leave()'); A.evaluate('Calls.now.leave()')
        # no direct connection possible at all: text still goes through the relay
        for p in (A, B): p.evaluate("() => { const s = Spaces.dms[0].mesh; s.reach = () => {}; s.signal = async () => {}; for (const i of [...s.peers.keys()]) s.drop(i); for (const w of s.people.values()) w.near = 0; }")
        send(B, 'The long way round'); ok('text still arrives when no direct connection is possible', lambda: expect(A.locator('.msg', has_text='The long way round')).to_be_visible(timeout=20000))
        # IRC
        for p in (A, B):
            p.evaluate("async port => { await Nets.add({ name: 'Testnet', host: '127.0.0.1', port, tls: false, nick: Me.p.name, join: [{ name: '#test' }], auto: true, sasl: '', ws: '' }); }", int(IRC)); ok('connects to IRC', lambda: until(lambda: p.evaluate("Nets.all[0].up && Nets.all[0].chan('#test').in")))
            p.evaluate("UI.go(Nets.all[0], '#test')")
        send(A, 'Hello from \x02IRC\x02, Callum'); ok('a line arrives and mentions B', lambda: expect(B.locator('.msg.ping', has_text='Hello from')).to_be_visible(timeout=10000)); ok('bold is bold', lambda: B.locator('.msg.ping span[style*="font-weight"]').inner_text() == 'IRC'); ok('A sees it once', lambda: expect(A.locator('.msg', has_text='Hello from')).to_have_count(1))
        send(B, '/me waves'); ok('/me', lambda: expect(A.locator('.msg.act', has_text='waves')).to_be_visible(timeout=10000)); send(B, '/nick Cal'); ok('a new name', lambda: expect(A.locator('.sys', has_text='Callum is now Cal')).to_be_visible(timeout=10000)); ok('the people list follows', lambda: expect(A.locator('.person', has_text='Cal')).to_be_visible())
        send(B, 'x\r\nQUIT'); time.sleep(.5); ok('a pasted line break can\'t become a command', lambda: B.evaluate('Nets.all[0].up')); ok('channel list', lambda: A.evaluate("async () => (await Nets.all[0].browse()).length") == 2); send(B, '/msg Morag psst'); ok('a private IRC message', lambda: until(lambda: A.evaluate("Nets.all[0].chans.some(c => c.type === 'dm' && c.lines.some(m => m.text === 'psst'))"))); A.evaluate("UI.go(Nets.all[0], '#test')"); shot(A, 'irc')
        # roles end in a ban
        A.evaluate("async () => { const s = Spaces.spaces[0]; await s.write('ban', '', { who: [...s.profiles.keys()].find(p => p !== Me.pub), on: true }); UI.go(s); }"); B.evaluate("async () => { const s = Spaces.spaces[0]; await s.write('msg', s.chans[0].id, { text: 'still here?' }); }"); time.sleep(2); ok('a removed person is ignored', lambda: A.evaluate("!Spaces.spaces[0].chans.some(c => Spaces.spaces[0].list(c.id).some(m => m.text === 'still here?'))"))
        # settings, moods, phone
        A.keyboard.press('Escape'); A.get_by_role('button', name='Settings', exact=True).click(); ok('the bio is there to change', lambda: 'Hillwalker' in A.locator('.youform textarea').input_value()); ok('nothing half-drawn', lambda: not any(w in A.locator('body').inner_text() for w in ('undefined', 'falsefalse', '[object'))); shot(A, 'settings')
        for n in ('Look', 'Voice and video', 'Notifications', 'Scripts and bots', 'Privacy and network', 'Backup', 'About'): A.locator('.settings nav').get_by_role('button', name=n).click(); A.wait_for_timeout(150); ok('settings: ' + n, lambda: A.locator('.settings .body > *').count() > 1)
        A.locator('.settings nav').get_by_role('button', name='Look').click(); A.get_by_role('button', name='Rainy Tower').click(); A.keyboard.press('Escape'); ok('a Thistle mood', lambda: until(lambda: A.evaluate("document.body.classList.contains('scenic') && !document.getElementById('scene').hidden"))); shot(A, 'mood'); A.evaluate("Settings.set('mood', ''), Settings.set('theme', 'dawn')"); shot(A, 'dawn')
        ok('a backup opens again', lambda: A.evaluate("async () => { const t = await Backup.make('correct horse battery'); let wrong = false; try { await Backup.use(t, 'nope nope nope'); } catch { wrong = true; } await Backup.use(t, 'correct horse battery'); return wrong; }"))
        A.evaluate('Store.flush()'); n = A.evaluate('Spaces.spaces[0].events.size'); A.goto(ua); expect(A.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); ok('everything is still there after a restart', lambda: A.evaluate('Spaces.spaces[0].events.size') >= n)
        raw = b''.join(open(os.path.join(d, f), 'rb').read() for d, _, fs in os.walk(tmp + '/a') for f in fs); ok('and nothing on the disk can be read', lambda: b'Highland' not in raw and b'Just between us' not in raw)
        A.set_viewport_size({'width': 390, 'height': 800}); A.evaluate("UI.go(Spaces.spaces[0], Spaces.spaces[0].chans[0].id)"); A.wait_for_timeout(300); ok('nothing sticks out on a phone', lambda: A.evaluate('document.documentElement.scrollWidth') <= 390); shot(A, 'phone'); A.evaluate("UI.pane('nav')"); shot(A, 'phone-nav')
        ok('no errors on either side', lambda: not errs or '\n'.join(errs[:8]) and False); [print('    ', e) for e in errs[:10]]; b.close()
finally:
    for p in procs: p.kill()
    shutil.rmtree(tmp, ignore_errors=True)
print('\nAll good' if not bad else f'\n{len(bad)} to fix: ' + ', '.join(bad)); sys.exit(bool(bad))
