/* Badges on a profile. (MIT)
   Three kinds, and they never look alike. Team: this app knows the founder's key, so only the holder of that key shows
   as staff. Given: signed by the founder for one person's key, so it can't be copied to another profile. Own: anyone
   can make a few for themselves, drawn with a dashed edge and never with a word that sounds official. */
'use strict';
const Badges = (() => {
  /** Public keys of the people who make Thistledown. A public key is no secret: it's in every friend code. */
  const TEAM = { // RedBaa (Maddie/Matta, E_DX)
    'BNJw_Wa1gJHYMhk2GvtbcPy7OC4xYU-EghELfMINKYyH9YJC-nYNVOX-T8YhRdkwm-kTwdE23bsddCaCZxt5Dzg': 'founder',
  };
  const KINDS = {
    staff: ['Staff', 'thistle', 'Works on Thistledown'], early: ['Early supporter', 'sprout', 'Was here near the start'], helper: ['Helper', 'heart', 'Helps people find their way'], bug: ['Bug hunter', 'bug', 'Found problems and reported them'], maker: ['Maker', 'spanner', 'Helped build Thistledown'], artist: ['Artist', 'brush', 'Made art or themes for Thistledown'], bots: ['Bot maker', 'bolt', 'Makes bots and scripts for everyone'], words: ['Translator', 'globe', 'Translates Thistledown'],
  };
  const OFFICIAL = /staff|\bteam|found|own[e3]r|admin|m[o0]d(s|erator)?\b|offici|verif|keeper|support|thistledown|developer|\bdevs?\b|\bbot\b|years?\b/i, ICON = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]{0,12}$/u;
  const known = new Map(), words = (to, k, t, by) => JSON.stringify(['thistledown-badge', to, k, t, by]), founder = pub => TEAM[pub] === 'founder';
  const plainly = s => s.normalize('NFKD').replace(/[\p{M}\p{Cf}\s._-]/gu, '');
  /** What somebody made for themselves, or nothing if it sounds official. */
  const own = l => (Array.isArray(l) ? l : []).slice(0, 3).map(x => ({ i: ICON.test(x?.i || '') ? x.i : '', t: oneLine(x?.t, 20), c: colour(x?.c) || '#c46b78' })).filter(x => x.t && !OFFICIAL.test(x.t) && !OFFICIAL.test(plainly(x.t)) && !(/[a-z]/i.test(x.t) && /[\u0370-\u03ff\u0400-\u052f]/.test(x.t)));
  const given = l => (Array.isArray(l) ? l : []).slice(0, 16).filter(x => x && Object.hasOwn(KINDS, x.k) && founder(x.by) && Number.isFinite(x.t) && typeof x.s === 'string' && x.s.length < 120).map(({ k, t, by, s }) => ({ k, t, by, s }));
  const id = (g, pub) => [pub, g.k, g.t, g.by, g.s].join();
  async function check(g, pub) { const k = id(g, pub); if (!known.has(k)) { let ok = false; try { ok = founder(g.by) && await Me.check(g.by, g.s, words(pub, g.k, g.t, g.by)); } catch {} if (known.size > 5000) known.clear(); known.set(k, ok); if (ok) tellAll('badges'); } return known.get(k); }
  /** The checked ones, once each. Any that haven't been checked yet are, and the app redraws when they pass. */
  function sure(p, pub) { const o = new Map(); for (const g of given(p?.given)) { const r = known.get(id(g, pub)); if (r) o.set(g.k, g); else if (r === undefined) check(g, pub); } return [...o.values()]; }
  const staff = (p, pub) => !!TEAM[pub] || sure(p, pub).some(g => g.k === 'staff');
  const one = (k, more = '') => h('span', { class: `badge special b-${k}`, title: KINDS[k][2] + more }, icon(KINDS[k][1]), KINDS[k][0]);
  const mark = (p, pub) => staff(p, pub) && h('span', { class: 'badge special b-staff', title: 'Works on Thistledown. Checked by your own app' }, icon('thistle'), 'Staff');
  function list(p, pub) {
    const s = sure(p, pub); return [staff(p, pub) && mark(p, pub), founder(pub) && h('span', { class: 'badge special b-founder', title: 'Started Thistledown. Checked by your own app' }, icon('crown'), 'Founder'), ...s.filter(g => g.k !== 'staff').map(g => one(g.k, `. Given by the founder in ${month(g.t)}`)), ...own(p?.mine).map(x => h('span', { class: 'badge own', style: `--b:${x.c}`, title: 'They made this one themselves' }, x.i && h('span', { 'aria-hidden': 'true' }, x.i), x.t))].filter(Boolean);
  }
  const parse = s => { try { const g = JSON.parse(td.decode(unb64(s))); return PUB.test(g.to) && given([g]).length ? g : null; } catch { return null; } };
  /** Somebody opened a badge link. */
  async function take(g) { if (g.to !== Me.pub) throw new Error('That badge was made for somebody else.'); if (!await check(g, Me.pub)) throw new Error('That badge isn\'t real: the signature is wrong.'); Me.p.given = [...given(Me.p.given).filter(x => x.k !== g.k), ...given([g])]; await share(); toast(`${KINDS[g.k][0]} is on your profile now`); }
  async function share() { await Me.save(); for (const s of Spaces.all) { await s.introduce(); s.mesh.hello(); } UI.all(); }
  async function give(pub, name) {
    let k = 'early'; const box = h('div'), d = dialog('Give a badge', 'small', h('p', {}, `It's signed for ${name} alone, and stays on their profile for good: you can't take it back.`), field('Badge', pick(Object.entries(KINDS).map(([k, v]) => [k, `${v[0]}: ${v[2].toLowerCase()}`]), k, v => { k = v; fill(box); })), h('div', { class: 'acts left' }, h('button', { type: 'button', class: 'main', onclick: busy(async () => { const t = Date.now(), g = { to: pub, k, t, by: Me.pub, s: await Me.sign(words(pub, k, t, Me.pub)) }; fill(box, h('p', { class: 'quiet' }, `Send this to ${name}. They open it, and the badge is theirs.`), Panels.copyBox(webLink('badge/' + b64(te.encode(JSON.stringify(g)))))); }) }, 'Make it')), box); return d;
  }
  /** Three rows in your own profile settings. */
  function editor(o, changed) {
    const box = h('div', { class: 'rows' }); o.mine = (o.mine || []).map(x => ({ ...x })); const draw = () => fill(box, o.mine.map((x, i) => h('div', { class: 'ownbadge' }, h('input', { value: x.i || '', maxlength: '8', 'aria-label': 'Emoji', placeholder: 'Emoji', oninput: e => { x.i = e.target.value.trim(); changed(); } }), h('input', { value: x.t || '', maxlength: '20', 'aria-label': 'Badge', placeholder: 'Night owl', oninput: e => { x.t = e.target.value; note.hidden = !x.t.trim() || own([x]).length > 0; changed(); } }), h('input', { type: 'color', value: colour(x.c) || '#c46b78', 'aria-label': 'Colour', oninput: e => { x.c = e.target.value; changed(); } }), ib('close', 'Remove this badge', () => { o.mine.splice(i, 1); note.hidden = true; draw(); changed(); }))), o.mine.length < 3 && h('button', { type: 'button', onclick: () => { o.mine.push({ i: '', t: '', c: '#c46b78' }); draw(); box.querySelectorAll('.ownbadge')[o.mine.length - 1].children[1].focus(); } }, 'Make a badge')), note = h('small', { hidden: true, role: 'status' }, 'That sounds official, so it won\'t be shown. Try other words.'); draw(); return h('div', { class: 'field' }, h('span', {}, 'Your own badges'), box, note, h('small', {}, 'Up to three. People can see you made them yourself.'));
  }
  return { TEAM, KINDS, own, given, sure, check, staff, mark, list, parse, take, give, editor, founder };
})();
