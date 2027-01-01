import subprocess, os, tempfile, json, time, random
from playwright.sync_api import sync_playwright
t = tempfile.mkdtemp(); subprocess.run(['go','build','-o',t+'/td','./cmd/thistledown'],check=True)
WS = '''web.libera.chat/webirc/websocket/ web.libera.chat/gamja/ webchat.oftc.net/webirc/websocket/ irc.oftc.net/ irc.hackint.org/ hackint.org/ webirc.hackint.org/websocket webirc.hackint.org/ irc.snoonet.org/ webchat.snoonet.org/webirc/websocket/ kiwi.rizon.net/webirc/websocket/ irc.rizon.net/ webchat.dal.net/webirc/websocket/ irc.dal.net/ irc.ergo.chat/ testnet.ergo.chat/webirc irc.unrealircd.org/ testnet.inspircd.org:8097/ tilde.chat/ web.tilde.chat/webirc/websocket/ irc.undernet.org/ irc.pirc.pl/ irc.irc4fun.net/ irc.w3.org/ irc.chatspike.net/ irc.libera.chat/'''.split()
JS = '''async u => { const go = proto => new Promise(r => { const l = []; let w; const t0 = Date.now(), end = x => { try { w.close(); } catch {} r({ x, proto: w?.protocol, ms: Date.now() - t0, l: l.slice(0, 12).map(s => s.slice(0, 150)) }); }; try { w = proto ? new WebSocket(u, [proto]) : new WebSocket(u); } catch (e) { return r({ x: String(e) }); } const n = 'td' + Math.floor(Math.random() * 1e7); w.onopen = () => { l.push('OPEN'); for (const x of ['CAP LS 302', 'NICK ' + n, 'USER td 0 * :td', 'CAP END']) w.send(x); }; w.onmessage = async e => { const s = typeof e.data === 'string' ? e.data : await e.data.text(); l.push(s); const p = /^PING (.*)/m.exec(s); if (p) w.send('PONG ' + p[1]); if (/ 001 /.test(s)) { w.send('QUIT'); end('WELCOME'); } }; w.onclose = e => end('closed ' + e.code); setTimeout(() => end('timeout'), 12000); }); const a = await go('text.ircv3.net'); return a.l.length ? [a] : [a, await go('')]; }'''
with sync_playwright() as pw:
    b = pw.chromium.launch(); p = b.new_page(); p.goto('https://edx-x11.github.io/Thistledown/robots.txt')
    print('ORIGIN', p.evaluate('location.origin'))
    for u in WS:
        try: print('WS', u, json.dumps(p.evaluate(JS, 'wss://' + u)), flush=True)
        except Exception as e: print('WS', u, 'ERR', str(e)[:200], flush=True)
    q = subprocess.Popen([t+'/td','--serve','--folder',t+'/f'],stdout=subprocess.PIPE,text=True); url = q.stdout.readline().strip()
    p = b.new_page(); p.goto(url); p.get_by_placeholder('What should people call you?').fill('RedBaa'); p.get_by_role('button', name='Start', exact=True).click(); p.wait_for_selector('body[data-ready=yes]')
    for n in ('Libera.Chat','OFTC','hackint','EFnet','Rizon','Snoonet','DALnet','QuakeNet'):
        p.evaluate('Panels.net()'); p.wait_for_timeout(300); p.get_by_role('button', name=n, exact=True).click(); p.locator('dialog input[required]').first.fill('tdtest%d' % random.randrange(9999)); p.get_by_role('button', name='Connect', exact=True).click(); p.wait_for_timeout(25000)
        print('APP', n, json.dumps(p.evaluate("() => { const x = Nets.all.at(-1); return [x.up, x.status, x.nick, x.rooms.get('*').lines.map(l => l.text).slice(0, 14).concat('...', x.rooms.get('*').lines.map(l => l.text).slice(-4))]; }"))[:2500], flush=True)
        p.evaluate("() => { const x = Nets.all.at(-1); x.close(); }")
    q.terminate()
