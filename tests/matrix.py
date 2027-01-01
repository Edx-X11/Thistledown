"""Matrix, against a small homeserver made here: signing in both ways, rooms, writing, files, invites, encrypted rooms.
python3 tests/matrix.py [folder for pictures]"""
import functools, http.server, json, os, re, shutil, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright, expect
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); shots = sys.argv[1] if len(sys.argv) > 1 else None; tmp = tempfile.mkdtemp(); bad = []; procs = []
def ok(name, f):
    try: r = f(); good = r is None or bool(r)
    except Exception as e: good, r = False, str(e).split('Call log')[0][:500]
    print('ok  ' if good else 'BAD ', name, '' if good else r, flush=True); good or bad.append(name)
def until(f, s=15):
    end = time.time() + s
    while time.time() < end:
        if f(): return True
        time.sleep(.15)
    return False
PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63b8b27a3600052f0242d0dbdf460000000049454e44ae426082')
class HS:
    """Just enough of a homeserver: every event gets a number, and /sync gives whatever came after yours."""
    def __init__(s): s.l = threading.Condition(); s.n = 0; s.rooms = {}; s.tok = {'t-once': '@morag:test'}; s.names = {'@morag:test': 'Morag', '@ewan:test': 'Ewan', '@isla:test': 'Isla'}; s.data = {}; s.media = {'pic1': ('image/png', PNG)}; s.log = []; s.eph = []; s.kill = False
    def add(s, room, typ, sender, content, key=None, **x):
        with s.l:
            s.n += 1; e = {'event_id': f'$e{s.n}', 'type': typ, 'sender': sender, 'content': content, 'origin_server_ts': x.pop('ts', int(time.time() * 1000)), 'n': s.n, **x}
            if key is not None: e['state_key'] = key
            s.rooms.setdefault(room, []).append(e); s.l.notify_all(); return e['event_id']
    def make(s, room, name, who, alias=None, **create):
        s.add(room, 'm.room.create', who[0], {'room_version': '10', **create}, ''); [s.member(room, w) for w in who]; s.add(room, 'm.room.power_levels', who[0], {'users': {who[0]: 100}, 'events_default': 0}, '')
        if name: s.add(room, 'm.room.name', who[0], {'name': name}, '')
        if alias: s.add(room, 'm.room.canonical_alias', who[0], {'alias': alias}, '')
    def member(s, room, u, m='join', by=None, **x): return s.add(room, 'm.room.member', by or u, {'membership': m, 'displayname': s.names.get(u, u), 'avatar_url': 'mxc://test/pic1' if u == '@ewan:test' else None, **x}, u)
    def state(s, room, upto=1e9):
        o = {}
        for e in s.rooms[room]:
            if 'state_key' in e and e['n'] <= upto: o[e['type'], e['state_key']] = e
        return o
    def ship(s, me, since):
        j, i, l = {}, {}, {}
        for r, ev in s.rooms.items():
            m = s.state(r).get(('m.room.member', me)); was = s.state(r, since).get(('m.room.member', me)); was = was and was['content']['membership']; m = m and m['content']['membership']; frm = 0 if m == 'join' and was != 'join' else since; new = [e for e in ev if e['n'] > frm]; eph = [e for n, rr, e in s.eph if rr == r and n > since]
            if m == 'join' and (new or eph):
                t = new[-10:]; st = [e for e in s.state(r, t[0]['n'] - 1).values() if e['n'] > frm] if t else []
                j[r] = {'timeline': {'events': t, 'limited': len(new) > len(t), 'prev_batch': str(t[0]['n'] if t else s.n)}, 'state': {'events': st}, 'ephemeral': {'events': eph}, 'unread_notifications': {'notification_count': 0, 'highlight_count': 0}}
            elif m == 'invite' and new: i[r] = {'invite_state': {'events': list(s.state(r).values())}}
            elif m == 'leave' and new and since: l[r] = {}
        return {'next_batch': str(s.n), 'rooms': {'join': j, 'invite': i, 'leave': l}, 'account_data': {'events': [{'type': k, 'content': v} for k, (n, v) in s.data.items() if n > since]}}
    def go(s, h, method, path, q, body):
        P = [urllib.parse.unquote(x) for x in path.split('/')[4:]]; J = lambda: json.loads(body or b'{}')
        if path.endswith('/versions'): return {'versions': ['v1.11']}
        if P == ['login'] and method == 'GET': return {'flows': [{'type': 'm.login.password'}, {'type': 'm.login.sso', 'identity_providers': [{'id': 'lochid', 'name': 'Loch ID'}]}]}
        if P == ['login']:
            b = J(); s.log.append(('login', b)); good = b.get('password') == 'correct horse' if b['type'] == 'm.login.password' else b.get('token') == 'once-only'
            return {'user_id': '@morag:test', 'access_token': 't-once', 'device_id': 'D'} if good else (403, {'errcode': 'M_FORBIDDEN', 'error': 'Invalid'})
        if P[:3] == ['login', 'sso', 'redirect']: h.send_response(302); h.send_header('Location', q['redirectUrl'] + ('&' if '?' in q['redirectUrl'] else '?') + 'loginToken=once-only'); h.end_headers(); return None
        me = s.tok.get((h.headers.get('Authorization') or '')[7:])
        if not me or s.kill: return 401, {'errcode': 'M_UNKNOWN_TOKEN', 'error': 'no'}
        if path.startswith('/_matrix/client/v1/media/'): s.log.append(('media', path)); t, b = s.media[path.split('/')[-1]]; return 200, b, t
        if path == '/_matrix/media/v3/upload': k = f'up{len(s.media)}'; s.media[k] = (h.headers['Content-Type'], body); return {'content_uri': 'mxc://test/' + k}
        if P == ['sync']:
            since = int(q.get('since', 0)); end = time.time() + min(int(q.get('timeout', 0)) / 1000, 5)
            with s.l:
                while s.n <= since and time.time() < end: s.l.wait(.3)
                return s.ship(me, since)
        if P == ['publicRooms']: w = J().get('filter', {}).get('generic_search_term', '').lower(); return {'chunk': [{'room_id': '!pub:test', 'name': 'Harbour', 'topic': 'Boats and weather', 'canonical_alias': '#harbour:test', 'num_joined_members': 3}] if w in 'harbour' else []}
        if P == ['createRoom']:
            b = J(); r = f'!new{s.n}:test'; s.make(r, b.get('name'), [me]); [s.member(r, u, 'invite', me) for u in b.get('invite', [])]; return {'room_id': r}
        if P[0] == 'join': r = {'#harbour:test': '!pub:test'}.get(P[1], P[1]); s.member(r, me); return {'room_id': r}
        if P[0] == 'user':
            with s.l: s.n += 1; s.data[P[3]] = (s.n, J()); s.l.notify_all()
            return {}
        if P[0] == 'rooms':
            r, w = P[1], P[2]; enc = ('m.room.encryption', '') in s.state(r)
            if w == 'send': s.log.append(('send', r, P[3], J(), enc)); return {'event_id': s.add(r, P[3], me, J())}
            if w == 'redact':
                for e in s.rooms[r]:
                    if e['event_id'] == P[3]: e['content'] = {}; e['unsigned'] = {'redacted_because': {}}
                return {'event_id': s.add(r, 'm.room.redaction', me, {}, redacts=P[3])}
            if w == 'state': return {'event_id': s.add(r, P[3], me, J(), '')}
            if w == 'leave': s.member(r, me, 'leave'); return {}
            if w in ('invite', 'kick', 'ban'): s.member(r, J()['user_id'], {'invite': 'invite', 'kick': 'leave', 'ban': 'ban'}[w], me); return {}
            if w == 'joined_members': return {'joined': {k[1]: {'display_name': e['content']['displayname'], 'avatar_url': e['content']['avatar_url']} for k, e in s.state(r).items() if k[0] == 'm.room.member' and e['content']['membership'] == 'join'}}
            if w in ('receipt', 'typing'): s.log.append((w, r, P[3:])); return {}
            if w == 'messages': old = [e for e in s.rooms[r] if e['n'] < int(q['from'])][::-1][:int(q['limit'])]; return {'chunk': old, **({'end': str(old[-1]['n'])} if old and old[-1]['n'] > s.rooms[r][0]['n'] else {})}
        if P == ['logout']: s.log.append(('logout',)); return {}
        return 404, {'errcode': 'M_UNRECOGNIZED'}
