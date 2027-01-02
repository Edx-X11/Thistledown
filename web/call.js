/* Voice, video and screen sharing, straight between the people in the call. (MIT) */
'use strict';
const Calls = { boost: new WeakMap(), now: null, muted: false, deaf: false, held: false, vol: {}, ctx: null, sound() { this.ctx ||= new AudioContext(); if (this.ctx.state === 'suspended') this.ctx.resume(); return this.ctx; } };
/** Little tones for joining, leaving, messages and ringing. */
const Beep = { play(notes, vol = .06) { if (!Settings.v.sounds) return; try { const c = Calls.sound(); let t = c.currentTime + .02; for (const [f, d] of notes) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .015); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + .02); t += d * .7; } } catch {} }, in: () => Beep.play([[440, .12], [660, .16]]), out: () => Beep.play([[560, .12], [390, .16]]), msg: () => Beep.play([[740, .1], [880, .12]], .04), ring: () => Beep.play([[523, .2], [659, .2], [784, .35]], .08) };

class Call {
  constructor(space) { this.space = space; this.at = null; this.mine = {}; this.theirs = new Map(); this.map = new Map(); this.senders = new Map(); this.levels = new Map(); this.viewers = new Set(); this.watching = new Set(); this.passed = new Set(); this.live = new Set(); this.keeps = new Set(); }
  /** pick: this app says whose screen it's watching, so a screen only goes to people who are. */
  state() { return { pick: 1, keep: 1, c: this.at, mute: Calls.muted, deaf: Calls.deaf, cam: !!this.mine.cam, screen: !!this.mine.screen, since: this.since }; }
  /** Who's in a voice channel, by what they say about themselves. */
  in(c) { return this.space.people().filter(p => p.on && (p.me ? this.at === c : p.voice?.c === c)); }
  get peers() { return [...this.space.mesh.people].filter(([, w]) => w.state.voice?.c === this.at).map(([id]) => id); }
  async mic() { const a = { echoCancellation: true, noiseSuppression: Settings.v.noise, autoGainControl: true, ...(Settings.v.mic ? { deviceId: { ideal: Settings.v.mic } } : {}) }; const m = await navigator.mediaDevices.getUserMedia({ audio: a }); m.getAudioTracks()[0]?.addEventListener('ended', () => this.unplugged(m)); return m; }
  /** The microphone was pulled out: carry on with another, or say so. */
  async unplugged(m) { if (!this.at || this.mine.mic !== m) return; await wait(400); try { await this.swapMic(); toast('That microphone went away, so you\'re on another one now.', null, 8000); } catch { if (this.mine.mic === m) { delete this.mine.mic; this.levels.get(Me.pub)?.stop(); this.levels.delete(Me.pub); this.share(); toast('Your microphone went away. Plug one in, and you\'ll be heard again.', null, 9000); } } }
  /** A microphone appeared while we had none. */
  async plugged() { if (this.at && !this.mine.mic && !this.trying) { this.trying = true; try { await this.swapMic(); toast('Your microphone works again'); } catch {} finally { this.trying = false; } } }
  async join(c) {
    if (this.at === c) return; if (!navigator.mediaDevices) throw new Error('This browser can\'t use a microphone here.'); if (Calls.now) await Calls.now.leave(); Calls.sound(); Calls.held = false; let m = null;
    try { m = await this.mic(); } catch (e) { toast(e.name === 'NotAllowedError' ? 'The microphone isn\'t allowed, so you can listen but not talk. You can allow it in the browser\'s settings for this page.' : 'No microphone was found, so you can only listen.', null, 9000); }
    this.at = c; this.since = Date.now(); Calls.now = this; clearInterval(this.pulse); this.pulse = setInterval(() => { for (const id of this.peers) this.space.mesh.beat1(id); if (++this.ticks % 4 === 0) this.weigh(); }, 1000); this.ticks = 0; if (m) { this.mine.mic = m; this.watch(Me.pub, m); } this.gate(); Beep.in(); await this.space.mesh.hello(); this.check(); tellAll('call');
    if (this.space.dm && !this.peers.length) { this.ringing = setInterval(() => { if (this.peers.length || Date.now() - this.since > 45000) return clearInterval(this.ringing); this.space.mesh.say('ring', { c }, undefined, true); Beep.ring(); }, 3000); this.space.mesh.say('ring', { c }, undefined, true); Beep.ring(); }
  }
  async leave() { if (!this.at) return; Calls.whisper = null; clearInterval(this.ringing); clearInterval(this.pulse); for (const p of this.space.mesh.peers.values()) p.pulse = 0; this.at = null; if (Calls.now === this) Calls.now = null; for (const s of Object.values(this.mine)) s.getTracks().forEach(t => t.stop()); this.mine = {}; for (const id of [...this.live]) this.part(id); for (const l of this.levels.values()) l.stop(); this.levels.clear(); this.watching.clear(); this.viewers.clear(); this.passed.clear(); Beep.out(); tellAll('call'); await this.space.mesh.hello(); }
  /** Somebody's ringing in a conversation. */
  rung(who, d) { if (!this.space.dm || who.pub !== this.space.d.with || this.at || Calls.now) return; clearTimeout(this.bell); const fresh = !this.ringer; this.ringer = d.c; this.bell = setTimeout(() => { this.ringer = null; tellAll('call'); }, 7000); if (Me.p.status !== 'busy') Beep.ring(); if (fresh) { tellAll('call'); tellAll('ringing', this.space); } }
  decline() { this.ringer = null; clearTimeout(this.bell); tellAll('call'); }

