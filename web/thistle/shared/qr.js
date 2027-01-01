/* A small QR code maker (byte mode, medium error correction, versions 1 to 13). (MIT) */
(function (root) {
'use strict';
// [error words per block, blocks in group 1, data words in each, blocks in group 2, data words in each]
const M = [[10,1,16,0,0],[16,1,28,0,0],[26,1,44,0,0],[18,2,32,0,0],[24,2,43,0,0],[16,4,27,0,0],[18,4,31,0,0],[22,2,38,2,39],[22,3,36,2,37],[26,4,43,1,44],[30,1,50,4,51],[22,6,36,2,37],[22,8,37,1,38]];
const ALIGN = [[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62]];
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; } const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;
function rs(data, n) { let g = [1]; for (let i = 0; i < n; i++) { const h = [...g, 0]; g.forEach((c, j) => { h[j + 1] ^= mul(c, EXP[i]); }); g = h; } const r = [...data, ...Array(n).fill(0)]; for (let i = 0; i < data.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => { r[i + j] ^= mul(c, f); }); } return r.slice(data.length); }
function qr(text) {
  const d = [...new TextEncoder().encode(text)], v = M.findIndex(([, a, b, c, e], i) => a * b + c * e >= d.length + (i > 8 ? 3 : 2)) + 1; if (!v) throw new Error('Too long for a QR code.');
  const [ec, b1, d1, b2, d2] = M[v - 1], cap = b1 * d1 + b2 * d2, bits = []; const put = (x, n) => { while (n--) bits.push((x >> n) & 1); };
  put(4, 4); put(d.length, v > 9 ? 16 : 8); d.forEach(x => put(x, 8)); put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const w = []; for (let i = 0; i < bits.length; i += 8) w.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let p = 236; w.length < cap; p ^= 253) w.push(p);
  const bl = []; let o = 0; for (let i = 0; i < b1 + b2; i++) { const n = i < b1 ? d1 : d2; bl.push(w.slice(o, o + n)); o += n; } const es = bl.map(b => rs(b, ec)), out = [];
  for (let i = 0; i < Math.max(d1, d2); i++) for (const b of bl) if (i < b.length) out.push(b[i]); for (let i = 0; i < ec; i++) for (const e of es) out.push(e[i]);
  const n = v * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(null)), set = (r, c, x) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = x; };
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) { const q = Math.max(Math.abs(i - 3), Math.abs(j - 3)); set(r + i, c + j, q !== 2 && q < 4 ? 1 : 0); }
  for (const r of ALIGN[v - 1]) for (const c of ALIGN[v - 1]) if (m[r][c] === null) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1 ? 1 : 0);
  for (let i = 8; i < n - 8; i++) { if (m[6][i] === null) m[6][i] = +!(i % 2); if (m[i][6] === null) m[i][6] = +!(i % 2); }
  const fmt = k => { let x = k << 10; for (let i = 14; i > 9; i--) if (x >> i & 1) x ^= 0x537 << (i - 10); x = ((k << 10) | x) ^ 0x5412; const b = i => (x >> i) & 1; for (let i = 0; i < 6; i++) set(i, 8, b(i)); set(7, 8, b(6)); set(8, 8, b(7)); set(8, 7, b(8)); for (let i = 9; i < 15; i++) set(8, 14 - i, b(i)); for (let i = 0; i < 8; i++) set(8, n - 1 - i, b(i)); for (let i = 8; i < 15; i++) set(n - 15 + i, 8, b(i)); set(n - 8, 8, 1); };
  fmt(0); if (v > 6) { let x = v << 12; for (let i = 17; i > 11; i--) if (x >> i & 1) x ^= 0x1f25 << (i - 12); x |= v << 12; for (let i = 0; i < 18; i++) { const b = (x >> i) & 1, r = Math.floor(i / 3), c = n - 11 + i % 3; set(r, c, b); set(c, r, b); } }
  const free = m.map(r => r.map(x => x === null)); let k = 0;
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const cc of [c, c - 1]) if (free[r][cc]) { m[r][cc] = k < out.length * 8 ? (out[k >> 3] >> (7 - (k & 7))) & 1 : 0; k++; } } }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (free[r][c] && (r + c) % 3 === 0) m[r][c] ^= 1; // mask 3
  fmt(3); return m;
}
/** An SVG element, always dark on white so phone cameras can read it in either theme. */
qr.svg = (text, label) => { const m = qr(text), n = m.length + 8, ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path'), b = document.createElementNS(ns, 'path'); s.setAttribute('viewBox', `0 0 ${n} ${n}`); s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); s.setAttribute('shape-rendering', 'crispEdges'); b.setAttribute('d', `M0 0h${n}v${n}H0z`); b.setAttribute('fill', '#fff'); p.setAttribute('fill', '#000'); p.setAttribute('d', m.flatMap((r, y) => r.map((x, i) => x ? `M${i + 4} ${y + 4}h1v1h-1z` : '')).join('')); s.append(b, p); return s; };
root.qr = qr;
})(globalThis);
