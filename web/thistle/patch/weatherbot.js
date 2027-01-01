/* The weather bot. It lives in each person's own Patch: every browser asks Open-Meteo itself, so nothing is sent to the
   room and nobody's list of places is shared. (MIT) */
'use strict';
globalThis.WeatherBot = (() => {
  const START = [['Glasgow', 55.8652, -4.2576], ['Dresden', 51.0509, 13.7383], ['London', 51.5085, -0.1257], ['New York', 40.7143, -74.006], ['Tokyo', 35.6895, 139.6917]].map(([name, lat, lon]) => ({ name, lat, lon }));
  const SKY = [[0, 'clear'], [1, 'mostly clear'], [2, 'some cloud'], [3, 'cloudy'], [45, 'fog'], [48, 'freezing fog'], [51, 'drizzle'], [56, 'freezing drizzle'], [61, 'light rain'], [63, 'rain'], [65, 'heavy rain'], [66, 'freezing rain'], [71, 'light snow'], [73, 'snow'], [75, 'heavy snow'], [77, 'snow grains'], [80, 'showers'], [82, 'heavy showers'], [85, 'snow showers'], [95, 'thunderstorms'], [96, 'thunderstorms with hail']];
  const sky = c => SKY.reduce((a, [n, t]) => c >= n ? t : a, 'clear'), json = async u => { const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('busy'); return r.json(); };
  async function find(name) { const g = (await json('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name, count: '1' }))).results; return g && g[0] ? { name: g[0].name, lat: g[0].latitude, lon: g[0].longitude } : null; }
  async function lines(places) {
    const d = [].concat(await json('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({ latitude: places.map(p => p.lat).join(','), longitude: places.map(p => p.lon).join(','), current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m', timezone: 'auto' })));
    return places.map((p, i) => { const c = d[i] && d[i].current; if (!c) return `${p.name}: no report`; const t = Math.round(c.temperature_2m), f = Math.round(c.apparent_temperature); return `${p.name} ${String(c.time).slice(11, 16)}: ${t}°C, ${sky(c.weather_code)}${Math.abs(t - f) > 2 ? `, feels like ${f}°C` : ''}, wind ${Math.round(c.wind_speed_10m)} km/h`; });
  }
  const DEFAULT = { places: START, every: 30, rooms: ['#weather'] };
  return { START, DEFAULT, find, lines, sky };
})();
