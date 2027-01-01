import subprocess, os, tempfile, json, time, random
from playwright.sync_api import sync_playwright
t = tempfile.mkdtemp(); 
WS = '''web.libera.chat/webirc/websocket/ web.libera.chat/gamja/ webchat.oftc.net/webirc/websocket/ irc.oftc.net/ irc.hackint.org/ hackint.org/ webirc.hackint.org/websocket webirc.hackint.org/ irc.snoonet.org/ webchat.snoonet.org/webirc/websocket/ kiwi.rizon.net/webirc/websocket/ irc.rizon.net/ webchat.dal.net/webirc/websocket/ irc.dal.net/ irc.ergo.chat/ testnet.ergo.chat/webirc irc.unrealircd.org/ testnet.inspircd.org:8097/ tilde.chat/ web.tilde.chat/webirc/websocket/ irc.undernet.org/ irc.pirc.pl/ irc.irc4fun.net/ irc.w3.org/ irc.chatspike.net/ irc.libera.chat/'''.split()
JS = '''async u => { const go = proto => new Promise(r => { const l = []; let w; const t0 = Date.now(), end = x => { try { w.close(); } catch {} r({ x, proto: w?.protocol, ms: Date.now() - t0, l: l.slice(0, 12).map(s => s.slice(0, 150)) }); }; try { w = proto ? new WebSocket(u, [proto]) : new WebSocket(u); } catch (e) { return r({ x: String(e) }); } const n = 'td' + Math.floor(Math.random() * 1e7); w.onopen = () => { l.push('OPEN'); for (const x of ['CAP LS 302', 'NICK ' + n, 'USER td 0 * :td', 'CAP END']) w.send(x); }; w.onmessage = async e => { const s = typeof e.data === 'string' ? e.data : await e.data.text(); l.push(s); const p = /^PING (.*)/m.exec(s); if (p) w.send('PONG ' + p[1]); if (/ 001 /.test(s)) { w.send('QUIT'); end('WELCOME'); } }; w.onclose = e => end('closed ' + e.code); setTimeout(() => end('timeout'), 12000); }); const a = await go('text.ircv3.net'); return a.l.length ? [a] : [a, await go('')]; }'''
with sync_playwright() as pw:
    b = pw.chromium.launch(); p = b.new_page(); p.goto('https://edx-x11.github.io/Thistledown/app/'); p.wait_for_timeout(3000)
    print('ORIGIN', p.evaluate('location.origin'))
    for u in WS:
        try: print('WS', u, json.dumps(p.evaluate(JS, 'wss://' + u)), flush=True)
        except Exception as e: print('WS', u, 'ERR', str(e)[:200], flush=True)

import ssl, socket
for h in ('irc.efnet.org','irc.efnet.nl','irc.choopa.net','irc.underworld.no','efnet.port80.se','irc.homelien.no','irc.prison.net','irc.mzima.net','irc.swepipe.se','irc.servercentral.net'):
    try:
        with socket.create_connection((h,6697),8) as c, ssl.create_default_context().wrap_socket(c,server_hostname=h) as z: print('WS TLS',h,'good',z.version())
    except Exception as e: print('WS TLS',h,str(e)[:140])
for u in ('https://web.libera.chat/','https://web.libera.chat/webirc/websocket/'):
    for o in ('https://web.libera.chat','https://edx-x11.github.io'):
        r=subprocess.run(['curl','-s','-m','8','-i','--http1.1','-H','Origin: '+o,'-H','Connection: Upgrade','-H','Upgrade: websocket','-H','Sec-WebSocket-Version: 13','-H','Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',u],capture_output=True,text=True,errors='replace'); print('WS CURL',u,o,repr(r.stdout[:260]))
