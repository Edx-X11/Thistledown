/* The light around a shared screen or a video, made from the picture itself. (MIT)
   Each picture is drawn very small and blurred behind itself, blending slowly, so it costs next to nothing. */
'use strict';
const Glow = {
  on: new Map(), now: { where: 'screens', strength: .75, size: 1.12, blur: 46, tint: '' }, calm: matchMedia('(prefers-reduced-motion: reduce)'),
  /** What a theme asked for, or the setting. */
  set(o) { this.now = { where: Settings.v.glow ? 'all' : 'none', strength: .75, size: 1.12, blur: 46, tint: '', ...(o && Settings.v.glow ? o : {}) }; for (const [v, x] of this.on) if (!this.wants(x.kind)) this.drop(v); this.look(); },
  wants(kind) { const w = this.now.where; return w === 'all' || (w === 'screens' && kind === 'screen') || (w === 'videos' && kind === 'video') || (w === 'calls' && kind !== 'video'); },
  /** Finds what should glow. Called whenever the call or the messages change. */
  look: soon(() => { for (const v of document.querySelectorAll('.tile video, .file.video video')) { const t = v.closest('.tile'), kind = !t ? 'video' : t.classList.contains('wide') ? 'screen' : 'cam'; if (!Glow.on.has(v) && Glow.wants(kind)) Glow.add(v, kind); } }, 200),
  add(v, kind) { const c = h('canvas', { class: 'glow', width: 32, height: 18, 'aria-hidden': 'true' }), host = v.parentNode; host.insertBefore(c, v); host.classList.add('glowing'); this.on.set(v, { c, g: c.getContext('2d', { willReadFrequently: true }), kind, n: 0 }); if (!this.t) this.t = setInterval(() => this.step(), 80); },
  drop(v) { const x = this.on.get(v); if (!x) return; x.c.remove(); v.parentNode?.classList.remove('glowing'); this.on.delete(v); if (!this.on.size) { clearInterval(this.t); this.t = 0; document.documentElement.style.removeProperty('--glow'); } },
  step() {
    if (document.hidden) return; let main = null; this.beat = (this.beat || 0) + 1; if (this.calm.matches && this.beat % 25) return;
    for (const [v, x] of this.on) {
      if (!v.isConnected || !x.c.isConnected) { this.drop(v); continue; } const w = v.videoWidth, hh = v.videoHeight, bw = v.clientWidth, bh = v.clientHeight; if (!w || !bw || v.readyState < 2) continue; if (v.paused && x.n > 20) continue; x.n = v.paused ? x.n + 1 : 0;
      const k = Math.min(bw / w, bh / hh), iw = w * k, ih = hh * k, o = this.now, s = x.c.style; s.width = iw + 'px'; s.height = ih + 'px'; s.left = v.offsetLeft + (bw - iw) / 2 + 'px'; s.top = v.offsetTop + (bh - ih) / 2 + 'px'; s.filter = `blur(${o.blur}px) saturate(1.5)`; s.transform = `scale(${o.size})`; s.opacity = o.strength;
      const g = x.g; g.globalCompositeOperation = 'source-over'; g.globalAlpha = x.seen ? .16 : 1; x.seen = true; try { g.drawImage(v, 0, 0, 32, 18); } catch { continue; } if (o.tint) { g.globalAlpha = .05; g.fillStyle = o.tint; g.fillRect(0, 0, 32, 18); } if (!main || x.kind === 'screen') main = x;
    }
    if (main && this.beat % 4 === 0 && main.seen) { const d = main.g.getImageData(0, 0, 32, 18).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 16) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 16; document.documentElement.style.setProperty('--glow', `rgb(${r / n | 0} ${g / n | 0} ${b / n | 0})`); } // for themes: var(--glow)
  },
};
hear('call', Glow.look); hear('change', Glow.look);
