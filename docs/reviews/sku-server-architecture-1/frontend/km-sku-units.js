/* C0-SKU-INTERACTIONS-1 — units: exact conversion, display precision, kg/cm input parsing, per-account preferences. CANDIDATE.
 * Owner D01 / D02 / D05: initial display kg + cm; INPUT is kg / cm only; g / lb / inch are DISPLAY conversions computed here;
 * preferences live in this origin's storage, partitioned by the signed-in account id, shared by Details and Handbook (one
 * prefs object, subscribe()); a storage refusal falls back to memory for this page and says so (persisted: false).
 *
 * Arithmetic (UN02 / UN03 / UN09): every conversion starts from the STORED value text + its STORED unit, as an exact rational of
 * BigInts (1 in = 2.54 cm exactly, 1 lb = 0.45359237 kg exactly, 1 kg = 1000 g). Display rounding (half up) happens once, at the
 * end, and is never fed back: switching units 100 times cannot drift. Display decimals: cm / in 1, kg / lb 3, g 1; a non-zero
 * value that would show as 0 gets more decimals (up to 8) and is flagged `small`. Unknown units are never converted.
 * Input (D02, IA03): kg / cm decimal text, >= 0, at most 4 decimals (numeric(18,4): 0.1 g resolution), at most 14 integer digits;
 * NaN / Infinity / 7abc / 1e3 / .5 / negative refused with the same codes the server uses. No float ever carries a measure.
 */