hs = HS()
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(s, *a): pass
    def end_headers(s): s.send_header('Access-Control-Allow-Origin', '*'); s.send_header('Access-Control-Allow-Headers', '*, Authorization, Content-Type'); s.send_header('Access-Control-Allow-Methods', '*, PUT'); (s.send_header('Content-Length', '0') if not getattr(s, 'sized', 0) else None); s.sized = 0; super().end_headers()
    def any(s):
        u = urllib.parse.urlsplit(s.path); b = s.rfile.read(int(s.headers.get('Content-Length') or 0))
        if s.command == 'OPTIONS': s.send_response(204); return s.end_headers()
        try: r = hs.go(s, s.command, u.path, dict(urllib.parse.parse_qsl(u.query)), b)
        except Exception as e: import traceback; traceback.print_exc(); r = 500, {'error': repr(e)}
        if r is None: return
        r = r if isinstance(r, tuple) else (200, r); d = r[1] if isinstance(r[1], bytes) else json.dumps(r[1]).encode(); s.send_response(r[0]); s.send_header('Content-Type', r[2] if len(r) > 2 else 'application/json'); s.send_header('Content-Length', str(len(d))); s.sized = 1; s.end_headers()
        try: s.wfile.write(d)
        except OSError: pass
    do_GET = do_POST = do_PUT = do_OPTIONS = any
