/* Finding people and staying connected, with no server of ours. (MIT)
   Everyone in a group knows its secret. Sealed notes signed by their sender go out over public Nostr relays and, with
   the Thistledown program, over the local network. They're only used to set up direct WebRTC connections, and to carry
   text for people whose networks won't allow one. Files, voice and video only ever go directly. */
'use strict';
const Relays = (() => {
  const KIND = 25118, all = new Map(), tags = new Map(), seen = new Set(), later = new Map(); let key = null, urls = []; // 20000 to 29999 are passed on, never stored
  const ask = ws => { if (ws.readyState === 1 && tags.size) ws.send(JSON.stringify(['REQ', 'edx', { kinds: [KIND], '#t': [...tags.keys()], limit: 1 }])); }, again = soon(() => { for (const w of all.values()) ask(w); }, 30);
  function connect(u, tries) {
    if (!urls.includes(u)) return; let ws; try { ws = new WebSocket(u); } catch { return; }
    ws.onopen = () => { if (!urls.includes(u)) return ws.close(); tries = 0; all.set(u, ws); ask(ws); tellAll('relays'); };
    ws.onmessage = e => { if (typeof e.data !== 'string' || e.data.length > 90000) return; let m; try { m = JSON.parse(e.data); } catch { return; } const v = m[2]; if (m[0] !== 'EVENT' || v?.kind !== KIND || typeof v.id !== 'string' || typeof v.content !== 'string' || v.pubkey === key.pub || seen.has(v.id)) return; seen.add(v.id); if (seen.size > 5000) seen.delete(seen.values().next().value); for (const t of v.tags || []) if (t[0] === 't') tags.get(t[1])?.(v.content); };
    ws.onclose = () => { if (all.get(u) === ws) all.delete(u); tellAll('relays'); clearTimeout(later.get(u)); later.set(u, setTimeout(() => { later.delete(u); connect(u, tries + 1); }, Math.min(300000, 3000 * 2 ** tries))); };
    ws.onerror = () => {};
  }
  /** The network came back or changed: whatever was waiting to try again does so now, and old lines are dropped. */
  const now = () => { for (const w of all.values()) w.close(); for (const [u, t] of later) { clearTimeout(t); later.delete(u); connect(u, 0); } };
  return {
    now, DEFAULT: PatchRelay.RELAYS, start(list) { key ||= new PatchRelay.Key(); const old = urls; urls = list; for (const [u, w] of all) if (!urls.includes(u)) w.close(); for (const u of urls) if (!old.includes(u)) connect(u, 0); },
    tag(t, f) { f ? tags.set(t, f) : tags.delete(t); again(); }, get up() { return all.size; },
    async say(tag, content) { const open = [...all.values()].filter(w => w.readyState === 1); if (!open.length) return 0; const v = { pubkey: key.pub, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [['t', tag]], content }, id = await sha(JSON.stringify([0, v.pubkey, v.created_at, v.kind, v.tags, v.content])), t = JSON.stringify(['EVENT', { id: hex(id), ...v, sig: await key.sign(id) }]); for (const w of open) w.send(t); return open.length; },
  };
})();

/** A sealed line for one secret, over relays and the local network at once. */
class Line {
  constructor(secret, heard) { this.secret = secret; this.heard = heard; }
  async start() { this.tag = hex(await sha('thistledown-tag:' + this.secret)).slice(0, 40); this.key = await aesKey(await sha('thistledown-seal:' + this.secret)); if (this.off) return; const f = via => async d => { let t; try { t = await unseal(this.key, d); } catch { return; } this.heard(t, via); }; Relays.tag(this.tag, f('relay')); if (Settings.lan) Core.tag(this.tag, f('lan')); }
  stop() { this.off = true; if (this.tag) { Relays.tag(this.tag, null); Core.tag(this.tag, null); } }
  async say(text) { if (!this.key || this.off) return 0; const d = await seal(this.key, text); let n = 0; if (Settings.lan && d.length < 58000 && Core.say({ op: 'lan.say', tag: this.tag, data: d })) n++; if (d.length < 60000) n += await Relays.say(this.tag, d).catch(() => 0); return n; }
}

