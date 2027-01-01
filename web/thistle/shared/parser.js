/* RBIScript for Thistle: the lexer and parser.
   A browser-side implementation of the core language from https://github.com/Edx-X11/RBIScript, checked against
   the real `rbis` by tests/conformance.mjs. Scripts are parsed to a tree and walked: no eval(), no Function(). (MIT) */
(function (root) {
'use strict';

class RbisSyntaxError extends Error {
  constructor(msg, line, col, hint) { super(msg); this.kind = 'SyntaxError'; this.line = line; this.col = col; this.hint = hint || null; }
}
class Sym {
  constructor(n) { this.name = n; }
  static of(n) { let s = Sym.all.get(n); if (!s) Sym.all.set(n, s = new Sym(n)); return s; }
}
Sym.all = new Map();

const OPS = ['#[', '..<', '...', '**=', '|>', '..', '=>', '->', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '+=', '-=', '*=',
  '/=', '%=', '<-', '<<', '>>', '**', '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?', ':', '.', ',', ';',
  '(', ')', '[', ']', '{', '}', '@'];
const CONT = new Set(['+', '-', '*', '/', '%', '=', '==', '!=', '<', '>', '<=', '>=', '&&', '||', '??', '+=', '-=', '*=', '/=', '%=',
  '=>', '->', ',', '.', '?.', '(', '[', '{', '..', '..<', '<-', '<<', '>>', '**', '&', '|', '^', ':', '|>', 'and', 'or', 'not', 'in', 'is', 'as']);
const isStart = c => c !== undefined && /[\p{L}_]/u.test(c);
const isPart = c => c !== undefined && /[\p{L}\p{Nd}_]/u.test(c);
const isDigit = c => c >= '0' && c <= '9';

function lex(s, line = 1, col = 1) {
  const out = [], br = [];
  let i = 0;
  const err = (l, c, m, h) => new RbisSyntaxError(m, l, c, h);
  const adv = () => { if (s[i] === '\n') { line++; col = 1; } else col++; i++; };
  const add = (k, v, l, c, sp, unit) => out.push({ k, v, l, c, sp, unit });
  const last = () => out[out.length - 1];
  function newline() {
    const top = br[br.length - 1];
    if (top && top !== '{') return;
    if (!out.length) return;
    const t = last();
    if (t.k === 'NL') return;
    if ((t.k === 'OP' || t.k === 'ID') && CONT.has(t.v)) return;
    let j = i + 1;
    while (j < s.length) {
      if (/\s/.test(s[j])) { j++; continue; }
      if (s.startsWith('//', j)) { while (j < s.length && s[j] !== '\n') j++; continue; }
      break;
    }
    if (j < s.length && ((s[j] === '.' && s[j + 1] !== '.') || s.startsWith('?.', j) || s.startsWith('|>', j))) return;
    out.push({ k: 'NL', v: '\n', l: line, c: col, sp: true });
  }
  function interpEnd(open) {
    let d = 0;
    for (let j = open; j < s.length; j++) {
      const c = s[j];
      if (c === '\n') return -1;
      if (c === '"' || c === "'") {
        j++;
        while (j < s.length && s[j] !== c) { if (s[j] === '\n') return -1; if (s[j] === '\\') j++; j++; }
        continue;
      }
      if (c === '{') d++;
      if (c === '}' && --d === 0) return j;
    }
    return -1;
  }
  function string(l, c, sp, kind) {
    const q = s[i], tri = q === '"' && s[i + 1] === '"' && s[i + 2] === '"';
    adv(); if (tri) { adv(); adv(); }
    let b = '';
    for (;;) {
      if (i >= s.length) throw err(l, c, 'This string never ends.', 'Close it with ' + (tri ? '"""' : q) + '.');
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length) { b += ch + s[i + 1]; adv(); adv(); continue; }
      if (ch === '{' && kind !== 'RAW') { const e = interpEnd(i); if (e > i) { while (i <= e) { b += s[i]; adv(); } continue; } }
      if (tri) { if (s.startsWith('"""', i)) { adv(); adv(); adv(); break; } }
      else if (ch === q) { adv(); break; }
      else if (ch === '\n') throw err(l, c, 'This string runs past the end of the line.', 'Close it with ' + q + ', or use """triple quotes""" for text over several lines.');
      b += ch; adv();
    }
    add(kind, tri ? dedent(b) : b, l, c, sp);
  }
  const atStmt = () => { const t = last(); return !t || t.k === 'NL' || (t.k === 'OP' && ['{', '}', ';', '=>'].includes(t.v)) || (t.k === 'ID' && t.v === 'else'); };

  if (s.startsWith('#!')) while (i < s.length && s[i] !== '\n') adv();
  let sp = false;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\ufeff') { adv(); sp = true; continue; }
    if (c === '\\' && s[i + 1] === '\n') { adv(); adv(); sp = true; continue; }
    if (c === '\n') { newline(); adv(); sp = true; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') adv(); continue; }
    if (c === '/' && s[i + 1] === '*') {
      const l = line, cc = col; let d = 0;
      do {
        if (i >= s.length) throw err(l, cc, 'This /* comment */ never ends.', 'Close it with */.');
        if (s.startsWith('/*', i)) { d++; adv(); adv(); } else if (s.startsWith('*/', i)) { d--; adv(); adv(); } else adv();
      } while (d > 0);
      sp = true; continue;
    }
    const l = line, cc = col;
    if (c === '$') {
      if (s[i + 1] === '"') { adv(); string(l, cc, sp, 'STR'); }
      else if (atStmt() && /[ \t]/.test(s[i + 1] || '')) throw err(l, cc, "Shell commands ($ ...) don't run inside Thistle.", 'Run this script with rbis on your computer instead.');
      else throw err(l, cc, "Environment variables ($NAME) aren't available inside Thistle.", 'Use $"text {x}" for a string.');
    } else if (c === '`') throw err(l, cc, "Backtick commands don't run inside Thistle.", 'Run this script with rbis on your computer instead.');
    else if (isDigit(c)) {
      const st = i; let fl = false;
      if (c === '0' && /[xXbBo]/.test(s[i + 1] || '')) { adv(); adv(); while (i < s.length && /[0-9A-Za-z_]/.test(s[i])) adv(); }
      else {
        while (i < s.length && /[0-9_]/.test(s[i])) adv();
        if (s[i] === '.' && isDigit(s[i + 1] || '')) { fl = true; adv(); while (i < s.length && /[0-9_]/.test(s[i])) adv(); }
        if (/[eE]/.test(s[i] || '') && (isDigit(s[i + 1] || '') || (/[+-]/.test(s[i + 1] || '') && isDigit(s[i + 2] || '')))) {
          fl = true; adv(); if (/[+-]/.test(s[i])) adv(); while (i < s.length && isDigit(s[i])) adv();
        }
      }
      const text = s.slice(st, i).replace(/_/g, '');
      if (s[i] === 'd' && !/^0x/i.test(text) && !isPart(s[i + 1])) throw err(l, cc, "Exact decimals (12.50d) aren't available inside Thistle.", 'Use a Float, or count in whole pennies.');
      let unit = null;
      if (s[i] === '<' && isStart(s[i + 1])) {
        let j = i + 1; while (j < s.length && isPart(s[j])) j++;
        if (s[j] === '>') { unit = s.slice(i + 1, j); while (i <= j) adv(); }
      }
      add(fl ? 'FLT' : 'INT', text, l, cc, sp, unit);
    } else if (c === '"' || c === "'") string(l, cc, sp, c === "'" ? 'RAW' : 'STR');
    else if (isStart(c)) {
      const st = i; while (i < s.length && isPart(s[i])) adv();
      let w = s.slice(st, i);
      if (s[i] === '!' && s[i + 1] === '(') { adv(); w += '!'; }
      add('ID', w, l, cc, sp);
    } else if (c === ':' && isStart(s[i + 1]) && (sp || !out.length || (last().k === 'OP' && ![')', ']', '}'].includes(last().v)))) {
      adv(); const st = i; while (i < s.length && isPart(s[i])) adv();
      add('SYM', s.slice(st, i), l, cc, sp);
    } else {
      const o = OPS.find(o => s.startsWith(o, i));
      if (!o) throw err(l, cc, "Unexpected character '" + c + "'.");
      for (let k = 0; k < o.length; k++) adv();
      if (o === '(' || o === '[' || o === '{') br.push(o);
      else if (o === ')' || o === ']' || o === '}') br.pop();
      add('OP', o, l, cc, sp);
    }
    sp = false;
  }
  newline();
  out.push({ k: 'EOF', v: '', l: line, c: col, sp: true });
  return out;
}
function dedent(t) {
  if (t.startsWith('\n')) t = t.slice(1); else if (t.startsWith('\r\n')) t = t.slice(2);
  const ls = t.split('\n');
  let min = Infinity;
  for (const l of ls) if (l.trim()) min = Math.min(min, /^[ \t]*/.exec(l)[0].length);
  if (min === Infinity) min = 0;
  const r = ls.map(l => l.length >= min ? l.slice(min) : l.trim()).join('\n');
  const n = r.lastIndexOf('\n');
  return n >= 0 && !r.slice(n + 1).trim() ? r.slice(0, n) : r;
}

const ELSEWHERE = { behavior: 1, view: 1, script: 1, supervisor: 1, service: 1, platform: 1, dialect: 1, rule: 1, extern: 1, layout: 1, grain: 1, unsafe: 1, expect: 1, using: 1, impl: 1, interface: 1, test: 1, bench: 1, fuzz: 1 };
const MAX_DEPTH = 400;

class Parser {
  constructor(toks) { this.t = toks; this.p = 0; this.noBlock = false; this.noArrow = false; this.holes = 0; this.depth = 0; }
  get k() { return this.t[this.p]; }
  at(n) { return this.t[Math.min(this.p + n, this.t.length - 1)]; }
  next() { const k = this.t[this.p]; if (k.k !== 'EOF') this.p++; return k; }
  op(o, n = 0) { const k = this.at(n); return k.k === 'OP' && k.v === o; }
  word(w, n = 0) { const k = this.at(n); return k.k === 'ID' && k.v === w; }
  err(k, m, h) { return new RbisSyntaxError(m, k.l, k.c, h); }
  say(k) { return k.k === 'EOF' ? 'the end of the file' : k.k === 'NL' ? 'the end of the line' : "'" + k.v + "'"; }
  need(o) { const k = this.next(); if (k.k !== 'OP' || k.v !== o) throw this.err(k, `Expected '${o}', found ${this.say(k)}.`, o === '}' ? 'Check for a missing } or an extra {.' : null); return k; }
  needWord(w) { const k = this.next(); if (k.k !== 'ID' || k.v !== w) throw this.err(k, `Expected '${w}', found ${this.say(k)}.`); }
  ident(what) { const k = this.next(); if (k.k !== 'ID') throw this.err(k, `Expected ${what}, found ${this.say(k)}.`); return k.v; }
  nl() { while (this.k.k === 'NL') this.p++; }
  seps() { while (this.k.k === 'NL' || this.op(';')) this.p++; }
  mseps() { while (this.k.k === 'NL' || this.op(';') || this.op(',')) this.p++; }
  node(t, k, o) { return Object.assign({ t, l: k.l, c: k.c }, o); }

  program() {
    const out = [];
    this.seps();
    while (this.k.k !== 'EOF') { out.push(this.stmt()); this.endStmt(); this.seps(); }
    return out;
  }
  endStmt() {
    const k = this.k;
    if (k.k === 'NL' || k.k === 'EOF' || this.op('}') || this.op(';')) return;
    if (this.t[this.p - 1].k === 'OP' && this.t[this.p - 1].v === '}') return;
    throw this.err(k, `Expected the end of the statement, found ${this.say(k)}.`, 'Put each statement on its own line, or separate them with ;');
  }
  block() {
    const open = this.need('{'), save = this.noBlock, sa = this.noArrow, out = [];
    this.noBlock = false; this.noArrow = false;
    if (++this.depth > MAX_DEPTH) throw this.err(open, 'This script is nested too deeply.');
    this.seps();
    while (!this.op('}')) {
      if (this.k.k === 'EOF') throw this.err(open, 'This { is never closed.');
      out.push(this.stmt()); this.endStmt(); this.seps();
    }
    this.next(); this.depth--;
    this.noBlock = save; this.noArrow = sa;
    return this.node('Block', open, { s: out });
  }
  cond() { const s = this.noBlock; this.noBlock = true; const e = this.expr(); this.noBlock = s; return e; }
  post(n) {
    if (this.word('if') || this.word('unless')) { const k = this.next(); return this.node('Cond', k, { s: n, e: this.expr(), un: k.v === 'unless' }); }
    return n;
  }
  atEnd() { const k = this.k; return k.k === 'NL' || k.k === 'EOF' || this.op('}') || this.op(';') || this.word('if') || this.word('unless'); }

  stmt() {
    const k = this.k;
    if (this.op('@')) throw this.err(k, "Decorators (@name) aren't available inside Thistle yet.");
    if (k.k !== 'ID') return this.post(this.expr());
    const n1 = this.at(1);
    if (['pub', 'priv', 'public', 'private'].includes(k.v) && n1.k === 'ID') { this.next(); return this.stmt(); }
    switch (k.v) {
      case 'import': {
        this.next();
        if (this.k.k === 'STR' || this.k.k === 'RAW') throw this.err(this.k, "Importing other files isn't available inside Thistle yet.", 'Keep the script in one file.');
        const path = [this.ident('a module name')];
        while (this.op('.')) { this.next(); path.push(this.ident('a module name')); }
        let as = null; if (this.word('as')) { this.next(); as = this.ident('a name'); }
        return this.node('Import', k, { path, as });
      }
      case 'let': case 'var': case 'const': {
        if (n1.k !== 'ID' && !(n1.k === 'OP' && (n1.v === '[' || n1.v === '('))) break;
        this.next();
        let names = null, name = null, type = null, init = null;
        if (this.op('[') || this.op('(')) {
          const close = this.next().v === '[' ? ']' : ')'; names = [];
          while (!this.op(close)) { names.push(this.ident('a name')); if (!this.op(close)) this.need(','); }
          this.next();
        } else name = this.ident('a name');
        if (this.op(':')) { this.next(); type = this.type(); }
        if (this.op('=')) { this.next(); this.nl(); init = this.expr(); }
        return this.node('Var', k, { kind: k.v, name, names, type, init });
      }
      case 'fn': if (n1.k === 'ID') return this.fnDecl(); break;
      case 'class': case 'struct': if (n1.k === 'ID') return this.classDecl(); break;
      case 'enum': if (n1.k === 'ID') return this.enumDecl(); break;
      case 'if': return this.ifStmt();
      case 'for': {
        this.next(); const vars = [];
        const close = this.op('[') ? ']' : this.op('(') ? ')' : null; if (close) this.next();
        vars.push(this.ident('a loop variable'));
        while (this.op(',')) { this.next(); vars.push(this.ident('a loop variable')); }
        if (close) this.need(close);
        this.needWord('in');
        const it = this.cond();
        return this.node('For', k, { vars, it, b: this.block() });
      }
      case 'while': { this.next(); const e = this.cond(); return this.node('While', k, { e, b: this.block() }); }
      case 'loop': if (this.op('{', 1)) { this.next(); return this.node('While', k, { e: null, b: this.block() }); } break;
      case 'try': {
        this.next(); const b = this.block(), cs = []; let fin = null;
        for (;;) {
          const save = this.p; this.nl();
          if (this.word('catch')) {
            this.next(); let type = null, name = null;
            if (this.op('(')) {
              this.next(); const a = this.ident('an error name');
              if (this.op(':')) { this.next(); name = a; type = this.ident('an error kind'); }
              else if (this.k.k === 'ID') { type = a; name = this.ident('a name'); }
              else if (/^[A-Z]/.test(a)) type = a; else name = a;
              this.need(')');
            } else if (this.k.k === 'ID') name = this.ident('a name');
            cs.push({ type, name, b: this.block() });
          } else if (this.word('finally')) { this.next(); fin = this.block(); break; }
          else { this.p = save; break; }
        }
        if (!cs.length && !fin) throw this.err(k, 'try needs a catch or a finally.');
        return this.node('Try', k, { b, cs, fin });
      }
      case 'return': this.next(); return this.post(this.node('Return', k, { e: this.atEnd() ? null : this.expr() }));
      case 'break': this.next(); return this.post(this.node('Break', k));
      case 'continue': this.next(); return this.post(this.node('Continue', k));
      case 'throw': this.next(); return this.post(this.node('Throw', k, { e: this.expr() }));
      case 'defer': this.next(); return this.node('Defer', k, { b: this.op('{') ? this.block() : this.expr() });
      case 'assert': if (!(this.op('(', 1) && !n1.sp) && !this.op('=', 1) && !this.op('.', 1)) {
        this.next(); const e = this.expr(); let m = null;
        if (this.op(',')) { this.next(); m = this.expr(); }
        return this.node('Assert', k, { e, m });
      } break;
    }
    if (ELSEWHERE[k.v] && (n1.k === 'ID' || n1.k === 'STR' || (n1.k === 'OP' && n1.v === '{')) && !this.word('in', 1) && !this.word('is', 1))
      throw this.err(k, `'${k.v}' isn't available inside Thistle.`, 'Page scripts use functions, classes, enums and the page module.');
    const td = this.typedDecl(); if (td) return td;
    return this.post(this.expr());
  }
  typedDecl() {
    const k = this.k, n = this.at(1);
    if (n.k !== 'ID' && !(n.k === 'OP' && ['<', '?', '.'].includes(n.v))) return null;
    if (n.k === 'ID' && ['in', 'is', 'and', 'or', 'not', 'if', 'unless', 'as', 'for'].includes(n.v)) return null;
    const save = this.p;
    try {
      const type = this.type();
      if (this.k.k === 'ID' && !this.word('if') && !this.word('unless') && (this.op('=', 1) || ['NL', 'EOF'].includes(this.at(1).k) || this.op(';', 1) || this.op('}', 1))) {
        const name = this.next().v; let init = null;
        if (this.op('=')) { this.next(); this.nl(); init = this.expr(); }
        return this.node('Var', k, { kind: 'var', name, names: null, type, init });
      }
    } catch (e) { if (!(e instanceof RbisSyntaxError) || this.p > save + 6) throw e; }
    this.p = save; return null;
  }
  ifStmt() {
    const k = this.next(), e = this.cond(), b = this.block(); let el = null;
    const save = this.p; this.nl();
    if (this.word('else')) { this.next(); el = this.word('if') ? this.ifStmt() : this.block(); } else this.p = save;
    return this.node('If', k, { e, b, el });
  }
  params() {
    this.need('('); const ps = []; let self = false; this.nl();
    while (!this.op(')')) {
      if (this.word('mut')) this.next();
      let rest = false; if (this.op('...')) { this.next(); rest = true; }
      const k = this.k;
      if (this.word('self')) { this.next(); self = true; }
      else {
        let name, type = null, def = null;
        if (this.k.k === 'ID' && (this.op(',', 1) || this.op(')', 1) || this.op(':', 1) || this.op('=', 1))) {
          name = this.next().v; if (this.op(':')) { this.next(); type = this.type(); }
        } else { type = this.type(); name = this.ident('a parameter name'); }
        if (this.op('=')) { this.next(); def = this.expr(); }
        ps.push({ name, type, def, rest, l: k.l });
      }
      this.nl(); if (!this.op(')')) { this.need(','); this.nl(); }
    }
    this.next(); return { ps, self };
  }
  fnRest(k, name) {
    const { ps, self } = this.params(); let ret = null;
    if (this.op(':') || this.op('->')) { this.next(); ret = this.type(); }
    let b, ex = false;
    if (this.op('=>')) { this.next(); this.nl(); b = this.expr(); ex = true; } else b = this.block();
    return this.node('Fn', k, { name, ps, self, ret, b, ex });
  }
  fnDecl() { const k = this.next(), name = this.ident('a function name'); if (this.op('<')) { while (!this.op('>')) this.next(); this.next(); } return this.fnRest(k, name); }
  classDecl() {
    const k = this.next(), name = this.ident('a name'), fields = [], methods = []; let base = null;
    if (this.op(':') || this.word('extends') || this.word('implements')) { this.next(); base = this.ident('a class name'); while (this.op(',')) { this.next(); this.type(); } }
    this.need('{'); this.mseps();
    while (!this.op('}')) {
      let st = false;
      while (['pub', 'priv', 'public', 'private', 'static', 'readonly'].includes(this.k.v) && this.at(1).k === 'ID') if (this.next().v === 'static') st = true;
      const m = this.k;
      if (this.word('fn')) { const f = this.fnDecl(); f.st = st; methods.push(f); }
      else if (this.word('init') && this.op('(', 1)) { this.next(); const { ps } = this.params(); methods.push(this.node('Fn', m, { name: 'init', ps, ret: null, b: this.block(), ex: false })); }
      else {
        let kind = 'var', type = null, init = null, fname;
        if (['let', 'var', 'const'].includes(m.v)) { kind = this.next().v; fname = this.ident('a field name'); }
        else if (m.k === 'ID' && (this.op(':', 1) || this.op('=', 1))) fname = this.next().v;
        else { type = this.type(); fname = this.ident('a field name'); }
        if (this.op(':')) { this.next(); type = this.type(); }
        if (this.op('=')) { this.next(); this.nl(); init = this.expr(); }
        fields.push({ name: fname, kind, type, init });
      }
      this.mseps();
    }
    this.next();
    return this.node('Class', k, { name, base, fields, methods, struct: k.v === 'struct' });
  }
  enumDecl() {
    const k = this.next(), name = this.ident('a name'), vs = [];
    this.need('{'); this.mseps();
    while (!this.op('}')) {
      if (this.word('fn')) throw this.err(this.k, "Functions inside an enum aren't available inside Thistle yet.");
      const v = { name: this.ident('a variant'), f: [] };
      if (this.op('(')) {
        this.next();
        while (!this.op(')')) {
          if (this.k.k === 'ID' && this.op(':', 1)) { v.f.push(this.next().v); this.next(); this.type(); } else { this.type(); v.f.push('_' + v.f.length); }
          if (!this.op(')')) this.need(',');
        }
        this.next();
      }
      vs.push(v); this.mseps();
    }
    this.next();
    return this.node('Enum', k, { name, vs });
  }

  type() {
    let t = this.type1();
    while (this.op('|')) { this.next(); const u = this.type1(); t = { u: [...(t.u || [t]), u] }; }
    if (this.word('in') && ['INT', 'FLT'].includes(this.at(1).k)) throw this.err(this.k, "Range types (Int in 1..10) aren't available inside Thistle yet.");
    return t;
  }
  type1() {
    let t; const k = this.k;
    if (this.op('[')) { this.next(); const of = this.type(); this.need(']'); t = { n: 'List', of }; }
    else if (this.op('(')) { this.next(); while (!this.op(')')) { this.type(); if (!this.op(')')) this.need(','); } this.next(); if (this.op('->')) { this.next(); this.type(); t = { n: 'Fn' }; } else t = { n: 'Tuple' }; }
    else {
      let n = this.ident('a type'); while (this.op('.')) { this.next(); n += '.' + this.ident('a type'); }
      t = { n };
      if (this.op('<')) {
        this.next(); t.a = [this.type()];
        while (this.op(',')) { this.next(); t.a.push(this.type()); }
        if (this.op('>>')) this.t[this.p] = { ...this.k, v: '>' }; else this.need('>');
      }
    }
    if (this.op('?')) { this.next(); t = { ...t, q: true }; }
    if (this.op('!') && this.at(1).k === 'ID') { this.next(); this.type1(); t = { n: 'any' }; }
    void k; return t;
  }

  expr() {
    if (++this.depth > MAX_DEPTH) throw this.err(this.k, 'This script is nested too deeply.');
    const l = this.tern(), k = this.k; let r = l;
    if (k.k === 'OP' && ['=', '+=', '-=', '*=', '/=', '%=', '**='].includes(k.v)) {
      this.next(); this.nl(); const v = this.expr();
      if (!['Id', 'Mem', 'Idx'].includes(l.t)) throw this.err(k, 'Only a name, a field or an item can be assigned to.');
      r = this.node('Asg', k, { x: l, op: k.v.slice(0, -1), v });
    } else if (this.op('<-')) throw this.err(k, "Channels aren't available inside Thistle.");
    this.depth--; return r;
  }
  tern() {
    const c = this.pipe();
    if (!this.op('?')) return c;
    const k = this.next(); this.nl(); const a = this.tern(); this.nl(); 
    if (this.k.k === 'SYM') { const s = this.k; this.t.splice(this.p, 1, { ...s, k: 'OP', v: ':' }, { ...s, k: 'ID', c: s.c + 1 }); }
    this.need(':'); this.nl();
    return this.node('Tern', k, { e: c, a, b: this.tern() });
  }
  pipe() {
    let l = this.coal();
    while (this.op('|>')) {
      const k = this.next(); this.nl(); let f = this.postfix();
      if (this.op('{') && this.op('|', 1) && !this.noBlock) f = this.node('Call', k, { f, a: [], b: this.lamBlock() });
      l = this.node('Pipe', k, { v: l, f });
    }
    return l;
  }
  bin(ops, sub, skip) {
    let l = this[sub]();
    while (this.k.k === 'OP' && ops.includes(this.k.v)) { const k = this.next(); if (skip) this.nl(); l = this.node('Bin', k, { op: k.v, a: l, b: this[sub]() }); }
    return l;
  }
  coal() { let l = this.or(); while (this.op('??')) { const k = this.next(); this.nl(); l = this.node('Coal', k, { a: l, b: this.or() }); } return l; }
  or() {
    let l = this.and();
    while (this.word('or') || this.op('||')) {
      const k = this.next();
      if (k.v === 'or' && this.op('{')) { l = this.node('OrElse', k, { e: l, b: this.block() }); continue; }
      this.nl(); l = this.node('Or', k, { a: l, b: this.and() });
    }
    return l;
  }
  and() { let l = this.not(); while (this.word('and') || this.op('&&')) { const k = this.next(); this.nl(); l = this.node('And', k, { a: l, b: this.not() }); } return l; }
  not() { if (this.word('not')) { const k = this.next(); return this.node('Un', k, { op: '!', e: this.not() }); } return this.eq(); }
  eq() {
    let l = this.cmp();
    for (;;) {
      const k = this.k;
      if (this.op('==') || this.op('!=')) { this.next(); this.nl(); l = this.node('Bin', k, { op: k.v, a: l, b: this.cmp() }); }
      else if (this.word('in')) { this.next(); l = this.node('Bin', k, { op: 'in', a: l, b: this.cmp() }); }
      else if (this.word('not') && this.word('in', 1)) { this.next(); this.next(); l = this.node('Un', k, { op: '!', e: this.node('Bin', k, { op: 'in', a: l, b: this.cmp() }) }); }
      else if (this.word('is')) { this.next(); let neg = false; if (this.word('not') || this.op('!')) { this.next(); neg = true; } l = this.node('Is', k, { e: l, type: this.type(), neg }); }
      else return l;
    }
  }
  cmp() {
    const xs = [this.range()], ops = []; const k = this.k;
    while (this.k.k === 'OP' && ['<', '>', '<=', '>='].includes(this.k.v)) { ops.push(this.next().v); this.nl(); xs.push(this.range()); }
    return !ops.length ? xs[0] : ops.length === 1 ? this.node('Bin', k, { op: ops[0], a: xs[0], b: xs[1] }) : this.node('Chain', k, { xs, ops });
  }
  range() { const l = this.bor(); if (this.op('..') || this.op('..<')) { const k = this.next(); return this.node('Range', k, { a: l, b: this.bor(), inc: k.v === '..' }); } return l; }
  bor() { return this.bin(['|'], 'bxor'); }
  bxor() { return this.bin(['^'], 'band'); }
  band() { return this.bin(['&'], 'shift'); }
  shift() { return this.bin(['<<', '>>'], 'term'); }
  term() { return this.bin(['+', '-'], 'fac', true); }
  fac() { return this.bin(['*', '/', '%'], 'cast', true); }
  cast() { let l = this.un(); while (this.word('as')) { const k = this.next(); l = this.node('Cast', k, { e: l, type: this.type() }); } return l; }
  un() {
    const k = this.k;
    if (k.k === 'OP' && ['-', '!', '~', '+'].includes(k.v)) { this.next(); return this.node('Un', k, { op: k.v, e: this.un() }); }
    if (this.op('*') || this.op('&')) throw this.err(k, "Pointers aren't available inside Thistle.");
    if (this.word('spawn') && !this.op('.', 1) && !this.op('=', 1)) { this.next(); return this.node('Spawn', k, { b: this.op('{') ? this.block() : this.un() }); }
    if (this.word('await') && !this.op('.', 1) && !this.op('=', 1)) { this.next(); return this.node('Await', k, { e: this.un() }); }
    const b = this.postfix();
    if (this.op('**')) { const o = this.next(); return this.node('Bin', o, { op: '**', a: b, b: this.un() }); }
    return b;
  }
  postfix() {
    let e = this.prim();
    for (;;) {
      const k = this.k;
      if (this.op('(') && !k.sp) { const a = this.args(); let b = null; if (this.op('{') && !this.noBlock && this.k.l === this.t[this.p - 1].l) b = this.lamBlock(); e = this.node('Call', e, { f: e, a, b }); }
      else if (this.op('.') || this.op('?.')) {
        this.next(); this.nl(); const n = this.next();
        if (n.k !== 'ID' && n.k !== 'INT') throw this.err(n, `Expected a name after '.', found ${this.say(n)}.`);
        e = this.node('Mem', n, { o: e, n: n.v, safe: k.v === '?.' });
        if (this.op('{') && !this.noBlock && this.op('|', 1)) e = this.node('Call', n, { f: e, a: [], b: this.lamBlock() });
      } else if (this.op('[') && !k.sp) e = this.index(e, false);
      else if (this.op('?') && this.op('[', 1) && !this.at(1).sp) { this.next(); e = this.index(e, true); }
      else if (this.op('?') && this.isProp()) { this.next(); e = this.node('Prop', k, { e }); }
      else return e;
    }
  }
  isProp() {
    const n = this.at(1);
    return n.k === 'NL' || n.k === 'EOF' || (n.k === 'OP' && [')', ']', '}', ',', ';', '.', '?.', '??', '=>', '&&', '||', '==', '!=', '+'].includes(n.v)) || (n.k === 'ID' && ['or', 'if', 'unless', 'and'].includes(n.v));
  }
  index(o, safe) {
    const k = this.need('['); this.nl(); let a = null, b = null, st = null;
    if (this.op(':')) this.next();
    else if (this.k.k === 'SYM') { const s = this.next(); b = this.node('Id', s, { n: s.v }); return this.sliceEnd(k, o, a, b); }
    else { a = this.expr(); this.nl(); if (!this.op(':')) { if (this.k.k === 'SYM') { const s = this.next(); return this.sliceEnd(k, o, a, this.node('Id', s, { n: s.v })); } this.need(']'); return this.node('Idx', k, { o, i: a, safe }); } this.next(); }
    void st; b = this.op(']') || this.op(':') ? null : this.expr();
    return this.sliceEnd(k, o, a, b);
  }
  sliceEnd(k, o, a, b) { let s = null; if (this.op(':')) { this.next(); if (!this.op(']')) s = this.expr(); } this.need(']'); return this.node('Slice', k, { o, a, b, s }); }
  args() {
    this.need('('); const out = [], sb = this.noBlock, sa = this.noArrow; this.noArrow = false; this.nl();
    while (!this.op(')')) {
      let sp = false, n = null; if (this.op('...')) { this.next(); sp = true; }
      if (this.k.k === 'ID' && this.op(':', 1) && !sp) { n = this.next().v; this.next(); this.nl(); }
      const h = this.holes; let v = this.expr();
      if (this.holes > h) { v = this.node('Fn', v, { name: '<_>', ps: [{ name: '_' }], b: v, ex: true, lam: true }); this.holes = h; }
      out.push({ n, v, sp }); this.nl(); if (!this.op(')')) { this.need(','); this.nl(); }
    }
    this.next(); this.noBlock = sb; this.noArrow = sa; return out;
  }
  lamBlock() {
    const open = this.k, ps = []; let imp = true;
    if (this.op('|', 1)) {
      this.next(); this.next(); imp = false;
      while (!this.op('|')) { ps.push({ name: this.ident('a block parameter') }); if (this.op(':')) { this.next(); this.type1(); } if (!this.op('|')) this.need(','); }
      this.t[this.p] = { ...open }; // the closing | becomes the block's {
    }
    const b = this.block();
    if (imp) ps.push({ name: 'it', def: this.node('Lit', open, { v: null }) });
    return this.node('Fn', open, { name: '<block>', ps, b, ex: false, lam: true });
  }
  num(k) {
    let v;
    if (k.k === 'FLT') v = parseFloat(k.v);
    else {
      try { v = BigInt(k.v); } catch { throw this.err(k, `'${k.v}' is not a number RBIScript can hold.`); }
      if (/^0[xbo]/i.test(k.v)) { if (v > 0xffffffffffffffffn) v = null; else v = BigInt.asIntN(64, v); } else if (v > 9223372036854775807n) v = null;
      if (v === null) throw this.err(k, `'${k.v}' is not a number RBIScript can hold.`, 'Whole numbers go up to 9223372036854775807.');
    }
    return v;
  }
  prim() {
    const k = this.next();
    switch (k.k) {
      case 'INT': case 'FLT': return this.node('Lit', k, { v: this.num(k), unit: k.unit });
      case 'STR': { const p = this.parts(k); return p.length === 0 ? this.node('Lit', k, { v: '' }) : p.length === 1 && typeof p[0] === 'string' ? this.node('Lit', k, { v: p[0] }) : this.node('Tpl', k, { p }); }
      case 'RAW': return this.node('Lit', k, { v: k.v.replaceAll("\\'", "'").replaceAll('\\\\', '\\') });
      case 'SYM': return this.node('Lit', k, { v: Sym.of(k.v) });
      case 'ID': return this.primWord(k);
      case 'OP': break;
      default: throw this.err(k, `Expected a value, found ${this.say(k)}.`);
    }
    if (k.v === '(') {
      if (this.arrowAhead()) {
        this.p--; const { ps } = this.params(); this.need('=>'); this.nl();
        const bl = this.op('{') && !this.tableAhead(); return this.node('Fn', k, { name: '<lambda>', ps, b: bl ? this.block() : this.expr(), ex: !bl, lam: true });
      }
      this.nl(); if (this.op(')')) { this.next(); return this.node('Tup', k, { xs: [] }); }
      const s = this.noBlock, sa = this.noArrow; this.noBlock = false; this.noArrow = false; const f = this.expr(); this.nl(); let r = f;
      if (this.op(',')) { const xs = [f]; while (this.op(',')) { this.next(); this.nl(); if (this.op(')')) break; xs.push(this.expr()); this.nl(); } r = this.node('Tup', k, { xs }); }
      this.need(')'); this.noBlock = s; this.noArrow = sa; return r;
    }
    if (k.v === '[') return this.list(k);
    if (k.v === '{') return this.table(k);
    if (k.v === '#[') throw this.err(k, "Quoted blocks (#[ ]) aren't available inside Thistle.");
    throw this.err(k, `Expected a value, found ${this.say(k)}.`);
  }
  arrowAhead() {
    if (this.noArrow) return false;
    let d = 1, j = this.p;
    while (j < this.t.length) { const t = this.t[j]; if (t.k === 'EOF') return false; if (t.k === 'OP') { if ('([{'.includes(t.v)) d++; else if (')]}'.includes(t.v) && --d === 0) return this.t[j + 1].k === 'OP' && this.t[j + 1].v === '=>'; } j++; }
    return false;
  }
  tableAhead() { // at { : is it {name: x}?
    let j = this.p + 1; while (this.t[j].k === 'NL') j++;
    const a = this.t[j], b = this.t[j + 1] || a;
    return (a.k === 'OP' && a.v === '}' && false) || (['ID', 'STR', 'RAW', 'INT'].includes(a.k) && b.k === 'OP' && b.v === ':');
  }
  primWord(k) {
    const w = k.v;
    switch (w) {
      case 'true': return this.node('Lit', k, { v: true });
      case 'false': return this.node('Lit', k, { v: false });
      case 'null': case 'nil': case 'None': return this.node('Lit', k, { v: null });
      case 'self': case 'this': return this.node('Self', k);
      case 'super': throw this.err(k, "super isn't available inside Thistle yet.");
      case 'match': if (!(this.op('.') || this.op('=') || (this.op('(') && !this.k.sp))) return this.match(k); break;
      case 'after': {
        const s = this.noArrow; this.noArrow = true; const d = this.postfix(); this.noArrow = s; this.need('=>'); this.nl();
        return this.node('After', k, { d, b: this.op('{') ? this.block() : this.expr() });
      }
      case 'new': if (this.k.k === 'ID') return this.postfix(); break;
      case 'fn': if (this.op('(')) { const f = this.fnRest(k, '<fn>'); f.lam = true; return f; } break;
      case 'if': throw this.err(k, "'if' can't be used as a value.", 'Use cond ? a : b, or a match.');
      case 'coroutine': case 'peg': if (this.op('{')) throw this.err(k, `'${w}' isn't available inside Thistle.`); break;
      case 'chan': if (this.op('<') || this.op('(')) throw this.err(k, "Channels aren't available inside Thistle."); break;
    }
    if (this.op('=>') && !this.noArrow) { this.next(); this.nl(); const bl = this.op('{') && !this.tableAhead(); return this.node('Fn', k, { name: '<lambda>', ps: [{ name: w }], b: bl ? this.block() : this.expr(), ex: !bl, lam: true }); }
    if (w === '_') this.holes++;
    if (/^\p{Lu}/u.test(w) && this.op('{') && !this.noBlock && (this.tableAhead() || this.op('}', 1))) {
      this.next(); this.nl(); const f = [];
      while (!this.op('}')) { const n = this.ident('a field name'); this.need(':'); this.nl(); f.push({ n, v: this.expr() }); this.nl(); if (!this.op('}')) { this.need(','); this.nl(); } }
      this.next(); return this.node('New', k, { n: w, f });
    }
    return this.node('Id', k, { n: w });
  }
  comp() {
    this.next(); const vars = [this.ident('a loop variable')]; while (this.op(',')) { this.next(); vars.push(this.ident('a loop variable')); }
    this.needWord('in'); const it = this.or(); let e = null; this.nl(); if (this.word('if')) { this.next(); e = this.expr(); } this.nl(); return { vars, it, e };
  }
  list(k) {
    const xs = [], s = this.noBlock, sa = this.noArrow; this.noBlock = false; this.noArrow = false; this.nl();
    const item = () => { if (this.op('...')) { this.next(); return { sp: this.expr() }; } return this.expr(); };
    let r;
    if (!this.op(']')) {
      xs.push(item()); this.nl();
      if (this.word('for')) r = this.node('Comp', k, { x: xs[0], ...this.comp() });
      else while (this.op(',')) { this.next(); this.nl(); if (this.op(']')) break; xs.push(item()); this.nl(); }
    }
    this.need(']'); this.noBlock = s; this.noArrow = sa; return r || this.node('List', k, { xs });
  }
  table(k0) {
    const es = [], s = this.noBlock, sa = this.noArrow; this.noBlock = false; this.noArrow = false; this.nl();
    while (!this.op('}')) {
      const k = this.k; let key = null, val, word = false;
      if (['ID', 'STR', 'RAW', 'INT'].includes(k.k) && this.op(':', 1)) {
        key = k.k === 'ID' ? this.node('Lit', this.next(), { v: k.v }) : this.prim(); word = k.k === 'ID'; this.next(); this.nl(); val = this.expr();
      } else if (this.op('[')) {
        const save = this.p; this.next(); const e = this.expr();
        if (this.op(']') && this.op(':', 1)) { this.next(); this.next(); this.nl(); key = e; val = this.expr(); } else { this.p = save; val = this.expr(); }
      } else val = this.expr();
      es.push({ key, val });
      if (es.length === 1 && this.word('for')) {
        if (!key) throw this.err(k, "A table comprehension needs key: value before 'for'.");
        const c = this.comp(); this.need('}'); this.noBlock = s; this.noArrow = sa;
        return this.node('TComp', k0, { key: word ? this.node('Id', k, { n: k.v }) : key, x: val, ...c });
      }
      this.nl(); if (!this.op('}')) { this.need(','); this.nl(); }
    }
    this.next(); this.noBlock = s; this.noArrow = sa; return this.node('Table', k0, { es });
  }
  match(k) {
    const e = this.cond(), arms = []; this.nl(); this.need('{'); const s = this.noBlock, sa = this.noArrow; this.noBlock = false; this.noArrow = false; this.mseps();
    while (!this.op('}')) {
      const p = this.pat(); let g = null; if (this.word('if')) { this.next(); const a = this.noArrow; this.noArrow = true; g = this.cond(); this.noArrow = a; }
      this.need('=>'); this.nl(); arms.push({ p, g, b: this.op('{') && !this.tableAhead() ? this.block() : this.expr() }); this.mseps();
    }
    this.next(); this.noBlock = s; this.noArrow = sa; return this.node('Match', k, { e, arms });
  }
  pat() { const f = this.pat1(); if (!this.op('|')) return f; const o = [f]; while (this.op('|')) { this.next(); o.push(this.pat1()); } return { p: 'or', o }; }
  pat1() {
    const k = this.next();
    const rng = v => {
      if (!this.op('..') && !this.op('..<')) return { p: 'lit', v };
      const inc = this.next().v === '..'; let neg = false; if (this.op('-')) { this.next(); neg = true; } const n = this.next();
      if (n.k === 'INT' || n.k === 'FLT') { const x = this.num(n); return { p: 'rng', a: v, b: neg ? -x : x, inc }; }
      if (n.k === 'STR' || n.k === 'RAW') return { p: 'rng', a: v, b: this.unesc(n.v, n), inc };
      throw this.err(n, 'A range pattern needs a number or string at its end.');
    };
    switch (k.k) {
      case 'INT': case 'FLT': return rng(this.num(k));
      case 'STR': case 'RAW': return rng(this.unesc(k.v, k));
      case 'SYM': return { p: 'lit', v: Sym.of(k.v) };
      case 'OP':
        if (k.v === '-' && ['INT', 'FLT'].includes(this.k.k)) return rng(-this.num(this.next()));
        if (k.v === '[') { const xs = []; let rest = null; while (!this.op(']')) { if (this.op('..') || this.op('...')) { this.next(); rest = this.k.k === 'ID' ? this.next().v : '_'; } else xs.push(this.pat()); if (!this.op(']')) this.need(','); } this.next(); return { p: 'list', xs, rest }; }
        if (k.v === '(') { const x = this.pat(); this.need(')'); return x; }
        break;
      case 'ID': {
        if (k.v === '_') return { p: 'any' };
        if (k.v === 'true' || k.v === 'false') return { p: 'lit', v: k.v === 'true' };
        if (k.v === 'null' || k.v === 'nil') return { p: 'lit', v: null };
        let n = k.v; while (this.op('.') && this.at(1).k === 'ID') { this.next(); n += '.' + this.next().v; }
        if (this.op('(')) { this.next(); const xs = []; while (!this.op(')')) { xs.push(this.pat()); if (!this.op(')')) this.need(','); } this.next(); return { p: 'var', n, xs }; }
        if (this.k.k === 'ID' && !this.word('if')) return { p: 'type', type: { n }, n: this.next().v };
        return { p: 'name', n };
      }
    }
    throw this.err(k, `Expected a pattern, found ${this.say(k)}.`, 'Patterns are values, _, names, ranges or Variant(x).');
  }
  esc(s, i, k) {
    const n = s[i + 1], m = { n: '\n', t: '\t', r: '\r', 0: '\0', e: '\x1b', a: '\x07', b: '\b', f: '\f', v: '\v' };
    if (n in m) return [m[n], i + 2];
    if (n === 'u') {
      if (s[i + 2] === '{') { const e = s.indexOf('}', i + 3), cp = e < 0 ? NaN : parseInt(s.slice(i + 3, e), 16); if (!(cp >= 0 && cp <= 0x10ffff)) throw this.err(k, 'Bad \\u escape.', 'Use \\u{1F411} or \\u00e9.'); return [String.fromCodePoint(cp), e + 1]; }
      const h = s.slice(i + 2, i + 6); if (!/^[0-9a-f]{4}$/i.test(h)) throw this.err(k, 'Bad \\u escape.', 'Use \\u{1F411} or \\u00e9.'); return [String.fromCharCode(parseInt(h, 16)), i + 6];
    }
    if (/[\p{L}\p{Nd}]/u.test(n)) throw this.err(k, `'\\${n}' isn't an escape RBIScript knows.`, `For a backslash write \\\\${n}, or use a '...' string.`);
    return [n, i + 2];
  }
  unesc(s, k) { let o = '', i = 0; while (i < s.length) { if (s[i] === '\\' && i + 1 < s.length) { const [c, j] = this.esc(s, i, k); o += c; i = j; } else o += s[i++]; } return o; }
  parts(k) {
    const s = k.v, out = []; let lit = '', i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '\\' && i + 1 < s.length) { const [x, j] = this.esc(s, i, k); lit += x; i = j; continue; }
      if (c === '{') {
        if (s[i + 1] === '}') { lit += '{}'; i += 2; continue; }
        let d = 0, end = -1;
        for (let j = i; j < s.length; j++) { const q = s[j]; if (q === '"' || q === "'") { j++; while (j < s.length && s[j] !== q) { if (s[j] === '\\') j++; j++; } continue; } if (q === '{') d++; if (q === '}' && --d === 0) { end = j; break; } }
        const inner = end < 0 ? '' : s.slice(i + 1, end), tr = inner.trim();
        if (end < 0 || !tr || (/^["']/.test(tr) && tr.includes(':'))) { lit += c; i++; continue; }
        if (lit) { out.push(lit); lit = ''; }
        const p = new Parser(lex(inner, k.l, k.c + i + 2)); p.depth = this.depth; const e = p.expr(); p.nl();
        if (p.k.k !== 'EOF') throw this.err(p.k, `Unexpected ${this.say(p.k)} inside {...}.`);
        this.holes += p.holes; out.push(e); i = end + 1; continue;
      }
      lit += c; i++;
    }
    if (lit) out.push(lit);
    return out;
  }
}

root.RBIS = root.RBIS || {};
Object.assign(root.RBIS, { parse: src => new Parser(lex(String(src).replace(/\r\n/g, '\n'))).program(), RbisSyntaxError, Sym });
})(globalThis);
