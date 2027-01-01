"""Twitch chat and XMPP, each against a stand-in here. python3 tests/nets.py [folder for pictures]"""
import base64, functools, hashlib, hmac, http.server, os, re, sys, threading, time, xml.etree.ElementTree as ET
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); shots = sys.argv[1] if len(sys.argv) > 1 else None; bad = []
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, str(e).split('Call log')[0][:500]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
w = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=here + '/web')); threading.Thread(target=w.serve_forever, daemon=True).start(); W = f'http://127.0.0.1:{w.server_port}/'
b64 = lambda b: base64.b64encode(b).decode(); mac = lambda k, m, h: hmac.new(k, m.encode(), h).digest(); esc = lambda s: s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')
class Twitch:
    def __init__(s): s.got = []; s.ws = None
    def on(s, ws):
        s.ws = ws
        def msg(t):
            for l in t.split('\r\n'):
                s.got.append(l); k, _, a = l.partition(' ')
                if k == 'PASS' and 'goodtoken' not in a: ws.send(':tmi.twitch.tv NOTICE * :Login authentication failed\r\n'); return ws.close(code=1000, reason='bye')
                if k == 'NICK': s.nick = a; ws.send(f':tmi.twitch.tv 001 {a} :Welcome, GLHF!\r\n:tmi.twitch.tv 376 {a} :>\r\n')
                if k == 'JOIN': ws.send(f':{s.nick}!{s.nick}@x JOIN {a}\r\n@emote-only=0;followers-only=10;slow=30;subs-only=0 :tmi.twitch.tv ROOMSTATE {a}\r\n')
        ws.on_message(msg)
    def say(s, who, text, badges='', emotes='', id='', **t): s.ws.send(f"@badges={badges};display-name={who};emotes={emotes};id={id or 'i' + str(time.time())};tmi-sent-ts={int(time.time() * 1000)}{''.join(f';{k.replace('_', '-')}={v}' for k, v in t.items())} :{who.lower()}!{who.lower()}@{who.lower()}.tmi.twitch.tv PRIVMSG #loch :{text}\r\n")
