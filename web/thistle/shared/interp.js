/* RBIScript for the browser: values, built-ins and the evaluator. Same rules as rbis; see parser.js. (MIT)
   Everything runs on generators, so a script can wait (sleep, http, await) without freezing the page, and a long
   loop gives the page a turn every few milliseconds. Scripts only ever touch what's in these tables: there is no path
   from a script value to a JavaScript object's own properties. */
(function (root) {
'use strict';
const R = root.RBIS, Sym = R.Sym;
const bare = o => Object.assign(Object.create(null), o);

const PARENT = bare({ IOError: 'Error', FileNotFound: 'IOError', ShellError: 'Error', TypeError: 'Error', NameError: 'Error', ValueError: 'Error', IndexError: 'Error',
  KeyError: 'Error', HttpError: 'IOError', JsonError: 'ValueError', TimeoutError: 'Error', UnsupportedError: 'Error', AssertError: 'Error', ImportError: 'Error',
  MathError: 'Error', SyntaxError: 'Error', RangeError: 'ValueError', StateError: 'IOError', CapabilityError: 'Error' });
class RErr { constructor(kind, message, hint) { this.kind = kind; this.message = message; this.hint = hint || null; this.fields = new Map(); this.payload = undefined; this.line = 0; }
  isA(k) { if (['Error', 'Exception', 'any', 'Any'].includes(k)) return true; if (this.payload instanceof Obj) { for (let c = this.payload.cls; c; c = c.base) if (c.name === k) return true; } for (let c = this.kind; c; c = PARENT[c]) if (c === k) return true; return false; }
  toString() { return this.kind + ': ' + this.message; } }
const fail = (k, m, h) => new RErr(k, m, h), type = (m, h) => fail('TypeError', m, h);

class Table { constructor() { this.arr = []; this.map = new Map(); }
  static of(o) { const t = new Table(); for (const [k, v] of o instanceof Map ? o : Object.entries(o)) t.map.set(k, v); return t; }
  key(k) { return k instanceof Sym ? k.name : k; }
  inArr(k) { return typeof k === 'bigint' && k >= 0n && k < BigInt(this.arr.length); }
  get(k) { if (this.inArr(k)) return this.arr[Number(k)]; const v = this.map.get(this.key(k)); return v === undefined ? null : v; }
  has(k) { return this.inArr(k) || this.map.has(this.key(k)); }
  set(k, v) { if (this.inArr(k)) { this.arr[Number(k)] = v; return; } if (typeof k === 'bigint' && k === BigInt(this.arr.length) && !this.map.has(k)) { this.arr.push(v); return; } this.map.set(this.key(k), v); }
  remove(k) { if (this.inArr(k)) return this.arr.splice(Number(k), 1)[0]; const v = this.map.get(this.key(k)); this.map.delete(this.key(k)); return v === undefined ? null : v; }
  get size() { return this.arr.length + this.map.size; }
  entries() { return [...this.arr.map((v, i) => [BigInt(i), v]), ...this.map]; } }
class Tuple { constructor(xs) { this.xs = xs; } }
class Range { constructor(a, b, inc, step = 1n) { this.a = a; this.b = b; this.inc = inc; this.step = step; }
  get size() { const e = this.inc ? this.b + (this.step > 0n ? 1n : -1n) : this.b, d = this.step > 0n ? e - this.a : this.a - e, s = this.step > 0n ? this.step : -this.step; return d <= 0n ? 0n : (d + s - 1n) / s; }
  *[Symbol.iterator]() { const n = this.size; for (let i = 0n, v = this.a; i < n; i++, v += this.step) yield v; } }
const TIME = bare({ ms: .001, sec: 1, s: 1, min: 60, hr: 3600, h: 3600, frames: 1 / 60, frame: 1 / 60, day: 86400, days: 86400, week: 604800, weeks: 604800 });
const DATA = bare({ b: 1, bytes: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776 });
const UALIAS = bare({ second: 'sec', seconds: 'sec', secs: 'sec', minute: 'min', minutes: 'min', mins: 'min', hour: 'hr', hours: 'hr', hrs: 'hr', millis: 'ms' });
const fam = u => u in TIME ? TIME : u in DATA ? DATA : null;
class Qty { constructor(v, u, w) { this.v = v; this.u = u; this.w = w; }
  same(o) { return this.u === o.u || (fam(this.u) && fam(this.u) === fam(o.u)); }
  base() { const f = fam(this.u); return f ? this.v * f[this.u] : this.v; }
  to(u) { if (u === this.u) return this; const f = fam(this.u); if (f && u in f) { const v = this.v * f[this.u] / f[u]; return new Qty(v, u, this.w && Number.isInteger(v)); } throw type(`Can't turn ${this.u} into ${u}.`); }
  num() { return this.w && Number.isInteger(this.v) && Math.abs(this.v) < 9e15 ? BigInt(this.v) : this.v; } }
class Fn { constructor(n, env, self) { this.n = n; this.env = env; this.self = self; this.name = n.name; } }
class Nat { constructor(name, f) { this.name = name; this.f = f; } }
class Cls { constructor(n, env, base) { this.n = n; this.name = n.name; this.env = env; this.base = base; this.methods = new Map(); this.stat = new Map(); this.struct = n.struct; for (const m of n.methods) (m.st || (n.struct && false) ? this.stat : this.methods).set(m.name, m); }
  method(k) { for (let c = this; c; c = c.base) if (c.methods.has(k)) return c.methods.get(k); return null; }
  static_(k) { for (let c = this; c; c = c.base) if (c.stat.has(k)) return c.stat.get(k); return null; }
  fields() { return [...(this.base ? this.base.fields() : []), ...this.n.fields]; } }
class Obj { constructor(cls) { this.cls = cls; this.f = new Map(); this.init = false; } }
class Enum { constructor(n) { this.name = n.name; this.vs = new Map(); n.vs.forEach((v, i) => { const x = new Variant(this, v, i); this.vs.set(v.name, x); if (!v.f.length) x.unit = new EVal(x, []); }); } }
class Variant { constructor(e, v, i) { this.e = e; this.name = v.name; this.f = v.f; this.i = i; this.unit = null; } }
class EVal { constructor(v, xs) { this.v = v; this.xs = xs; } }
class Mod { constructor(name, m) { this.name = name; this.m = m; } }
class Task { constructor(p) { this.p = p; this.done = false; } }
/** A thing from the host (a page element, an event): only what `api` lists can be reached. */
class Host { constructor(api, raw) { this.api = api; this.raw = raw; } }

class Env { constructor(up) { this.v = new Map(); this.up = up; }
  find(n) { for (let e = this; e; e = e.up) { const b = e.v.get(n); if (b) return b; } return null; }
  def(n, v, kind = 'var', t = null) { this.v.set(n, { v, kind, t }); } }
class Ret { constructor(v) { this.v = v; } }
const BRK = { brk: 1 }, CNT = { cnt: 1 };

const callable = f => f instanceof Fn || f instanceof Nat || f instanceof Cls || f instanceof Variant;
const isNum = v => typeof v === 'bigint' || typeof v === 'number';
const cps = s => Array.from(s);

function typeName(v) {
  if (v === null || v === undefined) return 'null';
  switch (typeof v) { case 'boolean': return 'Bool'; case 'bigint': return 'Int'; case 'number': return 'Float'; case 'string': return 'String'; }
  if (Array.isArray(v)) return 'List';
  if (v instanceof Sym) return 'Symbol'; if (v instanceof Tuple) return 'Tuple'; if (v instanceof Table) return 'Table'; if (v instanceof Range) return 'Range';
  if (v instanceof Qty) return (v.w ? 'Int' : 'Float') + '<' + v.u + '>'; if (v instanceof RErr) return v.kind; if (v instanceof Obj) return v.cls.name;
  if (v instanceof EVal) return v.v.e.name; if (v instanceof Cls || v instanceof Enum) return 'Type'; if (callable(v)) return 'Fn';
  if (v instanceof Mod) return 'Module'; if (v instanceof Task) return 'Task'; if (v instanceof Host) return v.api.name;
  return 'Value';
}
function truthy(v) {
  if (v === null || v === undefined || v === false || v === 0n || v === 0 || v === '' || v !== v) return false;
  if (Array.isArray(v)) return v.length > 0; if (v instanceof Table) return v.size > 0; if (v instanceof RErr) return false;
  if (v instanceof Qty) return v.v !== 0; if (v instanceof Range) return v.size > 0n; return true;
}
function numStr(d) {
  if (Number.isNaN(d)) return 'NaN'; if (!Number.isFinite(d)) return d > 0 ? 'Infinity' : '-Infinity';
  if (Number.isInteger(d) && Math.abs(d) < 1e16) return (Object.is(d, -0) ? '-0' : String(d)) + '.0';
  const a = Math.abs(d); if (a >= 1e-3 && a < 1e7) return String(d);
  let [m, e] = d.toExponential(14).split('e'); e = Number(e); const neg = m[0] === '-'; if (neg) m = m.slice(1);
  const dg = m.replace('.', '').replace(/0+$/, '') || '0', sc = dg.length - 1 - e; let r;
  if (sc >= 0 && e >= -6) r = e < 0 ? '0.' + '0'.repeat(-e - 1) + dg : dg.slice(0, e + 1) + (sc ? '.' + dg.slice(e + 1) : '');
  else r = dg[0] + (dg.length > 1 ? '.' + dg.slice(1) : '') + 'E' + (e < 0 ? '' : '+') + e;
  return (neg ? '-' : '') + r;
}
const quote = s => '"' + s.replace(/["\\\n\t\r{}\x00-\x1f]/g, c => ({ '"': '\\"', '\\': '\\\\', '\n': '\\n', '\t': '\\t', '\r': '\\r', '{': '\\{', '}': '\\}' })[c] || '\\u{' + c.charCodeAt(0).toString(16) + '}') + '"';
const str = v => typeof v === 'string' ? v : repr(v);
function repr(v, depth = 0) {
  if (depth > 60) return '...'; const r = x => repr(x, depth + 1);
  if (v === null || v === undefined) return 'null'; if (typeof v === 'string') return quote(v); if (typeof v === 'number') return numStr(v); if (typeof v === 'bigint' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return '[' + v.map(x => x === v ? '[...]' : r(x)).join(', ') + ']';
  if (v instanceof Sym) return ':' + v.name; if (v instanceof Tuple) return '(' + v.xs.map(r).join(', ') + (v.xs.length === 1 ? ',)' : ')');
  if (v instanceof Table) return '{' + [...v.arr.map(x => x === v ? '{...}' : r(x)), ...[...v.map].map(([k, x]) => (typeof k === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : r(k)) + ': ' + (x === v ? '{...}' : r(x)))].join(', ') + '}';
  if (v instanceof Range) return v.a + (v.inc ? '..' : '..<') + v.b; if (v instanceof Qty) return str(v.num()) + ' ' + v.u;
  if (v instanceof Obj) { const f = [...v.f].map(([k, x]) => k + ': ' + (x === v ? '...' : r(x))); return v.cls.name + (f.length ? ' { ' + f.join(', ') + ' }' : ' {}'); }
  if (v instanceof EVal) return v.xs.length ? v.v.name + '(' + v.xs.map((x, i) => (v.v.f[i][0] === '_' ? '' : v.v.f[i] + ': ') + r(x)).join(', ') + ')' : v.v.e.name + '.' + v.v.name;
  if (v instanceof RErr) return v.kind + '(' + quote(v.message) + ')'; if (v instanceof Cls || v instanceof Enum) return v.name; if (callable(v)) return '<fn ' + v.name + '>';
  if (v instanceof Mod) return '<module ' + v.name + '>'; if (v instanceof Task) return '<task>'; if (v instanceof Host) return v.api.show ? v.api.show(v.raw) : '<' + v.api.name + '>';
  return '<value>';
}
function equal(a, b, d = 0) {
  if (a === undefined) a = null; if (b === undefined) b = null; if (a === b) return true; if (a === null || b === null || d > 60) return false;
  if (isNum(a) && isNum(b)) return Number(a) === Number(b) && (typeof a !== typeof b || a === b);
  const all = (x, y) => x.length === y.length && x.every((v, i) => equal(v, y[i], d + 1));
  if (Array.isArray(a) && Array.isArray(b)) return all(a, b); if (a instanceof Tuple && b instanceof Tuple) return all(a.xs, b.xs);
  if (a instanceof Table && b instanceof Table) return all(a.arr, b.arr) && a.map.size === b.map.size && [...a.map].every(([k, v]) => b.map.has(k) && equal(v, b.map.get(k), d + 1));
  if (a instanceof Qty && b instanceof Qty) return a.same(b) ? a.base() === b.base() : false; if (a instanceof EVal && b instanceof EVal) return a.v === b.v && all(a.xs, b.xs);
  if (a instanceof Obj && b instanceof Obj) return a.cls === b.cls && a.cls.struct && [...a.f].every(([k, v]) => equal(v, b.f.get(k), d + 1));
  if (a instanceof Range && b instanceof Range) return a.a === b.a && a.b === b.b && a.inc === b.inc && a.step === b.step; if (a instanceof Host && b instanceof Host) return a.raw === b.raw;
  return false;
}
const ord = (x, y) => x < y ? -1 : x > y ? 1 : 0;
function compare(a, b) {
  if (isNum(a) && isNum(b)) return typeof a === typeof b ? ord(a, b) : ord(Number(a), Number(b)); if (typeof a === 'string' && typeof b === 'string') return ord(a, b);
  if (a instanceof Qty && b instanceof Qty) { if (a.same(b)) return ord(a.base(), b.base()); throw type(`Can't compare ${a.u} with ${b.u}.`); }
  if (a instanceof Qty && isNum(b)) return ord(a.v, Number(b)); if (b instanceof Qty && isNum(a)) return ord(Number(a), b.v);
  if (typeof a === 'boolean' && typeof b === 'boolean') return ord(+a, +b); if (a instanceof Sym && b instanceof Sym) return ord(a.name, b.name);
  if (a instanceof Tuple && b instanceof Tuple) return compare(a.xs, b.xs);
  if (Array.isArray(a) && Array.isArray(b)) { for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = compare(a[i], b[i]); if (c) return c; } return ord(a.length, b.length); }
  if (a instanceof EVal && b instanceof EVal && a.v.e === b.v.e) return ord(a.v.i, b.v.i);
  throw type(`Can't compare ${typeName(a)} with ${typeName(b)}.`, a == null || b == null ? 'One side is null; use ?? to give it a default.' : null);
}
const fit = v => { if (v > 9223372036854775807n || v < -9223372036854775808n) throw fail('MathError', 'Whole number overflow: the result is too big for an Int.'); return v; };
const MAXLEN = 5e7;
const roomFor = n => { if (n > MAXLEN) throw fail('ValueError', 'That would be too big for a page script to hold.'); };
function bin(op, a, b) {
  switch (op) {
    case '==': return equal(a, b); case '!=': return !equal(a, b); case 'in': return contains(b, a);
    case '<': case '>': case '<=': case '>=': { if (isNum(a) && isNum(b)) { return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b; } const c = compare(a, b); return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0; }
    case '&': case '|': case '^': case '<<': case '>>':
      if (typeof a === 'bigint' && typeof b === 'bigint') { const s = b & 63n; return BigInt.asIntN(64, op === '&' ? a & b : op === '|' ? a | b : op === '^' ? a ^ b : op === '<<' ? a << s : a >> s); }
      if (typeof a === 'boolean' && typeof b === 'boolean' && op !== '<<' && op !== '>>' && op !== '^') return op === '&' ? a && b : a || b;
      throw type(`'${op}' works on whole numbers, not ${typeName(a)} and ${typeName(b)}.`);
  }
  const zero = () => fail('MathError', "Can't divide by zero.");
  if (typeof a === 'bigint' && typeof b === 'bigint') {
    switch (op) { case '+': return fit(a + b); case '-': return fit(a - b); case '*': return fit(a * b); case '/': if (b === 0n) throw zero(); return fit(a / b); case '%': { if (b === 0n) throw zero(); const m = a % b; return m !== 0n && (m < 0n) !== (b < 0n) ? m + b : m; }
      case '**': if (b < 0n) throw fail('MathError', "A whole number to a negative power isn't whole: use a Float (2.0 ** -1)."); if (b > 64n && a !== 0n && a !== 1n && a !== -1n) fit(1n << 64n); return fit(a ** b); }
  }
  if (op === '+' && (typeof a === 'string' || typeof b === 'string')) { const r = str(a) + str(b); roomFor(r.length); return r; }
  if (isNum(a) && isNum(b)) { const x = Number(a), y = Number(b); switch (op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': if (y === 0) throw zero(); return x / y; case '%': if (y === 0) throw zero(); return x - Math.floor(x / y) * y; case '**': return x ** y; } }
  if (op === '+') { if (Array.isArray(a) && Array.isArray(b)) return a.concat(b); if (a instanceof Table && b instanceof Table) { const t = new Table(); t.arr = a.arr.concat(b.arr); t.map = new Map([...a.map, ...b.map]); return t; } if (a instanceof Tuple && b instanceof Tuple) return new Tuple(a.xs.concat(b.xs)); }
  if (op === '*') { if (typeof a === 'bigint' && typeof b === 'string') [a, b] = [b, a]; if (typeof b === 'bigint' && (typeof a === 'string' || Array.isArray(a))) { const n = b < 0n ? 0 : Number(b); roomFor(n * (a.length || 1)); return typeof a === 'string' ? a.repeat(n) : Array.from({ length: n }, () => a).flat(1); } }
  if (op === '%' && typeof a === 'string') return format(a, Array.isArray(b) ? b : [b]);
  if (a instanceof Qty || b instanceof Qty) return qty(op, a, b);
  throw type(op === '+' ? `Can't add ${typeName(a)} and ${typeName(b)}.` : `Can't use '${op}' on ${typeName(a)} and ${typeName(b)}.`);
}
function qty(op, a, b) {
  if (a instanceof Qty && b instanceof Qty) {
    if (op === '+' || op === '-') { if (!a.same(b)) throw type(`Can't ${op === '+' ? 'add' : 'subtract'} <${b.u}> ${op === '+' ? 'to' : 'from'} <${a.u}>.`); const y = a.u === b.u ? b : b.to(a.u), v = op === '+' ? a.v + y.v : a.v - y.v; return new Qty(v, a.u, a.w && y.w && Number.isInteger(v)); }
    if (op === '/' && a.same(b)) return a.base() / b.base(); throw type(`Can't use '${op}' on <${a.u}> and <${b.u}>.`);
  }
  if (a instanceof Qty && isNum(b)) { const y = Number(b), w = a.w && typeof b === 'bigint'; switch (op) { case '*': return new Qty(a.v * y, a.u, w); case '/': if (!y) throw fail('MathError', "Can't divide by zero."); return new Qty(a.v / y, a.u, w && a.v % y === 0); case '+': return new Qty(a.v + y, a.u, w); case '-': return new Qty(a.v - y, a.u, w); case '%': return new Qty(a.v % y, a.u, w); } }
  if (isNum(a) && op === '*') return new Qty(Number(a) * b.v, b.u, b.w && typeof a === 'bigint');
  throw type(op === '+' ? `Can't use '+' on ${typeName(a)} and ${typeName(b)}.` : `Can't use '${op}' on ${typeName(a)} and ${typeName(b)}.`);
}
function format(f, args) {
  let i = 0;
  return f.replace(/%([-+0, ]*)(\d*)(?:\.(\d+))?([dsfxXeb%n])/g, (m, fl, w, p, c) => {
    if (c === '%') return '%'; if (c === 'n') return '\n'; if (i >= args.length) throw fail('ValueError', `Bad format "${f}": Format specifier '${m}'`);
    let a = args[i++], r; if (a instanceof Qty) a = a.num();
    if (c === 's' || c === 'b') { r = str(a); if (p !== undefined) r = r.slice(0, +p); }
    else if (!isNum(a) || ((c === 'd' || c === 'x' || c === 'X') !== (typeof a === 'bigint'))) throw fail('ValueError', `Bad format "${f}": ${c} != ${typeName(a)}`);
    else { const neg = a < 0; const n = neg ? -a : a; r = c === 'd' ? String(n) : c === 'x' ? n.toString(16) : c === 'X' ? n.toString(16).toUpperCase() : c === 'e' ? n.toExponential(p === undefined ? 6 : Math.min(+p, 100)).replace(/e([+-])(\d)$/, 'e$10$2') : n.toFixed(p === undefined ? 6 : Math.min(+p, 100)); if (fl.includes(',')) r = r.replace(/^\d+/, x => x.replace(/\B(?=(\d{3})+$)/g, ',')); const sg = neg ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : ''; if (fl.includes('0') && w) r = r.padStart(Math.min(+w, 1000) - sg.length, '0'); r = sg + r; }
    return w ? fl.includes('-') ? r.padEnd(Math.min(+w, 1000)) : r.padStart(Math.min(+w, 1000)) : r;
  });
}
function contains(c, x) {
  if (typeof c === 'string') return c.includes(str(x)); if (Array.isArray(c)) return c.some(o => equal(o, x)); if (c instanceof Tuple) return c.xs.some(o => equal(o, x)); if (c instanceof Table) return c.has(x) || c.arr.some(o => equal(o, x));
  if (c instanceof Range) { if (typeof x !== 'bigint') return false; const lo = c.step > 0n ? c.a : (c.inc ? c.b : c.b + 1n), hi = c.step > 0n ? (c.inc ? c.b : c.b - 1n) : c.a; return x >= lo && x <= hi && (x - c.a) % c.step === 0n; }
  if (c == null) return false; if (c instanceof Obj) return typeof x === 'string' && c.f.has(x); throw type(`Can't use 'in' with ${typeName(c)}.`);
}
function iter(v) {
  if (Array.isArray(v)) return v.slice(); if (v instanceof Tuple) return v.xs; if (v instanceof Range) return v; if (typeof v === 'string') return cps(v); if (v instanceof Table) return v.arr.length ? v.arr.slice() : [...v.map.keys()];
  if (v instanceof Enum) return [...v.vs.values()].map(x => x.unit || x); if (v == null) throw type("Can't loop over null."); throw type(`Can't loop over ${typeName(v)}.`);
}
const toList = v => { if (v instanceof Range) roomFor(Number(v.size)); return [...iter(v)]; };
function lidx(n, i) { if (typeof i !== 'bigint') throw type(`List positions are whole numbers, not ${typeName(i)}.`); const j = i < 0n ? i + BigInt(n) : i; if (j < 0n || j >= BigInt(n)) throw fail('IndexError', `Position ${i} is outside the list (it has ${n} item${n === 1 ? '' : 's'}).`, n ? `Positions go from 0 to ${n - 1}, or -1 for the last.` : 'The list is empty.'); return Number(j); }
function index(o, i) {
  if (Array.isArray(o)) return i instanceof Range ? slice(o, i.a, i.inc ? i.b + 1n : i.b) : o[lidx(o.length, i)]; if (o instanceof Tuple) return o.xs[lidx(o.xs.length, i)];
  if (typeof o === 'string') { if (i instanceof Range) return slice(o, i.a, i.inc ? i.b + 1n : i.b); const c = cps(o); return c[lidx(c.length, i)]; }
  if (o instanceof Table) return o.get(i); if (o instanceof EVal) return typeof i === 'bigint' ? o.xs[lidx(o.xs.length, i)] : (o.xs[o.v.f.indexOf(str(i))] ?? null); if (o instanceof Obj && typeof i === 'string' && o.f.has(i)) return o.f.get(i);
  if (o instanceof Range) { if (typeof i !== 'bigint') throw type('Range positions are whole numbers.'); const n = o.size, j = i < 0n ? i + n : i; if (j < 0n || j >= n) throw fail('IndexError', `Index ${i} is outside the range (size ${n}).`); return o.a + j * o.step; }
  if (o == null) throw type("Can't index null.", "Use x?[i] to skip when it's null."); throw type(`${typeName(o)} can't be indexed with [ ].`);
}
function slice(o, a, b, s) {
  const xs = Array.isArray(o) ? o : o instanceof Tuple ? o.xs : typeof o === 'string' ? cps(o) : null; if (!xs) throw type(`${typeName(o)} can't be sliced.`);
  const n = xs.length; let st = 1; if (s != null) { if (typeof s !== 'bigint') throw type('A slice step is a whole number.'); if (s === 0n) throw fail('ValueError', "A slice step can't be 0."); st = Number(s); }
  const at = v => { if (typeof v !== 'bigint') throw type('Slice positions are whole numbers.'); return Number(v < 0n ? v + BigInt(n) : v); }, up = (v, d) => v == null ? d : Math.max(0, Math.min(n, at(v))), dn = v => Math.max(-1, Math.min(n - 1, at(v))), out = [];
  if (st > 0) for (let i = up(a, 0), e = up(b, n); i < e; i += st) out.push(xs[i]); else for (let i = a == null ? n - 1 : dn(a), e = b == null ? -1 : dn(b); i > e; i += st) out.push(xs[i]);
  return Array.isArray(o) ? out : o instanceof Tuple ? new Tuple(out) : out.join('');
}
function toInt(v) {
  if (typeof v === 'bigint') return v; if (typeof v === 'number') { if (!Number.isFinite(v)) throw fail('ValueError', `Can't make an Int from ${numStr(v)}.`); return BigInt(Math.trunc(v)); } if (typeof v === 'boolean') return v ? 1n : 0n; if (v instanceof Qty) return BigInt(Math.trunc(v.v));
  if (typeof v === 'string') { const t = v.trim().replace(/_/g, ''); if (/^[+-]?\d+$/.test(t)) return fit(BigInt(t.replace('+', ''))); if (/^0[xb][0-9a-f]+$/i.test(t)) return BigInt(t); if (/^[+-]?\d*\.\d+$/.test(t)) return BigInt(Math.trunc(+t)); throw fail('ValueError', `"${v}" is not a whole number.`); }
  throw type(`Can't turn ${typeName(v)} into Int.`);
}
function toFloat(v) { if (isNum(v)) return Number(v); if (v instanceof Qty) return v.v; if (typeof v === 'boolean') return v ? 1 : 0; if (typeof v === 'string') { const n = v.trim() ? Number(v.trim()) : NaN; if (Number.isNaN(n)) throw fail('ValueError', `"${v}" is not a number.`); return n; } throw type(`Expected a number, got ${typeName(v)} (${str(v)}).`); }
const millis = d => { let r; if (d instanceof Qty) { if (fam(d.u) !== TIME) throw type(`A ${d.u} is not a length of time.`); r = d.base() * 1000; } else if (isNum(d)) r = Number(d) * 1000; else throw type(`A delay is a time like 5.sec, 200.ms or 10.frames (or a number of seconds), not ${typeName(d)}.`); return Math.max(0, Math.min(2147483647, Math.round(r))); };
function toJson(v, d = 0) {
  if (d > 100) throw fail('JsonError', 'This value is nested too deeply for JSON.'); const r = x => toJson(x, d + 1);
  if (v == null) return 'null'; if (typeof v === 'bigint' || typeof v === 'boolean') return String(v); if (typeof v === 'number') return Number.isFinite(v) ? numStr(v) : 'null'; if (typeof v === 'string') return JSON.stringify(v); if (v instanceof Sym) return JSON.stringify(v.name);
  if (Array.isArray(v)) return '[' + v.map(r).join(',') + ']'; if (v instanceof Tuple) return '[' + v.xs.map(r).join(',') + ']'; if (v instanceof Obj) return '{' + [...v.f].map(([k, x]) => JSON.stringify(k) + ':' + r(x)).join(',') + '}';
  if (v instanceof Table) return v.map.size || !v.arr.length ? '{' + v.entries().map(([k, x]) => JSON.stringify(str(k)) + ':' + r(x)).join(',') + '}' : '[' + v.arr.map(r).join(',') + ']'; return JSON.stringify(str(v));
}
function fromJson(s) {
  let j; try { j = JSON.parse(s, function (k, v, c) { if (typeof v !== 'number') return v; const t = c && c.source; return (t !== undefined ? /^-?\d+$/.test(t) : Number.isInteger(v)) ? { i: BigInt(t !== undefined ? t : v) } : { n: v }; }); } catch (e) { throw fail('JsonError', 'Not valid JSON: ' + e.message); }
  const go = v => { if (v === null || typeof v !== 'object') return v; if (Array.isArray(v)) return v.map(go); if (typeof v.i === 'bigint') return v.i >= -(2n ** 63n) && v.i < 2n ** 63n ? v.i : Number(v.i); if (Object.keys(v).length === 1 && typeof v.n === 'number') return v.n; return Table.of(new Map(Object.entries(v).map(([k, x]) => [k, go(x)]))); };
  return go(j);
}
const rx = (s, f = '') => { try { return new RegExp(s, f); } catch (e) { throw fail('ValueError', 'Bad regex: ' + e.message); } };
const rxAll = (s, re) => [...s.matchAll(rx(re, 'g'))].map(m => m.length === 1 ? m[0] : m.length === 2 ? m[1] ?? null : m.slice(1).map(x => x ?? null));

// ------------------------------------------------------------------------------------------------- built-in methods
// a = {pos, named, block}; arg(a, i) with a helpful error; fnA picks the function argument (or the { } block)
const arg = (a, i) => { if (i >= a.pos.length) throw type(`This needs ${i + 1} argument${i ? 's' : ''}, and got ${a.pos.length}.`); return a.pos[i]; };
const sArg = (a, i) => str(arg(a, i)), iArg = (a, i) => { const v = arg(a, i); if (typeof v !== 'bigint') throw type(`Argument ${i + 1} should be a whole number, not ${typeName(v)}.`); return v; };
const fnA = (a, i) => { if (a.block && i >= a.pos.length) return a.block; const f = arg(a, i); if (!callable(f)) throw type(`Argument ${i + 1} should be a function, not ${typeName(f)}.`); return f; };
const hasF = a => a.pos.length > 0 || a.block, flag = (a, k) => truthy(a.named.get(k));
const words = s => s.trim().split(/\s+/).filter(Boolean);
const cap1 = s => s.slice(0, 1).toUpperCase() + s.slice(1);
const padS = (s, n, w, l) => { const c = cps(s).length, k = Number(n) - c; if (k <= 0 || !w) return s; roomFor(k); const p = w.repeat(Math.ceil(k / w.length)).slice(0, k); return l ? p + s : s + p; };
const strip = (s, a, l, r) => { if (!a.pos.length) return l && r ? s.trim() : l ? s.trimStart() : s.trimEnd(); const c = sArg(a, 0); let i = 0, j = s.length; while (l && i < j && c.includes(s[i])) i++; while (r && j > i && c.includes(s[j - 1])) j--; return s.slice(i, j); };
const alias = (o, m) => { for (const [k, v] of Object.entries(m)) for (const n of v.split(' ')) o[n] = o[k]; return o; };

const S = alias(bare({
  len: (s, a) => BigInt(cps(s).length), count: (s, a) => a.pos.length ? BigInt(sArg(a, 0) ? s.split(sArg(a, 0)).length - 1 : 0) : BigInt(cps(s).length), upper: s => s.toUpperCase(), lower: s => s.toLowerCase(),
  trim: (s, a) => strip(s, a, 1, 1), trim_start: (s, a) => strip(s, a, 1, 0), trim_end: (s, a) => strip(s, a, 0, 1),
  split: (s, a) => { if (!a.pos.length) return words(s); const p = sArg(a, 0), n = Number(a.pos[1] ?? a.named.get('limit') ?? -1n); if (!p) return cps(s); const x = s.split(p); return n > 0 && x.length > n ? [...x.slice(0, n - 1), x.slice(n - 1).join(p)] : x; },
  words, lines: s => { if (!s) return []; const x = s.split(/\r?\n/); if (x[x.length - 1] === '') x.pop(); return x; }, chars: s => cps(s), contains: (s, a) => s.includes(sArg(a, 0)), starts_with: (s, a) => s.startsWith(sArg(a, 0)), ends_with: (s, a) => s.endsWith(sArg(a, 0)),
  replace: (s, a) => s.split(sArg(a, 0)).join(sArg(a, 1)), replace_first: (s, a) => s.replace(sArg(a, 0), () => sArg(a, 1)), find: (s, a) => { const i = s.indexOf(sArg(a, 0)); return i < 0 ? null : BigInt(cps(s.slice(0, i)).length); }, index_of: (s, a) => { const i = s.indexOf(sArg(a, 0)); return i < 0 ? -1n : BigInt(cps(s.slice(0, i)).length); },
  repeat: (s, a) => bin('*', s, iArg(a, 0)), reversed: s => cps(s).reverse().join(''), is_empty: s => !s, is_blank: s => !s.trim(), is_digit: s => /^-?\d+(\.\d+)?$/.test(s.trim()), to_int: s => toInt(s), to_float: s => toFloat(s), to_sym: s => Sym.of(s),
  pad_left: (s, a) => padS(s, iArg(a, 0), a.pos.length > 1 ? sArg(a, 1) : ' ', true), pad_right: (s, a) => padS(s, iArg(a, 0), a.pos.length > 1 ? sArg(a, 1) : ' ', false), center: (s, a) => { const w = Number(iArg(a, 0)), n = cps(s).length; if (n >= w) return s; roomFor(w); const l = (w - n) >> 1; return ' '.repeat(l) + s + ' '.repeat(w - n - l); },
  capitalize: cap1, title: s => s.replace(/(^|[\s_-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()), substring: (s, a) => slice(s, arg(a, 0), a.pos[1] ?? null), slice: (s, a) => slice(s, a.pos[0] ?? null, a.pos[1] ?? null), matches: (s, a) => rx(sArg(a, 0)).test(s), find_all: (s, a) => rxAll(s, sArg(a, 0)), regex_replace: (s, a) => s.replace(rx(sArg(a, 0), 'g'), sArg(a, 1)),
  format: (s, a) => { if (!a.named.size) return format(s, a.pos); for (const [k, v] of a.named) s = s.split('{' + k + '}').join(str(v)); return s; }, json: s => fromJson(s),
}), { len: 'size', upper: 'to_upper uppercase', lower: 'to_lower lowercase', trim: 'strip', trim_start: 'lstrip', trim_end: 'rstrip', contains: 'includes', starts_with: 'startswith', ends_with: 'endswith', reversed: 'reverse', is_digit: 'is_number is_numeric', to_int: 'parse_int', to_float: 'parse_float', to_sym: 'to_symbol', pad_left: 'pad_start', pad_right: 'pad_end', substring: 'substr', find_all: 'scan', regex_replace: 'sub', json: 'parse_json' });
const S_P = bare({ length: s => BigInt(cps(s).length), first: s => cps(s)[0] ?? null, last: s => cps(s).pop() ?? null });

const N = alias(bare({
  times: function* (n, a, I) { const f = fnA(a, 0); for (let i = 0n, c = toInt(n); i < c; i++) { yield* I.tick(); yield* I.call(f, i); } return null; },
  up_to: function* (n, a, I) { return yield* span(n, a, I, 1n); }, down_to: function* (n, a, I) { return yield* span(n, a, I, -1n); },
  abs: n => typeof n === 'bigint' ? fit(n < 0n ? -n : n) : Math.abs(n), round: (n, a) => { if (!a.pos.length) return typeof n === 'bigint' ? n : toInt(Math.floor(n + 0.5)); const d = Number(iArg(a, 0)); if (typeof n === 'bigint') return d >= 0 ? Number(n) : Number(n); const t = numStr(n); if (/E/.test(t) || d < 0 || d > 20) return Number(n.toFixed(Math.max(0, Math.min(20, d)))); const neg = t[0] === '-', [i, f = ''] = t.replace('-', '').split('.'); let v = BigInt(i + f.padEnd(d + 1, '0').slice(0, d)); if ((f[d] || '0') >= '5') v++; const x = String(v).padStart(d + 1, '0'); return Number((neg ? '-' : '') + (d ? x.slice(0, -d) + '.' + x.slice(-d) : x)); },
  floor: n => typeof n === 'bigint' ? n : toInt(Math.floor(n)), ceil: n => typeof n === 'bigint' ? n : toInt(Math.ceil(n)), clamp: (n, a) => compare(n, arg(a, 0)) < 0 ? a.pos[0] : compare(n, arg(a, 1)) > 0 ? a.pos[1] : n, to_int: n => toInt(n), to_float: n => Number(n),
  hex: n => BigInt.asUintN(64, toInt(n)).toString(16), bin: n => BigInt.asUintN(64, toInt(n)).toString(2), is_even: n => toInt(n) % 2n === 0n, is_odd: n => toInt(n) % 2n !== 0n, sqrt: n => Math.sqrt(Number(n)), pow: (n, a) => bin('**', n, arg(a, 0)), fmt: (n, a) => format(sArg(a, 0), [n]),
}), { up_to: 'upto', down_to: 'downto', to_int: 'int', to_float: 'float', fmt: 'format' });
function* span(n, a, I, st) { const r = new Range(toInt(n), iArg(a, 0), true, st), f = a.block || (a.pos.length > 1 ? fnA(a, 1) : null); if (!f) return r; for (const i of r) { yield* I.tick(); yield* I.call(f, i); } return null; }
const Q_P = bare({ value: q => q.num(), number: q => q.num(), unit: q => q.u, millis: q => BigInt(Math.round(q.base() * 1000)), ms_total: q => BigInt(Math.round(q.base() * 1000)), secs: q => q.base(), seconds_total: q => q.base() });
const Q = bare({ to: (q, a) => q.to(a.pos[0] instanceof Sym ? a.pos[0].name : sArg(a, 0)), abs: q => new Qty(Math.abs(q.v), q.u, q.w), round: q => new Qty(Math.round(q.v), q.u, true) });

function* keysOf(l, f, I) { const out = []; for (const o of l) { yield* I.tick(); out.push([yield* I.call(f, o), o]); } return out; }
function* sortBy(l, f, I, desc) { const k = yield* keysOf(l, f, I); k.sort((x, y) => desc ? compare(y[0], x[0]) : compare(x[0], y[0])); return k.map(x => x[1]); }
function* sortA(l, a, I) {
  if (!hasF(a)) return l.slice().sort(compare); const f = fnA(a, 0); if (!(f instanceof Fn && f.n.ps.length >= 2 && f.n.ps[1].name !== 'it')) return yield* sortBy(l, f, I);
  const ms = function* (x) { if (x.length < 2) return x; const m = x.length >> 1, p = yield* ms(x.slice(0, m)), q = yield* ms(x.slice(m)), o = []; let i = 0, j = 0; while (i < p.length && j < q.length) { yield* I.tick(); o.push(toInt(yield* I.call(f, p[i], q[j])) <= 0n ? p[i++] : q[j++]); } return o.concat(p.slice(i), q.slice(j)); }; return yield* ms(l);
}
const put = (l, xs) => { l.length = 0; for (const x of xs) l.push(x); return l; };
function* first(l, f, I) { for (const o of l.slice()) { yield* I.tick(); if (truthy(yield* I.call(f, o))) return [o]; } return null; }
function* keep(l, a, I, yes) { const f = fnA(a, 0), o = []; for (const x of l.slice()) { yield* I.tick(); if (truthy(yield* I.call(f, x)) === yes) o.push(x); } return o; }
const L = alias(bare({
  len: function* (l, a, I) { return hasF(a) ? BigInt((yield* keep(l, a, I, true)).length) : BigInt(l.length); }, push: (l, a) => { roomFor(l.length); l.push(...a.pos); return l; }, pop: (l, a) => { if (!l.length) throw fail('IndexError', "Can't pop from an empty list."); return l.splice(a.pos.length ? lidx(l.length, a.pos[0]) : l.length - 1, 1)[0]; },
  shift: l => { if (!l.length) throw fail('IndexError', "Can't take from an empty list."); return l.shift(); }, unshift: (l, a) => { l.unshift(...a.pos); return l; }, insert: (l, a) => { let i = Number(iArg(a, 0)); if (i < 0) i += l.length + 1; if (i < 0 || i > l.length) throw fail('IndexError', `Can't insert at ${a.pos[0]}.`); l.splice(i, 0, arg(a, 1)); return l; },
  remove: (l, a) => { const i = l.findIndex(o => equal(o, arg(a, 0))); if (i < 0) return false; l.splice(i, 1); return true; }, remove_at: (l, a) => l.splice(lidx(l.length, arg(a, 0)), 1)[0], clear: l => put(l, []), extend: (l, a) => { for (const x of toList(arg(a, 0))) l.push(x); return l; }, concat: (l, a) => l.concat(toList(arg(a, 0))), contains: (l, a) => contains(l, arg(a, 0)), index_of: (l, a) => BigInt(l.findIndex(o => equal(o, arg(a, 0)))),
  first: function* (l, a, I) { if (!hasF(a)) return l.length ? l[0] : null; const r = yield* first(l, fnA(a, 0), I); return r ? r[0] : null; }, find: function* (l, a, I) { const r = yield* first(l, fnA(a, 0), I); return r ? r[0] : null; }, find_index: function* (l, a, I) { const f = fnA(a, 0); for (let i = 0; i < l.length; i++) if (truthy(yield* I.call(f, l[i]))) return BigInt(i); return -1n; }, last: l => l.length ? l[l.length - 1] : null, is_empty: l => !l.length,
  map: function* (l, a, I) { const f = fnA(a, 0), o = []; for (const x of l.slice()) { yield* I.tick(); o.push(yield* I.call(f, x)); } return o; }, flat_map: function* (l, a, I) { const o = []; for (const x of yield* L.map(l, a, I)) o.push(...toList(x)); return o; }, filter: function* (l, a, I) { return yield* keep(l, a, I, true); }, reject: function* (l, a, I) { return yield* keep(l, a, I, false); },
  reduce: function* (l, a, I) { let f, acc, i = 0; if (a.pos.length >= 2) { acc = a.pos[0]; f = fnA(a, 1); } else if (a.pos.length === 1 && callable(a.pos[0]) && !a.block) { if (!l.length) throw fail('ValueError', "Can't reduce an empty list without a starting value."); f = a.pos[0]; acc = l[0]; i = 1; } else { acc = a.pos[0] ?? null; f = fnA(a, 1); } for (; i < l.length; i++) { yield* I.tick(); acc = yield* I.call(f, acc, l[i]); } return acc; },
  each: function* (l, a, I) { const f = fnA(a, 0); for (const x of l.slice()) { yield* I.tick(); yield* I.call(f, x); } return null; }, each_with_index: function* (l, a, I) { const f = fnA(a, 0); let i = 0n; for (const x of l.slice()) { yield* I.tick(); yield* I.call(f, x, i++); } return null; }, enumerate: l => l.map((x, i) => new Tuple([BigInt(i), x])),
  sort: function* (l, a, I) { return put(l, yield* sortA(l, a, I)); }, sorted: function* (l, a, I) { const r = yield* sortA(l, a, I); return flag(a, 'desc') || flag(a, 'reverse') ? r.reverse() : r; }, sort_by: function* (l, a, I) { const r = yield* sortBy(l, fnA(a, 0), I), d = a.pos[1] ?? a.named.get('order'); return (d instanceof Sym && d.name === 'desc') || flag(a, 'desc') ? r.reverse() : r; }, sort_by_desc: function* (l, a, I) { return yield* sortBy(l, fnA(a, 0), I, true); },
  reverse: l => l.reverse(), reversed: l => l.slice().reverse(), join: (l, a) => l.map(str).join(a.pos.length ? sArg(a, 0) : ''), sum: function* (l, a, I) { let s = 0n; for (const x of hasF(a) ? yield* L.map(l, a, I) : l) s = bin('+', s, x); return s; },
  min: function* (l, a, I) { return yield* best(l, hasF(a) ? fnA(a, 0) : null, I, -1); }, max: function* (l, a, I) { return yield* best(l, hasF(a) ? fnA(a, 0) : null, I, 1); }, avg: l => l.length ? l.reduce((s, x) => s + toFloat(x), 0) / l.length : null,
  any: function* (l, a, I) { return hasF(a) ? !!(yield* first(l, fnA(a, 0), I)) : l.some(truthy); }, all: function* (l, a, I) { return hasF(a) ? (yield* keep(l, a, I, false)).length === 0 : l.every(truthy); }, none: function* (l, a, I) { return !(yield* first(l, fnA(a, 0), I)); }, take: (l, a) => l.slice(0, Math.max(0, Number(iArg(a, 0)))), skip: (l, a) => l.slice(Math.max(0, Number(iArg(a, 0)))), take_while: function* (l, a, I) { const o = [], f = fnA(a, 0); for (const x of l) { if (!truthy(yield* I.call(f, x))) break; o.push(x); } return o; },
  distinct: l => l.filter((x, i) => l.findIndex(y => equal(x, y)) === i), group_by: function* (l, a, I) { const t = new Table(); for (let [k, o] of yield* keysOf(l.slice(), fnA(a, 0), I)) { if (k instanceof Sym) k = k.name; if (!t.map.has(k)) t.map.set(k, []); t.map.get(k).push(o); } return t; }, partition: function* (l, a, I) { return new Tuple([yield* keep(l, a, I, true), yield* keep(l, a, I, false)]); }, chunk: (l, a) => { const n = Number(iArg(a, 0)), o = []; if (n <= 0) throw fail('ValueError', 'Chunk size must be at least 1.'); for (let i = 0; i < l.length; i += n) o.push(l.slice(i, i + n)); return o; },
  flatten: l => l.flat(1), zip: (l, a) => { const b = toList(arg(a, 0)); return l.slice(0, b.length).map((x, i) => new Tuple([x, b[i]])); }, slice: (l, a) => slice(l, a.pos[0] ?? null, a.pos[1] ?? null), copy: l => l.slice(), shuffle: l => { const o = l.slice(); for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; }, random: l => l.length ? l[Math.floor(Math.random() * l.length)] : null,
  to_table: l => { const t = new Table(); for (const o of l) { const p = toList(o); if (p.length !== 2) throw fail('ValueError', 'to_map needs a list of [key, value] pairs.'); t.set(p[0], p[1]); } return t; }, to_tuple: l => new Tuple(l.slice()),
}), { len: 'count size', push: 'append add', shift: 'pop_front', unshift: 'push_front prepend', contains: 'includes has', map: 'select', filter: 'where', reduce: 'fold aggregate', each: 'for_each', sort_by: 'order_by', sort_by_desc: 'order_by_desc', avg: 'average mean', skip: 'drop', distinct: 'unique uniq', chunk: 'chunks', copy: 'clone', shuffle: 'shuffled', random: 'sample', to_table: 'to_map' });
function* best(l, f, I, d) { if (!l.length) return null; const k = f ? yield* keysOf(l, f, I) : l.map(x => [x, x]); return k.reduce((a, b) => compare(b[0], a[0]) * d > 0 ? b : a)[1]; }
const L_P = bare({ length: l => BigInt(l.length) });
const T = alias(bare({
  keys: t => t.entries().map(e => e[0]), values: t => t.entries().map(e => e[1]), items: t => t.entries().map(e => new Tuple(e)), get: (t, a) => t.has(arg(a, 0)) ? t.get(a.pos[0]) : a.pos[1] ?? null, has: (t, a) => t.has(arg(a, 0)), set: (t, a) => { t.set(arg(a, 0), arg(a, 1)); return t; }, remove: (t, a) => t.remove(arg(a, 0)), len: t => BigInt(t.size), is_empty: t => !t.size, push: (t, a) => { t.arr.push(...a.pos); return t; },
  merge: (t, a) => { const o = arg(a, 0); if (!(o instanceof Table)) throw type('merge needs another table.'); t.arr.push(...o.arr); for (const [k, v] of o.map) t.map.set(k, v); return t; }, each: function* (t, a, I) { const f = fnA(a, 0); for (const [k, v] of t.entries()) { yield* I.tick(); yield* I.call(f, k, v); } return null; },
  map_values: function* (t, a, I) { const f = fnA(a, 0), o = new Table(); for (const v of t.arr) o.arr.push(yield* I.call(f, v)); for (const [k, v] of t.map) o.map.set(k, yield* I.call(f, v)); return o; }, filter: function* (t, a, I) { const f = fnA(a, 0), o = new Table(); for (const [k, v] of t.map) if (truthy(yield* I.call(f, k, v))) o.map.set(k, v); for (const v of t.arr) if (truthy(yield* I.call(f, v))) o.arr.push(v); return o; }, copy: t => { const o = new Table(); o.arr = t.arr.slice(); o.map = new Map(t.map); return o; },
}), { items: 'entries pairs', has: 'contains contains_key has_key', set: 'put', remove: 'delete', len: 'size count', push: 'append add', merge: 'update', each: 'for_each', filter: 'where', copy: 'clone' });
const T_P = bare({ length: t => BigInt(t.size), list: t => t.arr.slice() });
const G = bare({ to_list: r => toList(r), reversed: r => { const n = r.size; return n ? new Range(r.a + (n - 1n) * r.step, r.a, true, -r.step) : r; }, step: (r, a) => new Range(r.a, r.b, r.inc, iArg(a, 0)), contains: (r, a) => contains(r, arg(a, 0)) });
const COMMON = bare({ to_string: v => str(v), toString: v => str(v), str: v => str(v), repr: v => repr(v) });
const NONE = {};

class Interp {
  constructor(host = {}) {
    this.host = host; this.g = new Env(null); this.mods = bare({}); this.steps = 0; this.slice = 0; this.timers = new Set(); this.stopped = false; this.depth = 0; this.pending = 0; this.idle = [];
    this.out = host.print || (s => console.log(s)); install(this);
  }
  now() { return root.performance ? root.performance.now() : Date.now(); }
  /** Called in every loop: stops a stopped script, and lets the page breathe when this turn has run for a while. */
  *tick() { if (this.stopped) throw fail('Error', 'The script was stopped.'); if ((++this.steps & 511) === 0 && this.now() - this.slice > 10) yield new Promise(r => setTimeout(r, 0)); }
  /** Runs a generator: straight through when it never waits, otherwise returns a promise for the rest. */
  drive(gen) {
    const go = (m, x) => { for (;;) { this.slice = this.now(); const save = this.depth; let r; try { r = gen[m](x); } finally { this.depth = save; } if (r.done) return r.value; const y = r.value; if (y instanceof Promise) return y.then(v => go('next', v), e => go('throw', e)); m = 'next'; x = y; } };
    return go('next');
  }
  run(src) { const ast = typeof src === 'string' ? R.parse(src) : src; return this.drive(this.top(ast)); }
  *top(ast) { const env = new Env(this.g), d = []; env.defers = d; try { this.hoist(ast, env); return yield* this.stmts(ast, env); } catch (e) { if (e instanceof Ret) return e.v; if (e === BRK || e === CNT) throw fail('SyntaxError', 'break and continue only work inside a loop.'); throw e; } finally { yield* this.defers(d); } }
  /** Calls a script function from outside (an event, a timer); errors go to the host. */
  fire(f, ...args) { if (this.stopped) return null; try { const r = this.drive(this.call(f, ...args)); return r instanceof Promise ? r.catch(e => this.report(e)) : r; } catch (e) { this.report(e); return null; } }
  report(e) { if (this.stopped) return; const x = this.wrap(e); if (this.host.error) this.host.error(x); else console.error(String(x), x.line ? 'line ' + x.line : ''); }
  wrap(e) { if (e instanceof RErr) return e; if (e instanceof R.RbisSyntaxError) { const x = fail('SyntaxError', e.message, e.hint); x.line = e.line; return x; } if (e instanceof Ret || e === BRK || e === CNT) return fail('SyntaxError', 'return, break or continue in the wrong place.'); if (e instanceof RangeError) return fail('Error', 'Too many nested calls: does a function call itself for ever?'); return fail('Error', String(e && e.message || e)); }
  stop() { this.stopped = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  later(ms, gen) { const o = { off: false }; this.pending++; const end = () => { if (--this.pending === 0) this.idle.splice(0).forEach(f => f()); }; const id = setTimeout(() => { this.timers.delete(id); let r; try { r = this.drive(gen()); } catch (e) { this.quiet(e); } if (r instanceof Promise) r.catch(e => this.quiet(e)).finally(end); else end(); }, ms); this.timers.add(id); o.cancel = () => { if (!this.timers.has(id)) return false; clearTimeout(id); this.timers.delete(id); end(); return true; }; return o; }
  quiet(e) { if (!(e instanceof Ret) && e !== BRK && e !== CNT) this.report(e); }
  whenIdle() { return this.pending ? new Promise(r => this.idle.push(r)).then(() => this.whenIdle()) : Promise.resolve(); }

  hoist(ss, env) { for (const s of ss) if (s.t === 'Fn' && s.name && !s.lam) env.def(s.name, new Fn(s, env, null), 'fn'); }
  *stmts(ss, env) { let v = null; for (const s of ss) { const t = s.t; v = t === 'Fn' && !s.lam ? null : yield* this.ev(s, env); if (STMT[t]) v = t === 'Try' || t === 'Block' ? v : null; } return v; }
  *block(b, env) { if (b.t !== 'Block') return yield* this.ev(b, env); const e = new Env(env); this.hoist(b.s, e); return yield* this.stmts(b.s, e); }
  *defers(d) { let first = null; while (d.length) { const [b, e] = d.pop(); try { yield* this.block(b, e); } catch (x) { if (!first) first = x; } } if (first) throw first; }
  frame(env) { for (let e = env; e; e = e.up) if (e.defers) return e.defers; return null; }
  self(env) { const b = env.find('self'); return b ? b.v : undefined; }

  lookup(n, env) {
    const b = env.find(n.n); if (b) return b.v; const s = this.self(env);
    if (s instanceof Obj) { if (s.f.has(n.n)) return s.f.get(n.n); const m = s.cls.method(n.n); if (m) return new Fn(m, s.cls.env, s); const st = s.cls.static_(n.n); if (st) return new Fn(st, s.cls.env, null); }
    throw fail('NameError', `'${n.n}' isn't defined.`, ELSE_MODS.has(n.n) ? `The ${n.n} module works in rbis on your computer, not inside a web page.` : null);
  }
  member(o, n) {
    let p, m;
    if (typeof o === 'string') { p = S_P; m = S; } else if (isNum(o)) { const u = UALIAS[n] || n; if (u in TIME || u in DATA) return new Qty(Number(o), u, typeof o === 'bigint'); if (n === 'percent') return new Qty(Number(o), '%', typeof o === 'bigint'); m = N; } else if (Array.isArray(o)) { p = L_P; m = L; }
    else if (o instanceof Table) { if (o.map.has(n)) { const v = o.map.get(n); return v instanceof Fn && v.n.self ? new Fn(v.n, v.env, o) : v; } p = T_P; m = T; }
    else if (o instanceof Obj) { if (o.f.has(n)) return o.f.get(n); const f = o.cls.method(n) || o.cls.static_(n); if (f) return new Fn(f, o.cls.env, o); if (n === 'copy' || n === 'clone') return new Nat(n, () => { const c = new Obj(o.cls); c.f = new Map(o.f); return c; }); }
    else if (o instanceof Cls) { const f = o.static_(n) || (o.method(n)); if (f) return new Fn(f, o.env, null); if (n === 'name') return o.name; if (n === 'new') return o; }
    else if (o instanceof Enum) { const v = o.vs.get(n); if (v) return v.unit || v; if (n === 'values') return new Nat(n, () => [...o.vs.values()].map(x => x.unit || x)); if (n === 'name') return o.name; }
    else if (o instanceof EVal) { const i = o.v.f.indexOf(n); if (i >= 0) return o.xs[i]; if (n === 'variant' || n === 'name') return o.v.name; if (n === 'ordinal') return BigInt(o.v.i); if (n === 'values') return o.xs.slice(); }
    else if (o instanceof RErr) { if (n === 'message') return o.message; if (n === 'kind') return o.kind; if (n === 'hint') return o.hint; if (n === 'line') return BigInt(o.line || 0); if (o.fields.has(n)) return o.fields.get(n); }
    else if (o instanceof Qty) { const u = UALIAS[n] || n; if (fam(u) && fam(u) === fam(o.u)) return o.to(u); p = Q_P; m = Q; } else if (o instanceof Tuple) { if (n === 'length' || n === 'len' || n === 'size') return BigInt(o.xs.length); if (n === 'first') return o.xs[0] ?? null; if (n === 'last') return o.xs[o.xs.length - 1] ?? null; if (n === 'to_list') return new Nat(n, () => o.xs.slice()); if (/^_?\d+$/.test(n)) return o.xs[lidx(o.xs.length, BigInt(n.replace('_', '')))]; }
    else if (o instanceof Range) { m = G; if (n === 'start' || n === 'from') return o.a; if (n === 'end' || n === 'to') return o.b; if (!(n in G)) { if (n in L) return new Nat(n, (a, I) => L[n](toList(o), a, I)); if (n === 'length') return o.size; } } else if (o instanceof Sym) { if (n === 'name') return o.name; } else if (o instanceof Mod) { const v = o.m[n]; if (v !== undefined) return typeof v === 'function' ? v() : v; return NONE; }
    else if (o instanceof Host) { const a = o.api; if (a.props && n in a.props) return a.props[n](o.raw, this); if (a.methods && n in a.methods) return new Nat(n, (x, I) => a.methods[n](o.raw, x, I)); } else if (o instanceof Task && n === 'done') return o.done;
    if (p && n in p) return p[n](o); if (m && n in m) { const f = m[n]; return new Nat(n, (a, I) => f(o, a, I)); }
    if (o != null && n in COMMON) return new Nat(n, () => COMMON[n](o)); if (n === 'type' || n === 'type_name') return typeName(o); if (n === 'is_null') return o == null; return NONE;
  }
  must(o, n) { if (o == null) throw type(`Can't read .${n} of null.`, 'Use ?. to skip when it\'s null.'); const v = this.member(o, n); if (v === NONE) throw fail('NameError', `${typeName(o)} has no member '${n}'.`); return v; }
  setMember(o, n, v) {
    if (o instanceof Table) { o.set(n, v); return; } if (o == null) throw type(`Can't set .${n} on null.`);
    if (o instanceof Obj) { const d = o.cls.fields().find(f => f.name === n); if (!d) throw type(`${o.cls.name} has no field '${n}'.`, 'Its fields are: ' + [...o.f.keys()].join(', ')); if (d.kind !== 'var' && !o.init) throw type(`${o.cls.name}.${n} is read-only (declared with ${d.kind}).`); o.f.set(n, this.typed(v, d.type, `${o.cls.name}.${n}`)); return; }
    if (o instanceof Host && o.api.set && n in o.api.set) { o.api.set[n](o.raw, v, this); return; } throw type(`Can't set .${n} on ${typeName(o)}: its fields are read-only.`);
  }
  typed(v, t, what) {
    if (!t) return v; if (v == null && t.q) return v; const n = t.n && t.n.toLowerCase(); if ((n === 'float' || n === 'double' || n === 'f64') && typeof v === 'bigint') return Number(v);
    if (isNum(v) && t.a && t.a[0].n && /^(int|float)$/.test(n) && /^[a-z]/.test(t.a[0].n)) return new Qty(Number(v), t.a[0].n, typeof v === 'bigint');
    if (!this.isType(v, t)) throw type(`${what} should be ${showT(t)}, but got ${typeName(v)} (${repr(v)}).`); return v;
  }
  isType(v, t, env) {
    if (t.u) return t.u.some(x => this.isType(v, x, env)); if (v == null) return !!t.q || /^(null|any|void)$/i.test(t.n);
    switch (t.n.toLowerCase()) { case 'int': case 'long': case 'i64': case 'i32': return typeof v === 'bigint' || (v instanceof Qty && v.w); case 'float': case 'double': case 'f64': return typeof v === 'number' || (v instanceof Qty); case 'string': case 'str': return typeof v === 'string'; case 'bool': case 'boolean': return typeof v === 'boolean'; case 'list': case 'array': return Array.isArray(v); case 'table': case 'dict': case 'map': return v instanceof Table; case 'tuple': return v instanceof Tuple; case 'range': return v instanceof Range; case 'symbol': case 'sym': return v instanceof Sym; case 'fn': case 'function': return callable(v); case 'any': return true; case 'void': return false; case 'num': case 'number': return isNum(v); }
    if (v instanceof RErr) return v.isA(t.n); if (v instanceof Obj) { for (let c = v.cls; c; c = c.base) if (c.name === t.n) return true; return false; } if (v instanceof EVal) return v.v.e.name === t.n; if (v instanceof Host) return v.api.name === t.n; return !/^[A-Z]/.test(t.n) || t.n.length === 1;
  }

  *call(f, ...pos) { let max = pos.length; if (f instanceof Fn && !f.n.ps.some(p => p.rest)) max = f.n.ps.length; return yield* this.invoke(f, { pos: pos.slice(0, max), named: new Map(), block: null }); }
  *invoke(f, a) {
    if (f instanceof Nat) { const r = f.f(a, this); return r && typeof r === 'object' && r[Symbol.toStringTag] === 'Generator' ? yield* r : r instanceof Promise ? yield r : r === undefined ? null : r; }
    if (f instanceof Variant) { const xs = f.f.map((n, i) => { const v = a.named.has(n) ? a.named.get(n) : a.pos[i]; if (v === undefined) throw type(`${f.name}() needs a value for '${n}'.`); return v; }); if (a.pos.length > f.f.length) throw type(`${f.name}() takes ${f.f.length} argument${f.f.length === 1 ? '' : 's'} but got ${a.pos.length}.`); return new EVal(f, xs); }
    if (f instanceof Cls) return yield* this.make(f, a); if (!(f instanceof Fn)) throw type(`${typeName(f)} (${repr(f)}) can't be called.`);
    if (++this.depth > 1200) { this.depth = 0; throw fail('Error', 'Too many nested calls: does a function call itself for ever?'); } yield* this.tick();
    const n = f.n, env = new Env(f.env), ps = n.ps, name = n.name; env.defers = []; if (f.self) env.def('self', f.self, 'let');
    const pos = a.block ? [...a.pos, a.block] : a.pos; let i = 0;
    for (const p of ps) { let v; if (p.rest) { v = pos.slice(i); i = pos.length; } else if (a.named.has(p.name)) v = a.named.get(p.name); else if (i < pos.length) v = pos[i++]; else if (p.def) v = yield* this.ev(p.def, env); else throw type(`${name}() needs a value for '${p.name}'.`); env.def(p.name, p.type && v != null ? this.typed(v, p.type, `'${p.name}'`) : v, 'var', null); }
    if (i < pos.length) throw type(`${name}() takes ${ps.length} argument${ps.length === 1 ? '' : 's'} but got ${pos.length}.`); for (const k of a.named.keys()) if (!ps.some(p => p.name === k)) throw type(`${name}() has no parameter named '${k}'.`);
    let r; try { r = n.ex ? yield* this.ev(n.b, env) : (this.hoist(n.b.s, env), yield* this.stmts(n.b.s, env)); } catch (e) { if (!(e instanceof Ret)) throw e; r = e.v; } finally { if (env.defers.length) yield* this.defers(env.defers); }
    this.depth--; return n.ret && r != null && n.ret.n !== 'void' ? this.typed(r, n.ret, `${name}()'s result`) : r;
  }
  *make(c, a, lit) {
    const o = new Obj(c); o.init = true; const env = new Env(c.env); env.def('self', o, 'let'); const fs = c.fields();
    for (const f of fs) { let v = f.init ? yield* this.ev(f.init, env) : null; if (f.init) v = this.typed(v, f.type, `${c.name}.${f.name}`); o.f.set(f.name, v); }
    const m = lit ? null : c.method('init');
    if (m) yield* this.invoke(new Fn(m, c.env, o), a); else { if (a.pos.length > fs.length) throw type(`${c.name}() takes ${fs.length} argument${fs.length === 1 ? '' : 's'} but got ${a.pos.length}.`); a.pos.forEach((v, i) => a.named.set(fs[i].name, v)); for (const [k, v] of a.named) this.setMember(o, k, v); if (c.struct) for (const f of fs) if (!f.init && !a.named.has(f.name) && !(f.type && f.type.q)) throw type(`${c.name} needs a value for '${f.name}'.`); }
    o.init = false; return o;
  }
  *argsOf(xs, b, env) { const pos = [], named = new Map(); for (const x of xs) { const v = yield* this.ev(x.v, env); if (x.sp) pos.push(...toList(v)); else if (x.n) named.set(x.n, v); else pos.push(v); } return { pos, named, block: b ? yield* this.ev(b, env) : null }; }
  piped(v, n, env) { const b = env.find(n); if (!b) return true; if (!(b.v instanceof Nat)) return false; return this.member(v, n) !== NONE; }

  *ev(n, env) { try { return yield* this.ev1(n, env); } catch (e) { if (e instanceof RErr && !e.line) e.line = n.l; throw e; } }
  *ev1(n, env) {
    switch (n.t) {
      case 'Lit': return n.unit ? new Qty(Number(n.v), n.unit, typeof n.v === 'bigint') : n.v;
      case 'Id': return this.lookup(n, env);
      case 'Tpl': { let s = ''; for (const p of n.p) s += typeof p === 'string' ? p : yield* this.show(yield* this.ev(p, env)); roomFor(s.length); return s; }
      case 'Self': { const s = this.self(env); if (s === undefined) throw fail('NameError', "'self' only means something inside a method."); return s; }
      case 'List': { const o = []; for (const x of n.xs) if (x.sp) o.push(...toList(yield* this.ev(x.sp, env))); else o.push(yield* this.ev(x, env)); return o; }
      case 'Tup': { const o = []; for (const x of n.xs) o.push(yield* this.ev(x, env)); return new Tuple(o); }
      case 'Table': { const t = new Table(); for (const e of n.es) { if (!e.key) { t.arr.push(yield* this.ev(e.val, env)); continue; } const k = yield* this.ev(e.key, env), v = yield* this.ev(e.val, env); if (typeof k === 'string') t.map.set(k, v); else t.set(k, v); } return t; }
      case 'Comp': { const o = []; yield* this.each(n.vars, yield* this.ev(n.it, env), env, function* (e) { if (!n.e || truthy(yield* this.ev(n.e, e))) o.push(yield* this.ev(n.x, e)); }); return o; }
      case 'TComp': { const o = new Table(); yield* this.each(n.vars, yield* this.ev(n.it, env), env, function* (e) { if (!n.e || truthy(yield* this.ev(n.e, e))) o.map.set(o.key(yield* this.ev(n.key, e)), yield* this.ev(n.x, e)); }); return o; }
      case 'Un': { const v = yield* this.ev(n.e, env); if (n.op === '!') return !truthy(v); if (n.op === '~') { if (typeof v !== 'bigint') throw type(`~ flips the bits of a whole number, not ${typeName(v)}.`); return ~v; } if (v instanceof Qty) return n.op === '-' ? new Qty(-v.v, v.u, v.w) : v; if (!isNum(v)) throw type(n.op === '-' ? `Can't make ${typeName(v)} negative.` : `Unary + needs a number, not ${typeName(v)}.`); return n.op === '-' ? typeof v === 'bigint' ? fit(-v) : -v : v; }
      case 'Bin': { const a = yield* this.ev(n.a, env), b = yield* this.ev(n.b, env); if (n.op === '+' && (typeof a === 'string') !== (typeof b === 'string')) return (yield* this.show(a)) + (yield* this.show(b)); return bin(n.op, a, b); }
      case 'And': { const a = yield* this.ev(n.a, env); return truthy(a) ? yield* this.ev(n.b, env) : a; } case 'Or': { const a = yield* this.ev(n.a, env); return truthy(a) ? a : yield* this.ev(n.b, env); } case 'Coal': { const a = yield* this.ev(n.a, env); return a != null ? a : yield* this.ev(n.b, env); }
      case 'OrElse': { let v, er = null; try { v = yield* this.ev(n.e, env); if (v instanceof RErr) er = v; else if (truthy(v)) return v; } catch (e) { if (e instanceof Ret || e === BRK || e === CNT) throw e; er = this.wrap(e); } const e = new Env(env); e.def('error', er); return yield* this.block(n.b, e); }
      case 'Tern': return truthy(yield* this.ev(n.e, env)) ? yield* this.ev(n.a, env) : yield* this.ev(n.b, env);
      case 'Chain': { let l = yield* this.ev(n.xs[0], env); for (let i = 0; i < n.ops.length; i++) { const r = yield* this.ev(n.xs[i + 1], env); if (!bin(n.ops[i], l, r)) return false; l = r; } return true; }
      case 'Range': { const a = yield* this.ev(n.a, env), b = yield* this.ev(n.b, env); if (typeof a !== 'bigint' || typeof b !== 'bigint') throw type(`Ranges are made of whole numbers, not ${typeName(a)} and ${typeName(b)}.`); return new Range(a, b, n.inc); }
      case 'Asg': return yield* this.assign(n, env);
      case 'Call': { const f = yield* this.ev(n.f, env), a = yield* this.argsOf(n.a, n.b, env); if (!callable(f)) throw type(`${typeName(f)} (${repr(f)}) can't be called.`); return yield* this.invoke(f, a); }
      case 'Pipe': { const v = yield* this.ev(n.v, env), c = n.f.t === 'Call', f = c ? n.f.f : n.f, a = c ? yield* this.argsOf(n.f.a, n.f.b, env) : { pos: [], named: new Map(), block: null }; if (f.t === 'Id' && this.piped(v, f.n, env)) { const m = this.must(v, f.n); return callable(m) ? yield* this.invoke(m, a) : m; } a.pos.unshift(v); return yield* this.invoke(yield* this.ev(f, env), a); }
      case 'Mem': { const o = yield* this.ev(n.o, env); if (o == null && n.safe) return null; if (n.safe && o instanceof Table) { const v = this.member(o, n.n); return v === NONE ? null : v; } return this.must(o, n.n); }
      case 'Idx': { const o = yield* this.ev(n.o, env); if (o == null && n.safe) return null; return index(o, yield* this.ev(n.i, env)); }
      case 'Slice': { const o = yield* this.ev(n.o, env), a = n.a ? yield* this.ev(n.a, env) : null, b = n.b ? yield* this.ev(n.b, env) : null; return slice(o, a, b, n.s ? yield* this.ev(n.s, env) : null); }
      case 'Prop': { const v = yield* this.ev(n.e, env); if (v instanceof RErr) throw v; return v; }
      case 'Fn': return new Fn(n, env, null);
      case 'Is': return this.isType(yield* this.ev(n.e, env), n.type, env) !== n.neg;
      case 'Cast': { const v = yield* this.ev(n.e, env), t = n.type.n; if (/^(int|long|i64)$/i.test(t)) return toInt(v); if (/^(float|double|f64)$/i.test(t)) return toFloat(v); if (/^(string|str)$/i.test(t)) return yield* this.show(v); if (/^(bool|boolean)$/i.test(t)) return truthy(v); if (/^list$/i.test(t)) return toList(v); if (this.isType(v, n.type, env)) return v; throw type(`Can't turn ${typeName(v)} into ${t}.`); }
      case 'New': { const c = this.lookup(n, env), named = new Map(); for (const f of n.f) named.set(f.n, yield* this.ev(f.v, env)); if (!(c instanceof Cls)) throw type(`${n.n} isn't a struct or class.`); return yield* this.make(c, { pos: [], named, block: null }, true); }
      case 'Match': { const v = yield* this.ev(n.e, env); for (const a of n.arms) { const e = new Env(env); if (!this.pat(a.p, v, e)) continue; if (a.g && !truthy(yield* this.ev(a.g, e))) continue; return yield* this.block(a.b, e); } return null; }
      case 'After': { const ms = millis(yield* this.ev(n.d, env)), me = this, t = this.later(ms, () => me.block(n.b, env)); return new Host(TIMER, { t, ms }); }
      case 'Spawn': { const t = new Task(null); this.pending++; const end = () => { t.done = true; if (--this.pending === 0) this.idle.splice(0).forEach(f => f()); }; const me = this; t.p = new Promise((ok, no) => setTimeout(() => { let r; try { r = me.drive((function* () { try { return yield* me.block(n.b, env); } catch (e) { if (e instanceof Ret) return e.v; throw e; } })()); } catch (e) { end(); no(e); return; } Promise.resolve(r).finally(end).then(ok, no); }, 0)); t.p.catch(() => {}); return t; }
      case 'Await': { const v = yield* this.ev(n.e, env); const w = function* (x) { return x instanceof Task ? yield x.p : x; }; if (Array.isArray(v)) { const o = []; for (const x of v) o.push(yield* w(x)); return o; } return yield* w(v); }
      case 'Block': return yield* this.block(n, env);
      // statements
      case 'Var': {
        let v = n.init ? yield* this.ev(n.init, env) : null; if (n.names) { const xs = toList(v); if (xs.length < n.names.length) throw fail('ValueError', `Can't unpack ${xs.length} value${xs.length === 1 ? '' : 's'} into ${n.names.length} names.`); n.names.forEach((k, i) => { if (k !== '_') env.def(k, xs[i], n.kind); }); return null; }
        if (n.type && n.init) v = this.typed(v, n.type, `'${n.name}'`); env.def(n.name, v, n.kind, n.type); return null; }
      case 'If': if (truthy(yield* this.ev(n.e, env))) yield* this.block(n.b, env); else if (n.el) yield* this.ev(n.el, env); return null;
      case 'Cond': if (truthy(yield* this.ev(n.e, env)) !== n.un) return yield* this.ev(n.s, env); return null;
      case 'While': while (!n.e || truthy(yield* this.ev(n.e, env))) { yield* this.tick(); try { yield* this.block(n.b, env); } catch (e) { if (e === BRK) break; if (e !== CNT) throw e; } } return null;
      case 'For': yield* this.each(n.vars, yield* this.ev(n.it, env), env, function* (e) { this.hoist(n.b.s, e); yield* this.stmts(n.b.s, e); }); return null;
      case 'Return': throw new Ret(n.e ? yield* this.ev(n.e, env) : null); case 'Break': throw BRK; case 'Continue': throw CNT;
      case 'Throw': { const v = yield* this.ev(n.e, env); let e; if (v instanceof RErr) e = v; else if (typeof v === 'string') e = fail('Error', v); else if (v instanceof Obj) { e = fail(v.cls.name, str(v.f.get('message') ?? v)); e.payload = v; } else { e = fail('Error', str(v)); e.payload = v; } if (!e.line) e.line = n.l; throw e; }
      case 'Try': { const save = this.depth; try { return yield* this.block(n.b, env); } catch (x) { if (x instanceof Ret || x === BRK || x === CNT || this.stopped) throw x; const e = this.wrap(x); this.depth = save; for (const c of n.cs) if (!c.type || e.isA(c.type)) { const i = new Env(env); if (c.name) i.def(c.name, e.payload !== undefined ? e.payload : e); return yield* this.block(c.b, i); } throw e; } finally { if (n.fin && !this.stopped) yield* this.block(n.fin, env); } }
      case 'Defer': this.frame(env).push([n.b, env]); return null;
      case 'Assert': if (!truthy(yield* this.ev(n.e, env))) throw fail('AssertError', n.m ? str(yield* this.ev(n.m, env)) : 'Assertion failed.'); return null;
      case 'Class': { let b = null; if (n.base) { const x = env.find(n.base); if (x && x.v instanceof Cls) b = x.v; } env.def(n.name, new Cls(n, env, b), 'class'); return null; }
      case 'Enum': { const e = new Enum(n); env.def(n.name, e, 'enum'); for (const [k, v] of e.vs) { const x = env.find(k); if (!x || x.kind === 'builtin') env.def(k, v.unit || v, 'enum'); } return null; }
      case 'Import': { const last = n.path[n.path.length - 1], m = this.mods[n.path.join('.')] || (n.path.length === 1 ? null : this.mods[n.path[0]] && this.mods[n.path[0]].m[last]); if (!m) throw fail('ImportError', `There's no module '${n.path.join('.')}' inside Thistle.`, 'Page scripts have: ' + Object.keys(this.mods).join(', ') + '.'); env.def(n.as || last, typeof m === 'function' ? m() : m, 'module'); return null; }
    }
    throw fail('UnsupportedError', `'${n.t}' isn't available inside Thistle.`);
  }
  /** to_string() on objects, everything else as print shows it. */
  *show(v) { if (v instanceof Obj) { const m = v.cls.method('to_string'); if (m) return str(yield* this.invoke(new Fn(m, v.cls.env, v), { pos: [], named: new Map(), block: null })); } return str(v); }
  *each(vars, it, env, body) {
    let xs, pair = false; if (vars.length === 2 && it instanceof Table) { xs = it.entries(); pair = true; } else xs = iter(it); let i = 0n;
    for (const x of xs) {
      yield* this.tick(); const e = new Env(env); if (vars.length === 1) e.def(vars[0], x); else if (pair) { e.def(vars[0], x[0]); e.def(vars[1], x[1]); } else if (x instanceof Tuple || Array.isArray(x)) { const p = toList(x); vars.forEach((v, j) => e.def(v, p[j] ?? null)); } else { e.def(vars[0], i); e.def(vars[1], x); }
      i++; try { yield* body.call(this, e); } catch (z) { if (z === BRK) return; if (z !== CNT) throw z; }
    }
  }
  *assign(n, env) {
    const t = n.x; let v; if (!n.op) v = yield* this.ev(n.v, env); else { const cur = yield* this.ev(t, env); v = bin(n.op, cur, yield* this.ev(n.v, env)); }
    if (t.t === 'Id') { const b = env.find(t.n); if (b) { if (b.kind !== 'var') throw type(`Can't change '${t.n}': it's ${b.kind === 'fn' ? 'a function' : b.kind === 'const' ? 'a const' : 'a let'}.`, b.kind === 'let' || b.kind === 'const' ? `Declare it with var ${t.n} if it needs to change.` : null); b.v = b.t ? this.typed(v, b.t, `'${t.n}'`) : v; return b.v; } const s = this.self(env); if (s instanceof Obj && s.cls.fields().some(f => f.name === t.n)) { this.setMember(s, t.n, v); return v; } throw fail('NameError', `'${t.n}' hasn't been declared.`, `Start with var ${t.n} = ...`); }
    if (t.t === 'Mem') { this.setMember(yield* this.ev(t.o, env), t.n, v); return v; }
    const k = yield* this.ev(t.i, env), o = yield* this.ev(t.o, env); if (Array.isArray(o)) o[lidx(o.length, k)] = v; else if (o instanceof Table) o.set(k, v); else throw type(`${typeName(o)} can't be changed with [ ] =.`); return v;
  }
  pat(p, v, env) {
    switch (p.p) {
      case 'any': return true; case 'lit': return equal(p.v, v) || (p.v instanceof Sym && v === p.v.name && false); case 'or': return p.o.some(x => this.pat(x, v, env)); case 'rng': try { return v != null && compare(v, p.a) >= 0 && (p.inc ? compare(v, p.b) <= 0 : compare(v, p.b) < 0); } catch { return false; }
      case 'list': { const xs = Array.isArray(v) ? v : v instanceof Tuple ? v.xs : null; if (!xs || (p.rest === null ? xs.length !== p.xs.length : xs.length < p.xs.length)) return false; if (!p.xs.every((q, i) => this.pat(q, xs[i], env))) return false; if (p.rest && p.rest !== '_') env.def(p.rest, xs.slice(p.xs.length)); return true; }
      case 'type': if (!this.isType(v, p.type, env)) return false; env.def(p.n, v); return true;
      case 'var': return v instanceof EVal && v.v.name === p.n.split('.').pop() && (!p.n.includes('.') || v.v.e.name === p.n.split('.')[0]) && p.xs.length <= v.xs.length && p.xs.every((q, i) => this.pat(q, v.xs[i], env));
      case 'name': { const last = p.n.split('.').pop(); if (v instanceof EVal && v.v.e.vs.has(last)) return v.v.name === last; const b = env.find(p.n.split('.')[0]); if (b && (b.v instanceof EVal || b.v instanceof Variant || b.v instanceof Enum)) return false; if (/^\p{Lu}/u.test(p.n) && b && b.v instanceof Cls) return this.isType(v, { n: p.n }, env); env.def(p.n, v); return true; }
    }
    return false;
  }
}
const showT = t => t.u ? t.u.map(showT).join(' | ') : t.n + (t.a ? '<' + t.a.map(showT).join(', ') + '>' : '') + (t.q ? '?' : '');
const STMT = bare({ Var: 1, If: 1, While: 1, For: 1, Defer: 1, Assert: 1, Class: 1, Enum: 1, Import: 1, Try: 1, Block: 1 });
const ELSE_MODS = new Set(['fs', 'sys', 'sh', 'env', 'pkg', 'hw', 'events', 'net', 'ui', 'ai', 'term', 'rose', 'crate', 'weather', 'cwd']);
const TIMER = { name: 'Timer', props: bare({ ms: r => BigInt(r.ms) }), methods: bare({ cancel: r => r.t.cancel() }) };

function install(I) {
  const g = I.g, def = (names, f) => { const n = names.split(' '); for (const k of n) g.def(k, new Nat(n[0], f), 'builtin'); };
  def('print println', function* (a) { const o = []; for (const x of a.pos) o.push(yield* I.show(x)); const end = a.named.has('end') ? str(a.named.get('end')) : '\n'; I.out(o.join(a.named.has('sep') ? str(a.named.get('sep')) : ' ') + end); return null; });
  def('len', a => { const v = arg(a, 0); if (typeof v === 'string') return BigInt(cps(v).length); if (Array.isArray(v)) return BigInt(v.length); if (v instanceof Table) return BigInt(v.size); if (v instanceof Tuple) return BigInt(v.xs.length); if (v instanceof Range) return v.size; throw type(v == null ? "len(null): there's nothing there to count." : `${typeName(v)} has no length.`); });
  def('range', a => { const two = a.pos.length >= 2, s = a.pos.length > 2 ? iArg(a, 2) : 1n; if (s === 0n) throw fail('ValueError', "range() step can't be 0."); return new Range(two ? iArg(a, 0) : 0n, two ? iArg(a, 1) : iArg(a, 0), false, s); });
  def('str', function* (a) { return a.pos.length ? yield* I.show(a.pos[0]) : ''; }); def('repr', a => repr(a.pos[0])); def('int', a => toInt(arg(a, 0))); def('float', a => toFloat(arg(a, 0))); def('bool', a => truthy(a.pos[0])); def('sym', a => Sym.of(sArg(a, 0)));
  def('list', a => a.pos.length ? toList(a.pos[0]) : []); def('tuple', a => new Tuple(a.pos.slice())); def('table dict map', a => Table.of(a.named)); def('type_of typeof', a => typeName(a.pos[0])); def('sleep', function* (a) { const ms = millis(arg(a, 0)); yield new Promise(r => setTimeout(r, ms)); return null; });
  def('assert', a => { if (!truthy(arg(a, 0))) throw fail('AssertError', a.pos.length > 1 ? sArg(a, 1) : 'Assertion failed.'); return null; }); def('assert_eq', a => { if (!equal(arg(a, 0), arg(a, 1))) throw fail('AssertError', (a.pos.length > 2 ? sArg(a, 2) + ': ' : '') + `expected ${repr(a.pos[1])}, got ${repr(a.pos[0])}.`); return null; });
  def('assert_throws', function* (a) { const f = fnA(a, 0); try { yield* I.call(f); } catch (e) { if (e instanceof Ret) throw e; return I.wrap(e); } throw fail('AssertError', 'Expected an error, but none was thrown.'); }); def('panic', a => { throw fail('Error', a.pos.length ? sArg(a, 0) : 'panic'); });
  def('uuid', () => root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const ext = d => function* (a) { const f = a.block || a.named.get('key'); return yield* best(a.pos.length === 1 ? toList(a.pos[0]) : a.pos, f || null, I, d); }; def('min', ext(-1)); def('max', ext(1)); def('sum', a => toList(arg(a, 0)).reduce((s, x) => bin('+', s, x), 0n)); def('abs', a => typeof arg(a, 0) === 'bigint' ? N.abs(a.pos[0]) : Math.abs(toFloat(a.pos[0])));
  def('round', a => isNum(arg(a, 0)) ? N.round(a.pos[0], { pos: a.pos.slice(1), named: a.named }) : a.pos[0]); def('sorted', function* (a) { const r = yield* sortA(toList(arg(a, 0)), { pos: a.pos.slice(1), named: a.named, block: a.block }, I); return flag(a, 'reverse') || flag(a, 'desc') ? r.reverse() : r; }); def('reversed', a => typeof arg(a, 0) === 'string' ? cps(a.pos[0]).reverse().join('') : toList(a.pos[0]).reverse());
  def('zip', a => { const l = a.pos.map(toList), n = l.length ? Math.min(...l.map(x => x.length)) : 0; return Array.from({ length: n }, (_, i) => new Tuple(l.map(x => x[i]))); }); def('enumerate', a => { let i = a.pos[1] ?? a.named.get('start') ?? 0n; return toList(arg(a, 0)).map(x => new Tuple([i++, x])); }); def('format', a => format(sArg(a, 0), a.pos.slice(1))); def('callable', a => callable(arg(a, 0)));
  def('regex', a => { const re = sArg(a, 0); rx(re); const n = (k, f) => [k, new Nat(k, f)]; return Table.of(new Map([n('matches', x => rx(re).test(sArg(x, 0))), n('find_all', x => rxAll(sArg(x, 0), re)), n('find', x => { const m = rx(re).exec(sArg(x, 0)); return m ? m[0] : null; }), n('match', x => { const m = rx(re).exec(sArg(x, 0)); if (!m) return null; const t = new Table(); t.arr = [...m].map(v => v ?? null); for (const [k, v] of Object.entries(m.groups || {})) t.map.set(k, v ?? null); t.map.set('matched', m[0]); t.map.set('at', BigInt(cps(x.pos[0].slice(0, m.index)).length)); return t; }), n('replace', x => sArg(x, 0).replace(rx(re, 'g'), () => sArg(x, 1))), n('split', x => sArg(x, 0).split(rx(re)))])); });
  for (const k of [...Object.keys(PARENT), 'Error']) def(k, a => { const e = fail(k, a.pos.length ? sArg(a, 0) : k); for (const [x, v] of a.named) e.fields.set(x, v); if (typeof a.named.get('hint') === 'string') e.hint = a.named.get('hint'); return e; });
  I.addModule('json', { parse: a => fromJson(sArg(a, 0)), stringify: a => toJson(arg(a, 0)) }, true);
  const m1 = f => a => f(toFloat(arg(a, 0)));
  I.addModule('math', { pi: Math.PI, e: Math.E, sqrt: m1(Math.sqrt), sin: m1(Math.sin), cos: m1(Math.cos), tan: m1(Math.tan), atan: m1(Math.atan), log: m1(Math.log), log10: m1(Math.log10), exp: m1(Math.exp), floor: a => N.floor(arg(a, 0)), ceil: a => N.ceil(arg(a, 0)), abs: a => N.abs(arg(a, 0)), random: () => Math.random() }, true);
}
Interp.prototype.addModule = function (name, fns, global) { const m = bare({}); for (const [k, v] of Object.entries(fns)) m[k] = typeof v === 'function' && !v.live ? new Nat(k, v) : v; const mod = new Mod(name, m); this.mods[name] = mod; if (global) this.g.def(name, mod, 'module'); return mod; };

Object.assign(R, { Interp, Host, Table, Tuple, RErr, Qty, Nat, Mod, str, repr, truthy, fail, type, arg, sArg, fnA, toList, toJson, fromJson, millis, typeName, callable, bare, Err: RErr });
})(globalThis);
