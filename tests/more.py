"""The harder cases: a third person passing on what they've kept, the version with no program behind it, GIFs, nicknames,
voice messages and Thistle's Patch. python3 tests/more.py"""
import base64, functools, http.server, os, shutil, subprocess, sys, tempfile, threading, time, socket, struct
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = tempfile.mkdtemp(); fake = tmp + '/fake'; subprocess.run(['go', 'build', '-o', fake, './tests/fake'], cwd=here, check=True); R = 'ws://127.0.0.1:17778'; proc = subprocess.Popen([fake, '16668', '17778']); bad = []
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
web = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=here + '/web')); threading.Thread(target=web.serve_forever, daemon=True).start(); url = f'http://127.0.0.1:{web.server_port}/'
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, str(e)[:400]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=25):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(.2)
    return False
# a GIF with two frames, 32 by 32
def lzw(c): # clears after every pixel pair, so codes stay 3 bits
    bits = []
    for i in range(1024):
        if i % 2 == 0: bits += [4]
        bits += [c]
    bits += [5]; v = 0
    for i, b in enumerate(bits): v |= b << (3 * i)
    return v.to_bytes((3 * len(bits) + 7) // 8, 'little')
def chunks(b): return b''.join(bytes([len(b[i:i + 255])]) + b[i:i + 255] for i in range(0, len(b), 255)) + b'\0'
def gif():
    f = lambda c: b'\x21\xf9\x04\x04\x0a\x00\x00\x00\x2c\0\0\0\0\x20\0\x20\0\0\x02' + chunks(lzw(c)); return b'GIF89a\x20\0\x20\0\x80\0\0\xe7\xa3\xad\x16\x0c\x12\x21\xff\x0bNETSCAPE2.0\x03\x01\0\0\0' + f(0) + f(1) + b'\x3b'
G = base64.b64encode(gif()).decode()
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns']); errs = []; ctx = {}
        def person(n, first=True):
            c = ctx.get(n) or b.new_context(permissions=['microphone', 'camera']); ctx[n] = c; c.add_init_script(f"addEventListener('DOMContentLoaded', () => {{ PatchRelay.RELAYS.splice(0, 99, '{R}'); Patch.TRACKERS.splice(0, 99); }})"); p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{n}: {e}')); p.goto(url)
            if first: p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click()
            expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); return p
        A, B = person('Morag'), person('Callum'); ok('works as a plain web page', lambda: A.evaluate('!Store.core'))
        # opening an invite as a link, on a phone, with no account yet
        A.evaluate("async () => { const s = await Spaces.create('The Krusty Crew'); UI.go(s); }"); link_ = A.evaluate('Spaces.invite(Spaces.spaces[0])'); ok('an invite is an ordinary link', lambda: link_.startswith('https://edx-x11.github.io/Thistledown/app/#join/'))
        pc = b.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark'); P = pc.new_page(); P.on('pageerror', lambda e: errs.append(f'phone: {e}')); P.goto(url + '#' + link_.split('#')[1]); ok('it says what you\'re invited to', lambda: expect(P.get_by_role('heading', name='You\'re invited to The Krusty Crew')).to_be_visible(timeout=10000)); P.screenshot(path='/tmp/p1.png')
        P.get_by_placeholder('What should people call you?').fill('Ewan'); P.get_by_role('button', name='Start', exact=True).click(); P.evaluate("u => { Settings.v.relays = [u]; Settings.save(); Relays.start([u]); }", R); P.get_by_role('button', name='Join', exact=True).click()
        ok('and lands in general', lambda: expect(P.locator('#head h1')).to_contain_text('general', timeout=20000)); ok('with the one who sent it', lambda: until(lambda: A.evaluate("[...Spaces.spaces[0].mesh.peers.values()].some(p => p.up)"))); P.screenshot(path='/tmp/p2.png'); pc.close()
        q = b.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark'); P = q.new_page(); P.goto(url); P.get_by_placeholder('What should people call you?').fill('Isla'); P.get_by_role('button', name='Start', exact=True).click(); ok('a new person on a phone sees where to begin', lambda: expect(P.get_by_role('button', name='Add a space, friend or network').last).to_be_visible()); P.wait_for_timeout(400); P.screenshot(path='/tmp/p3.png')
        P.evaluate("u => { Settings.v.relays = [u]; Settings.save(); Relays.start([u]); }", R); P.evaluate("Panels.settings('private')"); ok('settings say how many relays answer', lambda: expect(P.locator('.relays')).to_have_text('Connected to 1 of 1', timeout=8000)); P.screenshot(path='/tmp/p4.png'); P.get_by_role('button', name='Close').last.click()
        P.evaluate('Panels.net()'); ok('the web version says Libera is out of reach before you try', lambda: expect(P.locator('dialog').last).to_contain_text("can't be reached from here")); P.wait_for_timeout(300); P.screenshot(path='/tmp/irc1.png'); ok('and offers what works', lambda: [expect(P.get_by_role('button', name=n)).to_be_visible() for n in ('Get Thistledown for a computer', "Open Libera's own web chat")] and None)
        P.get_by_role('button', name='Use a server with a WebSocket address').click(); P.get_by_label('Name here').fill('Mine'); P.get_by_role('button', name='Connect', exact=True).click(); ok('a server needs its web address there', lambda: expect(P.locator('.toast').last).to_contain_text('wss://')); P.screenshot(path='/tmp/irc2.png'); P.get_by_role('button', name='Close').last.click()
        P.evaluate("async () => { const x = await Nets.add({ name: 'Libera.Chat', host: 'irc.libera.chat', port: 6697, tls: true, nick: 'Isla', auto: true, join: [{ name: '#libera' }] }); UI.go(x, '*'); UI.pane('nav'); }"); P.get_by_role('button', name='Why, and what works').click(); ok('a network added before explains itself', lambda: expect(P.get_by_role('button', name='Remove Libera.Chat')).to_be_visible()); P.get_by_role('button', name='Remove Libera.Chat').click(); ok('and can go', lambda: until(lambda: P.evaluate('Nets.all.length') == 0)); q.close()
        # a pretend network: two address servers that see the same door, or a different one each
        def stun(shift):
            k = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); k.bind(('127.0.0.1', 0))
            def run():
                while True:
                    d, at = k.recvfrom(2048); x = struct.pack('>BBH4s', 0, 1, ((at[1] + shift) % 65536) ^ 0x2112, bytes(i ^ j for i, j in zip(bytes([203, 0, 113, 5]), b'\x21\x12\xa4\x42')))
                    k.sendto(struct.pack('>HH', 0x0101, 12) + d[4:20] + struct.pack('>HH', 0x0020, 8) + x, at)
            threading.Thread(target=run, daemon=True).start(); return f'stun:127.0.0.1:{k.getsockname()[1]}'
        s0, s1, s2 = stun(0), stun(0), stun(7)
        for n, l, w in (('a good network', [s0, s1], 'open'), ('a strict network', [s0, s2], 'strict'), ('a network that blocks', ['stun:127.0.0.1:9'], 'blocked')): ok(f'the test tells {n}', lambda: A.evaluate("async u => (await Mesh.test([{ urls: u }])).kind", l) == w)
        A.evaluate("u => { window.ice0 = Settings.ice; Settings.ice = () => [{ urls: u }]; Panels.settings('private'); }", [s0, s1]); A.get_by_role('button', name='Test this network').click(); ok('and the button says so', lambda: expect(A.get_by_text('This network is good for direct connections.')).to_be_visible(timeout=12000)); A.get_by_role('button', name='Test this network').scroll_into_view_if_needed(); A.screenshot(path='/tmp/nettest.png'); A.evaluate("() => { Settings.ice = window.ice0; }"); A.get_by_role('button', name='Close').last.click()
        ok('a relay taken off the list while connecting is let go', lambda: A.evaluate('''async r => { const was = Settings.relays; Relays.start([...was, r + '/slow']); Relays.start(was); await wait(1500); return Relays.up === was.length; }''', R))
        A.evaluate("Spaces.leave ? Spaces.leave(Spaces.spaces[0]) : 0")
        A.evaluate("async () => { const s = await Spaces.create('Three of us'); UI.go(s); }"); inv = A.evaluate('Spaces.invite(Spaces.spaces[0])'); join = "async u => { UI.go(await Spaces.join(Spaces.parse(u).join)); }"; B.evaluate(join, inv); say = lambda p, t: p.evaluate("t => Spaces.spaces[0].send(Spaces.spaces[0].chans[0].id, { text: t })", t); has = lambda p, t: p.evaluate("t => Spaces.spaces[0].chans.some(c => Spaces.spaces[0].list(c.id).some(m => m.text === t))", t)
        ok('A and B connect', lambda: until(lambda: A.evaluate("[...Spaces.spaces[0].mesh.peers.values()].some(p => p.up)")))
        for i in range(30): say(A, f'line {i}')
        A.evaluate("async g => { const s = Spaces.spaces[0], u = Uint8Array.from(atob(g), c => c.charCodeAt(0)), f = new File([u], 'wave.gif', { type: 'image/gif' }); Me.p.av = await Files.pic(f, 128); await Me.save(); s.d.nick = 'Mo'; await s.introduce(); await s.send(s.chans[0].id, { text: 'with a file', files: [{ ...await Files.add(f), ...await Files.look(f) }] }); await s.write('emoji', '', { name: 'wiggle', pic: await Files.pic(f, 64, 6000) }); }", G)
        ok('B has it all', lambda: until(lambda: has(B, 'line 29') and has(B, 'with a file'))); ok('the GIF moves over too', lambda: until(lambda: B.evaluate("async () => { const f = Spaces.spaces[0].list(Spaces.spaces[0].chans[0].id).flatMap(m => m.files)[0]; return f && await Files.have(f.root); }")))
        ok('nickname in this space only', lambda: until(lambda: B.evaluate("(() => { const s = Spaces.spaces[0], p = s.people().find(p => !p.me); return p.name === 'Mo' && s.profile(p.pub).name === 'Morag'; })()"))); ok('a GIF for a profile picture moves', lambda: until(lambda: B.evaluate("[...document.querySelectorAll('#people img.face')].some(i => i.src.startsWith('blob:'))")))
        A.close(); time.sleep(1); C = person('Isla'); C.evaluate(join, inv); ok('C gets A\'s messages from B while A is away', lambda: until(lambda: has(C, 'line 0') and has(C, 'line 29'))); ok('and A\'s file as well', lambda: until(lambda: C.evaluate("async () => { const f = Spaces.spaces[0].list(Spaces.spaces[0].chans[0].id).flatMap(m => m.files)[0]; return !!f && await Files.have(f.root); }")))
        ok('C can see who the owner is', lambda: C.evaluate("Spaces.spaces[0].level(Spaces.spaces[0].d.owner) === 3 && Spaces.spaces[0].state.name === 'Three of us'")); say(C, 'hello from C'); A = person('Morag', False); ok('A comes back and catches up', lambda: until(lambda: has(A, 'hello from C'))); ok('three people, all joined up', lambda: until(lambda: all(p.evaluate("[...Spaces.spaces[0].mesh.peers.values()].filter(p => p.up).length") == 2 for p in (A, B, C)), 40))
        same = "(() => { const s = Spaces.spaces[0]; return [...s.events.keys()].sort().join().length + ':' + [...s.days.values()].map(d => d.x).join(); })()"; ok('all three have exactly the same list', lambda: until(lambda: len({p.evaluate(same) for p in (A, B, C)}) == 1))
        # three in one call
        for p in (A, B, C): p.evaluate("async () => { const s = Spaces.spaces[0]; await s.call.join(s.chans.find(c => c.type === 'voice').id); await s.call.show('cam'); }")
        ok('a video call with three', lambda: until(lambda: all(p.evaluate("Calls.now.peers.filter(id => Calls.now.stream(id, 'cam') && Calls.now.stream(id, 'mic')).length") == 2 for p in (A, B, C)), 40))
        gets = lambda p: p.evaluate("async () => { const me = Calls.now, a = [...me.space.mesh.peers.values()].find(p => p.pub === me.space.d.owner), n = async () => { let x = 0; (await a.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') x += r.packetsReceived; }); return x; }, s = await n(); await wait(1500); return await n() - s; }"); A.evaluate("(() => { const c = Calls.now, p = [...c.space.mesh.people.values()].find(w => c.space.nameOf(w.pub) === 'Isla'); c.whisper(p.pub); })()"); time.sleep(.5); ok('a whisper reaches one and not the other', lambda: gets(C) > 20 and gets(B) < 5); A.evaluate('Calls.now.whisper(Calls.whisper)'); time.sleep(.5); ok('and then everyone again', lambda: gets(B) > 20)
        for p in (A, B, C): p.evaluate('Calls.now.leave()')
        ok('the camera is off afterwards', lambda: until(lambda: all(p.evaluate("[...Spaces.spaces[0].mesh.peers.values()].every(p => p.pc.getSenders().every(s => !s.track))") for p in (A, B, C))))
        # emoji from one space in another place
        B.evaluate("async () => { const s = await Spaces.create('Elsewhere'); UI.go(s); }"); B.locator('#text').fill('see :wiggle:'); B.keyboard.press('Enter'); ok('an emoji works outside its own space', lambda: expect(B.locator('.msg .emo[alt=":wiggle:"]')).to_be_visible(timeout=8000))
        # voice message
        B.evaluate('UI.go(Spaces.spaces[0])'); B.get_by_role('button', name='Record a voice message').click(); time.sleep(1.5); B.get_by_role('button', name='Stop recording').click(); expect(B.locator('#queue .item')).to_be_visible(); B.keyboard.press('Escape'); B.locator('#composer').get_by_role('button', name='Send').click(); A.evaluate('UI.go(Spaces.spaces[0])'); ok('a voice message arrives and plays', lambda: until(lambda: A.evaluate("[...document.querySelectorAll('.file.audio audio')].some(a => a.readyState > 0)")))
        # Thistle: its own room code, with an identity of its own
        A.evaluate("async () => { const r = await PatchRooms.join('#coding'); UI.go(PatchRooms, r.id); }"); B.evaluate("async () => { const m = new Map(), me = await Patch.Identity.load({ get: async k => m.get(k), set: async (k, v) => m.set(k, v) }); me.nick = 'thistler'; window.T = new Patch.Room('#coding', '', me); window.heard = []; T.addEventListener('message', e => heard.push(e.detail.text)); await T.join(); }")
        ok('people in Thistle turn up in the room', lambda: until(lambda: A.evaluate("PatchRooms.people('#coding').some(p => p.name === 'thistler')"), 30)); B.evaluate("T.say('msg', 'hi from the browser')"); ok('and can be heard', lambda: until(lambda: A.evaluate("PatchRooms.list('#coding').some(m => m.text === 'hi from the browser')"))); A.locator('#text').fill('hi from Thistledown'); A.keyboard.press('Enter'); ok('and hear us', lambda: until(lambda: B.evaluate("heard.includes('hi from Thistledown')")))
        ok('no errors', lambda: not errs or '\n'.join(errs[:6]) and False); [print('    ', e) for e in errs[:8]]; b.close()
finally: proc.kill(); shutil.rmtree(tmp, ignore_errors=True)
print('\nAll good' if not bad else f'\n{len(bad)} to fix: ' + ', '.join(bad)); sys.exit(bool(bad))