const MAX_PEERS = 24, SKEW = 10 * 60e3;
/** Everyone in one group. hooks: presence() what to say about yourself, event(type, data) what happened. */
class Mesh {
  constructor(secret, hooks) { Object.assign(this, { secret, hooks }); this.id = b64(rnd(9)); this.peers = new Map(); this.people = new Map(); this.seen = new Map(); this.tries = new Map(); this.rates = new Map(); this.on = false; this.line = new Line(secret, (t, via) => this.hear(t, via).catch(() => {})); }
  /** Listens before it says hello, or the first answer would go past us. */
  async start() { this.on = true; await this.line.start(); await wait(250); if (!this.on) return; this.hello(); this.beat = setInterval(() => { this.hello(); this.prune(); }, 25000); this.first = [1500, 4000, 9000].map(t => setTimeout(() => this.hello(), t)); this.up = () => this.hello(); Wire.addEventListener('relays', this.soon = soon(this.up, 800)); Wire.addEventListener('core', this.soon); }
  async stop() { if (!this.on) return; await Promise.race([this.say('bye', {}), wait(400)]); this.on = false; clearInterval(this.beat); this.first?.forEach(clearTimeout); Wire.removeEventListener('relays', this.soon); Wire.removeEventListener('core', this.soon); this.line.stop(); for (const p of this.peers.values()) p.pc.close(); this.peers.clear(); this.people.clear(); }
  hello(to) { return this.say('hi', this.hooks.presence(), to, true); }

  /** Sends something signed. Groups hear it over every direct connection and pass it on; the long way round too when it's needed. */
  async say(kind, data, to, far) {
    if (!this.on) return 0; const m = { i: b64(rnd(9)), f: this.id, p: Me.pub, k: kind, t: Date.now(), d: JSON.stringify(data), ...(to ? { o: to } : {}) }; m.s = await Me.sign(this.words(m)); this.seen.set(m.i, m.t); const w = JSON.stringify(m); let n = 0;
    const one = to && far !== 'line' && this.peers.get(to); if (one?.up) { this.put(one, w); return 1; }
    if (!to) n = this.pass(w, null); if (far || to || this.apart()) n += await this.line.say(w); return n;
  }
  words(m) { return JSON.stringify(['edx1', this.line.tag, m.i, m.f, m.k, m.t, m.d, m.o || '']); }
  /** Is anybody here only reachable the long way round? Or nobody yet? */
  apart() { const now = Date.now(); return !this.people.size || [...this.people.entries()].some(([id, p]) => !this.peers.get(id)?.up && now - p.near > 60000); }
  put(p, w) { try { if (p.ctl.readyState === 'open' && p.ctl.bufferedAmount < 8e6) { p.ctl.send(w); return true; } } catch {} return false; }
  pass(w, except) { let n = 0; for (const [id, p] of this.peers) if (id !== except && p.up && this.put(p, w)) n++; return n; }
  /** Only for somebody directly connected, who has already proved who they are. */
  tell(id, m) { const p = this.peers.get(id); return !!p?.up && this.put(p, JSON.stringify(m)); }

  /** For a lot at once: waits until the last part has gone, so nothing is dropped and calls and new messages aren't held up. */
  pour(id, m) { const p = this.peers.get(id); if (!p?.up) return; p.pouring = (p.pouring || Promise.resolve()).then(async () => { while (p.up && p.ctl.bufferedAmount > 131072) await new Promise(r => { const t = setTimeout(f, 2000); function f() { clearTimeout(t); p.ctl.removeEventListener('bufferedamountlow', f); r(); } p.ctl.addEventListener('bufferedamountlow', f); }); if (p.up) this.tell(id, typeof m === 'function' ? m() : m); }).catch(e => console.warn('pour', e)); }

