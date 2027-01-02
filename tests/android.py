"""The Android app on an emulator, with a pretend IRC network and relay on this computer: python3 tests/android.py app-debug.apk
It looks inside the page through the web viewer's own debugging door, which only test builds have."""
import json, os, re, socket, subprocess, sys, threading, time, urllib.request
import websocket
APK = sys.argv[1]; ID = 'xyz.etworks.thistledown'; here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.makedirs('shots', exist_ok=True); bad = []
def adb(*a, t=120): return subprocess.run(['adb', *a], capture_output=True, timeout=t).stdout.decode(errors='replace')
sh = lambda *a: adb('shell', *a)
def shot(n):
    try: open(f'shots/{n}.png', 'wb').write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True, timeout=60).stdout)
    except subprocess.TimeoutExpired: print('     no picture: the emulator isn\'t answering')
def until(f, s=40):
    end = time.time() + s
    while time.time() < end:
        try:
            if f(): return True
        except Exception as e: until.last = e
        time.sleep(1)
    return False
def safe(f):
    try: return f()
    except Exception: return None
def stuck():
    """What the page's process and the drawing threads are waiting for, when the page doesn't answer."""
    try:
        adb('root', t=20); time.sleep(3); ps = [l.split() for l in adb('shell', 'ps', '-A', '-o', 'PID,NAME,S,WCHAN', t=30).splitlines() if ID in l or 'sandboxed' in l]; print('     processes:', ps, flush=True)
        print('     frozen:', adb('shell', 'for p in ' + ' '.join(p[0] for p in ps) + '; do cat /proc/$p/cgroup | head -1; u=$(stat -c %u /proc/$p); cat /sys/fs/cgroup/uid_$u/pid_$p/cgroup.freeze /sys/fs/cgroup/apps/uid_$u/pid_$p/cgroup.freeze 2>/dev/null; grep State /proc/$p/status; done', t=30).split('\n'), flush=True)
        for p in ps:
            for t in adb('shell', 'debuggerd', '-b', p[0], t=90).split('\n\n'):
                m = re.search(r'"([^"]+)" sysTid', t)
                if m and re.search('CrRendererMain|Gpu|Viz|RenderThread|JavaBridge|Compositor|rks.thistledown|Chrome_ChildIO|Chrome_IOThread|DevTools', m[1]): print('      ', p[1][-40:], m[1], '|', ' < '.join(re.sub(r'^#\d+ pc \w+\s+', '', l.strip()).split(' (BuildId')[0].split('/')[-1][:80] for l in t.splitlines() if l.strip().startswith('#'))[:900], flush=True)
    except Exception as e: print('     no stack:', repr(e)[:200], flush=True)
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, repr(e)[:400]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True)
    if not good: bad.append(name); stuck(); shot('bad-' + re.sub(r'\W+', '-', name)[:50])
class Page:
    """The page inside the app. Connects again by itself when the app was restarted."""
    w = None; n = 0
    def door(s):
        if s.w: return
        m = re.findall(r'@(webview_devtools_remote_\d+)', sh('cat', '/proc/net/unix')); adb('forward', 'tcp:9333', 'localabstract:' + m[-1]); l = json.load(urllib.request.urlopen('http://127.0.0.1:9333/json', timeout=10)); s.w = websocket.create_connection([x for x in l if x['type'] == 'page'][0]['webSocketDebuggerUrl'], timeout=60, suppress_origin=True)
    def js(s, code):
        for again in (1, 0):
            try:
                s.door(); s.n += 1; s.w.send(json.dumps({'id': s.n, 'method': 'Runtime.evaluate', 'params': {'expression': code, 'awaitPromise': True, 'returnByValue': True, 'userGesture': True}}))
                while True:
                    r = json.loads(s.w.recv())
                    if r.get('id') == s.n: break
                if 'exceptionDetails' in r['result']: raise RuntimeError(json.dumps(r['result']['exceptionDetails'])[:500])
                return r['result']['result'].get('value')
            except RuntimeError: raise
            except Exception:
                try: s.w and s.w.close()
                except Exception: pass
                s.w = None
                if not again: raise
class Bot:
    def __init__(s, nick): s.c = socket.create_connection(('127.0.0.1', 16669)); s.got = ''; s.say(f'NICK {nick}', f'USER {nick} 0 * :{nick}', 'JOIN #test'); threading.Thread(target=s.run, daemon=True).start()
    def say(s, *l): s.c.sendall(''.join(x + '\r\n' for x in l).encode())
    def run(s):
        while b := s.c.recv(4096): s.got += b.decode(errors='replace')
