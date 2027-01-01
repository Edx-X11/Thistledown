/* Where things are kept. With the Thistledown program running, that's its encrypted folder; on a plain web page it's the
   browser's own storage. Everything above this file works the same with either. (MIT) */
'use strict';
/** The Android app around this page, when there is one. */
const Shell = globalThis.TDShell ? { send: o => TDShell.post(JSON.stringify(o)) } : null;
const Store = (() => {
  let core = false, info = { version: 'web', platform: 'web', key: 'browser' }, db = null, link = '', stay = null;
  let closing = false; const keep = body => ({ body, ...(closing && body.length < 60000 ? { keepalive: true } : {}) }); // what was said just before the window closed still has to be kept
  const post = async (name, body = {}) => { if (name === 'open' && Shell) return Shell.send({ op: 'open', url: body.url }); let r; try { r = await fetch('api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, ...keep(body = JSON.stringify(body)) }); } catch { throw new Error('Thistledown has stopped. Close this window and open it again.'); } const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'Something went wrong.'); return j; };
  const idb = (store, mode, f) => new Promise((ok, no) => { const t = db.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(new Error(t.error?.name === 'QuotaExceededError' ? 'This browser has no room left for Thistledown.' : 'The browser couldn\'t save that.')); });
  async function open() {
    if (document.querySelector('meta[name=edx-core]')?.content !== 'no') try { const s = await post('start'); if (s?.info) { core = true; info = s.info; link = s.link; stay = s.stay; } } catch {}
    if (!core) { db = await new Promise((ok, no) => { const q = indexedDB.open('thistledown', 1); q.onupgradeneeded = () => { q.result.createObjectStore('kv'); q.result.createObjectStore('blobs'); q.result.createObjectStore('logs', { autoIncrement: true }).createIndex('key', 'key'); }; q.onsuccess = () => ok(q.result); q.onerror = () => no(new Error('This browser won\'t let Thistledown save anything. Private windows often do that.')); }); navigator.storage?.persist?.().catch(() => {}); }
  }
  const load = async (key, or) => (core ? await post('load', { key }) : await idb('kv', 'readonly', s => s.get(key))) ?? or;
  const save = (key, value) => core ? post('save', { key, value }) : idb('kv', 'readwrite', s => s.put(JSON.parse(JSON.stringify(value)), key));
  const log = async key => core ? (await post('log', { key })).flat() : (await idb('logs', 'readonly', s => s.index('key').getAll(key))).flatMap(x => x.lines);
  const put = (key, lines) => core ? post('log-add', { key, lines }) : idb('logs', 'readwrite', s => s.add({ key, lines }));
  const forget = key => core ? post('log-forget', { key }) : idb('logs', 'readwrite', s => { s.index('key').openKeyCursor(key).onsuccess = e => { const c = e.target.result; if (c) { s.delete(c.primaryKey); c.continue(); } }; });
  // lines are gathered for a moment, so a busy room or a long catch-up isn't thousands of tiny writes
  const waiting = new Map(); let going = Promise.resolve();
  const flush = () => { clearTimeout(flush.t); flush.t = 0; for (const [k, l] of waiting) { waiting.delete(k); going = going.then(() => put(k, l)).catch(oops); } return going; };
  const add = (key, line) => { const l = waiting.get(key) || []; l.push(line); waiting.set(key, l); if (!flush.t) flush.t = setTimeout(flush, 150); };
  addEventListener('pagehide', () => { closing = true; clearTimeout(flush.t); flush.t = 0; for (const [k, l] of waiting) { waiting.delete(k); put(k, l).catch(() => {}); } }); addEventListener('pageshow', () => closing = false);
  const piece = { put: async (root, i, b) => { if (!core) return idb('blobs', 'readwrite', s => s.put(b, `${root}/${i}`)); const r = await fetch(`blob/${root}/${i}`, { method: 'PUT', body: b }); if (!r.ok) throw new Error(await r.text()); }, get: async (root, i) => { if (!core) return await idb('blobs', 'readonly', s => s.get(`${root}/${i}`)) ?? null; const r = await fetch(`blob/${root}/${i}`); return r.status === 200 ? new Uint8Array(await r.arrayBuffer()) : null; }, drop: async (root, i) => core ? fetch(`blob/${root}/${i}`, { method: 'DELETE' }) : idb('blobs', 'readwrite', s => s.delete(`${root}/${i}`)) };
  return { open, load, save, log: async k => { await flush(); return log(k); }, add, forget: async k => { waiting.delete(k); await flush(); return forget(k); }, flush, piece, post, get core() { return core; }, get mobile() { return core && (info.platform === 'android' || info.platform === 'ios'); }, get info() { return info; }, get link() { return link; }, get stay() { return stay; } };
})();

/** The line to the Thistledown program: IRC connections and the local network. Silent on a plain web page. */
const Core = (() => {
  let ws = null, tries = 0; const pipes = new Map(), tags = new Map();
  const say = m => { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; };
  const listen = () => say({ op: 'lan.tags', tags: [...tags.keys()] });
  function start() {
    if (!Store.core) return; ws = new WebSocket(new URL('ws', location.href).href.replace(/^http/, 'ws'));
    ws.onopen = () => { tries = 0; listen(); tellAll('core', true); };
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.op === 'lan.heard') tags.get(m.tag)?.(m.data); else if (m.op === 'link') tellAll('link', m.data); else if (m.op === 'matrix') { const [n, ...t] = m.data.split(' '); Mxs.back(n, t.join(' ')).catch(oops); } else if (m.op === 'bot.do') Apps.asked(m); else if (m.op === 'bot.here') Apps.saw(JSON.parse(m.data)); else if (m.op === 'server') Servers.heard(m.id, m.data); else if (m.op === 'activity') Activity.heard(m.id, m.data || ''); else pipes.get(m.id)?.(m); };
    ws.onclose = () => { for (const f of [...pipes.values()]) f({ op: 'irc.closed', error: 'Thistledown stopped for a moment.' }); tellAll('core', false); setTimeout(start, Math.min(15000, 500 * 2 ** tries++)); };
  }
  return { start, say, tag: (t, f) => { f ? tags.set(t, f) : tags.delete(t); listen(); }, pipe: (id, f) => f ? pipes.set(id, f) : pipes.delete(id), get up() { return ws?.readyState === 1; } };
})();