  async hear(text, via) {
    if (!this.on || text.length > 250000) return; const m = tame(text); if (!plainObj(m)) return;
    if (m.i === undefined) return this.peers.get(via)?.up && this.direct(via, m);
    if (![m.i, m.f, m.p, m.k, m.d, m.s].every(x => typeof x === 'string') || m.f === this.id || m.i.length > 20 || m.f.length > 20 || !PUB.test(m.p) || !Number.isFinite(m.t) || Math.abs(Date.now() - m.t) > SKEW || this.seen.has(m.i)) return; this.seen.set(m.i, m.t);
    if (!await Me.check(m.p, m.s, this.words(m)) || this.hooks.barred(m.p)) return;
    const now = Date.now(), r = this.rates.get(m.p) || { t: now, n: 0 }; if (now - r.t > 10000) { r.t = now; r.n = 0; } this.rates.set(m.p, r); if (++r.n > 120) return; // a flood stops here
    if (m.o && m.o !== this.id) return; const d = tame(m.d), far = via === 'relay' || via === 'lan'; if (!far && !m.o) this.pass(text, via);
    if (!plainObj(d)) return; if (m.k === 'bye') { this.people.delete(m.f); this.drop(m.f); return this.hooks.event('people'); }
    let who = this.people.get(m.f); const fresh = !who; if (!who) { if (this.people.size > 2000) return; this.people.set(m.f, who = { pub: m.p, near: 0, state: {}, since: now }); } if (who.pub !== m.p) return; who.at = now; if (!far) who.near = now;
    if (m.k === 'hi') { if (!(who.t > m.t)) { who.t = m.t; who.state = d; this.hooks.event('people'); } if (fresh && !m.o) setTimeout(() => this.on && this.hello(m.f), Math.random() * 400); if (far) this.reach(m.f, m.p); }
    else if (m.k === 'sig') await this.signal(m.f, m.p, d); else this.hooks.event(m.k, d, who, m.f, via);
  }

