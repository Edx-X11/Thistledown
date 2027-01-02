"""Calls on a bad connection: packets are really dropped, with the firewall. Needs root and iptables. python3 tests/rough.py"""
import os, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); tmp = tempfile.mkdtemp(); exe, fake = tmp + '/thistledown', tmp + '/fake'; bad = []; R = 'ws://127.0.0.1:17781'
def fire(*a): subprocess.run(['iptables', *a], check=True)
def clear(): fire('-F', 'INPUT')
try: clear()
except Exception: print('This one needs root and iptables, so it was skipped.'); sys.exit(0)
def cut(p=None): clear(); fire('-A', 'INPUT', '-p', 'udp', '!', '--dport', '53', *(['-m', 'statistic', '--mode', 'random', '--probability', str(p)] if p else []), '-j', 'DROP')
for o, p in ((exe, './cmd/thistledown'), (fake, './tests/fake')): subprocess.run(['go', 'build', '-o', o, p], cwd=here, check=True)
procs = [subprocess.Popen([fake, '16671', '17781'])]
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, repr(e)[:400]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=20):
    t = time.time()
    while time.time() - t < s:
        if f(): until.took = time.time() - t; return True
        time.sleep(.25)
    until.took = s; return False
HEARS = "async () => { const c = Calls.now; if (!c) return -1; const n = async () => { let x = 0; for (const p of c.space.mesh.peers.values()) if (p.pc.connectionState !== 'closed') (await p.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') x += r.packetsReceived; }); return x; }, a = await n(); await wait(700); return await n() - a; }"
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required']); errs = []
        def person(n):
            q = subprocess.Popen([exe, '--serve', '--folder', f'{tmp}/{n}'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(q); c = b.new_context(permissions=['microphone', 'camera'], viewport={'width': 1200, 'height': 800}); c.add_init_script(f"addEventListener('DOMContentLoaded', () => PatchRelay.RELAYS.splice(0, 99, '{R}'))"); p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{n}: {e}')); p.goto(q.stdout.readline().strip()); p.get_by_placeholder('What should people call you?').fill(n); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); p.evaluate("Settings.v.lan = false"); return p
        A, B = person('Morag'), person('Callum'); A.evaluate("async () => { UI.go(await Spaces.create('Highland Crew')); }"); B.evaluate("async u => UI.go(await Spaces.join(Spaces.parse(u).join))", A.evaluate('Spaces.invite(Spaces.spaces[0])'))
        ok('connected', lambda: until(lambda: B.evaluate("[...Spaces.spaces[0].mesh.peers.values()].some(p => p.up)"))); 
        for p in (A, B): p.evaluate("async () => { const s = Spaces.spaces[0], c = s.chans.find(c => c.type === 'voice').id; UI.go(s, c); await s.call.join(c); await s.call.show('cam'); }")
        both = lambda: A.evaluate(HEARS) > 5 and B.evaluate(HEARS) > 5; ok('both hear each other', lambda: until(both))
        pcs = "[...Spaces.spaces[0].mesh.peers.values()].map(p => p.pc.connectionState + (p.up ? ' up' : '')).join()"
        cut(); time.sleep(8); print('     after 8 s with nothing:', A.evaluate(pcs), '|', B.evaluate(pcs)); clear(); ok('a cut of 8 seconds heals', lambda: until(both, 40)); print(f'     {until.took:.1f} s after it came back')
        cut(); time.sleep(45); print('     after 45 s with nothing:', A.evaluate(pcs), '|', B.evaluate(pcs)); clear(); ok('a cut of 45 seconds heals', lambda: until(both, 90)); print(f'     {until.took:.1f} s after it came back'); ok('with video too', lambda: until(lambda: all(p.evaluate("Calls.now.peers.some(id => Calls.now.stream(id, 'cam')?.getVideoTracks().length)") for p in (A, B))))
        cut(.12); time.sleep(12); ok('with an eighth of everything lost, the sound goes on', lambda: until(both, 20)); clear()
        # a phone leaves the Wi-Fi: the route in use is gone for good, and only a new one works
        ports = lambda p: p.evaluate("async () => { const o = new Set(); for (const p of Spaces.spaces[0].mesh.peers.values()) { const st = await p.pc.getStats(); st.forEach(r => { if (r.type === 'candidate-pair' && r.nominated) for (const i of [r.localCandidateId, r.remoteCandidateId]) { const c = st.get(i); if (c) o.add(c.port); } }); } return [...o]; }")
        ok('both hear each other again', lambda: until(both)); gone = set(ports(A) + ports(B)); clear(); [fire('-A', 'INPUT', '-p', 'udp', '--dport', str(x), '-j', 'DROP') for x in gone]; time.sleep(2); ok('a call moves to a new route', lambda: until(both, 90) and until.took < 10); print(f'     {until.took + 2:.1f} s of silence'); ok('and is well again', lambda: until(lambda: not any(p.evaluate('[...Calls.now.space.mesh.peers.values()].some(p => p.ill)') for p in (A, B)), 6)); clear()
        cut(.2); ok('a bad line is shown as one', lambda: until(lambda: A.evaluate('[...Calls.now.space.mesh.peers.values()].some(p => p.weak)'), 40)); clear(); ok('and a good one again', lambda: until(lambda: not A.evaluate('[...Calls.now.space.mesh.peers.values()].some(p => p.weak)'), 40))
        ok('sound goes first', lambda: A.evaluate("[...Calls.now.space.mesh.peers.values()].every(p => p.pc.getSenders().filter(s => s.track).every(s => s.getParameters().encodings.every(e => e.networkPriority === (s.track.kind === 'audio' ? 'high' : 'low'))))"))
        # a microphone pulled out, and put back
        A.evaluate("() => { window.gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('none', 'NotFoundError'); }; const t = Calls.now.mine.mic.getAudioTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); }"); ok('no microphone left: it says so', lambda: until(lambda: A.evaluate("!Calls.now.mine.mic && document.getElementById('toasts').textContent.includes('went away')")))
        A.evaluate("() => { navigator.mediaDevices.getUserMedia = window.gum; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); }"); ok('plugged in again, B hears A', lambda: until(lambda: A.evaluate('!!Calls.now.mine.mic') and B.evaluate(HEARS) > 5))
        A.evaluate("() => { const t = Calls.now.mine.mic.getAudioTracks()[0]; t.stop(); t.dispatchEvent(new Event('ended')); }"); time.sleep(1.5); ok('with another one there, it just carries on', lambda: until(lambda: B.evaluate(HEARS) > 5))
        ok('no errors', lambda: not errs or bool(print(errs)))
finally:
    clear(); [p.terminate() for p in procs]
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