NS = {'c': '{jabber:client}', 'sasl': '{urn:ietf:params:xml:ns:xmpp-sasl}'}; now = lambda: datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%fZ')
class Xmpp:
    """Two accounts, one room, an archive for each, and a file store."""
    PW = {'morag': 'heather & honey', 'ewan': 'lochside'}; ROOM = 'crew@rooms.test'; HASH = 'sha256'
    def __init__(s): s.on_ = {}; s.arc = {'morag@test': [], 'ewan@test': [], s.ROOM: []}; s.n = 0; s.inroom = {}; s.seen = []; s.lie = False; s.subject = 'Boats and weather'
    def keep(s, who, x): s.n += 1; s.arc[who].append((f'a{s.n}', now(), x)); return f'a{s.n}'
    def on(s, ws):
        u = {'ws': ws, 'name': '', 'auth': 0}
        def msg(t):
            s.seen.append(t); x = ET.fromstring(t); k = x.tag.split('}')[1]
            if k == 'open':
                ws.send('<open xmlns="urn:ietf:params:xml:ns:xmpp-framing" from="test" id="1" version="1.0"/>')
                ws.send('<stream:features xmlns:stream="http://etherx.jabber.org/streams" xmlns="jabber:client">' + ('<bind xmlns="urn:ietf:params:xml:ns:xmpp-bind"/>' if u['auth'] else '<mechanisms xmlns="urn:ietf:params:xml:ns:xmpp-sasl"><mechanism>SCRAM-SHA-256</mechanism><mechanism>PLAIN</mechanism></mechanisms>') + '</stream:features>')
            elif k == 'auth': f = base64.b64decode(x.text).decode()[3:]; u['first'] = f; d = dict(p.split('=', 1) for p in f.split(',')); u['name'] = d['n']; u['salt'] = b'salty'; u['chal'] = f"r={d['r']}srv,s={b64(u['salt'])},i=4096"; ws.send(f'<challenge xmlns="urn:ietf:params:xml:ns:xmpp-sasl">{b64(u["chal"].encode())}</challenge>')
            elif k == 'response':
                f = base64.b64decode(x.text).decode(); end, p = f.rsplit(',p=', 1); salted = hashlib.pbkdf2_hmac(s.HASH, s.PW.get(u['name'], '?').encode(), u['salt'], 4096); ck = mac(salted, 'Client Key', s.HASH); allm = f"{u['first']},{u['chal']},{end}"; sig = mac(hashlib.new(s.HASH, ck).digest(), allm, s.HASH)
                if b64(bytes(a ^ b for a, b in zip(ck, sig))) != p: return ws.send('<failure xmlns="urn:ietf:params:xml:ns:xmpp-sasl"><not-authorized/></failure>')
                u['auth'] = 1; v = b64(mac(mac(salted, 'Server Key', s.HASH), allm, s.HASH)); ws.send(f'<success xmlns="urn:ietf:params:xml:ns:xmpp-sasl">{b64(("v=" + ("AAAA" if s.lie else v)).encode())}</success>')
            elif k == 'iq': s.iq(u, x)
            elif k == 'presence': s.pres(u, x)
            elif k == 'message': s.msg(u, x, t)
        ws.on_message(msg); ws.on_close(lambda *a: s.on_.get(u['name'] + '@test') is u and s.on_.pop(u['name'] + '@test'))
    def iq(s, u, x):
        me = u['name'] + '@test'; id, to, q = x.get('id'), x.get('to'), x[0]; ns, tag = q.tag[1:].split('}'); give = lambda b='', fr=to: u['ws'].send(f'<iq xmlns="jabber:client" type="result" id="{id}"{f" from=\"{fr}\"" if fr else ""} to="{me}">{b}</iq>')
        if x.get('type') in ('result', 'error'): return
        if tag == 'bind': s.on_[me] = u; return give(f'<bind xmlns="{ns}"><jid>{me}/x</jid></bind>')
        if ns == 'jabber:iq:roster': return give(f'<query xmlns="{ns}"><item jid="{"ewan@test" if me[0] == "m" else "morag@test"}" name="{"Ewan" if me[0] == "m" else "Morag"}" subscription="both"/></query>')
        if ns.endswith('disco#items'): return give(f'<query xmlns="{ns}">' + ('<item jid="rooms.test"/><item jid="files.test"/>' if to == 'test' else '<item jid="crew@rooms.test" name="Highland Crew"/>') + '</query>')
        if ns.endswith('disco#info'): return give(f'<query xmlns="{ns}">' + ('<identity category="conference" type="text"/><feature var="http://jabber.org/protocol/muc"/>' if to == 'rooms.test' else '<feature var="urn:xmpp:http:upload:0"/>' if to == 'files.test' else '') + '</query>')
        if tag == 'request': return give(f'<slot xmlns="{ns}"><put url="https://files.test/put/boat.png"><header name="Authorization">let me in</header><header name="X-Odd">no</header></put><get url="https://files.test/boat.png"/></slot>')
        if ns == 'urn:xmpp:mam:2':
            arc = s.arc[to or me]; t = ET.tostring(q, encoding='unicode'); wi = re.search(r'var="with".*?>([^<]+@test)<', t); bef = re.search(r'before[^>]*>(a\d+)<', t); l = [a for a in arc if not wi or wi.group(1) in a[2]]; l = l[:next((i for i, a in enumerate(l) if a[0] == bef.group(1)), len(l))] if bef else l; n = int(re.search(r'max[^>]*>(\d+)<', t).group(1)); part = l[-n:]
            for i, st, m in part: u['ws'].send(f'<message xmlns="jabber:client" from="{to or me}" to="{me}"><result xmlns="{ns}" queryid="{q.get("queryid")}" id="{i}"><forwarded xmlns="urn:xmpp:forward:0"><delay xmlns="urn:xmpp:delay" stamp="{st}"/>{m}</forwarded></result></message>')
            return give(f'<fin xmlns="{ns}"{" complete=\"true\"" if len(part) == len(l) else ""}><set xmlns="http://jabber.org/protocol/rsm">{f"<first>{part[0][0]}</first>" if part else ""}</set></fin>')
        if tag == 'pubsub' and x.get('type') == 'get': return u['ws'].send(f'<iq xmlns="jabber:client" type="error" id="{id}" to="{me}"><error type="cancel"><item-not-found xmlns="urn:ietf:params:xml:ns:xmpp-stanzas"/></error></iq>')
        give()
    def pres(s, u, x):
        me = u['name'] + '@test'; to = x.get('to'); t = x.get('type')
        if not to:
            for o, v in s.on_.items():
                if o != me: v['ws'].send(f'<presence xmlns="jabber:client" from="{me}/x"/>'); u['ws'].send(f'<presence xmlns="jabber:client" from="{o}/x"/>')
            return
        j, _, nick = to.partition('/')
        if j != s.ROOM: return
        item = lambda n: f'<x xmlns="http://jabber.org/protocol/muc#user"><item affiliation="{"owner" if n == "Ewan" else "member"}" role="participant"/>'
        if t == 'unavailable': s.inroom.pop(nick, None); u['ws'].send(f'<presence xmlns="jabber:client" type="unavailable" from="{j}/{nick}">{item(nick)}<status code="110"/></x></presence>'); return
        for n in s.inroom: u['ws'].send(f'<presence xmlns="jabber:client" from="{j}/{n}">{item(n)}</x></presence>')
        s.inroom[nick] = u
        for n, v in s.inroom.items(): v['ws'].send(f'<presence xmlns="jabber:client" from="{j}/{nick}">{item(nick)}{"<status code=\"110\"/>" if v is u else ""}</x></presence>')
        for i, st, m in s.arc[j][-20:]: u['ws'].send(m.replace('</message>', f'<delay xmlns="urn:xmpp:delay" stamp="{st}"/></message>'))
        u['ws'].send(f'<message xmlns="jabber:client" type="groupchat" from="{j}/Ewan"><subject>{s.subject}</subject></message>')
    def msg(s, u, x, t):
        me = u['name'] + '@test'; to = x.get('to'); body = '<body' in t or 'retract' in t or 'reactions' in t
        if x.get('type') == 'groupchat':
            nick = next(n for n, v in s.inroom.items() if v is u); m = re.sub(r'^<message', f'<message from="{to}/{nick}"', t)
            if body: m = m.replace('</message>', f'<stanza-id xmlns="urn:xmpp:sid:0" by="{to}" id="a{s.n + 1}"/></message>'); s.keep(to, m)
            for v in list(s.inroom.values()): v['ws'].send(m)
            return
        m = re.sub(r'^<message', f'<message from="{me}/x"', t)
        if body: s.keep(me, m); s.arc.get(to, None) is not None and s.keep(to, m)
        if to in s.on_: s.on_[to]['ws'].send(m)
