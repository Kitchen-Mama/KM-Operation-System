(function () {
    'use strict';
    var nativeFetch = window.fetch.bind(window), session = '', expires = 0, endpoint = '', lastFailure = null;
    var restoreState = 'ABSENT', storageAvailable = true;
    var sessionGeneration = 0, sessionListeners = [];
    function sessionChanged(reason) {
        sessionGeneration++;
        var event = { generation: sessionGeneration, signedIn: !locked(), reason: reason };
        sessionListeners.slice().forEach(function (fn) { try { fn(Object.assign({}, event)); } catch (e) {} });
    }
    function expiryNumber(value) {
        return typeof value === 'number' || typeof value === 'string' && /^\d{10,16}$/.test(value) ? Number(value) : NaN;
    }
    // Public endpoint only. Never copy the Sandbox caller credential into the login layer.
    endpoint = window.KM_PRODUCTION_CONFIG_ && window.KM_PRODUCTION_CONFIG_.endpoint || '';
    var meta = document.querySelector('meta[name="km-access-endpoint"]');
    // Production endpoint comes only from the frozen public configuration.
    var endpointOk = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(endpoint);
    var storageKey = 'km-password-access-v1:' + endpoint;
    function forgetSession() {
        try { window.sessionStorage.removeItem(storageKey); } catch (e) { storageAvailable = false; }
    }
    function rememberSession() {
        try { window.sessionStorage.setItem(storageKey, JSON.stringify({ version: 1, endpoint: endpoint, access_session: session, expires_at: expires })); } catch (e) { storageAvailable = false; }
    }
    function restoreSession() {
        if (!endpointOk) return;
        try {
            var saved = JSON.parse(window.sessionStorage.getItem(storageKey) || 'null'), now = Date.now();
            if (!saved) return;
            var expiry = expiryNumber(saved.expires_at);
            if (saved.version !== 1 || saved.endpoint !== endpoint || typeof saved.access_session !== 'string' ||
                !/^[0-9a-f]{64}$/.test(saved.access_session) ||
                !isFinite(expiry) || expiry <= now || expiry - now > 4 * 60 * 60 * 1000) {
                restoreState = isFinite(expiry) && expiry <= now ? 'EXPIRED' : 'INVALID';
                forgetSession(); return;
            }
            session = saved.access_session; expires = expiry; restoreState = 'RESTORED'; sessionChanged('RESTORED');
        } catch (e) { restoreState = 'STORAGE_UNAVAILABLE'; storageAvailable = false; forgetSession(); }
    }
    // Same-tab reload only. The server still checks expiry and revocation on every request.
    restoreSession();
    var waiting = [], cover, form, error, field, busy = false, configFlight = null, configStarted = 0;
    function locked() { return !session || Date.now() >= expires; }
    function sessionRefused(code) {
        // Only an explicit session rejection invalidates a login; infrastructure/configuration errors do not.
        return /^(AUTH_REQUIRED|AUTH_SESSION_(REQUIRED|MISSING|INVALID|INVALIDATED|EXPIRED|REVOKED|NOT_FOUND)|AUTH_(INVALID|EXPIRED|REVOKED|MISSING)_SESSION|AUTH_EXPIRED|AUTH_REVOKED)$/.test(code);
    }
    function show(message) {
        var hadSession = !!session || !!expires;
        session = ''; expires = 0; forgetSession();
        if (hadSession) sessionChanged('SIGNED_OUT');
        if (cover) { cover.hidden = false; error.textContent = message || ''; field.focus(); }
    }
    function rejectWaiting() { var q = waiting; waiting = []; q.forEach(function (w) { w.reject(new Error('Sign in required. Nothing was resent.')); }); }
    function authError() { var e = new Error('Sign in required. Nothing was sent.'); e.apiCode = 'AUTH_REQUIRED'; e.zero_write = true; return e; }
    function ready(signal) {
        if (signal && signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
        if (!locked()) return Promise.resolve();
        if (cover && cover.hidden) show('Please sign in again.');
        return new Promise(function (resolve, reject) {
            var waiter;
            function cleanup() { waiting = waiting.filter(function (w) { return w !== waiter; }); if (signal) signal.removeEventListener('abort', abort); }
            function abort() { cleanup(); reject(new DOMException('Aborted', 'AbortError')); }
            waiter = { resolve: function () { cleanup(); resolve(); }, reject: function (e) { cleanup(); reject(e); } };
            waiting.push(waiter); if (signal) signal.addEventListener('abort', abort, { once: true });
        });
    }
    window.KM = window.KM || {};
    window.KM.passwordAccess = { whenSignedIn: ready, isSignedIn: function () { return !locked(); }, assertWriteAllowed: function () { if (locked()) { show('Please sign in again.'); throw authError(); } } };
    // Nonsecret, in-memory lifecycle signal. No token or expiry value is exposed by this interface.
    window.KM.passwordAccess.sessionGeneration = function () { return sessionGeneration; };
    window.KM.passwordAccess.onSessionChange = function (fn) {
        if (typeof fn === 'function' && sessionListeners.indexOf(fn) < 0) sessionListeners.push(fn);
        return function () { sessionListeners = sessionListeners.filter(function (listener) { return listener !== fn; }); };
    };
    window.KM.passwordAccess.lastFailure = function () { return lastFailure ? { code: lastFailure.code, phase: lastFailure.phase || 'request', at: lastFailure.at } : null; };
    window.KM.passwordAccess.diagnostics = function () { return { build: 'auth-snapshot-generation-codex7-v1', sessionGeneration: sessionGeneration, signedIn: !locked(),
        restoreState: restoreState, storageAvailable: storageAvailable,
        expiresAt: expires ? new Date(expires).toISOString() : null, lastFailure: window.KM.passwordAccess.lastFailure() }; };
    function failureCode(r, fallback) { return r && typeof r.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(r.code) ? r.code : fallback; }
    function loginMessage(code) {
        if (/^AUTH_(BUSY|LOCK_UNAVAILABLE|LOCK_TIMEOUT|SERVICE_UNAVAILABLE)$/.test(code)) return 'Sign-in service is busy. Please wait a moment and try again. (' + code + ')';
        if (code === 'AUTH_RATE_LIMIT') return 'Please wait a minute and try again. (AUTH_RATE_LIMIT)';
        if (code === 'AUTH_INVALID_PASSWORD') return 'Incorrect password. Please try again. (AUTH_INVALID_PASSWORD)';
        if (/^AUTH_(NOT_CONFIGURED|MODULE_MISSING|CONFIG_UNAVAILABLE)$/.test(code)) return 'Sign-in service is unavailable. Please contact the administrator. (' + code + ')';
        if (code === 'AUTH_NETWORK_ERROR') return 'Could not reach the sign-in service. Please try again. (AUTH_NETWORK_ERROR)';
        return 'Unable to sign in. Please try again. (' + code + ')';
    }
    async function requestLogin(derived) {
        for (var attempt = 0; attempt < 3; attempt++) {
            var r = await postAuth({ action: 'auth.login', password_key: derived });
            // Only an explicit busy refusal with zero business writes is retryable. Never replay business requests.
            if (!r || r.success !== false || r.code !== 'AUTH_BUSY' || r.business_writes !== 0 || attempt === 2) return r;
            lastFailure = { code: 'AUTH_BUSY', phase: 'login', at: Date.now() };
            error.textContent = 'Sign-in service is busy. Retrying (' + (attempt + 2) + '/3)...';
            await new Promise(function (resolve) { setTimeout(resolve, (attempt + 1) * 1000); });
        }
    }
    function postAuth(body) {
        if (!endpointOk) return Promise.reject(new Error('Sign in is not available.'));
        var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 30000);
        return nativeFetch(endpoint, { method: 'POST', cache: 'no-store', signal: ctrl.signal, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) })
            .then(function (r) { return r.json(); }).finally(function () { clearTimeout(timer); });
    }
    function configForLogin() {
        // Public salt only, held in memory briefly while the user enters the password.
        if (!configFlight || performance.now() - configStarted >= 60000) {
            configStarted = performance.now();
            configFlight = postAuth({ action: 'auth.config' }).then(function (c) {
                return c && c.success && c.iterations === 600000 && c.hash === 'SHA-256' && /^[0-9a-f]{64}$/.test(c.salt) ? c : null;
            }).catch(function () { return null; });
        }
        return configFlight;
    }
    async function login(event) {
        event.preventDefault(); if (busy) return;
        busy = true; form.querySelector('button').disabled = true; error.textContent = '';
        var password = field.value, derived = '', c = null; field.value = '';
        try {
            c = await configForLogin();
            if (!c) throw new Error('not ready');
            var salt = Uint8Array.from(c.salt.match(/../g), function (v) { return parseInt(v, 16); });
            var key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); password = '';
            var bytes = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: 600000, hash: 'SHA-256' }, key, 256));
            derived = Array.from(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); bytes.fill(0);
            var r = await requestLogin(derived); derived = '';
            var reportedExpiry = expiryNumber(r && r.expires_at);
            if (!r || !r.success || !/^[0-9a-f]{64}$/.test(r.access_session) || !isFinite(reportedExpiry) || reportedExpiry <= Date.now()) {
                configFlight = null;
                var code = failureCode(r, 'AUTH_RESPONSE_INVALID');
                lastFailure = { code: code, phase: 'login', at: Date.now() };
                error.textContent = loginMessage(code); return;
            }
            session = r.access_session; expires = Math.min(reportedExpiry, Date.now() + 4 * 60 * 60 * 1000);
            restoreState = 'SIGNED_IN'; lastFailure = null; rememberSession(); cover.hidden = true; sessionChanged('SIGNED_IN');
            var q = waiting; waiting = []; q.forEach(function (w) { w.resolve(); });
        } catch (e) {
            configFlight = null;
            var failedCode = c ? 'AUTH_NETWORK_ERROR' : 'AUTH_CONFIG_UNAVAILABLE';
            lastFailure = { code: failedCode, phase: c ? 'login' : 'config', at: Date.now() };
            error.textContent = loginMessage(failedCode);
        }
        finally { password = ''; derived = ''; busy = false; form.querySelector('button').disabled = false; }
    }
    window.fetch = function (input, init) {
        var u; try { u = new URL(typeof input === 'string' ? input : input.url, location.href); } catch (e) { return Promise.reject(e); }
        if (!/^script\.google\.com$/.test(u.hostname)) return nativeFetch(input, init);
        if (!endpointOk || u.origin + u.pathname !== endpoint) return Promise.reject(new Error('Unrecognized application endpoint.'));
        if (typeof input !== 'string') return Promise.reject(new Error('Unsupported authenticated request.'));
        if (locked() && String((init && init.method) || 'GET').toUpperCase() !== 'GET') { show('Please sign in again.'); return Promise.reject(authError()); }
        return ready(init && init.signal).then(function () {
            if (init && init.signal && init.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            if (locked()) { show('Please sign in again.'); throw new Error('Sign in required. Nothing was sent.'); }
            var body = {}, options = Object.assign({}, init || {}), method = String(options.method || 'GET').toUpperCase();
            if (method === 'GET') {
                u.searchParams.forEach(function (v, k) { if (k !== 'km_ct') body[k] = v; });
                if (body.km_body) { var extra = JSON.parse(body.km_body); if (extra.action && extra.action !== body.action) throw new Error('Request action mismatch.'); Object.keys(extra).forEach(function (k) { if (k !== 'action') body[k] = extra[k]; }); delete body.km_body; }
            } else if (method === 'POST') body = JSON.parse(options.body || '{}');
            else throw new Error('Unsupported application request.');
            if (!body || typeof body !== 'object' || Array.isArray(body) || !body.action || /^auth\./.test(body.action)) throw new Error('Unsupported application request.');
            if (u.searchParams.get('action') && u.searchParams.get('action') !== body.action) throw new Error('Request action mismatch.');
            var sentSession = session;
            body.access_session = sentSession;
            // The password-derived credential and the short-lived session never enter a URL.
            u.search = ''; // No caller credential is used in Production.
            u.searchParams.set('action', body.action); u.searchParams.set('km_via', 'post');
            options.method = 'POST'; options.body = JSON.stringify(body); options.cache = 'no-store'; options.headers = { 'Content-Type': 'text/plain' };
            return nativeFetch(u.toString(), options).then(function (response) {
                return response.clone().json().then(function (r) {
                    if (r && /^AUTH_/.test(r.code || '') && !r.success) {
                        lastFailure = { code: String(r.code), at: Date.now() };
                        if (sessionRefused(r.code) && session === sentSession) { show('Please sign in again.'); rejectWaiting(); }
                    }
                    return response; // No automatic replay, especially for writes.
                }, function () { return response; });
            });
        });
    };
    function mount() {
        cover = document.createElement('section'); cover.id = 'km-password-access';
        cover.innerHTML = '<form><img src="assets/img/logo_500_500-removebg.png" alt="Kitchen Mama"><h1>Kitchen Mama</h1><label for="km-access-password">Password</label><input id="km-access-password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit">Sign in</button><p role="status" aria-live="polite"></p></form>';
        document.body.appendChild(cover); form = cover.querySelector('form'); field = form.querySelector('input'); error = form.querySelector('p'); form.addEventListener('submit', login); field.focus();
        if (!locked()) cover.hidden = true;
        else { forgetSession(); configForLogin(); }
        var logout = document.createElement('button'); logout.id = 'km-access-logout'; logout.textContent = 'Sign out'; logout.type = 'button';
        logout.onclick = async function () {
            if (busy) return;
            if (locked()) { show('Please sign in again.'); return; }
            busy = true; form.querySelector('button').disabled = true;
            var logoutSession = session;
            show('Signing out...'); rejectWaiting();
            try { var r = await postAuth({ action: 'auth.logout', access_session: logoutSession }); if (!r.success) throw Error('unavailable'); location.reload(); }
            catch (e) { show('Signed out here. Close this tab if you cannot reconnect.'); rejectWaiting(); }
            finally { busy = false; form.querySelector('button').disabled = false; }
        };
        var header = document.querySelector('.top-header .header-right');
        if (header) { var identity = header.querySelector('.user-info'); if (identity) identity.textContent = 'Shared access'; header.appendChild(logout); }
        else document.body.appendChild(logout);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
