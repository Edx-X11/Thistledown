/* Files between people. A file is cut into pieces and named after the fingerprint of all of them, so it can come from
   anyone who has it, several at once, and a wrong piece is noticed straight away. (MIT) */
'use strict';
const PIECE = 262144, FRAME = 49152, MAX_FILE = 4e9, ROOT = /^[a-f0-9]{64}$/;
const Files = (() => {
  const urls = new Map(), busyNow = new Map(), jobs = new Map(); let turn = 1;
  const meta = root => Store.load('file.' + root, null);
  /** Takes a file in and gives back what others need to ask for it. */
  async function add(file, name = file.name, seen = () => {}) {
    if (file.size > MAX_FILE) throw new Error('Files can be up to 4 GB.'); if (!file.size) throw new Error(`"${name}" is empty.`);
    const n = Math.ceil(file.size / PIECE), sums = new Uint8Array(n * 32), slice = i => file.slice(i * PIECE, (i + 1) * PIECE).arrayBuffer().then(b => new Uint8Array(b));
    for (let i = 0; i < n; i++) { sums.set(await sha(await slice(i)), i * 32); seen((i + 1) / n / 2); }
    const root = hex(await sha(sums)); if (!(await meta(root))?.done) { await Store.piece.put(root, 0, sums); for (let i = 0; i < n; i++) { await Store.piece.put(root, i + 1, await slice(i)); seen(.5 + (i + 1) / n / 2); } await Store.save('file.' + root, { size: file.size, n, done: true }); }
    return { root, size: file.size, name: oneLine(name, 120) || 'file', type: kind(file.type) };
  }
  const kind = t => /^[a-z]+\/[a-z0-9.+-]{1,60}$/i.test(t || '') ? t.toLowerCase() : 'application/octet-stream';
  const good = f => f && ROOT.test(f.root) && Number.isInteger(f.size) && f.size > 0 && f.size <= MAX_FILE && typeof f.name === 'string';
  const have = async root => !!(await meta(root))?.done;
  async function blob(f) { const m = await meta(f.root); if (!m?.done) return null; const parts = []; for (let i = 0; i < m.n; i++) { const p = await Store.piece.get(f.root, i + 1); if (!p) { await Store.save('file.' + f.root, { ...m, done: false }); return null; } parts.push(p); } return new Blob(parts, { type: kind(f.type) }); }
  /** An address for showing it here. Only for kinds that can't run anything. */
  async function url(f) { let u = urls.get(f.root); if (u) return u; const b = await blob({ ...f, type: shown(f) ? f.type : 'application/octet-stream' }); if (!b) return null; u = URL.createObjectURL(b); urls.set(f.root, u); return u; }
  const shown = f => { const t = kind(f.type); return /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(t) ? 'image' : /^video\/(mp4|webm|ogg|quicktime)$/.test(t) ? 'video' : /^audio\/(mpeg|mp4|ogg|webm|wav|x-wav|flac|aac|x-m4a)$/.test(t) ? 'audio' : ''; };
  async function keepCopy(f) { const b = await blob(f); if (!b) throw new Error('That file isn\'t here yet.'); const u = URL.createObjectURL(new Blob([b], { type: 'application/octet-stream' })), a = h('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }

  /** Keeps a copy of something that came from a Matrix server, which has no pieces or fingerprints of its own. */
  async function keepAs(root, b) { const n = Math.ceil(b.size / PIECE) || 1; for (let i = 0; i < n; i++) await Store.piece.put(root, i + 1, new Uint8Array(await b.slice(i * PIECE, (i + 1) * PIECE).arrayBuffer())); await Store.save('file.' + root, { size: b.size, n, done: true }); }

  /** Fetches a file from whoever in this space has it. Several asks for the same one share the work. */
  function get(space, f) { if (space.fetchFile) { let j = jobs.get(f.root); if (!j) { j = { f, done: 0, n: 1 }; j.promise = space.fetchFile(f).finally(() => { jobs.delete(f.root); tellAll('file', f.root); }); jobs.set(f.root, j); } return j.promise; } if (!good(f)) return Promise.reject(new Error('That file\'s details are damaged.')); let j = jobs.get(f.root); if (!j) { j = { f, done: 0, n: Math.ceil(f.size / PIECE), from: new Map(), space }; j.promise = fetchAll(j).finally(() => { jobs.delete(f.root); tellAll('file', f.root); }); jobs.set(f.root, j); } return j.promise; }
  async function fetchAll(j) {
    const { f, space } = j; if (await have(f.root)) return; let sums = null; const m = space.mesh, need = [], flying = new Map(); let next = 0, failed = null, wake = () => {};
    j.man = async (id, d) => { if (!d.has) return; if (!sums) { const s = unb64(d.sums || ''); if (s.length !== j.n * 32 || hex(await sha(s)) !== f.root) return; if (!sums) { sums = s; await Store.piece.put(f.root, 0, sums); const old = await meta(f.root); for (let i = 0; i < j.n; i++) if (old && await Store.piece.get(f.root, i + 1)) j.done++; else need.push(i); if (!old) await Store.save('file.' + f.root, { size: f.size, n: j.n, done: false }); j.ready = true; } } while (!j.ready) await wait(20); j.from.set(id, 0); wake(); };
    const askAll = () => { for (const [id, p] of m.peers) if (p.up && !j.from.has(id)) m.tell(id, { k: 'need', root: f.root, sums: !sums }); }; askAll(); const nag = setInterval(askAll, 4000), begun = Date.now(); let moved = Date.now();
    try {
      while (!(j.ready && j.done >= j.n)) {
        for (const [id, n] of j.from) { const p = m.peers.get(id); if (!p?.up) { j.from.delete(id); for (const [r, x] of flying) if (x.id === id) { flying.delete(r); busyNow.delete(r); need.unshift(x.i); } continue; } for (let k = n; k < 6 && need.length; k++) { const i = need.shift(), r = turn++ >>> 0, len = Math.min(PIECE, f.size - i * PIECE), x = { id, i, buf: new Uint8Array(len), got: 0, at: Date.now() }; flying.set(r, x); j.from.set(id, j.from.get(id) + 1);
          busyNow.set(r, { id, put: async (off, b) => { if (off + b.length > len) return; x.buf.set(b, off); x.got += b.length; x.at = moved = Date.now(); if (x.got < len) return; busyNow.delete(r); flying.delete(r); j.from.set(id, Math.max(0, (j.from.get(id) || 1) - 1)); const s = await sha(x.buf); if (s.some((v, q) => v !== sums[i * 32 + q])) { j.from.delete(id); need.unshift(i); return wake(); } try { await Store.piece.put(f.root, i + 1, x.buf); } catch (e) { failed = e; } j.done++; tellAll('progress', j); wake(); } }); m.tell(id, { k: 'piece', root: f.root, n: i, r }); } }
        for (const [r, x] of flying) if (Date.now() - x.at > 20000) { flying.delete(r); busyNow.delete(r); need.unshift(x.i); j.from.delete(x.id); }
        if (failed) throw failed; if (Date.now() - moved > (j.from.size ? 45000 : 20000)) throw new Error(j.from.size ? 'It stopped coming. Try again in a moment.' : 'Nobody who has this file is connected directly right now.'); await Promise.race([new Promise(r => wake = r), wait(1000)]);
      }
      await Store.save('file.' + f.root, { size: f.size, n: j.n, done: true });
    } finally { clearInterval(nag); for (const r of flying.keys()) busyNow.delete(r); }
  }
  /** Answers someone who asks. Only for files that were shared in the same space. */
  async function asked(space, id, m) {
    if (m.k === 'need') { if (!ROOT.test(m.root)) return; const x = space.roots.has(m.root) && await have(m.root); space.mesh.tell(id, { k: 'man', root: m.root, has: x, ...(x && m.sums ? { sums: b64(await Store.piece.get(m.root, 0)) } : {}) }); }
    else if (m.k === 'man') jobs.get(m.root)?.man?.(id, m);
    else if (m.k === 'piece') {
      if (!space.roots.has(m.root) || !Number.isInteger(m.n) || m.n < 0 || !Number.isInteger(m.r)) return; const p = space.mesh.peers.get(id), b = await Store.piece.get(m.root, m.n + 1); if (!p || !b) return;
      for (let o = 0; o < b.length; o += FRAME) { if (p.bin.bufferedAmount > 4 << 20) await new Promise(r => { const f = () => { p.bin.removeEventListener('bufferedamountlow', f); r(); }; p.bin.addEventListener('bufferedamountlow', f); setTimeout(f, 15000); }); if (!p.up || p.bin.readyState !== 'open') return; const part = b.subarray(o, o + FRAME), x = new Uint8Array(8 + part.length), v = new DataView(x.buffer); v.setUint32(0, m.r); v.setUint32(4, o); x.set(part, 8); p.bin.send(x); }
    }
  }
  function bytesIn(id, buf) { if (buf.byteLength < 9) return; const v = new DataView(buf), x = busyNow.get(v.getUint32(0)); if (x?.id === id) x.put(v.getUint32(4), new Uint8Array(buf, 8)); }

  // ---- pictures
  const canvas = (w, hh) => Object.assign(document.createElement('canvas'), { width: w, height: hh });
  async function fit(file, size, square) { const i = await createImageBitmap(file), s = square ? Math.min(i.width, i.height) : 0, k = Math.min(1, size / (s || Math.max(i.width, i.height))), c = square ? canvas(size, size) : canvas(Math.max(1, Math.round(i.width * k)), Math.max(1, Math.round(i.height * k))), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (square) g.drawImage(i, (i.width - s) / 2, (i.height - s) / 2, s, s, 0, 0, size, size); else g.drawImage(i, 0, 0, c.width, c.height); return { c, w: i.width, h: i.height }; }
  const small = (c, max) => { for (const q of [.85, .7, .5, .35, .2]) { const u = c.toDataURL('image/webp', q); if (u.length <= max) return u; const j = c.toDataURL('image/jpeg', q); if (j.length <= max) return j; } return null; };
  /** A picture small enough to travel inside a message. A moving GIF also goes along as a file. */
  async function pic(file, size, max = 8000) { if (!/^image\//.test(file.type)) throw new Error('Choose a picture: PNG, JPEG, WebP or GIF.'); let d = null, px = size; while (!d && px >= 24) { d = small((await fit(file, px, true)).c, max); px = Math.round(px * .75); } if (!d) throw new Error('That picture couldn\'t be made small enough.'); const o = { d }; if (file.type === 'image/gif') { if (file.size > 3e6) throw new Error('Moving pictures here can be up to 3 MB.'); o.f = await add(file); } return o; }
  const goodPic = p => p && typeof p.d === 'string' && p.d.length <= 12000 && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(p.d) ? { d: p.d, ...(good(p.f) && p.f.size <= 3e6 && p.f.type === 'image/gif' ? { f: p.f } : {}) } : null;
  /** Photos lose where and when they were taken, unless you turned that off. */
  async function clean(file) { if (!Settings.strip || file.type !== 'image/jpeg') return file; try { const { c } = await fit(file, 1e5), b = await new Promise(r => c.toBlob(r, 'image/jpeg', .93)); return b ? new File([b], file.name, { type: 'image/jpeg' }) : file; } catch { return file; } }
  /** Size and a tiny blurred stand-in, so the page doesn't jump while a picture is on its way. */
  async function look(file) { if (shown({ type: file.type }) !== 'image') return {}; try { const { c, w, h: hh } = await fit(file, 24); return { w, h: hh, tiny: small(c, 900) || undefined }; } catch { return {}; } }
  return { add, get, have, keepAs, blob, url, shown, good, keepCopy, asked, bytesIn, pic, goodPic, clean, look, jobs };
})();
