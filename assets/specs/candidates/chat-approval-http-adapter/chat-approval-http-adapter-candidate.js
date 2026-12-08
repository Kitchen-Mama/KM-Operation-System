/*
 * Chat approval notifier - HTTP adapter (R6 CANDIDATE, runs against an injected fetch only).
 *
 * STATUS: candidate. This file is not loaded by any page, router, manifest, bundle, trigger or
 * Apps Script project, and it has no caller. It names no Google service. The fetch function is
 * passed in; the only fetch that exists is the stand-in in
 * assets/tests/chat-approval-http-adapter-stub.test.cjs. Nothing here was run against the real
 * fetch service or a real webhook.
 *
 * What it is: the `http` adapter the wrapper (chat-approval-wrapper-candidate.js) expects:
 *   post(url, bodyText) -> { status: <integer>, body: <string> }
 * built around an injected
 *   fetch(url, options) -> response with getResponseCode() and getContentText()
 * (the shape of the Apps Script fetch service response, from its public documentation; not
 * measured here).
 *
 * Rules it keeps:
 *   - DESTINATION. The address must pass the wrapper's strict parser (passed in as
 *     destinationSpace, i.e. KMChatApprovalWrapper.webhookSpace). Anything else: no fetch call,
 *     a refusal is thrown.
 *   - NO REDIRECT. The options always say followRedirects: false. A 3xx answer is returned as
 *     its status with an empty body, so the wrapper classifies it as unknown, never accepted.
 *   - NO HTTP EXCEPTION FOR A STATUS. muteHttpExceptions is on, so a 4xx / 5xx comes back as a
 *     status (the wrapper contract), not as a throw.
 *   - ONE CALL. fetch is called at most once per post(); nothing is retried here.
 *   - NOTHING SECRET GOES UP. Every error thrown upward is a new object with a fixed code word as
 *     its message: no address, no token, no response text, no original error (not even as a
 *     cause). The returned body is never the response text: it is either ACCEPTED_BODY (a fixed
 *     string with the documented shape of an accepted answer, holding no real id) when the
 *     answer was 2xx AND its text had that documented shape, or ''.
 *   - A thrown fetch error is a timeout only when the injected error says kmTimeout === true.
 *     How the real service reports a timeout is NOT VERIFIED; both classes are "unknown" in the
 *     core anyway.
 *   - A refusal thrown here (destination or body) reaches the wrapper as an exception and is
 *     stored as UNKNOWN, not as NOT_SENT: the wrapper does not take an injected adapter's word
 *     that no call was made. Whether it should is an open question, not decided here.
 *
 * Plain ES5, so the same text can later run in Apps Script and in Node.
 */
var KMChatApprovalHttpAdapter = (function () {
  'use strict';

  var BODY_MAX_CHARS = 8200;             // twice the wrapper's 4000-char message cap (JSON escaping) plus the wrapping
  var RESPONSE_BODY_MAX_CHARS = 100000;  // the same cap the wrapper applies
  var ACCEPTED_BODY = '{"name":"spaces/ACCEPTED/messages/ACCEPTED"}';

  function isInt(x) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x; }
  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }

  // A new error that carries a code word and nothing else.
  function refusal(code, isTimeout) {
    var e = new Error(code);
    e.name = 'KMChatHttpError';
    e.kmCode = code;
    if (isTimeout === true) e.kmTimeout = true;
    return e;
  }

  function timedOut(e) {
    try { return !!e && e.kmTimeout === true; } catch (eAny) { return false; }
  }

  // The documented answer to an accepted webhook message carries the name of the new message.
  function acceptedShape(text) {
    if (typeof text !== 'string' || text === '' || text.length > RESPONSE_BODY_MAX_CHARS) return false;
    var o;
    try { o = JSON.parse(text); } catch (eJson) { return false; }
    if (!o || typeof o !== 'object' || isArray(o) || typeof o.name !== 'string') return false;
    return o.name.indexOf('spaces/') === 0 && o.name.indexOf('/messages/') > 0;
  }

  // fetchFn          the injected fetch (url, options) -> response
  // destinationSpace the wrapper's strict parser: address -> Space id, or '' when refused
  function create(fetchFn, destinationSpace) {
    if (typeof fetchFn !== 'function' || typeof destinationSpace !== 'function') throw refusal('ADAPTER_NOT_WIRED');

    function post(url, bodyText) {
      var space;
      try { space = destinationSpace(url); } catch (eParse) { space = ''; }
      if (typeof space !== 'string' || space === '') throw refusal('DESTINATION_REFUSED');
      if (typeof bodyText !== 'string' || bodyText === '' || bodyText.length > BODY_MAX_CHARS) throw refusal('BODY_REFUSED');
      var options = {
        method: 'post',
        contentType: 'application/json; charset=UTF-8',
        payload: bodyText,
        followRedirects: false,
        muteHttpExceptions: true,
        validateHttpsCertificates: true
      };
      var res;
      try { res = fetchFn(url, options); } catch (eFetch) { throw refusal(timedOut(eFetch) ? 'HTTP_TIMEOUT' : 'HTTP_EXCEPTION', timedOut(eFetch)); }
      var status, text = '';
      try { status = res.getResponseCode(); } catch (eCode) { throw refusal('HTTP_ODD_RESPONSE'); }
      if (!isInt(status)) throw refusal('HTTP_ODD_RESPONSE');
      if (status >= 200 && status <= 299) {
        try { text = res.getContentText(); } catch (eText) { text = ''; }
        return { status: status, body: acceptedShape(text) ? ACCEPTED_BODY : '' };
      }
      // 1xx, 3xx (a redirect that was not followed), 4xx, 5xx: the status only.
      return { status: status, body: '' };
    }

    return { post: post };
  }

  return {
    BODY_MAX_CHARS: BODY_MAX_CHARS,
    ACCEPTED_BODY: ACCEPTED_BODY,
    create: create
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = KMChatApprovalHttpAdapter; }
