/* C0-SKU-LIVE-SHELL-1-V2 — the Live-style shell around the two SKU modules (SKU Details, SKU Handbook / Product Feature). CANDIDATE.
 *
 * Structure source: the Local Server index.html header / sidebar / main-content (pinned 0daa17f6...) turned into
 * frontend/shell/live-shell.entry.html by tools/build-shell.cjs. Behaviour source: the Local Server assets/js/app.js navigation
 * (pinned cd08f3c3...): toggleMenu (600-610), the one-control-two-layouts drawer / rail (627-709) and its scrim / Escape / Tab-trap /
 * Home-End / resize listeners (714-770). They are RE-IMPLEMENTED here, scoped to the shell's own elements: app.js itself is never
 * loaded or executed (it bootstraps the whole ERP: GS reads, other modules, the shared password).
 *
 * What the shell owns: which ONE module is active (section .active + hidden + aria-hidden), which nav item is current
 * (.active + aria-current="page"), the parent groups, the rail / drawer, and the header account line. It never reads or writes
 * business data, never calls the API, never touches localStorage / sessionStorage, and never decides identity: the account line
 * is derived ONLY from the session view (status / notice) and the capabilities the server answered to the active page.
 * Switching modules unmounts the previous page (its listeners are removed) and mounts the next one (which re-reads through the
 * same read-only API). Disabled nav items (every module that is not ported) are inert: no route, no request, no bootstrap.
 *
 * No inline handler / style is used (the page CSP is script-src 'self'; style-src 'self'): every listener is attached here.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.KMSkuShell = api;
}(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  var ROUTES = Object.freeze({
    'sku-details': Object.freeze({ section: 'sku-section', page: 'details', title: 'SKU Details' }),
    'sku-handbook': Object.freeze({ section: 'sku-handbook-section', page: 'handbook', title: 'SKU Handbook' }),
  });
  var DEFAULT_ROUTE = 'sku-details';
  var DRAWER_MAX = 1024;   // the SAME number as layout.css (@media max-width: 1024px) and app.js KM_NAV_DRAWER_MAX_
  var ACTIONABLE = '[data-km-route], [data-km-shell-toggle], [data-km-shell-sidebar]';

  /** The header account line. Derived ONLY from the session view and the server-answered capabilities; never an email, a name
   *  or a hard-coded role. Unknown / missing input reads as "Not signed in", never as signed in. */
  function accountLabel(sv, caps) {
    var list = Array.isArray(caps) ? caps : [];
    if (!sv || typeof sv !== 'object') return { state: 'SIGNED_OUT', text: 'Not signed in' };
    var st = sv.status, n = sv.notice;
    if (st === 'ACTIVE') {
      if (n === 'NOT_PROVISIONED') return { state: 'NOT_PROVISIONED', text: 'Account not set up' };
      if (n === 'FORBIDDEN') return { state: 'FORBIDDEN', text: 'No SKU access' };
      if (n === 'ACCESS_CHANGED') return { state: 'ACCESS_CHANGED', text: 'Access changed - sign in again' };
      if (list.indexOf('sku.import.preview') >= 0 && list.indexOf('sku.general.write') >= 0) return { state: 'ADMIN', text: 'Signed in · Admin' };
      if (list.indexOf('sku.general.write') >= 0) return { state: 'EDITOR', text: 'Signed in · PM (can edit)' };
      if (list.indexOf('sku.general.read') >= 0) return { state: 'READER', text: 'Signed in · read only' };
      return { state: 'SIGNED_IN', text: 'Signed in' };
    }
    if (st === 'REDIRECTING' || st === 'COMPLETING_SIGNIN' || st === 'INITIALIZING') return { state: 'PENDING', text: 'Signing in…' };
    if (n === 'ACCESS_CHANGED') return { state: 'ACCESS_CHANGED', text: 'Access changed - sign in again' };
    return { state: 'SIGNED_OUT', text: 'Not signed in' };
  }

  function routeFromHash(h) {
    var k = typeof h === 'string' ? h.replace(/^#/, '') : '';
    return Object.prototype.hasOwnProperty.call(ROUTES, k) ? k : DEFAULT_ROUTE;
  }

  function createShell(o) {
    var doc = o.doc, win = o.win || null, pages = o.pages, session = o.session || null;
    var byId = function (id) { return doc.getElementById(id); };
    var st = { route: null, gen: 0, started: false, destroyed: false, returnFocus: null, mounts: { details: 0, handbook: 0 }, unmounts: { details: 0, handbook: 0 } };
    var offSession = null, offViews = [];

    function isDrawer() {
      if (win && typeof win.matchMedia === 'function') { try { return !!win.matchMedia('(max-width: ' + DRAWER_MAX + 'px)').matches; } catch (e) { /* fall through */ } }
      return !!(win && typeof win.innerWidth === 'number' && win.innerWidth <= DRAWER_MAX);
    }
    function isDisabled(el) {
      for (var p = el; p && p.getAttribute; p = p.parentNode) {
        if (p.getAttribute('aria-disabled') === 'true') return true;
        if (p.classList && p.classList.contains('menu-item--disabled')) return true;
        if (p.id === 'appSidebar') break;
      }
      return false;
    }
    function drawerOpen() { var sb = byId('appSidebar'); return !!(sb && sb.classList.contains('is-nav-open')); }
    function setDrawer(open) {
      var sb = byId('appSidebar'), scrim = byId('kmNavScrim'), opener = byId('kmNavOpen');
      if (!sb) return false;
      if (open) {
        st.returnFocus = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : opener;
        sb.classList.add('is-nav-open');
        if (scrim) { scrim.hidden = false; scrim.classList.add('is-open'); }
        if (opener) opener.setAttribute('aria-expanded', 'true');
        var f = focusables(sb); if (f.length) { try { f[0].focus(); } catch (e) { /* ignore */ } }
      } else {
        sb.classList.remove('is-nav-open');
        if (scrim) { scrim.classList.remove('is-open'); scrim.hidden = true; }
        if (opener) opener.setAttribute('aria-expanded', 'false');
        var back = st.returnFocus || opener; st.returnFocus = null;
        if (back && (!doc.contains || doc.contains(back))) { try { back.focus(); } catch (e2) { /* ignore */ } }
      }
      return true;
    }
    function closeDrawer() { if (drawerOpen()) setDrawer(false); }
    function toggleSidebar() {
      var sb = byId('appSidebar'); if (!sb) return;
      if (isDrawer()) { setDrawer(!drawerOpen()); return; }
      sb.classList.toggle('is-collapsed');
      var t = sb.querySelector('[data-km-shell-sidebar]'); if (t) t.setAttribute('aria-expanded', String(!sb.classList.contains('is-collapsed')));
    }
    /* focusable nav controls in document order; a collapsed group's children and disabled items are not focusable (app.js 668-689) */
    function focusables(sb) {
      if (!sb || typeof sb.querySelectorAll !== 'function') return [];
      var all = sb.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'), out = [];
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.getAttribute('tabindex') === '-1' || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true' || el.hidden) continue;
        var shut = false;
        for (var p = el.parentNode; p && p !== sb; p = p.parentNode) if (p.classList && p.classList.contains('menu-children') && !p.classList.contains('is-open')) { shut = true; break; }
        if (!shut) out.push(el);
      }
      return out;
    }
    function setGroup(id, open) {
      var sb = byId('appSidebar'); if (!sb) return;
      var parent = sb.querySelector('[data-menu-id="' + id + '"]'), kids = sb.querySelector('.menu-children[data-parent="' + id + '"]');
      if (!parent || !kids) return;
      var want = open === undefined ? !kids.classList.contains('is-open') : !!open;
      parent.classList.toggle('is-open', want); kids.classList.toggle('is-open', want);
      parent.setAttribute('aria-expanded', String(want));
    }

    function paintRoute() {
      var sb = byId('appSidebar');
      Object.keys(ROUTES).forEach(function (r) {
        var sec = byId(ROUTES[r].section); if (!sec) return;
        var on = r === st.route;
        sec.classList.toggle('active', on);
        if (on) sec.removeAttribute('hidden'); else sec.setAttribute('hidden', '');
        sec.setAttribute('aria-hidden', String(!on));
      });
      if (!sb) return;
      var items = sb.querySelectorAll('[data-km-route]');
      for (var i = 0; i < items.length; i++) {
        var it = items[i], on2 = it.getAttribute('data-km-route') === st.route;
        it.classList.toggle('active', on2);
        if (on2) { it.setAttribute('aria-current', 'page'); var grp = it.parentNode; if (grp && grp.getAttribute && grp.getAttribute('data-parent')) setGroup(grp.getAttribute('data-parent'), true); }
        else it.removeAttribute('aria-current');
      }
    }

    function caps() {
      if (!st.route) return [];
      var p = pages[ROUTES[st.route].page]; var v = null;
      try { v = p && typeof p.view === 'function' ? p.view() : null; } catch (e) { v = null; }
      return v && v.capabilities && Array.isArray(v.capabilities.list) ? v.capabilities.list : [];
    }
    function renderAccount() {
      var el = byId('kmShellAccount'); if (!el) return null;
      var sv = null; try { sv = session && typeof session.view === 'function' ? session.view() : null; } catch (e) { sv = null; }
      var a = accountLabel(sv, caps());
      el.textContent = a.text; el.setAttribute('data-km-account-state', a.state);
      return a;
    }

    function go(route) {
      if (st.destroyed) return Promise.resolve(null);
      var next = Object.prototype.hasOwnProperty.call(ROUTES, route) ? route : DEFAULT_ROUTE;
      if (next === st.route) { closeDrawer(); return Promise.resolve(next); }
      var prev = st.route; st.route = next; var gen = ++st.gen;
      if (prev) { var pp = ROUTES[prev].page; try { pages[pp].unmount(); } catch (e) { /* a page cannot block navigation */ } st.unmounts[pp]++; }
      paintRoute();
      doc.title = ROUTES[next].title + ' - KM Operation System (Dev candidate)';
      closeDrawer();
      var np = ROUTES[next].page; st.mounts[np]++;
      var m; try { m = pages[np].mount(); } catch (e3) { m = null; }
      renderAccount();
      // SH2-01 (C0-SKU-LIVE-SHELL-R2): the settle callback repaints only if THIS shell is still alive and THIS navigation is still the
      // current one; destroy() also retires the generation, so a mount that resolves or rejects after destroy writes nothing.
      var live = function () { return !st.destroyed && gen === st.gen; };
      return Promise.resolve(m).then(function () { if (live()) renderAccount(); return next; }, function () { if (live()) renderAccount(); return next; });
    }

    function actionOf(target) {
      var el = target && typeof target.closest === 'function' ? target.closest(ACTIONABLE) : null;
      return el && !isDisabled(el) ? el : (el ? 'DISABLED' : null);
    }
    function act(el) {
      if (el.hasAttribute('data-km-route')) return go(el.getAttribute('data-km-route'));
      if (el.hasAttribute('data-km-shell-toggle')) { setGroup(el.getAttribute('data-km-shell-toggle')); return null; }
      if (el.hasAttribute('data-km-shell-sidebar')) { toggleSidebar(); return null; }
      return null;
    }
    function onNavClick(ev) {
      var el = actionOf(ev.target); if (!el) return;
      if (el === 'DISABLED') { if (ev.preventDefault) ev.preventDefault(); return; }
      act(el);
    }
    function onNavKey(ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
      var el = actionOf(ev.target); if (!el) return;
      if (ev.preventDefault) ev.preventDefault();
      if (el !== 'DISABLED') act(el);
    }
    function onOpener() { toggleSidebar(); }
    function onDocClick(ev) { var scrim = byId('kmNavScrim'); if (scrim && ev.target === scrim) closeDrawer(); }
    function onDocKey(ev) {
      if ((ev.key === 'Escape' || ev.key === 'Esc') && drawerOpen()) { if (ev.preventDefault) ev.preventDefault(); closeDrawer(); return; }
      if (ev.key === 'Tab' && drawerOpen()) {
        var sb = byId('appSidebar'), f = focusables(sb); if (!f.length) return;
        var first = f[0], last = f[f.length - 1], a = doc.activeElement, inside = !!(a && sb.contains && sb.contains(a));
        if (!inside) { ev.preventDefault(); (ev.shiftKey ? last : first).focus(); return; }
        if (ev.shiftKey && a === first) { ev.preventDefault(); last.focus(); } else if (!ev.shiftKey && a === last) { ev.preventDefault(); first.focus(); }
        return;
      }
      if ((ev.key === 'Home' || ev.key === 'End') && drawerOpen()) {
        var sb2 = byId('appSidebar'); if (!sb2 || !sb2.contains || !doc.activeElement || !sb2.contains(doc.activeElement)) return;
        var f2 = focusables(sb2); if (!f2.length) return;
        ev.preventDefault(); (ev.key === 'Home' ? f2[0] : f2[f2.length - 1]).focus();
      }
    }
    function onResize() { if (!isDrawer()) closeDrawer(); }
    function onHash() { go(routeFromHash(win && win.location ? win.location.hash : '')); }

    function start(hash) {
      if (st.started) return Promise.resolve(st.route);
      st.started = true;
      var sb = byId('appSidebar'), opener = byId('kmNavOpen');
      if (sb) { sb.addEventListener('click', onNavClick); sb.addEventListener('keydown', onNavKey); }
      if (opener) opener.addEventListener('click', onOpener);
      doc.addEventListener('click', onDocClick); doc.addEventListener('keydown', onDocKey);
      if (win && win.addEventListener) { win.addEventListener('resize', onResize); win.addEventListener('hashchange', onHash); }
      if (session && typeof session.subscribe === 'function') offSession = session.subscribe(function () { renderAccount(); });
      // SH1-01 (C0-SKU-LIVE-SHELL-R1): a page that finishes a load AFTER mount (e.g. the sign-in arrives once the page is already
      // mounted) tells the shell; the shell then re-derives the line from the CURRENT session view and the CURRENT page view. Only the
      // active module's notification counts; nothing is requested, cached or assumed here. A page without the hook (inert pages,
      // older UI) is simply not subscribed. destroy() unsubscribes; a notification after destroy is ignored.
      Object.keys(ROUTES).forEach(function (r) {
        var pn = ROUTES[r].page, p = pages[pn];
        if (!p || typeof p.onViewComplete !== 'function') return;
        var off = p.onViewComplete(function () {
          if (st.destroyed || !st.route || ROUTES[st.route].page !== pn) return;
          renderAccount();
        });
        if (typeof off === 'function') offViews.push(off);
      });
      renderAccount();
      return go(routeFromHash(hash));
    }
    function destroy() {
      if (st.destroyed) return;
      st.destroyed = true; st.gen++;
      var sb = byId('appSidebar'), opener = byId('kmNavOpen');
      if (sb) { sb.removeEventListener('click', onNavClick); sb.removeEventListener('keydown', onNavKey); }
      if (opener) opener.removeEventListener('click', onOpener);
      doc.removeEventListener('click', onDocClick); doc.removeEventListener('keydown', onDocKey);
      if (win && win.removeEventListener) { win.removeEventListener('resize', onResize); win.removeEventListener('hashchange', onHash); }
      if (offSession) offSession();
      offViews.splice(0).forEach(function (off) { try { off(); } catch (e) { /* ignore */ } });
      if (st.route) { try { pages[ROUTES[st.route].page].unmount(); } catch (e) { /* ignore */ } }
    }
    return {
      start: start, go: go, destroy: destroy, renderAccount: renderAccount, toggleSidebar: toggleSidebar, closeDrawer: closeDrawer, setGroup: setGroup,
      isDrawerOpen: drawerOpen,
      state: function () { return { route: st.route, gen: st.gen, viewSubscriptions: offViews.length, mounts: { details: st.mounts.details, handbook: st.mounts.handbook }, unmounts: { details: st.unmounts.details, handbook: st.unmounts.handbook } }; },
    };
  }

  return Object.freeze({ createShell: createShell, accountLabel: accountLabel, routeFromHash: routeFromHash, ROUTES: ROUTES, DEFAULT_ROUTE: DEFAULT_ROUTE, DRAWER_MAX: DRAWER_MAX });
}));