def serve(h): w = http.server.ThreadingHTTPServer(('127.0.0.1', 0), h); w.daemon_threads = True; threading.Thread(target=w.serve_forever, daemon=True).start(); return f'http://127.0.0.1:{w.server_port}'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
S = serve(H); W = serve(functools.partial(Quiet, directory=here + '/web')); E, M, I = '@ewan:test', '@morag:test', '@isla:test'
hs.make('!gen:test', 'Highland Crew', [E, M, I], '#crew:test')
for i in range(40): hs.add('!gen:test', 'm.room.message', E, {'msgtype': 'm.text', 'body': f'Old message {i}'}, ts=int(time.time() * 1000) - 9e6 + i * 1000)
rich = hs.add('!gen:test', 'm.room.message', E, {'msgtype': 'm.text', 'body': 'x', 'format': 'org.matrix.custom.html', 'formatted_body': '<p>Hello <strong>there</strong> <img src="https://evil.example/x.png" onerror="window.pwned=1" alt="pic"><script>window.pwned=1</script></p><pre><code class="language-js">let a = 1;</code></pre><a href="javascript:window.pwned=1">click</a>'}); hs.add('!gen:test', 'm.reaction', I, {'m.relates_to': {'rel_type': 'm.annotation', 'event_id': rich, 'key': '🐑'}}); hs.add('!gen:test', 'm.room.message', E, {'msgtype': 'm.image', 'body': 'loch.png', 'url': 'mxc://test/pic1', 'info': {'mimetype': 'image/png', 'w': 200, 'h': 120, 'size': 70}})
hs.make('!enc:test', 'Secret plans', [E, M]); hs.add('!enc:test', 'm.room.encryption', E, {'algorithm': 'm.megolm.v1.aes-sha2'}, ''); [hs.add('!enc:test', 'm.room.encrypted', E, {'ciphertext': 'x'}) for _ in range(3)]
hs.make('!space:test', 'RBIndustries', [E, M], type='m.space'); hs.make('!kid:test', 'Weather board', [E, M]); hs.add('!space:test', 'm.space.child', E, {'via': ['test']}, '!kid:test')
hs.make('!pub:test', 'Harbour', [E, I], '#harbour:test'); hs.add('!pub:test', 'm.room.message', I, {'msgtype': 'm.text', 'body': 'Ahoy'}); hs.make('!inv:test', 'Boat trip', [I]); hs.member('!inv:test', M, 'invite', I)
def start(p, u, name):
    p.goto(u); p.get_by_placeholder('What should people call you?').fill(name); p.get_by_role('button', name='Start', exact=True).click(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000)