  /** Push to talk, mute and deafen all end here. */
  gate() { const on = !Calls.muted && !Calls.deaf && (!Settings.v.ptt || Calls.held); this.mine.mic?.getAudioTracks().forEach(t => t.enabled = on); this.hush(); }
  /** Whispering: only one person gets the microphone, and everybody else gets nothing at all. */
  hush() { if (Calls.whisper && !this.peers.some(id => this.space.mesh.people.get(id)?.pub === Calls.whisper)) Calls.whisper = null; for (const id of this.live) this.put(id, 'mic', 'audio', this.hears(id)); }
  hears(id) { const t = this.mine.mic?.getAudioTracks()[0]; return !Calls.whisper || this.space.mesh.people.get(id)?.pub === Calls.whisper ? t || null : null; }
  whisper(pub) { Calls.whisper = Calls.whisper === pub ? null : pub; this.hush(); tellAll('call'); }
  async show(what, opt = {}) {
    if (this.mine[what]) { this.mine[what].getTracks().forEach(t => t.stop()); delete this.mine[what]; }
    else {
      let s; try { s = what === 'cam' ? await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...(Settings.v.cam ? { deviceId: { ideal: Settings.v.cam } } : {}) } }) : await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: opt.fps || 30 }, ...(opt.high ? { height: { ideal: opt.high } } : {}) }, audio: true }); } catch (e) { if (what === 'screen' && e.name === 'NotAllowedError') return; throw new Error(e.name === 'NotAllowedError' ? 'The camera isn\'t allowed. You can allow it in the browser\'s settings for this page.' : what === 'cam' ? 'No camera was found.' : 'This device can\'t share its screen.'); }
      if (!this.at) { s.getTracks().forEach(t => t.stop()); return; } this.mine[what] = s; const v = s.getVideoTracks()[0]; if (what === 'screen') v.contentHint = opt.fps > 30 ? 'motion' : 'detail'; this.rate = opt.rate || 6e6; v.onended = () => { if (this.mine[what] === s) { delete this.mine[what]; this.share(); } };
    } this.share();
  }
  share() { for (const id of this.peers) this.sync(id); this.space.mesh.hello(); tellAll('call'); }
  async swapMic() { if (!this.at) return; const s = await this.mic(); this.mine.mic?.getTracks().forEach(t => t.stop()); this.mine.mic = s; this.watch(Me.pub, s); this.gate(); this.share(); }

  /** Makes one person's connection carry exactly what we're sharing now. Each thing we share gets its own place on the
      connection the first time, and keeps it: turning it off, leaving and coming back need nothing agreed again. */
  sync(id) {
    const p = this.space.mesh.peers.get(id); if (!p?.up) return; if (this.space.mesh.people.get(id)?.state.voice?.keep) this.keeps.add(id); const have = this.senders.get(id) || new Map(), in_ = !!this.at && this.peers.includes(id); this.senders.set(id, have); in_ ? this.live.add(id) : this.live.delete(id); const map = {};
    for (const what of ['mic', 'cam', 'screen']) { const s = this.mine[what], on = in_ && s && (what !== 'screen' || this.sees(id)); for (const kind of ['audio', 'video']) { const t = s?.getTracks().find(t => t.kind === kind) || null; this.put(id, what, kind, !on ? null : what === 'mic' ? this.hears(id) : t, s, on && !!t); } if (s) map[have.get(what)?.as.id || s.id] = what; }
    this.space.mesh.tell(id, { k: 'tracks', map, watch: this.watching.has(id) }); this.listen(id);
  }
  put(id, what, kind, t, s = this.mine[what], need = !!t) {
    const p = this.space.mesh.peers.get(id), have = this.senders.get(id); if (!p || !have) return; let o = have.get(what), x = o?.[kind];
    if (x) { if (need || this.keeps.has(id) || what === 'mic' && this.live.has(id) && s) { if (x.track !== t) x.replaceTrack(t).catch(() => {}); } else { try { p.pc.removeTrack(x); } catch {} delete o[kind]; if (!o.audio && !o.video) have.delete(what); return; } if (!t) return; }
    else { const real = s?.getTracks().find(t => t.kind === kind); if (!need || !real) return; if (!o) have.set(what, o = { as: new MediaStream() }); x = o[kind] = p.pc.addTrack(real, o.as); if (!t) x.replaceTrack(null).catch(() => {}); }
    this.first(x, what); if (kind === 'video') setTimeout(() => { try { const q = x.getParameters(); if (q.encodings?.length) { q.encodings[0].maxBitrate = what === 'screen' ? this.rate || 6e6 : Math.max(4e5, 2e6 / Math.max(1, this.peers.length / 2)); x.setParameters(q).catch(() => {}); } } catch {} }, 1500);
  }
  /** On a weak line sound goes first, then the screen, then faces. */
  first(x, what) { setTimeout(() => { try { const q = x.getParameters(); if (!q.encodings?.length) return; const p = what === 'mic' || x.track?.kind === 'audio' ? 'high' : what === 'screen' ? 'medium' : 'low'; for (const e of q.encodings) { e.priority = p; e.networkPriority = p; } x.setParameters(q).catch(() => {}); } catch {} }, 900); }
  /** How good each line is, from what gets lost and how long it takes. */
  async weigh() {
    for (const id of this.peers) { const p = this.space.mesh.peers.get(id); if (!p?.up) continue; let got = 0, lost = 0, rtt = 0; try { (await p.pc.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') { got += r.packetsReceived; lost += Math.max(0, r.packetsLost); } if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') rtt = r.currentRoundTripTime || 0; }); } catch { continue; } const w = p.was || { got, lost }, g = got - w.got, l = lost - w.lost; p.was = { got, lost }; const poor = (g + l > 40 && l / (g + l) > .08) || rtt > .45; p.poor = poor ? Math.min(3, (p.poor || 0) + 1) : Math.max(0, (p.poor || 0) - 1); const say = p.poor >= 2 ? true : p.poor === 0 ? false : !!p.weak; if (say !== !!p.weak) { p.weak = say; tellAll('call'); } }
  }
  part(id) { const have = this.senders.get(id); this.live.delete(id); for (const what of ['mic', 'cam', 'screen']) for (const kind of ['audio', 'video']) if (have?.get(what)?.[kind]) this.put(id, what, kind, null, null, false); if (!this.keeps.has(id)) { this.senders.delete(id); this.theirs.delete(id); } this.levels.get(id)?.stop(); this.levels.delete(id); }
  /** Shows when they talk. */
  listen(id) { const s = this.at && this.live.has(id) && this.stream(id, 'mic'); if (s && this.levels.get(id)?.of !== s) { this.watch(id, s); const l = this.levels.get(id); if (l) l.of = s; } }
  meet(id) { if (this.at) this.check(); }
  lost(id) { this.live.delete(id); this.keeps.delete(id); this.viewers.delete(id); this.senders.delete(id); this.theirs.delete(id); this.map.delete(id); this.levels.get(id)?.stop(); this.levels.delete(id); tellAll('call'); }
  /** Compares who's in the channel with who we're connected to, whenever anybody comes or goes. */
  check() { if (!this.at) { if (this.was !== undefined) this.was = undefined; return; } const now = new Set(this.peers); for (const id of now) { if (!this.live.has(id)) this.sync(id); } for (const id of [...this.live]) if (!now.has(id)) this.part(id); if (Calls.whisper) this.hush(); this.screens(); const k = [...now].sort().join(); if (this.was !== undefined && this.was !== k) { now.size > this.was.split(',').filter(Boolean).length ? Beep.in() : Beep.out(); } if (this.was !== k) { this.was = k; tellAll('call'); } }
  names(id, map, watch) { if (!map || typeof map !== 'object') return; this.map.set(id, map); this.listen(id); const was = this.viewers.has(id); watch === true ? this.viewers.add(id) : this.viewers.delete(id); if (was !== this.viewers.has(id) && this.mine.screen) this.sync(id); tellAll('call'); }
  /** Does our screen go to them? To people who asked for it, and to older versions, which can't ask. */
  sees(id) { return this.viewers.has(id) || !this.space.mesh.people.get(id)?.state.voice?.pick; }
  /** Starts or stops watching somebody's screen. Nothing is sent to us until we ask. */
  look(id, on) { on ? (this.watching.add(id), this.passed.delete(id)) : (this.watching.delete(id), this.passed.add(id)); this.sync(id); tellAll('call'); }
  /** Between two friends a screen shows by itself. In a group it's up to you. Once somebody stops sharing, that's forgotten. */
  screens() { for (const id of this.peers) { const v = this.space.mesh.people.get(id)?.state.voice; if (v?.screen) { if (this.space.dm && !this.watching.has(id) && !this.passed.has(id) && this.space.mesh.peers.get(id)?.up) this.look(id, true); } else { this.passed.delete(id); if (this.watching.delete(id)) this.sync(id); } } for (const s of [this.watching, this.viewers]) for (const id of s) if (!this.space.mesh.people.has(id)) s.delete(id); }
  track(id, e) {
    const s = e.streams[0]; if (!s) return; const o = this.theirs.get(id) || { streams: new Map() }; this.theirs.set(id, o); o.streams.set(s.id, s); this.listen(id); s.onremovetrack = () => { if (!s.getTracks().length) o.streams.delete(s.id); tellAll('call'); }; tellAll('call');
  }
  stream(id, what) { const o = this.theirs.get(id), m = this.map.get(id) || {}; for (const [sid, s] of o?.streams || []) if (m[sid] === what && s.getTracks().length) return s; return null; }
  /** Lights somebody up while they talk. */
  watch(id, stream) { this.levels.get(id)?.stop(); try { const c = Calls.sound(), src = c.createMediaStreamSource(stream), a = c.createAnalyser(), b = new Uint8Array(256); a.fftSize = 512; src.connect(a); let on = false, last = 0; const t = setInterval(() => { a.getByteTimeDomainData(b); let m = 0; for (const x of b) m = Math.max(m, Math.abs(x - 128)); const live = m > 7 && (id !== Me.pub || this.mine.mic?.getAudioTracks()[0]?.enabled); if (live) last = Date.now(); const now = Date.now() - last < 350; if (now !== on) { on = now; tellAll('talking', { call: this, id, on }); } }, 90); this.levels.set(id, { stop: () => { clearInterval(t); src.disconnect(); }, get on() { return on; } }); } catch {} }
}
navigator.mediaDevices?.addEventListener?.('devicechange', () => Calls.now?.plugged());