  // ---- direct connections
  reach(id, pub) {
    if (this.peers.has(id) || this.peers.size >= MAX_PEERS || !window.RTCPeerConnection) return; const t = this.tries.get(id) || { n: 0, at: 0 }; if (Date.now() - t.at < (t.n > 3 ? 180000 : 12000)) return;
    if (this.id > id) return; t.n++; t.at = Date.now(); this.tries.set(id, t); const p = this.make(id, pub); // the lower id calls, so both never do
    (async () => { await p.pc.setLocalDescription(await p.pc.createOffer()); await this.gathered(p.pc); for (let n = 0; n < 4 && this.on && this.peers.get(id) === p && p.pc.signalingState === 'have-local-offer'; n++) { await this.say('sig', { sdp: p.pc.localDescription }, id); await wait(3000 + n * 2000); } })()
     .catch(() => this.drop(id, p));
  }
  gathered(pc) { return pc.iceGatheringState === 'complete' ? 0 : new Promise(r => { const t = setTimeout(r, 2500); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); }); }
  /** In a call, each side says it's there every second. The browser alone takes seven seconds to notice a dead line. */
  beat1(id) { const p = this.peers.get(id); if (!p?.up) return; this.tell(id, { k: 'pulse' }); if (p.pulse && !p.ill && !p.asking && Date.now() - p.pulse > 2400) { p.asking = true; this.flows(p).then(y => { p.asking = false; if (!y && Date.now() - p.pulse > 2400) this.sick(id, p, true); }); } }
  /** Is anything at all still coming in? A busy or sleeping window can be late with its pulse. */
  async flows(p) { const n = async () => { let x = 0; (await p.pc.getStats()).forEach(r => { if (r.type === 'candidate-pair') x += r.bytesReceived || 0; }); return x; }; try { const a = await n(); await wait(900); return await n() > a; } catch { return false; } }
  /** A connection that has gone quiet: look for a new way through, such as from Wi-Fi to mobile data, without hanging up.
      The old way may be gone, so this is agreed over the relays. */
  sick(id, p, sure) {
    if (p.ill || !p.up) return; p.ill = Date.now(); this.hooks.event('people'); const go = () => { if (this.peers.get(id) !== p || !p.ill) return; const w = this.people.get(id), lost = Date.now() - p.ill; if (lost > 17000 && w && Date.now() - w.at > 15000) { this.drop(id, p); return this.lapse(id); } if (lost > 25000) return this.drop(id, p); this.mend(id, p).catch(e => console.warn('mend', e)); p.cure = setTimeout(go, 6000); }; p.cure = setTimeout(go, sure ? 0 : 1200);
  }
  well(p) { if (!p.ill) return; p.ill = 0; clearTimeout(p.cure); this.hooks.event('people'); }
  async mend(id, p) { if (this.id > id) return this.say('sig', { mend: 'please' }, id, 'line'); if (Date.now() - (p.mendAt || 0) < 4500) return; p.mendAt = Date.now(); return this.turn(p, async () => { const n = p.offered = b64(rnd(6)), o = await p.pc.createOffer({ iceRestart: true }), new_ = this.fresh(p.pc); await p.pc.setLocalDescription(o); this.unanswered(p, n, 9000); await new_; await this.say('sig', { mend: n, sdp: p.pc.localDescription }, id, 'line'); }); }
  async mended(id, pub, d) {
    const p = this.peers.get(id); if (!p?.up || p.pub !== pub) return; if (d.mend === 'please') { if (this.id < id) { this.sick(id, p); await this.mend(id, p); } return; }
    if (d.sdp?.type === 'offer' && this.id > id) await this.turn(p, async () => { await p.pc.setRemoteDescription(Mesh.agree(p.pc, d.sdp)); const new_ = this.fresh(p.pc); await p.pc.setLocalDescription(); await new_; await this.say('sig', { mend: d.mend, sdp: p.pc.localDescription }, id, 'line'); }); else if (d.sdp?.type === 'answer' && this.id < id) await this.turn(p, async () => { if (d.mend === p.offered && p.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription(d.sdp); });
  }
  /** Waits for new routes. Asked before they're looked for: the browser still says it's done with the old ones. */
  fresh(pc, most = 1500) { return new Promise(r => { const t = setTimeout(r, most); pc.addEventListener('icecandidate', function f(e) { if (e.candidate) return; clearTimeout(t); pc.removeEventListener('icecandidate', f); r(); }); }); }
  async signal(id, pub, d) {
    if (d.mend) return this.mended(id, pub, d);
    if (d.sdp?.type === 'offer') { if (this.id < id) return; const old = this.peers.get(id); if (old?.up) return; if (old?.offer === d.sdp.sdp) { if (old.pc.signalingState === 'stable' && old.pc.localDescription) await this.say('sig', { sdp: old.pc.localDescription }, id); return; } if (old) this.drop(id, old); if (this.peers.size >= MAX_PEERS) return; const p = this.make(id, pub); p.offer = d.sdp.sdp; await p.pc.setRemoteDescription(d.sdp); await p.pc.setLocalDescription(); await this.gathered(p.pc); await this.say('sig', { sdp: p.pc.localDescription }, id); }
    else if (d.sdp?.type === 'answer') { const p = this.peers.get(id); if (p && p.pub === pub && p.pc.signalingState === 'have-local-offer' && !p.up) await p.pc.setRemoteDescription(d.sdp); }
  }
  /** One step at a time. If two overlapped, an answer could be replaced before it was sent, and one side would wait for ever. */
  turn(p, f) { const r = (p.steps || Promise.resolve()).then(f); p.steps = r.catch(() => {}); return r; }
  /** An offer nobody answered is taken back. The browser then asks for a new one, if it still needs it. */
  unanswered(p, n, ms) { setTimeout(() => this.turn(p, async () => { if (p.up && p.offered === n && p.pc.signalingState === 'have-local-offer') await p.pc.setLocalDescription({ type: 'rollback' }); }).catch(() => {}), ms); }
  make(id, pub) {
    const pc = new RTCPeerConnection({ iceServers: Settings.ice(), iceTransportPolicy: Settings.v.hide && Settings.v.turn?.urls ? 'relay' : 'all' }), p = { id, pub, pc, up: false, polite: this.id > id, streams: {} }; this.peers.set(id, p);
    p.ctl = pc.createDataChannel('ctl', { negotiated: true, id: 0 }); p.bin = pc.createDataChannel('bin', { negotiated: true, id: 1 }); p.bin.binaryType = 'arraybuffer'; p.bin.bufferedAmountLowThreshold = 1 << 20; p.ctl.bufferedAmountLowThreshold = 65536;
    p.ctl.onopen = () => { p.up = true; this.tries.delete(id); const w = this.people.get(id); if (w) w.near = Date.now(); this.hooks.event('up', null, null, id); this.hello(id); this.hooks.event('people'); };
    p.ctl.onmessage = e => { if (typeof e.data === 'string') { const w = this.people.get(id); if (w) w.at = w.near = Date.now(); this.hear(e.data, id).catch(x => console.warn('peer', x)); } };
    p.bin.onmessage = e => { if (e.data instanceof ArrayBuffer) this.hooks.event('bytes', e.data, null, id); };
    p.ctl.onclose = () => this.drop(id, p); pc.onconnectionstatechange = () => { const s = pc.connectionState; if (s === 'closed' || (s === 'failed' && !p.ill)) this.drop(id, p); else if (s === 'connected') this.well(p); else if (s === 'disconnected') this.sick(id, p); };
    // once connected, adding a microphone or camera is agreed over the connection itself ("perfect negotiation")
    pc.onnegotiationneeded = async () => { const t = Date.now(); if (p.polite) { await wait(250); if (p.took >= t) return; } this.turn(p, async () => { if (!p.up || pc.signalingState !== 'stable') return; const n = p.offered = b64(rnd(6)); await pc.setLocalDescription(); this.tell(id, { k: 'sdp', sdp: pc.localDescription, n }); this.unanswered(p, n, 8000); }).catch(e => console.warn(e)); }; // the polite side waits a moment, as both often start at once. If anything is still needed after that, the browser asks again
    pc.onicecandidate = e => { if (p.up && e.candidate) this.tell(id, { k: 'ice', c: e.candidate }); };
    pc.ontrack = e => this.hooks.event('track', e, null, id);
    setTimeout(() => { if (!p.up) this.drop(id, p); }, 25000); return p;
  }
  async direct(id, m) {
    const p = this.peers.get(id); if (!p) return;
    if (m.k === 'sdp') await this.turn(p, async () => { const clash = m.sdp.type === 'offer' && p.pc.signalingState !== 'stable'; p.skip = !p.polite && clash; if (p.skip || (m.sdp.type === 'answer' && (p.pc.signalingState !== 'have-local-offer' || (m.re && m.re !== p.offered)))) return; try { await p.pc.setRemoteDescription(Mesh.agree(p.pc, m.sdp)); } catch (e) { if (m.sdp.type === 'offer') { console.warn('refused', e); return this.drop(id, p); } throw e; } p.took = Date.now(); if (m.sdp.type === 'offer') { await p.pc.setLocalDescription(); this.tell(id, { k: 'sdp', sdp: p.pc.localDescription, re: m.n }); } });
    else if (m.k === 'ice') await this.turn(p, async () => { try { await p.pc.addIceCandidate(m.c); } catch (e) { if (!p.skip) throw e; } });
    else if (m.k === 'pulse') { p.pulse = Date.now(); if (p.ill && p.pc.connectionState === 'connected') this.well(p); }
    else this.hooks.event('direct', m, this.people.get(id) || { pub: p.pub, state: {} }, id);
  }
  drop(id, only) { const p = this.peers.get(id); if (!p || (only && p !== only)) return; this.peers.delete(id); const was = p.up; p.up = false; clearTimeout(p.cure); p.pc.close(); if (this.on && this.people.has(id)) setTimeout(() => this.on && this.people.has(id) && !this.peers.has(id) && (this.id < id ? this.reach(id, p.pub) : this.hello(id)), was ? 1000 : 12500); if (was) setTimeout(() => this.lapse(id), 15000); this.hooks.event('down', null, null, id); this.hooks.event('people'); }
  /** Their window vanished without a goodbye: anybody still there would have answered by now. */
  lapse(id) { const w = this.people.get(id); if (this.on && w && !this.peers.get(id)?.up && Date.now() - w.at > 12000) { this.people.delete(id); this.hooks.event('people'); } }
  /** The network changed: try everybody again now. */
  again() { if (!this.on) return; for (const p of this.peers.values()) p.mendAt = 0; this.tries.clear(); for (const [id, p] of this.peers) if (p.up && p.pc.connectionState !== 'connected') this.sick(id, p); this.hello(); }
  prune() { const now = Date.now(); let n = 0; for (const [id, w] of this.people) if (!this.peers.get(id)?.up && now - w.at > 80000) { this.people.delete(id); n++; } for (const [i, t] of this.seen) if (now - t > 2 * SKEW) this.seen.delete(i); if (n) this.hooks.event('people'); }
  /** Everybody here, once each, with their liveliest device. */
  here() { const o = new Map(); for (const [id, w] of this.people) { const e = o.get(w.pub); if (!e || w.state.voice || (!e.state.voice && w.at > e.at)) o.set(w.pub, { ...w, id, direct: !!this.peers.get(id)?.up }); } return o; }
}
/** Browsers number the extras of a stream (how loud it is, when it was sent...) each in their own way, and Chrome refuses an
    offer that gives a number a new meaning, as Firefox's can. An extra whose number is taken is left out: calls work without. */
