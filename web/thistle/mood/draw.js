/* Pictures Thistle draws itself, from a few colours and a number: the same number always gives the same picture. (MIT) */
globalThis.MoodDraw = (() => {
  'use strict';
  const rng = s => () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rgb = h => { const x = /^#([0-9a-f]{6})$/i.exec(h) ? parseInt(h.slice(1), 16) : 0; return [x >> 16, x >> 8 & 255, x & 255]; }, mix = (a, b, t) => { a = rgb(a); b = rgb(b); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const LOOK = { city: { sky: '#141a33', low: '#4b2a5e', land: '#0b0e1a', light: '#ffc46b' }, glen: { sky: '#8fb3c9', low: '#f0dcc4', land: '#2f4a3a', light: '#fff4d6' }, sea: { sky: '#1b2a49', low: '#c98a7a', land: '#12243c', light: '#ffe2b0' }, stars: { sky: '#070914', low: '#241b3f', land: '#05060d', light: '#dfe6ff' }, grid: { sky: '#120a2a', low: '#ff5fa2', land: '#0d0720', light: '#38e1ff' },
    wood: { sky: '#8a5a34', low: '#5a3419', land: '#2e180b', light: '#ffdca6' }, leather: { sky: '#6a3a22', low: '#3f1f12', land: '#1f0e08', light: '#e8c08a' }, metal: { sky: '#b9bec6', low: '#7f8690', land: '#3a3f47', light: '#ffffff' }, desk: { sky: '#7d4e2c', low: '#4a2a14', land: '#1f3b30', light: '#ffe0ac' } };
  const KINDS = Object.keys(LOOK);
  function paint(c, w, h, kind, o = {}) {
    const L = { ...LOOK[kind], ...Object.fromEntries(Object.entries(o).filter(([, v]) => v)) }, r = rng(Number(o.seed) || 7), u = Math.max(w, h) / 1600 * (o.fine ? .5 : 1);
    const wash = (y0, y1, a, b) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; }, dots = (n, top, size) => { c.fillStyle = L.light; for (let i = 0; i < n; i++) { c.globalAlpha = .25 + r() * .7; const s = (r() ** 3 * size + .6) * u; c.beginPath(); c.arc(r() * w, r() * top, s, 0, 7); c.fill(); } c.globalAlpha = 1; };
    const ridge = (y, rough, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, h); const p = Array.from({ length: 5 }, () => [r() * 6.3, 1 + r() * 4]); for (let x = 0; x <= w; x += 4) { let v = 0; p.forEach(([a, f], i) => { v += Math.sin(x / w * 6.3 * f * (i * .8 + 1) + a) / (i + 1); }); c.lineTo(x, y + v * rough); } c.lineTo(w, h); c.fill(); };
    const disc = (x, y, s, a) => { const g = c.createRadialGradient(x, y, s * .2, x, y, s * 5); g.addColorStop(0, L.light + '55'); g.addColorStop(1, L.light + '00'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.globalAlpha = a; c.fillStyle = L.light; c.beginPath(); c.arc(x, y, s, 0, 7); c.fill(); c.globalAlpha = 1; };
    // materials: each fills a box, lit from the top left
    const round = (x, y, bw, bh, q) => { c.beginPath(); c.moveTo(x + q, y); c.arcTo(x + bw, y, x + bw, y + bh, q); c.arcTo(x + bw, y + bh, x, y + bh, q); c.arcTo(x, y + bh, x, y, q); c.arcTo(x, y, x + bw, y, q); c.closePath(); };
    const cast = (blur, dx, dy, col = '#000000a0') => { c.shadowColor = col; c.shadowBlur = blur * u; c.shadowOffsetX = dx * u; c.shadowOffsetY = dy * u; }, flat = () => { c.shadowColor = 'transparent'; c.shadowBlur = c.shadowOffsetX = c.shadowOffsetY = 0; };
    const wood = (x, y, bw, bh, plank) => { const dark = mix(L.low, '#000000', .5);
      for (let py = y, i = 0; py < y + bh; py += plank, i++) {
        const tone = mix(L.sky, L.low, .1 + r() * .45), end = Math.min(plank, y + bh - py); c.save(); c.beginPath(); c.rect(x, py, bw, end); c.clip(); c.fillStyle = tone; c.fillRect(x, py, bw, end);
        const knots = Array.from({ length: r() < .6 ? 1 : 0 }, () => [x + r() * bw, py + end * (.3 + r() * .4), (14 + r() * 16) * u]), a = r() * 6, b = r() * 6, f = 1.5 + r() * 2.5;
        for (let g = -6; g < end / (2.6 * u) + 6; g++) {
          const gy = py + g * 2.6 * u + r() * 2 * u; c.strokeStyle = r() < .8 ? L.low : r() < .6 ? dark : L.light; c.globalAlpha = c.strokeStyle === L.light ? .1 : .12 + r() * .34; c.lineWidth = (.5 + r() * 1.5) * u; c.beginPath();
          for (let gx = x; gx <= x + bw; gx += 14 * u) { let v = gy + (Math.sin(gx / bw * 6.3 * f + a) * 5 + Math.sin(gx / bw * 6.3 * f * 2.7 + b) * 2.2) * u; for (const [kx, ky, ks] of knots) { const dx = (gx - kx) / (ks * 3.2), dy = v - ky; v += Math.sign(dy || 1) * ks * Math.exp(-dx * dx) * Math.exp(-Math.abs(dy) / (ks * 2.4)); } gx === x ? c.moveTo(gx, v) : c.lineTo(gx, v); } c.stroke();
        }
        for (const [kx, ky, ks] of knots) for (let k = 5; k; k--) { c.globalAlpha = .35; c.fillStyle = mix(L.low, dark, 1 - k / 6); c.beginPath(); c.ellipse(kx, ky, ks * k / 5 * 1.25, ks * k / 5 * .72, 0, 0, 7); c.fill(); }
        c.globalAlpha = .75; c.fillStyle = dark; c.fillRect(x, py + end - 2 * u, bw, 2 * u); c.globalAlpha = .22; c.fillStyle = L.light; c.fillRect(x, py, bw, 1.4 * u); c.restore();
      } c.globalAlpha = 1;
    };
    const leather = (x, y, bw, bh, base, dark, q, stitch) => {
      c.save(); round(x, y, bw, bh, q); c.clip(); c.fillStyle = base; c.fillRect(x, y, bw, bh); const n = Math.min(26000, bw * bh / (34 * u * u));
      for (let i = 0; i < n; i++) { const px = x + r() * bw, py = y + r() * bh, s = (1.6 + r() * 2.6) * u; c.globalAlpha = .16 + r() * .2; c.fillStyle = dark; c.beginPath(); c.ellipse(px, py, s, s * .7, r() * 3, 0, 7); c.fill(); c.globalAlpha = .07 + r() * .07; c.fillStyle = L.light; c.beginPath(); c.ellipse(px - s * .4, py - s * .4, s * .6, s * .4, 0, 0, 7); c.fill(); }
      const g = c.createLinearGradient(x, y, x + bw * .3, y + bh); g.addColorStop(0, '#ffffff22'); g.addColorStop(.45, '#ffffff00'); g.addColorStop(1, '#00000059'); c.globalAlpha = 1; c.fillStyle = g; c.fillRect(x, y, bw, bh); c.restore();
      const line = (d, dash, col, lw, oy) => { c.setLineDash(dash.map(v => v * u)); c.strokeStyle = col; c.lineWidth = lw * u; round(x + d, y + d + oy * u, bw - d * 2, bh - d * 2, Math.max(2, q - d)); c.stroke(); c.setLineDash([]); };
      line(2 * u, [], '#ffffff2e', 1.6, 0); line(stitch, [], '#00000066', 6, 0); c.lineCap = 'round'; line(stitch, [13, 9], '#000000a0', 4, 1.6); line(stitch, [13, 9], L.light, 3.2, 0); c.lineCap = 'butt';
    };
    const metal = (x, y, bw, bh) => {
      c.save(); c.beginPath(); c.rect(x, y, bw, bh); c.clip(); const g = c.createLinearGradient(x, y, x + bw, y); [0, .14, .3, .48, .62, .8, 1].forEach((p, i) => g.addColorStop(p, i % 2 ? L.sky : mix(L.sky, L.low, .45 + r() * .4))); c.fillStyle = g; c.fillRect(x, y, bw, bh);
      for (let i = 0; i < bh / u * 2.2; i++) { c.globalAlpha = .04 + r() * .1; c.fillStyle = r() < .5 ? L.light : L.land; c.fillRect(x + (r() - .3) * bw, y + r() * bh, bw * (.2 + r() * .8), (.5 + r()) * u); } c.globalAlpha = 1; c.fillStyle = wash(y, y + bh, '#ffffff38', '#00000040'); c.fillRect(x, y, bw, bh); c.restore();
    };
    const lamp = () => { const g = c.createRadialGradient(w * .3, h * .05, 0, w * .3, h * .05, Math.max(w, h) * .95); g.addColorStop(0, L.light + '4d'); g.addColorStop(.35, L.light + '12'); g.addColorStop(1, '#000000a6'); c.fillStyle = g; c.fillRect(0, 0, w, h); };
    if (kind === 'wood') { wood(0, 0, w, h, Math.min(h, 170 * u)); if (h > w * .3 && !o.fine) lamp(); return; }
    if (kind === 'leather' && o.fine) { // a hide with no edges, for around the tabs: one small tile whose grain wraps
      const t = document.createElement('canvas'), n = t.width = t.height = 360, g = t.getContext('2d'); g.fillStyle = L.sky; g.fillRect(0, 0, n, n);
      for (let i = 0; i < 5200; i++) { const px = r() * n, py = r() * n, s = 1.1 + r() * 2.1, a = r() * 3, k = .1 + r() * .16; for (const dx of [0, -n, n]) for (const dy of [0, -n, n]) { const x = px + dx, y = py + dy; if (x < -5 || y < -5 || x > n + 5 || y > n + 5) continue; g.globalAlpha = k; g.fillStyle = L.land; g.beginPath(); g.ellipse(x, y, s, s * .7, a, 0, 7); g.fill(); g.globalAlpha = k * .5; g.fillStyle = L.light; g.beginPath(); g.ellipse(x - s * .5, y - s * .5, s * .6, s * .4, a, 0, 7); g.fill(); } }
      c.fillStyle = c.createPattern(t, 'repeat'); c.fillRect(0, 0, w, h); c.fillStyle = wash(0, h, '#ffffff14', '#00000040'); c.fillRect(0, 0, w, h); return;
    }
    if (kind === 'leather') { if (h < w * .3) { leather(-40 * u, -40 * u, w + 80 * u, h + 80 * u, L.sky, L.land, 4 * u, 52 * u); } else { c.fillStyle = L.land; c.fillRect(0, 0, w, h); leather(0, 0, w, h, L.sky, L.land, 6 * u, 34 * u); lamp(); } return; }
    if (kind === 'metal') {
      metal(0, 0, w, h); const big = h > w * .3 && !o.fine, m = (big ? 46 : 22) * u, q = (big ? 15 : 9) * u;
      for (const [x, y] of big ? [[m, m], [w - m, m], [m, h - m], [w - m, h - m]] : []) { const g = c.createRadialGradient(x - q * .4, y - q * .4, 0, x, y, q); g.addColorStop(0, L.light); g.addColorStop(1, L.low); cast(6, 1, 3); c.fillStyle = g; c.beginPath(); c.arc(x, y, q, 0, 7); c.fill(); flat(); c.save(); c.translate(x, y); c.rotate(r() * 3); c.fillStyle = L.land; c.fillRect(-q * .72, -q * .13, q * 1.44, q * .26); c.restore(); }
      if (big) lamp(); return;
    }
    if (kind === 'desk') {
      wood(0, 0, w, h, 190 * u); const tall = h > w;
      // the blotter
      const bx = w * (tall ? .08 : .2), by = h * (tall ? .2 : .13), bw = w * (tall ? .84 : .56), bh = h * (tall ? .5 : .7); cast(38, 10, 20); c.fillStyle = L.land; round(bx, by, bw, bh, 22 * u); c.fill(); flat(); leather(bx, by, bw, bh, L.land, mix(L.land, '#000000', .6), 22 * u, 20 * u);
      // two sheets of paper on it
      for (const [px, py, a, col] of [[.36, .47, -.07, '#e6d8b8'], [.4, .45, .035, '#f4ead2']]) {
        const pw = Math.min(bw * .46, bh * .66), ph = pw * 1.24; c.save(); c.translate(bx + bw * px, by + bh * py); c.rotate(a); cast(16, 4, 8, '#00000090'); c.fillStyle = col; c.fillRect(-pw / 2, -ph / 2, pw, ph); flat(); const g = c.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2); g.addColorStop(0, '#ffffff40'); g.addColorStop(1, '#7a5a2a2e'); c.fillStyle = g; c.fillRect(-pw / 2, -ph / 2, pw, ph);
        c.fillStyle = '#7f9bb055'; for (let y = -ph / 2 + ph * .14; y < ph / 2 - 10 * u; y += ph * .062) c.fillRect(-pw / 2, y, pw, 1.4 * u); c.fillStyle = '#c4575766'; c.fillRect(-pw / 2 + pw * .12, -ph / 2, 1.6 * u, ph); c.restore();
      }
      // a brass pen
      c.save(); c.translate(bx + bw * .78, by + bh * .5); c.rotate(.42); const pl = Math.min(bw, bh) * .62, pq = 15 * u, bar = (y0, y1, q, a, b, d) => { const g = c.createLinearGradient(-q, 0, q, 0); g.addColorStop(0, d); g.addColorStop(.3, b); g.addColorStop(.42, '#ffffff'); g.addColorStop(.55, a); g.addColorStop(1, d); c.fillStyle = g; c.fillRect(-q, y0, q * 2, y1 - y0); };
      cast(12, 9, 12); c.fillStyle = '#1a1410'; round(-pq, -pl / 2, pq * 2, pl * .92, pq * .7); c.fill(); flat(); bar(-pl / 2 + pq * .5, pl * .3, pq, '#3a2a22', '#6a5248', '#120c09'); bar(-pl * .1, -pl * .06, pq * 1.06, '#c79a3c', '#ffe9a8', '#6b4a12'); bar(-pl / 2 + 2 * u, -pl / 2 + pq, pq, '#c79a3c', '#ffe9a8', '#6b4a12'); c.fillStyle = '#d9b15a'; c.beginPath(); c.moveTo(-pq * .8, pl * .3); c.lineTo(pq * .8, pl * .3); c.lineTo(0, pl * .43); c.fill(); c.strokeStyle = '#6b4a12'; c.lineWidth = 1.4 * u; c.beginPath(); c.moveTo(0, pl * .33); c.lineTo(0, pl * .43); c.stroke(); bar(-pl / 2 + pq, -pl * .16, pq * .22, '#c79a3c', '#ffe9a8', '#6b4a12'); c.restore();
      // tea
      const mx = w * (tall ? .74 : .885), my = h * (tall ? .84 : .33), mr = 92 * u; cast(30, 12, 18); c.strokeStyle = '#d3c9b8'; c.lineWidth = 22 * u; c.lineCap = 'round'; c.beginPath(); c.ellipse(mx + mr * 1.02, my + mr * .3, mr * .46, mr * .3, .3, 0, 7); c.stroke(); c.lineCap = 'butt'; let g = c.createRadialGradient(mx - mr * .4, my - mr * .5, mr * .1, mx, my, mr); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#bdb2a0'); c.fillStyle = g; c.beginPath(); c.arc(mx, my, mr, 0, 7); c.fill(); flat(); g = c.createRadialGradient(mx + mr * .2, my + mr * .3, 0, mx, my, mr * .84); g.addColorStop(0, '#a4582a'); g.addColorStop(1, '#4b200c'); c.fillStyle = g; c.beginPath(); c.arc(mx, my, mr * .84, 0, 7); c.fill(); c.strokeStyle = '#00000066'; c.lineWidth = 5 * u; c.beginPath(); c.arc(mx, my, mr * .82, 3.2, 5.6); c.stroke(); c.globalAlpha = .35; c.fillStyle = '#ffe9cf'; c.beginPath(); c.ellipse(mx - mr * .3, my - mr * .38, mr * .26, mr * .1, -.6, 0, 7); c.fill(); c.globalAlpha = 1;
      lamp(); return;
    }
    c.fillStyle = wash(0, h, L.sky, L.low); c.fillRect(0, 0, w, h);
    if (kind === 'city') {
      for (let row = 0; row < 3; row++) {
        const shade = mix(L.low, L.land, .35 + row * .32), base = h * (.42 + row * .13);
        for (let x = -30 * u; x < w;) {
          const bw = (46 + r() * 90) * u * (1 + row * .35), top = base - (r() * r()) * h * .34 + row * 6 * u; c.fillStyle = shade; c.fillRect(x, top, bw, h - top); if (r() < .35) c.fillRect(x + bw * .45, top - 26 * u, 3 * u, 26 * u);
          const s = (6 + row * 2.4) * u, gx = s * 2.1, gy = s * 2.5; for (let wx = x + s; wx < x + bw - s; wx += gx) for (let wy = top + s * 1.4; wy < h; wy += gy) if (r() < .2 + row * .05) { c.globalAlpha = .3 + r() * .6; c.fillStyle = r() < .85 ? L.light : mix(L.light, L.low, .5); c.fillRect(wx, wy, s, s * 1.25); } c.globalAlpha = 1; x += bw + r() * 14 * u;
        }
        c.fillStyle = wash(base, h, L.low + '00', L.low + '44'); c.fillRect(0, base, w, h - base);
      }
    } else if (kind === 'glen') { disc(w * (.2 + r() * .6), h * .28, 34 * u, .9); for (let i = 0; i < 5; i++) ridge(h * (.46 + i * .12), h * (.075 - i * .008), mix(L.low, L.land, .22 + i * .19)); }
    else if (kind === 'sea') {
      dots(60, h * .4, 1.4); const mx = w * (.25 + r() * .5); disc(mx, h * .36, 38 * u, .95); c.fillStyle = wash(h * .58, h, mix(L.low, L.land, .45), L.land); c.fillRect(0, h * .58, w, h); c.fillStyle = L.light;
      for (let i = 0; i < 150; i++) { const t = r(), y = h * (.585 + t * .4), sp = (20 + t * 150) * u; c.globalAlpha = .1 + r() * .35; c.fillRect(mx + (r() - .5) * sp * 2, y, (10 + r() * 46) * u * (.4 + t), (1 + t * 2.4) * u); } c.globalAlpha = 1; ridge(h * .585, h * .012, mix(L.land, L.low, .15)); c.fillStyle = wash(h * .6, h, mix(L.low, L.land, .55) + 'ff', L.land + 'ff'); c.globalAlpha = .72; c.fillRect(0, h * .61, w, h); c.globalAlpha = 1;
    } else if (kind === 'stars') { for (let i = 0; i < 6; i++) { const x = r() * w, y = r() * h * .8, s = (260 + r() * 340) * u, g = c.createRadialGradient(x, y, 0, x, y, s); g.addColorStop(0, mix(L.low, L.light, .25) + '40'); g.addColorStop(1, L.low + '00'); c.fillStyle = g; c.fillRect(0, 0, w, h); } dots(420, h, 1.9); ridge(h * .9, h * .03, L.land); }
    else { // grid: an 80s horizon
      dots(110, h * .5, 1.4); const hy = h * .6, sx = w / 2, s = h * .2; c.save(); c.beginPath(); c.arc(sx, hy, s, Math.PI, 0); c.clip(); c.fillStyle = wash(hy - s, hy, L.light, L.low); c.fillRect(sx - s, hy - s, s * 2, s); c.fillStyle = mix(L.sky, L.low, .45); for (let i = 0; i < 6; i++) c.fillRect(sx - s, hy - s * (.1 + i * .13), s * 2, s * (.055 - i * .007)); c.restore();
      c.fillStyle = L.land; c.fillRect(0, hy, w, h); c.strokeStyle = L.light; c.lineWidth = 1.6 * u; for (let i = -24; i <= 24; i++) { c.globalAlpha = .55; c.beginPath(); c.moveTo(sx + i * w * .022, hy); c.lineTo(sx + i * w * .19, h); c.stroke(); } for (let i = 1; i < 15; i++) { c.globalAlpha = .2 + i * .045; const y = hy + (h - hy) * (i / 14) ** 2.2; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); } c.globalAlpha = 1;
    }
  }
  function url(kind, o, w, h, type = 'image/webp') { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h, kind, o); return c.toDataURL(type, .86); }
  return { KINDS, LOOK, paint, url, mix, rgb };
})();
