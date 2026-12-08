'use strict';
/*
 * Chat approval notifier R6 - the candidate HTTP adapter against a STAND-IN fetch (CANDIDATE).
 *
 * Nothing here touches a network, a webhook or any Google service. The fetch function is defined
 * in this file and only records what it was given. Every address, token and id is synthetic; the
 * webhook strings only have the shape of one and are never requested.
 *
 * What these tests can show: what the adapter passes to fetch (no redirects, no HTTP exceptions
 * for a status), which addresses it refuses before any fetch call, how many fetch calls it makes,
 * and that nothing it returns or throws upward holds an address, a token, a response text or an
 * original error. What they cannot show: how the real fetch service behaves (redirect handling,
 * timeouts, error texts, certificate checks). Those are NOT VERIFIED.
 *
 * Run:  node --test assets/tests/chat-approval-http-adapter-stub.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CORE_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval', 'chat-approval-cooldown-core.js');
const WRAP_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval-wrapper', 'chat-approval-wrapper-candidate.js');
const ADAPT_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval-http-adapter', 'chat-approval-http-adapter-candidate.js');
const CR = String.fromCharCode(13), LF = String.fromCharCode(10), BACKSLASH = String.fromCharCode(92);
function readLf(p) { return fs.readFileSync(p, 'utf8').split(CR).join(''); }
const ADAPT_SRC = readLf(ADAPT_PATH);

function load(src) {
  const m = { exports: {} };
  new Function('module', 'exports', src + LF)(m, m.exports);
  return m.exports;
}
const CORE = load(readLf(CORE_PATH));
const WRAP = load(readLf(WRAP_PATH));
const ADAPT = load(ADAPT_SRC);

// ------------------------------------------------------------------ synthetic values

const TOKEN = 'SYNTHETICTOKENADAPTER', KEY = 'synthetickey';
const HOOK = 'https://chat.googleapis.com/v1/spaces/SYNTHETIC-ADAPTER/messages?key=' + KEY + '&token=' + TOKEN;
const OTHER = 'https://chat.googleapis.com/v1/spaces/SYNTHETIC-OTHER/messages?key=' + KEY + '&token=SYNTHETICTOKENOTHER';
const MENTION = '100000000000000000009';
const LEAK_EXC = 'EXCEPTIONTEXTMARKER', LEAK_BODY = 'RESPONSEBODYMARKER';
const BODY = JSON.stringify({ text: 'synthetic message' });
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const BASE = Date.UTC(2026, 10, 27, 0, 0, 0, 0) - 8 * HOUR;
function T(day, h, m) { return BASE + day * DAY + h * HOUR + (m || 0) * MIN; }

function okText(n) { return JSON.stringify({ name: 'spaces/SYNTHETIC-ADAPTER/messages/M' + n + LEAK_BODY, thread: { name: 'spaces/SYNTHETIC-ADAPTER/threads/T' + n } }); }
function errText(code) { return JSON.stringify({ error: { code: code, message: LEAK_BODY + ' ' + HOOK, status: 'SYNTHETIC' } }); }

// A response object with the documented getter shape.
function response(status, text, o) {
  o = o || {};
  return {
    getResponseCode: function () { if (o.codeThrows) throw new Error(LEAK_EXC + ' ' + HOOK); return status; },
    getContentText: function () { if (o.textThrows) throw new Error(LEAK_EXC + ' ' + HOOK); return text; },
    getHeaders: function () { return o.location ? { Location: o.location } : {}; }
  };
}

// The stand-in fetch. `serve(url, options, n)` gives the answer; every call is recorded.
function makeFetch(serve) {
  const calls = [];
  const fn = function (url, options) {
    calls.push({ url: url, options: options });
    return serve(url, options, calls.length - 1);
  };
  fn.calls = calls;
  return fn;
}
// A server that redirects once. A fetch told to follow redirects would land on the target and
// report its 200; one told not to returns the 3xx itself.
function redirecting(code) {
  return function (url, options) {
    if (options && options.followRedirects === false) return response(code, '<html>' + LEAK_BODY + '</html>', { location: 'https://redirect.example.invalid/' });
    return response(200, okText(0));
  };
}

// Nothing that goes upward may hold any of these.
const SECRETS = [TOKEN, KEY, 'SYNTHETIC-ADAPTER', 'googleapis', 'https:', LEAK_EXC, LEAK_BODY, 'redirect.example', 'html'];
function assertClean(x, label) {
  let s = '';
  if (x instanceof Error) {
    assert.deepEqual(Object.keys(x).sort().filter(function (k) { return k !== 'kmTimeout'; }), ['kmCode', 'name'], label + ': only a code word on the error');
    assert.equal(x.cause, undefined, label + ': no original error attached');
    s = [x.name, x.message, String(x.stack), JSON.stringify(x)].join('|');
  } else s = JSON.stringify(x);
  SECRETS.forEach(function (w) {
    assert.equal(s.indexOf(w), -1, label + ': must not contain ' + w);
  });
}
function caught(fn) { try { fn(); } catch (e) { return e; } assert.fail('expected a throw'); }

// ------------------------------------------------------------------ scenarios (each takes the adapter module under test)

const S = {};

S['an approved destination: exactly one fetch, with redirects off and HTTP exceptions muted; the result holds no response text'] = function (A) {
  const f = makeFetch(function (u, o, n) { return response(200, okText(n)); });
  const http = A.create(f, WRAP.webhookSpace);
  const r = http.post(HOOK, BODY);
  assert.equal(f.calls.length, 1, 'one call');
  assert.equal(f.calls[0].url, HOOK);
  const o = f.calls[0].options;
  assert.equal(o.followRedirects, false, 'redirects are never followed');
  assert.equal(o.muteHttpExceptions, true, 'a status is a status, not a throw');
  assert.equal(o.method, 'post'); assert.equal(o.payload, BODY); assert.equal(o.contentType, 'application/json; charset=UTF-8');
  assert.notEqual(o.validateHttpsCertificates, false, 'certificate checks are not turned off');
  assert.deepEqual(Object.keys(r).sort(), ['body', 'status']);
  assert.equal(r.status, 200); assert.equal(r.body, A.ACCEPTED_BODY, 'a fixed accepted body, not the response text');
  assertClean(r, 'accepted');
  // a second post is a second, separate call: nothing is cached or retried
  http.post(HOOK, BODY);
  assert.equal(f.calls.length, 2);
};

S['only the strict HTTPS webhook shape is accepted: every other address is refused with 0 fetch calls and a clean error'] = function (A) {
  const bad = [
    HOOK.replace('https:', 'http:'),
    HOOK.replace('chat.googleapis.com', 'chat.googleapis.com.example.invalid'),
    HOOK.replace('chat.googleapis.com', 'chat.googleapis.com:443'),
    HOOK.replace('https://', 'https://user@'),
    HOOK.replace('https://chat.googleapis.com', 'https://evil.example.invalid'),
    HOOK + '#frag', HOOK + '&extra=1', HOOK + ' ', ' ' + HOOK,
    HOOK.replace('&token=' + TOKEN, ''), HOOK.replace('key=' + KEY + '&', ''),
    HOOK.replace('/messages?', '/messages/x?'), HOOK.replace('SYNTHETIC-ADAPTER', 'SYNTHETIC%2FADAPTER'),
    HOOK.replace('SYNTHETIC-ADAPTER', 'SYNTHETIC' + String.fromCharCode(0x2010) + 'ADAPTER'),
    HOOK.replace('/v1/', '/v2/'), 'https://chat.googleapis.com/v1/spaces//messages?key=k&token=t',
    HOOK + '&token=' + TOKEN, HOOK.replace('?', '?redirect=1&'),
    'https://chat.googleapis.com/v1/spaces/X/messages?key=k&token=t' + new Array(2001).join('a'),
    '', null, undefined, 42, {}, ['x']
  ];
  bad.forEach(function (u, i) {
    const f = makeFetch(function () { return response(200, okText(0)); });
    const http = A.create(f, WRAP.webhookSpace);
    const e = caught(function () { http.post(u, BODY); });
    assert.equal(f.calls.length, 0, 'address ' + i + ': no fetch call');
    assert.equal(e.name, 'KMChatHttpError'); assert.equal(e.message, 'DESTINATION_REFUSED', 'address ' + i);
    assertClean(e, 'address ' + i);
  });
  // a parser that throws is a refusal too
  const f2 = makeFetch(function () { return response(200, okText(0)); });
  const e2 = caught(function () { A.create(f2, function () { throw new Error(LEAK_EXC + HOOK); }).post(HOOK, BODY); });
  assert.equal(e2.message, 'DESTINATION_REFUSED'); assert.equal(f2.calls.length, 0); assertClean(e2, 'parser throws');
  // the other approved address is accepted too: the adapter checks shape, the wrapper picks the mode
  const f3 = makeFetch(function () { return response(200, okText(0)); });
  A.create(f3, WRAP.webhookSpace).post(OTHER, BODY);
  assert.equal(f3.calls.length, 1);
};

S['redirects: never followed; a 3xx is returned as its status with no body and ends UNKNOWN through the wrapper, never accepted'] = function (A) {
  [301, 302, 303, 307, 308].forEach(function (code) {
    const f = makeFetch(redirecting(code));
    const r = A.create(f, WRAP.webhookSpace).post(HOOK, BODY);
    assert.equal(f.calls.length, 1, code + ': one call, no second call to the target');
    assert.equal(r.status, code); assert.equal(r.body, '');
    assertClean(r, 'redirect ' + code);
    const run = scanThrough(A, redirecting(code));
    assert.equal(run.rep.delivery, 'UNKNOWN', code); assert.equal(run.rep.deliveryDetail, 'HTTP_OTHER', code);
    assert.equal(run.rep.outcome, 'SEND_UNKNOWN'); assert.equal(run.fetch.calls.length, 1);
    assert.equal(run.state.o, 'UNK', code + ': counted as told, never sent again as if unsent, never accepted');
  });
};

S['statuses and bodies: a status comes back as a status; no response text ever goes up'] = function (A) {
  const cases = [
    [response(200, okText(1)), 200, 'ACCEPTED'],
    [response(201, okText(1)), 201, 'ACCEPTED'],
    [response(200, ''), 200, ''], [response(200, '{}'), 200, ''], [response(200, '[]'), 200, ''],
    [response(200, 'ok ' + LEAK_BODY), 200, ''], [response(200, JSON.stringify({ name: 'users/1' })), 200, ''],
    [response(200, okText(1) + new Array(100002).join(' ')), 200, ''],
    [response(200, okText(1), { textThrows: true }), 200, ''],
    [response(204, ''), 204, ''],
    [response(400, errText(400)), 400, ''], [response(403, errText(403)), 403, ''], [response(404, errText(404)), 404, ''],
    [response(429, errText(429)), 429, ''], [response(500, errText(500)), 500, ''], [response(503, errText(503)), 503, ''],
    [response(100, ''), 100, '']
  ];
  cases.forEach(function (c, i) {
    const f = makeFetch(function () { return c[0]; });
    const r = A.create(f, WRAP.webhookSpace).post(HOOK, BODY);
    assert.equal(f.calls.length, 1, 'case ' + i);
    assert.equal(r.status, c[1], 'case ' + i);
    assert.equal(r.body, c[2] === 'ACCEPTED' ? A.ACCEPTED_BODY : '', 'case ' + i);
    assertClean(r, 'case ' + i);
  });
  // an answer without a readable status is an odd response, thrown clean
  [response(200, okText(1), { codeThrows: true }), response('200', okText(1)), response(NaN, ''), response(200.5, ''), null, 'OK', {}].forEach(function (res, i) {
    const f = makeFetch(function () { return res; });
    const e = caught(function () { A.create(f, WRAP.webhookSpace).post(HOOK, BODY); });
    assert.equal(e.message, 'HTTP_ODD_RESPONSE', 'odd ' + i); assert.equal(f.calls.length, 1); assertClean(e, 'odd ' + i);
  });
};

S['exceptions: a fetch that throws is re-thrown as a code word only, never with the address, token or original text'] = function (A) {
  const plain = makeFetch(function () { const e = new Error(LEAK_EXC + ' ' + HOOK); e.url = HOOK; e.body = LEAK_BODY; throw e; });
  const e1 = caught(function () { A.create(plain, WRAP.webhookSpace).post(HOOK, BODY); });
  assert.equal(e1.message, 'HTTP_EXCEPTION'); assert.equal(e1.kmTimeout, undefined); assert.equal(plain.calls.length, 1);
  assertClean(e1, 'exception');
  const slow = makeFetch(function () { const e = new Error(LEAK_EXC + ' timeout ' + HOOK); e.kmTimeout = true; throw e; });
  const e2 = caught(function () { A.create(slow, WRAP.webhookSpace).post(HOOK, BODY); });
  assert.equal(e2.message, 'HTTP_TIMEOUT'); assert.equal(e2.kmTimeout, true); assert.equal(slow.calls.length, 1);
  assertClean(e2, 'timeout');
  const odd = makeFetch(function () { throw LEAK_EXC + HOOK; });           // a thrown string
  const e3 = caught(function () { A.create(odd, WRAP.webhookSpace).post(HOOK, BODY); });
  assert.equal(e3.message, 'HTTP_EXCEPTION'); assertClean(e3, 'thrown string');
  // through the wrapper: one call, UNKNOWN, a clean report
  const run = scanThrough(A, function () { throw new Error(LEAK_EXC + ' ' + HOOK); });
  assert.equal(run.rep.deliveryDetail, 'EXCEPTION'); assert.equal(run.rep.delivery, 'UNKNOWN'); assert.equal(run.fetch.calls.length, 1);
  assert.equal(run.state.o, 'UNK');
  const run2 = scanThrough(A, function () { const e = new Error('x'); e.kmTimeout = true; throw e; });
  assert.equal(run2.rep.deliveryDetail, 'TIMEOUT'); assert.equal(run2.state.o, 'UNK');
};

S['body and wiring: an empty, non-string or oversized body is refused with 0 fetch calls; an unwired adapter cannot be built'] = function (A) {
  ['', null, undefined, 5, { text: 'x' }, new Array(A.BODY_MAX_CHARS + 2).join('x')].forEach(function (b, i) {
    const f = makeFetch(function () { return response(200, okText(0)); });
    const e = caught(function () { A.create(f, WRAP.webhookSpace).post(HOOK, b); });
    assert.equal(e.message, 'BODY_REFUSED', 'body ' + i); assert.equal(f.calls.length, 0); assertClean(e, 'body ' + i);
  });
  const f = makeFetch(function () { return response(200, okText(0)); });
  A.create(f, WRAP.webhookSpace).post(HOOK, new Array(A.BODY_MAX_CHARS + 1).join('x'));
  assert.equal(f.calls.length, 1, 'a body at the cap is sent');
  [[null, WRAP.webhookSpace], [f, null], [undefined, undefined], ['fetch', WRAP.webhookSpace]].forEach(function (p, i) {
    const e = caught(function () { A.create(p[0], p[1]); });
    assert.equal(e.message, 'ADAPTER_NOT_WIRED', 'wiring ' + i); assertClean(e, 'wiring ' + i);
  });
};

S['through the wrapper: accepted, refused, rate limited and unknown answers, one fetch per scan, a clean report'] = function (A) {
  const table = [
    [function (u, o, n) { return response(200, okText(n)); }, 'ACCEPTED', 'OK'],
    [function () { return response(200, 'ok'); }, 'UNKNOWN', 'UNK'],
    [function () { return response(400, errText(400)); }, 'REJECTED', 'REJ'],
    [function () { return response(429, errText(429)); }, 'RATE_LIMITED', 'RL'],
    [function () { return response(503, errText(503)); }, 'UNKNOWN', 'UNK']
  ];
  table.forEach(function (c, i) {
    const run = scanThrough(A, c[0]);
    assert.equal(run.fetch.calls.length, 1, 'case ' + i); assert.equal(run.rep.httpCalls, 1);
    assert.equal(run.rep.delivery, c[1], 'case ' + i); assert.equal(run.state.o, c[2], 'case ' + i);
    assert.equal(run.fetch.calls[0].options.followRedirects, false);
    assertClean(run.rep, 'report ' + i);
  });
};

// One wrapper scan with in-memory stand-ins and this adapter over the given fetch.
function scanThrough(A, serve) {
  const store = new Map();
  store.set('KM_CHAT_APPROVAL_MODE', 'LIVE');
  store.set('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL', HOOK);
  store.set('KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID', MENTION);
  let owner = false, seq = 0;
  const header = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];
  const values = [header, ['P1', 'P1', 'WSP-P1', 'pending_approval', 1, '2026-11-27 08:00:00', '']];
  const fetch = makeFetch(serve);
  const ad = {
    props: { getProperty: function (k) { return store.has(k) ? store.get(k) : null; }, setProperty: function (k, v) { store.set(k, v); } },
    lock: { tryLock: function () { if (owner) return false; owner = true; return true; }, releaseLock: function () { owner = false; }, hasLock: function () { return owner; } },
    sheet: { readShippingPlans: function () { return values.map(function (r) { return r.slice(); }); } },
    http: A.create(fetch, WRAP.webhookSpace),
    clock: { now: function () { return T(0, 13); } },
    newWorkerId: function () { seq++; return 'w' + seq; }
  };
  const rep = WRAP.runScan(CORE, ad);
  const p = CORE.parseState(store.get('KM_CHATN_LIVE_STATE'), 'LIVE');
  assert.equal(p.status, 'OK');
  return { rep: rep, fetch: fetch, state: p.state };
}

Object.keys(S).forEach(function (name) { test(name, function () { S[name](ADAPT); }); });

test('the adapter is a self-contained candidate: no service names, ES5, ASCII, its own folder, not loaded by the site', function () {
  assert.equal(ADAPT_SRC.indexOf(BACKSLASH), -1, 'no backslash in the adapter source (keeps the scan below simple)');
  let code = '', i = 0, q = false;
  while (i < ADAPT_SRC.length) {
    const c = ADAPT_SRC[i], d = ADAPT_SRC[i + 1];
    if (q) { code += c; if (c === "'") q = false; i++; continue; }
    if (c === "'") { q = true; code += c; i++; continue; }
    if (c === '/' && d === '*') { const e = ADAPT_SRC.indexOf('*/', i + 2); assert.ok(e > 0); i = e + 2; continue; }
    if (c === '/' && d === '/') { const e = ADAPT_SRC.indexOf(LF, i); i = e < 0 ? ADAPT_SRC.length : e; continue; }
    code += c; i++;
  }
  ['UrlFetchApp', 'SpreadsheetApp', 'PropertiesService', 'LockService', 'ScriptApp', 'Utilities', 'Session', 'Date', 'console', 'require(', 'fetch(',
    'XMLHttpRequest', 'process.', 'Math.random', 'setTimeout', 'followRedirects: true', 'cause'].forEach(function (word) {
    assert.equal(code.indexOf(word), -1, 'the adapter must not use ' + word);
  });
  const words = code.split(/[^A-Za-z0-9_$]+/);
  ['let', 'const', 'class', 'async', 'await', 'Map', 'Set', 'Promise', 'Symbol'].forEach(function (kw) { assert.equal(words.indexOf(kw), -1, 'ES5 only: ' + kw); });
  assert.equal(code.indexOf('=>'), -1); assert.equal(code.indexOf('`'), -1);
  for (let j = 0; j < ADAPT_SRC.length; j++) { const cc = ADAPT_SRC.charCodeAt(j); assert.ok(cc === 10 || (cc >= 32 && cc <= 126), 'ASCII source at ' + j); }
  assert.deepEqual(Object.keys(require(ADAPT_PATH)).sort(), Object.keys(ADAPT).sort());
  assert.deepEqual(fs.readdirSync(path.dirname(ADAPT_PATH)), ['chat-approval-http-adapter-candidate.js']);
  assert.equal(path.dirname(ADAPT_PATH).split(path.sep).slice(-3).join('/'), 'specs/candidates/chat-approval-http-adapter');
  const ROOT = path.join(__dirname, '..', '..');
  const hits = fs.readdirSync(ROOT).filter(function (f) { return f.slice(-5) === '.html' && fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf('chat-approval') !== -1; });
  assert.deepEqual(hits, []);
});