notes = lambda: sh('dumpsys', 'notification', '--noredact')
# a new emulator updates Google Play Services soon after it starts, and is very busy until that's done
pid, since, end = '', time.time(), time.time() + 420
while time.time() < end and time.time() - since < 90:
    now = sh('pidof', 'com.google.android.gms.persistent').strip()
    if now != pid: pid, since = now, time.time()
    time.sleep(5)
fake = subprocess.Popen([here + '/build/fake', '16669', '17779']); time.sleep(1)
try:
    for p in ('16669', '17779'): adb('reverse', 'tcp:' + p, 'tcp:' + p)
    print(adb('install', '-r', APK, t=300).strip()); [sh('pm', 'grant', ID, 'android.permission.' + p) for p in ('POST_NOTIFICATIONS', 'RECORD_AUDIO', 'CAMERA')]; adb('logcat', '-c'); sh('am', 'start', '-n', ID + '/.MainActivity')
    P = Page(); js = P.js; R = "Settings.v.relays = ['ws://127.0.0.1:17779']; Settings.save(); Relays.start(Settings.relays);"
    up = lambda: js("!document.getElementById('welcome').hidden")
    if not until(lambda: safe(up), 90): print('     not up yet, so it is opened once more'); sh('am', 'start', '-n', ID + '/.MainActivity')
    started = until(lambda: safe(up), 120)
    if not started and 'awake' not in (safe(lambda: adb('shell', 'echo', 'awake', t=60)) or ''): print('The emulator froze before the app could start', flush=True); os._exit(75)
    ok('it starts', lambda: started); time.sleep(2); shot('welcome'); ok('in the app, with its engine', lambda: js("!!Shell && Store.mobile"))
    js("document.querySelector('#welcome input').value = 'Isla', document.querySelector('#welcome .main').click()"); ok('an account', lambda: until(lambda: js("document.body.dataset.ready === 'yes'"))); js(R); time.sleep(3); shot('home'); ok('the key is in the phone\'s Keystore', lambda: js('Store.info.key') == 'Android Keystore')
    bot = Bot('Callum'); js("Nets.add({ name: 'Test', host: '127.0.0.1', port: 16669, tls: false, nick: 'Isla', join: [{ name: '#test' }] })"); NET = "Nets.all[0]"
    ok('IRC straight from the phone', lambda: until(lambda: js(NET + ".rooms.get('#test')?.in"), 60)); js(f"UI.go({NET}, '#test')"); bot.say('PRIVMSG #test :hello Isla, from the pretend network'); ok('a message', lambda: until(lambda: js("document.getElementById('log').textContent.includes('pretend network')"))); js(NET + ".send('#test', { text: 'hello back' })"); ok('and back', lambda: until(lambda: ':hello back' in bot.got)); time.sleep(1); shot('irc')
    ok('the notice that it stays on', lambda: until(lambda: 'Thistledown is on' in notes())); print('    ', re.findall(r'isForeground=\S+.*', sh('dumpsys', 'activity', 'services', ID))[:2])
    js("Panels.settings('notes')"); time.sleep(1.5); shot('settings'); sh('input', 'keyevent', '4'); ok('Back closes the box', lambda: until(lambda: not js("!!document.querySelector('dialog[open]')"), 10))
    js("saveFile(new Blob(['x'.repeat(2000000)]), 'a test.txt')"); ok('a file lands in Downloads', lambda: until(lambda: '2000000' in sh('ls', '-l', '/sdcard/Download/')))
    print('     microphone:', js("navigator.mediaDevices.getUserMedia({ audio: true }).then(s => { s.getTracks().forEach(t => t.stop()); return 'yes'; }, e => e.name + ' ' + e.message)"))
    js("(async () => { const s = await Spaces.create('Phone space'); UI.go(s); window.inv = Spaces.invite(s); })()"); time.sleep(1); shot('space')
    js("(async () => { const s = Spaces.spaces[0]; await s.call.join(s.chans.find(c => c.type === 'voice').id); })()"); ok('in a call, the notice says so', lambda: until(lambda: 'In a call' in notes(), 20)); print('    ', re.findall(r'foregroundServiceType=\S+|types=\S+', sh('dumpsys', 'activity', 'services', ID))[:2]); time.sleep(1); shot('call'); js("Calls.now?.leave()"); ok('and not after', lambda: until(lambda: 'In a call' not in notes(), 20))

    # a folding phone: closed, half a screen, and opened again, in the middle of a call
    js("window.mark = 'unfolded'; (async () => { const s = Spaces.spaces[0]; await s.call.join(s.chans.find(c => c.type === 'voice').id); })()"); until(lambda: js('!!Calls.now'), 20)
    for size, name in (('1056x1066', 'the small outside screen'), ('1080x2640', 'the tall inside screen'), ('1080x1320', 'half the screen')):
        sh('wm', 'size', size); time.sleep(4); ok(f'folding to {name}: same page, still in the call, nothing cut off', lambda: js("window.mark === 'unfolded' && !!Calls.now && document.documentElement.scrollWidth <= innerWidth")); print('    ', js('innerWidth + " x " + innerHeight')); shot('fold-' + size)
    js("UI.go(Spaces.spaces[0], Spaces.spaces[0].chans[0].id)"); time.sleep(1); ok('the message box is on the screen', lambda: js("(() => { const r = document.getElementById('text').getBoundingClientRect(); return r.height > 20 && r.bottom <= innerHeight + 1; })()")); sh('wm', 'size', 'reset'); js("Calls.now?.leave()"); time.sleep(3)

    # the window goes, and Android throws it away completely
    sh('settings', 'put', 'global', 'always_finish_activities', '1'); js("window.mark = 'still me'"); sh('input', 'keyevent', '3'); time.sleep(60); bot.say('PRIVMSG #test :Isla, are you still there'); ok('a mention arrives with the window gone', lambda: until(lambda: 'are you still there' in notes(), 60)); sh('cmd', 'statusbar', 'expand-notifications'); time.sleep(2); shot('notice'); sh('cmd', 'statusbar', 'collapse')
    n = js("Phone.n"); js("UI.home()"); sh('am', 'start', '-n', ID + '/.MainActivity', '--ei', 'go', str(n)); ok('tapping it opens the channel, on the same page as before', lambda: until(lambda: js("UI.at?.c") == '#test' and js('window.mark') == 'still me', 20)); time.sleep(2); shot('back'); sh('settings', 'put', 'global', 'always_finish_activities', '0')
    sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', "'thistledown:friend/" + js("Me.pub.replace(/^B./, 'BA')") + "/Ewan'"); ok('a link opens in the app', lambda: until(lambda: js("document.querySelector('dialog[open]')?.textContent.includes('Add Ewan?')"), 20)); sh('input', 'keyevent', '4')

    # asleep, as on a table at night
    sh('input', 'keyevent', '3'); sh('dumpsys', 'battery', 'unplug'); sh('dumpsys', 'deviceidle', 'whitelist', '+' + ID); sh('dumpsys', 'deviceidle', 'force-idle'); time.sleep(20); bot.say('PRIVMSG #test :Isla, in the night'); ok('a mention in deep sleep, once it may run without limits', lambda: until(lambda: 'in the night' in notes(), 90)); sh('dumpsys', 'deviceidle', 'unforce'); sh('dumpsys', 'battery', 'reset')
    # a restart of the phone
    adb('root'); time.sleep(4); adb('wait-for-device'); [adb('reverse', 'tcp:' + p, 'tcp:' + p) for p in ('16669', '17779')]; sh('am', 'force-stop', ID); time.sleep(2); sh('am', 'broadcast', '-f', '32', '-a', 'android.intent.action.BOOT_COMPLETED', '-p', ID); ok('on again after a restart, with no window', lambda: until(lambda: bot.got.count('Isla!u@test JOIN #test') >= 2, 90)); bot.say('PRIVMSG #test :Isla, good morning'); ok('and hears people', lambda: until(lambda: 'good morning' in notes(), 60))
    sh('am', 'start', '-n', ID + '/.MainActivity'); ok('everything is still there', lambda: until(lambda: js("Me.p.name") == 'Isla' and js("Spaces.spaces.length") == 1, 60)); time.sleep(2); shot('again')
    js("Shell.send({ op: 'stay', on: false })"); ok('turned off, the notice goes', lambda: until(lambda: 'Thistledown is on' not in notes(), 20))
    log = adb('logcat', '-d'); open('shots/log.txt', 'w').write(log); crash = [l for l in log.splitlines() if ('AndroidRuntime' in l and 'Process: ' + ID in l) or ('chromium' in l and 'Uncaught' in l) or ('Thistledown' in l and ' W ' in l)]; ok('no crashes or complaints', lambda: not crash or print('\n'.join(crash[:12])) or False)
except Exception as e: bad.append('stopped: ' + repr(e)[:600]); shot('stopped')
finally:
    open('shots/log.txt', 'w').write(adb('logcat', '-d')); fake.terminate()
if bad: print(adb('logcat', '-d', '-s', 'chromium', 'Thistledown', 'GoLog', 'AndroidRuntime', 'ActivityManager')[-5000:])
print(f'\n{len(bad)} to fix: ' + ', '.join(bad) if bad else '\nAll good'); sys.exit(bool(bad))