def shot(p, n):
    if shots: os.makedirs(shots, exist_ok=True); p.wait_for_timeout(400); p.screenshot(path=f'{shots}/{n}.png')
chan = lambda p, n: p.locator('#chans .chan', has_text=n); msg = lambda p, t: p.locator('#log .msg', has_text=t); say = lambda p, t: (p.locator('#text').fill(t), p.keyboard.press('Enter')); sent = lambda t: [x for x in hs.log if x[0] == 'send' and x[2] == t]
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(); errs = []; c = b.new_context(viewport={'width': 1380, 'height': 860}, color_scheme='dark'); p = c.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); evil = []; p.on('request', lambda r: 'evil' in r.url and evil.append(r.url)); start(p, W, 'Morag')
        # signing in
        p.get_by_role('button', name='Sign in to Matrix').click(); p.get_by_label('Your server').fill('http://chat.example.org'); p.get_by_role('button', name='Next').click(); ok('a server without https is refused', lambda: expect(p.locator('.toast').last).to_contain_text('unencrypted')); p.get_by_label('Your server').fill(S); p.get_by_role('button', name='Next').click(); ok('it offers the server\'s own ways in', lambda: expect(p.get_by_role('button', name='Continue with Loch ID')).to_be_visible()); shot(p, 'matrix-signin')
        p.get_by_text('Use a password here instead').click(); p.get_by_label('Name', exact=True).fill('morag'); p.locator('dialog input[type=password]').fill('wrong'); p.get_by_role('button', name='Sign in', exact=True).click(); ok('a wrong password is said plainly', lambda: expect(p.locator('.toast').last).to_contain_text('wrong'))
        p.locator('dialog input[type=password]').fill('correct horse'); p.get_by_role('button', name='Sign in', exact=True).click(); ok('signed in, with its rooms', lambda: expect(chan(p, 'Highland Crew')).to_be_visible(timeout=10000)); ok('the password isn\'t kept', lambda: p.evaluate("async () => !JSON.stringify(await Store.load('matrix')).includes('horse')"))
        ok('rooms are grouped by space', lambda: p.locator('#chans h3').all_inner_texts() == ['Invites', 'Rooms', 'RBIndustries']); ok('a space isn\'t shown as a room', lambda: chan(p, 'RBIndustries').count() == 0)
        # reading
        chan(p, 'Highland Crew').click(); ok('formatting comes through', lambda: (expect(msg(p, 'Hello').locator('b', has_text='there')).to_be_visible(), expect(msg(p, 'Hello').locator('pre')).to_have_text('let a = 1;'))[0]); ok('nothing in a message can run or load', lambda: p.wait_for_timeout(500) or (not p.evaluate('window.pwned') and not evil and p.locator('#log a[href^=javascript]').count() == 0))
        ok('reactions show', lambda: expect(msg(p, 'Hello').locator('.reacts')).to_contain_text('🐑')); ok('a picture comes through the server', lambda: expect(p.locator('#log .file.image img[src^=blob]')).to_be_visible(timeout=8000)); ok('everyone in the room is listed', lambda: expect(p.locator('#people .person')).to_have_count(3)); ok('with their picture', lambda: expect(p.locator('#people .person', has_text='Ewan').locator('img[src^=blob]')).to_be_visible(timeout=8000)); ok('and who runs it', lambda: expect(p.locator('#people h3').first).to_contain_text('Admins'))
        ok('the server hears what was read', lambda: until(lambda: any(x[0] == 'receipt' and x[2][0] == 'm.read' for x in hs.log))); shot(p, 'matrix')
        for _ in range(6): p.evaluate("document.querySelector('.older')?.click()"); p.wait_for_timeout(250)
        ok('older messages load, in order', lambda: until(lambda: p.evaluate("(() => { const l = UI.src.list(UI.at.c, 1e9).filter(m => m.text?.startsWith('Old')).map(m => +m.text.split(' ')[2]); return l.length === 40 && l.every((x, i) => x === i); })()")))
        # writing
        p.evaluate("UI.stick = true; UI.log()"); say(p, 'Aye **right** @Ewan then'); ok('a message goes out and comes back once', lambda: expect(msg(p, 'Aye right')).to_have_count(1)); m = sent('m.room.message')[-1][3]; ok('with formatting', lambda: '<strong>right</strong>' in m['formatted_body']); ok('and the mention', lambda: m['m.mentions'].get('user_ids') == [E]); ok('it says it\'s yours', lambda: p.evaluate("UI.src.list(UI.at.c).at(-1).own"))
        say(p, 'a <b>tag</b> & <script>'); ok('typed tags are only text', lambda: until(lambda: 'formatted_body' not in sent('m.room.message')[-1][3])); x = msg(p, 'Aye right'); x.hover(); x.get_by_role('button', name='Change').click(); say(p, 'Aye, changed'); ok('changing a message', lambda: (expect(msg(p, 'Aye, changed')).to_have_count(1), expect(msg(p, 'Aye, changed')).to_contain_text('(changed)'))[0]); ok('is sent as a change', lambda: sent('m.room.message')[-1][3]['m.relates_to']['rel_type'] == 'm.replace')
        p.evaluate("r => UI.src.react(UI.src.list(UI.at.c).find(m => m.id === r), '👍')", rich); ok('reacting', lambda: expect(msg(p, 'Hello').locator('.reacts button[aria-pressed=true]')).to_contain_text('👍')); p.evaluate("r => UI.src.react(UI.src.list(UI.at.c).find(m => m.id === r), '👍')", rich); ok('and taking it back', lambda: expect(msg(p, 'Hello').locator('.reacts button[aria-pressed=true]')).to_have_count(0))
        p.evaluate("r => UI.answer(UI.src.list(UI.at.c).find(m => m.id === r))", rich); say(p, 'Answering'); ok('a reply points at its message', lambda: (expect(msg(p, 'Answering').locator('.re')).to_contain_text('Ewan'), sent('m.room.message')[-1][3]['m.relates_to']['m.in_reply_to']['event_id'] == rich)[1]); p.evaluate("UI.src.remove(UI.src.list(UI.at.c).at(-1))"); ok('deleting', lambda: expect(msg(p, 'Answering')).to_have_count(0))
        open(tmp + '/boat.png', 'wb').write(PNG)
        with p.expect_file_chooser() as fc: p.get_by_role('button', name='Add pictures, video or files').click()
        fc.value.set_files(tmp + '/boat.png'); p.locator('#queue .item').wait_for(); p.locator('#text').press('Enter'); ok('sending a picture', lambda: until(lambda: sent('m.room.message')[-1][3].get('msgtype') == 'm.image' and hs.media[sent('m.room.message')[-1][3]['url'].split('/')[-1]][1] == PNG)); ok('which shows here too', lambda: expect(p.locator('#log .file.image img[src^=blob]')).to_have_count(2, timeout=8000))
        # others
        chan(p, 'Weather board').click(); hs.add('!gen:test', 'm.room.message', I, {'msgtype': 'm.text', 'body': 'Morag, are you about?', 'm.mentions': {'user_ids': [M]}}); ok('a mention elsewhere is counted', lambda: expect(chan(p, 'Highland Crew').locator('i')).to_have_text('1', timeout=8000)); hs.eph.append((hs.n + 1, '!kid:test', {'type': 'm.typing', 'content': {'user_ids': [E]}})); hs.add('!gen:test', 'm.room.message', I, {'msgtype': 'm.notice', 'body': 'tick'}); ok('typing shows', lambda: expect(p.locator('#typing')).to_contain_text('Ewan is typing', timeout=8000))
        # a stranger posts broken and nasty things: the ones after them still come
        junk = [None, 0, True, 'x', [], {}, [None], {'toString': 1, 'valueOf': 1}, 1e300, '<img src=x onerror=pwned=1>']
        for t, good in (('m.room.message', {'msgtype': 'm.text', 'body': 'x', 'format': 'org.matrix.custom.html', 'formatted_body': '<b>x</b>', 'm.relates_to': {'rel_type': 'm.replace', 'event_id': 'x'}, 'm.mentions': {'user_ids': [M]}, 'm.new_content': {'body': 'y'}}), ('m.room.message', {'msgtype': 'm.image', 'body': 'x', 'filename': 'y', 'url': 'mxc://test/pic1', 'info': {'mimetype': 'image/png', 'w': 1, 'h': 1, 'size': 1}}), ('m.reaction', {'m.relates_to': {'rel_type': 'm.annotation', 'event_id': rich, 'key': 'x'}}), ('m.sticker', {'body': 'x', 'url': 'mxc://test/pic1'})):
            for k in good: [(hs.add('!gen:test', t, I, {**good, k: j}), time.sleep(.04)) for j in junk]
        for t, good in (('m.room.member', {'membership': 'join', 'displayname': 'Isla', 'avatar_url': 'mxc://test/pic1'}), ('m.room.topic', {'topic': 'x'}), ('m.room.pinned_events', {'pinned': []})):
            for k in good: [(hs.add('!gen:test', t, I, {**good, k: j}, I if t.endswith('member') else ''), time.sleep(.04)) for j in junk]
        hs.add('!gen:test', 'm.room.message', I, {'msgtype': 'm.text', 'body': '<b>' * 9000, 'format': 'org.matrix.custom.html', 'formatted_body': '<b>' * 9000}); hs.member('!gen:test', I); hs.add('!gen:test', 'm.room.message', I, {'msgtype': 'm.text', 'body': {'toString': 1, 'valueOf': 1}}); hs.add('!gen:test', 'm.room.message', I, {'msgtype': 'm.text', 'body': 'After all that'}); ok('broken events from strangers don\'t stop the room', lambda: until(lambda: p.evaluate("[...Mxs.all[0].rooms.get('!gen:test').lines].some(m => m.text === 'After all that')"))); chan(p, 'Highland Crew').click(); ok('and it still shows', lambda: expect(msg(p, 'After all that')).to_be_visible(timeout=8000)); ok('with nothing run', lambda: not p.evaluate('window.pwned'))
        # an encrypted room
        chan(p, 'Secret plans').click(); ok('encrypted messages are counted, not shown', lambda: expect(p.locator('#log .sys')).to_contain_text(['3 encrypted messages'])); ok('the box is closed there', lambda: expect(p.locator('#text')).to_be_disabled()); p.evaluate("UI.src.send(UI.at.c, { text: 'leak' }).catch(() => {})"); p.wait_for_timeout(400); ok('and nothing can be sent unencrypted', lambda: not any(x[4] for x in hs.log if x[0] == 'send')); shot(p, 'matrix-encrypted')
        # invites, finding rooms, talking to someone
        chan(p, 'Boat trip').click(); ok('an invite says who it\'s from', lambda: expect(p.locator('#log .begin')).to_contain_text('Isla (@isla:test) invited you')); p.get_by_role('button', name='Join', exact=True).click(); ok('joining it', lambda: expect(p.locator('#text')).to_be_enabled(timeout=8000))
        p.get_by_role('button', name='Find a room').click(); p.locator('dialog .list button', has_text='Harbour').click(); ok('finding and joining a room', lambda: (expect(p.locator('#head h1')).to_contain_text('Harbour', timeout=8000), expect(msg(p, 'Ahoy')).to_be_visible())[0])
        p.evaluate("void Panels.mxTalk(UI.src, '@isla:test')"); ok('you\'re told a private chat isn\'t encrypted', lambda: expect(p.locator('dialog')).to_contain_text('won\'t be end-to-end encrypted')); p.get_by_role('button', name='Start it').click(); ok('and it opens under People', lambda: (expect(p.locator('#chans h3', has_text='People')).to_be_visible(timeout=8000), expect(p.locator('#head h1')).to_contain_text('Isla'))[0])
        p.evaluate("UI.src.query('@isla:test')"); ok('asking again finds the same chat', lambda: len([r for r in hs.rooms if r.startswith('!new')]) == 1); say(p, '/leave'); ok('leaving', lambda: until(lambda: p.evaluate("!UI.src.chans.some(r => r.type === 'dm')")))
        # coming back
        p.reload(); expect(p.locator('body[data-ready=yes]')).to_be_attached(timeout=15000); p.locator('#rail button').nth(1).click(); ok('still signed in after a restart', lambda: expect(chan(p, 'Highland Crew')).to_be_visible(timeout=10000)); hs.kill = True; ok('being signed out elsewhere is noticed', lambda: expect(p.locator('#chans .state')).to_contain_text('Signed out', timeout=10000)); hs.kill = False
        # the server's own page, on the web version
        p.get_by_role('button', name='Sign in again').click(); p.get_by_label('Your server').fill(S); p.get_by_role('button', name='Next').click(); p.evaluate('window.before = 1'); p.get_by_role('button', name='Continue with Loch ID').click(); p.wait_for_function('!window.before && document.body?.dataset.ready === "yes" && !location.search && Mxs.all.some(m => m.up)', timeout=20000); ok('signing in through the server\'s page', lambda: expect(chan(p, 'Highland Crew')).to_be_visible(timeout=15000)); ok('the code is gone from the address', lambda: 'loginToken' not in p.url); ok('it\'s the same account, not a second', lambda: p.evaluate('Mxs.all.length') == 1)
        ok('a code nobody asked for does nothing', lambda: (p.goto(W + '/?matrix=made-up&loginToken=once-only'), expect(p.locator('.toast').last).to_contain_text('run out', timeout=10000), p.evaluate('Mxs.all.length') == 1)[2]); c.close()
        # and with the program
        exe = tmp + '/thistledown'; subprocess.run(['go', 'build', '-o', exe, './cmd/thistledown'], cwd=here, check=True); pr = subprocess.Popen([exe, '--serve', '--folder', tmp + '/a'], stdout=subprocess.PIPE, text=True, env={**os.environ, 'DBUS_SESSION_BUS_ADDRESS': ''}); procs.append(pr); u = re.search(r'http://\S+', next(l for l in pr.stdout if 'http://' in l)).group(0); c = b.new_context(viewport={'width': 1380, 'height': 860}); p = c.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); opened = []; p.route('**/api/open', lambda r: (opened.append(r.request.post_data_json['url']), r.fulfill(json={'ok': True}))); start(p, u, 'Morag')
        p.evaluate("Panels.matrix()"); p.get_by_label('Your server').fill(S); p.get_by_role('button', name='Next').click(); p.get_by_role('button', name='Continue with Loch ID').click(); p.wait_for_timeout(1500); ok('the program opens your browser', lambda: until(lambda: opened)); o = '/'.join(u.split('/')[:3])
        def get(x):
            try: r = urllib.request.urlopen(x); return r.status, r.read().decode()
            except urllib.error.HTTPError as e: return e.code, e.read().decode()
        ok('a made-up address is refused', lambda: get(o + '/matrix/' + 'x' * 24 + '?loginToken=once-only')[0] == 403); ok('the real one works', lambda: 'close this tab' in get(opened[0])[1]); ok('and the window is signed in', lambda: expect(chan(p, 'Highland Crew')).to_be_visible(timeout=15000)); ok('but only once', lambda: get(urllib.parse.parse_qs(urllib.parse.urlsplit(opened[0]).query)['redirectUrl'][0] + '?loginToken=once-only')[0] == 403)
        p.evaluate("Mxs.drop(Mxs.all[0])"); ok('signing out tells the server', lambda: until(lambda: ('logout',) in hs.log)); ok('no errors', lambda: not errs or bool(print(errs))); b.close()
finally:
    for x in procs: x.kill()
print('\nAll good' if not bad else f'\n{len(bad)} went wrong: {bad}'); sys.exit(bool(bad))