tw, xm = Twitch(), Xmpp(); files = {}
def ready(p): expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); p.evaluate("() => { const c = WebSocket.prototype.close; WebSocket.prototype.close = function (a, b) { return c.call(this, a ?? 1000, b ?? ''); }; }") # Playwright's stand-in wants both
def start(p, name):
    p.goto(W); p.get_by_placeholder('What should people call you?').fill(name); p.get_by_role('button', name='Start', exact=True).click(); ready(p)
def shut(p): p.locator('dialog').get_by_role('button', name='Close').click(); expect(p.locator('dialog')).to_have_count(0)
def shot(p, n):
    if shots: os.makedirs(shots, exist_ok=True); p.wait_for_timeout(500); p.screenshot(path=f'{shots}/{n}.png')
def until(p, f, s=8):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        p.wait_for_timeout(100)
    return False
chan = lambda p, n: p.locator('#chans .chan', has_text=n); msg = lambda p, t: p.locator('#log .msg', has_text=t); say = lambda p, t: (p.locator('#text').fill(t), p.keyboard.press('Enter')); sent = lambda: [x for x in xm.seen if x.startswith('<message')]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(); errs = []
        def person(n):
            p = b.new_context(viewport={'width': 1380, 'height': 860}, color_scheme='dark').new_page(); p.on('pageerror', lambda e: errs.append(f'{n}: {e}')); p.route_web_socket(re.compile('twitch'), tw.on); p.route_web_socket(re.compile('chat.test'), xm.on); p.route('https://test/.well-known/host-meta.json', lambda r: r.fulfill(json={'links': [{'rel': 'urn:xmpp:alt-connections:websocket', 'href': 'wss://chat.test/ws'}]})); p.route('https://static-cdn.jtvnw.net/**', lambda r: r.fulfill(content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><circle cx="4" cy="4" r="4" fill="#9fd"/></svg>'))
            def put(r): files[r.request.url] = (r.request.method, r.request.headers, r.request.post_data_buffer); r.fulfill(status=201, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, authorization, content-type', 'Access-Control-Allow-Methods': 'PUT'})
            p.route('https://files.test/**', put); start(p, n); return p
        # ---- Twitch
        p = person('Morag'); p.get_by_role('button', name='Read a Twitch chat').click(); p.get_by_role('textbox', name='Channel').fill('https://www.twitch.tv/Loch'); p.get_by_role('button', name='Open', exact=True).click(); ok('a Twitch channel opens without an account', lambda: until(p, lambda: 'JOIN #loch' in tw.got) and not any(x.startswith('PASS') for x in tw.got)); ok('with a listener\'s name', lambda: any(re.match(r'NICK justinfan\d+', x) for x in tw.got)); ok('the channel\'s rules are its topic', lambda: expect(p.locator('#head .topic')).to_contain_text('Followers of 10 minutes'))
        tw.say('Streamer', 'Welcome in Kappa 🐑 Kappa', 'broadcaster/1', '25:11-15,19-23', 'm1'); ok('emotes are pictures, even after an emoji', lambda: expect(msg(p, 'Welcome in').locator('img.emo')).to_have_count(2)); ok('the rest of the text is whole', lambda: p.evaluate("UI.src.list(UI.at.c).find(m => m.id === 'm1').text") == 'Welcome in :Kappa: 🐑 :Kappa:'); tw.say('Ana', 'hi :) chat', '', '1:3-4'); ok('so is one that isn\'t a word', lambda: expect(msg(p, 'hi').locator('img.emo')).to_have_count(1)); tw.say('Mod_one', 'be nice', 'moderator/1', reply_parent_msg_id='m1'); ok('replies point back', lambda: expect(msg(p, 'be nice').locator('.re')).to_contain_text('Streamer')); ok('people are sorted by what they are', lambda: until(p, lambda: p.locator('#people h3').all_inner_texts() == ['Streaming (1)', 'Moderators (1)', 'Talked here (1)']) or str(p.locator('#people').inner_text()) and False); shot(p, 'twitch')
        p.evaluate("() => { window.was = [...document.querySelectorAll('#rail button, #chans button, #head button, #mebar button')]; }"); tw.say('Ana', 'still here'); msg(p, 'still here').wait_for(); p.wait_for_timeout(300); ok('a busy chat doesn\'t swap buttons out from under you', lambda: p.evaluate('was.length > 8 && was.every(b => b.isConnected)'))
        ok('you can\'t write without a token', lambda: expect(p.locator('#text')).to_be_disabled()); tw.say('Spam', 'buy followers', '', '', 'bad1'); msg(p, 'buy followers').wait_for(); tw.ws.send('@ban-duration=600 :tmi.twitch.tv CLEARCHAT #loch :spam\r\n'); ok('a timeout takes their messages away', lambda: (expect(msg(p, 'buy followers')).to_have_count(0), expect(p.locator('#log .sys').last).to_contain_text('timed out for 600 seconds'))[0]); tw.ws.send('@login=ana;display-name=Ana;id=s1;system-msg=Ana\\ssubscribed\\sat\\sTier\\s1. :tmi.twitch.tv USERNOTICE #loch :love it\r\n'); ok('a subscription, and what they said with it', lambda: (expect(p.locator('#log .sys').last).to_contain_text('Ana subscribed at Tier 1.'), expect(msg(p, 'love it')).to_be_visible())[0])
        p.evaluate('void Panels.twitch()'); p.get_by_text('Talk in chat too').click(); p.get_by_label('Your Twitch name').fill('morag'); p.get_by_label('Token').fill('oauth:stale'); p.get_by_role('button', name='Done').click(); ok('a stale token is said plainly', lambda: expect(p.locator('.toast').last).to_contain_text('didn\'t accept your token')); p.evaluate('void Panels.twitch()'); p.get_by_label('Token').fill('goodtoken'); p.get_by_role('button', name='Done').click(); ok('a good one lets you write', lambda: expect(p.locator('#text')).to_be_enabled(timeout=8000)); say(p, 'hello *all*'); ok('and it goes out', lambda: until(p, lambda: 'PRIVMSG #loch :hello *all*' in tw.got)); ok('once on screen', lambda: expect(msg(p, 'hello')).to_have_count(1)); p.reload(); ready(p); p.locator('#rail .spot').nth(1).click(); ok('the channel is still there next time', lambda: expect(chan(p, 'loch')).to_be_visible()); chan(p, 'loch').click(button='right'); p.get_by_role('menuitem', name='Leave').click(); ok('leaving the last one takes Twitch off the list', lambda: until(p, lambda: p.evaluate('Nets.all.length') == 0))
        # ---- XMPP
        sign = lambda p, j, k: (p.evaluate('void Panels.xmpp()'), p.get_by_label('Your address').fill(j), p.locator('dialog input[type=password]').fill(k), p.get_by_role('button', name='Sign in', exact=True).click()); sign(p, 'morag@test', 'wrong'); ok('a wrong XMPP password', lambda: expect(p.locator('.toast').last).to_contain_text('password is wrong', timeout=9000)); shut(p); xm.lie = True; sign(p, 'morag@test', 'heather & honey'); ok('a server that can\'t prove itself is refused', lambda: expect(p.locator('.toast').last).to_contain_text('couldn\'t prove', timeout=9000)); xm.lie = False; shut(p); ok('neither is kept', lambda: p.evaluate("Store.load('xmpp', [])") == [])
        xm.keep('morag@test', '<message xmlns="jabber:client" from="ewan@test/x" to="morag@test" type="chat" id="o1"><body>From *last* week</body></message>'); [xm.keep(xm.ROOM, f'<message xmlns="jabber:client" from="{xm.ROOM}/Ewan" type="groupchat" id="r{i}"><body>Old {i}</body><stanza-id xmlns="urn:xmpp:sid:0" by="{xm.ROOM}" id="a{xm.n + 1}"/></message>') for i in range(60)]
        sign(p, 'morag@test', 'heather & honey'); ok('signed in, by asking the domain where to connect', lambda: expect(chan(p, 'Ewan')).to_be_visible(timeout=9000)); ok('the password never crossed the line', lambda: not any('heather' in x or b64(b'heather')[:8] in x for x in xm.seen)); chan(p, 'Ewan').click(); ok('the archive is there, with its formatting', lambda: expect(msg(p, 'From last week').locator('b')).to_have_text('last'))
        q = person('Ewan'); sign(q, 'ewan@test', 'lochside'); ok('you see who\'s around', lambda: expect(p.locator('#chans .chan, #head .who').first).to_be_visible()); chan(q, 'Morag').click(); say(p, 'Aye **right** <b>'); ok('a message arrives', lambda: expect(msg(q, 'Aye right <b>').locator('b', has_text='right')).to_be_visible(timeout=8000)); ok('in XMPP\'s own style', lambda: 'Aye *right* &lt;b&gt;' in ''.join(sent())); ok('with a receipt sent back', lambda: until(p, lambda: any('urn:xmpp:receipts' in x and '<received' in x for x in sent())))
        m = msg(p, 'Aye right'); m.hover(); m.get_by_role('button', name='Change').click(); say(p, 'Aye, fixed'); ok('changing it', lambda: expect(msg(q, 'Aye, fixed')).to_contain_text('(changed)')); q.evaluate("UI.src.react(UI.src.list(UI.at.c).at(-1), '🐑')"); ok('a reaction', lambda: expect(msg(p, 'Aye, fixed').locator('.reacts')).to_contain_text('🐑')); q.evaluate("UI.answer(UI.src.list(UI.at.c).at(-1))"); say(q, 'Good'); ok('a reply, without the quoted part twice', lambda: (expect(msg(p, 'Good').locator('.re')).to_contain_text('Morag'), p.evaluate("UI.src.list(UI.at.c).at(-1).text") == 'Good')[1]); p.evaluate("UI.src.remove(UI.src.list(UI.at.c).find(m => m.own))"); ok('taking one back', lambda: expect(msg(q, 'Aye, fixed')).to_have_count(0))
        forged = '<message xmlns="jabber:client" from="ewan@test/x" to="morag@test"><sent xmlns="urn:xmpp:carbons:2"><forwarded xmlns="urn:xmpp:forward:0"><message xmlns="jabber:client" from="morag@test" to="ewan@test" type="chat" id="f1"><body>I owe you money</body></message></forwarded></sent></message>'; xm.on_['morag@test']['ws'].send(forged); p.wait_for_timeout(400); ok('nobody else can put words in your mouth', lambda: expect(msg(p, 'owe you')).to_have_count(0)); xm.on_['morag@test']['ws'].send(forged.replace('from="ewan@test/x" to="morag@test"><sent', 'from="morag@test" to="morag@test"><sent').replace('f1', 'f2').replace('I owe you money', 'From my phone')); ok('your own other devices can', lambda: expect(msg(p, 'From my phone')).to_be_visible()); xm.on_['morag@test']['ws'].send('<message xmlns="jabber:client" from="ewan@test/x" type="chat" id="e1"><encrypted xmlns="eu.siacs.conversations.axolotl"/><body>I sent you an OMEMO message</body></message>'); ok('an encrypted message is named as one', lambda: expect(p.locator('#log .sys').last).to_contain_text('This version can\'t open it'))
        with p.expect_file_chooser() as fc: p.get_by_role('button', name='Add pictures, video or files').click()
        fc.value.set_files({'name': 'boat.png', 'mimeType': 'image/png', 'buffer': base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')}); p.locator('#queue .item').wait_for(); p.locator('#text').press('Enter'); ok('a file goes to the server\'s store', lambda: until(p, lambda: files.get('https://files.test/put/boat.png', [''])[0] == 'PUT')); ok('with only the headers that are allowed', lambda: files['https://files.test/put/boat.png'][1].get('authorization') == 'let me in' and 'x-odd' not in files['https://files.test/put/boat.png'][1]); ok('and isn\'t fetched from a stranger until you press', lambda: (expect(msg(q, 'boat.png').get_by_role('button', name='Show boat.png')).to_be_visible(), 'https://files.test/boat.png' not in files)[1]); shot(p, 'xmpp')
        # rooms
        p.evaluate('void Panels.xmBrowse(UI.src)'); p.locator('dialog .list button', has_text='Highland Crew').click(); ok('finding and joining a room', lambda: (expect(p.locator('#head h1')).to_contain_text('crew'), expect(p.locator('#head .topic')).to_contain_text('Boats and weather'), expect(p.locator('#text')).to_be_enabled())[0]); q.evaluate("void UI.src.join('crew@rooms.test').then(r => UI.go(Xms.all[0], r.id))"); ok('both are in it', lambda: expect(p.locator('#people .person')).to_have_count(2, timeout=8000)); say(q, 'Hello Morag'); ok('a mention in a room counts', lambda: expect(msg(p, 'Hello Morag')).to_have_class(re.compile('ping'))); ok('your own message shows once', lambda: (say(p, 'Hi'), expect(msg(p, 'Hi')).to_have_count(1), p.wait_for_timeout(300), expect(msg(p, 'Hi')).to_have_count(1))[1])
        for _ in range(5): p.evaluate("document.querySelector('.older')?.click()"); p.wait_for_timeout(250)
        ok('older messages, once each and in order', lambda: until(p, lambda: p.evaluate("(() => { const l = UI.src.list(UI.at.c).filter(m => /^Old/.test(m.text)).map(m => +m.text.slice(4)); return l.length === 60 && l.every((x, i) => x === i); })()"))); q.evaluate("UI.src.react(UI.src.list(UI.at.c).find(m => m.text === 'Hi'), '👋')"); ok('reacting in a room', lambda: expect(msg(p, 'Hi').locator('.reacts')).to_contain_text('👋'))
        xm.on_['morag@test']['ws'].send('<presence xmlns="jabber:client" type="subscribe" from="isla@else"/>'); chan(p, 'isla').click(); p.get_by_role('button', name='Accept').click(); ok('accepting somebody', lambda: until(p, lambda: any('subscribed' in x and 'isla@else' in x for x in xm.seen)))
        xm.on_['morag@test']['ws'].close(code=1000, reason='bye'); ok('a lost connection comes back by itself', lambda: (until(p, lambda: p.evaluate('!Xms.all[0].up'), 4), until(p, lambda: p.evaluate('Xms.all[0].up'), 12))[1]); p.reload(); ready(p); ok('and so does everything after a restart', lambda: until(p, lambda: p.evaluate("Xms.all[0]?.up && Xms.all[0].chan('crew@rooms.test')?.in && Xms.all[0].chan('ewan@test').lines.length > 2"), 12)); p.evaluate('void Xms.drop(Xms.all[0])'); ok('signing out forgets the password', lambda: until(p, lambda: p.evaluate("Store.load('xmpp', [])") == [])); ok('no errors', lambda: not errs or bool(print(errs))); b.close()
finally: pass
print('\nAll good' if not bad else f'\n{len(bad)} went wrong: {bad}'); sys.exit(bool(bad))