Mesh.agree = (pc, d) => {
  if (d?.type !== 'offer' || typeof d.sdp !== 'string') return d; const ours = new Map(), rule = /^a=extmap:(\d+)(?:\/\w+)? (\S+)/; for (const x of [pc.currentLocalDescription, pc.currentRemoteDescription, pc.pendingLocalDescription]) for (const l of x?.sdp.split('\r\n') || []) { const m = rule.exec(l); if (m) ours.set(m[1], (ours.get(m[1]) || new Set()).add(m[2])); }
  return { type: 'offer', sdp: d.sdp.split('\r\n').filter(l => { const m = rule.exec(l), o = m && ours.get(m[1]); return !o || (o.size === 1 && o.has(m[2])); }).join('\r\n') };
};
/** Can devices on other networks reach this one? Asks two address servers what they see. A network that answers with a
    different door each time ("strict") only connects to people whose own network is easy to reach. */
Mesh.test = async (ice = Settings.ice()) => {
  if (!window.RTCPeerConnection) return { kind: 'none', turn: null };
  const pc = new RTCPeerConnection({ iceServers: ice }), doors = new Map(); let turn = false; pc.createDataChannel('t');
  pc.onicecandidate = e => { const c = e.candidate; if (!c?.candidate) return; if (c.type === 'relay') turn = true; if (c.type === 'srflx' && c.protocol === 'udp') { const k = [c.address, c.relatedAddress, c.relatedPort].join(); doors.set(k, (doors.get(k) || new Set()).add(c.port)); } };
  try { await pc.setLocalDescription(await pc.createOffer()); await new Promise(r => { const t = setTimeout(r, 9000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); setTimeout(r, 50); } }; }); } finally { pc.close(); }
  return { kind: !doors.size ? 'blocked' : [...doors.values()].some(s => s.size > 1) ? 'strict' : 'open', turn: ice.some(s => [s.urls].flat().some(u => /^turns?:/.test(u))) ? turn : null };
};
Mesh.verdict = r => (r.turn ? 'Your TURN server answers, so calls and files can always get through. ' : r.turn === false ? 'Your TURN server didn\'t answer. Check its address, user and password. ' : '') + ({ open: 'This network is good for direct connections.', strict: 'This network is strict. Calls and files reach most people at home, but not someone on another strict network.', blocked: 'This network blocks direct connections to other networks. Text still works.', none: 'This browser can\'t make direct connections. Text still works.' })[r.kind] + (r.turn === null && (r.kind === 'strict' || r.kind === 'blocked') ? ' A TURN server would fix that.' : '');
addEventListener('pagehide', () => { for (const s of globalThis.Spaces?.all || []) s.mesh.say('bye', {}); });