// ------------------------------------------------------------------ mutants

const MUTANTS = [
  ['A01 redirects are followed', 'followRedirects: false,', 'followRedirects: true,', 'redirects:'],
  ['A02 a 4xx/5xx throws instead of coming back as a status', 'muteHttpExceptions: true,', 'muteHttpExceptions: false,', 'an approved destination'],
  ['A03 the destination is not checked', "if (typeof space !== 'string' || space === '') throw refusal('DESTINATION_REFUSED');", '', 'only the strict HTTPS'],
  ['A04 a loose destination check (host prefix only)', 'try { space = destinationSpace(url); } catch (eParse) { space = \'\'; }',
    "space = (typeof url === 'string' && url.indexOf('https://chat.googleapis.com') === 0) ? 'X' : '';", 'only the strict HTTPS'],
  ['A05 the response text is passed up', "return { status: status, body: acceptedShape(text) ? ACCEPTED_BODY : '' };", 'return { status: status, body: text };', 'statuses and bodies'],
  ['A06 the original exception is passed up', "try { res = fetchFn(url, options); } catch (eFetch) { throw refusal(timedOut(eFetch) ? 'HTTP_TIMEOUT' : 'HTTP_EXCEPTION', timedOut(eFetch)); }",
    'try { res = fetchFn(url, options); } catch (eFetch) { throw eFetch; }', 'exceptions:'],
  ['A07 the exception text is copied into the code word', "refusal(timedOut(eFetch) ? 'HTTP_TIMEOUT' : 'HTTP_EXCEPTION', timedOut(eFetch))",
    "refusal((timedOut(eFetch) ? 'HTTP_TIMEOUT' : 'HTTP_EXCEPTION') + ' ' + String(eFetch && eFetch.message), timedOut(eFetch))", 'exceptions:'],
  ['A08 a retry after a server error', 'try { res = fetchFn(url, options); }', 'try { res = fetchFn(url, options); if (res && res.getResponseCode && res.getResponseCode() >= 500) res = fetchFn(url, options); }', 'statuses and bodies'],
  ['A09 a redirect body is passed up', "return { status: status, body: '' };", 'return { status: status, body: String(res.getContentText()) };', 'redirects:'],
  ['A10 any 2xx text is taken as accepted', "return o.name.indexOf('spaces/') === 0 && o.name.indexOf('/messages/') > 0;", 'return true;', 'statuses and bodies'],
  ['A11 certificate checks off', 'validateHttpsCertificates: true', 'validateHttpsCertificates: false', 'an approved destination'],
  ['A12 an oversized body is sent', "if (typeof bodyText !== 'string' || bodyText === '' || bodyText.length > BODY_MAX_CHARS) throw refusal('BODY_REFUSED');",
    "if (typeof bodyText !== 'string' || bodyText === '') throw refusal('BODY_REFUSED');", 'body and wiring']
];

test('mutants: each deliberate fault in the adapter is caught by the scenario written for it', function (t) {
  const names = Object.keys(S);
  MUTANTS.forEach(function (m) {
    assert.equal(ADAPT_SRC.split(m[1]).length, 2, m[0] + ': the anchor must occur exactly once');
    const A = load(ADAPT_SRC.split(m[1]).join(m[2]));
    assert.equal(typeof A.create, 'function', m[0]);
    const killers = [];
    names.forEach(function (n) {
      try { S[n](A); } catch (e) {
        assert.ok(e && e.name === 'AssertionError', m[0] + ': killed by an assertion, not by a crash (' + (e && e.message) + ')');
        killers.push(n);
      }
    });
    assert.ok(killers.some(function (n) { return n.indexOf(m[3]) === 0; }), m[0] + ': not caught by its own scenario "' + m[3] + '" (caught by: ' + killers.join(' | ') + ')');
    t.diagnostic(m[0].slice(0, 3) + ' caught by ' + killers.length + ' scenario(s), including its own');
  });
  assert.equal(MUTANTS.length, 12);
});