(function (root) {
  'use strict';
  var DIM_UNITS = ['cm', 'in'], WEIGHT_UNITS = ['kg', 'g', 'lb'];
  var DEFAULT_PREFS = Object.freeze({ dim: 'cm', weight: 'kg', uiLang: 'en' });       // D01
  // unit -> [numerator, denominator] of its size in the base unit (cm, kg)
  var FACTOR = { cm: [1n, 1n], in: [254n, 100n], kg: [1n, 1n], g: [1n, 1000n], lb: [45359237n, 100000000n] };
  var DISPLAY_DP = { cm: 1, in: 1, kg: 3, lb: 3, g: 1 };
  var DEC_RE = /^(0|[1-9][0-9]*)(\.[0-9]+)?$/;

  function gcd(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) { var t = a % b; a = b; b = t; } return a; }
  function norm(n, d) { var g = gcd(n, d) || 1n; return { n: n / g, d: d / g }; }
  /** exact rational from decimal text (stored values: text or JSON number from the DB adapter) */
  function parseStored(v) {
    if (typeof v === 'number') { if (!Number.isFinite(v) || v < 0) return null; v = String(v); }
    if (typeof v !== 'string') return null;
    var t = v.trim(); if (!DEC_RE.test(t)) return null;
    var p = t.split('.'), frac = p[1] || '';
    return norm(BigInt(p[0] + frac), 10n ** BigInt(frac.length));
  }
  function known(kind, u) { var l = typeof u === 'string' ? u.trim().toLowerCase() : ''; return (kind === 'dim' ? DIM_UNITS : WEIGHT_UNITS).indexOf(l) >= 0 ? l : null; }
  /** exact value of `v` (in unit `from`) expressed in unit `to` */
  function convert(v, from, to) {
    var r = typeof v === 'object' && v && 'n' in v ? v : parseStored(v); if (!r) return null;
    var f = FACTOR[from], t = FACTOR[to]; if (!f || !t) return null;
    return norm(r.n * f[0] * t[1], r.d * f[1] * t[0]);
  }
  /** half-up rounding of a non-negative rational to dp decimals -> text (no exponent, no float) */
  function fmt(r, dp) {
    var s = 10n ** BigInt(dp), q = (r.n * s * 2n + r.d) / (2n * r.d);     // round half up
    var str = q.toString(); if (dp === 0) return str;
    while (str.length <= dp) str = '0' + str;
    return str.slice(0, str.length - dp) + '.' + str.slice(str.length - dp);
  }
  function isZero(r) { return r.n === 0n; }
  /** display one stored value in the preferred unit. -> { text, unit, state: 'OK'|'EMPTY'|'UNKNOWN_UNIT'|'INVALID', small, raw } */
  function display(kind, value, storedUnit, prefUnit) {
    if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) return { text: null, unit: null, state: 'EMPTY', small: false, raw: null };
    var from = known(kind, storedUnit);
    var raw = String(value) + (storedUnit ? ' ' + storedUnit : '');
    if (!from) return { text: String(value), unit: storedUnit || null, state: 'UNKNOWN_UNIT', small: false, raw: raw };
    var r = parseStored(value); if (!r) return { text: String(value), unit: from, state: 'INVALID', small: false, raw: raw };
    var to = known(kind, prefUnit) || from;
    var c = convert(r, from, to), dp = DISPLAY_DP[to], text = fmt(c, dp), small = false;
    while (!isZero(c) && /^0(\.0*)?$/.test(text) && dp < 8) { dp++; text = fmt(c, dp); small = true; }
    return { text: text, unit: to, state: 'OK', small: small, raw: raw, converted: to !== from };
  }
  /** exact decimal text (up to maxDp, trailing zeros trimmed) — references and the "rounded to" notice */
  function exactText(r, maxDp) { var t = fmt(r, maxDp); return t.indexOf('.') >= 0 ? t.replace(/0+$/, '').replace(/\.$/, '') : t; }
  /** the kg / cm value the form pre-fills for an EXISTING stored value: exact when representable at 4 dp, else rounded + flagged.
   *  The form sends it only if the user edits that group (minimal change groups), so a legacy lb / in / g value is never rewritten by
   *  opening the form. Unknown units are not converted (the group needs an explicit acknowledgement before it can be edited). */
  function canonicalPrefill(kind, value, storedUnit) {
    var from = known(kind, storedUnit), base = kind === 'dim' ? 'cm' : 'kg';
    if (value === null || value === undefined || String(value).trim() === '') return { text: '', exact: true, state: 'EMPTY' };
    if (!from) return { text: '', exact: false, state: 'UNKNOWN_UNIT', raw: String(value) + (storedUnit ? ' ' + storedUnit : '') };
    var c = convert(value, from, base); if (!c) return { text: '', exact: false, state: 'INVALID', raw: String(value) };
    var t4 = exactText(c, 4), exact = exactText(c, 12) === t4;
    if (!exact && !isZero(c) && /^0(\.0*)?$/.test(fmt(c, 4))) return { text: '', exact: false, state: 'BELOW_RESOLUTION', raw: String(value) + ' ' + from };
    return { text: t4, exact: exact, state: 'OK', from: from };
  }
  /** strict kg / cm input (same codes as server/src/measure.ts checkDecimal) */
  function parseInput(text) {
    if (text === null || text === undefined) return { ok: true, value: null };
    if (typeof text !== 'string') return { ok: false, code: 'DECIMAL_MUST_BE_TEXT' };
    var t = text.trim(); if (t === '') return { ok: true, value: null };
    if (/^-/.test(t)) return { ok: false, code: 'NEGATIVE_NOT_ALLOWED' };
    if (/^(0|[1-9][0-9]*)\.[0-9]{5,}$/.test(t)) return { ok: false, code: 'PRECISION_EXCEEDED' };
    if (/^[1-9][0-9]{14,}(\.[0-9]{1,4})?$/.test(t)) return { ok: false, code: 'RANGE_EXCEEDED' };
    if (!/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,4})?$/.test(t)) return { ok: false, code: 'DECIMAL_INVALID' };
    return { ok: true, value: t };
  }

  /** preferences: { dim, weight, uiLang } + per-page column state; storage key carries the account id; memory fallback */
  function createPrefs(opts) {
    var storage = opts && opts.storage || null, prefix = 'km.sku.prefs.v1:';
    var account = null, mem = {}, subs = [], persisted = !!storage;
    function key() { return prefix + account; }
    function read() {
      if (account === null) return {};
      if (storage) { try { var s = storage.getItem(key()); if (s) { var o = JSON.parse(s); if (o && typeof o === 'object') return o; } return mem[account] || {}; } catch (e) { persisted = false; } }
      return mem[account] || {};
    }
    function write(o) {
      mem[account] = o;
      if (storage) { try { storage.setItem(key(), JSON.stringify(o)); persisted = true; } catch (e) { persisted = false; } }
    }
    function current() {
      var o = read();
      return { dim: known('dim', o.dim) || DEFAULT_PREFS.dim, weight: known('weight', o.weight) || DEFAULT_PREFS.weight,
        uiLang: o.uiLang === 'zh-TW' ? 'zh-TW' : DEFAULT_PREFS.uiLang, columns: o.columns && typeof o.columns === 'object' ? o.columns : {}, view: o.view === 'cards' ? 'cards' : 'table',
        persisted: persisted, account: account };
    }
    function emit() { var v = current(); subs.slice().forEach(function (f) { try { f(v); } catch (e) { /* a subscriber fault never breaks the others */ } }); }
    return {
      /** the signed-in account (from /api/me user_id). null = signed out: defaults, nothing read or written */
      setAccount: function (id) { account = typeof id === 'string' && id !== '' ? id : null; emit(); },
      get: current,
      set: function (patch) {
        if (account === null) return current();
        var o = read(), n = {};
        Object.keys(o).forEach(function (k) { n[k] = o[k]; });
        if (patch.dim !== undefined) { if (!known('dim', patch.dim)) return current(); n.dim = known('dim', patch.dim); }
        if (patch.weight !== undefined) { if (!known('weight', patch.weight)) return current(); n.weight = known('weight', patch.weight); }
        if (patch.uiLang !== undefined) n.uiLang = patch.uiLang === 'zh-TW' ? 'zh-TW' : 'en';
        if (patch.view !== undefined) n.view = patch.view === 'cards' ? 'cards' : 'table';
        if (patch.columns !== undefined) n.columns = patch.columns;
        write(n); emit(); return current();
      },
      /** DR10: reset ONE page's column widths only; filters, units, language and other pages untouched */
      resetWidths: function (page) {
        if (account === null) return current();
        var o = read(), cols = Object.assign({}, o.columns || {}), p = Object.assign({}, cols[page] || {});
        delete p.widths; cols[page] = p; o = Object.assign({}, o, { columns: cols }); write(o); emit(); return current();
      },
      subscribe: function (f) { subs.push(f); return function () { var i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; },
    };
  }
  var api = { DIM_UNITS: DIM_UNITS, WEIGHT_UNITS: WEIGHT_UNITS, DEFAULT_PREFS: DEFAULT_PREFS, DISPLAY_DP: DISPLAY_DP, parseStored: parseStored, convert: convert, fmt: fmt,
    exactText: exactText, display: display, canonicalPrefill: canonicalPrefill, parseInput: parseInput, known: known, createPrefs: createPrefs };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KMSkuUnits = api;
})(typeof window !== 'undefined' ? window : this);
